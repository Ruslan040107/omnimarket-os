import json
import math
import random
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import encrypt_secret
from app.core.security import hash_password
from app.db.base import utcnow
from app.models.tables import (
    Alert,
    CompetitorSnapshot,
    CompetitorWatch,
    DailyMetric,
    Product,
    Review,
    Store,
    User,
    Workspace,
    WorkspaceMember,
)

DEMO_EMAIL = "demo@omnimarket.ru"
DEMO_PASSWORD = "demo12345"
DEMO_WORKSPACE_NAME = "Селлер Плюс · WB & Ozon"

SEED_PRODUCTS = [
    {
        "store_idx": 0,
        "sku": "WB-HUD-001",
        "title": "Худи оверсайз с начёсом, графит",
        "category": "Одежда",
        "marketplace": "wb",
        "price_rub": 3490.0,
        "cost_rub": 1180.0,
        "commission_pct": 19.0,
        "logistics_rub": 125.0,
        "storage_rub_day": 1.8,
        "buyout_pct": 68.0,
        "stock_qty": 38,
        "min_stock_days": 14,
        "base_orders": 12,
        "drr": 0.085,
    },
    {
        "store_idx": 0,
        "sku": "WB-LEG-002",
        "title": "Леггинсы в рубчик с высокой посадкой",
        "category": "Одежда",
        "marketplace": "wb",
        "price_rub": 1890.0,
        "cost_rub": 540.0,
        "commission_pct": 19.0,
        "logistics_rub": 95.0,
        "storage_rub_day": 1.1,
        "buyout_pct": 74.0,
        "stock_qty": 240,
        "min_stock_days": 14,
        "base_orders": 16,
        "drr": 0.075,
    },
    {
        "store_idx": 0,
        "sku": "WB-TSH-003",
        "title": "Футболка базовая плотный хлопок 240 г",
        "category": "Одежда",
        "marketplace": "wb",
        "price_rub": 1490.0,
        "cost_rub": 410.0,
        "commission_pct": 17.5,
        "logistics_rub": 85.0,
        "storage_rub_day": 0.9,
        "buyout_pct": 78.0,
        "stock_qty": 310,
        "min_stock_days": 14,
        "base_orders": 18,
        "drr": 0.07,
    },
    {
        "store_idx": 0,
        "sku": "WB-CRE-004",
        "title": "Крем-баттер для тела с маслом ши, 250 мл",
        "category": "Красота и уход",
        "marketplace": "wb",
        "price_rub": 890.0,
        "cost_rub": 245.0,
        "commission_pct": 16.0,
        "logistics_rub": 75.0,
        "storage_rub_day": 0.8,
        "buyout_pct": 91.0,
        "stock_qty": 420,
        "min_stock_days": 14,
        "base_orders": 20,
        "drr": 0.08,
    },
    {
        "store_idx": 0,
        "sku": "WB-ORG-005",
        "title": "Органайзер для косметики акриловый 3 яруса",
        "category": "Дом и кухня",
        "marketplace": "wb",
        "price_rub": 1650.0,
        "cost_rub": 520.0,
        "commission_pct": 15.0,
        "logistics_rub": 110.0,
        "storage_rub_day": 1.6,
        "buyout_pct": 88.0,
        "stock_qty": 165,
        "min_stock_days": 14,
        "base_orders": 9,
        "drr": 0.09,
    },
    {
        "store_idx": 0,
        "sku": "WB-KET-006",
        "title": "Чайник заварочный стеклянный 1000 мл с фильтром",
        "category": "Дом и кухня",
        "marketplace": "wb",
        "price_rub": 1290.0,
        "cost_rub": 390.0,
        "commission_pct": 15.0,
        "logistics_rub": 105.0,
        "storage_rub_day": 1.5,
        "buyout_pct": 89.0,
        "stock_qty": 190,
        "min_stock_days": 14,
        "base_orders": 10,
        "drr": 0.065,
    },
    {
        "store_idx": 1,
        "sku": "OZ-SER-007",
        "title": "Сыворотка с ниацинамидом 10% и цинком, 30 мл",
        "category": "Красота и уход",
        "marketplace": "ozon",
        "price_rub": 1190.0,
        "cost_rub": 310.0,
        "commission_pct": 16.5,
        "logistics_rub": 82.0,
        "storage_rub_day": 0.7,
        "buyout_pct": 93.0,
        "stock_qty": 46,
        "min_stock_days": 14,
        "base_orders": 11,
        "drr": 0.08,
    },
    {
        "store_idx": 1,
        "sku": "OZ-SPF-008",
        "title": "Солнцезащитный флюид SPF 50+ для лица, 50 мл",
        "category": "Красота и уход",
        "marketplace": "ozon",
        "price_rub": 1450.0,
        "cost_rub": 420.0,
        "commission_pct": 16.5,
        "logistics_rub": 80.0,
        "storage_rub_day": 0.7,
        "buyout_pct": 92.0,
        "stock_qty": 260,
        "min_stock_days": 14,
        "base_orders": 13,
        "drr": 0.075,
    },
    {
        "store_idx": 1,
        "sku": "OZ-DIF-009",
        "title": "Аромадиффузор для дома Сандал и Кедр, 100 мл",
        "category": "Дом и кухня",
        "marketplace": "ozon",
        "price_rub": 1390.0,
        "cost_rub": 380.0,
        "commission_pct": 15.5,
        "logistics_rub": 92.0,
        "storage_rub_day": 1.0,
        "buyout_pct": 91.0,
        "stock_qty": 210,
        "min_stock_days": 14,
        "base_orders": 11,
        "drr": 0.085,
    },
    {
        "store_idx": 1,
        "sku": "OZ-PWR-010",
        "title": "Пауэрбанк 20000 мАч PD 22.5W со встроенным кабелем",
        "category": "Электроника",
        "marketplace": "ozon",
        "price_rub": 2790.0,
        "cost_rub": 1090.0,
        "commission_pct": 14.0,
        "logistics_rub": 115.0,
        "storage_rub_day": 1.3,
        "buyout_pct": 90.0,
        "stock_qty": 145,
        "min_stock_days": 14,
        "base_orders": 8,
        "drr": 0.095,
    },
    {
        "store_idx": 1,
        "sku": "OZ-HUB-011",
        "title": "USB-C хаб 7-в-1 HDMI 4K + PD 100W алюминиевый",
        "category": "Электроника",
        "marketplace": "ozon",
        "price_rub": 2190.0,
        "cost_rub": 820.0,
        "commission_pct": 14.0,
        "logistics_rub": 98.0,
        "storage_rub_day": 1.1,
        "buyout_pct": 91.0,
        "stock_qty": 130,
        "min_stock_days": 14,
        "base_orders": 7,
        "drr": 0.09,
    },
    {
        "store_idx": 1,
        "sku": "OZ-EAR-012",
        "title": "Беспроводные наушники TWS Pro ANC с кейсом",
        "category": "Электроника",
        "marketplace": "ozon",
        "price_rub": 2990.0,
        "cost_rub": 1420.0,
        "commission_pct": 15.0,
        "logistics_rub": 125.0,
        "storage_rub_day": 1.4,
        "buyout_pct": 81.0,
        "stock_qty": 95,
        "min_stock_days": 14,
        "base_orders": 9,
        "drr": 0.285,
    },
]

