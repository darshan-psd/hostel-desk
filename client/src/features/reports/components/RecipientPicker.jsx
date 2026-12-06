import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import Button from '@/components/ui/Button.jsx';
import Input from '@/components/ui/Input.jsx';

const LISTS = [['to', 'Primary recipients (To)'], ['cc', 'CC'], ['bcc', 'BCC']];

/**
 * To / CC / BCC lists. Only addresses of active management users or approved
 * report recipients are offered; the server re-validates every address.
 */
export default function RecipientPicker({ value, onChange, allowed = [] }) {
  const [draft, setDraft] = useState({ to: '', cc: '', bcc: '' });
  const used = new Set(Object.values(value).flat());
  const names = Object.fromEntries(allowed.map((a) => [a.email, a.name]));
  const add = (list) => {
    const email = draft[list].trim().toLowerCase();
    if (!email || used.has(email)) return;
    onChange({ ...value, [list]: [...value[list], email] });
    setDraft((d) => ({ ...d, [list]: '' }));
  };
  return (
    <div className="space-y-3">
      <datalist id="report-recipients">
        {allowed.filter((a) => !used.has(a.email)).map((a) => <option key={a.email} value={a.email}>{a.name} ({a.kind})</option>)}
      </datalist>
      {LISTS.map(([list, label]) => (
        <div key={list}>
          <p className="mb-1 text-xs font-medium text-slate-600">{label}</p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {value[list].length === 0 && <span className="text-xs text-slate-400">None</span>}
            {value[list].map((email) => (
              <span key={email} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
                {names[email] ? `${names[email]} · ` : ''}{email}
                {!allowed.some((a) => a.email === email) && <span className="text-red-600" title="Not an authorised recipient">(not authorised)</span>}
                <button type="button" aria-label={`Remove ${email}`} onClick={() => onChange({ ...value, [list]: value[list].filter((e) => e !== email) })}
                  className="rounded-full p-0.5 hover:bg-slate-200"><X className="size-3" /></button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <Input list="report-recipients" type="email" value={draft[list]} placeholder="Choose or type an authorised address" aria-label={`Add ${label}`}
              onChange={(e) => setDraft((d) => ({ ...d, [list]: e.target.value }))}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(list); } }} />
            <Button type="button" variant="secondary" leftIcon={Plus} onClick={() => add(list)}>Add</Button>
          </div>
        </div>
      ))}
    </div>
  );
}
