# OmniMarket OS

Операционная система и B2B SaaS-платформа аналитики, юнит-экономики, мониторинга конкурентов и ИИ-автоматизации для селлеров Wildberries и Ozon.

Платформа работает полностью локально из коробки (SQLite + встроенный демо-кабинет на 60 дней истории, детерминированный аналитический ИИ без внешних ключей) и готова к продакшен-развертыванию на PostgreSQL, Redis, Nginx и Docker Compose.

## Архитектура

```mermaid
flowchart LR
    Browser["Frontend SPA (React 19 + Vite + Tailwind v4)"] -->|"HTTP /api/v1 & WS /api/v1/ws"| Nginx["Nginx Reverse Proxy"]
    SDK["Python SDK & CLI (omnimarket-sdk)"] -->|"X-API-Key / Bearer JWT"| Backend["Backend API (FastAPI + SQLAlchemy 2.0)"]
    Nginx --> Backend
    Backend --> DB[("PostgreSQL 16 / SQLite")]
    Backend --> Redis[("Redis 7 (optional)")]
    Worker["Background Worker (worker.app.runner)"] --> DB
    Worker --> Redis
    Worker -->|"Telegram Bot API (optional)"| TG["Telegram Digest & Alerts"]
    Backend -->|"OpenAI-compatible API (optional)"| LLM["LLM Provider"]
```

## Возможности платформы

| Модуль | Что делает | Ключевые эндпоинты |
| --- | --- | --- |
| **Дашборд P&L и ABC** | Выручка, чистая прибыль, маржа %, ДРР %, динамика по дням, ABC-анализ SKU и прогноз остатков | `GET /api/v1/analytics/overview` |
| **Юнит-экономика SKU** | Живой калькулятор прибыли, маржи, ROI и точки безубыточности с учетом выкупа, обратной логистики, хранения и налогов (`УСН 6%`, `НПД 4%`, `УСН 15%`) | `POST /api/v1/products/unit-economics/calc` |
| **Прайс-листы поставщиков** | Массовый импорт CSV (`sku,cost_rub`) с расчетом диффа себестоимости по SKU | `POST /api/v1/products/import-pricelist` |
| **Радар конкурентов** | Асинхронный трекинг цен и наличия (`httpx` + `BeautifulSoup4`), история снимков, алерты на демпинг и Out of stock | `GET/POST /api/v1/competitors`, `POST /api/v1/competitors/{id}/check` |
| **ИИ-аналитик (Zero-Hallucination)** | Ответы на вопросы по данным БД с пост-проверкой всех чисел (`verified=true`) и списком SQL-цитат | `POST /api/v1/ai/copilot/ask` |
| **SEO и автоответы на отзывы** | Генерация SEO-карточек для WB/Ozon, классификация отзывов по тональности и тегам, пакетные ответы | `POST /api/v1/ai/seo/generate`, `POST /api/v1/ai/reviews/batch-reply` |
| **Кабинеты, RBAC, СБП и API-ключи** | Шифрование токенов (Fernet), роли (`owner`/`manager`/`analyst`), инвойсы СБП, ключи `om_live_...` | `/api/v1/stores`, `/api/v1/workspaces/members`, `/api/v1/billing`, `/api/v1/api-keys` |
| **Фоновый воркер и WebSocket** | Периодический скан конкурентов и критических остатков, live-алерты по WebSocket, утренний дайджест в Telegram | `WS /api/v1/ws/alerts`, `python -m worker.app.runner` |

## Быстрый старт (локально)

### 1. Backend

```powershell
cd backend
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\alembic upgrade head
.venv\Scripts\uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 2. Frontend

```powershell
cd frontend
npm install
npm run dev -- --port 5173
```

Или одной командой из корня репозитория (Windows PowerShell):

```powershell
.\scripts\dev.ps1
```

Откройте `http://localhost:5173` и нажмите **"Войти в демо-кабинет"** - система автоматически создаст демо-пространство с 2 кабинетами (WB и Ozon), 12 SKU и 60 днями метрик.

### 3. Фоновый воркер (один цикл проверки)

```powershell
$env:DATABASE_URL = "sqlite+aiosqlite:///./backend/omnimarket.db"
backend\.venv\Scripts\python -m worker.app.runner --once
```

## Запуск через Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

После запуска:
- Frontend (через Nginx): `http://localhost:3000`
- Backend API и Swagger UI: `http://localhost:8000/docs`

## Python SDK и CLI

Установка SDK локально:

```bash
pip install -e ./sdk
```

Пример использования в коде:

```python
from omnimarket_sdk import OmniMarketClient

with OmniMarketClient(base_url="http://127.0.0.1:8000", api_key="om_live_...") as client:
    overview = client.overview(days=30)
    print(overview.kpis.revenue_rub, overview.kpis.margin_pct)

    econ = client.calc_unit_economics(
        price_rub=3290,
        cost_rub=1150,
        commission_pct=18,
        logistics_rub=140,
        tax_system="usn6",
    )
    print(econ.net_profit_rub, econ.roi_pct)

    reply = client.ask_copilot("Какие товары тянут прибыль вниз?", days=30)
    print(reply.verified, reply.answer)
```

Использование CLI:

```bash
python -m omnimarket_sdk.cli summary --base-url http://127.0.0.1:8000 --demo
python -m omnimarket_sdk.cli ask "Где критические остатки?" --base-url http://127.0.0.1:8000 --demo
```

## Тесты и CI

```powershell
# Backend тесты
cd backend
.venv\Scripts\pytest -v

# Python SDK тесты
cd ..
$env:PYTHONPATH = "sdk"
backend\.venv\Scripts\pytest sdk/tests/test_sdk.py -v

# Frontend проверка типов и сборка
cd frontend
npx tsc --noEmit; npm run build
```

В репозитории настроен GitHub Actions workflow (`.github/workflows/ci.yml`) с тремя независимыми джобами: `backend-tests` (Alembic + pytest), `sdk-tests` (pytest) и `frontend-build` (TypeScript + Vite build).
