import json
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qsl
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_admin, get_current_user
from app.core.normalization import normalize_name
from app.core.config import get_settings
from app.core.site_settings import get_public_settings, verify_staff_pin
from app.core.security import create_access_token, hash_password, verify_password
from app.core.storage import MAX_UPLOAD_BYTES, UPLOAD_DIR
from app.db.session import get_db
from app.models.admin_login_session import AdminLoginSession
from app.models.audit_log import AuditLog
from app.models.bansos import DataBansos
from app.models.eligible_resident import EligibleResident
from app.models.notification import NotificationHistory
from app.models.user import User
from app.schemas.auth import (
    AdminLoginAlertUpdate,
    AdminPasswordChange,
    UserLogin,
    UserProfileUpdate,
    UserRegister,
    UserResponse,
)

router = APIRouter()
PROFILE_IMAGE_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
ADMIN_LOGIN_HISTORY_DAYS = 90
ADMIN_LOGIN_HISTORY_LIMIT = 20
WIB = timezone(timedelta(hours=7), name="WIB")


def _utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _describe_login_device(user_agent: str) -> str:
    agent = user_agent.lower()
    if "edg/" in agent:
        browser = "Edge"
    elif "opr/" in agent:
        browser = "Opera"
    elif "firefox/" in agent:
        browser = "Firefox"
    elif "chrome/" in agent or "crios/" in agent:
        browser = "Chrome"
    elif "safari/" in agent:
        browser = "Safari"
    else:
        browser = "Browser tidak dikenal"

    if "android" in agent:
        platform = "Android"
    elif any(value in agent for value in ("iphone", "ipad", "ipod")):
        platform = "iOS"
    elif "windows" in agent:
        platform = "Windows"
    elif "mac os" in agent or "macintosh" in agent:
        platform = "macOS"
    elif "linux" in agent:
        platform = "Linux"
    else:
        platform = "perangkat tidak dikenal"
    return f"{browser} di {platform}"


def _record_admin_login(request: Request, user: User, db: Session) -> str:
    now = _utc_now()
    retention_start = now - timedelta(days=ADMIN_LOGIN_HISTORY_DAYS)
    user_agent = request.headers.get("user-agent", "")
    device = _describe_login_device(user_agent)
    ip_address = request.client.host if request.client else "unknown"
    known_device = db.query(AdminLoginSession.id_session).filter(
        AdminLoginSession.id_user == user.id_user,
        AdminLoginSession.device == device,
        AdminLoginSession.ip_address == ip_address,
        AdminLoginSession.created_at >= retention_start,
    ).first()

    db.query(AdminLoginSession).filter(
        AdminLoginSession.id_user == user.id_user,
        AdminLoginSession.created_at < retention_start,
    ).delete(synchronize_session=False)

    jti = uuid4().hex
    settings = get_settings()
    db.add(AdminLoginSession(
        id_user=user.id_user,
        jti=jti,
        device=device,
        ip_address=ip_address,
        created_at=now,
        expires_at=now + timedelta(minutes=settings.access_token_expire_minutes),
    ))
    if user.notifikasi_login_baru and not known_device:
        local_time = now.replace(tzinfo=timezone.utc).astimezone(WIB)
        db.add(NotificationHistory(
            id_user=user.id_user,
            title="Login admin dari perangkat baru",
            body=(
                f"Akun admin diakses dari {device} (IP {ip_address}) "
                f"pada {local_time.strftime('%d %b %Y, %H:%M WIB')}. "
                "Jika bukan Anda, segera ganti password dan keluarkan semua sesi."
            ),
            created_at=now,
        ))
    db.commit()
    return jti


def _serialize_login_session(session: AdminLoginSession, now: datetime, current_jti: str | None):
    if session.jti == current_jti:
        status_value = "current"
    elif session.revoked_at:
        status_value = "revoked"
    elif session.expires_at <= now:
        status_value = "expired"
    else:
        status_value = "active"
    return {
        "id_session": session.id_session,
        "device": session.device,
        "ip_address": session.ip_address,
        "created_at": session.created_at.replace(tzinfo=timezone.utc).isoformat(),
        "expires_at": session.expires_at.replace(tzinfo=timezone.utc).isoformat(),
        "status": status_value,
        "is_current": session.jti == current_jti,
    }


def _revoke_admin_sessions(db: Session, user_id: int, now: datetime) -> int:
    return db.query(AdminLoginSession).filter(
        AdminLoginSession.id_user == user_id,
        AdminLoginSession.revoked_at.is_(None),
    ).update(
        {AdminLoginSession.revoked_at: now},
        synchronize_session=False,
    )


