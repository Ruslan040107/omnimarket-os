from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    full_name: str
    created_at: datetime


class WorkspaceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    plan: str
    tax_system: str
    created_at: datetime


class RegisterRequest(BaseModel):
    email: str = Field(min_length=4, max_length=255)
    password: str = Field(min_length=6, max_length=128)
    full_name: str = Field(min_length=1, max_length=255)
    workspace_name: str = Field(default="Мой магазин", min_length=1, max_length=255)
    tax_system: Literal["usn6", "npd4", "usn15"] = "usn6"


class LoginRequest(BaseModel):
    email: str
    password: str


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut
    workspace: WorkspaceOut
    role: str


class MeResponse(BaseModel):
    user: UserOut
    workspace: WorkspaceOut
    role: str


class MemberOut(BaseModel):
    id: int
    user_id: int
    email: str
    full_name: str
    role: str
    created_at: datetime


class MemberCreateRequest(BaseModel):
    email: str = Field(min_length=4, max_length=255)
    full_name: str = Field(default="Новый участник", min_length=1, max_length=255)
    role: Literal["owner", "manager", "analyst"] = "analyst"
    password: str | None = Field(default=None, min_length=6, max_length=128)


class MemberRoleUpdateRequest(BaseModel):
    role: Literal["owner", "manager", "analyst"]


class StoreOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    workspace_id: int
    marketplace: str
    name: str
    is_demo: bool
    status: str
    has_token: bool = False
    last_synced_at: datetime | None
    created_at: datetime


class StoreCreateRequest(BaseModel):
    marketplace: Literal["wb", "ozon"]
    name: str = Field(min_length=1, max_length=255)
    api_token: str = Field(default="", max_length=2000)
    is_demo: bool = False


class StoreSyncResponse(BaseModel):
    store_id: int
    status: str
    synced_at: datetime
    products_updated: int
    metrics_refreshed: int
    message: str


class BillingPlanOut(BaseModel):
    code: str
    name: str
    price_rub: int
    max_stores: int
    max_skus: int
    features: list[str]


class InvoiceCreateRequest(BaseModel):
    plan: Literal["pro", "agency"]


class InvoiceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    workspace_id: int
    plan: str
    amount_rub: int
    status: str
    sbp_qr_payload: str
    created_at: datetime
    paid_at: datetime | None


class InvoiceConfirmResponse(BaseModel):
    invoice: InvoiceOut
    workspace_plan: str


class ApiKeyCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class ApiKeyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    key_prefix: str
    is_active: bool
    last_used_at: datetime | None
    created_at: datetime


class ApiKeyCreatedResponse(ApiKeyOut):
    api_key: str
