import json
import logging
import os
import re
from datetime import datetime, timezone
from typing import Any, Iterable

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.tables import AiSession, Alert, CompetitorWatch
from app.services.analytics import get_analytics_overview

logger = logging.getLogger("omnimarket.ai_copilot")

LIST_PREFIX_RE = re.compile(r"(?m)^\s*\d+[.)]\s+")
SKU_CODE_RE = re.compile(r"\b[A-Za-z]{2,6}[-_][A-Za-z0-9_-]*\d[A-Za-z0-9_-]*\b")
NUMBER_RE = re.compile(
    r"(?<![A-Za-zА-Яа-я0-9_-])(?:-?\d{1,3}(?:[\s\u00a0]\d{3})+(?:[.,]\d+)?|-?\d+(?:[.,]\d+)?)(?![A-Za-zА-Яа-я0-9_-])"
)


def _format_rub(value: float) -> str:
    return f"{round(value):,}".replace(",", " ") + " ₽"


def _extract_numeric_tokens(text: str) -> list[float]:
    cleaned = LIST_PREFIX_RE.sub("", text or "")
    cleaned = SKU_CODE_RE.sub(" ", cleaned)
    numbers: list[float] = []
    for match in NUMBER_RE.finditer(cleaned):
        raw = match.group(0).replace("\u00a0", "").replace(" ", "").replace(",", ".")
        try:
            numbers.append(float(raw))
        except ValueError:
            continue
    return numbers


def find_ungrounded_numbers(
    answer: str,
    ground_truth_numbers: Iterable[float],
    tolerance_rel: float = 0.01,
    tolerance_abs: float = 0.5,
) -> list[float]:
    gt_list: list[float] = []
    for val in ground_truth_numbers:
        try:
            fval = float(val)
        except (TypeError, ValueError):
            continue
        gt_list.append(fval)
        gt_list.append(float(round(fval)))
        gt_list.append(round(fval, 1))
        gt_list.append(round(fval, 2))

    extracted = _extract_numeric_tokens(answer)
    ungrounded: list[float] = []
    for num in extracted:
        matched = False
        for gt in gt_list:
            tol = max(tolerance_abs, abs(gt) * tolerance_rel)
            if abs(num - gt) <= tol:
                matched = True
                break
        if not matched:
            ungrounded.append(num)
    return ungrounded


def verify_numbers_grounded(
    answer: str,
    ground_truth_numbers: Iterable[float],
    tolerance_rel: float = 0.01,
    tolerance_abs: float = 0.5,
) -> bool:
    return len(
        find_ungrounded_numbers(
            answer,
            ground_truth_numbers,
            tolerance_rel=tolerance_rel,
            tolerance_abs=tolerance_abs,
        )
    ) == 0