@router.get("/admin-contact")
def get_public_admin_contact(db: Session = Depends(get_db)):
    return {"no_hp": get_public_settings(db)["public_contact"]}


@router.post("/portal-access")
async def verify_staff_portal_pin(request: Request, db: Session = Depends(get_db)):
    payload = await request.json()
    pin = payload.get("pin") if isinstance(payload, dict) else None
    if not isinstance(pin, str) or not verify_staff_pin(db, pin):
        raise HTTPException(status_code=401, detail="PIN Portal Petugas salah.")
    return {"status": "ok"}


@router.post("/register")
def register(user_data: UserRegister, db: Session = Depends(get_db)):
    eligible_resident = (
        db.query(EligibleResident)
        .filter(EligibleResident.nik == user_data.nik, EligibleResident.is_active.is_(True))
        .with_for_update()
        .first()
    )
    is_pre_registered = bool(
        eligible_resident
        and eligible_resident.nama_normalized == normalize_name(user_data.nama_lengkap)
    )
    if is_pre_registered and eligible_resident.registered_user_id is not None:
        raise HTTPException(
            status_code=409,
            detail="NIK ini sudah digunakan untuk registrasi.",
        )

    user_exist = db.query(User).filter(User.nik == user_data.nik).first()
    if user_exist:
        raise HTTPException(status_code=400, detail="NIK sudah terdaftar!")

    while True:
        username = f"warga_{secrets.token_hex(4)}"
        if not db.query(User).filter(User.username == username).first():
            break

    new_user = User(
        nik=user_data.nik,
        username=username,
        nama_lengkap=eligible_resident.nama_lengkap if is_pre_registered else user_data.nama_lengkap,
        no_kk=user_data.no_kk,
        no_hp=user_data.no_hp,
        alamat_detail=user_data.alamat_detail,
        password_hash=hash_password(user_data.password),  # ✅ Hash bcrypt
        rt=eligible_resident.rt if is_pre_registered and eligible_resident.rt else user_data.rt,
        rw=eligible_resident.rw if is_pre_registered and eligible_resident.rw else user_data.rw,
        role="user",
        # Data pada daftar awal 100 warga telah diverifikasi operator.
        # Pendaftar di luar daftar tetap boleh membuat akun, tetapi harus
        # menunggu verifikasi admin sebelum dapat login.
        is_ngrowo_resident=is_pre_registered,
        is_verified=is_pre_registered,
    )
    db.add(new_user)
    try:
        db.flush()
        if is_pre_registered:
            eligible_resident.registered_user_id = new_user.id_user
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="NIK atau username sudah terdaftar!") from exc
    db.refresh(new_user)

    return {
        "message": (
            "Registrasi berhasil. Akun dapat langsung digunakan."
            if is_pre_registered
            else "Registrasi berhasil. Akun menunggu verifikasi admin sebelum dapat digunakan."
        ),
        "verification_status": "verified" if is_pre_registered else "pending",
        "data": {
            "id_user": new_user.id_user,
            "nik": new_user.nik,
            "username": new_user.username,
            "nama_lengkap": new_user.nama_lengkap,
            "role": new_user.role,
        },
    }


