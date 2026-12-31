import re
from typing import Any

PHONE_RE = re.compile(r"(?:\+7|8)[\s\-()]*\d{3}[\s\-()]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}")
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
CARD_RE = re.compile(r"\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b")

TAG_KEYWORDS: dict[str, tuple[str, ...]] = {
    "доставка": (
        "доставк",
        "курьер",
        "пвз",
        "задержал",
        "опоздал",
        "ехал",
        "шел",
        "шёл",
        "привез",
        "долго",
    ),
    "брак": (
        "брак",
        "сломан",
        "порван",
        "трещин",
        "дефект",
        "не работает",
        "дыр",
        "пятн",
        "царапин",
        "отвалил",
        "протек",
    ),
    "размер": (
        "размер",
        "маломер",
        "большемер",
        "мал",
        "велик",
        "не подош",
        "тесн",
        "широк",
        "длинн",
        "коротк",
    ),
    "упаковка": (
        "упаковк",
        "коробк",
        "пакет",
        "помял",
        "вскрыт",
        "рван",
        "разбит",
        "мятая",
    ),
    "качество": (
        "качеств",
        "материал",
        "ткань",
        "швы",
        "запах",
        "плотн",
        "оригинал",
        "мягк",
    ),
    "цена": (
        "цен",
        "дорог",
        "дешев",
        "скидк",
        "стоит своих",
    ),
}

NEGATIVE_HINTS = (
    "ужас",
    "брак",
    "возврат",
    "разочаров",
    "плох",
    "не рекомендую",
    "обман",
    "кошмар",
    "отвратительн",
    "сломан",
)

POSITIVE_HINTS = (
    "отличн",
    "супер",
    "рекомендую",
    "класс",
    "довол",
    "понравил",
    "идеальн",
    "восторг",
    "спасибо",
    "качествен",
)


def scrub_pii(text: str) -> str:
    cleaned = PHONE_RE.sub("[телефон скрыт]", text or "")
    cleaned = EMAIL_RE.sub("[email скрыт]", cleaned)
    cleaned = CARD_RE.sub("[данные скрыты]", cleaned)
    return cleaned


def classify_review(text: str, rating: int) -> tuple[str, list[str]]:
    lowered = (text or "").lower()
    tags: list[str] = []
    for tag, hints in TAG_KEYWORDS.items():
        if any(hint in lowered for hint in hints):
            tags.append(tag)
    if not tags:
        tags.append("качество" if rating >= 4 else "обслуживание")

    neg_hits = sum(1 for h in NEGATIVE_HINTS if h in lowered)
    pos_hits = sum(1 for h in POSITIVE_HINTS if h in lowered)

    if rating <= 2:
        sentiment = "negative"
    elif rating == 3:
        if neg_hits > pos_hits or "брак" in tags:
            sentiment = "negative"
        else:
            sentiment = "neutral"
    else:
        if neg_hits >= 2 and pos_hits == 0:
            sentiment = "neutral"
        else:
            sentiment = "positive"

    return sentiment, tags


def generate_review_reply(
    author_name: str,
    rating: int,
    text: str,
    product_title: str,
    sentiment: str,
    tags: list[str],
) -> str:
    safe_author = scrub_pii(author_name or "Покупатель").strip()
    if not safe_author or "[" in safe_author:
        greeting = "Здравствуйте!"
    else:
        greeting = f"Здравствуйте, {safe_author}!"

    safe_title = scrub_pii(product_title or "наш товар").strip()

    if sentiment == "negative" or rating <= 2:
        parts = [
            f"{greeting} Сожалеем, что покупка «{safe_title}» не оправдала ожиданий."
        ]
        if "брак" in tags:
            parts.append(
                "Мы передали номер партии на проверку контролю качества и готовы помочь оформить быстрый возврат по браку через раздел покупок."
            )
        if "упаковка" in tags:
            parts.append(
                "Уже усилили защитную упаковку для следующих поставок, чтобы товар доезжал без повреждений."
            )
        if "размер" in tags:
            parts.append(
                "Добавили уточненные замеры в карточку товара, чтобы было проще подобрать точную посадку."
            )
        if "доставка" in tags:
            parts.append(
                "За логистику отвечает служба доставки площадки, но мы дополнительно отслеживаем сроки отгрузки со своей стороны."
            )
        if len(parts) == 1:
            parts.append(
                "Напишите нам в чат с продавцом в личном кабинете, чтобы мы оперативно разобрались в ситуации."
            )
        return scrub_pii(" ".join(parts))

    if sentiment == "neutral" or rating == 3:
        parts = [
            f"{greeting} Спасибо за честную обратную связь по «{safe_title}»."
        ]
        if "размер" in tags:
            parts.append(
                "Учтем ваш комментарий по посадке и обновим таблицу размеров в карточке."
            )
        elif "доставка" in tags:
            parts.append(
                "Надеемся, что сам товар порадует в использовании, несмотря на задержку доставки."
            )
        elif "упаковка" in tags:
            parts.append(
                "Передали замечание на склад, чтобы усилить контроль упаковки перед отгрузкой."
            )
        else:
            parts.append(
                "Ваши замечания помогают нам улучшать продукт и сервис."
            )
        return scrub_pii(" ".join(parts))

    parts = [
        f"{greeting} Спасибо за высокую оценку и отзыв о «{safe_title}»!"
    ]
    if "качество" in tags:
        parts.append("Очень рады, что вы отметили качество исполнения и материалов.")
    elif "размер" in tags:
        parts.append("Отлично, что размер подошел с первого раза.")
    elif "упаковка" in tags:
        parts.append("Рады, что заказ доехал в целости и аккуратной упаковке.")
    else:
        parts.append("Приятного использования, будем рады видеть вас снова среди наших покупателей.")
    return scrub_pii(" ".join(parts))


