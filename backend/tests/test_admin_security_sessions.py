import asyncio
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_current_user
from app.api.routes.auth import (
    change_admin_password,
    get_admin_security,
    login,
    revoke_admin_sessions,
    update_admin_login_alert,
)
from app.core.security import hash_password, verify_password, verify_token
from app.db.base import Base
from app.models import AdminLoginSession, AuditLog, NotificationHistory, User
from app.schemas.auth import AdminLoginAlertUpdate, AdminPasswordChange


def create_test_session():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    return sessionmaker(bind=engine)()


def create_admin(db):
    admin = User(
        nik="0000000000000011",
        username="admin_desa",
        nama_lengkap="Admin Desa",
        password_hash=hash_password("password-awal"),
        role="admin",
    )
    db.add(admin)
    db.commit()
    return admin


class LoginRequest:
    headers = {
        "content-type": "application/json",
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64) Chrome/120.0.0.0 Safari/537.36",
    }

    def __init__(self, host="192.168.1.10"):
        self.client = SimpleNamespace(host=host)

    async def json(self):
        return {"username": "admin_desa", "password": "password-awal"}


def test_admin_login_records_sessions_and_notifies_only_for_new_device_or_ip():
    db = create_test_session()
    try:
        admin = create_admin(db)
        first = asyncio.run(login(LoginRequest(), db))
        first_token = verify_token(first["access_token"])
        assert first_token["jti"]
        assert first_token["session_version"] == admin.session_version
        assert db.query(AdminLoginSession).count() == 1
        assert db.query(NotificationHistory).filter_by(id_user=admin.id_user).count() == 1

        asyncio.run(login(LoginRequest(), db))
        assert db.query(AdminLoginSession).count() == 2
        assert db.query(NotificationHistory).filter_by(id_user=admin.id_user).count() == 1

        asyncio.run(login(LoginRequest(host="192.168.1.11"), db))
        assert db.query(AdminLoginSession).count() == 3
        assert db.query(NotificationHistory).filter_by(id_user=admin.id_user).count() == 2
    finally:
        db.close()


def test_admin_security_lists_current_session_and_revokes_all_tokens():
    db = create_test_session()
    try:
        admin = create_admin(db)
        login_result = asyncio.run(login(LoginRequest(), db))
        claims = verify_token(login_result["access_token"])

        security = get_admin_security(claims, db)
        assert security["current_session_registered"] is True
        assert len(security["active_sessions"]) == 1
        assert security["active_sessions"][0]["status"] == "current"
        assert security["login_history"][0]["ip_address"] == "192.168.1.10"

        result = revoke_admin_sessions(claims, db)
        assert result["revoked_sessions"] == 1
        assert db.query(User).filter_by(id_user=admin.id_user).one().session_version == 1
        assert db.query(AdminLoginSession).one().revoked_at is not None
        assert db.query(AuditLog).filter(AuditLog.aktivitas.contains("mengakhiri semua sesi")).count() == 1

        with pytest.raises(HTTPException) as error:
            get_current_user(login_result["access_token"], db)
        assert error.value.status_code == 401
        assert error.value.detail == "Sesi tidak aktif. Silakan masuk kembali."
    finally:
        db.close()


def test_admin_can_disable_login_alerts_and_change_password_with_session_revocation():
    db = create_test_session()
    try:
        admin = create_admin(db)
        login_result = asyncio.run(login(LoginRequest(), db))
        claims = verify_token(login_result["access_token"])
        session = db.query(AdminLoginSession).one()

        preference = update_admin_login_alert(AdminLoginAlertUpdate(enabled=False), claims, db)
        assert preference["login_alert_enabled"] is False
        asyncio.run(login(LoginRequest(host="192.168.1.12"), db))
        assert db.query(NotificationHistory).filter_by(id_user=admin.id_user).count() == 1

        with pytest.raises(HTTPException) as error:
            change_admin_password(
                AdminPasswordChange(current_password="wrong-password", new_password="password-baru"),
                claims,
                db,
            )
        assert error.value.status_code == 401

        result = change_admin_password(
            AdminPasswordChange(current_password="password-awal", new_password="password-baru"),
            claims,
            db,
        )
        assert result["revoked_sessions"] == 2
        refreshed_admin = db.query(User).filter_by(id_user=admin.id_user).one()
        assert refreshed_admin.session_version == 1
        assert verify_password("password-baru", refreshed_admin.password_hash)
        assert session.revoked_at is not None
    finally:
        db.close()
