import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.api.routes.admin import (
    _apply_bantuan_from_pengaduan,
    _get_pengaduan_target_nik,
    update_status_pengaduan,
)
from app.db.base import Base
from app.models import DataBansos, EligibleResident, PengaduanBansos, User
from app.schemas.pengaduan import PengaduanAdminUpdate


def create_test_session():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    return sessionmaker(bind=engine)()


def create_user(db, nik, name):
    user = User(
        nik=nik,
        nama_lengkap=name,
        password_hash="test",
        role="warga",
        rt="001",
        rw="002",
    )
    db.add(user)
    db.flush()
    return user


def create_report(db, reporter, category, reported_nik=None, program="PKH"):
    report = PengaduanBansos(
        nomor_tiket=f"ADU-{category[:8]}",
        id_user=reporter.id_user,
        nik_terlapor=reported_nik,
        kategori_aduan=category,
        program_terkait=program,
        deskripsi_kejadian="Laporan untuk pengujian tindak lanjut.",
    )
    db.add(report)
    db.flush()
    return report


def test_desil_target_never_falls_back_to_reporter_except_for_self_appeal():
    db = create_test_session()
    try:
        reporter = create_user(db, "3524000000000001", "Pelapor")
        other_report = create_report(db, reporter, "Warga Mampu Terima Bansos")
        self_report = create_report(db, reporter, "Sanggah Data Mandiri")

        assert _get_pengaduan_target_nik(db, other_report, PengaduanAdminUpdate(desil=6)) is None
        assert _get_pengaduan_target_nik(db, self_report, PengaduanAdminUpdate(desil=6)) == reporter.nik
    finally:
        db.close()


def test_reported_resident_is_target_for_assistance_assignment():
    db = create_test_session()
    try:
        reporter = create_user(db, "3524000000000002", "Pelapor")
        reported = create_user(db, "3524000000000003", "Warga Dinilai")
        report = create_report(db, reporter, "Warga Miskin Terlewat", reported.nik)
        update = PengaduanAdminUpdate(
            desil=3,
            jenis_bansos="PKH",
            periode_tahun=2026,
            nik_penerima=reported.nik,
        )

        assert _get_pengaduan_target_nik(db, report, update) == reported.nik
        result = _apply_bantuan_from_pengaduan(db, report, update)
        benefit = db.query(DataBansos).one()

        assert result["nik"] == reported.nik
        assert report.nik_terlapor == reported.nik
        assert benefit.nik_penerima == reported.nik
        assert benefit.nama_penerima == "Warga Dinilai"

        assert db.query(DataBansos).count() == 1
    finally:
        db.close()


def test_completed_complaint_cannot_change_desil_without_a_resolved_target(monkeypatch):
    db = create_test_session()
    try:
        admin = create_user(db, "3524000000000004", "Admin")
        reporter = create_user(db, "3524000000000005", "Pelapor")
        resident = EligibleResident(
            nik=reporter.nik,
            nama_lengkap=reporter.nama_lengkap,
            nama_normalized=reporter.nama_lengkap.lower(),
            desil=4,
        )
        db.add(resident)
        report = create_report(db, reporter, "Warga Mampu Terima Bansos", program="PKH")
        db.commit()
        monkeypatch.setattr(
            "app.api.routes.notifications.send_automatic_notification_to_user",
            lambda **kwargs: True,
        )

        with pytest.raises(HTTPException) as error:
            update_status_pengaduan(
                report.id_laporan,
                PengaduanAdminUpdate(status_laporan="selesai", desil=8),
                db,
                {"id_user": admin.id_user},
            )

        assert error.value.status_code == 422
        db.refresh(resident)
        assert resident.desil == 4
        assert db.query(DataBansos).count() == 0
    finally:
        db.close()


def test_completing_other_complaint_categories_does_not_assign_aid(monkeypatch):
    db = create_test_session()
    try:
        admin = create_user(db, "3524000000000006", "Admin")
        reporter = create_user(db, "3524000000000007", "Pelapor")
        report = create_report(db, reporter, "Warga Mampu Terima Bansos")
        db.commit()
        monkeypatch.setattr(
            "app.api.routes.notifications.send_automatic_notification_to_user",
            lambda **kwargs: True,
        )

        updated = update_status_pengaduan(
            report.id_laporan,
            PengaduanAdminUpdate(status_laporan="selesai", catatan_admin="Sudah ditinjau"),
            db,
            {"id_user": admin.id_user},
        )

        assert updated.status_laporan == "selesai"
        assert db.query(DataBansos).count() == 0
    finally:
        db.close()


