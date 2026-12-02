from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_admin
from app.core.security import hash_password, verify_password
from app.core.site_settings import get_public_settings, get_setting, set_setting
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.user import User
from app.schemas.site_settings import PublicSiteSettingsUpdate, StaffPortalPinUpdate

router = APIRouter()


@router.get("/public")
def read_public_site_settings(db: Session = Depends(get_db)):
    return get_public_settings(db)


@router.get("/admin")
def read_admin_site_settings(
    db: Session = Depends(get_db),
    _current_admin: dict = Depends(get_current_admin),
):
    settings = get_public_settings(db)
    return {
        **settings,
        "staff_pin_configured": bool(get_setting(db, "staff_portal_pin_hash")),
    }


@router.put("/admin")
def update_public_site_settings(
    data: PublicSiteSettingsUpdate,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    admin_id = current_admin.get("id_user")
    values = data.model_dump()
    for key, value in values.items():
        set_setting(db, key, value, admin_id)

    db.add(AuditLog(
        id_user=admin_id,
        aktivitas="Admin memperbarui informasi kontak dan pelayanan desa.",
    ))
    db.commit()
    return get_public_settings(db)


@router.put("/admin/staff-pin")
def update_staff_portal_pin(
    data: StaffPortalPinUpdate,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    admin = db.query(User).filter(
        User.id_user == current_admin.get("id_user"),
        User.role == "admin",
        User.is_active.is_(True),
    ).first()
    if not admin or not verify_password(data.current_password, admin.password_hash):
        raise HTTPException(status_code=401, detail="Password admin saat ini tidak sesuai.")

    set_setting(
        db,
        "staff_portal_pin_hash",
        hash_password(data.new_staff_pin),
        admin.id_user,
    )
    db.add(AuditLog(
        id_user=admin.id_user,
        aktivitas="Admin mengganti PIN Portal Petugas.",
    ))
    db.commit()
    return {"status": "success", "message": "PIN Portal Petugas berhasil diperbarui."}
