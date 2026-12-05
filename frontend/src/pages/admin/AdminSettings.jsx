import { Fragment, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminService } from '../../services/admin/adminApi';
import { adminAuthService } from '../../services/admin/adminAuth';

const EMPTY_SETTINGS = {
  public_contact: '',
  office_address: '',
  office_hours: '',
};

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function AdminSettings() {
  const navigate = useNavigate();
  const [settings, setSettings] = useState(EMPTY_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState(null);
  const [programs, setPrograms] = useState([]);
  const [programDraft, setProgramDraft] = useState({ name: '', full_name: '' });
  const [loadingPrograms, setLoadingPrograms] = useState(true);
  const [savingPrograms, setSavingPrograms] = useState(false);
  const [programsFeedback, setProgramsFeedback] = useState(null);
  const [visibleSecrets, setVisibleSecrets] = useState({
    restore_password: false,
  });
  const [backups, setBackups] = useState([]);
  const [loadingBackups, setLoadingBackups] = useState(true);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState(null);
  const [summaryBackup, setSummaryBackup] = useState(null);
  const [restoreForm, setRestoreForm] = useState({
    backup_file: null,
    current_password: '',
    confirmation: '',
  });

  const toggleSecretVisibility = (field) => {
    setVisibleSecrets((value) => ({ ...value, [field]: !value[field] }));
  };

  const renderVisibilityButton = (field, label) => (
    <button
      type="button"
      onClick={() => toggleSecretVisibility(field)}
      aria-label={`${visibleSecrets[field] ? 'Sembunyikan' : 'Lihat'} ${label}`}
      aria-pressed={visibleSecrets[field]}
      title={`${visibleSecrets[field] ? 'Sembunyikan' : 'Lihat'} ${label}`}
      className="absolute inset-y-0 right-2 flex items-center px-2 text-slate-500 hover:text-emerald-800"
    >
      <span className="material-symbols-outlined text-[20px]">
        {visibleSecrets[field] ? 'visibility_off' : 'visibility'}
      </span>
    </button>
  );

  const loadSettings = async () => {
    try {
      setLoading(true);
      const data = await adminService.getSiteSettings();
      setSettings({
        public_contact: data.public_contact || '',
        office_address: data.office_address || '',
        office_hours: data.office_hours || '',
      });
      setSettingsFeedback(null);
    } catch (error) {
      setSettingsFeedback({ type: 'error', text: error.message || 'Pengaturan desa gagal dimuat.' });
    } finally {
      setLoading(false);
    }
  };

  const loadBackups = async () => {
    try {
      setLoadingBackups(true);
      const data = await adminService.getBackups();
      setBackups(Array.isArray(data) ? data : []);
    } catch (error) {
      setBackupFeedback({ type: 'error', text: error.message || 'Daftar cadangan gagal dimuat.' });
    } finally {
      setLoadingBackups(false);
    }
  };

  const loadPrograms = async () => {
    try {
      setLoadingPrograms(true);
      const data = await adminService.getBansosPrograms();
      setPrograms(Array.isArray(data) ? data : []);
      setProgramsFeedback(null);
    } catch (error) {
      setProgramsFeedback({ type: 'error', text: error.message || 'Daftar program bantuan gagal dimuat.' });
    } finally {
      setLoadingPrograms(false);
    }
  };

  useEffect(() => {
    loadSettings();
    loadBackups();
    loadPrograms();
  }, []);

  const savePrograms = async (nextPrograms, successMessage) => {
    try {
      setSavingPrograms(true);
      setProgramsFeedback(null);
      const savedPrograms = await adminService.updateBansosPrograms(nextPrograms);
      setPrograms(savedPrograms);
      window.dispatchEvent(new CustomEvent('bansos-programs-updated', {
        detail: savedPrograms.filter((program) => program.is_active),
      }));
      setProgramsFeedback({ type: 'success', text: successMessage });
      return true;
    } catch (error) {
      setProgramsFeedback({ type: 'error', text: error.message || 'Daftar program gagal disimpan.' });
      return false;
    } finally {
      setSavingPrograms(false);
    }
  };

  const handleAddProgram = async (event) => {
    event.preventDefault();
    const name = programDraft.name.trim();
    const fullName = programDraft.full_name.trim() || name;
    if (programs.some((program) => program.id.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setProgramsFeedback({ type: 'error', text: 'Nama program sudah ada. Gunakan nama yang berbeda.' });
      return;
    }
    const added = await savePrograms([
      ...programs,
      { id: name, name, full_name: fullName, icon: 'volunteer_activism', is_active: true },
    ], `Program ${name} berhasil ditambahkan dan tersedia di pilihan terkait.`);
    if (added) setProgramDraft({ name: '', full_name: '' });
  };

  const toggleProgram = async (program) => {
    const nextActive = !program.is_active;
    if (!nextActive && !window.confirm(`Arsipkan program ${program.name}? Riwayat penerima yang sudah tercatat tetap disimpan.`)) return;
    await savePrograms(
      programs.map((item) => item.id === program.id ? { ...item, is_active: nextActive } : item),
      nextActive ? `Program ${program.name} berhasil diaktifkan.` : `Program ${program.name} diarsipkan. Riwayat penerima tetap tersimpan.`,
    );
  };

  const handleSaveSettings = async (event) => {
    event.preventDefault();
    try {
      setSavingSettings(true);
      setSettingsFeedback(null);
      const data = await adminService.updateSiteSettings(settings);
      setSettings({
        public_contact: data.public_contact || '',
        office_address: data.office_address || '',
        office_hours: data.office_hours || '',
      });
      setSettingsFeedback({ type: 'success', text: 'Informasi layanan desa berhasil diperbarui.' });
    } catch (error) {
      setSettingsFeedback({ type: 'error', text: error.message || 'Pengaturan desa gagal disimpan.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateBackup = async () => {
    try {
      setBackupBusy(true);
      setBackupFeedback(null);
      const backup = await adminService.createBackup();
      setBackupFeedback({ type: 'success', text: `Cadangan berhasil dibuat: ${backup.filename}` });
      await loadBackups();
    } catch (error) {
      setBackupFeedback({ type: 'error', text: error.message || 'Cadangan gagal dibuat.' });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleDownloadBackup = async (filename) => {
    try {
      setBackupBusy(true);
      const response = await adminService.downloadBackup(filename);
      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setBackupFeedback({ type: 'error', text: error.message || 'File cadangan gagal diunduh.' });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackup = async (event) => {
    event.preventDefault();
    if (!restoreForm.backup_file) {
      setBackupFeedback({ type: 'error', text: 'Pilih file cadangan .sibak terlebih dahulu.' });
      return;
    }
    if (restoreForm.confirmation !== 'PULIHKAN DATA') {
      setBackupFeedback({ type: 'error', text: 'Ketik PULIHKAN DATA untuk mengonfirmasi.' });
      return;
    }
    try {
      setBackupBusy(true);
      setBackupFeedback(null);
      await adminService.restoreBackup(restoreForm);
      adminAuthService.logout();
      sessionStorage.setItem('staff_portal_access', 'granted');
      navigate('/admin/login', {
        replace: true,
        state: { notice: 'Data berhasil dipulihkan. Silakan masuk kembali.' },
      });
    } catch (error) {
      setBackupFeedback({ type: 'error', text: error.message || 'Pemulihan cadangan gagal.' });
    } finally {
      setBackupBusy(false);
    }
  };

  const renderFeedback = (feedback) => feedback && (
    <div role={feedback.type === 'error' ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm font-semibold ${feedback.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
      {feedback.text}
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6 motion-reveal">
      <header>
        <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Pengelolaan Portal</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">Pengaturan Desa</h1>
        <p className="mt-1 text-sm text-slate-500">Atur informasi resmi untuk warga dan cadangan data aplikasi.</p>
      </header>

      <section className="gov-card p-5 sm:p-6">
        <h2 className="text-base font-extrabold text-slate-900">Informasi layanan untuk warga</h2>
        <p className="mt-1 text-xs text-slate-500">Kontak resmi kantor desa, alamat kantor, dan jam pelayanan yang ditampilkan di portal warga.</p>
        {renderFeedback(settingsFeedback)}
        <form onSubmit={handleSaveSettings} className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-semibold text-slate-700">
            Nomor kontak layanan warga <span className="font-normal text-slate-400">(opsional)</span>
            <input type="tel" maxLength={30} value={settings.public_contact} onChange={(event) => setSettings((value) => ({ ...value, public_contact: event.target.value }))} disabled={loading || savingSettings} className="gov-input mt-1" placeholder="Nomor resmi yang boleh dihubungi warga" />
            <span className="mt-1 block font-normal text-slate-500">Berbeda dari nomor telepon admin di Profil; isi hanya jika warga boleh menghubungi nomor ini.</span>
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Jam pelayanan
            <input required maxLength={120} value={settings.office_hours} onChange={(event) => setSettings((value) => ({ ...value, office_hours: event.target.value }))} disabled={loading || savingSettings} className="gov-input mt-1" placeholder="Contoh: 08.00–15.00 WIB, hari kerja" />
          </label>
          <label className="text-xs font-semibold text-slate-700 sm:col-span-2">
            Alamat kantor desa
            <input required maxLength={255} value={settings.office_address} onChange={(event) => setSettings((value) => ({ ...value, office_address: event.target.value }))} disabled={loading || savingSettings} className="gov-input mt-1" placeholder="Alamat yang tampil di portal warga" />
          </label>
          <div className="sm:col-span-2 flex justify-end">
            <button type="submit" disabled={loading || savingSettings} className="gov-btn-primary">
              <span className="material-symbols-outlined text-base">{savingSettings ? 'progress_activity' : 'save'}</span>
              {savingSettings ? 'Menyimpan...' : 'Simpan informasi'}
            </button>
          </div>
        </form>
      </section>

      <section className="gov-card space-y-4 p-5 sm:p-6">
        <div>
          <h2 className="text-base font-extrabold text-slate-900">Program bantuan sosial</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">Tambah atau arsipkan program yang tersedia pada formulir penerima, pengaduan, dan Cek Bansos. Program yang diarsipkan tidak menghapus riwayat penerima.</p>
        </div>
        {renderFeedback(programsFeedback)}
        <form onSubmit={handleAddProgram} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
          <label className="text-xs font-semibold text-slate-700">Nama singkat program
            <input required minLength={2} maxLength={80} value={programDraft.name} onChange={(event) => setProgramDraft((value) => ({ ...value, name: event.target.value }))} disabled={loadingPrograms || savingPrograms} className="gov-input mt-1" placeholder="Contoh: PBI Desa" />
          </label>
          <label className="text-xs font-semibold text-slate-700">Nama lengkap / keterangan
            <input maxLength={120} value={programDraft.full_name} onChange={(event) => setProgramDraft((value) => ({ ...value, full_name: event.target.value }))} disabled={loadingPrograms || savingPrograms} className="gov-input mt-1" placeholder="Contoh: Program Bantuan Iuran Desa" />
          </label>
          <button type="submit" disabled={loadingPrograms || savingPrograms} className="gov-btn-primary min-h-10 px-3 text-xs"><span className="material-symbols-outlined text-base">add</span>{savingPrograms ? 'Menyimpan...' : 'Tambah program'}</button>
        </form>
        {loadingPrograms ? <p className="py-4 text-center text-sm text-slate-500">Memuat daftar program...</p> : programs.length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">Daftar program belum tersedia.</p> : (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {programs.map((program) => (
              <div key={program.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`material-symbols-outlined flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${program.is_active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-400'}`}>{program.icon || 'volunteer_activism'}</span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-800">{program.name}</p>
                    <p className="truncate text-xs text-slate-500">{program.full_name}</p>
                  </div>
                  <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${program.is_active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>{program.is_active ? 'Aktif' : 'Diarsipkan'}</span>
                </div>
                <button type="button" onClick={() => toggleProgram(program)} disabled={savingPrograms} className={`inline-flex min-h-8 shrink-0 items-center justify-center gap-1 rounded-lg border px-3 text-xs font-bold disabled:opacity-50 ${program.is_active ? 'border-rose-200 text-rose-700 hover:bg-rose-50' : 'border-emerald-200 text-emerald-800 hover:bg-emerald-50'}`}>
                  <span className="material-symbols-outlined text-sm">{program.is_active ? 'archive' : 'unarchive'}</span>{program.is_active ? 'Arsipkan' : 'Aktifkan'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="gov-card space-y-4 p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Cadangan data</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Cadangan adalah salinan pemulihan seluruh database, bukan ekspor laporan atau cara membatalkan satu perubahan.
            </p>
          </div>
          <button type="button" onClick={handleCreateBackup} disabled={backupBusy} className="gov-btn-primary min-h-10 shrink-0">
            <span className="material-symbols-outlined text-base">{backupBusy ? 'progress_activity' : 'backup'}</span>
            Buat cadangan sekarang
          </button>
        </div>
        <ol className="list-decimal space-y-1 rounded-xl bg-slate-50 px-4 py-3 pl-8 text-xs leading-relaxed text-slate-600">
          <li>Sistem membuat cadangan terenkripsi otomatis setiap hari pukul 02.00 WIB dan menyimpan 7 hari terakhir.</li>
          <li>Gunakan <strong>Lihat Ringkasan</strong> untuk mengenali cadangan, atau <strong>Unduh Salinan</strong> untuk menyimpan file terenkripsi di tempat aman.</li>
          <li>Untuk memulihkan data, pilih file `.sibak` pada formulir di bawah daftar. Pemulihan mengganti seluruh data saat ini dan sistem membuat cadangan pengaman terlebih dahulu.</li>
        </ol>
        <p className="text-xs leading-relaxed text-amber-800">
          File cadangan memuat data sensitif warga. Kunci enkripsi berada di server dan harus tetap tersimpan agar file dapat dipulihkan.
        </p>
        {renderFeedback(backupFeedback)}
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full text-left text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
              <tr><th className="px-4 py-3">Waktu</th><th className="px-4 py-3">Ukuran</th><th className="px-4 py-3 text-right">Aksi</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {backups.map((backup) => (
                <Fragment key={backup.filename}>
                  <tr>
                    <td className="px-4 py-3 font-medium text-slate-700">{new Date(backup.created_at).toLocaleString('id-ID')}</td>
                    <td className="px-4 py-3 text-slate-500">{formatBytes(backup.size_bytes)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          aria-expanded={summaryBackup?.filename === backup.filename}
                          onClick={() => {
                            setSummaryBackup((current) => current?.filename === backup.filename ? null : backup);
                          }}
                          disabled={backupBusy}
                          className="gov-btn-outline min-h-8 px-3 text-[11px]"
                        >
                          <span className="material-symbols-outlined text-sm">visibility</span>
                          Lihat Ringkasan
                        </button>
                        <button type="button" onClick={() => handleDownloadBackup(backup.filename)} disabled={backupBusy} className="gov-btn-outline min-h-8 px-3 text-[11px]">
                          <span className="material-symbols-outlined text-sm">download</span>
                          Unduh Salinan
                        </button>
                      </div>
                    </td>
                  </tr>
                  {summaryBackup?.filename === backup.filename && (
                    <tr>
                      <td id={`backup-summary-${backup.filename}`} colSpan={3} className="bg-slate-50 px-4 py-4">
                        <div className="rounded-xl border border-slate-200 bg-white p-4">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-extrabold text-slate-800">Ringkasan cadangan</h3>
                              <p className="mt-1 break-all text-xs text-slate-500">{backup.filename}</p>
                            </div>
                            <button type="button" onClick={() => setSummaryBackup(null)} className="gov-btn-outline min-h-8 px-3 text-[11px]">
                              Tutup ringkasan
                            </button>
                          </div>
                          <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
                            <div>
                              <dt className="font-semibold text-slate-500">Waktu dibuat</dt>
                              <dd className="mt-1 font-medium text-slate-800">{new Date(backup.created_at).toLocaleString('id-ID')}</dd>
                            </div>
                            <div>
                              <dt className="font-semibold text-slate-500">Ukuran file terenkripsi</dt>
                              <dd className="mt-1 font-medium text-slate-800">{formatBytes(backup.size_bytes)}</dd>
                            </div>
                          </dl>
                          <p className="mt-3 text-xs leading-relaxed text-slate-600">
                            Ini adalah snapshot seluruh database pada waktu tersebut: akun warga/admin, data bantuan, pengaduan, jadwal, wilayah, pengaturan, notifikasi, dan catatan aktivitas.
                          </p>
                          <p className="mt-2 text-xs leading-relaxed text-amber-800">
                            Foto atau dokumen unggahan yang disimpan sebagai file terpisah tidak termasuk. Ringkasan ini tidak menampilkan NIK atau data pribadi warga.
                          </p>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {!loadingBackups && backups.length === 0 && (
                <tr><td colSpan={3} className="px-4 py-8 text-center text-slate-500">Belum ada file cadangan.</td></tr>
              )}
              {loadingBackups && (
                <tr><td colSpan={3} className="px-4 py-8 text-center text-slate-500">Memuat daftar cadangan...</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <form onSubmit={handleRestoreBackup} className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
          <h3 className="text-sm font-extrabold text-rose-900">Pulihkan data dari cadangan</h3>
          <p className="mt-1 text-xs leading-relaxed text-rose-800">
            Pilih file `.sibak` yang sebelumnya diunduh. File di daftar server perlu diunduh dulu sebelum dipilih di sini. Pemulihan mengganti seluruh database saat ini; sistem membuat cadangan kondisi sekarang lebih dulu sebagai pengaman.
          </p>
          <label className="mt-4 block text-xs font-semibold text-slate-700">
            File cadangan (.sibak)
            <input required type="file" accept=".sibak" onChange={(event) => setRestoreForm((value) => ({ ...value, backup_file: event.target.files?.[0] || null }))} disabled={backupBusy} className="mt-1 block w-full text-xs" />
            <span className="mt-1 block font-normal text-slate-500">Biasanya ada di folder Unduhan/Downloads. Isi file memang tampak acak jika dibuka karena terenkripsi—jangan diedit.</span>
          </label>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="text-xs font-semibold text-slate-700">
              Ketik PULIHKAN DATA
              <input required value={restoreForm.confirmation} onChange={(event) => setRestoreForm((value) => ({ ...value, confirmation: event.target.value }))} disabled={backupBusy} className="gov-input mt-1" />
            </label>
            <label className="text-xs font-semibold text-slate-700 sm:col-span-2">
              Password admin saat ini
              <div className="relative mt-1">
                <input required type={visibleSecrets.restore_password ? 'text' : 'password'} autoComplete="current-password" value={restoreForm.current_password} onChange={(event) => setRestoreForm((value) => ({ ...value, current_password: event.target.value }))} disabled={backupBusy} className="gov-input pr-12" />
                {renderVisibilityButton('restore_password', 'password admin saat ini')}
              </div>
            </label>
          </div>
          <div className="mt-4 flex justify-end">
            <button type="submit" disabled={backupBusy} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-rose-700 px-4 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-50">
              <span className="material-symbols-outlined text-base">{backupBusy ? 'progress_activity' : 'restore'}</span>
              {backupBusy ? 'Memulihkan...' : 'Pulihkan data'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
