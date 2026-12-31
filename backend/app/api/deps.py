from collections.abc import Callable
from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import decode_token, hash_api_key
from app.db.base import utcnow
from app.db.session import get_db
from app.models.tables import ApiKey, User, Workspace, WorkspaceMember


@dataclass
class AuthContext:
    user: User
    workspace: Workspace
    role: str

    @property
    def workspace_id(self) -> int:
        return self.workspace.id

    @property
    def user_id(self) -> int:
        return self.user.id


async def _auth_from_bearer(token: str, db: AsyncSession) -> AuthContext:
    try:
        payload = decode_token(token)
        user_id = int(payload["sub"])
        workspace_id = int(payload["wid"])
    except (ValueError, KeyError, TypeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Недействительный или просроченный токен доступа",
        ) from exc

    stmt = (
        select(WorkspaceMember, User, Workspace)
        .join(User, WorkspaceMember.user_id == User.id)
        .join(Workspace, WorkspaceMember.workspace_id == Workspace.id)
        .where(
            WorkspaceMember.user_id == user_id,
            WorkspaceMember.workspace_id == workspace_id,
        )
    )
    row = (await db.execute(stmt)).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Сессия не найдена или доступ к рабочему пространству отозван",
        )
    member, user, workspace = row
    return AuthContext(user=user, workspace=workspace, role=member.role)


async def _auth_from_api_key(raw_key: str, db: AsyncSession) -> AuthContext:
    key_hash = hash_api_key(raw_key.strip())
    api_key = (
        await db.execute(
            select(ApiKey).where(ApiKey.key_hash == key_hash, ApiKey.is_active.is_(True))
        )
    ).scalar_one_or_none()
    if api_key is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Недействительный или отозванный API-ключ",
        )

    workspace = (
        await db.execute(select(Workspace).where(Workspace.id == api_key.workspace_id))
    ).scalar_one_or_none()
    if workspace is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Рабочее пространство для API-ключа не найдено",
        )

    member_stmt = (
        select(WorkspaceMember, User)
        .join(User, WorkspaceMember.user_id == User.id)
        .where(WorkspaceMember.workspace_id == workspace.id)
        .order_by(WorkspaceMember.id.asc())
    )
    rows = (await db.execute(member_stmt)).all()
    if not rows:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="В рабочем пространстве нет активных пользователей",
        )

    chosen_member, chosen_user = rows[0]
    for member, user in rows:
        if member.role == "owner":
            chosen_member, chosen_user = member, user
            break

    api_key.last_used_at = utcnow()
    await db.commit()

    return AuthContext(user=chosen_user, workspace=workspace, role=chosen_member.role)


async def get_current_auth(
    authorization: str | None = Header(default=None, alias="Authorization"),
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
    db: AsyncSession = Depends(get_db),
) -> AuthContext:
    if x_api_key:
        return await _auth_from_api_key(x_api_key, db)

    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
        if token:
            return await _auth_from_bearer(token, db)

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Требуется заголовок Authorization: Bearer <token> или X-API-Key",
    )


get_auth_context = get_current_auth


def require_roles(*roles: str) -> Callable[..., AuthContext]:
    allowed = set(roles)

    async def _dependency(ctx: AuthContext = Depends(get_current_auth)) -> AuthContext:
        if ctx.role not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Недостаточно прав. Требуется роль: {', '.join(sorted(allowed))}",
            )
        return ctx

    return _dependency
