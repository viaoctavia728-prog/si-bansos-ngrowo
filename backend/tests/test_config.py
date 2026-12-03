import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_staff_portal_pin_rejects_empty_and_whitespace_values():
    for pin in ("", "   "):
        with pytest.raises(ValidationError):
            Settings(staff_portal_pin=pin)


def test_staff_portal_pin_is_required(monkeypatch):
    monkeypatch.delenv("STAFF_PORTAL_PIN", raising=False)
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_staff_portal_pin_is_trimmed():
    settings = Settings(staff_portal_pin="  local-pin  ")
    assert settings.staff_portal_pin == "local-pin"


def test_mysql_url_uses_pymysql_driver():
    settings = Settings(
        database_url="mysql://user:password@mysql:3306/app",
        staff_portal_pin="local-pin",
        _env_file=None,
    )
    assert settings.database_url == "mysql+pymysql://user:password@mysql:3306/app"


def test_admin_initial_password_is_optional():
    settings = Settings(staff_portal_pin="local-pin", _env_file=None)
    assert settings.admin_initial_password == ""