def generate_seo_card(
    title: str,
    category: str = "",
    marketplace: str = "wb",
    features: list[str] | None = None,
    target_audience: str | None = None,
) -> dict[str, Any]:
    clean_title = (title or "Товар").strip()
    clean_cat = (category or "товары для дома").strip()
    mp = (marketplace or "wb").strip().lower()
    if mp not in ("wb", "ozon"):
        mp = "wb"

    feat_list = [f.strip() for f in (features or []) if f and f.strip()]
    if not feat_list:
        feat_list = [
            "износостойкие материалы",
            "удобная повседневная эксплуатация",
            "аккуратная защитная упаковка",
            "проверенный контроль качества перед отгрузкой",
        ]

    audience = (target_audience or "для ежедневного использования и подарка").strip()

    max_title_len = 60 if mp == "wb" else 100
    base_words = [clean_title]
    if clean_cat and clean_cat.lower() not in clean_title.lower():
        base_words.append(clean_cat)
    candidate_title = " ".join(base_words)
    if len(candidate_title) < max_title_len - 12 and feat_list:
        candidate_title = f"{candidate_title}, {feat_list[0]}"
    if len(candidate_title) > max_title_len:
        candidate_title = candidate_title[: max_title_len - 1].rstrip(" ,.-")

    bullets = [
        f"Продуманная конструкция: {feat_list[0]}.",
        f"Надежность в деталях: {feat_list[1] if len(feat_list) > 1 else 'стабильное качество каждой партии'}.",
        f"Практичность: подходит {audience}.",
        f"Бережная логистика: {feat_list[2] if len(feat_list) > 2 else 'усиленная упаковка для безопасной доставки'}.",
        f"Готово к заказу на {'Wildberries' if mp == 'wb' else 'Ozon'} с быстрой отгрузкой со склада.",
    ]

    description = (
        f"{clean_title} из категории «{clean_cat}» создан {audience}. "
        f"Ключевые преимущества модели: {', '.join(feat_list[:3])}. "
        f"Перед отправкой каждая единица проходит проверку внешнего вида и комплектации, "
        f"что снижает процент возвратов и помогает сохранить идеальный вид при доставке. "
        f"Добавляйте товар в избранное, чтобы не пропустить акции и сезонные скидки."
    )

    tokens = [
        w.strip(".,!?;:()«»\"'").lower()
        for w in f"{clean_title} {clean_cat}".split()
        if len(w.strip(".,!?;:()«»\"'")) >= 3
    ]
    unique_tokens: list[str] = []
    for tok in tokens:
        if tok not in unique_tokens:
            unique_tokens.append(tok)

    keywords = [
        clean_title.lower(),
        f"{clean_title.lower()} купить",
        f"{clean_title.lower()} {'wb' if mp == 'wb' else 'ozon'}",
        f"{clean_cat.lower()} в подарок",
        f"{clean_title.lower()} оригинал",
    ]
    for tok in unique_tokens[:5]:
        kw = f"{tok} премиум качество"
        if kw not in keywords:
            keywords.append(kw)
    if feat_list:
        keywords.append(f"{unique_tokens[0] if unique_tokens else clean_title.lower()} {feat_list[0].lower()}")

    dedup_keywords: list[str] = []
    for kw in keywords:
        norm = " ".join(kw.split())
        if norm and norm not in dedup_keywords:
            dedup_keywords.append(norm)

    return {
        "marketplace": mp,
        "title": candidate_title,
        "seo_title": candidate_title,
        "title_length": len(candidate_title),
        "max_title_length": max_title_len,
        "description": description,
        "bullets": bullets,
        "keywords": dedup_keywords[:12],
    }
