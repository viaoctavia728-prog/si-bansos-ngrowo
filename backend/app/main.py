import asyncio
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.deps import get_current_user
from app.api.routes import admin, auth, backups, bansos, house_validation, notifications, pengaduan, site_settings, wilayah
from app.core.backup import run_daily_backup_scheduler
from app.core.config import get_settings
from app.core.storage import UPLOAD_DIR
from app.db.init_db import create_tables

# Buat semua tabel jika belum ada
create_tables()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    backup_task = None
    if os.getenv("ENABLE_AUTOMATIC_BACKUPS", "true").lower() == "true":
        backup_task = asyncio.create_task(run_daily_backup_scheduler())
    try:
        yield
    finally:
        if backup_task:
            backup_task.cancel()
            try:
                await backup_task
            except asyncio.CancelledError:
                pass


app = FastAPI(
    title="SI-BANSOS NGROWO API",
    description="Backend API Sistem Informasi Transparansi & Pengaduan Bansos Desa Ngrowo",
    version="2.0.0",
    lifespan=lifespan,
)

# CORS Middleware agar frontend React/Vite dapat terhubung
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in get_settings().cors_origins.split(",") if origin.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Router utama
app.include_router(auth.router, prefix="/auth", tags=["Auth"])
app.include_router(auth.router, prefix="/api", tags=["Auth API"])
# Alias router untuk kompatibilitas endpoint langsung /login dan /register
app.include_router(auth.router, tags=["Auth Alias"])

app.include_router(bansos.router, prefix="/bansos", tags=["Bansos"])
app.include_router(bansos.router, prefix="/api/bansos", tags=["Bansos API"])
app.include_router(bansos.public_router, tags=["Bansos Publik"])

app.include_router(pengaduan.router, prefix="/pengaduan", tags=["Pengaduan"])
app.include_router(pengaduan.router, prefix="/api/pengaduan", tags=["Pengaduan API"])

app.include_router(admin.router, prefix="/admin", tags=["Admin"])
app.include_router(admin.router, prefix="/api/admin", tags=["Admin API"])
app.include_router(house_validation.router, prefix="/admin", tags=["House Validation AI"])
app.include_router(notifications.router, prefix="/notifications", tags=["Notifications"])
app.include_router(notifications.router, prefix="/api/notifications", tags=["Notifications API"])

app.include_router(wilayah.router, prefix="/wilayah", tags=["Wilayah"])
app.include_router(wilayah.router, prefix="/api/wilayah", tags=["Wilayah API"])
app.include_router(site_settings.router, prefix="/settings", tags=["Pengaturan Desa"])
app.include_router(backups.router, prefix="/admin/backups", tags=["Cadangan Data"])

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")


@app.get("/")
def root():
    return {"message": "Selamat Datang di API SI-BANSOS Desa Ngrowo!"}


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "app": "si-bansos-ngrowo",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/me")
def get_current_user_profile(current_user: dict = Depends(get_current_user)):
    return {"data": current_user}


from app.db.session import get_db
from app.api.deps import get_current_admin

@app.get("/jadwal")
def get_jadwal_alias(db=Depends(get_db)):
    return admin.get_jadwal_bansos(db)


@app.post("/jadwal")
def post_jadwal_alias(
    data: admin.JadwalBansosCreate,
    db=Depends(get_db),
    current_admin=Depends(get_current_admin),
):
    return admin.create_jadwal_bansos(data, db, current_admin)


@app.get("/api/jadwal")
def get_jadwal(db=Depends(get_db)):
    return admin.get_jadwal_bansos(db)