def test_self_appeal_can_add_assistance_for_reporter(monkeypatch):
    db = create_test_session()
    try:
        admin = create_user(db, "3524000000000008", "Admin")
        reporter = create_user(db, "3524000000000009", "Pelapor")
        report = create_report(db, reporter, "Sanggah Data Mandiri", program="BPNT")
        db.commit()
        monkeypatch.setattr(
            "app.api.routes.notifications.send_automatic_notification_to_user",
            lambda **kwargs: True,
        )

        update_status_pengaduan(
            report.id_laporan,
            PengaduanAdminUpdate(
                status_laporan="selesai",
                tindakan_bantuan="tambah",
                periode_tahun=2026,
            ),
            db,
            {"id_user": admin.id_user},
        )

        benefit = db.query(DataBansos).one()
        assert benefit.nik_penerima == reporter.nik
        assert benefit.jenis_bansos == "BPNT"
        assert benefit.periode_tahun == 2026
    finally:
        db.close()


def test_reported_resident_can_update_or_archive_only_their_assistance(monkeypatch):
    db = create_test_session()
    try:
        admin = create_user(db, "3524000000000010", "Admin")
        reporter = create_user(db, "3524000000000011", "Pelapor")
        reported = create_user(db, "3524000000000012", "Warga Dinilai")
        report = create_report(db, reporter, "Warga Mampu Terima Bansos", reported.nik, "PKH")
        benefit = DataBansos(
            nik_penerima=reported.nik,
            nama_penerima=reported.nama_lengkap,
            jenis_bansos="PKH",
            periode_tahun=2025,
            status_penerima="aktif",
            rt="001",
            rw="002",
        )
        db.add(benefit)
        db.commit()
        monkeypatch.setattr(
            "app.api.routes.notifications.send_automatic_notification_to_user",
            lambda **kwargs: True,
        )

        update_status_pengaduan(
            report.id_laporan,
            PengaduanAdminUpdate(
                status_laporan="selesai",
                tindakan_bantuan="ubah",
                id_bansos=benefit.id_bansos,
                jenis_bansos="BPNT",
                periode_tahun=2026,
            ),
            db,
            {"id_user": admin.id_user},
        )
        db.refresh(benefit)
        assert benefit.jenis_bansos == "BPNT"
        assert benefit.periode_tahun == 2026
        assert benefit.nik_penerima == reported.nik

        update_status_pengaduan(
            report.id_laporan,
            PengaduanAdminUpdate(
                status_laporan="selesai",
                tindakan_bantuan="arsipkan",
                id_bansos=benefit.id_bansos,
            ),
            db,
            {"id_user": admin.id_user},
        )
        db.refresh(benefit)
        assert benefit.is_active is False
        assert db.query(DataBansos).count() == 1
    finally:
        db.close()


def test_desil_update_uses_reporter_for_self_appeal_and_nik_for_other_reports(monkeypatch):
    db = create_test_session()
    try:
        admin = create_user(db, "3524000000000013", "Admin")
        reporter = create_user(db, "3524000000000014", "Pelapor")
        reported = create_user(db, "3524000000000015", "Warga Dinilai")
        reporter_resident = EligibleResident(
            nik=reporter.nik,
            nama_lengkap=reporter.nama_lengkap,
            nama_normalized=reporter.nama_lengkap.lower(),
            desil=4,
        )
        reported_resident = EligibleResident(
            nik=reported.nik,
            nama_lengkap=reported.nama_lengkap,
            nama_normalized=reported.nama_lengkap.lower(),
            desil=5,
        )
        db.add_all([reporter_resident, reported_resident])
        self_report = create_report(db, reporter, "Sanggah Data Mandiri", program="Desil Tidak Sesuai")
        other_report = create_report(
            db,
            reporter,
            "Warga Miskin Terlewat",
            reported.nik,
            "Desil Tidak Sesuai",
        )
        db.commit()
        monkeypatch.setattr(
            "app.api.routes.notifications.send_automatic_notification_to_user",
            lambda **kwargs: True,
        )

        update_status_pengaduan(
            self_report.id_laporan,
            PengaduanAdminUpdate(status_laporan="selesai", desil=2),
            db,
            {"id_user": admin.id_user},
        )
        update_status_pengaduan(
            other_report.id_laporan,
            PengaduanAdminUpdate(status_laporan="selesai", desil=8),
            db,
            {"id_user": admin.id_user},
        )

        db.refresh(reporter_resident)
        db.refresh(reported_resident)
        assert reporter_resident.desil == 2
        assert reported_resident.desil == 8
        assert other_report.nik_terlapor == reported.nik
    finally:
        db.close()
