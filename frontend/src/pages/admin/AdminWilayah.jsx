import { useEffect, useState } from 'react';
import { adminService } from '../../services/admin/adminApi';

const EMPTY_FORM = { rt: '', rw: '', nama_ketua_rt: '' };

export default function AdminWilayah() {
  const [wilayah, setWilayah] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const visibleWilayah = wilayah.filter((item) => {
    if (statusFilter === 'active') return item.is_active;
    if (statusFilter === 'inactive') return !item.is_active && !item.is_archived;
    if (statusFilter === 'archived') return item.is_archived;
    return true;
  });
  const activeCount = wilayah.filter((item) => item.is_active).length;
  const archivedCount = wilayah.filter((item) => item.is_archived).length;
  const inactiveCount = wilayah.length - activeCount - archivedCount;

  const loadWilayah = async () => {
    try {
      setLoading(true);
      setError('');
      const data = await adminService.getWilayah();
      setWilayah(Array.isArray(data) ? data : []);
      window.dispatchEvent(new CustomEvent('wilayah-updated', {
        detail: Array.isArray(data) ? data.filter((item) => item.is_active && !item.is_archived) : [],
      }));
    } catch (loadError) {
      setError(loadError.message || 'Daftar wilayah gagal dimuat.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadWilayah(); }, []);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
    setError('');
    setFeedback(null);
  };

  const openEdit = (item) => {
    setEditingId(item.id_wilayah);
    setForm({ rt: item.rt, rw: item.rw, nama_ketua_rt: item.nama_ketua_rt || '' });
    setFormOpen(true);
    setError('');
    setFeedback(null);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const saveWilayah = async (event) => {
    event.preventDefault();
    try {
      setSaving(true);
      setError('');
      if (editingId) {
        await adminService.updateWilayah(editingId, form);
      } else {
        await adminService.createWilayah(form);
      }
      closeForm();
      setFeedback({ type: 'success', text: 'Data wilayah berhasil disimpan.' });
      await loadWilayah();
    } catch (saveError) {
      setError(saveError.message || 'Data wilayah gagal disimpan.');
    } finally {
      setSaving(false);
    }
  };

  const deactivateWilayah = async (item) => {
    if (!window.confirm(`Nonaktifkan RT ${item.rt} / RW ${item.rw}? Wilayah tidak muncul di pendaftaran warga, tetapi masih dapat diaktifkan kembali.`)) return;
    try {
      setError('');
      await adminService.updateWilayah(item.id_wilayah, { is_active: false });
      setFeedback({ type: 'success', text: `RT ${item.rt} / RW ${item.rw} dinonaktifkan. Data tetap tersimpan.` });
      await loadWilayah();
    } catch (archiveError) {
      setError(archiveError.message || 'Wilayah gagal dinonaktifkan.');
    }
  };

  const archiveWilayah = async (item) => {
    if (!window.confirm(`Arsipkan RT ${item.rt} / RW ${item.rw}? Data tetap tersimpan, tetapi tidak muncul di daftar wilayah aktif. Anda dapat mengeluarkannya dari arsip nanti.`)) return;
    try {
      setError('');
      await adminService.archiveWilayah(item.id_wilayah);
      setFeedback({ type: 'success', text: `RT ${item.rt} / RW ${item.rw} diarsipkan. Data tetap tersimpan.` });
      await loadWilayah();
    } catch (archiveError) {
      setError(archiveError.message || 'Wilayah gagal diarsipkan.');
    }
  };

  const unarchiveWilayah = async (item) => {
    try {
      setError('');
      await adminService.updateWilayah(item.id_wilayah, { is_archived: false });
      setFeedback({ type: 'success', text: `RT ${item.rt} / RW ${item.rw} dikeluarkan dari arsip dan berstatus nonaktif.` });
      await loadWilayah();
    } catch (restoreError) {
      setError(restoreError.message || 'Wilayah gagal dikeluarkan dari arsip.');
    }
  };

  const reactivateWilayah = async (item) => {
    try {
      setError('');
      await adminService.updateWilayah(item.id_wilayah, { is_active: true });
      setFeedback({ type: 'success', text: `RT ${item.rt} / RW ${item.rw} diaktifkan kembali.` });
      await loadWilayah();
    } catch (restoreError) {
      setError(restoreError.message || 'Wilayah gagal diaktifkan kembali.');
    }
  };

  return (
    <div className="space-y-6 motion-reveal">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Data Induk Desa</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">Kelola Wilayah</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Atur pasangan RT/RW dan nama Ketua RT yang tersedia pada formulir pendaftaran warga.</p>
          <p className="mt-2 max-w-3xl text-xs leading-relaxed text-slate-500">
            Aktif: tersedia untuk pendaftaran. Nonaktif: dihentikan sementara dan bisa diaktifkan lagi. Diarsipkan: dipisahkan sebagai riwayat; keluarkan dari arsip sebelum mengaktifkannya kembali.
          </p>
        </div>
        <button type="button" onClick={openCreate} className="gov-btn-primary self-start sm:self-auto">
          <span className="material-symbols-outlined text-base">add</span>Tambah wilayah
        </button>
      </header>

      {feedback && (
        <div role={feedback.type === 'error' ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm font-semibold ${feedback.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {feedback.text}
        </div>
      )}
      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">{error}</div>}

      {formOpen && (
        <section className="gov-card p-5 sm:p-6">
          <h2 className="text-base font-extrabold text-slate-900">{editingId ? 'Edit wilayah' : 'Tambah wilayah'}</h2>
          <form onSubmit={saveWilayah} className="mt-4 grid gap-4 sm:grid-cols-3">
            <label className="text-xs font-semibold text-slate-700">
              RT
              <input required maxLength={10} value={form.rt} onChange={(event) => setForm((value) => ({ ...value, rt: event.target.value }))} className="gov-input mt-1" placeholder="Contoh: 001" />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              RW
              <input required maxLength={10} value={form.rw} onChange={(event) => setForm((value) => ({ ...value, rw: event.target.value }))} className="gov-input mt-1" placeholder="Contoh: 001" />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Nama Ketua RT <span className="font-normal text-slate-400">(opsional)</span>
              <input maxLength={100} value={form.nama_ketua_rt} onChange={(event) => setForm((value) => ({ ...value, nama_ketua_rt: event.target.value }))} className="gov-input mt-1" placeholder="Nama Ketua RT" />
            </label>
            <div className="sm:col-span-3 flex justify-end gap-2">
              <button type="button" onClick={closeForm} disabled={saving} className="gov-btn-outline">Batal</button>
              <button type="submit" disabled={saving} className="gov-btn-primary">
                <span className="material-symbols-outlined text-base">{saving ? 'progress_activity' : 'save'}</span>
                {saving ? 'Menyimpan...' : 'Simpan wilayah'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-extrabold text-slate-900">Daftar RT/RW</h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              Status
              <select
                aria-label="Filter status wilayah"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700"
              >
                <option value="all">Semua status</option>
                <option value="active">Aktif</option>
                <option value="inactive">Nonaktif</option>
                <option value="archived">Diarsipkan</option>
              </select>
            </label>
            <button type="button" onClick={loadWilayah} disabled={loading} className="gov-btn-outline min-h-9 px-3 text-xs">
              <span className={`material-symbols-outlined text-base ${loading ? 'animate-spin' : ''}`}>refresh</span>Segarkan
            </button>
          </div>
        </div>
        {loading ? (
          <p className="p-10 text-center text-sm text-slate-500">Memuat daftar wilayah...</p>
        ) : wilayah.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">Belum ada data wilayah.</p>
        ) : visibleWilayah.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">Tidak ada wilayah pada status ini.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                <tr><th className="px-4 py-3">RT</th><th className="px-4 py-3">RW</th><th className="px-4 py-3">Ketua RT</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleWilayah.map((item) => (
                  <tr key={item.id_wilayah}>
                    <td className="px-4 py-3 font-semibold text-slate-800">{item.rt}</td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{item.rw}</td>
                    <td className="px-4 py-3 text-slate-600">{item.nama_ketua_rt || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${item.is_archived ? 'bg-slate-200 text-slate-700' : item.is_active ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
                        {item.is_archived ? 'Diarsipkan' : item.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        {!item.is_archived && (
                          <button type="button" onClick={() => openEdit(item)} className="gov-btn-outline min-h-8 px-2.5 text-[11px]">
                            <span className="material-symbols-outlined text-sm">edit</span>Edit
                          </button>
                        )}
                        {item.is_archived ? (
                          <button type="button" onClick={() => unarchiveWilayah(item)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-emerald-200 px-2.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50">
                            <span className="material-symbols-outlined text-sm">unarchive</span>Keluarkan dari arsip
                          </button>
                        ) : item.is_active ? (
                          <button type="button" onClick={() => deactivateWilayah(item)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-amber-200 px-2.5 text-[11px] font-bold text-amber-800 hover:bg-amber-50">
                            <span className="material-symbols-outlined text-sm">pause_circle</span>Nonaktifkan
                          </button>
                        ) : (
                          <>
                            <button type="button" onClick={() => reactivateWilayah(item)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-emerald-200 px-2.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50">
                              <span className="material-symbols-outlined text-sm">play_circle</span>Aktifkan
                            </button>
                            <button type="button" onClick={() => archiveWilayah(item)} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100">
                              <span className="material-symbols-outlined text-sm">archive</span>Arsipkan
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && wilayah.length > 0 && (
          <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-xs text-slate-500">
            Menampilkan {visibleWilayah.length} dari {wilayah.length} wilayah · {activeCount} aktif · {inactiveCount} nonaktif · {archivedCount} diarsipkan
          </div>
        )}
      </section>
    </div>
  );
}