SEED_COMPETITORS = [
    {
        "sku": "WB-HUD-001",
        "title": "Конкурент: Худи оверсайз BasicWear (WB)",
        "marketplace": "wb",
        "url": "demo://wb-hoodie",
        "target_price_rub": 3290.0,
        "drop_threshold_pct": 5.0,
        "prices": [3590.0, 3550.0, 3490.0, 3490.0, 3390.0, 3350.0, 3250.0],
        "in_stock": True,
    },
    {
        "sku": "WB-LEG-002",
        "title": "Конкурент: Леггинсы FitLine рубчик (WB)",
        "marketplace": "wb",
        "url": "demo://wb-leggings",
        "target_price_rub": 1750.0,
        "drop_threshold_pct": 5.0,
        "prices": [1950.0, 1950.0, 1920.0, 1890.0, 1890.0, 1850.0, 1840.0],
        "in_stock": True,
    },
    {
        "sku": "WB-KET-006",
        "title": "Конкурент: Заварник GlassHome 1л (WB)",
        "marketplace": "wb",
        "url": "demo://wb-kettle",
        "target_price_rub": 1190.0,
        "drop_threshold_pct": 6.0,
        "prices": [1340.0, 1340.0, 1290.0, 1290.0, 1260.0, 1260.0, 1240.0],
        "in_stock": False,
    },
    {
        "sku": "OZ-SER-007",
        "title": "Конкурент: Сыворотка PureLab Ниацинамид (Ozon)",
        "marketplace": "ozon",
        "url": "demo://ozon-serum",
        "target_price_rub": 1090.0,
        "drop_threshold_pct": 5.0,
        "prices": [1250.0, 1230.0, 1210.0, 1190.0, 1190.0, 1150.0, 1120.0],
        "in_stock": True,
    },
    {
        "sku": "OZ-DIF-009",
        "title": "Конкурент: Диффузор AromaHouse Сандал (Ozon)",
        "marketplace": "ozon",
        "url": "demo://ozon-diffuser",
        "target_price_rub": 1290.0,
        "drop_threshold_pct": 5.0,
        "prices": [1490.0, 1450.0, 1450.0, 1420.0, 1390.0, 1390.0, 1370.0],
        "in_stock": True,
    },
    {
        "sku": "OZ-EAR-012",
        "title": "Конкурент: Наушники SoundAir ANC (Ozon)",
        "marketplace": "ozon",
        "url": "demo://ozon-tws",
        "target_price_rub": 2690.0,
        "drop_threshold_pct": 4.0,
        "prices": [3190.0, 3090.0, 2990.0, 2890.0, 2850.0, 2750.0, 2650.0],
        "in_stock": True,
    },
]

