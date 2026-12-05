export const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

export const DEFAULT_BANSOS_PROGRAMS = [
  { id: 'PKH', name: 'PKH', full_name: 'Program Keluarga Harapan', icon: 'diversity_1', is_active: true },
  { id: 'BPNT', name: 'BPNT', full_name: 'Bantuan Pangan Non-Tunai (Sembako)', icon: 'shopping_bag', is_active: true },
  { id: 'BLT Desa', name: 'BLT Desa', full_name: 'Bantuan Langsung Tunai Dana Desa', icon: 'payments', is_active: true },
  { id: 'BST', name: 'BST', full_name: 'Bantuan Sosial Tunai', icon: 'account_balance_wallet', is_active: true },
  { id: 'Bansos Beras CPP', name: 'Bansos Beras CPP', full_name: 'Cadangan Pangan Pemerintah 10 Kg', icon: 'inventory_2', is_active: true },
];

export const BANSOS_PROGRAMS = [
  { id: 'all', name: 'Semua Program Bansos' },
  ...DEFAULT_BANSOS_PROGRAMS.map((program) => ({
    id: program.id,
    name: `${program.full_name} (${program.name})`,
  })),
];

export const STATUS_BANSOS = {
  AKTIF: 'aktif',
  GRADUASI: 'graduasi',
  PENANGGUHAN: 'penangguhan',
};

export const KATEGORI_PENGADUAN = [
  'Pungutan Liar (Pungli)',
  'Salah Sasaran / Mampu',
  'Pemotongan Jumlah Bansos',
  'Bansos Tidak Tepat Waktu',
  'Tidak Terdaftar Padahal Berhak',
  'Lainnya',
];

export const STATUS_PENGADUAN = {
  PENDING: { label: 'Menunggu', color: 'yellow' },
  DIPROSES: { label: 'Diproses', color: 'blue' },
  SELESAI: { label: 'Selesai', color: 'green' },
  DITOLAK: { label: 'Ditolak', color: 'red' },
};
