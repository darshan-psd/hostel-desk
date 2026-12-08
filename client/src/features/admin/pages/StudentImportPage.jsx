import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Download, FileSpreadsheet, History, RotateCcw, Undo2, Upload, X } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Alert from '@/components/ui/Alert.jsx';
import Badge from '@/components/ui/Badge.jsx';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardHeader } from '@/components/ui/Card.jsx';
import ConfirmDialog from '@/components/ui/ConfirmDialog.jsx';
import ErrorState from '@/components/ui/ErrorState.jsx';
import Input from '@/components/ui/Input.jsx';
import PageHeader from '@/components/ui/PageHeader.jsx';
import PageLoader from '@/components/ui/PageLoader.jsx';
import ReasonDialog from '@/components/ui/ReasonDialog.jsx';
import Select from '@/components/ui/Select.jsx';
import Spinner from '@/components/ui/Spinner.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { useConsole } from '@/hooks/useConsole.js';
import { useDocumentTitle } from '@/hooks/useDocumentTitle.js';
import { useToast } from '@/hooks/useToast.js';
import { cn } from '@/utils/cn.js';
import { getErrorMessage } from '@/utils/errors.js';
import { formatDateTime } from '@/utils/format.js';
import ImportPreview from '../students/ImportPreview.jsx';
import { IMPORT_STATUS } from '../students/studentMeta.js';

const STEPS = ['Upload', 'Sheet', 'Column mapping', 'Validation', 'Preview & corrections', 'Confirm', 'Importing', 'Result'];
const FINAL = ['completed', 'completed_with_errors', 'failed', 'cancelled', 'expired'];
const MAP_TONE = { mapped: 'green', suggested: 'amber', conflict: 'red', unmapped: 'gray' };
const DUPLICATE_MODES = [
  { value: 'skip', label: 'Skip existing students', hint: 'Default. Students already on the roster or registered are left unchanged.' },
  { value: 'update', label: 'Update existing students', hint: 'Fills in changed details. Name, email and room changes need your approval per row; empty cells never clear values.' },
  { value: 'strict_new', label: 'New students only', hint: 'Any row matching an existing student blocks the import.' },
];
const colLetter = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const mb = (bytes) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