async def collect_ground_truth(
    session: AsyncSession,
    workspace_id: int,
    days: int = 30,
) -> dict[str, Any]:
    overview = await get_analytics_overview(session, workspace_id, days=days)
    kpis = overview["kpis"]
    abc = overview["abc"]
    stores = overview["store_breakdown"]

    watches_res = await session.execute(
        select(CompetitorWatch).where(CompetitorWatch.workspace_id == workspace_id)
    )
    watches = list(watches_res.scalars().all())

    alerts_res = await session.execute(
        select(Alert)
        .where(Alert.workspace_id == workspace_id)
        .order_by(Alert.created_at.desc())
        .limit(10)
    )
    recent_alerts = list(alerts_res.scalars().all())

    citations: list[dict[str, Any]] = [
        {"metric": "period_days", "label": "Период анализа (дн.)", "value": overview["days"]},
        {"metric": "revenue_rub", "label": "Выручка, ₽", "value": kpis["revenue_rub"]},
        {"metric": "net_profit_rub", "label": "Чистая прибыль, ₽", "value": kpis["net_profit_rub"]},
        {"metric": "margin_pct", "label": "Маржинальность, %", "value": kpis["margin_pct"]},
        {"metric": "drr_pct", "label": "ДРР, %", "value": kpis["drr_pct"]},
        {"metric": "orders_qty", "label": "Заказы, шт.", "value": kpis["orders_qty"]},
        {"metric": "sales_qty", "label": "Выкупы, шт.", "value": kpis["sales_qty"]},
        {"metric": "returns_qty", "label": "Возвраты, шт.", "value": kpis["returns_qty"]},
        {"metric": "low_stock_count", "label": "SKU в риске обнуления", "value": kpis["low_stock_count"]},
        {"metric": "unread_alerts_count", "label": "Непрочитанные алерты", "value": kpis["unread_alerts_count"]},
    ]
    gt_numbers: set[float] = {
        float(overview["days"]),
        float(kpis["revenue_rub"]),
        float(kpis["net_profit_rub"]),
        float(kpis["margin_pct"]),
        float(kpis["drr_pct"]),
        float(kpis["orders_qty"]),
        float(kpis["sales_qty"]),
        float(kpis["returns_qty"]),
        float(kpis["low_stock_count"]),
        float(kpis["unread_alerts_count"]),
        float(len(abc)),
        float(len(watches)),
        float(len(stores)),
    }

    low_stock_items = [
        item for item in abc if item["days_of_stock_left"] < item["min_stock_days"]
    ]
    low_stock_items.sort(key=lambda x: x["days_of_stock_left"])

    weak_profit_items = sorted(abc, key=lambda x: (x["net_profit_rub"], x["margin_pct"]))[:3]
    high_drr_items = sorted(abc, key=lambda x: x["drr_pct"], reverse=True)[:3]
    top_revenue_items = abc[:3]

    tracked_skus: dict[str, dict[str, Any]] = {}
    for group in (low_stock_items[:4], weak_profit_items, high_drr_items, top_revenue_items):
        for item in group:
            tracked_skus[item["sku"]] = item

    for sku, item in tracked_skus.items():
        for title_num in _extract_numeric_tokens(item["title"]):
            gt_numbers.add(title_num)
        for key in (
            "revenue_rub",
            "net_profit_rub",
            "margin_pct",
            "drr_pct",
            "stock_qty",
            "days_of_stock_left",
            "restock_qty",
            "min_stock_days",
        ):
            val = item[key]
            gt_numbers.add(float(val))
        citations.append(
            {
                "metric": "sku_net_profit_rub",
                "label": f"Чистая прибыль ({item['sku']}), ₽",
                "sku": sku,
                "value": item["net_profit_rub"],
            }
        )
        citations.append(
            {
                "metric": "sku_margin_pct",
                "label": f"Маржа ({item['sku']}), %",
                "sku": sku,
                "value": item["margin_pct"],
            }
        )
        citations.append(
            {
                "metric": "sku_drr_pct",
                "label": f"ДРР ({item['sku']}), %",
                "sku": sku,
                "value": item["drr_pct"],
            }
        )
        citations.append(
            {
                "metric": "sku_days_of_stock_left",
                "label": f"Запас ({item['sku']}), дн.",
                "sku": sku,
                "value": item["days_of_stock_left"],
            }
        )

    dumping_watches: list[dict[str, Any]] = []
    for w in watches:
        if w.last_price_rub is not None:
            gt_numbers.add(float(w.last_price_rub))
        if w.target_price_rub is not None:
            gt_numbers.add(float(w.target_price_rub))
        if w.drop_threshold_pct is not None:
            gt_numbers.add(float(w.drop_threshold_pct))
        is_below_target = (
            w.last_price_rub is not None
            and w.target_price_rub is not None
            and float(w.last_price_rub) <= float(w.target_price_rub)
        )
        if is_below_target or not w.in_stock:
            for title_num in _extract_numeric_tokens(w.title):
                gt_numbers.add(title_num)
            dumping_watches.append(
                {
                    "title": w.title,
                    "marketplace": w.marketplace,
                    "last_price_rub": float(w.last_price_rub or 0.0),
                    "target_price_rub": float(w.target_price_rub or 0.0),
                    "in_stock": bool(w.in_stock),
                }
            )
            citations.append(
                {
                    "metric": "competitor_price_rub",
                    "label": f"Конкурент: {w.title}",
                    "value": float(w.last_price_rub or 0.0),
                }
            )

    for st in stores:
        for key in ("revenue_rub", "net_profit_rub", "margin_pct", "drr_pct", "orders_qty"):
            gt_numbers.add(float(st[key]))

    return {
        "days": overview["days"],
        "kpis": kpis,
        "abc": abc,
        "stores": stores,
        "low_stock_items": low_stock_items,
        "weak_profit_items": weak_profit_items,
        "high_drr_items": high_drr_items,
        "top_revenue_items": top_revenue_items,
        "dumping_watches": dumping_watches,
        "watches_count": len(watches),
        "recent_alerts": recent_alerts,
        "citations": citations,
        "ground_truth_numbers": gt_numbers,
    }


