import json
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, get_current_auth
from app.db.base import utcnow
from app.db.session import get_db
from app.models.tables import AiSession, Product, Review
from app.services.ai_copilot import ask_copilot
from app.services.reviews_seo import (
    classify_review,
    generate_review_reply,
    generate_seo_card,
)

router = APIRouter(prefix="/api/v1/ai", tags=["ai"])


class CopilotAskRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=1000)
    days: int = Field(default=30, ge=1, le=365)


class SeoGenerateRequest(BaseModel):
    product_id: int | None = None
    title: str | None = Field(default=None, max_length=255)
    category: str | None = Field(default=None, max_length=120)
    marketplace: str = Field(default="wb", max_length=32)
    features: list[str] | None = None
    target_audience: str | None = Field(default=None, max_length=255)


class ReviewCreateRequest(BaseModel):
    product_id: int
    marketplace: str | None = Field(default=None, max_length=32)
    author_name: str = Field(..., min_length=1, max_length=120)
    rating: int = Field(..., ge=1, le=5)
    text: str = Field(..., min_length=1, max_length=4000)


class BatchReplyRequest(BaseModel):
    review_ids: list[int] | None = None
    overwrite: bool = False


def _parse_json_list(raw: str | None) -> list[Any]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else []
    except json.JSONDecodeError:
        return []


def _serialize_review(
    review: Review,
    product_map: dict[int, Product] | None = None,
) -> dict[str, Any]:
    product = product_map.get(review.product_id) if product_map else None
    return {
        "id": review.id,
        "workspace_id": review.workspace_id,
        "product_id": review.product_id,
        "product_title": product.title if product else None,
        "sku": product.sku if product else None,
        "marketplace": review.marketplace,
        "author_name": review.author_name,
        "rating": int(review.rating),
        "text": review.text,
        "sentiment": review.sentiment,
        "tags": _parse_json_list(review.tags_json),
        "reply_text": review.reply_text,
        "replied_at": review.replied_at.isoformat() if review.replied_at else None,
        "created_at": review.created_at.isoformat() if review.created_at else None,
    }


@router.post("/copilot/ask")
async def copilot_ask_endpoint(
    body: CopilotAskRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await ask_copilot(
        session=db,
        workspace_id=auth.workspace_id,
        user_id=auth.user_id,
        question=body.question.strip(),
        days=body.days,
    )


@router.get("/copilot/history")
async def copilot_history_endpoint(
    limit: int = Query(default=20, ge=1, le=100),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    sessions = list(
        (
            await db.execute(
                select(AiSession)
                .where(AiSession.workspace_id == auth.workspace_id)
                .order_by(AiSession.created_at.desc(), AiSession.id.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    return [
        {
            "session_id": s.id,
            "id": s.id,
            "question": s.question,
            "answer": s.answer,
            "verified": bool(s.verified),
            "citations": _parse_json_list(s.citations_json),
            "created_at": s.created_at.isoformat() if s.created_at else None,
        }
        for s in sessions
    ]


@router.post("/seo/generate")
async def seo_generate_endpoint(
    body: SeoGenerateRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    title = body.title
    category = body.category
    marketplace = body.marketplace

    if body.product_id is not None:
        product = (
            await db.execute(
                select(Product).where(
                    Product.id == body.product_id,
                    Product.workspace_id == auth.workspace_id,
                )
            )
        ).scalar_one_or_none()
        if product is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Товар не найден",
            )
        title = title or product.title
        category = category or product.category
        marketplace = body.marketplace or product.marketplace

    if not title or not title.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Укажите название товара или product_id",
        )

    return generate_seo_card(
        title=title,
        category=category or "Товары для дома",
        marketplace=marketplace,
        features=body.features,
        target_audience=body.target_audience,
    )


@router.get("/reviews")
async def list_reviews_endpoint(
    sentiment: str | None = Query(default=None),
    unreplied_only: bool = Query(default=False),
    product_id: int | None = Query(default=None),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = (
        select(Review)
        .where(Review.workspace_id == auth.workspace_id)
        .order_by(Review.created_at.desc(), Review.id.desc())
    )
    if sentiment:
        stmt = stmt.where(Review.sentiment == sentiment.strip().lower())
    if unreplied_only:
        stmt = stmt.where(Review.reply_text.is_(None))
    if product_id is not None:
        stmt = stmt.where(Review.product_id == product_id)

    reviews = list((await db.execute(stmt)).scalars().all())
    products = list(
        (
            await db.execute(
                select(Product).where(Product.workspace_id == auth.workspace_id)
            )
        )
        .scalars()
        .all()
    )
    product_map = {p.id: p for p in products}
    return [_serialize_review(r, product_map) for r in reviews]


@router.post("/reviews", status_code=status.HTTP_201_CREATED)
async def create_review_endpoint(
    body: ReviewCreateRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    product = (
        await db.execute(
            select(Product).where(
                Product.id == body.product_id,
                Product.workspace_id == auth.workspace_id,
            )
        )
    ).scalar_one_or_none()
    if product is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Товар не найден",
        )

    sentiment, tags = classify_review(body.text, body.rating)
    review = Review(
        workspace_id=auth.workspace_id,
        product_id=product.id,
        marketplace=(body.marketplace or product.marketplace).strip().lower(),
        author_name=body.author_name.strip(),
        rating=body.rating,
        text=body.text.strip(),
        sentiment=sentiment,
        tags_json=json.dumps(tags, ensure_ascii=False),
        reply_text=None,
        replied_at=None,
        created_at=utcnow(),
    )
    db.add(review)
    await db.commit()
    await db.refresh(review)
    return _serialize_review(review, {product.id: product})


@router.post("/reviews/batch-reply")
async def batch_reply_reviews_endpoint(
    body: BatchReplyRequest | None = Body(default=None),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    req = body or BatchReplyRequest()
    stmt = (
        select(Review)
        .where(Review.workspace_id == auth.workspace_id)
        .order_by(Review.created_at.desc(), Review.id.desc())
    )
    if req.review_ids:
        stmt = stmt.where(Review.id.in_(req.review_ids))
    if not req.overwrite:
        stmt = stmt.where(Review.reply_text.is_(None))

    reviews = list((await db.execute(stmt)).scalars().all())
    products = list(
        (
            await db.execute(
                select(Product).where(Product.workspace_id == auth.workspace_id)
            )
        )
        .scalars()
        .all()
    )
    product_map = {p.id: p for p in products}

    now = utcnow()
    for rev in reviews:
        sentiment, tags = classify_review(rev.text, rev.rating)
        product = product_map.get(rev.product_id)
        product_title = product.title if product else "наш товар"
        reply = generate_review_reply(
            author_name=rev.author_name,
            rating=rev.rating,
            text=rev.text,
            product_title=product_title,
            sentiment=sentiment,
            tags=tags,
        )
        rev.sentiment = sentiment
        rev.tags_json = json.dumps(tags, ensure_ascii=False)
        rev.reply_text = reply
        rev.replied_at = now

    await db.commit()
    for rev in reviews:
        await db.refresh(rev)

    return {
        "replied_count": len(reviews),
        "updated_count": len(reviews),
        "reviews": [_serialize_review(r, product_map) for r in reviews],
    }
