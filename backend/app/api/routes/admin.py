from datetime import datetime, time
from io import BytesIO
import random
import secrets
import string
from typing import Any, List

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_admin
from app.core.security import hash_password
from app.core.normalization import normalize_name
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.bansos import DataBansos
from app.models.eligible_resident import EligibleResident
from app.models.jadwal_bansos import JadwalBansos
from app.models.pengaduan import PengaduanBansos
from app.models.user import User
from app.schemas.admin import (
    AdminWargaDeactivate,
    AdminWargaCreate,
    AdminWargaUpdate,
    EligibleResidentCreate,
    EligibleResidentResponse,
    EligibleResidentUpdate,
    JadwalBansosCreate,
    JadwalBansosUpdate,
)
from app.schemas.auth import UserProfileUpdate, UserResponse
from app.schemas.pengaduan import (
    PengaduanAdminCreate,
    PengaduanAdminUpdate,
    PengaduanResponse,
)

router = APIRouter()


# ==========================================
# MANAJEMEN JADWAL PENYALURAN BANSOS
# ==========================================
def _format_tanggal_indonesia(value: datetime | None) -> str:
    if not value:
        return "-"
    bulan_id = [
        "", "Januari", "Februari", "Maret", "April", "Mei", "Juni",
        "Juli", "Agustus", "September", "Oktober", "November", "Desember",
    ]
    return f"{value.day:02d} {bulan_id[value.month]} {value.year}"


@router.get("/jadwal")
def get_jadwal_bansos(db: Session = Depends(get_db)):
    return (
        db.query(JadwalBansos)
        .filter(JadwalBansos.is_archived.is_(False))
        .order_by(JadwalBansos.iso_date.asc(), JadwalBansos.id.asc())
        .all()
    )


