from contextlib import asynccontextmanager
import importlib
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import auth, billing, keys, stores, workspaces
from app.core.config import get_settings
from app.db.session import init_db

logger = logging.getLogger(__name__)

OPTIONAL_ENGINE_MODULES = (
    "app.api.analytics",
    "app.api.products",
    "app.api.competitors",
    "app.api.ai",
    "app.api.alerts",
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    await init_db()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.get("/health", tags=["system"])
    async def health() -> dict[str, str]:
        return {
            "status": "ok",
            "service": "omnimarket-os",
            "version": settings.app_version,
        }

    application.include_router(auth.router)
    application.include_router(workspaces.router)
    application.include_router(stores.router)
    application.include_router(billing.router)
    application.include_router(keys.router)

    for module_name in OPTIONAL_ENGINE_MODULES:
        try:
            module = importlib.import_module(module_name)
        except ModuleNotFoundError as exc:
            if exc.name == module_name:
                continue
            raise
        router = getattr(module, "router", None)
        if router is not None:
            application.include_router(router)
        else:
            logger.warning("Engine router module %s does not expose 'router'", module_name)

    return application


app = create_app()
