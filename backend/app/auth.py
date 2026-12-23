import hashlib
import logging
import re
import secrets
import smtplib
from datetime import timedelta, timezone
from email.message import EmailMessage

import jwt
from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator
from pwdlib import PasswordHash
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .db import db_session, settings, utcnow
from .mail import deliver_message
from .models import PasswordReset, RefreshToken, Role, User

router = APIRouter(prefix="/auth", tags=["authentication"])
hasher = PasswordHash.recommended()
dummy_hash = hasher.hash(secrets.token_urlsafe(32))
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
cookie_name = "devil_refresh"


class Credentials(BaseModel):
    email: str = Field(max_length=254, pattern=EMAIL.pattern)
    password: str = Field(min_length=1, max_length=128)


class Registration(Credentials):
    name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=12, max_length=128)

    @field_validator("email")
    @classmethod
    def validated_email(cls,address):
        return normalized_email(address)


class Forgot(BaseModel):
    email: str = Field(max_length=254, pattern=EMAIL.pattern)

    @field_validator("email")
    @classmethod
    def validated_email(cls,address):
        return normalized_email(address)


class Reset(BaseModel):
    token: str = Field(min_length=30, max_length=128)
    password: str = Field(min_length=12, max_length=128)


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def normalized_email(address):
    try:
        return validate_email(address,check_deliverability=False,
                              test_environment=not settings.production).normalized.lower()
    except EmailNotValidError as error:
        raise ValueError("Enter a valid email address.") from error


def public_user(user, db):
    return dict(id=user.id, email=user.email, name=user.name, role=db.get(Role, user.role_id).name)


def user_from_request(request: Request, db: Session = Depends(db_session)):
    header = request.headers.get("authorization", "")
    if not header.startswith("Bearer ") or not settings.jwt_secret:
        return None
    try:
        claims = jwt.decode(header[7:], settings.jwt_secret, algorithms=["HS256"], audience="devil-store",
                            options={"require": ["sub", "exp", "aud", "sid"]})
        user_id,session_id=int(claims["sub"]),int(claims["sid"])
        return db.scalar(select(User).join(RefreshToken,RefreshToken.user_id==User.id).where(
            User.id==user_id,User.active.is_(True),RefreshToken.id==session_id,
            RefreshToken.revoked.is_(False),RefreshToken.expires_at>utcnow()))
    except (jwt.InvalidTokenError, ValueError, TypeError):
        return None


def required_user(user=Depends(user_from_request)):
    if not user:
        raise HTTPException(401, "Sign in to continue.")
    return user


def admin(user=Depends(required_user), db=Depends(db_session)):
    if db.get(Role, user.role_id).name != "admin":
        raise HTTPException(403, "Administrator access is required.")
    return user


def issue(user, response, db):
    if len(settings.jwt_secret) < 32:
        raise HTTPException(503, "Authentication is unavailable.")
    token = secrets.token_urlsafe(48)
    record=RefreshToken(user_id=user.id, digest=digest(token), expires_at=utcnow() + timedelta(days=14))
    db.add(record)
    db.flush()
    db.commit()
    response.set_cookie(cookie_name, token, max_age=14*86400, httponly=True, secure=settings.production, samesite="strict", path="/api/auth")
    response.set_cookie("devil_session", "1", max_age=14*86400, secure=settings.production, samesite="strict", path="/")
    response.headers["Cache-Control"] = "no-store"
    access = jwt.encode(dict(sub=str(user.id), sid=str(record.id), aud="devil-store", exp=(utcnow()+timedelta(minutes=15)).replace(tzinfo=timezone.utc)), settings.jwt_secret, algorithm="HS256")
    return dict(access_token=access, user=public_user(user, db))


@router.post("/register", status_code=201)
def register(payload: Registration, response: Response, db=Depends(db_session)):
    from sqlalchemy.exc import IntegrityError
    role = db.scalar(select(Role).where(Role.name == "customer"))
    user = User(name=payload.name.strip(), email=payload.email.strip().lower(), password_hash=hasher.hash(payload.password), role_id=role.id)
    if len(user.name) < 2:
        raise HTTPException(422, "Enter your name.")
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(409, "That email is already registered.")
    return issue(user, response, db)