def _synthesize_local_answer(question: str, ctx: dict[str, Any]) -> str:
    q = (question or "").lower()
    days = ctx["days"]
    kpis = ctx["kpis"]
    low_stock = ctx["low_stock_items"]
    weak_profit = ctx["weak_profit_items"]
    high_drr = ctx["high_drr_items"]
    top_rev = ctx["top_revenue_items"]
    dumping = ctx["dumping_watches"]

    lines: list[str] = [
        (
            f"Сводка по базе за {days} дн.: выручка {_format_rub(kpis['revenue_rub'])}, "
            f"чистая прибыль {_format_rub(kpis['net_profit_rub'])} "
            f"(маржа {kpis['margin_pct']:.1f}%), ДРР {kpis['drr_pct']:.1f}%, "
            f"заказов {kpis['orders_qty']}, выкупов {kpis['sales_qty']}."
        )
    ]

    ask_stock = any(w in q for w in ("остат", "склад", "постав", "out of stock", "7 дн", "запас"))
    ask_profit = any(w in q for w in ("прибыл", "марж", "убыт", "тянут", "вниз", "рентаб", "слаб"))
    ask_drr_comp = any(w in q for w in ("дрр", "реклам", "конкурент", "демпинг", "цен"))

    if ask_stock or (not ask_profit and not ask_drr_comp):
        if low_stock:
            lines.append(f"Риск обнуления остатков - позиций в зоне риска: {kpis['low_stock_count']}:")
            for item in low_stock[:3]:
                lines.append(
                    f"- {item['sku']} ({item['title']}): остаток {item['stock_qty']} шт., "
                    f"хватит на {item['days_of_stock_left']:.1f} дн. (минимум {item['min_stock_days']} дн.), "
                    f"рекомендуемая доппоставка {item['restock_qty']} шт."
                )
        else:
            lines.append(
                f"Критичного дефицита остатков нет (позиций ниже порога: {kpis['low_stock_count']})."
            )

    if ask_profit or (not ask_stock and not ask_drr_comp):
        if weak_profit:
            lines.append("Товары с наименьшей чистой прибылью:")
            for item in weak_profit[:3]:
                lines.append(
                    f"- {item['sku']} ({item['title']}): прибыль {_format_rub(item['net_profit_rub'])}, "
                    f"маржа {item['margin_pct']:.1f}%, ДРР {item['drr_pct']:.1f}%."
                )
        if top_rev:
            leader = top_rev[0]
            lines.append(
                f"Лидер по выручке: {leader['sku']} ({leader['title']}) - "
                f"{_format_rub(leader['revenue_rub'])}, чистая прибыль {_format_rub(leader['net_profit_rub'])}."
            )

    if ask_drr_comp or (not ask_stock and not ask_profit):
        if high_drr:
            lines.append("Позиции с максимальной рекламной нагрузкой (ДРР):")
            for item in high_drr[:3]:
                lines.append(
                    f"- {item['sku']} ({item['title']}): ДРР {item['drr_pct']:.1f}%, "
                    f"маржа {item['margin_pct']:.1f}%."
                )
        if dumping:
            lines.append("Сигналы по конкурентам:")
            for w in dumping[:3]:
                if not w["in_stock"]:
                    lines.append(
                        f"- {w['title']} ({w['marketplace'].upper()}): нет в наличии "
                        f"(последняя цена {_format_rub(w['last_price_rub'])})."
                    )
                else:
                    lines.append(
                        f"- {w['title']} ({w['marketplace'].upper()}): цена {_format_rub(w['last_price_rub'])} "
                        f"при целевом пороге {_format_rub(w['target_price_rub'])}."
                    )
        else:
            lines.append(
                f"Отслеживается позиций конкурентов: {ctx['watches_count']}, "
                f"непрочитанных алертов: {kpis['unread_alerts_count']}."
            )

    actions: list[str] = []
    if low_stock:
        first_low = low_stock[0]
        actions.append(
            f"1. Оформите срочную поставку по {first_low['sku']} в объеме {first_low['restock_qty']} шт., "
            f"пока запас не опустился ниже {first_low['days_of_stock_left']:.1f} дн."
        )
    if high_drr:
        top_drr = high_drr[0]
        actions.append(
            f"2. Оптимизируйте ставки и минус-слова по {top_drr['sku']} с ДРР {top_drr['drr_pct']:.1f}%."
        )
    if weak_profit:
        worst = weak_profit[0]
        actions.append(
            f"3. Пересмотрите цену или себестоимость {worst['sku']} (маржа {worst['margin_pct']:.1f}%)."
        )

    if actions:
        lines.append("План действий:")
        lines.extend(actions)

    return "\n".join(lines)


