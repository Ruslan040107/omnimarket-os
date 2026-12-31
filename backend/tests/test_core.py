import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import decrypt_secret, encrypt_secret
from app.core.security import (
    create_access_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.models.tables import (
    Alert,
    CompetitorSnapshot,
    CompetitorWatch,
    DailyMetric,
    Product,
    Review,
    Store,
)
from app.services.seeder import DEMO_EMAIL, DEMO_PASSWORD, seed_demo_workspace


def test_password_and_jwt_and_crypto():
    pw_hash = hash_password("secret-pass-42")
    assert verify_password("secret-pass-42", pw_hash) is True
    assert verify_password("wrong-pass", pw_hash) is False

    token = create_access_token(subject=7, workspace_id=3, role="owner", expires_minutes=10)
    payload = decode_token(token)
    assert payload["sub"] == "7"
    assert payload["wid"] == 3
    assert payload["role"] == "owner"

    with pytest.raises(ValueError):
        decode_token(token + "tampered")

    encrypted = encrypt_secret("wb-api-token-12345")
    assert encrypted != "wb-api-token-12345"
    assert decrypt_secret(encrypted) == "wb-api-token-12345"


async def test_health_endpoint(client):
    resp = await client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {
        "status": "ok",
        "service": "omnimarket-os",
        "version": "1.0.0",
    }


async def test_register_login_and_me(client):
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "seller@example.ru",
            "password": "strongpassword",
            "full_name": "Иван Петров",
            "workspace_name": "ИП Петров WB",
            "tax_system": "usn6",
        },
    )
    assert reg.status_code == 201
    reg_data = reg.json()
    assert reg_data["token_type"] == "bearer"
    assert reg_data["user"]["email"] == "seller@example.ru"
    assert reg_data["workspace"]["plan"] == "free"
    assert reg_data["role"] == "owner"

    dup = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "seller@example.ru",
            "password": "strongpassword",
            "full_name": "Иван Петров",
        },
    )
    assert dup.status_code == 409

    login_bad = await client.post(
        "/api/v1/auth/login",
        json={"email": "seller@example.ru", "password": "wrong"},
    )
    assert login_bad.status_code == 401

    login_ok = await client.post(
        "/api/v1/auth/login",
        json={"email": "seller@example.ru", "password": "strongpassword"},
    )
    assert login_ok.status_code == 200
    token = login_ok.json()["access_token"]

    me = await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "seller@example.ru"
    assert me.json()["role"] == "owner"


async def test_demo_seed_idempotent_and_counts(client, db_session: AsyncSession):
    resp1 = await client.post("/api/v1/auth/demo")
    assert resp1.status_code == 200
    data1 = resp1.json()
    assert data1["user"]["email"] == DEMO_EMAIL
    assert data1["workspace"]["name"] == "Селлер Плюс · WB & Ozon"

    resp2 = await client.post("/api/v1/auth/demo")
    assert resp2.status_code == 200
    assert resp2.json()["workspace"]["id"] == data1["workspace"]["id"]

    user_again, ws_again, role_again = await seed_demo_workspace(db_session)
    assert user_again.email == DEMO_EMAIL
    assert role_again == "owner"

    ws_id = ws_again.id
    stores_count = (await db_session.execute(select(func.count(Store.id)).where(Store.workspace_id == ws_id))).scalar_one()
    products_count = (await db_session.execute(select(func.count(Product.id)).where(Product.workspace_id == ws_id))).scalar_one()
    metrics_count = (await db_session.execute(select(func.count(DailyMetric.id)).where(DailyMetric.workspace_id == ws_id))).scalar_one()
    watches_count = (await db_session.execute(select(func.count(CompetitorWatch.id)).where(CompetitorWatch.workspace_id == ws_id))).scalar_one()
    snaps_count = (await db_session.execute(select(func.count(CompetitorSnapshot.id)))).scalar_one()
    reviews_count = (await db_session.execute(select(func.count(Review.id)).where(Review.workspace_id == ws_id))).scalar_one()
    alerts_count = (await db_session.execute(select(func.count(Alert.id)).where(Alert.workspace_id == ws_id))).scalar_one()

    assert stores_count == 2
    assert products_count == 12
    assert metrics_count == 12 * 60
    assert watches_count == 6
    assert snaps_count == 6 * 7
    assert reviews_count == 18
    assert alerts_count == 8

    login_demo = await client.post(
        "/api/v1/auth/login",
        json={"email": DEMO_EMAIL, "password": DEMO_PASSWORD},
    )
    assert login_demo.status_code == 200