SEED_REVIEWS = [
    ("WB-HUD-001", "Мария К.", 5, "Ткань плотная, начёс мягкий, после стирки не скаталось. Сидит отлично!", "positive", ["качество", "размер"], "Мария, спасибо за высокую оценку! Рады, что худи понравилось по посадке и качеству ткани."),
    ("WB-HUD-001", "Дмитрий В.", 2, "Пришло с торчащими нитками на манжете и пакет был порван при доставке.", "negative", ["брак", "упаковка", "доставка"], None),
    ("WB-HUD-001", "Ольга С.", 4, "Хорошее худи, но чуть большемерит. Взяла на размер меньше и подошло.", "neutral", ["размер"], None),
    ("WB-LEG-002", "Екатерина П.", 5, "Не просвечивают, резинка не давит, ношу на тренировки каждый день.", "positive", ["качество", "размер"], "Екатерина, благодарим за отзыв! Желаем комфортных тренировок."),
    ("WB-LEG-002", "Алина Р.", 3, "Доставка задержалась на два дня, сами леггинсы нормальные.", "neutral", ["доставка"], None),
    ("WB-TSH-003", "Сергей Т.", 5, "Отличный плотный хлопок, держит форму, буду брать ещё в чёрном цвете.", "positive", ["качество"], "Сергей, спасибо за доверие! Чёрный цвет уже в наличии на складе."),
    ("WB-CRE-004", "Наталья Л.", 5, "Запах шикарный, быстро впитывается, кожа мягкая. Упаковано в пупырку.", "positive", ["качество", "упаковка"], None),
    ("WB-CRE-004", "Ирина М.", 1, "Баночка пришла с треснувшей крышкой, часть крема вытекла в пакет.", "negative", ["упаковка", "брак", "доставка"], None),
    ("WB-ORG-005", "Виктория Н.", 4, "Удобный органайзер, всё поместилось, но одна перегородка туго вставляется.", "neutral", ["качество"], None),
    ("WB-KET-006", "Андрей Г.", 5, "Стекло толстое, ситечко мелкое, чаинки не проскакивают.", "positive", ["качество"], "Андрей, спасибо за подробный отзыв! Приятных чаепитий."),
    ("WB-KET-006", "Светлана Б.", 2, "Пришёл со сколом на носике, пришлось оформлять возврат на ПВЗ.", "negative", ["брак", "упаковка"], None),
    ("OZ-SER-007", "Ксения Д.", 5, "Через две недели высыпаний стало заметно меньше, не сушит кожу.", "positive", ["качество"], "Ксения, благодарим за отзыв! Рады, что сыворотка дала результат."),
    ("OZ-SER-007", "Полина Ж.", 4, "Хорошая сыворотка, пипетка удобная, но коробка была слегка помята.", "neutral", ["упаковка"], None),
    ("OZ-SPF-008", "Татьяна Е.", 5, "Не выбеливает лицо, под макияж ложится ровно, без липкости.", "positive", ["качество"], None),
    ("OZ-DIF-009", "Максим Ф.", 5, "Пахнет дорого, на комнату 20 квадратов хватает трёх палочек.", "positive", ["качество"], "Максим, спасибо за отзыв! Рекомендуем переворачивать палочки раз в неделю."),
    ("OZ-PWR-010", "Игорь З.", 4, "Заряжает телефон три раза, быстрая зарядка работает, но немного тяжёлый.", "neutral", ["качество"], None),
    ("OZ-HUB-011", "Артём Ч.", 5, "Подключил монитор 4K и зарядку к MacBook - всё стабильно, почти не греется.", "positive", ["качество"], None),
    ("OZ-EAR-012", "Роман Ю.", 2, "Правый наушник разряжается быстрее левого, шумоподавление слабое.", "negative", ["брак", "качество"], None),
]

