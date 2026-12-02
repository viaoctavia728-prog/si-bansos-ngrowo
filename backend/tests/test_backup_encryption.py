from datetime import datetime, timezone
from pathlib import Path

import pytest

from app.core import backup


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
