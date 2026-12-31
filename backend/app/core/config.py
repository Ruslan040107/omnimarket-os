from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "OmniMarket OS"
    app_version: str = "1.0.0"
    database_url: str = "sqlite+aiosqlite:///./omnimarket.db"
    jwt_secret: str = "omnimarket-dev-jwt-secret-change-in-production"
    jwt_expire_minutes: int = 60 * 24 * 7
    master_key: str = "omnimarket-dev-master-key-change-in-production"
    redis_url: str | None = None
    openai_api_key: str | None = None
    openai_base_url: str = "https://api.openai.com/v1"
    openai_model: str = "gpt-4o-mini"
    telegram_bot_token: str | None = None
    telegram_chat_id: str | None = None
    cors_origins: str = "*"


@lru_cache
def get_settings() -> Settings:
    return Settings()
