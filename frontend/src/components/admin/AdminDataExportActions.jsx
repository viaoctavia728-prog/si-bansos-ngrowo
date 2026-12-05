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

export default function AdminDataExportActions({ title, filename, headers, rows, disabled = false }) {
  const [exportError, setExportError] = useState('');
  const exportDisabled = disabled || !rows.length;

  const exportExcel = async () => {
    if (exportDisabled) return;
    setExportError('');
    const preview = window.open('', '_blank');
    if (!preview) {
      window.alert('Popup diblokir browser. Izinkan pop-up untuk membuka pratinjau Excel.');
      return;
    }
    try {
      preview.document.write('<p style="font-family:Arial,sans-serif;padding:20px;color:#475569">Menyiapkan pratinjau Excel...</p>');
      preview.document.close();
      const blob = await createXlsxBlob(headers, rows);
      const blobUrl = URL.createObjectURL(blob);
      const tableHeaders = headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('');
      const tableRows = rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('');
      preview.document.open();
      preview.document.write(`<!doctype html>
        <html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
          <title>Pratinjau ${escapeHtml(title)}</title>
          <style>
            body{font-family:Arial,sans-serif;color:#172033;margin:28px;background:#f8fafc}
            main{max-width:1200px;margin:auto;background:white;border:1px solid #e2e8f0;border-radius:14px;padding:24px}
            h1{color:#166534;font-size:22px;margin:0 0 6px}.meta{color:#64748b;font-size:13px;margin-bottom:18px}
            .actions{display:flex;gap:10px;margin-bottom:18px}.button{display:inline-block;border:0;border-radius:8px;padding:11px 15px;background:#166534;color:white;text-decoration:none;font-size:13px;font-weight:700;cursor:pointer}
            .hint{align-self:center;color:#64748b;font-size:12px} .table-wrap{overflow:auto;border:1px solid #e2e8f0;border-radius:8px}
            table{border-collapse:collapse;width:100%;font-size:12px}th,td{border-bottom:1px solid #e2e8f0;padding:9px;text-align:left;vertical-align:top;white-space:nowrap}
            th{position:sticky;top:0;background:#dcfce7;color:#14532d}tr:nth-child(even){background:#f8fafc}
          </style>
        </head><body><main><h1>${escapeHtml(title)}</h1>
          <div class="meta">Desa Ngrowo · ${rows.length} data · Pratinjau ${escapeHtml(new Date().toLocaleString('id-ID'))}</div>
          <div class="actions"><a class="button" href="${blobUrl}" download="${escapeHtml(filename)}.xlsx">Unduh file Excel (.xlsx)</a><span class="hint">Periksa data terlebih dahulu, lalu unduh jika sudah sesuai.</span></div>
          <div class="table-wrap"><table><thead><tr>${tableHeaders}</tr></thead><tbody>${tableRows}</tbody></table></div>
        </main></body></html>`);
      preview.document.close();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5 * 60 * 1000);
    } catch (error) {
      preview.close();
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
          title="Buka pratinjau file Excel (.xlsx)"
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