@router.post("/login")
def login(payload: Credentials, response: Response, db=Depends(db_session)):
    user = db.scalar(select(User).where(User.email == payload.email.lower()))
    if not hasher.verify(payload.password, user.password_hash if user else dummy_hash) or not user or not user.active:
        raise HTTPException(401, "Email or password is incorrect.")
    verified_hash=user.password_hash
    user=db.scalar(select(User).where(User.id==user.id).with_for_update().execution_options(populate_existing=True))
    if not user or not user.active or user.password_hash!=verified_hash:
        raise HTTPException(401, "Email or password is incorrect.")
    return issue(user, response, db)


@router.post("/refresh")
def refresh(request: Request, response: Response, db=Depends(db_session)):
    token = request.cookies.get(cookie_name)
    fingerprint=digest(token) if token else None
    owner=db.scalar(select(RefreshToken.user_id).where(RefreshToken.digest==fingerprint)) if fingerprint else None
    user=db.scalar(select(User).where(User.id==owner).with_for_update()) if owner else None
    record=db.scalar(select(RefreshToken).where(RefreshToken.digest==fingerprint).with_for_update()) if user else None
    if not record or record.revoked or record.expires_at <= utcnow():
        raise HTTPException(401, "Your session has ended.")
    if not user.active:
        raise HTTPException(401, "Your session has ended.")
    record.revoked = True
    return issue(user, response, db)


@router.post("/logout")
def logout(request: Request, response: Response, db=Depends(db_session)):
    token = request.cookies.get(cookie_name)
    record = db.scalar(select(RefreshToken).where(RefreshToken.digest == digest(token)).with_for_update()) if token else None
    if record:
        record.revoked = True
        db.commit()
    response.delete_cookie(cookie_name, path="/api/auth", secure=settings.production, httponly=True, samesite="strict")
    response.delete_cookie("devil_session", path="/", secure=settings.production, samesite="strict")
    return {"ok": True}


def send_reset_email(address,link):
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = settings.smtp_from,address,"Reset your Devil Store password"
    message.set_content(f"Open this link within 30 minutes to reset your password.\n{link}")
    try:
        deliver_message(message)
    except (OSError,smtplib.SMTPException,ValueError):
        logging.getLogger(__name__).warning("Password reset email delivery failed.")


@router.post("/forgot")
def forgot(payload: Forgot, tasks: BackgroundTasks, db=Depends(db_session)):
    if settings.production and not (settings.smtp_host and settings.smtp_from):
        return {"ok":True}
    address=payload.email
    user = db.scalar(select(User).where(User.email == address, User.active.is_(True)))
    if user:
        token = secrets.token_urlsafe(40)
        db.add(PasswordReset(user_id=user.id, digest=digest(token), expires_at=utcnow()+timedelta(minutes=30)))
        db.commit()
        link = f"{settings.site_url}/reset-password?token={token}"
        if settings.smtp_host and settings.smtp_from:
            tasks.add_task(send_reset_email,address,link)
        elif not settings.production:
            directory = settings_root()
            with (directory / "reset-outbox.txt").open("a", encoding="utf-8") as outbox:
                outbox.write(f"{user.email} {link}\n")
    return {"ok": True}


def settings_root():
    from .db import ROOT
    directory = ROOT / ".run"
    directory.mkdir(exist_ok=True)
    return directory


@router.post("/reset")
def reset(payload: Reset, db=Depends(db_session)):
    fingerprint=digest(payload.token)
    owner=db.scalar(select(PasswordReset.user_id).where(PasswordReset.digest==fingerprint))
    user=db.scalar(select(User).where(User.id==owner).with_for_update()) if owner else None
    token=db.scalar(select(PasswordReset).where(PasswordReset.digest==fingerprint).with_for_update()) if user else None
    if not token or token.used or token.expires_at <= utcnow() or not user.active:
        raise HTTPException(422, "This password reset link is invalid or expired.")
    user.password_hash = hasher.hash(payload.password)
    db.execute(update(PasswordReset).where(PasswordReset.user_id==user.id).values(used=True))
    db.execute(update(RefreshToken).where(RefreshToken.user_id==user.id).values(revoked=True))
    db.commit()
    return {"ok": True}

