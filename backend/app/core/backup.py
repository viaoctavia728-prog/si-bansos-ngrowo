import asyncio
import gzip
import logging
import os
import re
import shutil
import subprocess
import tempfile
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy.engine import make_url

from app.core.config import get_settings

logger = logging.getLogger(__name__)
BACKUP_RETENTION_DAYS = 7
MAX_BACKUP_BYTES = 512 * 1024 * 1024
# Keep the MySQL connection encrypted while accepting the container's self-signed certificate.
MYSQL_CLIENT_TLS_ARGS = ("--skip-ssl-verify-server-cert",)
BACKUP_FILE_PATTERN = re.compile(r"^sibansos-\d{8}-\d{6}\.sibak$")
BACKUP_HEADER = b"-- SI-BANSOS BACKUP v1\n"
BACKUP_DIR = Path(os.getenv(
    "BACKUP_DIRECTORY",
    Path(__file__).resolve().parents[2] / "backups",
))
BACKUP_KEY_PATH = Path(os.getenv(
    "BACKUP_KEY_PATH",
    Path.home() / ".sibansos" / "backup.key",
))


def _fernet() -> Fernet:
    BACKUP_KEY_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not BACKUP_KEY_PATH.exists():
        try:
            descriptor = os.open(
                BACKUP_KEY_PATH,
                os.O_WRONLY | os.O_CREAT | os.O_EXCL,
                0o600,
            )
            with os.fdopen(descriptor, "wb") as key_file:
                key_file.write(Fernet.generate_key())
        except FileExistsError:
            pass
    try:
        return Fernet(BACKUP_KEY_PATH.read_bytes())
    except (OSError, ValueError) as exc:
        raise RuntimeError("Kunci enkripsi cadangan tidak dapat dibaca.") from exc


def _database_url():
    url = make_url(get_settings().database_url)
    if url.get_backend_name() not in {"mysql", "mariadb"}:
        raise RuntimeError("Cadangan database hanya didukung untuk MySQL/MariaDB.")
    if not url.database:
        raise RuntimeError("Nama database belum dikonfigurasi.")
    return url


@contextmanager
def _mysql_option_file(url):
    def quote(value):
        return str(value or "").replace("\\", "\\\\").replace('"', '\\"').replace("\n", "")

    content = (
        "[client]\n"
        f'user="{quote(url.username)}"\n'
        f'password="{quote(url.password)}"\n'
        f'host="{quote(url.host or "localhost")}"\n'
        f'port="{url.port or 3306}"\n'
        "default-character-set=utf8mb4\n"
    )
    file_path = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            suffix=".cnf",
            delete=False,
        ) as option_file:
            option_file.write(content)
            file_path = Path(option_file.name)
        os.chmod(file_path, 0o600)
        yield file_path
    finally:
        if file_path and file_path.exists():
            file_path.unlink()


def _run_dump() -> tuple[bytes, str]:
    url = _database_url()
    executable = shutil.which("mysqldump")
    if not executable:
        raise RuntimeError("Perintah mysqldump belum tersedia pada server.")

    with _mysql_option_file(url) as option_file:
        result = subprocess.run(
            [
                executable,
                f"--defaults-extra-file={option_file}",
                *MYSQL_CLIENT_TLS_ARGS,
                "--single-transaction",
                "--routines",
                "--triggers",
                "--events",
                "--no-tablespaces",
                "--databases",
                url.database,
            ],
            capture_output=True,
            timeout=300,
            check=False,
        )
    if result.returncode:
        logger.error("mysqldump gagal (exit %s).", result.returncode)
        raise RuntimeError("Cadangan database gagal dibuat. Periksa layanan MySQL.")
    if len(result.stdout) > MAX_BACKUP_BYTES:
        raise RuntimeError("Ukuran cadangan melebihi batas 512 MB.")
    return result.stdout, url.database


def _make_backup_bytes(dump: bytes, database_name: str, created_at: datetime) -> bytes:
    header = (
        BACKUP_HEADER
        + f"-- database={database_name}\n".encode("utf-8")
        + f"-- created_at={created_at.isoformat()}\n\n".encode("utf-8")
    )
    return _fernet().encrypt(gzip.compress(header + dump))


def _decrypt_backup(encrypted: bytes, expected_database: str) -> bytes:
    if len(encrypted) > MAX_BACKUP_BYTES:
        raise ValueError("Ukuran file cadangan melebihi batas 512 MB.")
    try:
        payload = gzip.decompress(_fernet().decrypt(encrypted))
    except (InvalidToken, OSError, EOFError) as exc:
        raise ValueError("File cadangan rusak atau bukan cadangan resmi SI-BANSOS.") from exc
    if len(payload) > MAX_BACKUP_BYTES:
        raise ValueError("Ukuran data di dalam file cadangan melebihi batas 512 MB.")

    header, separator, sql_dump = payload.partition(b"\n\n")
    if not separator or not header.startswith(BACKUP_HEADER.rstrip()):
        raise ValueError("Format file cadangan tidak dikenali.")
    database_line = next(
        (line for line in header.splitlines() if line.startswith(b"-- database=")),
        None,
    )
    if not database_line or database_line.partition(b"=")[2].decode("utf-8") != expected_database:
        raise ValueError("File cadangan berasal dari database yang berbeda.")
    return sql_dump


