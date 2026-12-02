import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import logoNgrowo from '../../images/logo ngrowo.png';
import logoBojonegoro from '../../images/logo bojonegoro.jpg';
import { adminAuthService } from '../../services/admin/adminAuth';
import { authService } from '../../services/auth';

export default function AdminLogin() {
  const navigate = useNavigate();
  const location = useLocation();
  const [notice, setNotice] = useState(location.state?.notice || '');
  const [hasPortalAccess, setHasPortalAccess] = useState(
    () => sessionStorage.getItem('staff_portal_access') === 'granted'
  );
  const [staffPin, setStaffPin] = useState('');
  const [isCheckingPin, setIsCheckingPin] = useState(false);
  const [pinError, setPinError] = useState('');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleVerifyPin = async (event) => {
    event.preventDefault();
    setPinError('');
    setIsCheckingPin(true);
    try {
      await authService.verifyStaffPortalPin(staffPin);
      sessionStorage.setItem('staff_portal_access', 'granted');
      setHasPortalAccess(true);
    } catch (error) {
      setPinError(error.message || 'PIN Portal Petugas salah.');
    } finally {
      setIsCheckingPin(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');
    setNotice('');
    setIsLoading(true);
    try {
      await adminAuthService.login(username.trim(), password);
      sessionStorage.removeItem('staff_portal_access');
      navigate('/admin', { replace: true });
    } catch (error) {
      setErrorMessage(
        error.status === 401
          ? 'Username atau password salah. Pastikan akun yang digunakan memang akun admin.'
          : error.message || 'Login admin gagal. Gunakan akun petugas yang terdaftar.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen bg-[#F8FAFC]">

      {/* ── LEFT: Form Panel ── */}
      <div className="flex flex-1 flex-col items-center justify-start px-4 py-8 sm:px-8 lg:justify-center">

        {/* Back to beranda */}
        <div className="mb-6 w-full max-w-sm">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 transition hover:text-primary-dark"
          >
            <span className="material-symbols-outlined text-[16px]">arrow_back</span>
            Kembali ke Beranda
          </Link>
        </div>

        {/* Login card */}
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">

          {/* Icon + badge */}
          <div className="mb-5 flex flex-col items-center gap-2">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-dark shadow-md">
              <img src={logoNgrowo} alt="Logo Ngrowo" className="h-10 w-10 object-contain" />
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-[11px] font-bold text-primary ring-1 ring-emerald-200">
              <span className="material-symbols-outlined text-[13px]">verified</span>
              Portal Resmi Petugas
            </span>
          </div>

          {/* Title */}
          <div className="mb-6 text-center">
            <h2 className="text-xl font-extrabold text-slate-900">
              {hasPortalAccess ? 'Masuk ke Portal Petugas' : 'Verifikasi Akses Petugas'}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
              {hasPortalAccess
                ? 'Masuk untuk mengelola data, memproses pengaduan, dan memutakhirkan bantuan sosial Desa Ngrowo.'
                : 'Masukkan PIN keamanan petugas untuk mengakses halaman login admin.'}
            </p>
          </div>

          {notice && (
            <div role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
              {notice}
            </div>
          )}

          {/* ── STEP 1: PIN ── */}
          {!hasPortalAccess ? (
            <form onSubmit={handleVerifyPin} className="space-y-4">
              {pinError && (
                <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                  <span className="material-symbols-outlined shrink-0 text-[16px]">error</span>
                  {pinError}
                </div>
              )}
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-700" htmlFor="staff_pin">
                  PIN Portal Petugas
                </label>
                <input
                  id="staff_pin"
                  type="password"
                  value={staffPin}
                  onChange={(e) => setStaffPin(e.target.value)}
                  placeholder="Masukkan PIN petugas"
                  required
                  autoFocus
                  className="gov-input mt-0"
                />
              </div>
              <button
                type="submit"
                disabled={isCheckingPin || !staffPin.trim()}
                className="gov-btn-primary w-full"
              >
                {isCheckingPin ? 'Memverifikasi...' : 'Buka Akses Login'}
              </button>
            </form>

          ) : (
            /* ── STEP 2: Username + Password ── */
            <form onSubmit={handleSubmit} className="space-y-4">
              {errorMessage && (
                <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                  <span className="material-symbols-outlined shrink-0 text-[16px]">error</span>
                  {errorMessage}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-700" htmlFor="username">
                  Username petugas
                </label>
                <input
                  id="username"
                  type="text"
                  autoComplete="username"
                  maxLength={50}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan username petugas"
                  required
                  autoFocus
                  className="gov-input mt-0"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-700" htmlFor="password">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password petugas"
                    required
                    className="gov-input mt-0 pr-20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="absolute inset-y-0 right-3 text-xs font-bold transition hover:opacity-80"
                    style={{ color: 'var(--primary-green)' }}
                  >
                    {showPassword ? 'Sembunyikan' : 'Lihat'}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="gov-btn-primary w-full"
              >
                {isLoading ? 'Memverifikasi...' : 'Masuk ke Portal Petugas'}
              </button>
            </form>
          )}

          {/* Back to warga portal */}
          <div className="mt-6 text-center">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 transition hover:text-primary-dark"
            >
              <span className="material-symbols-outlined text-[16px]">arrow_back</span>
              Kembali ke Portal Warga
            </Link>
          </div>
        </div>
      </div>

      {/* ── RIGHT: Green Info Panel (mirror dari warga) ── */}
      <aside
        className="relative hidden w-2/5 flex-col justify-between overflow-hidden bg-gradient-to-br from-primary-dark via-primary to-primary-hover p-10 text-white lg:flex xl:p-14"
      >
        {/* Ambient glow */}
        <div className="pointer-events-none absolute -top-20 -right-10 h-72 w-72 rounded-full bg-emerald-300/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 -left-10 h-72 w-72 rounded-full bg-emerald-300/10 blur-3xl" />

        {/* Batik overlay */}
        <div
          className="absolute inset-0 opacity-10"
          style={{
            backgroundImage: "url('/images/sata-gondo-wangi-motif.png')",
            backgroundSize: '500px auto',
            backgroundRepeat: 'repeat',
            backgroundPosition: 'center',
          }}
        />

        {/* Top: logo + nama instansi */}
        <div className="relative z-10">
          <div className="inline-flex items-center gap-3 rounded-xl border border-white/20 bg-white/10 px-3 py-2 backdrop-blur-sm">
            <img src={logoBojonegoro} alt="Logo Bojonegoro" className="h-9 w-9 rounded-lg object-contain" />
            <div className="h-8 w-px bg-white/30" />
            <img src={logoNgrowo} alt="Logo Ngrowo" className="h-9 w-9 rounded-lg object-contain" />
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-200">
                Pemerintah Kabupaten Bojonegoro
              </p>
              <p className="text-xs font-extrabold text-white leading-tight">SI-BANSOS</p>
              <p className="text-xs font-extrabold leading-tight" style={{ color: 'var(--accent-gold, #fbbf24)' }}>
                Kelurahan Ngrowo
              </p>
            </div>
          </div>
        </div>

        {/* Middle: headline */}
        <div className="relative z-10">
          <span className="inline-block rounded-full border border-emerald-400/50 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-emerald-200">
            Area Terbatas
          </span>
          <h1 className="mt-4 text-3xl font-extrabold leading-tight text-white xl:text-4xl">
            SI-BANSOS Ngrowo —<br />
            <span style={{ color: 'var(--accent-gold, #fbbf24)' }}>Portal Petugas</span>
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-emerald-50/90">
            Halaman khusus petugas untuk mengelola layanan jaring pengaman dan bantuan sosial
            di Kelurahan Ngrowo secara aman dan terintegrasi.
          </p>

          <ul className="mt-6 space-y-3">
            {[
              'Verifikasi & validasi data penerima secara berkala',
              'Pencatatan Audit Log & rekam jejak aktivitas yang aman',
              'Pengelolaan pengaduan & sanggahan warga desa',
            ].map((item, i) => (
              <li key={i} className="flex items-start gap-2.5 text-sm text-emerald-50/95">
                <span className="material-symbols-outlined mt-0.5 shrink-0 text-[20px] text-emerald-300">
                  check_circle
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>

        {/* Bottom: copyright */}
        <p className="relative z-10 text-xs text-emerald-100/80">
          © {new Date().getFullYear()} Pemerintah Kelurahan Ngrowo. Hak cipta dilindungi.
        </p>
      </aside>
    </main>
  );
}
