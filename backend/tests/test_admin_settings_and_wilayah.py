import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api.routes.site_settings import update_public_site_settings, update_staff_portal_pin
from app.api.routes.wilayah import archive_wilayah, create_wilayah, get_wilayah, update_wilayah
from app.core.security import hash_password, verify_password
from app.db.base import Base
from app.models import AppSetting, User
from app.schemas.site_settings import PublicSiteSettingsUpdate, StaffPortalPinUpdate
from app.schemas.wilayah import WilayahCreate, WilayahUpdate


def create_test_session():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    return sessionmaker(bind=engine)()


def create_admin(db):
    admin = User(
        nik="0000000000000001",
        nama_lengkap="Admin Desa",
        password_hash=hash_password("password-admin"),
        role="admin",
    )
    db.add(admin)
    db.commit()
    return admin


def test_admin_can_save_public_settings_and_only_hashed_staff_pin():
    db = create_test_session()
    try:
        admin = create_admin(db)
        actor = {"id_user": admin.id_user}

        settings = update_public_site_settings(
            PublicSiteSettingsUpdate(
                public_contact=" 08123456789 ",
                office_address=" Balai Desa Ngrowo ",
                office_hours=" 08.00-15.00 WIB ",
            ),
            db,
            actor,
        )
        assert settings == {
            "public_contact": "08123456789",
            "office_address": "Balai Desa Ngrowo",
            "office_hours": "08.00-15.00 WIB",
        }

        result = update_staff_portal_pin(
            StaffPortalPinUpdate(current_password="password-admin", new_staff_pin="4321"),
            db,
            actor,
        )
        setting = db.query(AppSetting).filter_by(key="staff_portal_pin_hash").one()
        assert result["status"] == "success"
        assert setting.value != "4321"
        assert verify_password("4321", setting.value)
    finally:
        db.close()


def test_admin_can_distinguish_inactive_archived_and_reactivated_wilayah():
    db = create_test_session()
    try:
        admin = create_admin(db)
        actor = {"id_user": admin.id_user}
        original = create_wilayah(WilayahCreate(rt="001", rw="002"), db, actor)

        with pytest.raises(HTTPException) as error:
            archive_wilayah(original.id_wilayah, db, actor)
        assert error.value.status_code == 409

        inactive = update_wilayah(
            original.id_wilayah,
            WilayahUpdate(is_active=False),
            db,
            actor,
        )
        assert inactive.is_active is False
        assert inactive.is_archived is False
        assert get_wilayah(db) == []

        archive_wilayah(original.id_wilayah, db, actor)
        archived = db.query(type(original)).filter_by(id_wilayah=original.id_wilayah).one()
        assert archived.is_active is False
        assert archived.is_archived is True
        with pytest.raises(HTTPException) as error:
            create_wilayah(WilayahCreate(rt="001", rw="002"), db, actor)
        assert error.value.status_code == 409

        unarchived = update_wilayah(
            original.id_wilayah,
            WilayahUpdate(is_archived=False),
            db,
            actor,
        )
        assert unarchived.is_active is False
        assert unarchived.is_archived is False

        reactivated = create_wilayah(WilayahCreate(rt="001", rw="002", nama_ketua_rt="Bu Sari"), db, actor)

        assert reactivated.id_wilayah == original.id_wilayah
        assert reactivated.is_active is True
        assert reactivated.is_archived is False
        assert reactivated.nama_ketua_rt == "Bu Sari"
    finally:
        db.close()


def test_admin_cannot_change_wilayah_code_when_linked_to_resident():
    db = create_test_session()
    try:
        admin = create_admin(db)
        actor = {"id_user": admin.id_user}
        wilayah = create_wilayah(WilayahCreate(rt="001", rw="002"), db, actor)
        resident = User(
            nik="3524000000000001",
            nama_lengkap="Warga",
            password_hash="hash",
            role="user",
            id_wilayah=wilayah.id_wilayah,
        )
        db.add(resident)
        db.commit()

        with pytest.raises(HTTPException) as error:
            update_wilayah(
                wilayah.id_wilayah,
                WilayahUpdate(rt="003"),
                db,
                actor,
            )
        assert error.value.status_code == 409
        assert "terhubung" in error.value.detail
    finally:
        db.close()
