from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_admin
from app.core.backup import (
    MAX_BACKUP_BYTES,
    create_backup,
    get_backup_path,
    list_backups,
    restore_backup,
)
from app.core.security import verify_password
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.user import User

router = APIRouter()


def _verify_restore_password(current_admin: dict, current_password: str, db: Session) -> None:
    admin = db.query(User).filter(
        User.id_user == current_admin.get("id_user"),
        User.role == "admin",
        User.is_active.is_(True),
    ).first()
    if not admin or not verify_password(current_password, admin.password_hash):
        raise HTTPException(status_code=401, detail="Password admin saat ini tidak sesuai.")


def _restore_encrypted_backup(
    encrypted_backup: bytes,
    db: Session,
    current_admin: dict,
    source_filename: str | None = None,
):
    try:
        before_restore = restore_backup(encrypted_backup)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    db.expire_all()
    db.add(AuditLog(
        id_user=current_admin.get("id_user"),
        aktivitas=(
            f"Admin memulihkan data dari cadangan {source_filename or 'yang diunggah'}. "
            f"Cadangan sebelum pemulihan: {before_restore['filename']}."
        ),
    ))
    db.commit()
    return {
        "status": "restored",
        "pre_restore_backup": before_restore,
        "message": "Data berhasil dipulihkan. Cadangan sebelum pemulihan tersimpan.",
    }


@router.get("")
def read_backups(
    _current_admin: dict = Depends(get_current_admin),
):
    return list_backups()


@router.post("")
def create_manual_backup(
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    try:
        backup = create_backup()
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    db.add(AuditLog(
        id_user=current_admin.get("id_user"),
        aktivitas=f"Admin membuat cadangan data {backup['filename']}.",
    ))
    db.commit()
    return backup


@router.post("/restore")
async def restore_database_backup(
    backup_file: UploadFile = File(...),
    confirmation: str = Form(...),
    current_password: str = Form(...),
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    if confirmation != "PULIHKAN DATA":
        raise HTTPException(status_code=400, detail="Ketik PULIHKAN DATA untuk mengonfirmasi pemulihan.")
    if not backup_file.filename or not backup_file.filename.lower().endswith(".sibak"):
        raise HTTPException(status_code=400, detail="Pilih file cadangan SI-BANSOS (.sibak).")

    _verify_restore_password(current_admin, current_password, db)

    encrypted_backup = await backup_file.read(MAX_BACKUP_BYTES + 1)
    if len(encrypted_backup) > MAX_BACKUP_BYTES:
        raise HTTPException(status_code=413, detail="Ukuran file cadangan melebihi batas 512 MB.")

    db.rollback()
    return _restore_encrypted_backup(encrypted_backup, db, current_admin)


@router.post("/{filename}/restore")
def restore_server_backup(
    filename: str,
    confirmation: str = Form(...),
    current_password: str = Form(...),
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    if confirmation != "PULIHKAN DATA":
        raise HTTPException(status_code=400, detail="Ketik PULIHKAN DATA untuk mengonfirmasi pemulihan.")
    path = get_backup_path(filename)
    if not path:
        raise HTTPException(status_code=404, detail="File cadangan tidak ditemukan.")
    _verify_restore_password(current_admin, current_password, db)

    try:
        if path.stat().st_size > MAX_BACKUP_BYTES:
            raise HTTPException(status_code=413, detail="Ukuran file cadangan melebihi batas 512 MB.")
        with path.open("rb") as backup_file:
            encrypted_backup = backup_file.read(MAX_BACKUP_BYTES + 1)
    except OSError as exc:
        raise HTTPException(status_code=404, detail="File cadangan tidak ditemukan.") from exc
    if len(encrypted_backup) > MAX_BACKUP_BYTES:
        raise HTTPException(status_code=413, detail="Ukuran file cadangan melebihi batas 512 MB.")

    db.rollback()
    return _restore_encrypted_backup(
        encrypted_backup,
        db,
        current_admin,
        source_filename=filename,
    )


@router.get("/{filename}")
def download_backup(
    filename: str,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    path = get_backup_path(filename)
    if not path:
        raise HTTPException(status_code=404, detail="File cadangan tidak ditemukan.")
    db.add(AuditLog(
        id_user=current_admin.get("id_user"),
        aktivitas=f"Admin mengunduh cadangan data {filename}.",
    ))
    db.commit()
    return FileResponse(
        path,
        media_type="application/octet-stream",
        filename=filename,
    )
