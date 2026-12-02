import { useState } from 'react';
import { createXlsxBlob } from '../../utils/xlsxExport.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function downloadXlsx(filename, headers, rows) {
  const blob = await createXlsxBlob(headers, rows);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AdminDataExportActions({ title, filename, headers, rows, disabled = false }) {
  const [exportError, setExportError] = useState('');
  const exportDisabled = disabled || !rows.length;

  const exportExcel = async () => {
    if (exportDisabled) return;
    setExportError('');
    try {
      await downloadXlsx(filename, headers, rows);
    } catch (error) {
      console.error('Gagal mengekspor data ke Excel:', error);
      setExportError('File Excel gagal dibuat. Silakan coba lagi.');
    }
  };

  const exportPdf = () => {
    if (exportDisabled) return;
    const preview = window.open('', '_blank');
    if (!preview) {
      window.alert('Popup diblokir browser. Izinkan pop-up untuk mencetak atau menyimpan PDF.');
      return;
    }

    const tableHeaders = headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('');
    const tableRows = rows.map((row) => (
      `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
    )).join('');

    preview.document.write(`<!doctype html>
      <html lang="id">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>${escapeHtml(title)} - SI-BANSOS Ngrowo</title>
          <style>
            body{font-family:Arial,sans-serif;color:#172033;margin:28px}
            h1{color:#166534;font-size:22px;margin:0 0 6px}
            .meta{color:#64748b;font-size:12px;margin-bottom:18px}
            .actions{display:flex;gap:8px;margin-bottom:18px}
            button{border:0;border-radius:6px;padding:10px 14px;cursor:pointer;font-weight:700}
            .print{background:#166534;color:white}
            table{border-collapse:collapse;width:100%;font-size:10px}
            th,td{border:1px solid #cbd5e1;padding:6px;text-align:left;vertical-align:top;word-break:break-word}
            th{background:#dcfce7;color:#14532d}
            @page{size:landscape;margin:12mm}
            @media print{body{margin:0}.actions{display:none}}
          </style>
        </head>
        <body>
          <h1>${escapeHtml(title)}</h1>
          <div class="meta">Desa Ngrowo · ${rows.length} data · Dicetak ${escapeHtml(new Date().toLocaleString('id-ID'))}</div>
          <div class="actions">
            <button class="print" type="button" onclick="window.print()">Cetak / Simpan PDF</button>
          </div>
          <table>
            <thead><tr>${tableHeaders}</tr></thead>
            <tbody>${tableRows}</tbody>
          </table>
        </body>
      </html>`);
    preview.document.close();
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={exportExcel}
          disabled={exportDisabled}
          title="Unduh file Excel (.xlsx)"
          className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[18px]">table_view</span>Export Excel
        </button>
        <button
          type="button"
          onClick={exportPdf}
          disabled={exportDisabled}
          title="Buka pratinjau cetak, lalu pilih Simpan sebagai PDF"
          className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>Export PDF
        </button>
      </div>
      {exportError && <p role="alert" className="mt-2 text-xs text-red-600">{exportError}</p>}
    </div>
  );
}
