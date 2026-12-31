import secrets

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_current_auth, require_roles
from app.core.security import hash_password
from app.db.base import utcnow
from app.db.session import get_db
from app.models.tables import User, WorkspaceMember
from app.schemas.core import MemberCreateRequest, MemberOut, MemberRoleUpdateRequest

router = APIRouter(prefix="/api/v1/workspaces", tags=["workspaces"])


@router.get("/members", response_model=list[MemberOut])
async def list_members(
    ctx: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> list[MemberOut]:
    rows = (
        await db.execute(
            select(WorkspaceMember, User)
            .join(User, WorkspaceMember.user_id == User.id)
            .where(WorkspaceMember.workspace_id == ctx.workspace.id)
            .order_by(WorkspaceMember.id.asc())
        )
    ).all()
    return [
        MemberOut(
            id=member.id,
            user_id=user.id,
            email=user.email,
            full_name=user.full_name,
            role=member.role,
            created_at=member.created_at,
        )
        for member, user in rows
    ]


@router.post("/members", response_model=MemberOut, status_code=status.HTTP_201_CREATED)
async def add_member(
    payload: MemberCreateRequest,
    ctx: AuthContext = Depends(require_roles("owner", "manager")),
    db: AsyncSession = Depends(get_db),
) -> MemberOut:
    normalized_email = payload.email.strip().lower()
    user = (
        await db.execute(select(User).where(User.email == normalized_email))
    ).scalar_one_or_none()
    now = utcnow()
    if user is None:
        initial_password = payload.password or secrets.token_urlsafe(12)
        user = User(
            email=normalized_email,
            full_name=payload.full_name.strip(),
            password_hash=hash_password(initial_password),
            created_at=now,
        )
        db.add(user)
        await db.flush()

    existing_member = (
        await db.execute(
            select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == ctx.workspace.id,
                WorkspaceMember.user_id == user.id,
            )
        )
    ).scalar_one_or_none()
    if existing_member is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пользователь уже состоит в этом рабочем пространстве",
        )

    member = WorkspaceMember(
        workspace_id=ctx.workspace.id,
        user_id=user.id,
        role=payload.role,
        created_at=now,
    )
    db.add(member)
    await db.commit()
    await db.refresh(member)
    return MemberOut(
        id=member.id,
        user_id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=member.role,
        created_at=member.created_at,
    )


@router.patch("/members/{member_id}", response_model=MemberOut)
async def update_member_role(
    member_id: int,
    payload: MemberRoleUpdateRequest,
    ctx: AuthContext = Depends(require_roles("owner")),
    db: AsyncSession = Depends(get_db),
) -> MemberOut:
    row = (
        await db.execute(
            select(WorkspaceMember, User)
            .join(User, WorkspaceMember.user_id == User.id)
            .where(
                WorkspaceMember.id == member_id,
                WorkspaceMember.workspace_id == ctx.workspace.id,
            )
        )
    ).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Участник не найден",
        )
    member, user = row
    member.role = payload.role
    await db.commit()
    await db.refresh(member)
    return MemberOut(
        id=member.id,
        user_id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=member.role,
        created_at=member.created_at,
    )
