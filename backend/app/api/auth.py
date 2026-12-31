from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_current_auth
from app.core.security import create_access_token, hash_password, verify_password
from app.db.base import utcnow
from app.db.session import get_db
from app.models.tables import User, Workspace, WorkspaceMember
from app.schemas.core import (
    AuthResponse,
    LoginRequest,
    MeResponse,
    RegisterRequest,
    UserOut,
    WorkspaceOut,
)
from app.services.seeder import seed_demo_workspace

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


def _build_auth_response(user: User, workspace: Workspace, role: str) -> AuthResponse:
    token = create_access_token(subject=user.id, workspace_id=workspace.id, role=role)
    return AuthResponse(
        access_token=token,
        token_type="bearer",
        user=UserOut.model_validate(user),
        workspace=WorkspaceOut.model_validate(workspace),
        role=role,
    )


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterRequest, db: AsyncSession = Depends(get_db)) -> AuthResponse:
    normalized_email = payload.email.strip().lower()
    existing = (
        await db.execute(select(User).where(User.email == normalized_email))
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пользователь с таким email уже зарегистрирован",
        )

    now = utcnow()
    user = User(
        email=normalized_email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        created_at=now,
    )
    db.add(user)
    await db.flush()

    workspace = Workspace(
        name=payload.workspace_name.strip(),
        plan="free",
        tax_system=payload.tax_system,
        created_at=now,
    )
    db.add(workspace)
    await db.flush()

    member = WorkspaceMember(
        workspace_id=workspace.id,
        user_id=user.id,
        role="owner",
        created_at=now,
    )
    db.add(member)
    await db.commit()
    await db.refresh(user)
    await db.refresh(workspace)
    return _build_auth_response(user, workspace, "owner")


@router.post("/login", response_model=AuthResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)) -> AuthResponse:
    normalized_email = payload.email.strip().lower()
    user = (
        await db.execute(select(User).where(User.email == normalized_email))
    ).scalar_one_or_none()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный email или пароль",
        )

    row = (
        await db.execute(
            select(WorkspaceMember, Workspace)
            .join(Workspace, WorkspaceMember.workspace_id == Workspace.id)
            .where(WorkspaceMember.user_id == user.id)
            .order_by(WorkspaceMember.id.asc())
        )
    ).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="У пользователя нет доступных рабочих пространств",
        )
    member, workspace = row
    return _build_auth_response(user, workspace, member.role)


@router.post("/demo", response_model=AuthResponse)
async def demo_login(db: AsyncSession = Depends(get_db)) -> AuthResponse:
    user, workspace, role = await seed_demo_workspace(db)
    return _build_auth_response(user, workspace, role)


@router.get("/me", response_model=MeResponse)
async def get_me(ctx: AuthContext = Depends(get_current_auth)) -> MeResponse:
    return MeResponse(
        user=UserOut.model_validate(ctx.user),
        workspace=WorkspaceOut.model_validate(ctx.workspace),
        role=ctx.role,
    )
