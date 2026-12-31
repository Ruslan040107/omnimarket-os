import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_current_auth, require_roles
from app.db.base import utcnow
from app.db.session import get_db
from app.models.tables import BillingInvoice
from app.schemas.core import (
    BillingPlanOut,
    InvoiceConfirmResponse,
    InvoiceCreateRequest,
    InvoiceOut,
)

router = APIRouter(prefix="/api/v1/billing", tags=["billing"])

PLANS: list[BillingPlanOut] = [
    BillingPlanOut(
        code="free",
        name="Free",
        price_rub=0,
        max_stores=1,
        max_skus=20,
        features=[
            "1 кабинет WB или Ozon",
            "Базовый P&L и юнит-экономика",
            "До 3 отслеживаемых конкурентов",
        ],
    ),
    BillingPlanOut(
        code="pro",
        name="Pro",
        price_rub=1990,
        max_stores=5,
        max_skus=500,
        features=[
            "До 5 кабинетов WB и Ozon",
            "ИИ-аналитик с проверкой цифр по БД",
            "Мониторинг конкурентов и автоответы на отзывы",
            "Python SDK и API-ключи",
        ],
    ),
    BillingPlanOut(
        code="agency",
        name="Agency",
        price_rub=4990,
        max_stores=25,
        max_skus=5000,
        features=[
            "До 25 кабинетов клиентов",
            "Неограниченный ИИ-копилот и SEO-генератор",
            "Командные роли RBAC (owner / manager / analyst)",
            "Приоритетные вебхуки и Telegram-алерты",
        ],
    ),
]

PLAN_PRICES = {p.code: p.price_rub for p in PLANS}


@router.get("/plans", response_model=list[BillingPlanOut])
async def list_plans() -> list[BillingPlanOut]:
    return PLANS


@router.get("/invoices", response_model=list[InvoiceOut])
async def list_invoices(
    ctx: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> list[InvoiceOut]:
    invoices = (
        await db.execute(
            select(BillingInvoice)
            .where(BillingInvoice.workspace_id == ctx.workspace.id)
            .order_by(BillingInvoice.id.desc())
        )
    ).scalars().all()
    return [InvoiceOut.model_validate(inv) for inv in invoices]


@router.post("/invoices", response_model=InvoiceOut, status_code=status.HTTP_201_CREATED)
async def create_invoice(
    payload: InvoiceCreateRequest,
    ctx: AuthContext = Depends(require_roles("owner", "manager")),
    db: AsyncSession = Depends(get_db),
) -> InvoiceOut:
    amount_rub = PLAN_PRICES[payload.plan]
    qr_token = uuid.uuid4().hex[:16].upper()
    sbp_payload = (
        f"https://qr.nspk.ru/AD1000{qr_token}"
        f"?type=02&bank=100000000111&sum={amount_rub * 100}&cur=RUB&crc=OMNI"
    )
    invoice = BillingInvoice(
        workspace_id=ctx.workspace.id,
        plan=payload.plan,
        amount_rub=amount_rub,
        status="pending",
        sbp_qr_payload=sbp_payload,
        created_at=utcnow(),
        paid_at=None,
    )
    db.add(invoice)
    await db.commit()
    await db.refresh(invoice)
    return InvoiceOut.model_validate(invoice)


@router.post("/invoices/{invoice_id}/confirm", response_model=InvoiceConfirmResponse)
async def confirm_invoice(
    invoice_id: int,
    ctx: AuthContext = Depends(require_roles("owner", "manager")),
    db: AsyncSession = Depends(get_db),
) -> InvoiceConfirmResponse:
    invoice = (
        await db.execute(
            select(BillingInvoice).where(
                BillingInvoice.id == invoice_id,
                BillingInvoice.workspace_id == ctx.workspace.id,
            )
        )
    ).scalar_one_or_none()
    if invoice is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Счёт не найден")
    if invoice.status == "cancelled":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Отменённый счёт нельзя подтвердить",
        )

    if invoice.status != "paid":
        invoice.status = "paid"
        invoice.paid_at = utcnow()
        ctx.workspace.plan = invoice.plan
        await db.commit()
        await db.refresh(invoice)
        await db.refresh(ctx.workspace)

    return InvoiceConfirmResponse(
        invoice=InvoiceOut.model_validate(invoice),
        workspace_plan=ctx.workspace.plan,
    )
