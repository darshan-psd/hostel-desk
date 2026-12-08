import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { outpassApi } from '@/api/outpass.api.js';
import Button from '@/components/ui/Button.jsx';
import { DateInput, FilterBar, FilterSelect } from '@/components/ui/FilterBar.jsx';
import Input from '@/components/ui/Input.jsx';
import SearchBar from '@/components/ui/SearchBar.jsx';
import { useAsync } from '@/hooks/useAsync.js';
import { DOCUMENT_STATUS, NOTICE_STATUS, YEARS, statusOptions, toOptions, useOutpassPortal } from '../outpassMeta.js';

const SELECTS = [
  { key: 'departmentId', label: 'Department', from: 'departments', roles: ['admin', 'dean', 'warden', 'mentor'] },
  { key: 'schoolId', label: 'School', from: 'schools', roles: ['admin', 'dean'] },
  { key: 'hostelId', label: 'Hostel', from: 'hostels', roles: ['admin', 'dean', 'hod', 'mentor', 'warden'] },
  { key: 'mentorId', label: 'Mentor', from: 'mentors', roles: ['admin', 'dean', 'hod'] },
  { key: 'hodId', label: 'HOD', allLabel: 'All HODs', from: 'hods', roles: ['admin', 'dean'] },
  { key: 'deanId', label: 'Dean', from: 'deans', roles: ['admin'] },
  { key: 'wardenId', label: 'Warden', from: 'wardens', roles: ['admin'] },
];

/**
 * Search, status, type and dates, with the rest behind "More filters".
 * `fixed` filters belong to the page and are not shown.
 */
export default function OutpassFilters({ state, fixed = {}, placeholder = 'Outpass no., student, roll no., destination…', listOnly = true }) {
  const { api, role } = useOutpassPortal();
  const { filters, update, clear, activeCount } = state;
  const student = role === 'student';
  const { data: options } = useAsync((signal) => (student ? outpassApi.options({ signal }) : api.filters({ signal })), [api]);
  const selects = student ? [] : SELECTS.filter((select) => select.roles.includes(role) && !(select.key in fixed));
  const extraKeys = [...selects.map((select) => select.key), 'academicYear', 'section', 'room', 'documentStatus', 'wardenStatus'];
  const [more, setMore] = useState(() => extraKeys.some((key) => filters[key]));
  const set = (key) => (value) => update({ [key]: value });
  // A dashboard can link to several statuses at once.
  const statuses = statusOptions().filter((option) => option.value !== 'DRAFT' || student);
  if (filters.status?.includes(',')) statuses.unshift({ value: filters.status, label: filters.status.split(',').map((value) => statusOptions([value])[0].label).join(', ') });

  return (
    <div className="mb-4 space-y-3">
      <FilterBar onClear={clear} activeCount={activeCount}>
        <SearchBar className="lg:w-80" value={filters.search} onSearch={set('search')} placeholder={placeholder} />
        {!('status' in fixed) && <FilterSelect label="Status" value={filters.status} onChange={set('status')} options={statuses} />}
        <FilterSelect label="Type" value={filters.typeId} onChange={set('typeId')} options={toOptions(options?.types)} />
        <DateInput label="From" value={filters.from} onChange={set('from')} />
        <DateInput label="To" value={filters.to} onChange={set('to')} />
        {!student && (
          <Button variant="secondary" leftIcon={SlidersHorizontal} aria-expanded={more} onClick={() => setMore((open) => !open)}>
            {more ? 'Fewer filters' : 'More filters'}
          </Button>
        )}
      </FilterBar>
      {more && !student && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
          {selects.map(({ key, label, allLabel, from }) => (
            <FilterSelect key={key} className="lg:w-auto" label={label} allLabel={allLabel} value={filters[key]} onChange={set(key)} options={toOptions(options?.[from])} />
          ))}
          <FilterSelect className="lg:w-auto" label="Year" value={filters.academicYear} onChange={set('academicYear')} options={YEARS} />
          <FilterSelect className="lg:w-auto" label="Section" value={filters.section} onChange={set('section')} options={(options?.sections ?? []).map((value) => ({ value, label: `Section ${value}` }))} />
          <Input key={filters.room} aria-label="Room" placeholder="Room number" defaultValue={filters.room} maxLength={20}
            onBlur={(event) => event.target.value.trim() !== filters.room && set('room')(event.target.value.trim())}
            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()} />
          {!('documentStatus' in fixed) && (
            <FilterSelect className="lg:w-auto" label="Document" allLabel="Any document state" value={filters.documentStatus} onChange={set('documentStatus')}
              options={Object.entries(DOCUMENT_STATUS).map(([value, label]) => ({ value, label }))} />
          )}
          {listOnly && ['admin', 'warden'].includes(role) && (
            <FilterSelect className="lg:w-auto" label="Warden notification" allLabel="Any warden notification" value={filters.wardenStatus} onChange={set('wardenStatus')}
              options={[...Object.entries(NOTICE_STATUS).map(([value, meta]) => ({ value, label: meta.label })), { value: 'UNREAD', label: 'Unread' }, { value: 'ANY', label: 'Warden informed' }]} />
          )}
        </div>
      )}
      {filters.studentId && (
        <p className="text-sm text-slate-600">
          Showing one student&apos;s outpasses. <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => update({ studentId: '' })}>Show all students</button>
        </p>
      )}
      {(filters.approvedFrom || filters.approvedTo) && (
        <p className="text-sm text-slate-600">
          Approved {filters.approvedFrom === filters.approvedTo ? `on ${filters.approvedFrom}` : [filters.approvedFrom && `from ${filters.approvedFrom}`, filters.approvedTo && `to ${filters.approvedTo}`].filter(Boolean).join(' ')}.{' '}
          <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => update({ approvedFrom: '', approvedTo: '' })}>Show all dates</button>
        </p>
      )}
    </div>
  );
}
