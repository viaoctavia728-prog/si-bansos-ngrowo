import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminApiClient, getAssetUrl } from '../../services/apiClient';
import { adminAuthService } from '../../services/admin/adminAuth';
import { adminService } from '../../services/admin/adminApi';

const EMPTY_FORM = {
  nama_lengkap: '',
  username: '',
  no_hp: '',
  alamat_detail: '',
};

const EMPTY_SECURITY = {
  login_alert_enabled: true,
  active_sessions: [],
  login_history: [],
  history_retention_days: 90,
  current_session_registered: false,
};

const TABS = [
  { id: 'account', label: 'Informasi Akun', icon: 'person' },
  { id: 'security', label: 'Keamanan & Sandi', icon: 'shield_lock' },
  { id: 'history', label: 'Riwayat Login', icon: 'history' },
];

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

function Feedback({ feedback }) {
  if (!feedback) return null;
  const isError = feedback.type === 'error';
  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={`rounded-xl border px-4 py-3 text-sm font-semibold ${
        isError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'
      }`}
    >
      {feedback.text}
    </div>
  );
}

function PasswordInput({ label, value, onChange, disabled, autoComplete, minLength, maxLength, required = true }) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="block text-xs font-semibold text-slate-700">
      {label}
      <div className="relative mt-1">
        <input
          required={required}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          disabled={disabled}
          autoComplete={autoComplete}
          minLength={minLength}
          maxLength={maxLength}
          className="gov-input pr-12"
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={`${visible ? 'Sembunyikan' : 'Lihat'} ${label.toLowerCase()}`}
          aria-pressed={visible}
          className="absolute inset-y-0 right-2 flex items-center px-2 text-slate-500 hover:text-emerald-800"
        >
          <span className="material-symbols-outlined text-[20px]">{visible ? 'visibility_off' : 'visibility'}</span>
        </button>
      </div>
    </label>
  );
}

function InfoRow({ label, value }) {
  return (
    <div className="grid gap-1 border-b border-slate-100 py-3 last:border-b-0 sm:grid-cols-[minmax(150px,0.8fr)_1.2fr] sm:gap-4">
      <dt className="text-xs font-semibold text-slate-500">{label}</dt>
      <dd className="break-words text-sm font-medium text-slate-800">{value || 'Belum diisi'}</dd>
    </div>
  );
}