def _restore_sql(sql_dump: bytes, database_name: str) -> None:
    executable = shutil.which("mysql")
    if not executable:
        raise RuntimeError("Perintah mysql belum tersedia pada server.")
    url = _database_url()
    with _mysql_option_file(url) as option_file:
        result = subprocess.run(
            [
                executable,
                f"--defaults-extra-file={option_file}",
                *MYSQL_CLIENT_TLS_ARGS,
                "--binary-mode=1",
                database_name,
            ],
            input=sql_dump,
            capture_output=True,
            timeout=600,
            check=False,
        )
    if result.returncode:
        logger.error("Pemulihan database gagal (exit %s).", result.returncode)
        raise RuntimeError("Pemulihan database gagal. Cadangan sebelum pemulihan tetap disimpan.")


def _write_encrypted_backup(encrypted: bytes, now: datetime) -> Path:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    filename = f"sibansos-{now.strftime('%Y%m%d-%H%M%S')}.sibak"
    final_path = BACKUP_DIR / filename
    temporary_path = BACKUP_DIR / f".{filename}.tmp"
    try:
        temporary_path.write_bytes(encrypted)
        os.replace(temporary_path, final_path)
    finally:
        if temporary_path.exists():
            temporary_path.unlink()
    return final_path


def prune_old_backups(now: datetime | None = None) -> None:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    cutoff = (now or datetime.now().astimezone()) - timedelta(days=BACKUP_RETENTION_DAYS)
    for path in BACKUP_DIR.iterdir():
        if BACKUP_FILE_PATTERN.fullmatch(path.name) and path.is_file():
            modified_at = datetime.fromtimestamp(path.stat().st_mtime).astimezone()
            if modified_at < cutoff:
                path.unlink()


def create_backup() -> dict[str, str | int]:
    now = datetime.now().astimezone()
    dump, database_name = _run_dump()
    encrypted = _make_backup_bytes(dump, database_name, now)
    path = _write_encrypted_backup(encrypted, now)
    prune_old_backups(now)
    return {
        "filename": path.name,
        "created_at": now.isoformat(),
        "size_bytes": path.stat().st_size,
    }


def list_backups() -> list[dict[str, str | int]]:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    backups = []
    for path in BACKUP_DIR.iterdir():
        if BACKUP_FILE_PATTERN.fullmatch(path.name) and path.is_file():
            created_at = datetime.fromtimestamp(path.stat().st_mtime).astimezone()
            backups.append({
                "filename": path.name,
                "created_at": created_at.isoformat(),
                "size_bytes": path.stat().st_size,
            })
    return sorted(backups, key=lambda item: item["created_at"], reverse=True)


def get_backup_path(filename: str) -> Path | None:
    if not BACKUP_FILE_PATTERN.fullmatch(filename):
        return None
    path = BACKUP_DIR / filename
    return path if path.is_file() else None


def restore_backup(encrypted: bytes) -> dict[str, str | int]:
    database_name = _database_url().database
    sql_dump = _decrypt_backup(encrypted, database_name)
    before_restore = create_backup()
    try:
        _restore_sql(sql_dump, database_name)
        from app.db.init_db import create_tables

        create_tables(max_retries=1)
    except Exception as restore_error:
        rollback_dump = _decrypt_backup(
            (BACKUP_DIR / before_restore["filename"]).read_bytes(),
            database_name,
        )
        try:
            _restore_sql(rollback_dump, database_name)
            from app.db.init_db import create_tables

            create_tables(max_retries=1)
        except Exception as rollback_error:
            logger.exception("Pemulihan otomatis setelah restore gagal juga gagal.")
            raise RuntimeError(
                "Pemulihan gagal dan pengembalian otomatis tidak berhasil. Hubungi pengelola server."
            ) from rollback_error
        raise RuntimeError(
            "Pemulihan gagal. Data sebelumnya telah dikembalikan dari cadangan otomatis."
        ) from restore_error
    return before_restore


def create_daily_backup_if_needed() -> None:
    now = datetime.now(ZoneInfo("Asia/Jakarta"))
    today = now.strftime("%Y%m%d")
    if any(
        item["filename"].startswith(f"sibansos-{today}-")
        for item in list_backups()
    ):
        return
    create_backup()


async def run_daily_backup_scheduler() -> None:
    timezone = ZoneInfo("Asia/Jakarta")
    if datetime.now(timezone).hour >= 2:
        try:
            await asyncio.to_thread(create_daily_backup_if_needed)
        except Exception:
            logger.exception("Backup otomatis saat backend mulai gagal.")

    while True:
        now = datetime.now(timezone)
        next_run = now.replace(hour=2, minute=0, second=0, microsecond=0)
        if next_run <= now:
            next_run += timedelta(days=1)
        await asyncio.sleep((next_run - now).total_seconds())
        try:
            await asyncio.to_thread(create_backup)
        except Exception:
            logger.exception("Backup otomatis harian gagal.")
