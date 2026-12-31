from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_current_auth, require_roles
from app.core.security import generate_api_key
from app.db.base import utcnow
from app.db.session import get_db
from app.models.tables import ApiKey
from app.schemas.core import ApiKeyCreatedResponse, ApiKeyCreateRequest, ApiKeyOut

router = APIRouter(prefix="/api/v1/api-keys", tags=["api-keys"])


@router.get("", response_model=list[ApiKeyOut])
async def list_api_keys(
    ctx: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> list[ApiKeyOut]:
    keys = (
        await db.execute(
            select(ApiKey)
            .where(ApiKey.workspace_id == ctx.workspace.id, ApiKey.is_active.is_(True))
            .order_by(ApiKey.id.desc())
        )
    ).scalars().all()
    return [ApiKeyOut.model_validate(k) for k in keys]


@router.post("", response_model=ApiKeyCreatedResponse, status_code=status.HTTP_201_CREATED)
async def create_api_key(
    payload: ApiKeyCreateRequest,
    ctx: AuthContext = Depends(require_roles("owner", "manager")),
    db: AsyncSession = Depends(get_db),
) -> ApiKeyCreatedResponse:
    full_key, prefix, key_hash = generate_api_key()
    api_key = ApiKey(
        workspace_id=ctx.workspace.id,
        name=payload.name.strip(),
        key_prefix=prefix,
        key_hash=key_hash,
        is_active=True,
        last_used_at=None,
        created_at=utcnow(),
    )
    db.add(api_key)
    await db.commit()
    await db.refresh(api_key)
    return ApiKeyCreatedResponse(
        id=api_key.id,
        name=api_key.name,
        key_prefix=api_key.key_prefix,
        is_active=api_key.is_active,
        last_used_at=api_key.last_used_at,
        created_at=api_key.created_at,
        api_key=full_key,
    )


@router.delete("/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_api_key(
    key_id: int,
    ctx: AuthContext = Depends(require_roles("owner", "manager")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    api_key = (
        await db.execute(
            select(ApiKey).where(ApiKey.id == key_id, ApiKey.workspace_id == ctx.workspace.id)
        )
    ).scalar_one_or_none()
    if api_key is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="API-ключ не найден")
    api_key.is_active = False
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