function LoginSessionRow({ session, showStatus = false }) {
  const statusLabel = session.is_current
    ? 'Sesi saat ini'
    : session.status === 'active'
      ? 'Aktif'
      : session.status === 'revoked'
        ? 'Sudah keluar'
        : 'Kedaluwarsa';
  return (
    <article className="flex flex-col gap-3 border-b border-slate-100 py-4 last:border-b-0 sm:flex-row sm:items-center">
      <span className={`material-symbols-outlined flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${session.is_current ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>
        {session.device.toLowerCase().includes('android') || session.device.toLowerCase().includes('ios') ? 'smartphone' : 'computer'}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-bold text-slate-800">{session.device}</p>
          {showStatus && (
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${session.is_current ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
              {statusLabel}
            </span>
          )}
        </div>
        <p className="mt-1 text-xs text-slate-500">IP {session.ip_address}</p>
      </div>
      <time className="shrink-0 text-xs text-slate-500">{formatDateTime(session.created_at)}</time>
    </article>
  );
}

export default function AdminProfile() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState(() => adminAuthService.getCurrentUser());
  const [form, setForm] = useState(EMPTY_FORM);
  const [activeTab, setActiveTab] = useState('account');
  const [editMode, setEditMode] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [profilePhotoError, setProfilePhotoError] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState(null);
  const [security, setSecurity] = useState(EMPTY_SECURITY);
  const [loadingSecurity, setLoadingSecurity] = useState(true);
  const [securityError, setSecurityError] = useState('');
  const [securityFeedback, setSecurityFeedback] = useState(null);
  const [passwordFormOpen, setPasswordFormOpen] = useState(false);
  const [pinFormOpen, setPinFormOpen] = useState(false);
  const [savingPin, setSavingPin] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingAlertPreference, setSavingAlertPreference] = useState(false);
  const [passwordForm, setPasswordForm] = useState({
    current_password: '',
    new_password: '',
    confirm_password: '',
  });
  const [pinForm, setPinForm] = useState({
    current_password: '',
    new_staff_pin: '',
    confirm_pin: '',
  });

  const loadProfile = useCallback(async () => {
    try {
      setLoadingProfile(true);
      const { data } = await adminApiClient.get('/auth/me');
      setProfile(data);
      setProfilePhotoError(false);
      setForm({
        nama_lengkap: data.nama_lengkap || '',
        username: data.username || '',
        no_hp: data.no_hp || '',
        alamat_detail: data.alamat_detail || '',
      });
      localStorage.setItem('admin_user', JSON.stringify(data));
    } catch (error) {
      setProfileFeedback({ type: 'error', text: error.message || 'Profil admin gagal dimuat.' });
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  const loadSecurity = useCallback(async () => {
    try {
      setLoadingSecurity(true);
      setSecurityError('');
      setSecurity(await adminService.getAdminSecurity());
    } catch (error) {
      setSecurityError(error.message || 'Informasi keamanan admin gagal dimuat.');
    } finally {
      setLoadingSecurity(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
    loadSecurity();
  }, [loadProfile, loadSecurity]);

  const initials = (profile?.nama_lengkap || 'Admin')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  const updateField = (event) => {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  const cancelEdit = () => {
    setForm({
      nama_lengkap: profile?.nama_lengkap || '',
      username: profile?.username || '',
      no_hp: profile?.no_hp || '',
      alamat_detail: profile?.alamat_detail || '',
    });
    setEditMode(false);
    setProfileFeedback(null);
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    try {
      setSavingProfile(true);
      setProfileFeedback(null);
      const { data } = await adminApiClient.patch('/auth/me', form);
      setProfile(data);
      localStorage.setItem('admin_user', JSON.stringify(data));
      setEditMode(false);
      setProfileFeedback({ type: 'success', text: 'Profil admin berhasil diperbarui.' });
    } catch (error) {
      setProfileFeedback({ type: 'error', text: error.message || 'Profil admin gagal diperbarui.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const uploadPhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const payload = new FormData();
    payload.append('file', file);
    try {
      setSavingPhoto(true);
      setProfileFeedback(null);
      const { data } = await adminApiClient.post('/auth/me/photo', payload);
      setProfile(data);
      setProfilePhotoError(false);
      localStorage.setItem('admin_user', JSON.stringify(data));
      setProfileFeedback({ type: 'success', text: 'Foto profil berhasil diperbarui.' });
    } catch (error) {
      setProfileFeedback({ type: 'error', text: error.message || 'Foto profil gagal diperbarui.' });
    } finally {
      setSavingPhoto(false);
    }
  };

  const logoutAndReturnToLogin = (message) => {
    adminAuthService.logout();
    sessionStorage.setItem('staff_portal_access', 'granted');
    navigate('/admin/login', { replace: true, state: { notice: message } });
  };

  const changePassword = async (event) => {
    event.preventDefault();
    if (passwordForm.new_password !== passwordForm.confirm_password) {
      setSecurityFeedback({ type: 'error', text: 'Konfirmasi password baru tidak cocok.' });
      return;
    }
    try {
      setSavingPassword(true);
      setSecurityFeedback(null);
      await adminService.changeAdminPassword({
        current_password: passwordForm.current_password,
        new_password: passwordForm.new_password,
      });
      logoutAndReturnToLogin('Password berhasil diubah. Silakan masuk kembali dengan password baru.');
    } catch (error) {
      setSecurityFeedback({ type: 'error', text: error.message || 'Password gagal diperbarui.' });
    } finally {
      setSavingPassword(false);
    }
  };

  const changePin = async (event) => {
    event.preventDefault();
    if (pinForm.new_staff_pin.length < 4) {
      setSecurityFeedback({ type: 'error', text: 'PIN Portal Petugas minimal 4 karakter.' });
      return;
    }
    if (pinForm.new_staff_pin !== pinForm.confirm_pin) {
      setSecurityFeedback({ type: 'error', text: 'Konfirmasi PIN tidak cocok.' });
      return;
    }
    try {
      setSavingPin(true);
      setSecurityFeedback(null);
      await adminService.updateStaffPortalPin({
        current_password: pinForm.current_password,
        new_staff_pin: pinForm.new_staff_pin,
      });
      setPinForm({ current_password: '', new_staff_pin: '', confirm_pin: '' });
      setSecurityFeedback({ type: 'success', text: 'PIN Portal Petugas berhasil diganti.' });
    } catch (error) {
      setSecurityFeedback({ type: 'error', text: error.message || 'PIN Portal Petugas gagal diperbarui.' });
    } finally {
      setSavingPin(false);
    }
  };

  const updateLoginAlert = async (enabled) => {
    try {
      setSavingAlertPreference(true);
      setSecurityFeedback(null);
      const result = await adminService.updateAdminLoginAlert(enabled);
      setSecurity((current) => ({ ...current, login_alert_enabled: result.login_alert_enabled }));
      setSecurityFeedback({
        type: 'success',
        text: result.login_alert_enabled ? 'Peringatan login baru diaktifkan.' : 'Peringatan login baru dimatikan.',
      });
    } catch (error) {
      setSecurityFeedback({ type: 'error', text: error.message || 'Pengaturan peringatan login gagal disimpan.' });
    } finally {
      setSavingAlertPreference(false);
    }
  };

  const revokeAllSessions = async () => {
    if (!window.confirm('Keluar dari semua sesi admin, termasuk perangkat ini? Kamu perlu masuk kembali.')) return;
    try {
      await adminService.revokeAdminSessions();
      logoutAndReturnToLogin('Semua sesi admin sudah dikeluarkan. Silakan masuk kembali.');
    } catch (error) {
      setSecurityFeedback({ type: 'error', text: error.message || 'Sesi admin gagal dikeluarkan.' });
    }
  };

  const renderAccountTab = () => (
    <section className="p-5 sm:p-6">
      <Feedback feedback={profileFeedback} />
      {editMode ? (
        <form onSubmit={saveProfile} className="mt-2 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-700">
              Nama Lengkap
              <input required maxLength={100} name="nama_lengkap" value={form.nama_lengkap} onChange={updateField} disabled={savingProfile} className="gov-input mt-1" />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Username
              <div className="relative mt-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">@</span>
                <input required maxLength={50} name="username" value={form.username} onChange={updateField} disabled={savingProfile} className="gov-input pl-7" />
              </div>
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Nomor Telepon Admin
              <input type="tel" maxLength={15} name="no_hp" value={form.no_hp} onChange={updateField} disabled={savingProfile} className="gov-input mt-1" placeholder="Nomor kontak akun admin" />
              <span className="mt-1 block font-normal text-slate-500">Hanya informasi akun admin, bukan otomatis ditampilkan ke warga.</span>
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Alamat Admin
              <input maxLength={255} name="alamat_detail" value={form.alamat_detail} onChange={updateField} disabled={savingProfile} className="gov-input mt-1" placeholder="Alamat yang terkait dengan akun admin" />
              <span className="mt-1 block font-normal text-slate-500">Bukan alamat kantor desa di informasi layanan.</span>
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button type="button" onClick={cancelEdit} disabled={savingProfile} className="gov-btn-outline">Batal</button>
            <button type="submit" disabled={savingProfile} className="gov-btn-primary">
              <span className="material-symbols-outlined text-base">{savingProfile ? 'progress_activity' : 'save'}</span>
              {savingProfile ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      ) : (
        <dl className="mt-1">
          <InfoRow label="Nama Lengkap" value={loadingProfile ? 'Memuat...' : profile?.nama_lengkap} />
          <InfoRow label="Username" value={profile?.username ? `@${profile.username}` : ''} />
          <InfoRow label="Nomor Telepon Admin" value={profile?.no_hp} />
          <InfoRow label="Alamat Admin" value={profile?.alamat_detail} />
        </dl>
      )}
    </section>
  );

  const renderSecurityTab = () => (
    <div className="space-y-5 p-5 sm:p-6">
      <Feedback feedback={securityFeedback} />
      {securityError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{securityError}</div>}

      <section className="rounded-xl border border-slate-200 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-extrabold text-slate-800">Kata Sandi Akun</h2>
            <p className="mt-1 text-xs text-slate-500">Ganti kata sandi admin. Setelah disimpan, semua sesi akan berakhir dan kamu diminta masuk lagi.</p>
          </div>
          <button
            type="button"
            aria-expanded={passwordFormOpen}
            aria-controls="admin-password-form"
            onClick={() => setPasswordFormOpen((open) => !open)}
            disabled={savingPassword}
            className="gov-btn-outline min-h-9 shrink-0"
          >
            <span className="material-symbols-outlined text-base">{passwordFormOpen ? 'close' : 'lock_reset'}</span>
            {passwordFormOpen ? 'Tutup' : 'Ubah Password'}
          </button>
        </div>
        {passwordFormOpen && <form id="admin-password-form" onSubmit={changePassword} className="mt-4 grid gap-3 sm:grid-cols-3">
          <PasswordInput
            label="Password saat ini"
            value={passwordForm.current_password}
            onChange={(event) => setPasswordForm((current) => ({ ...current, current_password: event.target.value }))}
            disabled={savingPassword}
            autoComplete="current-password"
          />
          <PasswordInput
            label="Password baru"
            value={passwordForm.new_password}
            onChange={(event) => setPasswordForm((current) => ({ ...current, new_password: event.target.value }))}
            disabled={savingPassword}
            autoComplete="new-password"
            minLength={6}
            maxLength={72}
          />
          <PasswordInput
            label="Konfirmasi password baru"
            value={passwordForm.confirm_password}
            onChange={(event) => setPasswordForm((current) => ({ ...current, confirm_password: event.target.value }))}
            disabled={savingPassword}
            autoComplete="new-password"
            minLength={6}
            maxLength={72}
          />
          <div className="sm:col-span-3 flex justify-end">
            <button type="submit" disabled={savingPassword} className="gov-btn-outline min-h-9">
              {savingPassword ? 'Menyimpan...' : 'Simpan Password Baru'}
            </button>
          </div>
        </form>}
      </section>

      <section className="rounded-xl border border-slate-200 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-extrabold text-slate-800">PIN Portal Petugas</h2>
            <p className="mt-1 text-xs text-slate-500">PIN ini hanya untuk membuka akses ke halaman login petugas, berbeda dari password akun admin.</p>
          </div>
          <button
            type="button"
            aria-expanded={pinFormOpen}
            aria-controls="staff-pin-form"
            onClick={() => setPinFormOpen((open) => !open)}
            disabled={savingPin}
            className="gov-btn-outline min-h-9 shrink-0"
          >
            <span className="material-symbols-outlined text-base">{pinFormOpen ? 'close' : 'key'}</span>
            {pinFormOpen ? 'Tutup' : 'Ubah PIN'}
          </button>
        </div>
        {pinFormOpen && <form id="staff-pin-form" onSubmit={changePin} className="mt-4 grid gap-3 sm:grid-cols-3">
          <PasswordInput
            label="Password admin saat ini"
            value={pinForm.current_password}
            onChange={(event) => setPinForm((current) => ({ ...current, current_password: event.target.value }))}
            disabled={savingPin}
            autoComplete="current-password"
          />
          <PasswordInput
            label="PIN baru"
            value={pinForm.new_staff_pin}
            onChange={(event) => setPinForm((current) => ({ ...current, new_staff_pin: event.target.value }))}
            disabled={savingPin}
            autoComplete="new-password"
            minLength={4}
            maxLength={64}
          />
          <PasswordInput
            label="Konfirmasi PIN baru"
            value={pinForm.confirm_pin}
            onChange={(event) => setPinForm((current) => ({ ...current, confirm_pin: event.target.value }))}
            disabled={savingPin}
            autoComplete="new-password"
            minLength={4}
            maxLength={64}
          />
          <div className="sm:col-span-3 flex justify-end">
            <button type="submit" disabled={savingPin} className="gov-btn-outline min-h-9">
              {savingPin ? 'Menyimpan...' : 'Simpan PIN Baru'}
            </button>
          </div>
        </form>}
      </section>

      <section className="rounded-xl border border-slate-200 p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-extrabold text-slate-800">Sesi Perangkat Aktif</h2>
            <p className="mt-1 text-xs text-slate-500">Sesi berakhir otomatis sesuai masa berlaku token. Keluar semua sesi juga akan mengeluarkan perangkat ini.</p>
          </div>
          <button type="button" onClick={revokeAllSessions} disabled={loadingSecurity || Boolean(securityError)} className="gov-btn-outline min-h-9 border-rose-200 text-rose-700 hover:bg-rose-50">
            Keluar Semua Sesi
          </button>
        </div>
        {loadingSecurity ? (
          <p className="py-5 text-center text-xs text-slate-500">Memuat sesi...</p>
        ) : securityError ? (
          <p className="py-5 text-center text-xs text-slate-500">Sesi tidak dapat dimuat. Coba segarkan halaman.</p>
        ) : security.active_sessions.length ? (
          <div className="mt-2">
            {security.active_sessions.map((session) => <LoginSessionRow key={session.id_session} session={session} showStatus />)}
          </div>
        ) : (
          <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            {security.current_session_registered
              ? 'Tidak ada sesi aktif yang tercatat.'
              : 'Sesi login ini dibuat sebelum pencatatan perangkat aktif tersedia. Keluar lalu masuk kembali agar sesi ini tercatat.'}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-extrabold text-slate-800">Notifikasi Login Baru</h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500">Tampilkan pemberitahuan di panel lonceng jika akun diakses dari kombinasi perangkat atau IP yang belum pernah dipakai dalam 90 hari.</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={security.login_alert_enabled}
          aria-label="Notifikasi Login Baru"
          disabled={loadingSecurity || savingAlertPreference || Boolean(securityError)}
          onClick={() => updateLoginAlert(!security.login_alert_enabled)}
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-50 ${security.login_alert_enabled ? 'bg-emerald-700' : 'bg-slate-300'}`}
        >
          <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${security.login_alert_enabled ? 'translate-x-6' : 'translate-x-1'}`} />
        </button>
      </section>
    </div>
  );

  const renderHistoryTab = () => (
    <section className="p-5 sm:p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-extrabold text-slate-800">Aktivitas Masuk</h2>
          <p className="mt-1 text-xs text-slate-500">Menampilkan maksimal 20 login terbaru dari {security.history_retention_days} hari terakhir.</p>
        </div>
        <button type="button" onClick={loadSecurity} disabled={loadingSecurity} className="gov-btn-outline min-h-9 px-3 text-xs">
          <span className={`material-symbols-outlined text-base ${loadingSecurity ? 'animate-spin' : ''}`}>refresh</span>
          Segarkan
        </button>
      </div>
      {securityError && <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{securityError}</div>}
      {loadingSecurity ? (
        <p className="py-8 text-center text-xs text-slate-500">Memuat riwayat login...</p>
      ) : security.login_history.length ? (
        <div className="mt-2 divide-y divide-slate-100">
          {security.login_history.map((session) => (
            <LoginSessionRow key={session.id_session} session={session} showStatus />
          ))}
        </div>
      ) : (
        <p className="mt-4 rounded-lg bg-slate-50 p-4 text-center text-xs text-slate-500">
          Belum ada riwayat login yang tercatat.
        </p>
      )}
    </section>
  );

  const renderTab = () => {
    if (activeTab === 'security') return renderSecurityTab();
    if (activeTab === 'history') return renderHistoryTab();
    return renderAccountTab();
  };

  return (
    <div className="mx-auto max-w-3xl pb-10 motion-reveal">
      <div className="mb-6">
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Pengaturan Akun</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">Profil Admin</h1>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div
          className="relative h-28 bg-emerald-900"
          style={{ backgroundImage: "url('/images/sata-gondo-wangi-motif.png'), linear-gradient(135deg,#14532d,#15803d,#22c55e)" }}
        >
          <div className="absolute inset-0 bg-emerald-900/80" />
          <div className="absolute inset-0 opacity-10" style={{ backgroundImage: "url('/images/sata-gondo-wangi-motif.png')", backgroundSize: '480px auto', backgroundRepeat: 'repeat-x', backgroundPosition: 'center' }} />
        </div>

        <div className="relative -mt-8 flex flex-col gap-3 px-5 pb-5 sm:flex-row sm:items-start sm:px-6">
          <div className="relative z-10 h-[76px] w-[76px] shrink-0 rounded-full bg-white ring-1 ring-emerald-100">
            {profile?.foto_profil && !profilePhotoError ? (
              <img
                src={getAssetUrl(profile.foto_profil)}
                alt="Foto profil admin"
                onError={() => setProfilePhotoError(true)}
                className="h-full w-full rounded-full border-4 border-white bg-white object-cover shadow-md"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center rounded-full border-4 border-white bg-gradient-to-br from-emerald-600 to-emerald-900 text-2xl font-extrabold text-white shadow-md">
                {loadingProfile ? '…' : initials}
              </div>
            )}
            {editMode && (
              <label className="absolute bottom-0 right-0 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-white text-slate-600 shadow" title="Ubah foto profil">
                <span className="material-symbols-outlined text-[17px]">{savingPhoto ? 'progress_activity' : 'photo_camera'}</span>
                <input type="file" accept=".jpg,.jpeg,.png,.webp" onChange={uploadPhoto} disabled={savingPhoto} className="sr-only" />
              </label>
            )}
          </div>
          <div className="min-w-0 flex-1 pt-9">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-lg font-bold tracking-tight text-[#166534]">{loadingProfile ? 'Memuat profil...' : profile?.nama_lengkap || 'Administrator'}</span>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-200">Admin Desa</span>
            </div>
            <p className="mt-1 text-xs font-medium text-slate-600">Akun @{profile?.username || 'admin'}</p>
          </div>
          {activeTab === 'account' && (
            <button
              type="button"
              onClick={() => (editMode ? cancelEdit() : setEditMode(true))}
              disabled={loadingProfile || savingProfile}
              className="gov-btn-outline min-h-9 self-start sm:mt-9 sm:self-auto"
            >
              <span className="material-symbols-outlined text-base">{editMode ? 'close' : 'edit'}</span>
              {editMode ? 'Batal' : 'Edit Profil'}
            </button>
          )}
        </div>

        <div role="tablist" aria-label="Bagian profil admin" className="flex overflow-x-auto border-b border-slate-200 px-4 sm:px-6">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => {
                if (activeTab === 'account' && editMode) cancelEdit();
                setActiveTab(tab.id);
                setProfileFeedback(null);
                setSecurityFeedback(null);
              }}
              className={`inline-flex min-h-12 shrink-0 items-center gap-2 border-b-2 px-3 text-xs font-semibold transition sm:px-4 ${
                activeTab === tab.id ? 'border-emerald-800 text-emerald-900' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">{tab.icon}</span>
              {tab.label}
            </button>
          ))}
        </div>
        <div role="tabpanel">{renderTab()}</div>
      </div>
    </div>
  );
}
