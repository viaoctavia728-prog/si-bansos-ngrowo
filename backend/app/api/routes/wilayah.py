from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_admin
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.user import User
from app.models.wilayah import WilayahNgrowo
from app.schemas.wilayah import WilayahCreate, WilayahResponse, WilayahUpdate

router = APIRouter()


@router.get("", response_model=list[WilayahResponse])
def get_wilayah(db: Session = Depends(get_db)):
    return (
        db.query(WilayahNgrowo)
        .filter(WilayahNgrowo.is_active.is_(True))
        .filter(WilayahNgrowo.is_archived.is_(False))
        .order_by(WilayahNgrowo.rw.asc(), WilayahNgrowo.rt.asc())
        .all()
    )


@router.get("/admin", response_model=list[WilayahResponse])
def get_admin_wilayah(
    db: Session = Depends(get_db),
    _current_admin: dict = Depends(get_current_admin),
):
    return (
        db.query(WilayahNgrowo)
        .order_by(WilayahNgrowo.rw.asc(), WilayahNgrowo.rt.asc())
        .all()
    )


@router.post("/admin", response_model=WilayahResponse, status_code=201)
def create_wilayah(
    data: WilayahCreate,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    wilayah = db.query(WilayahNgrowo).filter(
        WilayahNgrowo.rt == data.rt,
        WilayahNgrowo.rw == data.rw,
    ).first()
    if wilayah and wilayah.is_active:
        raise HTTPException(status_code=409, detail="Kombinasi RT/RW tersebut sudah terdaftar.")
    if wilayah:
        if wilayah.is_archived:
            raise HTTPException(
                status_code=409,
                detail="Kombinasi RT/RW tersebut ada di arsip. Keluarkan dari arsip sebelum mengaktifkannya.",
            )
        wilayah.is_active = True
        wilayah.nama_ketua_rt = data.nama_ketua_rt
        action = "mengaktifkan kembali"
    else:
        wilayah = WilayahNgrowo(**data.model_dump(), is_active=True)
        db.add(wilayah)
        action = "menambahkan"

    db.add(AuditLog(
        id_user=current_admin.get("id_user"),
        aktivitas=f"Admin {action} wilayah RT {data.rt} / RW {data.rw}.",
    ))
    db.commit()
    db.refresh(wilayah)
    return wilayah


@router.put("/admin/{id_wilayah}", response_model=WilayahResponse)
def update_wilayah(
    id_wilayah: int,
    data: WilayahUpdate,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    wilayah = db.query(WilayahNgrowo).filter(WilayahNgrowo.id_wilayah == id_wilayah).first()
    if not wilayah:
        raise HTTPException(status_code=404, detail="Data wilayah tidak ditemukan.")

    changes = data.model_dump(exclude_unset=True, exclude_none=True)
    if not changes:
        raise HTTPException(status_code=400, detail="Tidak ada perubahan data.")
    next_is_active = changes.get("is_active", wilayah.is_active)
    next_is_archived = changes.get("is_archived", wilayah.is_archived)
    if next_is_active and next_is_archived:
        raise HTTPException(
            status_code=400,
            detail="Wilayah yang diarsipkan tidak dapat aktif. Keluarkan dari arsip terlebih dahulu.",
        )
    next_rt = changes.get("rt", wilayah.rt)
    next_rw = changes.get("rw", wilayah.rw)
    if (next_rt, next_rw) != (wilayah.rt, wilayah.rw):
        linked_users = db.query(User.id_user).filter(User.id_wilayah == id_wilayah).first()
        if linked_users:
            raise HTTPException(
                status_code=409,
                detail="RT/RW tidak dapat diubah karena sudah terhubung ke akun warga. Nonaktifkan wilayah lama lalu tambahkan wilayah baru.",
            )
        duplicate = db.query(WilayahNgrowo.id_wilayah).filter(
            WilayahNgrowo.rt == next_rt,
            WilayahNgrowo.rw == next_rw,
            WilayahNgrowo.id_wilayah != id_wilayah,
            WilayahNgrowo.is_active.is_(True),
            WilayahNgrowo.is_archived.is_(False),
        ).first()
        if duplicate:
            raise HTTPException(status_code=409, detail="Kombinasi RT/RW tersebut sudah terdaftar.")

    was_active = wilayah.is_active
    was_archived = wilayah.is_archived
    for field, value in changes.items():
        setattr(wilayah, field, value)
    if next_is_archived:
        wilayah.is_active = False

    if next_is_archived and not was_archived:
        action = "mengarsipkan"
    elif was_archived and not next_is_archived:
        action = "mengeluarkan dari arsip"
    elif was_active and not wilayah.is_active:
        action = "menonaktifkan"
    elif not was_active and wilayah.is_active:
        action = "mengaktifkan kembali"
    else:
        action = "memperbarui"
    db.add(AuditLog(
        id_user=current_admin.get("id_user"),
        aktivitas=f"Admin {action} wilayah RT {wilayah.rt} / RW {wilayah.rw}.",
    ))
    db.commit()
    db.refresh(wilayah)
    return wilayah


@router.delete("/admin/{id_wilayah}")
def archive_wilayah(
    id_wilayah: int,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    wilayah = db.query(WilayahNgrowo).filter(WilayahNgrowo.id_wilayah == id_wilayah).first()
    if not wilayah:
        raise HTTPException(status_code=404, detail="Data wilayah tidak ditemukan.")
    if wilayah.is_archived:
        raise HTTPException(status_code=409, detail="Wilayah sudah diarsipkan.")
    if wilayah.is_active:
        raise HTTPException(
            status_code=409,
            detail="Nonaktifkan wilayah terlebih dahulu sebelum mengarsipkannya.",
        )

    wilayah.is_archived = True
    db.add(AuditLog(
        id_user=current_admin.get("id_user"),
        aktivitas=f"Admin mengarsipkan wilayah RT {wilayah.rt} / RW {wilayah.rw}.",
    ))
    db.commit()
    return {"status": "archived", "id_wilayah": id_wilayah}