@router.post("/jadwal")
def create_jadwal_bansos(
    data: JadwalBansosCreate,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    item = JadwalBansos(**data.model_dump())
    db.add(item)

    admin_id = current_admin.get("id_user") if isinstance(current_admin, dict) else 1
    db.add(
        AuditLog(
            id_user=admin_id,
            aktivitas=f"Admin menambahkan jadwal bansos: {data.program} pada {data.tanggal}",
        )
    )
    db.commit()
    db.refresh(item)
    return item


@router.put("/jadwal/{id_jadwal}")
def update_jadwal_bansos(
    id_jadwal: int,
    data: JadwalBansosUpdate,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    item = (
        db.query(JadwalBansos)
        .filter(JadwalBansos.id == id_jadwal, JadwalBansos.is_archived.is_(False))
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="Jadwal tidak ditemukan.")
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(item, field, value)
    db.add(
        AuditLog(
            id_user=current_admin.get("id_user"),
            aktivitas=f"Admin memperbarui jadwal bansos: {item.program}",
        )
    )
    db.commit()
    db.refresh(item)
    return item


@router.delete("/jadwal/{id_jadwal}")
def archive_jadwal_bansos(
    id_jadwal: int,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    item = (
        db.query(JadwalBansos)
        .filter(JadwalBansos.id == id_jadwal, JadwalBansos.is_archived.is_(False))
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="Jadwal tidak ditemukan.")
    item.is_archived = True
    db.add(
        AuditLog(
            id_user=current_admin.get("id_user"),
            aktivitas=f"Admin mengarsipkan jadwal bansos: {item.program}",
        )
    )
    db.commit()
    return {"status": "success", "message": "Jadwal berhasil diarsipkan."}


# ==========================================
# KELOLA & VERIFIKASI WARGA
# ==========================================
@router.get("/warga", response_model=List[UserResponse])
def get_warga_terdaftar(
    db: Session = Depends(get_db),
    _current_admin=Depends(get_current_admin),
):
    return (
        db.query(User)
        .options(joinedload(User.eligible_resident))
        .filter(User.role.in_(["user", "warga"]))
        .order_by(User.created_at.desc())
        .all()
    )


def _eligible_resident_response(resident: EligibleResident) -> dict:
    return {
        "id": resident.id,
        "nik": resident.nik,
        "nama_lengkap": resident.nama_lengkap,
        "rt": resident.rt,
        "rw": resident.rw,
        "desil": resident.desil,
        "is_active": resident.is_active,
        "registered_user_id": resident.registered_user_id,
        "account_active": resident.registered_user.is_active if resident.registered_user else None,
        "account_verified": (
            resident.registered_user.is_ngrowo_resident and resident.registered_user.is_verified
            if resident.registered_user
            else None
        ),
    }


@router.get("/warga/eligible", response_model=List[EligibleResidentResponse])
def get_eligible_residents(
    db: Session = Depends(get_db),
    _current_admin=Depends(get_current_admin),
):
    users = db.query(User).filter(User.role.in_(["user", "warga"])).all()
    created_any = False
    for u in users:
        if not u.eligible_resident:
            existing = db.query(EligibleResident).filter(EligibleResident.nik == u.nik).first()
            if existing:
                existing.registered_user_id = u.id_user
                u.eligible_resident = existing
            else:
                new_er = EligibleResident(
                    nik=u.nik,
                    nama_lengkap=u.nama_lengkap,
                    nama_normalized=normalize_name(u.nama_lengkap),
                    rt=u.rt,
                    rw=u.rw,
                    desil=4,
                    registered_user_id=u.id_user,
                    is_active=u.is_active,
                )
                db.add(new_er)
                u.eligible_resident = new_er
            created_any = True
    if created_any:
        db.commit()

    residents = (
        db.query(EligibleResident)
        .options(joinedload(EligibleResident.registered_user))
        .order_by(EligibleResident.nama_lengkap.asc())
        .all()
    )
    return [_eligible_resident_response(resident) for resident in residents]


@router.post("/warga/eligible", response_model=EligibleResidentResponse, status_code=201)
def create_eligible_resident(
    data: EligibleResidentCreate,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    if db.query(EligibleResident).filter(EligibleResident.nik == data.nik).first():
        raise HTTPException(status_code=409, detail="NIK sudah ada di daftar warga.")
    user = db.query(User).filter(User.nik == data.nik, User.role.in_(["user", "warga"])).first()
    resident = EligibleResident(
        nik=data.nik,
        nama_lengkap=data.nama_lengkap,
        nama_normalized=normalize_name(data.nama_lengkap),
        rt=data.rt,
        rw=data.rw,
        desil=data.desil,
        registered_user_id=user.id_user if user else None,
    )
    if user:
        user.eligible_resident = resident
        if user.is_active:
            user.is_ngrowo_resident = True
            user.is_verified = True
        if data.rt:
            user.rt = data.rt
        if data.rw:
            user.rw = data.rw
    db.query(DataBansos).filter(DataBansos.nik_penerima == data.nik).update(
        {"desil": data.desil},
        synchronize_session=False,
    )
    db.add(resident)
    db.add(
        AuditLog(
            id_user=current_admin.get("id_user"),
            aktivitas=f"Admin menambahkan warga eligible: {data.nama_lengkap} (NIK: {data.nik})",
        )
    )
    db.commit()
    db.refresh(resident)
    return _eligible_resident_response(resident)


@router.put("/warga/eligible/{id_resident}", response_model=EligibleResidentResponse)
def update_eligible_resident(
    id_resident: int,
    data: EligibleResidentUpdate,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    resident = (
        db.query(EligibleResident)
        .options(joinedload(EligibleResident.registered_user))
        .filter(EligibleResident.id == id_resident)
        .first()
    )
    if not resident:
        raise HTTPException(status_code=404, detail="Data warga eligible tidak ditemukan.")

    changes = data.model_dump(exclude_unset=True)
    if "nama_lengkap" in changes and changes["nama_lengkap"] is not None:
        resident.nama_lengkap = changes["nama_lengkap"]
        resident.nama_normalized = normalize_name(changes["nama_lengkap"])
        if resident.registered_user:
            resident.registered_user.nama_lengkap = changes["nama_lengkap"]
        db.query(DataBansos).filter(DataBansos.nik_penerima == resident.nik).update(
            {"nama_penerima": changes["nama_lengkap"]},
            synchronize_session=False,
        )
    if "desil" in changes and changes["desil"] is not None:
        resident.desil = changes["desil"]
        db.query(DataBansos).filter(DataBansos.nik_penerima == resident.nik).update(
            {"desil": changes["desil"]},
            synchronize_session=False,
        )
    if "rt" in changes:
        resident.rt = changes["rt"]
    if "rw" in changes:
        resident.rw = changes["rw"]
    if "is_active" in changes and changes["is_active"] is not None:
        resident.is_active = changes["is_active"]
        if resident.registered_user:
            resident.registered_user.is_active = changes["is_active"]

    db.add(
        AuditLog(
            id_user=current_admin.get("id_user"),
            aktivitas=f"Admin memperbarui data warga eligible: {resident.nama_lengkap} (NIK: {resident.nik})",
        )
    )
    db.commit()
    db.refresh(resident)
    return _eligible_resident_response(resident)


@router.delete("/warga/eligible/{id_resident}")
def deactivate_eligible_resident(
    id_resident: int,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    resident = db.query(EligibleResident).filter(EligibleResident.id == id_resident).first()
    if not resident:
        raise HTTPException(status_code=404, detail="Data warga eligible tidak ditemukan.")
    resident.is_active = False
    if resident.registered_user:
        resident.registered_user.is_active = False
    db.add(
        AuditLog(
            id_user=current_admin.get("id_user"),
            aktivitas=f"Admin menonaktifkan warga eligible: {resident.nama_lengkap} (NIK: {resident.nik})",
        )
    )
    db.commit()
    return {"status": "success", "message": "Data warga dinonaktifkan tanpa menghapus riwayat."}


@router.post("/warga", response_model=UserResponse, status_code=201)
def create_warga(
    data: AdminWargaCreate,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    if db.query(User).filter(User.nik == data.nik).first():
        raise HTTPException(status_code=400, detail="NIK sudah terdaftar dalam sistem.")

    while True:
        username = f"warga_{secrets.token_hex(4)}"
        if not db.query(User).filter(User.username == username).first():
            break

    initial_password = data.password if data.password else f"Ngrowo{data.nik[-4:]}!"
    password_hash = hash_password(initial_password)

    new_user = User(
        nik=data.nik,
        username=username,
        nama_lengkap=data.nama_lengkap,
        no_kk=data.no_kk,
        no_hp=data.no_hp,
        rt=data.rt,
        rw=data.rw,
        alamat_detail=data.alamat_detail,
        password_hash=password_hash,
        role="user",
        # Data yang dimasukkan admin belum berarti warga sudah mendaftar/
        # diverifikasi. Akun harus diaktifkan lewat aksi verifikasi admin
        # sebelum endpoint login mengizinkan pembuatan sesi.
        is_ngrowo_resident=False,
        is_verified=False,
        is_active=False,
    )
    db.add(new_user)
    db.flush()

    resident = db.query(EligibleResident).filter(EligibleResident.nik == data.nik).first()
    if resident:
        resident.registered_user_id = new_user.id_user
        resident.nama_lengkap = data.nama_lengkap
        resident.nama_normalized = normalize_name(data.nama_lengkap)
        resident.desil = data.desil
        resident.is_active = True
    else:
        resident = EligibleResident(
            nik=data.nik,
            nama_lengkap=data.nama_lengkap,
            nama_normalized=normalize_name(data.nama_lengkap),
            desil=data.desil,
            registered_user_id=new_user.id_user,
            is_active=True,
        )
        db.add(resident)

    new_user.eligible_resident = resident

    db.query(DataBansos).filter(DataBansos.nik_penerima == data.nik).update(
        {"nama_penerima": data.nama_lengkap, "desil": data.desil},
        synchronize_session=False,
    )

    db.add(
        AuditLog(
            id_user=current_admin.get("id_user"),
            aktivitas=f"Admin menambahkan warga: {data.nama_lengkap} (NIK: {data.nik}, Desil: {data.desil})",
        )
    )
    db.commit()
    db.refresh(new_user)
    return new_user


@router.put("/warga/{id_user}", response_model=UserResponse)
def update_warga(
    id_user: int,
    data: AdminWargaUpdate,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    user = (
        db.query(User)
        .options(joinedload(User.eligible_resident))
        .filter(User.id_user == id_user, User.role.in_(["user", "warga"]))
        .first()
    )
    if not user:
        raise HTTPException(status_code=404, detail="Akun warga tidak ditemukan.")

    changes = data.model_dump(exclude_unset=True)
    password_changed = bool(changes.get("password"))
    for field, value in changes.items():
        if field == "password":
            if value is not None:
                user.password_hash = hash_password(value)
        elif field == "desil":
            pass
        else:
            setattr(user, field, value)

    if "desil" in changes and changes["desil"] is not None:
        new_desil = changes["desil"]
        if user.eligible_resident:
            user.eligible_resident.desil = new_desil
        else:
            resident = db.query(EligibleResident).filter(EligibleResident.nik == user.nik).first()
            if resident:
                resident.desil = new_desil
                resident.registered_user_id = user.id_user
                user.eligible_resident = resident
            else:
                resident = EligibleResident(
                    nik=user.nik,
                    nama_lengkap=user.nama_lengkap,
                    nama_normalized=normalize_name(user.nama_lengkap),
                    desil=new_desil,
                    registered_user_id=user.id_user,
                    is_active=user.is_active,
                )
                db.add(resident)
                user.eligible_resident = resident
        db.query(DataBansos).filter(DataBansos.nik_penerima == user.nik).update(
            {"desil": new_desil},
            synchronize_session=False,
        )

    if user.eligible_resident and "nama_lengkap" in changes:
        user.eligible_resident.nama_lengkap = user.nama_lengkap
        user.eligible_resident.nama_normalized = normalize_name(user.nama_lengkap)
        db.query(DataBansos).filter(DataBansos.nik_penerima == user.nik).update(
            {"nama_penerima": user.nama_lengkap},
            synchronize_session=False,
        )

    desil_info = f", Desil: {changes['desil']}" if "desil" in changes and changes["desil"] is not None else ""
    activity = f"Admin memperbarui data akun warga: {user.nama_lengkap} (NIK: {user.nik}{desil_info})"
    if password_changed:
        activity += " Password akun juga diperbarui."
    db.add(
        AuditLog(
            id_user=current_admin.get("id_user"),
            aktivitas=activity,
        )
    )
    db.commit()
    db.refresh(user)
    return user


@router.put("/profile/{id_user}", response_model=UserResponse)
def update_admin_profile(
    id_user: int,
    profile: UserProfileUpdate,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    if id_user != current_admin.get("id_user"):
        raise HTTPException(status_code=403, detail="Admin hanya dapat memperbarui profil sendiri.")
    user = db.query(User).filter(User.id_user == id_user, User.role == "admin").first()
    if not user:
        raise HTTPException(status_code=404, detail="Profil admin tidak ditemukan!")
    for field, value in profile.model_dump(exclude_unset=True).items():
        if field == "password":
            user.password_hash = hash_password(value)
        else:
            setattr(user, field, value.strip() if isinstance(value, str) else value)
    db.commit()
    db.refresh(user)
    return user


@router.get("/pending-warga", response_model=List[UserResponse])
def get_pending_warga(
    db: Session = Depends(get_db),
    _current_admin=Depends(get_current_admin),
):
    return (
        db.query(User)
        .filter(
            User.role.in_(["user", "warga"]),
            User.is_active.is_(True),
            (User.is_ngrowo_resident == False) | (User.is_verified == False),
        )
        .order_by(User.created_at.desc())
        .all()
    )


@router.put("/approve-warga/{id_user}")
@router.post("/approve-warga/{id_user}")
@router.put("/verifikasi-warga/{id_user}")
@router.post("/verifikasi-warga/{id_user}")
@router.put("/verifikasi/{id_user}")
@router.post("/verifikasi/{id_user}")
def approve_warga(
    id_user: int,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    user = db.query(User).options(joinedload(User.eligible_resident)).filter(
        User.id_user == id_user,
        User.role.in_(["user", "warga"]),
    ).first()
    if not user:
        raise HTTPException(status_code=404, detail="Data warga tidak ditemukan!")

    user.is_active = True
    user.is_ngrowo_resident = True
    user.is_verified = True
    if user.eligible_resident:
        user.eligible_resident.is_active = True

    admin_id = current_admin.get("id_user") if isinstance(current_admin, dict) else 1
    db.add(
        AuditLog(
            id_user=admin_id,
            aktivitas=f"Admin menyetujui verifikasi warga: {user.nama_lengkap} (NIK: {user.nik})",
        )
    )
    db.commit()
    db.refresh(user)
    return {"status": "success", "message": f"Warga {user.nama_lengkap} berhasil diverifikasi sebagai penduduk Ngrowo."}


@router.put("/reject-warga/{id_user}")
@router.post("/reject-warga/{id_user}")
@router.delete("/reject-warga/{id_user}")
@router.put("/tolak-warga/{id_user}")
@router.post("/tolak-warga/{id_user}")
def reject_warga(
    id_user: int,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    user = db.query(User).filter(User.id_user == id_user).first()
    if not user:
        raise HTTPException(status_code=404, detail="Data warga tidak ditemukan!")

    if user.role not in {"user", "warga"}:
        raise HTTPException(status_code=400, detail="Akun ini bukan akun warga.")

    nama = user.nama_lengkap
    nik = user.nik
    user.is_active = False
    user.is_ngrowo_resident = False
    user.is_verified = False
    eligible_resident = db.query(EligibleResident).filter(
        EligibleResident.registered_user_id == user.id_user
    ).first()
    if eligible_resident:
        eligible_resident.is_active = False
    admin_id = current_admin.get("id_user") if isinstance(current_admin, dict) else 1
    db.add(
        AuditLog(
            id_user=admin_id,
            aktivitas=f"Admin menonaktifkan akun warga: {nama} (NIK: {nik})",
        )
    )
    db.commit()
    return {"status": "success", "message": f"Akun warga {nama} dinonaktifkan dan riwayatnya tetap tersimpan."}


_WARGA_DEACTIVATION_REASONS = {
    "permintaan_warga": "Atas permintaan pemilik akun",
    "akun_ganda": "Akun ganda yang telah diverifikasi",
    "data_tidak_valid": "Data identitas/registrasi tidak valid",
    "keamanan_akun": "Keamanan akun",
    "lainnya": "Lainnya",
}


@router.put("/warga/{id_user}/deactivate", response_model=UserResponse)
def deactivate_warga_account(
    id_user: int,
    data: AdminWargaDeactivate,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    user = db.query(User).filter(
        User.id_user == id_user,
        User.role.in_(["user", "warga"]),
    ).first()
    if not user:
        raise HTTPException(status_code=404, detail="Akun warga tidak ditemukan.")
    if not user.is_active:
        raise HTTPException(status_code=409, detail="Akun warga sudah nonaktif.")

    reason = _WARGA_DEACTIVATION_REASONS[data.reason]
    if data.detail:
        reason = f"{reason}: {data.detail}"

    user.is_active = False
    user.deactivation_reason = reason
    user.deactivated_at = datetime.utcnow()
    user.deactivated_by = current_admin.get("id_user")
    db.add(AuditLog(
        id_user=current_admin.get("id_user"),
        aktivitas=f"Admin menonaktifkan akun warga ID #{user.id_user}: {reason}",
    ))
    db.commit()
    db.refresh(user)
    return user


@router.put("/warga/{id_user}/activate", response_model=UserResponse)
def reactivate_warga_account(
    id_user: int,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    user = db.query(User).filter(
        User.id_user == id_user,
        User.role.in_(["user", "warga"]),
    ).first()
    if not user:
        raise HTTPException(status_code=404, detail="Akun warga tidak ditemukan.")
    if not user.deactivated_at:
        raise HTTPException(status_code=409, detail="Akun ini tidak dinonaktifkan melalui aksi kelola akun.")

    user.is_active = True
    user.deactivation_reason = None
    user.deactivated_at = None
    user.deactivated_by = None
    db.add(AuditLog(
        id_user=current_admin.get("id_user"),
        aktivitas=f"Admin mengaktifkan kembali akun warga ID #{user.id_user}.",
    ))
    db.commit()
    db.refresh(user)
    return user


# ==========================================
# PENGADUAN & AUDIT LOGS
# ==========================================
@router.get("/pengaduan", response_model=List[PengaduanResponse])
def get_semua_pengaduan(
    rt: str | None = Query(default=None),
    rw: str | None = Query(default=None),
    db: Session = Depends(get_db),
    _current_admin=Depends(get_current_admin),
):
    query = db.query(PengaduanBansos).join(User, PengaduanBansos.id_user == User.id_user)
    if rt:
        query = query.filter(User.rt == rt)
    if rw:
        query = query.filter(User.rw == rw)
    reports = query.order_by(PengaduanBansos.created_at.desc()).all()
    responses = []
    for report in reports:
        target_nik = report.nik_terlapor
        if report.kategori_aduan == "Sanggah Data Mandiri" and report.pelapor:
            target_nik = report.pelapor.nik
        resident = (
            db.query(EligibleResident)
            .filter(EligibleResident.nik == target_nik)
            .first()
            if target_nik
            else None
        )
        response = PengaduanResponse.model_validate(report)
        response.desil = resident.desil if resident else None
        responses.append(response)
    return responses


@router.get("/pengaduan/rekap-pdf")
def export_rekap_pengaduan_pdf(
    rt: str | None = Query(default=None),
    rw: str | None = Query(default=None),
    status: str | None = Query(default=None),
    search: str | None = Query(default=None),
    date_from: str | None = Query(default=None),
    date_to: str | None = Query(default=None),
    db: Session = Depends(get_db),
    _current_admin=Depends(get_current_admin),
):
    query = (
        db.query(PengaduanBansos)
        .join(User, PengaduanBansos.id_user == User.id_user)
        .options(joinedload(PengaduanBansos.pelapor))
    )

    if rt:
        query = query.filter(User.rt == rt)
    if rw:
        query = query.filter(User.rw == rw)
    if status:
        query = query.filter(PengaduanBansos.status_laporan == status)
    if date_from:
        query = query.filter(PengaduanBansos.created_at >= _parse_report_date(date_from, end=False))
    if date_to:
        query = query.filter(PengaduanBansos.created_at <= _parse_report_date(date_to, end=True))
    if search:
        keyword = f"%{search.strip()}%"
        query = query.filter(
            or_(
                PengaduanBansos.nomor_tiket.ilike(keyword),
                PengaduanBansos.nik_terlapor.ilike(keyword),
                PengaduanBansos.kategori_aduan.ilike(keyword),
                PengaduanBansos.program_terkait.ilike(keyword),
                PengaduanBansos.deskripsi_kejadian.ilike(keyword),
                User.nama_lengkap.ilike(keyword),
            )
        )

    records = query.order_by(PengaduanBansos.created_at.desc()).all()

    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=landscape(A4),
        rightMargin=1.2 * cm,
        leftMargin=1.2 * cm,
        topMargin=1.3 * cm,
        bottomMargin=1.3 * cm,
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "TitleCenter",
        parent=styles["Heading2"],
        alignment=1,
        fontName="Helvetica-Bold",
        leading=16,
        spaceAfter=4,
    )
    subtitle_style = ParagraphStyle(
        "SubtitleCenter",
        parent=styles["Normal"],
        alignment=1,
        leading=13,
        spaceAfter=3,
    )
    normal_small = ParagraphStyle(
        "NormalSmall",
        parent=styles["Normal"],
        fontSize=9,
        leading=12,
    )

    elements = [
        Paragraph("PEMERINTAH DESA NGROWO", title_style),
        Paragraph("KECAMATAN BANGSAL - KABUPATEN MOJOKERTO", subtitle_style),
        Paragraph("Jl. Raya Ngrowo No. 10, Telp. (0321) 000000", subtitle_style),
        Spacer(1, 6),
        Table(
            [[""]],
            colWidths=[27.3 * cm],
            style=TableStyle([("LINEABOVE", (0, 0), (-1, -1), 1.3, colors.black)]),
        ),
        Spacer(1, 8),
        Paragraph("REKAP LAPORAN PENGADUAN & SANGGAHAN BANSOS", title_style),
        Paragraph(
            f"Tanggal Cetak: {_format_tanggal_indonesia(datetime.now())}",
            ParagraphStyle("PrintDate", parent=styles["Normal"], alignment=1, fontSize=9),
        ),
        Spacer(1, 8),
    ]

    info_filter = [
        f"RT: {rt or 'Semua'}",
        f"RW: {rw or 'Semua'}",
        f"Status: {status or 'Semua'}",
    ]
    elements.append(Paragraph("Filter Aktif: " + " | ".join(info_filter), normal_small))
    elements.append(Spacer(1, 6))

    table_header = [
        "No", "No. Tiket", "Tanggal", "Pelapor", "NIK Terlapor", "Kategori", "Program", "Wilayah", "Status", "Catatan Admin",
    ]
    cell_style = ParagraphStyle(
        "TableCell",
        parent=styles["Normal"],
        fontSize=8,
        leading=9.5,
        alignment=1,
    )
    table_data: List[list[Any]] = [[
        Paragraph(f"<b>{header}</b>", cell_style) for header in table_header
    ]]
    for idx, item in enumerate(records, start=1):
        pelapor = item.pelapor
        pelapor_nama = "Anonim" if item.is_anonymous else (pelapor.nama_lengkap if pelapor else f"User #{item.id_user}")
        rt_val = getattr(pelapor, "rt", None) or "-"
        rw_val = getattr(pelapor, "rw", None) or "-"
        wilayah = f"RT {rt_val}/RW {rw_val}"
        table_data.append([
            Paragraph(str(idx), cell_style),
            Paragraph(item.nomor_tiket or "-", cell_style),
            Paragraph(_format_tanggal_indonesia(item.created_at), cell_style),
            Paragraph(pelapor_nama, cell_style),
            Paragraph(item.nik_terlapor or "-", cell_style),
            Paragraph(item.kategori_aduan or "-", cell_style),
            Paragraph(item.program_terkait or "-", cell_style),
            Paragraph(wilayah, cell_style),
            Paragraph(item.status_laporan or "-", cell_style),
            Paragraph(item.catatan_admin or "-", cell_style),
        ])

    if len(table_data) == 1:
        table_data.append([
            Paragraph(value, cell_style)
            for value in ["-", "-", "-", "Tidak ada data pengaduan", "-", "-", "-", "-", "-", "-"]
        ])

    report_table = Table(
        table_data,
        colWidths=[0.7 * cm, 3.2 * cm, 2.3 * cm, 3.0 * cm, 2.4 * cm, 3.0 * cm, 2.7 * cm, 4.1 * cm, 2.0 * cm, 3.9 * cm],
        repeatRows=1,
    )
    report_table.setStyle(
        TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E2E8F0")),
            ("ALIGN", (0, 0), (-1, -1), "CENTER"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.black),
            ("WORDWRAP", (0, 0), (-1, -1), True),
        ])
    )
    elements.append(report_table)
    elements.append(Spacer(1, 18))

    ttd_table = Table(
        [[
            Paragraph(
                "Mengetahui,<br/>Sekretaris Desa Ngrowo<br/><br/><br/><u>....................................</u>",
                ParagraphStyle("Sig", parent=styles["Normal"], alignment=1, leading=14),
            ),
            Paragraph(
                f"Ngrowo, {_format_tanggal_indonesia(datetime.now())}<br/>Kepala Desa Ngrowo<br/><br/><br/><u>....................................</u>",
                ParagraphStyle("Sig2", parent=styles["Normal"], alignment=1, leading=14),
            ),
        ]],
        colWidths=[9.0 * cm, 9.0 * cm],
    )
    ttd_table.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP")]))
    elements.append(ttd_table)

    doc.build(elements)
    buffer.seek(0)
    filename = f"Rekap_Pengaduan_Ngrowo_{datetime.now().strftime('%Y-%m-%d')}.pdf"
    return StreamingResponse(
        buffer,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


@router.get("/audit-logs")
def get_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    return db.query(AuditLog).order_by(AuditLog.timestamp.desc()).limit(limit).all()


@router.get("/audit-logs/rekap-pdf")
def export_rekap_audit_pdf(
    search: str | None = Query(default=None),
    category: str | None = Query(default=None),
    date_from: str | None = Query(default=None),
    date_to: str | None = Query(default=None),
    db: Session = Depends(get_db),
    _current_admin=Depends(get_current_admin),
):
    query = db.query(AuditLog)
    if date_from:
        query = query.filter(AuditLog.timestamp >= _parse_report_date(date_from, end=False))
    if date_to:
        query = query.filter(AuditLog.timestamp <= _parse_report_date(date_to, end=True))
    if search:
        query = query.filter(AuditLog.aktivitas.ilike(f"%{search.strip()}%"))
    if category and category != "all":
        category_terms = {
            "pengaduan": ["status", "laporan", "tiket"],
            "warga": ["warga", "registrasi", "verifikasi"],
            "notifikasi": ["notifikasi", "broadcast"],
        }.get(category.lower())
        if category_terms:
            query = query.filter(or_(*[AuditLog.aktivitas.ilike(f"%{term}%") for term in category_terms]))

    logs = query.order_by(AuditLog.timestamp.desc()).all()
    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=landscape(A4), rightMargin=1.2 * cm, leftMargin=1.2 * cm, topMargin=1.2 * cm, bottomMargin=1.2 * cm)
    styles = getSampleStyleSheet()
    cell_style = ParagraphStyle("AuditCell", parent=styles["Normal"], fontSize=8, leading=9)
    elements = [
        Paragraph("REKAP AUDIT LOG DESA NGROWO", ParagraphStyle("AuditTitle", parent=styles["Heading2"], alignment=1)),
        Paragraph(f"Tanggal cetak: {_format_tanggal_indonesia(datetime.now())}", ParagraphStyle("AuditDate", parent=styles["Normal"], alignment=1, fontSize=9)),
        Spacer(1, 8),
    ]
    table_data = [[Paragraph(f"<b>{header}</b>", cell_style) for header in ["No", "Waktu", "Kategori", "Pelaksana", "Aktivitas"]]]
    for index, log in enumerate(logs, start=1):
        text = log.aktivitas or "-"
        lower = text.lower()
        category_label = "Pengaduan" if any(term in lower for term in ("status", "laporan", "tiket")) else "Warga" if any(term in lower for term in ("warga", "registrasi", "verifikasi")) else "Notifikasi" if any(term in lower for term in ("notifikasi", "broadcast")) else "Sistem"
        table_data.append([Paragraph(str(index), cell_style), Paragraph(_format_tanggal_indonesia(log.timestamp), cell_style), Paragraph(category_label, cell_style), Paragraph(f"Perangkat #{log.id_user}" if log.id_user else "Sistem / Admin", cell_style), Paragraph(text, cell_style)])
    if len(table_data) == 1:
        table_data.append([Paragraph(value, cell_style) for value in ["-", "-", "-", "-", "Tidak ada data audit sesuai filter"]])
    report_table = Table(table_data, colWidths=[1.1 * cm, 4.0 * cm, 3.0 * cm, 4.0 * cm, 14.5 * cm], repeatRows=1)
    report_table.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#DCFCE7")), ("GRID", (0, 0), (-1, -1), 0.4, colors.black), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    elements.append(report_table)
    doc.build(elements)
    buffer.seek(0)
    return StreamingResponse(buffer, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="Rekap_Audit_Log_Ngrowo_{datetime.now().strftime("%Y-%m-%d")}.pdf"'})


def _parse_report_date(value: str, end: bool = False) -> datetime:
    try:
        parsed = datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Format tanggal harus YYYY-MM-DD.") from exc
    return datetime.combine(parsed, time.max if end else time.min)


def _generate_nomor_tiket() -> str:
    tanggal = datetime.now().strftime("%Y%m%d")
    acak = "".join(random.choices(string.ascii_uppercase + string.digits, k=4))
    return f"ADU-{tanggal}-{acak}"


def _update_desil_for_nik(db: Session, nik: str, desil: int) -> None:
    resident = db.query(EligibleResident).filter(EligibleResident.nik == nik).first()
    if resident:
        resident.desil = desil

    db.query(DataBansos).filter(DataBansos.nik_penerima == nik).update(
        {"desil": desil},
        synchronize_session=False,
    )


def _get_pengaduan_target_nik(
    db: Session,
    pengaduan: PengaduanBansos,
    data_update: PengaduanAdminUpdate,
) -> str | None:
    if pengaduan.kategori_aduan == "Sanggah Data Mandiri":
        pelapor = db.query(User).filter(User.id_user == pengaduan.id_user).first()
        return pelapor.nik if pelapor else None
    return data_update.nik_penerima or pengaduan.nik_terlapor


def _apply_bantuan_from_pengaduan(db: Session, pengaduan: PengaduanBansos, data_update: PengaduanAdminUpdate):
    """Tambah atau perbarui bantuan untuk warga yang dipilih petugas."""
    target_nik = _get_pengaduan_target_nik(db, pengaduan, data_update)
    if not target_nik:
        raise HTTPException(status_code=422, detail="Pilih NIK warga yang akan menerima bantuan.")

    if pengaduan.kategori_aduan != "Sanggah Data Mandiri":
        pengaduan.nik_terlapor = target_nik
    target_user = db.query(User).filter(User.nik == target_nik).first()
    eligible_resident = db.query(EligibleResident).filter(EligibleResident.nik == target_nik).first()
    if not target_user and not eligible_resident:
        raise HTTPException(status_code=404, detail="NIK warga tidak ditemukan di data warga.")

    nama = eligible_resident.nama_lengkap if eligible_resident else target_user.nama_lengkap
    no_kk = target_user.no_kk if target_user else None
    rt = ((target_user.rt if target_user else None) or (eligible_resident.rt if eligible_resident else None) or "-")
    rw = ((target_user.rw if target_user else None) or (eligible_resident.rw if eligible_resident else None) or "-")
    jenis = data_update.jenis_bansos or pengaduan.program_terkait
    if (jenis or "").strip().casefold() == "desil tidak sesuai":
        raise HTTPException(status_code=422, detail="Pilih program bantuan, bukan kategori ketidaksesuaian Desil.")
    periode = data_update.periode_tahun or datetime.now().year

    existing = (
        db.query(DataBansos)
        .filter(
            DataBansos.nik_penerima == target_nik,
            DataBansos.jenis_bansos == jenis,
            DataBansos.periode_tahun == periode,
        )
        .first()
    )
    if existing:
        existing.is_active = True
        existing.status_penerima = "aktif"
        existing.nama_penerima = nama
        existing.no_kk = no_kk
        existing.rt = rt
        existing.rw = rw
    else:
        db.add(
            DataBansos(
                nik_penerima=target_nik,
                nama_penerima=nama,
                no_kk=no_kk,
                jenis_bansos=jenis,
                periode_tahun=periode,
                status_penerima="aktif",
                rt=rt,
                rw=rw,
                desil=eligible_resident.desil if eligible_resident else 4,
            )
        )
    return {
        "jenis_bansos": jenis,
        "desil": eligible_resident.desil if eligible_resident else 4,
        "periode_tahun": periode,
        "nik": target_nik,
        "id_user": target_user.id_user if target_user and target_user.is_active else None,
    }


def _update_bantuan_from_pengaduan(
    db: Session,
    pengaduan: PengaduanBansos,
    data_update: PengaduanAdminUpdate,
    current_admin: dict,
) -> None:
    target_nik = _get_pengaduan_target_nik(db, pengaduan, data_update)
    if not target_nik or not data_update.id_bansos:
        raise HTTPException(status_code=422, detail="Pilih warga dan data bantuan yang akan diubah.")

    bantuan = db.query(DataBansos).filter(
        DataBansos.id_bansos == data_update.id_bansos,
        DataBansos.nik_penerima == target_nik,
        DataBansos.is_active.is_(True),
    ).first()
    if not bantuan:
        raise HTTPException(status_code=404, detail="Data bantuan aktif untuk warga tersebut tidak ditemukan.")

    jenis = data_update.jenis_bansos or bantuan.jenis_bansos
    if (jenis or "").strip().casefold() == "desil tidak sesuai":
        raise HTTPException(status_code=422, detail="Pilih program bantuan yang valid.")
    periode = data_update.periode_tahun or bantuan.periode_tahun
    duplicate = db.query(DataBansos).filter(
        DataBansos.nik_penerima == target_nik,
        DataBansos.jenis_bansos == jenis,
        DataBansos.periode_tahun == periode,
        DataBansos.is_active.is_(True),
        DataBansos.id_bansos != bantuan.id_bansos,
    ).first()
    if duplicate:
        raise HTTPException(status_code=409, detail="Warga sudah memiliki bantuan tersebut pada periode yang dipilih.")

    bantuan.jenis_bansos = jenis
    bantuan.periode_tahun = periode
    db.add(
        AuditLog(
            id_user=current_admin.get("id_user"),
            aktivitas=f"Admin mengubah bantuan {jenis} untuk {target_nik} melalui pengaduan {pengaduan.nomor_tiket}",
        )
    )


def _archive_bantuan_from_pengaduan(
    db: Session,
    pengaduan: PengaduanBansos,
    data_update: PengaduanAdminUpdate,
    current_admin: dict,
) -> None:
    target_nik = _get_pengaduan_target_nik(db, pengaduan, data_update)
    if not target_nik or not data_update.id_bansos:
        raise HTTPException(status_code=422, detail="Pilih warga dan data bantuan yang akan diarsipkan.")

    bantuan = db.query(DataBansos).filter(
        DataBansos.id_bansos == data_update.id_bansos,
        DataBansos.nik_penerima == target_nik,
        DataBansos.is_active.is_(True),
    ).first()
    if not bantuan:
        raise HTTPException(status_code=404, detail="Data bantuan aktif untuk warga tersebut tidak ditemukan.")

    bantuan.is_active = False
    db.add(
        AuditLog(
            id_user=current_admin.get("id_user"),
            aktivitas=f"Admin mengarsipkan bantuan {bantuan.jenis_bansos} untuk {target_nik} melalui pengaduan {pengaduan.nomor_tiket}",
        )
    )


@router.post("/pengaduan", response_model=PengaduanResponse, status_code=201)
def create_pengaduan_admin(
    data: PengaduanAdminCreate,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    user = db.query(User).filter(User.id_user == data.id_user).first()
    if not user:
        raise HTTPException(status_code=404, detail="Data warga pelapor tidak ditemukan!")

    tiket = _generate_nomor_tiket()
    while db.query(PengaduanBansos).filter(PengaduanBansos.nomor_tiket == tiket).first():
        tiket = _generate_nomor_tiket()

    pengaduan = PengaduanBansos(
        nomor_tiket=tiket,
        id_user=data.id_user,
        nik_terlapor=data.nik_terlapor,
        kategori_aduan=data.kategori_aduan,
        program_terkait=data.program_terkait or "Umum",
        deskripsi_kejadian=data.deskripsi_kejadian,
        lokasi_spesifik=data.lokasi_spesifik,
        bukti_foto=data.bukti_foto,
        is_anonymous=bool(data.is_anonymous),
        status_laporan=data.status_laporan or "pending",
        catatan_admin=data.catatan_admin,
    )
    db.add(pengaduan)
    db.add(
        AuditLog(
            id_user=current_admin.get("id_user") if isinstance(current_admin, dict) else 1,
            aktivitas=f"Admin menambahkan pengaduan baru {tiket} untuk {user.nama_lengkap}",
        )
    )
    db.commit()
    db.refresh(pengaduan)
    return pengaduan


@router.put("/pengaduan/{id_laporan}", response_model=PengaduanResponse)
def update_status_pengaduan(
    id_laporan: int,
    data_update: PengaduanAdminUpdate,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    pengaduan = db.query(PengaduanBansos).filter(PengaduanBansos.id_laporan == id_laporan).first()
    if not pengaduan:
        raise HTTPException(status_code=404, detail="Data pengaduan tidak ditemukan!")

    payload = data_update.model_dump(exclude_unset=True)
    editable_fields = (
        "nik_terlapor",
        "kategori_aduan",
        "program_terkait",
        "deskripsi_kejadian",
        "lokasi_spesifik",
        "bukti_foto",
        "is_anonymous",
        "status_laporan",
        "catatan_admin",
    )
    for field in editable_fields:
        if field in payload and payload[field] is not None:
            setattr(pengaduan, field, payload[field])

    bantuan_info = None
    if data_update.desil is not None:
        if pengaduan.status_laporan != "selesai":
            raise HTTPException(status_code=422, detail="Desil hanya dapat diperbarui setelah laporan selesai diverifikasi.")
        if pengaduan.program_terkait != "Desil Tidak Sesuai":
            raise HTTPException(status_code=422, detail="Perubahan Desil hanya tersedia untuk laporan terkait Desil.")
        target_nik = _get_pengaduan_target_nik(db, pengaduan, data_update)
        if not target_nik:
            raise HTTPException(status_code=422, detail="Pilih NIK warga yang dinilai sebelum memperbarui Desil.")
        if pengaduan.kategori_aduan != "Sanggah Data Mandiri":
            pengaduan.nik_terlapor = target_nik
        _update_desil_for_nik(db, target_nik, data_update.desil)
        db.add(
            AuditLog(
                id_user=current_admin.get("id_user") if isinstance(current_admin, dict) else 1,
                aktivitas=f"Admin memperbarui Desil {target_nik} menjadi {data_update.desil} "
                f"melalui pengaduan {pengaduan.nomor_tiket}",
            )
        )
    if data_update.tindakan_bantuan:
        if pengaduan.status_laporan != "selesai":
            raise HTTPException(status_code=422, detail="Selesaikan verifikasi laporan sebelum mengubah data bantuan.")
        if pengaduan.program_terkait == "Desil Tidak Sesuai":
            raise HTTPException(status_code=422, detail="Gunakan tindak lanjut Desil untuk laporan terkait Desil.")

        target_nik = _get_pengaduan_target_nik(db, pengaduan, data_update)
        if not target_nik:
            raise HTTPException(status_code=422, detail="Pilih NIK warga yang akan ditindaklanjuti.")
        if pengaduan.kategori_aduan != "Sanggah Data Mandiri":
            pengaduan.nik_terlapor = target_nik

        if data_update.tindakan_bantuan == "tambah":
            bantuan_info = _apply_bantuan_from_pengaduan(db, pengaduan, data_update)
        elif data_update.tindakan_bantuan == "ubah":
            _update_bantuan_from_pengaduan(db, pengaduan, data_update, current_admin)
        elif data_update.tindakan_bantuan == "arsipkan":
            _archive_bantuan_from_pengaduan(db, pengaduan, data_update, current_admin)

    db.add(
        AuditLog(
            id_user=current_admin.get("id_user") if isinstance(current_admin, dict) else 1,
            aktivitas=f"Memperbarui pengaduan {pengaduan.nomor_tiket}: status {pengaduan.status_laporan}",
        )
    )

    db.commit()
    db.refresh(pengaduan)
    from app.api.routes.notifications import send_automatic_notification_to_user

    notified_beneficiary_id = bantuan_info.get("id_user") if bantuan_info else None
    if bantuan_info and notified_beneficiary_id is not None:
        send_automatic_notification_to_user(
            db=db,
            id_user=notified_beneficiary_id,
            title="Selamat! Anda Ditetapkan Menerima Bantuan",
            body=(
                f"Anda terdaftar sebagai penerima {bantuan_info['jenis_bansos']} "
                f"periode {bantuan_info['periode_tahun']} dengan Desil {bantuan_info['desil']}."
            ),
        )
    if notified_beneficiary_id != pengaduan.id_user:
        note = f" Catatan petugas: {data_update.catatan_admin}" if data_update.catatan_admin else ""
        send_automatic_notification_to_user(
            db=db,
            id_user=pengaduan.id_user,
            title="Pembaruan Status Pengaduan Bansos",
            body=f"Laporan {pengaduan.nomor_tiket} berstatus '{pengaduan.status_laporan}'.{note}",
        )
    return pengaduan


@router.delete("/pengaduan/{id_laporan}")
def delete_pengaduan(
    id_laporan: int,
    db: Session = Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    pengaduan = db.query(PengaduanBansos).filter(PengaduanBansos.id_laporan == id_laporan).first()
    if not pengaduan:
        raise HTTPException(status_code=404, detail="Data pengaduan tidak ditemukan!")

    tiket = pengaduan.nomor_tiket
    db.delete(pengaduan)
    db.add(
        AuditLog(
            id_user=current_admin.get("id_user") if isinstance(current_admin, dict) else 1,
            aktivitas=f"Admin menghapus pengaduan {tiket}",
        )
    )
    db.commit()
    return {"status": "success", "message": f"Laporan {tiket} berhasil dihapus."}