function Stepper({ current }) {
  return (
    <ol className="mb-6 flex flex-wrap gap-x-4 gap-y-2 text-xs" aria-label="Import steps">
      {STEPS.map((label, i) => (
        <li key={label} className={cn('flex items-center gap-1.5', i === current ? 'font-semibold text-brand-700' : i < current ? 'text-slate-600' : 'text-slate-400')} aria-current={i === current ? 'step' : undefined}>
          <span className={cn('grid size-5 place-items-center rounded-full text-[11px]', i < current ? 'bg-emerald-600 text-white' : i === current ? 'bg-brand-600 text-white' : 'bg-slate-100')}>
            {i < current ? <Check className="size-3" /> : i + 1}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}

/**
 * Bulk student import wizard. Column mapping is deterministic and runs on the
 * server (no external services); fuzzy matches are only suggestions to accept.
 * Nothing is written to the roster until the admin confirms, and imported
 * students still activate their accounts through QR registration.
 */
export default function StudentImportPage() {
  const { id } = useParams();
  useDocumentTitle('Import students');
  const { base } = useConsole();
  const navigate = useNavigate();
  const fields = useAsync((signal) => adminApi.imports.fields({ signal }), []);
  const settings = useAsync((signal) => adminApi.imports.settings({ signal }), []);
  const loaded = useAsync((signal) => (id ? adminApi.imports.get(id, { signal }) : Promise.resolve(null)), [id]);
  const [session, setSession] = useState(null);
  const [view, setView] = useState(null);
  const current = session?.id === id ? session : loaded.data;

  useEffect(() => setView(null), [id]);
  // Poll while the import runs in the background.
  useEffect(() => {
    if (!current || !['processing', 'validating'].includes(current.status)) return undefined;
    const timer = setInterval(async () => {
      try {
        const s = await adminApi.imports.status(current.id);
        if (s.status !== current.status) setSession(await adminApi.imports.get(current.id));
      } catch { /* keep polling */ }
    }, 1500);
    return () => clearInterval(timer);
  }, [current]);

  const header = (
    <PageHeader eyebrow="Students" title="Bulk import students"
      description="Upload an Excel or CSV file. You review the column mapping, every validation issue and the preview before anything is saved."
      actions={(
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" leftIcon={ArrowLeft} to={`${base}/students`}>Students</Button>
          <Button variant="secondary" leftIcon={History} to={`${base}/students/imports`}>Import history</Button>
        </div>
      )} />
  );
  if (!id) return <>{header}<Stepper current={0} /><UploadStep settings={settings.data} onUploaded={(s) => { setSession(s); navigate(`${base}/students/imports/${s.id}`, { replace: true }); }} /></>;
  if ((loaded.loading && !current) || fields.loading) return <PageLoader />;
  if (loaded.error && !current) return <>{header}<ErrorState message={getErrorMessage(loaded.error)} onRetry={loaded.reload} /></>;

  const status = current.status;
  const step = view === 'mapping' || status === 'mapping_required' || status === 'uploaded' ? 2
    : status === 'validating' ? 3
      : status === 'ready' ? (view === 'confirm' ? 5 : 4)
        : status === 'processing' ? 6 : 7;
  const props = { session: current, fields: fields.data ?? [], onChange: setSession, setView, base };

  return (
    <>
      {header}
      <Stepper current={step} />
      <SessionBar session={current} />
      {step === 2 && <MappingStep {...props} />}
      {step === 3 && <Card><CardBody className="flex items-center gap-3"><Spinner />Validating rows…</CardBody></Card>}
      {step === 4 && <ReviewStep {...props} />}
      {step === 5 && <ConfirmStep {...props} />}
      {step === 6 && <ProgressStep session={current} />}
      {step === 7 && <ResultStep {...props} />}
    </>
  );
}

function SessionBar({ session }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
      <span className="flex items-center gap-1.5 font-medium text-slate-900"><FileSpreadsheet className="size-4 text-emerald-600" />{session.fileName}</span>
      <span>{session.fileType?.toUpperCase()} · {mb(session.fileSize)}</span>
      {session.sheetName && <span>Sheet “{session.sheetName}”, header row {session.headerRow}</span>}
      <Badge tone={IMPORT_STATUS[session.status]?.tone}>{IMPORT_STATUS[session.status]?.label ?? session.status}</Badge>
      {session.summary?.rollback && <Badge tone="slate">Rolled back</Badge>}
      {!FINAL.includes(session.status) && session.expiresAt && <span className="text-xs text-slate-500">Session expires {formatDateTime(session.expiresAt)}</span>}
    </div>
  );
}

function UploadStep({ settings, onUploaded }) {
  const toast = useToast();
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const maxMb = settings?.maxFileMb ?? 5;

  function choose(f) {
    setError('');
    if (!f) return;
    if (!/\.(xlsx|xls|csv)$/i.test(f.name)) return setError('Choose an .xlsx, .xls or .csv file.');
    if (f.size > maxMb * 1024 * 1024) return setError(`The file is larger than ${maxMb} MB.`);
    setFile(f);
  }
  async function upload() {
    setProgress(0);
    setError('');
    try {
      const s = await adminApi.imports.upload(file, (e) => e.total && setProgress(Math.round((e.loaded / e.total) * 100)));
      toast.success('File uploaded. Check the column mapping.');
      onUploaded(s);
    } catch (err) {
      setError(getErrorMessage(err));
      setProgress(null);
    }
  }
  const template = (samples) => adminApi.imports.template(samples).catch((err) => toast.error(getErrorMessage(err)));

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardBody className="space-y-4">
          {error && <Alert tone="error">{error}</Alert>}
          <div
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files?.[0]); }}
            className={cn('grid place-items-center rounded-2xl border-2 border-dashed px-6 py-12 text-center', drag ? 'border-brand-400 bg-brand-25' : 'border-slate-200')}>
            <Upload className="mb-3 size-8 text-slate-400" aria-hidden="true" />
            <p className="font-medium text-slate-900">{file ? file.name : 'Drag a spreadsheet here'}</p>
            <p className="mt-1 text-sm text-slate-500">{file ? mb(file.size) : `.xlsx, .xls or .csv · up to ${maxMb} MB and ${settings?.maxRows ?? 5000} rows`}</p>
            <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => choose(e.target.files?.[0])} aria-label="Choose spreadsheet" />
            <Button variant="secondary" className="mt-4" onClick={() => inputRef.current?.click()}>{file ? 'Choose another file' : 'Choose file'}</Button>
          </div>
          {progress !== null && <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand-600 transition-all" style={{ width: `${progress}%` }} /></div>}
          <div className="flex justify-end"><Button leftIcon={Upload} disabled={!file} loading={progress !== null} onClick={upload}>Upload and map columns</Button></div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Template" icon={FileSpreadsheet} />
        <CardBody className="space-y-3 text-sm text-slate-600">
          <p>The template lists every column, with instruction and reference sheets for valid hostels, blocks, rooms (with free beds), departments and years from this system.</p>
          <div className="flex flex-col gap-2">
            <Button variant="secondary" leftIcon={Download} onClick={() => template(false)}>Blank template</Button>
            <Button variant="ghost" leftIcon={Download} onClick={() => template(true)}>Template with examples</Button>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-xs">
            <li>Your own column names work too; the mapping step matches them.</li>
            <li>Formulas are not evaluated and macro-enabled or password-protected files are refused.</li>
            <li>No emails or codes are sent and nothing is marked verified: students activate by QR registration.</li>
          </ul>
        </CardBody>
      </Card>
    </div>
  );
}