async def _call_openai_analyst(
    question: str,
    ctx: dict[str, Any],
    api_key: str,
    base_url: str,
    model: str,
) -> str | None:
    payload_facts = {
        "days": ctx["days"],
        "kpis": ctx["kpis"],
        "low_stock_items": ctx["low_stock_items"][:4],
        "weak_profit_items": ctx["weak_profit_items"][:3],
        "high_drr_items": ctx["high_drr_items"][:3],
        "dumping_watches": ctx["dumping_watches"][:4],
    }
    system_prompt = (
        "Ты финансовый аналитик маркетплейсов WB и Ozon. Отвечай коротко по-русски, "
        "без длинного тире (используй короткий дефис '-'). "
        "СТРОГОЕ ПРАВИЛО: используй ТОЛЬКО числа из переданного JSON фактов. "
        "Никаких выдуманных цифр, оценок или сторонних чисел."
    )
    user_prompt = (
        f"Вопрос селлера: {question}\n"
        f"Факты из БД (JSON): {json.dumps(payload_facts, ensure_ascii=False)}"
    )
    url = f"{base_url.rstrip('/')}/chat/completions"
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                url,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": model,
                    "temperature": 0.1,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                },
            )
            resp.raise_for_status()
            data = resp.json()
            return data["choices"][0]["message"]["content"].strip()
    except Exception as exc:
        logger.warning("OpenAI copilot call failed, using local analyst: %s", exc)
        return None


async def ask_copilot(
    session: AsyncSession,
    workspace_id: int,
    user_id: int | None,
    question: str,
    days: int = 30,
) -> dict[str, Any]:
    ctx = await collect_ground_truth(session, workspace_id, days=days)
    settings = get_settings()
    api_key = (os.getenv("OPENAI_API_KEY") or settings.openai_api_key or "").strip()

    mode = "local_verified"
    answer: str | None = None

    if api_key:
        llm_answer = await _call_openai_analyst(
            question=question,
            ctx=ctx,
            api_key=api_key,
            base_url=os.getenv("OPENAI_BASE_URL") or settings.openai_base_url,
            model=os.getenv("OPENAI_MODEL") or settings.openai_model,
        )
        if llm_answer and verify_numbers_grounded(llm_answer, ctx["ground_truth_numbers"]):
            answer = llm_answer
            mode = "llm_verified"

    if not answer:
        answer = _synthesize_local_answer(question, ctx)
        mode = "local_verified"

    verified = verify_numbers_grounded(answer, ctx["ground_truth_numbers"])
    now = datetime.now(timezone.utc)

    ai_session = AiSession(
        workspace_id=workspace_id,
        user_id=user_id,
        question=question,
        answer=answer,
        verified=verified,
        citations_json=json.dumps(ctx["citations"], ensure_ascii=False),
        created_at=now,
    )
    session.add(ai_session)
    await session.commit()
    await session.refresh(ai_session)

    return {
        "session_id": ai_session.id,
        "question": ai_session.question,
        "answer": ai_session.answer,
        "verified": bool(ai_session.verified),
        "citations": ctx["citations"],
        "mode": mode,
        "created_at": ai_session.created_at.isoformat() if ai_session.created_at else None,
    }
