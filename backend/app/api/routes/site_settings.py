import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_admin
from app.core.security import hash_password, verify_password
from app.core.site_settings import get_public_settings, get_setting, set_setting
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.bansos import DataBansos
from app.models.user import User
from app.schemas.site_settings import BansosProgramsUpdate, PublicSiteSettingsUpdate, StaffPortalPinUpdate

router = APIRouter()

DEFAULT_BANSOS_PROGRAMS = [
    {"id": "PKH", "name": "PKH", "full_name": "Program Keluarga Harapan", "icon": "diversity_1", "is_active": True},
    {"id": "BPNT", "name": "BPNT", "full_name": "Bantuan Pangan Non-Tunai (Sembako)", "icon": "shopping_bag", "is_active": True},
    {"id": "BLT Desa", "name": "BLT Desa", "full_name": "Bantuan Langsung Tunai Dana Desa", "icon": "payments", "is_active": True},
    {"id": "BST", "name": "BST", "full_name": "Bantuan Sosial Tunai", "icon": "account_balance_wallet", "is_active": True},
    {"id": "Bansos Beras CPP", "name": "Bansos Beras CPP", "full_name": "Cadangan Pangan Pemerintah 10 Kg", "icon": "inventory_2", "is_active": True},
]


def read_bansos_programs(db: Session, include_inactive: bool = False):
    setting = get_setting(db, "bansos_programs")
    programs = [dict(program) for program in DEFAULT_BANSOS_PROGRAMS]
    if setting:
        try:
            stored = json.loads(setting.value)
            if isinstance(stored, list):
                programs = stored
        except (TypeError, json.JSONDecodeError):
            pass
    else:
        known = {program["id"].casefold() for program in programs}
        existing_names = db.query(DataBansos.jenis_bansos).filter(
            DataBansos.is_active.is_(True),
            DataBansos.jenis_bansos.is_not(None),
        ).distinct().all()
        for (program_name,) in existing_names:
            if not program_name or program_name.casefold() in known or program_name.casefold() == "desil tidak sesuai":
                continue
            programs.append({
                "id": program_name,
                "name": program_name,
                "full_name": program_name,
                "icon": "volunteer_activism",
                "is_active": True,
            })
            known.add(program_name.casefold())
    return programs if include_inactive else [program for program in programs if program.get("is_active", True)]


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


@router.get("/programs")
def read_public_bansos_programs(db: Session = Depends(get_db)):
    return read_bansos_programs(db)


@router.get("/admin/programs")
def read_admin_bansos_programs(
    db: Session = Depends(get_db),
    _current_admin: dict = Depends(get_current_admin),
):
    return read_bansos_programs(db, include_inactive=True)


@router.put("/admin/programs")
def update_bansos_programs(
    data: BansosProgramsUpdate,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    programs = [program.model_dump() for program in data.programs]
    if not any(program["is_active"] for program in programs):
        raise HTTPException(status_code=422, detail="Minimal satu program bantuan harus tetap aktif.")
    normalized_ids = [program["id"].casefold() for program in programs]
    if len(normalized_ids) != len(set(normalized_ids)):
        raise HTTPException(status_code=422, detail="Nama program tidak boleh duplikat.")
    set_setting(db, "bansos_programs", json.dumps(programs, ensure_ascii=False), current_admin.get("id_user"))
    db.add(AuditLog(
        id_user=current_admin.get("id_user"),
        aktivitas="Admin memperbarui daftar program bantuan sosial.",
    ))
    db.commit()
    return programs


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
