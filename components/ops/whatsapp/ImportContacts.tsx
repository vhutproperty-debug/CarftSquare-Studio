'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { parseCsv } from '@/lib/ops/csv';
import {
  IMPORT_FIELDS,
  IMPORT_FIELD_LABELS,
  WHATSAPP_CONTACT_CSV_COLUMNS,
  WHATSAPP_CONTACT_CSV_HELP,
  recordsFromMapping,
  suggestColumnMapping,
  type ImportField,
} from '@/lib/ops/whatsapp-contacts/columns';

type Result = {
  imported: number;
  updated: number;
  skipped: number;
  skips?: Array<{ row: number; reason: string }>;
};

const selectClass = 'mt-1 h-10 w-full rounded-md border border-slate-200 bg-white px-2 text-sm normal-case';

export default function ImportContacts() {
  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [mapping, setMapping] = useState<Partial<Record<ImportField, string>>>({});
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);

  const preview = useMemo(
    () => recordsFromMapping(headers, rows.slice(0, 5), mapping),
    [headers, mapping, rows],
  );

  async function onFile(next: File | null) {
    setFile(next);
    setResult(null);
    setError('');
    setHeaders([]);
    setRows([]);
    setTotalRows(0);
    setMapping({});
    if (!next) return;
    const lower = next.name.toLowerCase();
    if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
      const table = parseCsv(await next.text());
      const [head, ...body] = table;
      setHeaders(head || []);
      setRows(body);
      setTotalRows(body.length);
      setMapping(suggestColumnMapping(head || []));
      return;
    }
    const form = new FormData();
    form.set('file', next);
    const response = await fetch('/api/ops/whatsapp/contacts/preview', {
      method: 'POST',
      body: form,
      credentials: 'include',
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(body.error || 'Only an admin can import contacts.');
      return;
    }
    setHeaders(body.headers || []);
    setRows(body.sample || []);
    setTotalRows(Number(body.totalRows || 0));
    setMapping(body.suggested || {});
  }

  async function submit() {
    if (!file) return;
    setBusy(true);
    setError('');
    setResult(null);
    const form = new FormData();
    form.set('file', file);
    form.set('mapping', JSON.stringify(mapping));
    const response = await fetch('/api/ops/whatsapp/contacts/upload', {
      method: 'POST',
      body: form,
      credentials: 'include',
    });
    const body = await response.json().catch(() => ({}));
    setBusy(false);
    if (!response.ok) {
      setError(body.error || 'Unable to import contacts.');
      return;
    }
    setResult(body);
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        Upload a CSV or Excel file of outreach contacts. The same phone and project updates the existing row and leaves blank cells as they are. Nothing already stored is deleted.
      </p>
      <p className="text-sm text-slate-600">
        Expected columns: {WHATSAPP_CONTACT_CSV_COLUMNS.join(', ')}. {WHATSAPP_CONTACT_CSV_HELP}
      </p>
      <p className="text-sm text-slate-600">
        <Link href="/ops/whatsapp" className="font-medium text-slate-900 underline">Back to the inbox</Link>
      </p>
      <label className="block text-sm font-semibold text-slate-700">
        CSV or XLSX
        <input
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="mt-1 block text-sm"
          onChange={(event) => onFile(event.target.files?.[0] || null)}
        />
      </label>
      {headers.length ? (
        <div className="grid gap-3 md:grid-cols-4">
          {IMPORT_FIELDS.map((field) => (
            <label key={field} className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {IMPORT_FIELD_LABELS[field]}
              <select
                className={selectClass}
                value={mapping[field] || ''}
                aria-label={IMPORT_FIELD_LABELS[field]}
                onChange={(event) => setMapping({ ...mapping, [field]: event.target.value })}
              >
                <option value="">Skip</option>
                {headers.map((header) => <option key={header} value={header}>{header}</option>)}
              </select>
            </label>
          ))}
        </div>
      ) : null}
      {preview.length ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="min-w-full text-left text-xs">
            <thead className="border-b text-slate-500">
              <tr>
                {['name', 'phone', 'project', 'unit'].map((key) => <th key={key} className="px-3 py-2">{key}</th>)}
              </tr>
            </thead>
            <tbody>
              {preview.map((row, index) => (
                <tr key={index} className="border-b border-slate-100">
                  {['name', 'phone', 'project', 'unit'].map((key) => (
                    <td key={key} className="px-3 py-2">{row[key as ImportField] || '—'}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 py-2 text-xs text-slate-500">
            Showing {preview.length} of {totalRows} rows. Unit is visible here and stays inside ops.
          </p>
        </div>
      ) : null}
      <button
        type="button"
        disabled={busy || !file || !mapping.name || !mapping.phone || !mapping.project}
        onClick={submit}
        className="min-h-10 rounded-md bg-slate-900 px-3 text-sm font-semibold text-white disabled:opacity-50"
      >
        {busy ? 'Importing…' : 'Import contacts'}
      </button>
      {error ? <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p> : null}
      {result ? (
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="font-semibold text-slate-900">Import result</h2>
          <p className="mt-1 text-sm text-slate-600">
            Imported {result.imported} · updated {result.updated} · skipped {result.skipped}
          </p>
          {result.skips?.length ? (
            <ul className="mt-3 space-y-2 text-sm">
              {result.skips.map((skip) => (
                <li key={`${skip.row}-${skip.reason}`} className="rounded-md bg-amber-50 px-3 py-2">
                  Row {skip.row}: {skip.reason}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