async def test_workspace_members_and_rbac(client, demo_auth):
    headers = demo_auth["headers"]

    listed = await client.get("/api/v1/workspaces/members", headers=headers)
    assert listed.status_code == 200
    assert len(listed.json()) == 2

    created = await client.post(
        "/api/v1/workspaces/members",
        headers=headers,
        json={
            "email": "analyst@omnimarket.ru",
            "full_name": "Дмитрий Аналитик",
            "role": "analyst",
            "password": "analystpassword",
        },
    )
    assert created.status_code == 201
    member_id = created.json()["id"]
    assert created.json()["role"] == "analyst"

    analyst_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "analyst@omnimarket.ru", "password": "analystpassword"},
    )
    assert analyst_login.status_code == 200
    analyst_headers = {"Authorization": f"Bearer {analyst_login.json()['access_token']}"}

    forbidden_store = await client.post(
        "/api/v1/stores",
        headers=analyst_headers,
        json={"marketplace": "wb", "name": "Forbidden Store", "api_token": "tok"},
    )
    assert forbidden_store.status_code == 403

    updated = await client.patch(
        f"/api/v1/workspaces/members/{member_id}",
        headers=headers,
        json={"role": "manager"},
    )
    assert updated.status_code == 200
    assert updated.json()["role"] == "manager"


async def test_stores_crud_and_sync(client, demo_auth, db_session: AsyncSession):
    headers = demo_auth["headers"]

    listed = await client.get("/api/v1/stores", headers=headers)
    assert listed.status_code == 200
    assert len(listed.json()) == 2

    created = await client.post(
        "/api/v1/stores",
        headers=headers,
        json={
            "marketplace": "ozon",
            "name": "ИП Морозов · Ozon Тест",
            "api_token": "ozon-secret-live-token",
            "is_demo": False,
        },
    )
    assert created.status_code == 201
    store_data = created.json()
    assert store_data["has_token"] is True
    store_id = store_data["id"]

    db_store = (await db_session.execute(select(Store).where(Store.id == store_id))).scalar_one()
    assert db_store.api_token_encrypted != "ozon-secret-live-token"
    assert decrypt_secret(db_store.api_token_encrypted) == "ozon-secret-live-token"

    synced = await client.post(f"/api/v1/stores/{store_id}/sync", headers=headers)
    assert synced.status_code == 200
    assert synced.json()["status"] == "synced"

    deleted = await client.delete(f"/api/v1/stores/{store_id}", headers=headers)
    assert deleted.status_code == 204


async def test_billing_flow_and_api_keys(client, demo_auth):
    headers = demo_auth["headers"]

    plans = await client.get("/api/v1/billing/plans")
    assert plans.status_code == 200
    assert len(plans.json()) == 3

    inv = await client.post(
        "/api/v1/billing/invoices",
        headers=headers,
        json={"plan": "agency"},
    )
    assert inv.status_code == 201
    inv_data = inv.json()
    assert inv_data["status"] == "pending"
    assert inv_data["amount_rub"] == 4990
    assert inv_data["sbp_qr_payload"].startswith("https://qr.nspk.ru/")

    confirmed = await client.post(
        f"/api/v1/billing/invoices/{inv_data['id']}/confirm",
        headers=headers,
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["invoice"]["status"] == "paid"
    assert confirmed.json()["workspace_plan"] == "agency"

    invoices = await client.get("/api/v1/billing/invoices", headers=headers)
    assert invoices.status_code == 200
    assert len(invoices.json()) == 1

    created_key = await client.post(
        "/api/v1/api-keys",
        headers=headers,
        json={"name": "Python SDK CI"},
    )
    assert created_key.status_code == 201
    key_data = created_key.json()
    raw_key = key_data["api_key"]
    assert raw_key.startswith("om_live_")

    me_via_key = await client.get("/api/v1/auth/me", headers={"X-API-Key": raw_key})
    assert me_via_key.status_code == 200
    assert me_via_key.json()["workspace"]["plan"] == "agency"

    listed_keys = await client.get("/api/v1/api-keys", headers=headers)
    assert listed_keys.status_code == 200
    assert len(listed_keys.json()) == 1
    assert listed_keys.json()[0]["last_used_at"] is not None

    revoked = await client.delete(f"/api/v1/api-keys/{key_data['id']}", headers=headers)
    assert revoked.status_code == 204

    me_after_revoke = await client.get("/api/v1/auth/me", headers={"X-API-Key": raw_key})
    assert me_after_revoke.status_code == 401
