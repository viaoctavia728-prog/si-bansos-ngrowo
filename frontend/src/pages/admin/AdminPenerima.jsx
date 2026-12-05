import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useOutletContext } from 'react-router-dom';
import { adminService } from '../../services/admin/adminApi';
import AdminDataExportActions from '../../components/admin/AdminDataExportActions';
import { usePublicSiteSettings } from '../../components/PublicSiteSettingsContext';

const OTHER_PROGRAM = 'Lainnya';

export default function AdminPenerima() {
  const { globalSearch } = useOutletContext() || {};
  const { programs = [], wilayah = [] } = usePublicSiteSettings();
  const programOptions = programs.filter((program) => program.is_active !== false);
  const [dataPenerima, setDataPenerima] = useState([]);
  const [wargaList, setWargaList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [managingWarga, setManagingWarga] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [wargaSearch, setWargaSearch] = useState('');
  const [form, setForm] = useState({
    nik_penerima: '',
    jenis_bansos: 'PKH',
    jenis_bansos_lainnya: '',
    periode_tahun: new Date().getFullYear(),
    periode_bulan: new Date().getMonth() + 1,
    status_penerima: 'aktif',
    rt: '',
    rw: '',
    no_kk: '',
  });
  const [search, setSearch] = useState('');
  const [filterJenis, setFilterJenis] = useState('');
  const [filterRt, setFilterRt] = useState('');
  const [filterRw, setFilterRw] = useState('');

  const loadData = async () => {
    try {
      setLoading(true);
      setError('');
      const [data, warga, eligible] = await Promise.all([
        adminService.getPenerimaBansos(),
        adminService.getWarga(),
        adminService.getEligibleResidents(),
      ]);
      setDataPenerima(Array.isArray(data) ? data : []);
      const accounts = Array.isArray(warga) ? warga.filter((w) => w.is_active) : [];
      const accountNiks = new Set(accounts.map((w) => w.nik));
      const eligibleWithoutAccount = Array.isArray(eligible)
        ? eligible
          .filter((resident) => resident.is_active && !accountNiks.has(resident.nik))
          .map((resident) => ({
            id_user: `eligible-${resident.id}`,
            nik: resident.nik,
            nama_lengkap: resident.nama_lengkap,
            no_kk: null,
            rt: resident.rt || '',
            rw: resident.rw || '',
            desil: resident.desil,
            is_active: true,
            is_eligible_only: true,
          }))
        : [];
      setWargaList([...accounts, ...eligibleWithoutAccount]);
    } catch (err) {
      setError(err.message || 'Gagal memuat data penerima bansos.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const jenisOptions = useMemo(() => {
    return [...new Set(dataPenerima.map((d) => d.jenis_bansos).filter((name) => name && name.toLowerCase() !== 'desil tidak sesuai'))].sort();
  }, [dataPenerima]);

  const rtOptions = useMemo(() => {
    return [...new Set([
      ...wilayah.filter((item) => !filterRw || item.rw === filterRw).map((item) => item.rt),
      ...dataPenerima.filter((item) => !filterRw || item.rw === filterRw).map((item) => item.rt),
    ].filter(Boolean))].sort();
  }, [dataPenerima, wilayah, filterRw]);

  const rwOptions = useMemo(() => {
    return [...new Set([
      ...wilayah.map((item) => item.rw),
      ...dataPenerima.map((item) => item.rw),
    ].filter(Boolean))].sort();
  }, [dataPenerima, wilayah]);

  const filteredPenerima = useMemo(() => {
    const activeSearch = (search || globalSearch || '').trim().toLowerCase();
    return dataPenerima.filter((item) => {
      if (!showInactive && !item.is_active) return false;
      if (filterJenis && item.jenis_bansos !== filterJenis) return false;
      if (filterRt && item.rt !== filterRt) return false;
      if (filterRw && item.rw !== filterRw) return false;

      if (activeSearch) {
        const text = [
          item.nama_penerima,
          item.nik_penerima,
          item.no_kk,
          item.jenis_bansos,
          item.rt,
          item.rw,
        ].join(' ').toLowerCase();
        if (!text.includes(activeSearch)) return false;
      }
      return true;
    });
  }, [dataPenerima, search, globalSearch, filterJenis, filterRt, filterRw, showInactive]);

  const penerimaPerWarga = useMemo(() => {
    const grouped = new Map();
    filteredPenerima.forEach((item) => {
      const existing = grouped.get(item.nik_penerima);
      if (existing) {
        existing.bantuan.push(item);
      } else {
        grouped.set(item.nik_penerima, {
          nik: item.nik_penerima,
          nama: item.nama_penerima,
          noKk: item.no_kk,
          rt: item.rt,
          rw: item.rw,
          desil: item.desil,
          bantuan: [item],
        });
      }
    });
    return [...grouped.values()];
  }, [filteredPenerima]);

  const filteredWargaSelect = useMemo(() => {
    const q = wargaSearch.trim().toLowerCase();
    if (!q) return wargaList;
    return wargaList.filter((w) => {
      const text = `${w.nama_lengkap} ${w.nik} ${w.no_kk || ''} ${w.rt || ''} ${w.rw || ''}`.toLowerCase();
      return text.includes(q);
    });
  }, [wargaList, wargaSearch]);

  const selectedWargaObj = useMemo(() => {
    if (!form.nik_penerima) return null;
    return wargaList.find((w) => w.nik === form.nik_penerima) || null;
  }, [wargaList, form.nik_penerima]);

  const handleSelectWarga = (warga) => {
    setForm((prev) => ({
      ...prev,
      nik_penerima: warga.nik,
      rt: warga.rt || prev.rt || '',
      rw: warga.rw || prev.rw || '',
      no_kk: warga.no_kk || prev.no_kk || '',
    }));
    setError('');
  };

  const handleClearSelectedWarga = () => {
    setForm((prev) => ({
      ...prev,
      nik_penerima: '',
      rt: '',
      rw: '',
      no_kk: '',
    }));
    setWargaSearch('');
  };

  const startCreate = () => {
    setEditingItem(null);
    setManagingWarga(null);
    setIsFormOpen(true);
    setWargaSearch('');
    setForm({
      nik_penerima: '',
      jenis_bansos: programOptions[0]?.id || '',
      jenis_bansos_lainnya: '',
      periode_tahun: new Date().getFullYear(),
      periode_bulan: new Date().getMonth() + 1,
      status_penerima: 'aktif',
      rt: '',
      rw: '',
      no_kk: '',
    });
    setError('');
  };

  const startCreateForWarga = (penerima) => {
    const warga = wargaList.find((item) => item.nik === penerima.nik);
    startCreate();
    if (warga) handleSelectWarga(warga);
  };

  const startEdit = (item) => {
    setManagingWarga(null);
    const isKnownProgram = programOptions.some(({ id }) => id === item.jenis_bansos);
    setEditingItem(item);
    setIsFormOpen(true);
    setWargaSearch('');
    setForm({
      nik_penerima: item.nik_penerima,
      jenis_bansos: isKnownProgram ? item.jenis_bansos : OTHER_PROGRAM,
      jenis_bansos_lainnya: isKnownProgram ? '' : item.jenis_bansos,
      periode_tahun: item.periode_tahun,
      periode_bulan: item.periode_bulan || '',
      status_penerima: item.status_penerima,
      rt: item.rt,
      rw: item.rw,
      no_kk: item.no_kk || '',
    });
    setError('');
  };

  const startManageWarga = (penerima) => {
    setEditingItem(null);
    setManagingWarga(penerima);
    setIsFormOpen(true);
    setError('');
  };

  const archiveWarga = async (penerima) => {
    const activePrograms = penerima.bantuan.filter((item) => item.is_active);
    if (!activePrograms.length) return;
    if (!window.confirm(`Arsipkan ${activePrograms.length} program bantuan milik ${penerima.nama}? Riwayat tidak akan dihapus.`)) return;
    try {
      setError('');
      setFeedback('');
      await Promise.all(activePrograms.map((item) => adminService.archivePenerimaBansos(item.id_bansos)));
      setFeedback(`Program bantuan ${penerima.nama} berhasil diarsipkan.`);
      await loadData();
    } catch (actionError) {
      setError(actionError.message || 'Program bantuan gagal diarsipkan.');
    }
  };

  const saveItem = async (event) => {
    event.preventDefault();
    if (!editingItem && !form.nik_penerima) {
      setError('Silakan cari dan pilih salah satu warga dari data kependudukan.');
      return;
    }
    const jenisBansos = form.jenis_bansos === OTHER_PROGRAM
      ? form.jenis_bansos_lainnya.trim()
      : form.jenis_bansos;
    if (!jenisBansos) {
      setError('Isi nama program bantuan lainnya.');
      return;
    }

    try {
      setSaving(true);
      setError('');
      setFeedback('');
      if (editingItem) {
        await adminService.updatePenerimaBansos(editingItem.id_bansos, {
          jenis_bansos: jenisBansos,
          periode_tahun: Number(form.periode_tahun),
          periode_bulan: form.periode_bulan ? Number(form.periode_bulan) : null,
          status_penerima: form.status_penerima,
          rt: form.rt,
          rw: form.rw,
          no_kk: form.no_kk || null,
          is_active: true,
        });
      } else {
        const resident = wargaList.find((item) => item.nik === form.nik_penerima);
        if (!resident) throw new Error('Pilih warga dari data kependudukan warga.');
        await adminService.createPenerimaBansos({
          nik_penerima: resident.nik,
          nama_penerima: resident.nama_lengkap,
          no_kk: form.no_kk || resident.no_kk || null,
          jenis_bansos: jenisBansos,
          periode_tahun: Number(form.periode_tahun),
          periode_bulan: form.periode_bulan ? Number(form.periode_bulan) : null,
          status_penerima: form.status_penerima,
          rt: form.rt || resident.rt || '',
          rw: form.rw || resident.rw || '',
        });
      }
      setIsFormOpen(false);
      setEditingItem(null);
      setFeedback(`Data penerima berhasil ${editingItem ? 'diperbarui' : 'ditambahkan'}.`);
      await loadData();
    } catch (saveError) {
      setError(saveError.message || 'Data penerima gagal disimpan.');
    } finally {
      setSaving(false);
    }
  };

  const archiveItem = async (item) => {
    if (!window.confirm(`Arsipkan data penerima ${item.nama_penerima}? Riwayat tidak akan dihapus.`)) return;
    try {
      setError('');
      setFeedback('');
      await adminService.archivePenerimaBansos(item.id_bansos);
      setFeedback('Data penerima berhasil diarsipkan.');
      await loadData();
    } catch (actionError) {
      setError(actionError.message || 'Data penerima gagal diarsipkan.');
    }
  };

  return (
    <div className="space-y-6 motion-reveal">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            Data Penerima Bantuan Sosial
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Transparansi program bantuan dan penerimanya di lingkungan Kelurahan Ngrowo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto sm:justify-end">
          <AdminDataExportActions
            title="Rekap Data Penerima Bansos"
            filename="rekap-penerima-bansos"
            headers={['NIK', 'Nama Penerima', 'No. KK', 'Program Bansos', 'Periode', 'RT', 'RW', 'Desil', 'Status']}
            rows={filteredPenerima.map((item) => [
              item.nik_penerima,
              item.nama_penerima,
              item.no_kk,
              item.jenis_bansos,
              `${item.periode_bulan ? new Date(2000, item.periode_bulan - 1, 1).toLocaleString('id-ID', { month: 'long' }) : ''} ${item.periode_tahun}`.trim(),
              item.rt,
              item.rw,
              item.desil,
              item.is_active ? item.status_penerima : 'Diarsipkan',
            ])}
            disabled={loading}
          />
          <button type="button" onClick={startCreate} className="gov-btn-primary min-h-10 px-3 text-xs">
            <span className="material-symbols-outlined text-base">person_add</span>Tambah penerima
          </button>
          <button type="button" onClick={loadData} disabled={loading} className="gov-btn-outline min-h-10 px-3 text-xs disabled:opacity-50">
            <span className={`material-symbols-outlined text-base ${loading ? 'animate-spin' : ''}`}>refresh</span>
            <span className="hidden sm:inline">{loading ? 'Memuat...' : 'Segarkan'}</span>
          </button>
        </div>
      </div>

      {feedback && <div role="status" className="motion-pop-in rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">{feedback}</div>}
      {error && (
        <div className="p-4 rounded-xl text-sm font-semibold bg-rose-50 text-rose-800 border border-rose-200 flex items-center gap-3">
          <span className="material-symbols-outlined text-[20px]">error</span>
          <span>{error}</span>
          <button type="button" onClick={loadData} className="ml-auto font-bold underline">Coba lagi</button>
        </div>
      )}

      {/* Main Table Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {/* Filter bar */}
        <div className="border-b border-slate-200 bg-white p-4 sm:p-6">
          <div className="mb-4 flex flex-col gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <span className="material-symbols-outlined text-xl text-emerald-800">tune</span>
              <h3 className="text-sm font-extrabold text-slate-900 sm:text-base">Filter &amp; Pencarian Penerima</h3>
            </div>
            <p className="text-xs text-slate-400">Menampilkan {penerimaPerWarga.length} warga</p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs font-bold text-slate-600 lg:col-span-1">
              Cari nama atau NIK
              <div className="relative mt-1.5">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-slate-400">search</span>
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Masukkan nama atau NIK" className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs font-medium text-slate-700 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-200" />
              </div>
            </label>
            <label className="block text-xs font-bold text-slate-600">
              Program bantuan
              <select value={filterJenis} onChange={(e) => setFilterJenis(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-200">
                <option value="">Semua program</option>
                {jenisOptions.map((j) => <option key={j} value={j}>{j}</option>)}
              </select>
            </label>
            <label className="block text-xs font-bold text-slate-600">
              Rukun Warga (RW)
              <select value={filterRw} onChange={(e) => setFilterRw(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-200">
                <option value="">Semua RW</option>
                {rwOptions.map((rw) => <option key={rw} value={rw}>RW {rw}</option>)}
              </select>
            </label>
            <label className="block text-xs font-bold text-slate-600">
              Rukun Tetangga (RT)
              <select value={filterRt} onChange={(e) => setFilterRt(e.target.value)} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-200">
                <option value="">Semua RT</option>
                {rtOptions.map((rt) => <option key={rt} value={rt}>RT {rt}</option>)}
              </select>
            </label>
          </div>

          <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 self-start rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100">
              <input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} className="h-4 w-4 accent-emerald-700" />
              Tampilkan data arsip
            </label>
            {(search || filterJenis || filterRt || filterRw || showInactive) && (
              <button type="button" onClick={() => { setSearch(''); setFilterJenis(''); setFilterRt(''); setFilterRw(''); setShowInactive(false); }} className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-lg px-3 text-xs font-bold text-slate-600 hover:bg-slate-100 sm:self-auto">
                <span className="material-symbols-outlined text-base">restart_alt</span>Reset filter
              </button>
            )}
          </div>
        </div>

        {/* Table Content */}
        {loading ? (
          <div className="py-20 text-center text-slate-400">
            <span className="material-symbols-outlined text-4xl animate-spin text-emerald-600">
              progress_activity
            </span>
            <p className="mt-3 text-sm font-semibold text-slate-600">Memuat data penerima bansos...</p>
          </div>
        ) : penerimaPerWarga.length === 0 ? (
          <div className="py-16 text-center text-slate-400 px-4">
            <span className="material-symbols-outlined text-4xl text-slate-300">folder_off</span>
            <p className="text-sm font-bold text-slate-700 mt-2">Tidak ada data penerima bansos yang cocok</p>
            <p className="text-xs text-slate-400 mt-1">Coba atur ulang kata pencarian atau filter program bansos.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-[#f8fafc] text-slate-500 uppercase tracking-wider font-bold text-[11px]">
                <tr>
                  <th className="px-5 py-3.5">Nama Penerima</th>
                  <th className="px-5 py-3.5">NIK Penerima</th>
                  <th className="px-5 py-3.5">Bantuan diterima</th>
                  <th className="px-5 py-3.5">Wilayah</th>
                  <th className="px-5 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {penerimaPerWarga.map((penerima, index) => (
                  <tr key={penerima.nik} className="motion-row hover:bg-emerald-50/30" style={{ '--stagger-index': Math.min(index, 8) }}>
                    <td className="px-5 py-4 font-bold text-slate-900 text-xs">
                      {penerima.nama}
                    </td>
                    <td className="px-5 py-4 font-mono text-xs text-slate-700">
                      {penerima.nik}
                    </td>
                    <td className="px-5 py-4">
                      <div className="space-y-2">
                        {penerima.bantuan.map((item) => (
                          <div key={item.id_bansos} className={`min-w-[190px] rounded-xl border px-3 py-2 ${item.is_active ? 'border-blue-100 bg-blue-50/60' : 'border-slate-200 bg-slate-50'}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className={`text-xs font-bold ${item.is_active ? 'text-blue-900' : 'text-slate-600'}`}>{item.jenis_bansos}</div>
                                <div className="mt-0.5 text-[10px] text-slate-500">{item.periode_bulan ? `${new Date(2000, item.periode_bulan - 1, 1).toLocaleString('id-ID', { month: 'long' })} ` : ''}{item.periode_tahun}</div>
                              </div>
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${item.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>{item.is_active ? item.status_penerima : 'Diarsipkan'}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <span className="font-semibold text-slate-800 block text-xs">
                        RT {penerima.rt} / RW {penerima.rw}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="inline-flex min-w-[130px] flex-col items-stretch gap-1.5">
                        <button type="button" onClick={() => startManageWarga(penerima)} className="inline-flex min-h-8 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50">
                          <span className="material-symbols-outlined text-sm">edit</span>Edit
                        </button>
                        {penerima.bantuan.some((item) => item.is_active) && <button type="button" onClick={() => archiveWarga(penerima)} className="inline-flex min-h-8 items-center justify-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-[11px] font-bold text-rose-700 hover:bg-rose-50"><span className="material-symbols-outlined text-sm">archive</span>Arsipkan</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="p-4 border-t border-slate-200 bg-slate-50/50 text-xs text-slate-500 flex items-center justify-between">
          <span>Menampilkan {penerimaPerWarga.length} warga dengan {filteredPenerima.length} data bantuan</span>
          <span>Transparansi Desa Ngrowo</span>
        </div>
      </div>

      {isFormOpen && createPortal(
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) { setIsFormOpen(false); setError(''); } }}>
          <section role="dialog" aria-modal="true" aria-labelledby="penerima-form-title" className="modal-panel motion-modal max-w-xl">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-emerald-800">Data program bansos</p><h3 id="penerima-form-title" className="mt-1 text-lg font-extrabold text-slate-900">{managingWarga ? `Kelola bantuan · ${managingWarga.nama}` : editingItem ? (editingItem.is_active ? 'Edit program bantuan' : 'Pulihkan program bantuan') : 'Tambah penerima bansos'}</h3></div>
              <button type="button" onClick={() => { setIsFormOpen(false); setError(''); }} aria-label="Tutup formulir" className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200"><span className="material-symbols-outlined">close</span></button>
            </div>
            {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}
            {managingWarga ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-semibold text-slate-700">NIK <span className="font-mono">{managingWarga.nik}</span></p>
                  <p className="mt-1 text-[11px] text-slate-500">{managingWarga.bantuan.length} program bantuan tercatat</p>
                </div>
                <div className="max-h-[45vh] space-y-2 overflow-y-auto pr-1">
                  {managingWarga.bantuan.map((item) => (
                    <div key={item.id_bansos} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-800">{item.jenis_bansos}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{item.periode_bulan ? `${new Date(2000, item.periode_bulan - 1, 1).toLocaleString('id-ID', { month: 'long' })} ` : ''}{item.periode_tahun} · {item.is_active ? item.status_penerima : 'Diarsipkan'}</p>
                      </div>
                      <button type="button" onClick={() => startEdit(item)} className="gov-btn-outline min-h-8 shrink-0 px-2.5 text-[11px]">
                        <span className="material-symbols-outlined text-sm">{item.is_active ? 'edit' : 'restore'}</span>{item.is_active ? 'Edit' : 'Pulihkan'}
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-4">
                  <button type="button" onClick={() => startCreateForWarga({ nik: managingWarga.nik })} className="gov-btn-primary min-h-9 px-3 text-xs"><span className="material-symbols-outlined text-base">add</span>Tambah program</button>
                  <button type="button" onClick={() => { setIsFormOpen(false); setManagingWarga(null); setError(''); }} className="gov-btn-outline">Selesai</button>
                </div>
              </div>
            ) : <form onSubmit={saveItem} className="space-y-3">
              {editingItem && (
                <div className="flex flex-col gap-3 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-bold text-emerald-900">Program bantuan warga ini</p>
                    <p className="mt-0.5 text-[11px] text-emerald-800">{dataPenerima.filter((item) => item.nik_penerima === editingItem.nik_penerima).map((item) => `${item.jenis_bansos} (${item.periode_tahun})`).join(' · ')}</p>
                  </div>
                  <button type="button" onClick={() => startCreateForWarga({ nik: editingItem.nik_penerima })} className="inline-flex min-h-8 shrink-0 items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100">
                    <span className="material-symbols-outlined text-sm">add</span>Tambah program
                  </button>
                </div>
              )}
              {editingItem ? (
                <label className="block text-xs font-semibold text-slate-700">Warga<input readOnly value={`${editingItem.nama_penerima} · ${editingItem.nik_penerima}`} className="gov-input mt-1 bg-slate-100 font-mono" /></label>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-slate-700">
                      Pilih Warga (dari Data Kependudukan) <span className="text-rose-500">*</span>
                    </label>
                    {selectedWargaObj && (
                      <button
                        type="button"
                        onClick={handleClearSelectedWarga}
                        className="text-[11px] font-bold text-emerald-700 hover:text-emerald-900 flex items-center gap-1"
                      >
                        <span className="material-symbols-outlined text-[14px]">sync_alt</span>
                        Ganti Warga
                      </button>
                    )}
                  </div>

                  {selectedWargaObj ? (
                    <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50/70 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-9 w-9 rounded-full bg-emerald-200 text-emerald-800 font-bold flex items-center justify-center text-sm shrink-0">
                          {selectedWargaObj.nama_lengkap?.charAt(0).toUpperCase() || 'W'}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900 text-xs">
                              {selectedWargaObj.nama_lengkap}
                            </span>
                            {selectedWargaObj.is_eligible_only && (
                              <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                                Belum memiliki akun
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                              Desil {selectedWargaObj.desil ?? 4}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono flex items-center gap-2 mt-0.5 flex-wrap">
                            <span>NIK: {selectedWargaObj.nik}</span>
                            <span>•</span>
                            <span>RT {selectedWargaObj.rt || '-'}/RW {selectedWargaObj.rw || '-'}</span>
                            {selectedWargaObj.no_kk && (
                              <>
                                <span>•</span>
                                <span>KK: {selectedWargaObj.no_kk}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <span className="material-symbols-outlined text-emerald-700 text-[22px] shrink-0" title="Warga terpilih">
                        check_circle
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="relative">
                        <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">
                          search
                        </span>
                        <input
                          type="text"
                          value={wargaSearch}
                          onChange={(e) => setWargaSearch(e.target.value)}
                          placeholder="Cari berdasarkan nama, NIK, No KK, atau RT/RW..."
                          className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-8 text-xs focus:bg-white focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-200"
                        />
                        {wargaSearch && (
                          <button
                            type="button"
                            onClick={() => setWargaSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
                          >
                            ✕
                          </button>
                        )}
                      </div>

                      {wargaList.length === 0 ? (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                          {loading ? 'Memuat data warga...' : 'Belum ada data warga eligible aktif. Tambahkan warga melalui tab Daftar warga & desil terlebih dahulu.'}
                        </div>
                      ) : filteredWargaSelect.length === 0 ? (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                          <span className="material-symbols-outlined text-2xl text-slate-400 block mb-1">person_search</span>
                          Tidak ditemukan warga dengan kata kunci "{wargaSearch}"
                        </div>
                      ) : (
                        <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 shadow-inner">
                          {filteredWargaSelect.map((warga) => (
                            <button
                              key={warga.id_user}
                              type="button"
                              onClick={() => handleSelectWarga(warga)}
                              className="w-full text-left p-2.5 hover:bg-emerald-50/70 transition-colors flex items-center justify-between gap-3 group"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="h-7 w-7 rounded-full bg-slate-100 group-hover:bg-emerald-100 text-slate-700 group-hover:text-emerald-800 font-bold flex items-center justify-center text-xs shrink-0">
                                  {warga.nama_lengkap?.charAt(0).toUpperCase() || 'W'}
                                </div>
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-900 text-xs truncate group-hover:text-emerald-900">
                                    {warga.nama_lengkap}
                                  </p>
                                  <p className="text-[10px] text-slate-500 font-mono mt-0.5 truncate">
                                    NIK: {warga.nik} · RT {warga.rt || '-'}/RW {warga.rw || '-'}
                                  </p>
                                  {warga.is_eligible_only && <span className="mt-1 inline-flex rounded-full bg-blue-50 px-1.5 py-0.5 text-[9px] font-bold text-blue-800">Belum memiliki akun</span>}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                                  Desil {warga.desil ?? 4}
                                </span>
                                <span className="material-symbols-outlined text-[16px] text-slate-300 group-hover:text-emerald-700">
                                  arrow_forward
                                </span>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-700">Program bantuan
                  <select required value={form.jenis_bansos} onChange={(event) => setForm((value) => ({ ...value, jenis_bansos: event.target.value, jenis_bansos_lainnya: '' }))} className="gov-input mt-1">
                    {programOptions.map(({ id, name, full_name }) => <option key={id} value={id}>{name}{full_name && full_name !== name ? ` · ${full_name}` : ''}</option>)}
                    {editingItem && !programOptions.some((program) => program.id === editingItem.jenis_bansos) && <option value={OTHER_PROGRAM}>Program lama · {editingItem.jenis_bansos}</option>}
                  </select>
                  {form.jenis_bansos === OTHER_PROGRAM && (
                    <input
                      required
                      minLength="2"
                      maxLength="50"
                      value={form.jenis_bansos_lainnya}
                      onChange={(event) => setForm((value) => ({ ...value, jenis_bansos_lainnya: event.target.value }))}
                      className="gov-input mt-2"
                      placeholder="Contoh: Bansos Beras CPP"
                    />
                  )}
                  <span className="mt-1 block font-normal text-slate-500">Program baru ditambahkan melalui menu Pengaturan Desa agar tersedia di semua formulir.</span>
                </label>
                <label className="block text-xs font-semibold text-slate-700">Tahun periode
                  <input required type="number" min="2000" max="2100" value={form.periode_tahun} onChange={(event) => setForm((value) => ({ ...value, periode_tahun: event.target.value }))} className="gov-input mt-1" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">Bulan mulai menerima
                  <select value={form.periode_bulan} onChange={(event) => setForm((value) => ({ ...value, periode_bulan: event.target.value }))} className="gov-input mt-1">
                    <option value="">Tidak ditentukan</option>
                    {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => <option key={month} value={month}>{new Date(2000, month - 1, 1).toLocaleString('id-ID', { month: 'long' })}</option>)}
                  </select>
                </label>
                <label className="block text-xs font-semibold text-slate-700">RT
                  <input required maxLength="10" value={form.rt} onChange={(event) => setForm((value) => ({ ...value, rt: event.target.value }))} className="gov-input mt-1" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">RW
                  <input required maxLength="10" value={form.rw} onChange={(event) => setForm((value) => ({ ...value, rw: event.target.value }))} className="gov-input mt-1" />
                </label>
                <label className="block text-xs font-semibold text-slate-700">Status program
                  <select value={form.status_penerima} onChange={(event) => setForm((value) => ({ ...value, status_penerima: event.target.value }))} className="gov-input mt-1">
                    <option value="aktif">Aktif</option><option value="graduasi">Graduasi</option><option value="penangguhan">Penangguhan</option>
                  </select>
                </label>
                <label className="block text-xs font-semibold text-slate-700">Nomor KK (opsional)
                  <input maxLength="16" value={form.no_kk} onChange={(event) => setForm((value) => ({ ...value, no_kk: event.target.value }))} className="gov-input mt-1 font-mono" />
                </label>
              </div>
              {editingItem && !editingItem.is_active && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Desil mengikuti data induk warga. Pulihkan data ini hanya jika penetapan program masih berlaku.</p>}
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button type="button" onClick={() => { setIsFormOpen(false); setError(''); }} className="gov-btn-outline">Batal</button>
                <button type="submit" disabled={saving} className="gov-btn-primary"><span className={`material-symbols-outlined text-base ${saving ? 'animate-spin' : ''}`}>{saving ? 'progress_activity' : 'save'}</span>{saving ? 'Menyimpan...' : editingItem?.is_active === false ? 'Pulihkan data' : 'Simpan data'}</button>
              </div>
            </form>}
          </section>
        </div>,
        document.body,
      )}
    </div>
  );
}
