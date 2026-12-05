import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import WargaSidebar from '../../components/WargaSidebar';
import WargaMain from '../../components/WargaMain';
import { pengaduanService } from '../../services/api';
import { authService } from '../../services/auth';
import { usePublicSiteSettings } from '../../components/PublicSiteSettingsContext';

export default function Pengaduan() {
  const navigate = useNavigate();
  const location = useLocation();
  const currentUser = authService.getCurrentUser();
  const { wilayah = [], wilayahError, programs = [] } = usePublicSiteSettings();
  const activePrograms = programs.filter((item) => item.is_active !== false);

  const [jenisAduan, setJenisAduan] = useState(location.state?.kategoriAduan || 'Warga Mampu Terima Bansos');
  const [program, setProgram] = useState(location.state?.program || 'PKH');
  const [domisiliRw, setDomisiliRw] = useState(currentUser?.rw || '');
  const [domisiliRt, setDomisiliRt] = useState(currentUser?.rt || '');
  const [nikTerlapor, setNikTerlapor] = useState(location.state?.nikTerlapor || '');
  const [description, setDescription] = useState('');
  const [isAnonim, setIsAnonim] = useState(false);
  const [buktiFoto, setBuktiFoto] = useState(null);
  const [buktiFotoPreview, setBuktiFotoPreview] = useState('');
  const buktiFotoRef = useRef(null);
  const successTicketRef = useRef(null);
  
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [createdTicket, setCreatedTicket] = useState(null);

  useEffect(() => {
    if (!createdTicket) return undefined;

    const frame = requestAnimationFrame(() => {
      successTicketRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [createdTicket]);

  useEffect(() => {
    if (!buktiFoto) {
      setBuktiFotoPreview('');
      return undefined;
    }

    const previewUrl = URL.createObjectURL(buktiFoto);
    setBuktiFotoPreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [buktiFoto]);

  useEffect(() => {
    let active = true;
    authService.getProfile()
      .then((profile) => {
        if (!active) return;
        if (profile?.rw) setDomisiliRw(profile.rw);
        if (profile?.rt) setDomisiliRt(profile.rt);
      })
      .catch((error) => {
        if (!active) return;
        if (error.status === 401 || error.status === 404) {
          authService.logout();
          navigate('/login', { replace: true });
          return;
        }
        setErrorMsg(error.message || 'Sesi warga tidak dapat diverifikasi. Silakan coba lagi.');
      });

    return () => {
      active = false;
    };
  }, [navigate]);

  const rwOptions = useMemo(() => {
    const options = [...new Set(wilayah.map((item) => item.rw).filter(Boolean))].sort();
    return options;
  }, [wilayah]);
  const rtOptions = useMemo(
    () => {
      const options = [...new Set(wilayah.filter((item) => item.rw === domisiliRw).map((item) => item.rt).filter(Boolean))].sort();
      return options;
    },
    [wilayah, domisiliRw],
  );

  useEffect(() => {
    if (domisiliRw && rtOptions.length && !rtOptions.includes(domisiliRt)) {
      setDomisiliRt('');
    }
  }, [domisiliRw, domisiliRt, rtOptions]);

  useEffect(() => {
    if (!wilayah.length) return;
    const normalizeArea = (value) => String(value || '').replace(/\D/g, '').padStart(3, '0');
    const matchingRw = wilayah.find((item) => normalizeArea(item.rw) === normalizeArea(domisiliRw))?.rw;
    if (matchingRw && matchingRw !== domisiliRw) setDomisiliRw(matchingRw);
    const matchingRt = rtOptions.find((value) => normalizeArea(value) === normalizeArea(domisiliRt));
    if (matchingRt && matchingRt !== domisiliRt) setDomisiliRt(matchingRt);
  }, [wilayah, domisiliRw, domisiliRt, rtOptions]);

  useEffect(() => {
    if (jenisAduan === 'Sanggah Data Mandiri' && nikTerlapor) setNikTerlapor('');
  }, [jenisAduan, nikTerlapor]);

  useEffect(() => {
    if (program === 'Desil Tidak Sesuai' || !activePrograms.length) return;
    if (!activePrograms.some((item) => item.id === program)) setProgram(activePrograms[0].id);
  }, [activePrograms, program]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!jenisAduan || !program) {
      setErrorMsg('Pilih kategori dan program terkait terlebih dahulu.');
      return;
    }
    if (!domisiliRw || !domisiliRt) {
      setErrorMsg('Pilih RW dan RT domisili Anda.');
      return;
    }
    if (!wilayah.some((item) => item.rw === domisiliRw && item.rt === domisiliRt)) {
      setErrorMsg('Kombinasi RW/RT tersebut tidak aktif di pengaturan wilayah desa. Pilih wilayah yang tersedia.');
      return;
    }
    if (nikTerlapor && !/^\d{16}$/.test(nikTerlapor)) {
      setErrorMsg('NIK terlapor harus terdiri dari 16 angka.');
      return;
    }
    if (description.trim().length < 10) {
      setErrorMsg('Jelaskan laporan minimal 10 karakter agar petugas dapat menindaklanjutinya.');
      return;
    }
    setErrorMsg('');
    setIsLoading(true);

    try {
      const buktiFotoUrl = buktiFoto ? await pengaduanService.uploadBukti(buktiFoto) : null;
      const payload = {
        nik_terlapor: jenisAduan === 'Sanggah Data Mandiri' ? null : (nikTerlapor || null),
        kategori_aduan: jenisAduan,
        program_terkait: program,
        deskripsi_kejadian: description.trim(),
        lokasi_spesifik: `RT ${domisiliRt} / RW ${domisiliRw}, Kelurahan Ngrowo`,
        bukti_foto: buktiFotoUrl,
        is_anonymous: isAnonim,
      };

      const res = await pengaduanService.buatPengaduan(payload);
      setCreatedTicket(res.nomor_tiket);
      setJenisAduan('Warga Mampu Terima Bansos');
      setProgram('PKH');
      setDomisiliRw(currentUser?.rw || '');
      setDomisiliRt(currentUser?.rt || '');
      setDescription('');
      setNikTerlapor('');
      setIsAnonim(false);
      setBuktiFoto(null);
      if (buktiFotoRef.current) buktiFotoRef.current.value = '';
    } catch (err) {
      setErrorMsg(err.message || 'Gagal mengirim pengaduan. Silakan coba lagi.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-slate-900">
      <WargaSidebar />
      <WargaMain>
      
      {/* HEADER UTAMA */}
      <Header title="Form Pengaduan Bansos" backTo="/dashboard" />

      {/* KONTEN UTAMA */}
      <main className="flex-1 pb-24 lg:pb-10">
        <div className="flex flex-col w-full">
          <div className="warga-content flex flex-col gap-4 pt-5 pb-8 sm:gap-5 sm:pt-7">
            
            {/* BANNER INFORMASI */}
            <section className="rounded-2xl border border-slate-200 bg-[#F8FAF8] p-4 flex items-start gap-3 shadow-sm">
              <div className="w-9 h-9 rounded-xl bg-[#166534]/10 text-[#166534] flex items-center justify-center shrink-0 mt-0.5">
                <span className="material-symbols-outlined text-[22px]">verified_user</span>
              </div>
              <div className="flex flex-col">
                <span className="font-bold text-[14px] text-[#0F172A] leading-snug">Keterbukaan & Keadilan Bansos</span>
                <p className="text-[13px] text-slate-500 leading-relaxed mt-0.5">
                  Setiap laporan sanggahan ditinjau oleh tim verifikator kelurahan bersama RT/RW secara objektif, aman, dan rahasia.
                </p>
              </div>
            </section>

            {/* Error Message */}
            {errorMsg && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-start gap-2">
                <span className="material-symbols-outlined text-red-600 text-[20px] shrink-0 mt-0.5">error</span>
                <span>{errorMsg}</span>
              </div>
            )}

            {/* SUCCESS BANNER DENGAN TIKET RESMI */}
            {createdTicket && (
              <div
                ref={successTicketRef}
                role="status"
                aria-live="polite"
                className="animate-slide-up scroll-mt-24 flex flex-col gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-5 text-emerald-900 shadow-sm"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-[#166534] text-white flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]">check</span>
                  </div>
                  <div>
                    <h3 className="font-bold text-base leading-tight">Pengaduan Berhasil Terkirim!</h3>
                    <p className="text-xs text-[#166534] mt-0.5">Laporan telah masuk ke database verifikasi Kelurahan Ngrowo.</p>
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-emerald-200 flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 uppercase">Nomor Tiket Anda:</span>
                    <p className="font-mono text-base font-extrabold text-emerald-900">{createdTicket}</p>
                  </div>
                  <Link
                    to={`/detail-laporan?tiket=${createdTicket}`}
                    className="gov-btn-primary min-h-9 rounded-lg px-3.5 py-1.5 text-xs"
                  >
                    <span>Lacak Laporan</span>
                    <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                  </Link>
                </div>
              </div>
            )}

            <section className="gov-card overflow-hidden">
              <div className="border-b border-slate-100 px-5 py-5 sm:px-7">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-800">Layanan Aspirasi Warga</p>
                <h2 className="mt-1 text-xl font-extrabold text-slate-900">Form Pengaduan Bansos</h2>
                <p className="mt-1 text-sm text-slate-600">Lengkapi informasi berikut agar laporan dapat ditinjau petugas.</p>
              </div>
              <form id="complaint-form" onSubmit={handleSubmit} className="space-y-4 p-5 sm:p-7">
                <div className="space-y-4">
              {/* JENIS ADUAN */}
              <section className="gov-card p-5 space-y-3">
                <div className="flex flex-col">
                  <label className="text-[15px] font-bold text-[#0F172A] flex items-center gap-1.5">
                    <span>Kategori Sanggahan</span>
                    <span className="text-red-500 font-bold text-[13px]">(Wajib)</span>
                  </label>
                  <p className="text-[13px] text-slate-500">Pilih salah satu alasan sanggahan</p>
                </div>
                
                <div className="flex flex-col gap-2.5">
                  {[
                    { title: 'Warga Mampu Terima Bansos', desc: 'Penerima memiliki ekonomi mampu namun terdata menerima bansos' },
                    { title: 'Warga Miskin Terlewat', desc: 'Keluarga prasejahtera yang berhak namun belum menerima bantuan' },
                    { title: 'Sanggah Data Mandiri', desc: 'Pembaruan data ekonomi keluarga sendiri atau perubahan desil' }
                  ].map((item) => (
                    <label 
                      key={item.title} 
                      onClick={() => setJenisAduan(item.title)}
                      className={`flex items-center gap-3.5 p-3.5 rounded-xl border cursor-pointer transition-all ${
                        jenisAduan === item.title ? 'border-[#166534] bg-[#166534]/5 ring-1 ring-[#166534]' : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <input 
                        type="radio" 
                        name="jenis_aduan" 
                        checked={jenisAduan === item.title} 
                        onChange={() => setJenisAduan(item.title)} 
                        className="sr-only" 
                      />
                      <div className={`w-5 h-5 rounded-full border-2 ${jenisAduan === item.title ? 'border-[#166534] bg-[#166534]' : 'border-gray-300'} flex items-center justify-center shrink-0`}>
                        {jenisAduan === item.title && <span className="w-2 h-2 rounded-full bg-white"></span>}
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="font-semibold text-[#0F172A] text-[14px] sm:text-[15px] leading-tight">{item.title}</span>
                        <span className="text-slate-500 text-[11px] sm:text-[12px] mt-0.5">{item.desc}</span>
                      </div>
                    </label>
                  ))}
                </div>
              </section>

              {/* PROGRAM TERKAIT */}
              <section className="gov-card p-5 space-y-2">
                <label className="text-[15px] font-bold text-[#0F172A] flex items-center gap-1.5" htmlFor="program">
                  <span>Program Terkait</span>
                  <span className="text-red-500 font-bold text-[13px]">(Wajib)</span>
                </label>
                <div className="relative w-full">
                  <select 
                    id="program" 
                    value={program}
                    onChange={(e) => setProgram(e.target.value)}
                    className="w-full h-12 pl-4 pr-10 bg-white border border-slate-200 rounded-xl text-[#0F172A] text-[15px] focus:border-[#166534] focus:outline-none appearance-none cursor-pointer" 
                    required
                  >
                    {activePrograms.map((item) => <option key={item.id} value={item.id}>{item.full_name || item.name} ({item.name})</option>)}
                    <option value="Desil Tidak Sesuai">Desil Tidak Sesuai</option>
                  </select>
                  <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">expand_more</span>
                </div>
              </section>

              {/* DOMISILI WARGA */}
              <section className="gov-card p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <span className="material-symbols-outlined mt-0.5 text-[24px] text-[#166534]">location_on</span>
                  <div>
                    <h2 className="text-[18px] font-semibold text-[#0F172A]">Lokasi Domisili Warga</h2>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-slate-500">
                      Pastikan wilayah lokasi warga yang dilaporkan sesuai domisili riil.
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[14px] font-semibold text-[#0F172A]" htmlFor="domisili_rw">
                    Rukun Warga (RW) <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id="domisili_rw"
                      value={domisiliRw}
                      onChange={(event) => {
                        setDomisiliRw(event.target.value);
                        setDomisiliRt('');
                      }}
                      required
                      disabled={!wilayah.length}
                      className="gov-input appearance-none pr-10 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <option value="">Pilih RW</option>
                      {rwOptions.map((rw) => <option key={rw} value={rw}>RW {rw}</option>)}
                    </select>
                    <span className="material-symbols-outlined pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500">expand_more</span>
                  </div>
                </div>
                {wilayahError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">Daftar wilayah gagal dimuat: {wilayahError}</p>}
                {!wilayahError && !wilayah.length && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Belum ada wilayah aktif yang diatur admin. Pengaduan belum dapat dikirim sampai wilayah diaktifkan.</p>}

                <div className="space-y-1.5">
                  <label className="text-[14px] font-semibold text-[#0F172A]" htmlFor="domisili_rt">
                    Rukun Tetangga (RT) <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id="domisili_rt"
                      value={domisiliRt}
                      onChange={(event) => setDomisiliRt(event.target.value)}
                      required
                      disabled={!domisiliRw}
                      className="gov-input appearance-none pr-10 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <option value="">Pilih RT</option>
                      {rtOptions.map((rt) => <option key={rt} value={rt}>RT {rt}</option>)}
                    </select>
                    <span className="material-symbols-outlined pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500">expand_more</span>
                  </div>
                </div>
              </section>

              {/* NIK TERLAPOR */}
              {jenisAduan !== 'Sanggah Data Mandiri' && <section className="gov-card p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[15px] font-bold text-[#0F172A]" htmlFor="nik">
                    NIK warga yang dilaporkan <span className="text-slate-400 font-normal text-[13px]">(Opsional)</span>
                  </label>
                  <span className="text-[12px] text-slate-400 font-mono">{nikTerlapor.length}/16 Digit</span>
                </div>
                <input 
                  id="nik" 
                  type="tel" 
                  inputMode="numeric"
                  pattern="[0-9]{16}"
                  maxLength="16" 
                  value={nikTerlapor} 
                  onChange={(e) => setNikTerlapor(e.target.value.replace(/\D/g, '').slice(0, 16))}
                  className="w-full h-12 px-4 bg-white border border-slate-200 rounded-xl text-[#0F172A] text-[15px] focus:border-[#166534] focus:outline-none font-mono" 
                  placeholder="Isi jika mengetahui NIK warga terkait..."
                />
                <p className="text-xs text-slate-500">Kosongkan jika tidak mengetahui NIK. Untuk sanggahan data sendiri, petugas merujuk akun pelapor.</p>
              </section>}

              {/* DESKRIPSI KEJADIAN */}
              <section className="gov-card p-5 space-y-2">
                <div className="flex justify-between items-center">
                  <label className="text-[15px] font-bold text-[#0F172A]" htmlFor="description">
                    Deskripsi Kejadian / Alasan <span className="text-red-500 font-bold text-[13px]">(Wajib)</span>
                  </label>
                  <span className="text-xs text-slate-400 font-mono">{description.length}/500</span>
                </div>
                <textarea 
                  id="description" 
                  required 
                  minLength="10"
                  maxLength="500" 
                  rows="4"
                  value={description} 
                  onChange={(event) => setDescription(event.target.value)} 
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-[15px] focus:border-[#166534] focus:outline-none resize-none" 
                  placeholder="Jelaskan fakta yang Anda ketahui, kapan terjadi, dan informasi yang membantu petugas melakukan verifikasi..."
                />
                <p className="text-[12px] text-[#166534] flex items-center gap-1 font-medium mt-1">
                  <span className="material-symbols-outlined text-[16px]">info</span>
                  Sampaikan fakta secara objektif. Hindari dugaan atau informasi yang tidak berkaitan.
                </p>
              </section>

              {/* UPLOAD BUKTI FOTO */}
              <section className="gov-card p-5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-[15px] font-bold text-[#0F172A]" htmlFor="bukti_foto">
                    Upload Foto Bukti <span className="text-slate-400 font-normal text-[13px]">(Opsional, maks. 2 MB)</span>
                  </label>
                  <span className="text-[12px] text-slate-500 shrink-0">JPG, PNG, WEBP</span>
                </div>
                <label htmlFor="bukti_foto" className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 bg-slate-50 px-4 py-5 text-center hover:bg-slate-100">
                  <span className="material-symbols-outlined text-[26px] text-[#166534]">add_a_photo</span>
                  <span className="text-sm font-semibold text-slate-800">{buktiFoto ? buktiFoto.name : 'Ambil Foto atau Pilih Gambar'}</span>
                  <span className="text-xs text-slate-500">Lampirkan foto kondisi atau dokumen pendukung</span>
                </label>
                <input
                  ref={buktiFotoRef}
                  id="bukti_foto"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0] || null;
                    if (!file) return;
                    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
                      setErrorMsg('Pilih foto JPG, PNG, atau WEBP dengan ukuran maksimal 2 MB.');
                      setBuktiFoto(null);
                      event.target.value = '';
                      return;
                    }
                    setErrorMsg('');
                    setBuktiFoto(file);
                  }}
                />
                {buktiFotoPreview && (
                  <div className="space-y-2">
                    <img
                      src={buktiFotoPreview}
                      alt="Pratinjau foto bukti pengaduan"
                      className="max-h-64 w-full rounded-xl border border-slate-200 bg-slate-50 object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setBuktiFoto(null);
                        if (buktiFotoRef.current) buktiFotoRef.current.value = '';
                      }}
                      className="text-sm font-semibold text-red-700 hover:underline"
                    >
                      Hapus foto
                    </button>
                  </div>
                )}
              </section>

              {/* LAPOR ANONIM */}
              <label className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 cursor-pointer select-none shadow-sm">
                <input 
                  type="checkbox" 
                  checked={isAnonim} 
                  onChange={(e) => setIsAnonim(e.target.checked)} 
                  className="mt-1 w-5 h-5 rounded border-gray-300 text-[#166534] focus:ring-[#166534] accent-[#166534] cursor-pointer" 
                /> 
                <div className="flex flex-col">
                  <span className="font-bold text-[#0F172A] text-[14px] sm:text-[15px]">Lapor Anonim (Rahasiakan Identitas)</span>
                  <span className="mt-0.5 text-slate-500 text-[12px] sm:text-[13px]">
                    Nama dan nomor kontak Anda akan disamarkan secara otomatis di sistem desa.
                  </span>
                </div>
              </label>

                </div>
                <button type="submit" disabled={isLoading} className="gov-btn-primary min-h-11 w-full justify-center">
                  <span className={`material-symbols-outlined text-[18px] ${isLoading ? 'animate-spin' : ''}`}>{isLoading ? 'progress_activity' : 'send'}</span>
                  {isLoading ? 'Mengirim...' : 'Kirim Pengaduan'}
                </button>
              </form>
            </section>
          </div>
        </div>
      </main>

      {/* FOOTER & NAVIGASI BAWAH */}
      <Footer />
      </WargaMain>
    </div>
  );
}