@router.post(
    "/login",
    openapi_extra={
        "requestBody": {
            "content": {
                "application/x-www-form-urlencoded": {
                    "schema": {
                        "type": "object",
                        "properties": {
                            "grant_type": {"type": "string", "default": "password"},
                            "username": {"type": "string", "description": "Username akun warga atau admin"},
                            "password": {"type": "string", "description": "Password akun"},
                        },
                        "required": ["username", "password"],
                    }
                },
                "application/json": {
                    "schema": {
                        "type": "object",
                        "properties": {
                            "nik": {"type": "string", "example": "3512345678901234"},
                            "password": {"type": "string", "example": "password123"},
                        },
                        "required": ["nik", "password"],
                    }
                },
            }
        }
    },
)
async def login(request: Request, db: Session = Depends(get_db)):
    content_type = request.headers.get("content-type", "")
    identifier = None
    password = None

    try:
        if "application/json" in content_type:
            body = await request.json()
            identifier = body.get("nik") or body.get("username")
            password = body.get("password")
        else:
            form = await request.form()
            identifier = form.get("username") or form.get("nik")
            password = form.get("password")
    except Exception:
        try:
            raw_body = await request.body()
            if raw_body:
                if "application/x-www-form-urlencoded" in content_type:
                    payload = dict(parse_qsl(raw_body.decode("utf-8"), keep_blank_values=True))
                else:
                    payload = json.loads(raw_body.decode("utf-8"))
                identifier = payload.get("username") or payload.get("nik")
                password = payload.get("password")
        except Exception:
            pass

    if not identifier or not password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="NIK/Username dan Password wajib diisi!",
        )

    identifier = str(identifier).strip()
    user = db.query(User).filter(User.nik == identifier).first()
    if not user:
        user = db.query(User).filter(User.username == identifier).first()

    if not user and identifier.lower() == "admin":
        user = db.query(User).filter(User.role == "admin").first()

    if not user or not verify_password(str(password), user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="NIK/Username atau Password salah!",
            headers={"WWW-Authenticate": "Bearer"},
        )

    is_citizen = user.role in {"user", "warga"}
    if is_citizen and not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun warga belum diaktifkan. Silakan menunggu aktivasi dan verifikasi admin.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun dinonaktifkan oleh petugas. Hubungi admin desa untuk bantuan.",
        )

    if is_citizen and not (user.is_ngrowo_resident and user.is_verified):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun warga belum diverifikasi petugas. Silakan tunggu persetujuan admin.",
        )

    token_data = {"id_user": user.id_user, "role": user.role}
    if user.role == "admin":
        token_data["session_version"] = user.session_version
        token_data["jti"] = _record_admin_login(request, user, db)
    token = create_access_token(token_data)

    return {
        "access_token": token,
        "token": token,
        "token_type": "bearer",
        "message": "Login berhasil!",
        "data": {
            "id_user": user.id_user,
            "nik": user.nik,
            "nama_lengkap": user.nama_lengkap,
            "role": user.role,
            "notifikasi_otomatis": user.notifikasi_otomatis,
            "desil": user.desil,
            "rt": user.rt,
            "rw": user.rw,
            "foto_profil": user.foto_profil,
        },
    }


