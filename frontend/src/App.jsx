import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
// Halaman Khusus Warga (Modular)
import Login from './pages/warga/Login';
import Register from './pages/warga/Register';
import LupaPin from './pages/warga/LupaPin';
import AccessibilityControls from './components/AccessibilityControls';
import { PublicSiteSettingsProvider } from './components/PublicSiteSettingsContext';

import { WargaLayoutProvider } from './components/WargaLayoutContext';

// Portal admin dimuat saat dibuka agar bundle awal portal warga tetap ringan.
const AdminPortal = React.lazy(() => import('./pages/admin/AdminPortal'));
const Dashboard = React.lazy(() => import('./pages/warga/Dashboard'));
const CekBansos = React.lazy(() => import('./pages/warga/CekBansos'));
const Pengaduan = React.lazy(() => import('./pages/warga/Pengaduan'));
const DetailLaporan = React.lazy(() => import('./pages/warga/DetailLaporan'));
const Jadwal = React.lazy(() => import('./pages/warga/Jadwal'));
const Info = React.lazy(() => import('./pages/warga/Info'));
const Profil = React.lazy(() => import('./pages/warga/Profil'));

function getCitizenUser() {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function isCitizenAuthenticated() {
  const user = getCitizenUser();
  const token = localStorage.getItem('citizen_access_token')
    || localStorage.getItem('token')
    || localStorage.getItem('access_token');
  return Boolean(token && (user?.role === 'user' || user?.role === 'warga'));
}

function ProtectedRoute({ children }) {
  if (!isCitizenAuthenticated()) return <Navigate to="/login" replace />;
  return <WargaLayoutProvider>{children}</WargaLayoutProvider>;
}

function PublicRoute({ children }) {
  return isCitizenAuthenticated() ? <Navigate to="/dashboard" replace /> : children;
}

function App() {
  return (
    <PublicSiteSettingsProvider>
      <React.Suspense fallback={<div className="grid min-h-screen place-items-center bg-slate-50 text-sm font-semibold text-slate-600">Memuat halaman...</div>}>
      <Routes>
        {/* Halaman beranda publik tetap dapat dibuka oleh warga yang sudah login. */}
        <Route path="/" element={<Login />} />
        <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
        <Route path="/register" element={<PublicRoute><Register /></PublicRoute>} />
        <Route path="/lupa-pin" element={<PublicRoute><LupaPin /></PublicRoute>} />
        <Route
          path="/admin/*"
          element={
            <React.Suspense fallback={<div className="grid min-h-screen place-items-center bg-slate-50 text-sm font-semibold text-slate-600">Memuat portal administrasi…</div>}>
              <AdminPortal />
            </React.Suspense>
          }
        />
        <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        <Route path="/profil" element={<ProtectedRoute><Profil /></ProtectedRoute>} />
        <Route path="/cek-bansos" element={<ProtectedRoute><CekBansos /></ProtectedRoute>} />
        <Route path="/pengaduan" element={<ProtectedRoute><Pengaduan /></ProtectedRoute>} />
        <Route path="/detail-laporan" element={<ProtectedRoute><DetailLaporan /></ProtectedRoute>} />
        <Route path="/tracking" element={<ProtectedRoute><DetailLaporan /></ProtectedRoute>} />
        <Route path="/jadwal" element={<ProtectedRoute><Jadwal /></ProtectedRoute>} />
        <Route path="/info" element={<ProtectedRoute><Info /></ProtectedRoute>} />
        <Route path="/notifikasi" element={<Navigate to="/dashboard" replace />} />
        <Route path="/info-bansos" element={<Info />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </React.Suspense>
      <AccessibilityControls />
    </PublicSiteSettingsProvider>
  );
}

export default App;
