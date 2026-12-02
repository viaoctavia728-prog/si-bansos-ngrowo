import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { notificationService } from '../services/api';

export default function NotificationDrawer({
  open,
  onClose,
  onUnreadCountChange,
  service = notificationService,
  title = 'Informasi Desa Ngrowo',
}) {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [pendingIds, setPendingIds] = useState([]);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setActionsOpen(false);
    setLoading(true);
    setError('');

    service.getNotifications()
      .then((list) => {
        if (active) {
          const currentNotifications = Array.isArray(list) ? list : [];
          setNotifications(currentNotifications);
          onUnreadCountChange?.(
            currentNotifications.filter((item) => !item.is_read && !item.read_at).length,
          );
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || 'Notifikasi belum dapat dimuat.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, onUnreadCountChange, service]);

  const handleMarkAsRead = async (idNotification) => {
    if (pendingAction) return;
    const notification = notifications.find((item) => item.id_notification === idNotification);
    const wasUnread = notification && !notification.is_read && !notification.read_at;
    setPendingIds((current) => [...current, idNotification]);
    setError('');
    try {
      await service.markAsRead(idNotification);
      setNotifications((current) => current.map((item) => (
        item.id_notification === idNotification
          ? { ...item, is_read: true, read_at: new Date().toISOString() }
          : item
      )));
      if (wasUnread) onUnreadCountChange?.((current) => Math.max(0, current - 1));
    } catch (requestError) {
      setError(requestError.message || 'Status baca gagal disimpan.');
    } finally {
      setPendingIds((current) => current.filter((id) => id !== idNotification));
    }
  };

  const handleDismiss = async (idNotification) => {
    if (pendingAction) return;
    const notification = notifications.find((item) => item.id_notification === idNotification);
    const wasUnread = notification && !notification.is_read && !notification.read_at;
    setPendingIds((current) => [...current, idNotification]);
    setError('');
    try {
      await service.dismissNotification(idNotification);
      setNotifications((current) => current.filter((item) => item.id_notification !== idNotification));
      if (wasUnread) onUnreadCountChange?.((current) => Math.max(0, current - 1));
    } catch (requestError) {
      setError(requestError.message || 'Notifikasi gagal dihapus.');
    } finally {
      setPendingIds((current) => current.filter((id) => id !== idNotification));
    }
  };

  const handleBulkAction = async (action) => {
    if (pendingAction || pendingIds.length > 0) return;
    setActionsOpen(false);
    setPendingAction(action);
    setError('');

    try {
      if (action === 'mark-read') {
        await service.markAllAsRead();
        const readAt = new Date().toISOString();
        setNotifications((current) => current.map((item) => ({
          ...item,
          is_read: true,
          read_at: item.read_at || readAt,
        })));
        onUnreadCountChange?.(0);
      } else if (action === 'dismiss-read') {
        await service.dismissReadNotifications();
        setNotifications((current) => current.filter((item) => !item.is_read && !item.read_at));
      } else {
        await service.dismissAllNotifications();
        setNotifications([]);
        onUnreadCountChange?.(0);
      }
    } catch (requestError) {
      const fallbackMessage = action === 'mark-read'
        ? 'Semua notifikasi gagal ditandai dibaca.'
        : action === 'dismiss-read'
          ? 'Notifikasi yang sudah dibaca gagal dihapus.'
          : 'Semua notifikasi gagal dihapus.';
      setError(requestError.message || fallbackMessage);
    } finally {
      setPendingAction('');
    }
  };

  if (!open) return null;

  const unreadCount = notifications.filter((item) => !item.is_read && !item.read_at).length;
  const readCount = notifications.length - unreadCount;
  const isBusy = Boolean(pendingAction) || pendingIds.length > 0;
  const visibleNotifications = filter === 'unread'
    ? notifications.filter((item) => !item.is_read && !item.read_at)
    : notifications;

  return createPortal(
    <>
      <button
        type="button"
        aria-label="Tutup panel notifikasi"
        onClick={onClose}
        className="fixed inset-0 z-[60] bg-slate-950/25"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="notification-drawer-title"
        className="notification-drawer-enter fixed inset-y-0 right-0 z-[70] flex w-full max-w-md flex-col border-l border-emerald-100 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between bg-primary px-5 py-5 text-white">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-100">{title}</p>
            <h2 id="notification-drawer-title" className="mt-1 text-lg font-extrabold text-white">Pemberitahuan</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup notifikasi"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        <div className="relative flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            aria-label="Filter notifikasi"
            className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 focus:border-emerald-600 focus:outline-none"
          >
            <option value="all">Semua</option>
            <option value="unread">Belum dibaca ({unreadCount})</option>
          </select>
          <button
            type="button"
            onClick={() => setActionsOpen((current) => !current)}
            disabled={isBusy || loading}
            aria-label="Aksi notifikasi"
            aria-haspopup="menu"
            aria-expanded={actionsOpen}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            <span className="material-symbols-outlined">more_horiz</span>
          </button>
          {actionsOpen && (
            <div
              role="menu"
              aria-label="Aksi notifikasi"
              className="absolute right-4 top-[calc(100%-0.25rem)] z-20 w-72 rounded-2xl border border-slate-100 bg-white py-2 shadow-xl"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => handleBulkAction('mark-read')}
                disabled={unreadCount === 0 || isBusy}
                className="block w-full px-5 py-3 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400"
              >
                Tandai semua sudah dibaca
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => handleBulkAction('dismiss-read')}
                disabled={readCount === 0 || isBusy}
                className="block w-full px-5 py-3 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400"
              >
                Hapus yang sudah dibaca
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => handleBulkAction('dismiss-all')}
                disabled={notifications.length === 0 || isBusy}
                className="block w-full px-5 py-3 text-left text-sm text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:text-rose-300"
              >
                Hapus semua
              </button>
            </div>
          )}
        </div>

        {error && (
          <div role="alert" className="mx-4 mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            {error}
          </div>
        )}

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
              <span className="material-symbols-outlined animate-spin">progress_activity</span>
              Memuat notifikasi...
            </div>
          ) : visibleNotifications.length === 0 ? (
            <div className="py-12 text-center">
              <span className="material-symbols-outlined text-4xl text-slate-300">notifications_off</span>
              <p className="mt-2 text-sm font-bold text-primary">Tidak ada notifikasi</p>
            </div>
          ) : visibleNotifications.map((item) => {
            const isRead = !!item.read_at || !!item.is_read;
            const isPending = pendingIds.includes(item.id_notification);
            return (
              <article
                key={item.id_notification}
                className={`rounded-xl border p-4 ${
                  isRead ? 'border-emerald-100 bg-white' : 'border-emerald-200 bg-primary-soft/70'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">
                      {isRead ? 'Pemberitahuan Desa' : 'Belum dibaca'}
                    </p>
                    <h3 className="mt-1 text-sm font-bold text-slate-900">{item.title}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDismiss(item.id_notification)}
                    disabled={isPending || Boolean(pendingAction)}
                    aria-label={`Hapus notifikasi: ${item.title}`}
                    title="Hapus notifikasi"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                  >
                    <span className={`material-symbols-outlined text-[19px] ${isPending ? 'animate-spin' : ''}`}>
                      {isPending ? 'progress_activity' : 'delete'}
                    </span>
                  </button>
                </div>
                <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">{item.body}</p>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="text-[10px] text-slate-400">
                    {item.created_at
                      ? new Date(item.created_at).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                      : 'Baru saja'}
                  </span>
                  {!isRead && (
                    <button
                      type="button"
                      onClick={() => handleMarkAsRead(item.id_notification)}
                      disabled={isPending || Boolean(pendingAction)}
                      className="text-[11px] font-bold text-emerald-800 hover:underline disabled:opacity-50"
                    >
                      Tandai dibaca
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>

      </aside>
    </>,
    document.body,
  );
}
