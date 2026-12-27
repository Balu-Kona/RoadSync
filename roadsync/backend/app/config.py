from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    app_env: str = "development"
    database_url: str = "postgresql+psycopg://roadsync:roadsync_dev_only@localhost:5432/roadsync"
    redis_url: str = "redis://localhost:6379/0"
    cors_origins: str = "http://localhost:8081"
    google_maps_api_key: str | None = None
    giphy_api_key: str | None = None
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

settings = Settings()
