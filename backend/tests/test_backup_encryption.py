import asyncio
from io import BytesIO
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi import HTTPException, UploadFile
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core import backup
from app.core.security import hash_password
from app.db.base import Base
from app.models import AuditLog, User
from app.api.routes import backups as backup_routes


def test_default_backup_key_is_outside_the_repository():
    repository_root = Path(__file__).resolve().parents[2]

    assert repository_root not in backup.BACKUP_KEY_PATH.parents


def test_encrypted_backup_round_trip_uses_persistent_key_path(tmp_path, monkeypatch):
    monkeypatch.setattr(backup, "BACKUP_KEY_PATH", tmp_path / "backup.key")
    dump = b"CREATE TABLE example (id INTEGER);\n"
    created_at = datetime.now(timezone.utc)

    encrypted = backup._make_backup_bytes(dump, "test_db", created_at)

    assert (tmp_path / "backup.key").exists()
    assert backup._decrypt_backup(encrypted, "test_db") == dump


def test_backup_rejects_another_database_and_tampered_ciphertext(tmp_path, monkeypatch):
    monkeypatch.setattr(backup, "BACKUP_KEY_PATH", tmp_path / "backup.key")
    encrypted = backup._make_backup_bytes(
        b"SELECT 1;\n",
        "test_db",
        datetime.now(timezone.utc),
    )

    with pytest.raises(ValueError, match="database yang berbeda"):
        backup._decrypt_backup(encrypted, "other_db")

    tampered = bytearray(encrypted)
    tampered[-1] ^= 1
    with pytest.raises(ValueError, match="rusak"):
        backup._decrypt_backup(bytes(tampered), "test_db")


def test_upload_restore_requires_exact_confirmation():
    async def restore_with_wrong_confirmation():
        return await backup_routes.restore_database_backup(
            UploadFile(filename="backup.sibak", file=BytesIO(b"encrypted backup")),
            "pulihkan data",
            "password-admin",
            None,
            {},
        )

    with pytest.raises(HTTPException) as error:
        asyncio.run(restore_with_wrong_confirmation())

    assert error.value.status_code == 400


def test_upload_restore_checks_admin_password_and_restores_selected_file(monkeypatch):
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(bind=engine)()
    try:
        admin = User(
            nik="0000000000000099",
            username="admin_backup",
            nama_lengkap="Admin Backup",
            password_hash=hash_password("password-admin"),
            role="admin",
        )
        db.add(admin)
        db.commit()

        restored_contents = []
        monkeypatch.setattr(
            backup_routes,
            "restore_backup",
            lambda encrypted: restored_contents.append(encrypted) or {"filename": "before-restore.sibak"},
        )

        with pytest.raises(HTTPException) as error:
            asyncio.run(backup_routes.restore_database_backup(
                UploadFile(filename="backup.sibak", file=BytesIO(b"encrypted backup")),
                "PULIHKAN DATA",
                "password-salah",
                db,
                {"id_user": admin.id_user},
            ))
        assert error.value.status_code == 401
        assert restored_contents == []

        result = asyncio.run(backup_routes.restore_database_backup(
            UploadFile(filename="backup.sibak", file=BytesIO(b"encrypted backup")),
            "PULIHKAN DATA",
            "password-admin",
            db,
            {"id_user": admin.id_user},
        ))

        assert restored_contents == [b"encrypted backup"]
        assert result["status"] == "restored"
        assert db.query(AuditLog).filter(AuditLog.aktivitas.contains("memulihkan data")).count() == 1
    finally:
        db.close()