SEED_ALERTS = [
    ("critical", "stock", "Критический остаток WB-HUD-001", "Остаток 38 шт. по худи оверсайз - хватит ориентировочно на 4 дня продаж. Рекомендуем поставку от 220 шт.", {"sku": "WB-HUD-001", "days_left": 4}),
    ("warning", "stock", "Низкий остаток OZ-SER-007", "Сыворотка с ниацинамидом на Ozon: 46 шт. на складе (около 4-5 дней при текущем темпе).", {"sku": "OZ-SER-007", "days_left": 5}),
    ("critical", "drr", "Аномальный ДРР по OZ-EAR-012", "Доля рекламных расходов по TWS Pro ANC выросла до 28.5%, SKU работает в убыток. Проверьте ставки трафаретов.", {"sku": "OZ-EAR-012", "drr_pct": 28.5}),
    ("warning", "competitor", "Демпинг конкурента: Худи BasicWear", "Цена конкурента на WB снизилась до 3 250 руб. (ниже целевого порога 3 290 руб.).", {"url": "demo://wb-hoodie", "price_rub": 3250}),
    ("warning", "competitor", "Конкурент снизил цену: SoundAir ANC", "Цена SoundAir ANC на Ozon упала до 2 650 руб., что на 11% ниже вашей текущей цены.", {"url": "demo://ozon-tws", "price_rub": 2650}),
    ("info", "competitor", "Конкурент ушёл в Out-of-Stock", "Заварник GlassHome 1л на WB закончился на складе - окно возможностей для роста органики.", {"url": "demo://wb-kettle", "in_stock": False}),
    ("warning", "margin", "Снижение выкупа по категории Одежда", "Средний процент выкупа по WB-HUD-001 составил 68% за 14 дней - логистика возвратов съедает маржу.", {"sku": "WB-HUD-001", "buyout_pct": 68.0}),
    ("info", "sync", "Синхронизация кабинетов WB и Ozon завершена", "Обновлены 12 SKU и история метрик за 60 дней без ошибок API.", {"stores": 2, "skus": 12}),
]


