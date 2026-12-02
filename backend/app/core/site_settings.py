import secrets

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import verify_password
from app.models.app_setting import AppSetting
from app.models.user import User

DEFAULT_OFFICE_ADDRESS = "Kantor Balai Desa Ngrowo"
DEFAULT_OFFICE_HOURS = "08.00–15.00 WIB, hari kerja"


def get_setting(db: Session, key: str) -> AppSetting | None:
    return db.query(AppSetting).filter(AppSetting.key == key).first()


def set_setting(db: Session, key: str, value: str, admin_id: int) -> None:
    setting = get_setting(db, key)
    if setting:
        setting.value = value
        setting.updated_by = admin_id
    else:
        db.add(AppSetting(key=key, value=value, updated_by=admin_id))


def get_public_settings(db: Session) -> dict[str, str | None]:
    contact_setting = get_setting(db, "public_contact")
    admin = db.query(User).filter(User.role == "admin").order_by(User.id_user.asc()).first()
    return {
        "public_contact": (
            contact_setting.value
            if contact_setting
            else admin.no_hp if admin and admin.no_hp else None
        ),
        "office_address": (
            get_setting(db, "office_address").value
            if get_setting(db, "office_address")
            else DEFAULT_OFFICE_ADDRESS
        ),
        "office_hours": (
            get_setting(db, "office_hours").value
            if get_setting(db, "office_hours")
            else DEFAULT_OFFICE_HOURS
        ),
    }


def verify_staff_pin(db: Session, candidate: str) -> bool:
    setting = get_setting(db, "staff_portal_pin_hash")
    if setting:
        return verify_password(candidate, setting.value)
    return secrets.compare_digest(candidate, get_settings().staff_portal_pin)
