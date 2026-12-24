from contextlib import contextmanager
from datetime import datetime, timezone
from email.utils import parseaddr
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from email_validator import EmailNotValidError, validate_email
from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore", hide_input_in_errors=True)
    vercel: bool = False
    app_env: Literal["development", "test", "production"] = "development"
    database_url: str = Field("mysql+pymysql://devil_store@127.0.0.1/devil_store",repr=False)
    jwt_secret: str = Field("",repr=False)
    site_url: str = "http://127.0.0.1:5173"
    cors_origins: str = "http://127.0.0.1:5173,http://localhost:5173"
    trust_proxy_client_ip: bool = False
    razorpay_key_id: str = ""
    razorpay_key_secret: str = Field("",repr=False)
    razorpay_webhook_secret: str = Field("",repr=False)
    razorpay_mode: Literal["auto", "disabled", "test", "live"] = "auto"
    smtp_host: str = ""
    smtp_port: int = Field(587,ge=1,le=65535)
    smtp_username: str = ""
    smtp_password: str = Field("",repr=False)
    smtp_from: str = ""
    smtp_tls_mode: Literal["starttls", "implicit"] = "starttls"
    cloudinary_url: str = Field("",repr=False)
    dev_admin_email: str = "admin@devilstore.test"
    dev_admin_password: str = Field("",repr=False)
    dev_customer_email: str = "customer@devilstore.test"
    dev_customer_password: str = Field("",repr=False)

    @property
    def production(self):
        return self.app_env == "production"

    @property
    def online_payments(self):
        return self.razorpay_mode != "disabled" and bool(self.razorpay_key_id and self.razorpay_key_secret)

    @model_validator(mode="after")
    def validate_deployment(self):
        if self.vercel and not self.cloudinary_url:
            raise ValueError("Vercel deployments require CLOUDINARY_URL for persistent uploads.")
        if self.razorpay_key_id.startswith("rzp_live_") and self.online_payments and (
            not self.production or self.razorpay_mode != "live"
        ):
            raise ValueError("Live payment keys require explicit production live mode.")
        if self.razorpay_mode in ("test", "live"):
            if (not self.online_payments or not self.razorpay_key_id.startswith(f"rzp_{self.razorpay_mode}_")
                or not self.razorpay_webhook_secret or self.razorpay_webhook_secret == self.razorpay_key_secret):
                raise ValueError("Configure matching Razorpay credentials and a separate webhook secret.")
        if bool(self.smtp_host)!=bool(self.smtp_from) or bool(self.smtp_username)!=bool(self.smtp_password):
            raise ValueError("Configure the SMTP host and sender together, with both authentication fields if used.")
        if self.smtp_from:
            try:
                validate_email(parseaddr(self.smtp_from)[1],check_deliverability=False)
            except EmailNotValidError:
                raise ValueError("Configure a valid SMTP sender.") from None
        if self.production:
            def secure_origin(value):
                url = urlsplit(value)
                return (url.scheme == "https" and url.hostname and url.hostname not in {"localhost", "127.0.0.1"}
                        and not (url.username or url.password or url.path or url.query or url.fragment))

            if len(self.jwt_secret) < 32 or self.razorpay_mode == "auto":
                raise ValueError("Production requires a generated JWT secret and an explicit Razorpay mode.")
            origins = [value.strip() for value in self.cors_origins.split(",")]
            if not secure_origin(self.site_url) or self.site_url not in origins or not all(map(secure_origin, origins)):
                raise ValueError("Production SITE_URL and CORS_ORIGINS must contain trusted HTTPS origins.")
            if self.dev_admin_password or self.dev_customer_password:
                raise ValueError("Remove development account passwords from the production environment.")
        return self


settings = Settings()
engine = create_engine(settings.database_url, isolation_level="READ COMMITTED",
                       pool_pre_ping=True, pool_recycle=1800, hide_parameters=True)
Session = sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def utcnow():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def db_session():
    with Session() as session:
        yield session


@contextmanager
def database():
    with Session.begin() as session:
        yield session

