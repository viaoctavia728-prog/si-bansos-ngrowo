import json
import os

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from datetime import datetime

from app.api.deps import get_current_admin, get_current_user
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.fcm_device_token import FcmDeviceToken
from app.models.notification import NotificationHistory
from app.models.notification_read import NotificationRead
from app.models.user import User
from app.schemas.notifications import (
    FcmNotificationCreate,
    FcmTargetNotificationCreate,
    FcmTokenRegistration,
)

router = APIRouter()


@router.post("/fcm/token", status_code=status.HTTP_201_CREATED)
def register_fcm_token(
    data: FcmTokenRegistration,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user.get("id_user")
    if not user_id:
        raise HTTPException(status_code=401, detail="Token pengguna tidak valid.")
    device = db.query(FcmDeviceToken).filter(FcmDeviceToken.token == data.token).first()
    if device:
        device.id_user = user_id
    else:
        db.add(FcmDeviceToken(id_user=user_id, token=data.token))
    db.commit()
    return {"status": "registered"}


def _get_firebase_messaging():
    try:
        import firebase_admin
        from firebase_admin import credentials, messaging
    except ImportError as exc:
        raise HTTPException(status_code=503, detail="Firebase Admin SDK belum terpasang.") from exc

    credential_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
    credential_json = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON") or os.getenv("FIREBASE_SERVICE_ACCOUNT")
    project_id = os.getenv("FIREBASE_PROJECT_ID")
    if not credential_path and not credential_json and not project_id:
        raise HTTPException(status_code=503, detail="FCM belum dikonfigurasi pada server.")

    try:
        firebase_admin.get_app()
    except ValueError:
        try:
            if credential_json:
                service_account = json.loads(credential_json)
                credential = credentials.Certificate(service_account)
                project_id = project_id or service_account.get("project_id")
            elif credential_path:
                credential = credentials.Certificate(credential_path)
            else:
                credential = credentials.ApplicationDefault()
            options = {"projectId": project_id} if project_id else None
            firebase_admin.initialize_app(credential, options)
        except Exception as exc:
            raise HTTPException(status_code=503, detail="Kredensial FCM server tidak valid.") from exc
    return messaging


@router.post("/fcm/send-to-token")
def send_fcm_to_token(
    notification: FcmTargetNotificationCreate,
    current_admin: dict = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    device = db.query(FcmDeviceToken).filter(FcmDeviceToken.token == notification.target_token).first()
    if not device:
        raise HTTPException(status_code=404, detail="Token perangkat belum terdaftar.")

    messaging = _get_firebase_messaging()
    message = messaging.Message(
        notification=messaging.Notification(title=notification.title, body=notification.body),
        token=notification.target_token,
    )
    try:
        message_id = messaging.send(message)
    except Exception as exc:
        if getattr(exc, "code", "") in {
            "messaging/registration-token-not-registered",
            "messaging/invalid-registration-token",
        }:
            db.delete(device)
            db.commit()
            raise HTTPException(status_code=410, detail="Token perangkat sudah tidak berlaku.") from exc
        raise HTTPException(status_code=502, detail="Firebase gagal mengirim notifikasi.") from exc

    db.add(
        NotificationHistory(
            id_user=device.id_user,
            title=notification.title,
            body=notification.body,
            created_at=datetime.utcnow(),
        )
    )
    db.add(
        AuditLog(
            id_user=current_admin.get("id_user"),
            aktivitas=f"Mengirim notifikasi FCM ke satu perangkat: {notification.title}",
        )
    )
    db.commit()
    return {"status": "success", "message_id": message_id}


@router.post("/fcm/send")
def send_fcm_notification(
    notification: FcmNotificationCreate,
    current_admin: dict = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    # 1. Simpan selalu ke tabel NotificationHistory (In-App Database Notification)
    in_app_notif = NotificationHistory(
        title=notification.title,
        body=notification.body,
        created_at=datetime.utcnow(),
    )
    db.add(in_app_notif)
    db.commit()
    db.refresh(in_app_notif)

    # 2. Opsional: Coba kirim via FCM jika ada token terdaftar
    tokens = [row.token for row in db.query(FcmDeviceToken.token).all()]
    sent = 0
    failed = 0
    if tokens:
        try:
            messaging = _get_firebase_messaging()
            invalid_tokens = []
            for start in range(0, len(tokens), 500):
                batch = tokens[start:start + 500]
                result = messaging.send_each_for_multicast(
                    messaging.MulticastMessage(
                        notification=messaging.Notification(title=notification.title, body=notification.body),
                        tokens=batch,
                    )
                )
                sent += result.success_count
                failed += result.failure_count
                for token, response in zip(batch, result.responses):
                    if response.exception and getattr(response.exception, "code", "") in {
                        "messaging/registration-token-not-registered",
                        "messaging/invalid-registration-token",
                    }:
                        invalid_tokens.append(token)
            if invalid_tokens:
                db.query(FcmDeviceToken).filter(FcmDeviceToken.token.in_(invalid_tokens)).delete(synchronize_session=False)
        except Exception:
            # Tetap lanjut karena In-App Notification sudah tersimpan di database
            pass

    db.add(
        AuditLog(
            id_user=current_admin.get("id_user"),
            aktivitas=f"Mengirim notifikasi pengumuman: {notification.title} (In-App Database)",
        )
    )
    db.commit()
    return {
        "status": "sent",
        "sent": sent if sent > 0 else 1,
        "failed": failed,
        "in_app": True,
        "id_notification": in_app_notif.id_notification,
        "message": "Notifikasi berhasil disiarkan dan tersimpan di database warga.",
    }


def send_automatic_notification_to_user(db: Session, id_user: int, title: str, body: str) -> bool:
    user = db.query(User).filter(User.id_user == id_user).first()
    if not user or not user.notifikasi_otomatis:
        return False
    tokens = [row.token for row in db.query(FcmDeviceToken.token).filter(FcmDeviceToken.id_user == id_user).all()]
    if not tokens:
        return False
    try:
        messaging = _get_firebase_messaging()
        for token in tokens:
            messaging.send(messaging.Message(notification=messaging.Notification(title=title, body=body), token=token))
        return True
    except Exception:
        return False


def send_automatic_notification_to_admins(
    db: Session, title: str, body: str, exclude_user_id: int | None = None
) -> int:
    query = db.query(User.id_user).filter(User.role == "admin", User.notifikasi_otomatis.is_(True))
    if exclude_user_id is not None:
        query = query.filter(User.id_user != exclude_user_id)
    admin_ids = [row.id_user for row in query.all()]
    tokens = [row.token for row in db.query(FcmDeviceToken.token).filter(FcmDeviceToken.id_user.in_(admin_ids)).all()]
    if not tokens:
        return 0
    try:
        messaging = _get_firebase_messaging()
        sent = 0
        for token in tokens:
            try:
                messaging.send(messaging.Message(notification=messaging.Notification(title=title, body=body), token=token))
                sent += 1
            except Exception:
                continue
        return sent
    except Exception:
        return 0


@router.get("")
@router.get("/")
@router.get("/warga")
def get_notifications(
    limit: int = 50,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user.get("id_user")
    dismissed_ids = (
        db.query(NotificationRead.id_notification)
        .filter(
            NotificationRead.id_user == user_id,
            NotificationRead.dismissed_at.isnot(None),
        )
    )
    notifs = (
        db.query(NotificationHistory)
        .filter(or_(NotificationHistory.id_user.is_(None), NotificationHistory.id_user == user_id))
        .filter(NotificationHistory.is_archived.is_(False))
        .filter(~NotificationHistory.id_notification.in_(dismissed_ids))
        .order_by(NotificationHistory.created_at.desc())
        .limit(limit)
        .all()
    )
    read_rows = (
        db.query(NotificationRead)
        .filter(
            NotificationRead.id_user == user_id,
            NotificationRead.id_notification.in_([notif.id_notification for notif in notifs]),
        )
        .all()
    ) if notifs else []
    read_by_notification = {row.id_notification: row.read_at for row in read_rows}
    return [
        {
            "id_notification": n.id_notification,
            "title": n.title,
            "body": n.body,
            "created_at": n.created_at.isoformat() if n.created_at else None,
            "read_at": (
                read_by_notification[n.id_notification].isoformat()
                if n.id_notification in read_by_notification
                else n.read_at.isoformat()
                if n.id_user == user_id and n.read_at
                else None
            ),
            "is_read": n.id_notification in read_by_notification or (n.id_user == user_id and n.read_at is not None),
        }
        for n in notifs
    ]


def _get_active_notifications_for_user(db: Session, user_id: int):
    dismissed_ids = (
        db.query(NotificationRead.id_notification)
        .filter(
            NotificationRead.id_user == user_id,
            NotificationRead.dismissed_at.isnot(None),
        )
    )
    return (
        db.query(NotificationHistory)
        .filter(or_(NotificationHistory.id_user.is_(None), NotificationHistory.id_user == user_id))
        .filter(NotificationHistory.is_archived.is_(False))
        .filter(~NotificationHistory.id_notification.in_(dismissed_ids))
        .all()
    )


def _get_notification_user_id(current_user: dict):
    user_id = current_user.get("id_user")
    if not user_id:
        raise HTTPException(status_code=401, detail="Token pengguna tidak valid.")
    return user_id


@router.patch("/read-all")
def mark_all_notifications_read(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = _get_notification_user_id(current_user)
    notifications = _get_active_notifications_for_user(db, user_id)
    notification_ids = [item.id_notification for item in notifications]
    read_rows = (
        db.query(NotificationRead)
        .filter(
            NotificationRead.id_user == user_id,
            NotificationRead.id_notification.in_(notification_ids),
        )
        .all()
    ) if notification_ids else []
    read_ids = {row.id_notification for row in read_rows}
    now = datetime.utcnow()
    newly_read = []

    for notification in notifications:
        already_read = (
            notification.id_notification in read_ids
            or (notification.id_user == user_id and notification.read_at is not None)
        )
        if not already_read:
            newly_read.append(NotificationRead(
                id_notification=notification.id_notification,
                id_user=user_id,
                read_at=now,
            ))

    if newly_read:
        db.add_all(newly_read)
        db.commit()
    return {"status": "success", "count": len(newly_read)}


def _dismiss_notifications(db: Session, user_id: int, notifications):
    if not notifications:
        return 0

    notification_ids = [item.id_notification for item in notifications]
    read_rows = (
        db.query(NotificationRead)
        .filter(
            NotificationRead.id_user == user_id,
            NotificationRead.id_notification.in_(notification_ids),
        )
        .all()
    )
    read_by_id = {row.id_notification: row for row in read_rows}
    now = datetime.utcnow()

    for notification in notifications:
        read_row = read_by_id.get(notification.id_notification)
        if read_row:
            read_row.dismissed_at = read_row.dismissed_at or now
        else:
            read_at = (
                notification.read_at
                if notification.id_user == user_id and notification.read_at
                else now
            )
            db.add(NotificationRead(
                id_notification=notification.id_notification,
                id_user=user_id,
                read_at=read_at,
                dismissed_at=now,
            ))

    db.commit()
    return len(notifications)


@router.delete("/dismiss-read")
def dismiss_read_notifications(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = _get_notification_user_id(current_user)
    notifications = _get_active_notifications_for_user(db, user_id)
    notification_ids = [item.id_notification for item in notifications]
    read_rows = (
        db.query(NotificationRead)
        .filter(
            NotificationRead.id_user == user_id,
            NotificationRead.id_notification.in_(notification_ids),
            NotificationRead.read_at.isnot(None),
            NotificationRead.dismissed_at.is_(None),
        )
        .all()
    ) if notification_ids else []
    read_ids = {row.id_notification for row in read_rows}
    read_notifications = [
        item for item in notifications
        if item.id_notification in read_ids
        or (item.id_user == user_id and item.read_at is not None)
    ]
    return {
        "status": "dismissed",
        "count": _dismiss_notifications(db, user_id, read_notifications),
    }


@router.delete("/dismiss-all")
def dismiss_all_notifications(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = _get_notification_user_id(current_user)
    count = _dismiss_notifications(
        db,
        user_id,
        _get_active_notifications_for_user(db, user_id),
    )
    return {"status": "dismissed", "count": count}


@router.delete("/{id_notification}/dismiss")
def dismiss_notification(
    id_notification: int,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user.get("id_user")
    if not user_id:
        raise HTTPException(status_code=401, detail="Token pengguna tidak valid.")

    notification = db.query(NotificationHistory).filter(
        NotificationHistory.id_notification == id_notification
    ).first()
    if (
        not notification
        or notification.is_archived
        or (notification.id_user is not None and notification.id_user != user_id)
    ):
        raise HTTPException(status_code=404, detail="Notifikasi tidak ditemukan.")

    now = datetime.utcnow()
    read_record = (
        db.query(NotificationRead)
        .filter(
            NotificationRead.id_notification == id_notification,
            NotificationRead.id_user == user_id,
        )
        .first()
    )
    if read_record:
        read_record.read_at = read_record.read_at or now
        read_record.dismissed_at = read_record.dismissed_at or now
    else:
        db.add(NotificationRead(
            id_notification=id_notification,
            id_user=user_id,
            read_at=now,
            dismissed_at=now,
        ))
    db.commit()
    return {"status": "dismissed", "id_notification": id_notification}


@router.get("/admin")
def get_admin_notifications(
    db: Session = Depends(get_db),
    _current_admin: dict = Depends(get_current_admin),
):
    notifs = db.query(NotificationHistory).order_by(NotificationHistory.created_at.desc()).limit(500).all()
    return [
        {
            "id_notification": notif.id_notification,
            "title": notif.title,
            "body": notif.body,
            "created_at": notif.created_at.isoformat() if notif.created_at else None,
            "is_archived": notif.is_archived,
        }
        for notif in notifs
    ]


@router.put("/{id_notification}")
def update_notification(
    id_notification: int,
    _current_admin: dict = Depends(get_current_admin),
):
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Notifikasi yang sudah dikirim tidak dapat diedit. Arsipkan lalu kirim koreksi sebagai notifikasi baru.",
    )


@router.patch("/{id_notification}/archive")
def archive_notification(
    id_notification: int,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    notif = db.query(NotificationHistory).filter(NotificationHistory.id_notification == id_notification).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Pengumuman tidak ditemukan.")
    if not notif.is_archived:
        notif.is_archived = True
        db.add(AuditLog(
            id_user=current_admin.get("id_user"),
            aktivitas=f"Mengarsipkan pengumuman: {notif.title}",
        ))
        db.commit()
    return {"status": "archived", "id_notification": id_notification}


@router.delete("/{id_notification}")
def delete_notification(
    id_notification: int,
    db: Session = Depends(get_db),
    current_admin: dict = Depends(get_current_admin),
):
    notif = db.query(NotificationHistory).filter(NotificationHistory.id_notification == id_notification).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Pengumuman tidak ditemukan.")
    return archive_notification(id_notification, db, current_admin)


@router.patch("/{id_notification}/read")
@router.post("/{id_notification}/read")
def mark_notification_read(
    id_notification: int,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    notif = db.query(NotificationHistory).filter(NotificationHistory.id_notification == id_notification).first()
    user_id = current_user.get("id_user")
    if not notif or notif.is_archived or (notif.id_user is not None and notif.id_user != user_id):
        raise HTTPException(status_code=404, detail="Notifikasi tidak ditemukan.")
    read_record = (
        db.query(NotificationRead)
        .filter(
            NotificationRead.id_notification == id_notification,
            NotificationRead.id_user == user_id,
        )
        .first()
    )
    if not read_record:
        db.add(NotificationRead(id_notification=id_notification, id_user=user_id, read_at=datetime.utcnow()))
        db.commit()
    return {"status": "success"}
