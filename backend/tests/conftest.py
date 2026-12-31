from collections.abc import AsyncGenerator
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token
from app.db.base import Base
from app.db.session import get_db, make_engine, make_session_factory
from app.main import create_app
from app.services.seeder import seed_demo_workspace


@pytest.fixture
async def db_session_factory(tmp_path: Path):
    db_file = tmp_path / "test_omnimarket.db"
    test_engine = make_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")
    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = make_session_factory(test_engine)
    yield factory
    await test_engine.dispose()


@pytest.fixture
async def db_session(db_session_factory) -> AsyncGenerator[AsyncSession, None]:
    async with db_session_factory() as session:
        yield session


@pytest.fixture
async def test_app(db_session_factory):
    application = create_app()

    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with db_session_factory() as session:
            yield session

    application.dependency_overrides[get_db] = _override_get_db
    yield application
    application.dependency_overrides.clear()


@pytest.fixture
async def client(test_app) -> AsyncGenerator[httpx.AsyncClient, None]:
    transport = httpx.ASGITransport(app=test_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac


@pytest.fixture
async def demo_auth(db_session: AsyncSession) -> dict:
    user, workspace, role = await seed_demo_workspace(db_session)
    token = create_access_token(subject=user.id, workspace_id=workspace.id, role=role)
    return {
        "user": user,
        "workspace": workspace,
        "role": role,
        "token": token,
        "headers": {"Authorization": f"Bearer {token}"},
    }