async def seed_demo_workspace(session: AsyncSession) -> tuple[User, Workspace, str]:
    existing_user = (
        await session.execute(select(User).where(User.email == DEMO_EMAIL))
    ).scalar_one_or_none()

    if existing_user is not None:
        row = (
            await session.execute(
                select(WorkspaceMember, Workspace)
                .join(Workspace, WorkspaceMember.workspace_id == Workspace.id)
                .where(WorkspaceMember.user_id == existing_user.id)
                .order_by(WorkspaceMember.id.asc())
            )
        ).first()
        if row is not None:
            member, workspace = row
            return existing_user, workspace, member.role

    now = utcnow()
    user = existing_user or User(
        email=DEMO_EMAIL,
        full_name="Алексей Морозов",
        password_hash=hash_password(DEMO_PASSWORD),
        created_at=now,
    )
    if existing_user is None:
        session.add(user)
        await session.flush()

    workspace = Workspace(
        name=DEMO_WORKSPACE_NAME,
        plan="pro",
        tax_system="usn6",
        created_at=now,
    )
    session.add(workspace)
    await session.flush()

    owner_member = WorkspaceMember(
        workspace_id=workspace.id,
        user_id=user.id,
        role="owner",
        created_at=now,
    )
    session.add(owner_member)

    manager_email = "anna.k@omnimarket.ru"
    manager_user = (
        await session.execute(select(User).where(User.email == manager_email))
    ).scalar_one_or_none()
    if manager_user is None:
        manager_user = User(
            email=manager_email,
            full_name="Анна Ковалёва",
            password_hash=hash_password("manager123"),
            created_at=now,
        )
        session.add(manager_user)
        await session.flush()

    session.add(
        WorkspaceMember(
            workspace_id=workspace.id,
            user_id=manager_user.id,
            role="manager",
            created_at=now,
        )
    )

    wb_store = Store(
        workspace_id=workspace.id,
        marketplace="wb",
        name="ИП Морозов · Wildberries Основной",
        api_token_encrypted=encrypt_secret("demo-wb-token-eyJ0eXAiOiJKV1QifQ"),
        is_demo=True,
        status="active",
        last_synced_at=now,
        created_at=now,
    )
    ozon_store = Store(
        workspace_id=workspace.id,
        marketplace="ozon",
        name="ИП Морозов · Ozon Премиум",
        api_token_encrypted=encrypt_secret("demo-ozon-token-client-88421"),
        is_demo=True,
        status="active",
        last_synced_at=now,
        created_at=now,
    )
    session.add_all([wb_store, ozon_store])
    await session.flush()
    stores = [wb_store, ozon_store]

    products_by_sku: dict[str, Product] = {}
    product_specs: list[tuple[Product, dict]] = []
    for spec in SEED_PRODUCTS:
        store = stores[spec["store_idx"]]
        product = Product(
            workspace_id=workspace.id,
            store_id=store.id,
            sku=spec["sku"],
            title=spec["title"],
            category=spec["category"],
            marketplace=spec["marketplace"],
            price_rub=spec["price_rub"],
            cost_rub=spec["cost_rub"],
            commission_pct=spec["commission_pct"],
            logistics_rub=spec["logistics_rub"],
            storage_rub_day=spec["storage_rub_day"],
            buyout_pct=spec["buyout_pct"],
            stock_qty=spec["stock_qty"],
            min_stock_days=spec["min_stock_days"],
            created_at=now,
            updated_at=now,
        )
        session.add(product)
        product_specs.append((product, spec))
    await session.flush()

    for product, _ in product_specs:
        products_by_sku[product.sku] = product

    rng = random.Random(42)
    today = date.today()
    metrics_batch: list[DailyMetric] = []

    for product, spec in product_specs:
        base_orders = spec["base_orders"]
        base_drr = spec["drr"]
        buyout_ratio = product.buyout_pct / 100.0

        for day_offset in range(59, -1, -1):
            metric_day = today - timedelta(days=day_offset)
            progress = (59 - day_offset) / 59.0
            trend_mult = 0.88 + 0.24 * progress
            weekday_mult = 1.15 if metric_day.weekday() in (4, 5, 6) else 0.96
            wave_mult = 1.0 + 0.08 * math.sin((59 - day_offset) / 4.0)
            noise = rng.uniform(0.86, 1.14)

            orders_qty = max(1, int(round(base_orders * trend_mult * weekday_mult * wave_mult * noise)))
            sales_qty = max(1, int(round(orders_qty * buyout_ratio)))
            if sales_qty > orders_qty:
                sales_qty = orders_qty
            returns_qty = orders_qty - sales_qty

            revenue_rub = round(sales_qty * product.price_rub, 2)
            cogs_rub = round(sales_qty * product.cost_rub, 2)
            commission_rub = round(revenue_rub * (product.commission_pct / 100.0), 2)
            logistics_rub = round(orders_qty * product.logistics_rub + returns_qty * 50.0, 2)
            stock_end = max(product.stock_qty, product.stock_qty + day_offset * max(1, int(base_orders * 0.25)))
            storage_rub = round(stock_end * product.storage_rub_day, 2)
            drr_day = base_drr * rng.uniform(0.92, 1.10)
            ad_spend_rub = round(revenue_rub * drr_day, 2)
            tax_rub = round(revenue_rub * 0.06, 2)
            net_profit_rub = round(
                revenue_rub
                - cogs_rub
                - commission_rub
                - logistics_rub
                - storage_rub
                - ad_spend_rub
                - tax_rub,
                2,
            )

            metrics_batch.append(
                DailyMetric(
                    workspace_id=workspace.id,
                    store_id=product.store_id,
                    product_id=product.id,
                    metric_date=metric_day,
                    orders_qty=orders_qty,
                    sales_qty=sales_qty,
                    returns_qty=returns_qty,
                    revenue_rub=revenue_rub,
                    ad_spend_rub=ad_spend_rub,
                    cogs_rub=cogs_rub,
                    commission_rub=commission_rub,
                    logistics_rub=logistics_rub,
                    storage_rub=storage_rub,
                    tax_rub=tax_rub,
                    net_profit_rub=net_profit_rub,
                    stock_end_qty=stock_end,
                )
            )
    session.add_all(metrics_batch)

    for comp in SEED_COMPETITORS:
        linked_product = products_by_sku.get(comp["sku"])
        watch = CompetitorWatch(
            workspace_id=workspace.id,
            product_id=linked_product.id if linked_product else None,
            title=comp["title"],
            marketplace=comp["marketplace"],
            url=comp["url"],
            css_selector=None,
            target_price_rub=comp["target_price_rub"],
            drop_threshold_pct=comp["drop_threshold_pct"],
            last_price_rub=comp["prices"][-1],
            in_stock=comp["in_stock"],
            last_checked_at=now - timedelta(hours=2),
            created_at=now - timedelta(days=7),
        )
        session.add(watch)
        await session.flush()

        for idx, price_val in enumerate(comp["prices"]):
            days_ago = len(comp["prices"]) - 1 - idx
            snap_in_stock = True if days_ago > 0 else comp["in_stock"]
            session.add(
                CompetitorSnapshot(
                    watch_id=watch.id,
                    price_rub=price_val,
                    in_stock=snap_in_stock,
                    checked_at=now - timedelta(days=days_ago, hours=2),
                )
            )

    for idx, (sku, author, rating, text, sentiment, tags, reply_text) in enumerate(SEED_REVIEWS):
        prod = products_by_sku[sku]
        created_ts = now - timedelta(days=max(1, 18 - idx), hours=idx % 5)
        session.add(
            Review(
                workspace_id=workspace.id,
                product_id=prod.id,
                marketplace=prod.marketplace,
                author_name=author,
                rating=rating,
                text=text,
                sentiment=sentiment,
                tags_json=json.dumps(tags, ensure_ascii=False),
                reply_text=reply_text,
                replied_at=(created_ts + timedelta(hours=3)) if reply_text else None,
                created_at=created_ts,
            )
        )

    for idx, (severity, category, title, message, meta) in enumerate(SEED_ALERTS):
        session.add(
            Alert(
                workspace_id=workspace.id,
                severity=severity,
                category=category,
                title=title,
                message=message,
                is_read=(idx >= 6),
                meta_json=json.dumps(meta, ensure_ascii=False),
                created_at=now - timedelta(hours=(idx + 1) * 3),
            )
        )

    await session.commit()
    return user, workspace, "owner"