@router.get("/admin/security")
def get_admin_security(
    current_admin: dict = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    user_id = current_admin.get("id_user")
    now = _utc_now()
    retention_start = now - timedelta(days=ADMIN_LOGIN_HISTORY_DAYS)
    removed_count = db.query(AdminLoginSession).filter(
        AdminLoginSession.id_user == user_id,
        AdminLoginSession.created_at < retention_start,
    ).delete(synchronize_session=False)
    if removed_count:
        db.commit()

    active_sessions = db.query(AdminLoginSession).filter(
        AdminLoginSession.id_user == user_id,
        AdminLoginSession.revoked_at.is_(None),
        AdminLoginSession.expires_at > now,
    ).order_by(AdminLoginSession.created_at.desc()).all()
    history = db.query(AdminLoginSession).filter(
        AdminLoginSession.id_user == user_id,
        AdminLoginSession.created_at >= retention_start,
    ).order_by(AdminLoginSession.created_at.desc()).limit(ADMIN_LOGIN_HISTORY_LIMIT).all()

    user = db.query(User).filter(User.id_user == user_id, User.role == "admin").first()
    if not user:
        raise HTTPException(status_code=404, detail="Akun admin tidak ditemukan.")
    current_jti = current_admin.get("jti")
    return {
        "login_alert_enabled": user.notifikasi_login_baru,
        "history_retention_days": ADMIN_LOGIN_HISTORY_DAYS,
        "current_session_registered": bool(current_jti and any(item.jti == current_jti for item in active_sessions)),
        "active_sessions": [
            _serialize_login_session(item, now, current_jti)
            for item in active_sessions
        ],
        "login_history": [
            _serialize_login_session(item, now, current_jti)
            for item in history
        ],
    }


@router.patch("/admin/security/login-alert")
def update_admin_login_alert(
    data: AdminLoginAlertUpdate,
    current_admin: dict = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(
        User.id_user == current_admin.get("id_user"),
        User.role == "admin",
        User.is_active.is_(True),
    ).first()
    if not user:
        raise HTTPException(status_code=404, detail="Akun admin tidak ditemukan.")
    user.notifikasi_login_baru = data.enabled
    db.add(AuditLog(
        id_user=user.id_user,
        aktivitas=f"Admin {'mengaktifkan' if data.enabled else 'menonaktifkan'} notifikasi login baru.",
    ))
    db.commit()
    return {"login_alert_enabled": user.notifikasi_login_baru}


@router.post("/admin/security/password")
def change_admin_password(
    data: AdminPasswordChange,
    current_admin: dict = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(
        User.id_user == current_admin.get("id_user"),
        User.role == "admin",
        User.is_active.is_(True),
    ).first()
    if not user or not verify_password(data.current_password, user.password_hash):
        raise HTTPException(status_code=401, detail="Password admin saat ini tidak sesuai.")
    if verify_password(data.new_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Password baru harus berbeda dari password saat ini.")

    now = _utc_now()
    revoked_count = _revoke_admin_sessions(db, user.id_user, now)
    user.password_hash = hash_password(data.new_password)
    user.session_version += 1
    db.add(AuditLog(
        id_user=user.id_user,
        aktivitas="Admin mengganti password dan mengakhiri sesi login.",
    ))
    db.commit()
    return {"status": "success", "revoked_sessions": revoked_count}


@router.post("/admin/security/revoke-sessions")
def revoke_admin_sessions(
    current_admin: dict = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(
        User.id_user == current_admin.get("id_user"),
        User.role == "admin",
        User.is_active.is_(True),
    ).first()
    if not user:
        raise HTTPException(status_code=404, detail="Akun admin tidak ditemukan.")

    now = _utc_now()
    revoked_count = _revoke_admin_sessions(db, user.id_user, now)
    user.session_version += 1
    db.add(AuditLog(
        id_user=user.id_user,
        aktivitas="Admin mengakhiri semua sesi login.",
    ))
    db.commit()
    return {"status": "success", "revoked_sessions": revoked_count}


@router.get("/me", response_model=UserResponse)
def get_current_profile(current_user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id_user == current_user.get("id_user")).first()
    if not user:
        raise HTTPException(status_code=404, detail="Profil pengguna tidak ditemukan!")
    return user


@router.patch("/me", response_model=UserResponse)
def update_current_profile(
    profile: UserProfileUpdate,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if "password" in profile.model_fields_set and current_user.get("role") == "admin":
        raise HTTPException(
            status_code=400,
            detail="Gunakan formulir keamanan admin untuk mengganti password.",
        )
    user = db.query(User).filter(User.id_user == current_user.get("id_user")).first()
    if not user:
        raise HTTPException(status_code=404, detail="Profil pengguna tidak ditemukan!")
    for field, value in profile.model_dump(exclude_unset=True).items():
        if field == "password":
            user.password_hash = hash_password(value)
        else:
            setattr(user, field, value.strip() if isinstance(value, str) else value)
    if "nama_lengkap" in profile.model_fields_set and user.eligible_resident:
        user.eligible_resident.nama_lengkap = user.nama_lengkap
        user.eligible_resident.nama_normalized = normalize_name(user.nama_lengkap)
        db.query(DataBansos).filter(DataBansos.nik_penerima == user.nik).update(
            {"nama_penerima": user.nama_lengkap},
            synchronize_session=False,
        )
    db.commit()
    db.refresh(user)
    return user


@router.post("/me/photo", response_model=UserResponse)
async def upload_current_profile_photo(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id_user == current_user.get("id_user")).first()
    if not user:
        raise HTTPException(status_code=404, detail="Profil pengguna tidak ditemukan!")
    extension = PROFILE_IMAGE_TYPES.get(file.content_type or "")
    if not extension:
        raise HTTPException(status_code=400, detail="Foto harus berformat JPG, PNG, atau WEBP.")
    contents = await file.read(MAX_UPLOAD_BYTES + 1)
    if not contents:
        raise HTTPException(status_code=400, detail="File foto tidak boleh kosong.")
    if len(contents) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Ukuran foto maksimal 2 MB.")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    filename = f"profile_{user.id_user}_{uuid4().hex}{extension}"
    (UPLOAD_DIR / filename).write_bytes(contents)
    previous_photo = user.foto_profil
    user.foto_profil = f"/uploads/{filename}"
    db.commit()
    db.refresh(user)
    if previous_photo:
        previous_path = UPLOAD_DIR / Path(previous_photo).name
        if previous_path.name.startswith(f"profile_{user.id_user}_") and previous_path.is_file():
            previous_path.unlink(missing_ok=True)
    return user


@router.delete("/me/photo", response_model=UserResponse)
def delete_current_profile_photo(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id_user == current_user.get("id_user")).first()
    if not user:
        raise HTTPException(status_code=404, detail="Profil pengguna tidak ditemukan!")
    previous_photo = user.foto_profil
    user.foto_profil = None
    db.commit()
    db.refresh(user)
    if previous_photo:
        previous_path = UPLOAD_DIR / Path(previous_photo).name
        if previous_path.name.startswith(f"profile_{user.id_user}_") and previous_path.is_file():
            previous_path.unlink(missing_ok=True)
    return user


@router.get("/user/{nik}", response_model=UserResponse)
def get_user_by_nik(
    nik: str,
    db: Session = Depends(get_db),
    current_user: dict = Depends(get_current_user),
):
    user = db.query(User).filter(User.nik == nik).first()
    if not user:
        raise HTTPException(status_code=404, detail="User tidak ditemukan!")
    if user.id_user != current_user.get("id_user") and current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Data user hanya dapat dilihat oleh pemilik akun atau admin.")
    return user