function MappingStep({ session, fields, onChange, setView }) {
  const toast = useToast();
  const [choices, setChoices] = useState({});
  const [duplicateMode, setDuplicateMode] = useState(session.duplicateMode ?? 'skip');
  const [sheet, setSheet] = useState({ sheetName: session.sheetName ?? '', headerRow: session.headerRow ?? 1 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mapping = session.mapping ?? [];
  const samples = Object.fromEntries((session.headers ?? []).map((h) => [h.index, h.samples ?? []]));
  const check = session.mappingCheck;

  const valueOf = (m) => {
    const c = choices[m.index];
    if (c) return c.ignore ? '__ignore' : c.field ?? '';
    if (m.method === 'ignored') return '__ignore';
    return m.status === 'mapped' ? m.field ?? '' : '';
  };
  const choose = (m, value) => setChoices((c) => ({ ...c, [m.index]: value === '__ignore' ? { index: m.index, ignore: true } : { index: m.index, field: value || null } }));
  const pendingSuggestions = mapping.filter((m) => m.status === 'suggested' && !choices[m.index]);

  async function call(fn, message) {
    setBusy(true);
    setError('');
    try {
      const next = await fn();
      onChange(next);
      setChoices({});
      setView(null);
      if (message) toast.success(message);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const save = () => call(() => adminApi.imports.saveMapping(session.id, { choices: Object.values(choices), duplicateMode }), 'Mapping saved and rows validated.');

  return (
    <div className="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      {session.sheets?.length > 1 && (
        <Card>
          <CardBody className="flex flex-wrap items-end gap-3">
            <label className="text-sm">Sheet
              <Select className="mt-1 w-56" value={sheet.sheetName} onChange={(e) => setSheet((s) => ({ ...s, sheetName: e.target.value }))}
                options={session.sheets.map((s) => ({ value: s.name, label: `${s.name}${s.hidden ? ' (hidden)' : ''} · ${s.rows ?? '?'} rows` }))} />
            </label>
            <label className="text-sm">Header row
              <Input type="number" min={1} className="mt-1 w-24" value={sheet.headerRow} onChange={(e) => setSheet((s) => ({ ...s, headerRow: Number(e.target.value) || 1 }))} />
            </label>
            <Button variant="secondary" loading={busy} onClick={() => call(() => adminApi.imports.selectSheet(session.id, sheet), 'Sheet loaded.')}>Use this sheet</Button>
          </CardBody>
        </Card>
      )}
      <Card className="overflow-x-auto">
        <CardHeader title="Column mapping" description="Exact names, labels and known aliases are matched automatically. Similar names are only suggested: accept or change them." />
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-4 py-2">Column</th><th className="px-4 py-2">Sample values</th><th className="px-4 py-2">Import as</th><th className="px-4 py-2">Match</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {mapping.map((m) => (
              <tr key={m.index} className={m.status === 'conflict' && !choices[m.index] ? 'bg-red-50/40' : undefined}>
                <td className="px-4 py-2 align-top"><span className="mr-2 font-mono text-xs text-slate-400">{colLetter(m.index)}</span><span className="font-medium text-slate-900">{m.header || <em className="text-slate-400">no header</em>}</span></td>
                <td className="max-w-xs px-4 py-2 align-top text-xs text-slate-500">{(samples[m.index] ?? []).slice(0, 3).join(' · ') || '—'}</td>
                <td className="px-4 py-2 align-top">
                  <Select aria-label={`Field for column ${m.header || colLetter(m.index)}`} className="h-9 w-56" value={valueOf(m)} onChange={(e) => choose(m, e.target.value)}
                    placeholder="— Not mapped —"
                    options={[{ value: '__ignore', label: 'Ignore this column' }, ...fields.map((f) => ({ value: f.key, label: `${f.label}${f.required ? ' *' : ''}` }))]} />
                </td>
                <td className="px-4 py-2 align-top text-xs">
                  {choices[m.index] ? <Badge tone="brand">Your choice</Badge> : (
                    <>
                      <Badge tone={m.method === 'ignored' ? 'gray' : MAP_TONE[m.status] ?? 'gray'}>{m.method === 'ignored' ? 'Ignored' : m.status === 'suggested' ? `Suggested: ${fields.find((f) => f.key === m.field)?.label} (${Math.round(m.confidence * 100)}%)` : m.status}</Badge>
                      {m.status === 'suggested' && <Button size="sm" variant="link" onClick={() => choose(m, m.field)}>Accept</Button>}
                    </>
                  )}
                  {!choices[m.index] && m.warnings?.map((w) => <p key={w} className="mt-1 text-amber-800">{w}</p>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {check && !check.ok && Object.keys(choices).length === 0 && (
        <Alert tone="warning" title="Resolve before validating">
          <ul className="list-disc pl-4">{check.errors.map((e) => <li key={e.message}>{e.message}</li>)}</ul>
        </Alert>
      )}
      {check?.warnings?.length > 0 && <Alert tone="info"><ul className="list-disc pl-4">{check.warnings.map((w) => <li key={w.message ?? w}>{w.message ?? w}</li>)}</ul></Alert>}
      <Card>
        <CardHeader title="Students who already exist" />
        <CardBody className="grid gap-2 sm:grid-cols-3">
          {DUPLICATE_MODES.map((d) => (
            <label key={d.value} className={cn('cursor-pointer rounded-xl border p-3 text-sm', duplicateMode === d.value ? 'border-brand-500 bg-brand-25' : 'border-slate-200')}>
              <span className="flex items-center gap-2 font-medium text-slate-900"><input type="radio" name="dup" value={d.value} checked={duplicateMode === d.value} onChange={() => setDuplicateMode(d.value)} />{d.label}</span>
              <span className="mt-1 block text-xs text-slate-500">{d.hint}</span>
            </label>
          ))}
        </CardBody>
      </Card>
      <div className="flex flex-wrap justify-between gap-2">
        <CancelButton session={session} onChange={onChange} />
        <div className="flex gap-2">
          {pendingSuggestions.length > 0 && (
            <Button variant="secondary" onClick={() => setChoices((c) => ({ ...c, ...Object.fromEntries(pendingSuggestions.map((m) => [m.index, { index: m.index, field: m.field }])) }))}>
              Accept {pendingSuggestions.length} suggestion{pendingSuggestions.length > 1 ? 's' : ''}
            </Button>
          )}
          {session.status === 'ready' && <Button variant="ghost" onClick={() => setView(null)}>Back to preview</Button>}
          <Button loading={busy} onClick={save}>Save mapping and validate</Button>
        </div>
      </div>
    </div>
  );
}

function SummaryCards({ summary, items }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
      {items.map(([key, label, tone]) => (
        <div key={key} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-soft">
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className={cn('mt-1 text-xl font-bold tabular-nums', tone ?? 'text-slate-900')}>{summary?.[key] ?? 0}</p>
        </div>
      ))}
    </div>
  );
}

function ReviewStep({ session, fields, onChange, setView }) {
  const s = session.summary ?? {};
  return (
    <div className="space-y-4">
      <SummaryCards summary={s} items={[
        ['total', 'Rows'], ['readyToImport', 'Ready to import', 'text-emerald-700'], ['warning', 'With warnings', 'text-amber-700'],
        ['invalid', 'Invalid', 'text-red-700'], ['duplicate', 'Duplicates in file', 'text-orange-700'], ['conflict', 'Conflicts', 'text-red-700'], ['existing', 'Already exist'],
      ]} />
      {(s.missingRequired > 0 || s.invalidRooms > 0 || s.unresolvedDepartments > 0 || s.unresolvedFaculty > 0) && (
        <Alert tone="warning">
          {[s.missingRequired && `${s.missingRequired} row(s) miss required values`, s.invalidRooms && `${s.invalidRooms} row(s) have room problems`, s.unresolvedDepartments && `${s.unresolvedDepartments} row(s) have an unknown department`, s.unresolvedFaculty && `${s.unresolvedFaculty} row(s) name a school, mentor, HOD or dean that doesn't match`].filter(Boolean).join(' · ')}.
          {' '}Hostels and rooms are never created by an import; add them first or correct the rows.
        </Alert>
      )}
      <ImportPreview session={session} fields={fields} editable onSessionChange={onChange} />
      <div className="flex flex-wrap justify-between gap-2">
        <CancelButton session={session} onChange={onChange} />
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setView('mapping')}>Change mapping</Button>
          <Button onClick={() => setView('confirm')} disabled={!s.readyToImport}>Continue to import</Button>
        </div>
      </div>
    </div>
  );
}

function ConfirmStep({ session, onChange, setView }) {
  const toast = useToast();
  const s = session.summary ?? {};
  const blocking = (s.invalid ?? 0) + (s.duplicate ?? 0) + (s.conflict ?? 0);
  const [mode, setMode] = useState(blocking ? 'valid_only' : 'strict');
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const key = useRef(crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await adminApi.imports.confirm(session.id, { importMode: mode, idempotencyKey: key.current });
      onChange(await adminApi.imports.get(session.id));
      toast.success('Import started.');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader title="Confirm import" />
      <CardBody className="space-y-4 text-sm">
        {error && <Alert tone="error">{error}</Alert>}
        <ul className="grid gap-2 sm:grid-cols-3">
          <li className="rounded-xl bg-emerald-50 p-3"><span className="text-2xl font-bold text-emerald-800">{s.readyToImport ?? 0}</span><span className="block text-emerald-900">rows will be imported{s.update ? ` (${s.update} as updates)` : ''}</span></li>
          <li className="rounded-xl bg-slate-50 p-3"><span className="text-2xl font-bold text-slate-800">{(s.existing ?? 0) + (s.excluded ?? 0)}</span><span className="block text-slate-700">skipped (already exist or excluded)</span></li>
          <li className="rounded-xl bg-red-50 p-3"><span className="text-2xl font-bold text-red-800">{blocking}</span><span className="block text-red-900">rows with errors, duplicates or conflicts</span></li>
        </ul>
        <fieldset className="space-y-2">
          <legend className="mb-1 font-medium text-slate-900">Import mode</legend>
          <label className="flex gap-2"><input type="radio" name="mode" checked={mode === 'strict'} onChange={() => setMode('strict')} />
            <span><strong>All or nothing</strong> (recommended). Imports only if every included row is valid; otherwise nothing is saved.{blocking > 0 && <span className="block text-red-700">Not possible now: fix or exclude the {blocking} problem row(s).</span>}</span></label>
          <label className="flex gap-2"><input type="radio" name="mode" checked={mode === 'valid_only'} onChange={() => setMode('valid_only')} />
            <span><strong>Import valid rows only.</strong> Problem rows are not imported and are listed in the error report.</span></label>
        </fieldset>
        <Alert tone="info">Students are added to the roster with no password. No email, OTP or invitation is sent and nothing is marked as verified. Each student activates their account by scanning the hostel QR code.</Alert>
        <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />I have reviewed the preview and want to import these students.</label>
        <div className="flex justify-between gap-2">
          <Button variant="ghost" leftIcon={ArrowLeft} onClick={() => setView(null)}>Back to preview</Button>
          <Button onClick={confirm} loading={busy} disabled={!ack || (mode === 'strict' && blocking > 0)}>Import {s.readyToImport ?? 0} students</Button>
        </div>
      </CardBody>
    </Card>
  );
}

function ProgressStep({ session }) {
  return (
    <Card>
      <CardBody className="flex flex-col items-center gap-3 py-12 text-center">
        <Spinner />
        <p className="font-medium text-slate-900">Importing {session.summary?.readyToImport ?? ''} students…</p>
        <p className="text-sm text-slate-500">This runs in the background; you can leave this page and come back from Import history.</p>
      </CardBody>
    </Card>
  );
}

function ResultStep({ session, fields, onChange, base }) {
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const c = session.counts ?? {};
  const rollback = session.summary?.rollback;
  const done = ['completed', 'completed_with_errors'].includes(session.status);
  const download = (fn) => fn(session.id).catch((err) => toast.error(getErrorMessage(err)));

  return (
    <div className="space-y-4">
      {session.status === 'failed' && <Alert tone="error" title="Import failed">{session.errorMessage ?? 'Nothing was saved.'} You can retry it.</Alert>}
      {session.status === 'cancelled' && <Alert tone="info">This import was cancelled. Nothing was saved.</Alert>}
      {session.status === 'expired' && <Alert tone="info">This import session expired before it was confirmed. Nothing was saved.</Alert>}
      {done && (
        <Alert tone={session.status === 'completed' ? 'success' : 'warning'} title={session.status === 'completed' ? 'Import completed' : 'Import completed with errors'}>
          {c.imported} added and {c.updated} updated{session.durationMs >= 100 ? ` in ${(session.durationMs / 1000).toFixed(1)} s` : ''}. Confirmed by {session.confirmedBy ?? '—'} on {formatDateTime(session.confirmedAt)}.
        </Alert>
      )}
      {rollback && (
        <Alert tone="warning" title="Rolled back">
          {rollback.deactivated} imported roster entries were deactivated by {rollback.by} ({formatDateTime(rollback.at)}): {rollback.reason}.
          {rollback.alreadyRegistered > 0 && ` ${rollback.alreadyRegistered} student(s) had already registered and were kept.`}
          {rollback.updatesNotReverted > 0 && ` ${rollback.updatesNotReverted} update(s) were not reverted.`}
        </Alert>
      )}
      <SummaryCards summary={c} items={[['total', 'Rows'], ['imported', 'Added', 'text-emerald-700'], ['updated', 'Updated', 'text-violet-700'], ['duplicates', 'Duplicates'], ['skipped', 'Skipped'], ['failed', 'Failed', 'text-red-700']]} />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" leftIcon={Download} onClick={() => download(adminApi.imports.errorReport)}>Error report (CSV)</Button>
        <Button variant="secondary" leftIcon={Download} onClick={() => download(adminApi.imports.summaryReport)}>Summary (CSV)</Button>
        {done && <Button variant="ghost" to={`${base}/students?source=excel&registration=all`}>View imported students</Button>}
        {['failed', 'completed_with_errors'].includes(session.status) && <Button variant="secondary" leftIcon={RotateCcw} onClick={() => setDialog('retry')}>Retry failed rows</Button>}
        {done && !rollback && <Button variant="ghost" leftIcon={Undo2} onClick={() => setDialog('rollback')}>Roll back</Button>}
      </div>
      <ImportPreview session={session} fields={fields} editable={false} onSessionChange={onChange} />
      {dialog === 'retry' && (
        <ConfirmDialog open tone="primary" title="Retry this import?" confirmLabel="Retry"
          message="Failed and skipped rows are validated again against current data. You then review them before importing."
          onClose={() => setDialog(null)}
          onConfirm={async () => { try { onChange(await adminApi.imports.retry(session.id)); setDialog(null); } catch (err) { toast.error(getErrorMessage(err)); } }} />
      )}
      {dialog === 'rollback' && (
        <ReasonDialog open tone="danger" title="Roll back this import?" confirmLabel="Roll back"
          description="Roster entries added by this import that have not registered are deactivated (not deleted) and their reserved beds released. Students who already registered, and updates to existing students, are not changed."
          onClose={() => setDialog(null)}
          onSubmit={async (reason) => { await adminApi.imports.rollback(session.id, reason); onChange(await adminApi.imports.get(session.id)); toast.success('Import rolled back.'); }} />
      )}
    </div>
  );
}

function CancelButton({ session, onChange }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" leftIcon={X} onClick={() => setOpen(true)}>Cancel import</Button>
      {open && (
        <ConfirmDialog open title="Cancel this import?" confirmLabel="Cancel import" cancelLabel="Keep reviewing"
          message="The uploaded file and preview are discarded. Nothing has been saved to the roster."
          onClose={() => setOpen(false)}
          onConfirm={async () => { try { onChange(await adminApi.imports.cancel(session.id)); setOpen(false); } catch (err) { toast.error(getErrorMessage(err)); } }} />
      )}
    </>
  );
}
