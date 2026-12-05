import { useState } from 'react';
import { CalendarClock, GraduationCap, Mail, Plus, RotateCcw, Trash2, UserRoundSearch, Wrench } from 'lucide-react';
import { adminApi } from '@/api/admin.api.js';
import Button from '@/components/ui/Button.jsx';
import { Card, CardBody, CardFooter, CardHeader } from '@/components/ui/Card.jsx';
import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import Select from '@/components/ui/Select.jsx';
import Switch from '@/components/ui/Switch.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import { useToast } from '@/hooks/useToast.js';
import { getErrorMessage, getFieldErrors } from '@/utils/errors.js';

/** One settings card that saves only its own group. */
function Section({ title, description, icon, build, children, footerNote }) {
  const toast = useToast();
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await adminApi.settings.update(build());
      toast.success(`${title} saved.`);
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <form onSubmit={save} noValidate>
      <Card>
        <CardHeader title={title} description={description} icon={icon} />
        <CardBody className="space-y-4">{children(errors)}</CardBody>
        <CardFooter>
          {footerNote && <p className="mr-auto text-xs text-slate-500">{footerNote}</p>}
          <Button type="submit" loading={saving}>
            Save
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

function Toggle({ label, hint, checked, onChange }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-200 px-3 py-2.5">
      <div>
        <p className="text-sm font-medium text-slate-800">{label}</p>
        {hint && <p className="text-xs text-slate-500">{hint}</p>}
      </div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

const num = (value) => (value === '' || value === null || value === undefined ? null : Number(value));
const str = (value) => (value === null || value === undefined ? '' : String(value));

function LimitRules({ rules, onChange, targets, targetKey, targetLabel }) {
  const update = (index, patch) => onChange(rules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)));
  return (
    <div className="space-y-2">
      {rules.map((rule, index) => (
        <div key={index} className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
          <Select
            aria-label={targetLabel}
            value={str(rule[targetKey])}
            onChange={(event) => update(index, { [targetKey]: event.target.value })}
            placeholder={`Choose ${targetLabel.toLowerCase()}`}
            options={targets}
          />
          {['dailyLimit', 'weeklyLimit', 'monthlyLimit'].map((key) => (
            <Input
              key={key}
              type="number"
              min={1}
              aria-label={key.replace('Limit', ' limit')}
              placeholder={key.replace('Limit', '')}
              value={str(rule[key])}
              onChange={(event) => update(index, { [key]: event.target.value })}
            />
          ))}
          <Button variant="ghost" size="sm" leftIcon={Trash2} aria-label="Remove rule" onClick={() => onChange(rules.filter((_, i) => i !== index))} />
        </div>
      ))}
      <Button variant="secondary" size="sm" leftIcon={Plus} onClick={() => onChange([...rules, { [targetKey]: '', dailyLimit: '', weeklyLimit: '', monthlyLimit: '' }])}>
        Add {targetLabel.toLowerCase()} rule
      </Button>
    </div>
  );
}

const EMAIL_EVENTS = [
  ['submitted', 'New complaint submitted', 'Admin, warden and estate manager are emailed (required by policy; keep on).'],
  ['supervisor_assigned', 'Routed to a supervisor', 'The supervisor receives the complaint.'],
  ['assigned', 'Assigned to staff', 'The staff member and student are told.'],
  ['resolved', 'Resolved', 'The student is asked to confirm.'],
  ['reopened', 'Reopened', 'The previous handlers are told.'],
  ['escalated', 'Escalated', 'The next level of management is told.'],
  ['closed', 'Closed', 'The student is told the complaint is closed.'],
];

/**
 * Workflow and policy settings: auto-close, reopen window, complaint-limit
 * monitoring, the monthly report schedule, which events send email, the
 * student lifecycle policy and staff specializations.
 */
export default function PolicySettings({ initial, hostels = [] }) {
  const [autoClose, setAutoClose] = useState({ ...initial.autoClose });
  const [reopenDays, setReopenDays] = useState(str(initial.reopenWindowDays));
  const [limits, setLimits] = useState({
    ...initial.complaintLimits,
    hostelRules: initial.complaintLimits.hostelRules ?? [],
    blockRules: initial.complaintLimits.blockRules ?? [],
  });
  const [schedule, setSchedule] = useState({ ...initial.reportSchedule });
  const [emailEvents, setEmailEvents] = useState({ ...initial.emailEvents });
  const [lifecycle, setLifecycle] = useState({ ...initial.studentLifecycle });
  const [specializations, setSpecializations] = useState((initial.staffSpecializations ?? []).join('\n'));

  const blocks = hostels.flatMap((hostel) => hostel.blocks.map((block) => ({ value: String(block.id), label: `${hostel.code ?? hostel.name} · ${block.name}` })));
  const ruleOut = (rules, key) =>
    rules
      .filter((rule) => rule[key])
      .map((rule) => ({ [key]: Number(rule[key]), dailyLimit: num(rule.dailyLimit), weeklyLimit: num(rule.weeklyLimit), monthlyLimit: num(rule.monthlyLimit) }));

  return (
    <div className="space-y-6">
      <Section
        title="Closing & reopening"
        icon={RotateCcw}
        description="After the supervisor verifies the work the complaint is Resolved; the student confirms (Verified) or reopens it."
        build={() => ({
          autoClose: { enabled: autoClose.enabled, afterVerifiedDays: Number(autoClose.afterVerifiedDays), afterResolvedDays: Number(autoClose.afterResolvedDays) },
          reopenWindowDays: Number(reopenDays),
        })}
      >
        {(errors) => (
          <>
            <Toggle label="Close complaints automatically" checked={autoClose.enabled} onChange={(enabled) => setAutoClose({ ...autoClose, enabled })} />
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Close verified after" hint="days" htmlFor="ac-verified" error={errors['autoClose.afterVerifiedDays']}>
                <Input id="ac-verified" type="number" min={0} max={90} value={str(autoClose.afterVerifiedDays)} onChange={(event) => setAutoClose({ ...autoClose, afterVerifiedDays: event.target.value })} />
              </FormField>
              <FormField label="Close unconfirmed resolved after" hint="days" htmlFor="ac-resolved" error={errors['autoClose.afterResolvedDays']}>
                <Input id="ac-resolved" type="number" min={0} max={180} value={str(autoClose.afterResolvedDays)} onChange={(event) => setAutoClose({ ...autoClose, afterResolvedDays: event.target.value })} />
              </FormField>
              <FormField label="Students may reopen within" hint="days of the fix" htmlFor="reopen-days" error={errors.reopenWindowDays}>
                <Input id="reopen-days" type="number" min={0} max={365} value={reopenDays} onChange={(event) => setReopenDays(event.target.value)} />
              </FormField>
            </div>
          </>
        )}
      </Section>

      <Section
        title="Complaint limits"
        icon={UserRoundSearch}
        description="Highlights students who raise many complaints so wardens can follow up. Monitoring only: nobody is blocked unless the restriction policy below is enabled and an admin restricts a student after review."
        footerNote="Blank limits mean no limit for that period. Emergency complaints are never restricted."
        build={() => ({
          complaintLimits: {
            monitoringEnabled: limits.monitoringEnabled,
            period: limits.period,
            dailyLimit: num(limits.dailyLimit),
            weeklyLimit: num(limits.weeklyLimit),
            monthlyLimit: num(limits.monthlyLimit),
            includeClosed: limits.includeClosed,
            countReopened: limits.countReopened,
            hostelRules: ruleOut(limits.hostelRules, 'hostelId'),
            blockRules: ruleOut(limits.blockRules, 'blockId'),
            enforcementEnabled: limits.enforcementEnabled,
          },
        })}
      >
        {(errors) => (
          <>
            <Toggle label="Monitor complaint counts" checked={limits.monitoringEnabled} onChange={(monitoringEnabled) => setLimits({ ...limits, monitoringEnabled })} />
            <div className="grid gap-4 sm:grid-cols-4">
              <FormField label="Default period" htmlFor="lim-period">
                <Select
                  id="lim-period"
                  value={limits.period}
                  onChange={(event) => setLimits({ ...limits, period: event.target.value })}
                  options={[
                    { value: 'daily', label: 'Daily' },
                    { value: 'weekly', label: 'Weekly' },
                    { value: 'monthly', label: 'Monthly' },
                  ]}
                />
              </FormField>
              {['dailyLimit', 'weeklyLimit', 'monthlyLimit'].map((key) => (
                <FormField key={key} label={`${key.replace('Limit', '')} limit`.replace(/^./, (c) => c.toUpperCase())} htmlFor={`lim-${key}`} error={errors[`complaintLimits.${key}`]}>
                  <Input id={`lim-${key}`} type="number" min={1} value={str(limits[key])} onChange={(event) => setLimits({ ...limits, [key]: event.target.value })} placeholder="No limit" />
                </FormField>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Toggle label="Count closed and resolved complaints" checked={limits.includeClosed} onChange={(includeClosed) => setLimits({ ...limits, includeClosed })} />
              <Toggle label="Count each reopen as a complaint" checked={limits.countReopened} onChange={(countReopened) => setLimits({ ...limits, countReopened })} />
            </div>
            <FormField label="Hostel-specific limits" hint="Override the defaults for a hostel (block rules take precedence).">
              <LimitRules
                rules={limits.hostelRules}
                onChange={(hostelRules) => setLimits({ ...limits, hostelRules })}
                targets={hostels.map((hostel) => ({ value: String(hostel.id), label: hostel.name }))}
                targetKey="hostelId"
                targetLabel="Hostel"
              />
            </FormField>
            <FormField label="Block-specific limits">
              <LimitRules rules={limits.blockRules} onChange={(blockRules) => setLimits({ ...limits, blockRules })} targets={blocks} targetKey="blockId" targetLabel="Block" />
            </FormField>
            <Toggle
              label="Allow admins to restrict students (approved policy)"
              hint="Off by default. When on, an admin may restrict a student who exceeded the limit, after review. Emergency complaints are always accepted."
              checked={limits.enforcementEnabled}
              onChange={(enforcementEnabled) => setLimits({ ...limits, enforcementEnabled })}
            />
          </>
        )}
      </Section>

      <Section
        title="Monthly report schedule"
        icon={CalendarClock}
        description="The previous month's report is generated once on this day and emailed to admins and report recipients. Re-running the job never creates or sends a duplicate."
        build={() => ({
          reportSchedule: { enabled: schedule.enabled, dayOfMonth: Number(schedule.dayOfMonth), hour: Number(schedule.hour), timezone: schedule.timezone.trim(), emailEnabled: schedule.emailEnabled },
        })}
      >
        {(errors) => (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Toggle label="Generate automatically" checked={schedule.enabled} onChange={(enabled) => setSchedule({ ...schedule, enabled })} />
              <Toggle label="Email when generated" checked={schedule.emailEnabled} onChange={(emailEnabled) => setSchedule({ ...schedule, emailEnabled })} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Day of month" hint="1–28" htmlFor="rs-day" error={errors['reportSchedule.dayOfMonth']}>
                <Input id="rs-day" type="number" min={1} max={28} value={str(schedule.dayOfMonth)} onChange={(event) => setSchedule({ ...schedule, dayOfMonth: event.target.value })} />
              </FormField>
              <FormField label="Not before hour" hint="0–23, local time" htmlFor="rs-hour" error={errors['reportSchedule.hour']}>
                <Input id="rs-hour" type="number" min={0} max={23} value={str(schedule.hour)} onChange={(event) => setSchedule({ ...schedule, hour: event.target.value })} />
              </FormField>
              <FormField label="Timezone" htmlFor="rs-tz" error={errors['reportSchedule.timezone']}>
                <Input id="rs-tz" value={schedule.timezone} onChange={(event) => setSchedule({ ...schedule, timezone: event.target.value })} placeholder="Asia/Kolkata" />
              </FormField>
            </div>
          </>
        )}
      </Section>

      <Section
        title="Email notifications"
        icon={Mail}
        description="Choose which complaint events also send an email. In-app notifications are always created."
        build={() => ({ emailEvents })}
      >
        {() => (
          <div className="grid gap-3 sm:grid-cols-2">
            {EMAIL_EVENTS.map(([key, label, hint]) => (
              <Toggle key={key} label={label} hint={hint} checked={Boolean(emailEvents[key])} onChange={(value) => setEmailEvents({ ...emailEvents, [key]: value })} />
            ))}
          </div>
        )}
      </Section>

      <Section
        title="Student lifecycle"
        icon={GraduationCap}
        description="Admins are alerted before a student's expected graduation date. Automatic deactivation stays off unless your institution approves it."
        build={() => ({
          studentLifecycle: {
            graduationAlertDays: Number(lifecycle.graduationAlertDays),
            autoDeactivateAfterGraduation: lifecycle.autoDeactivateAfterGraduation,
            autoDeactivateGraceDays: Number(lifecycle.autoDeactivateGraceDays),
          },
        })}
      >
        {(errors) => (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Alert admins this many days before graduation" htmlFor="sl-alert" error={errors['studentLifecycle.graduationAlertDays']}>
                <Input id="sl-alert" type="number" min={0} max={365} value={str(lifecycle.graduationAlertDays)} onChange={(event) => setLifecycle({ ...lifecycle, graduationAlertDays: event.target.value })} />
              </FormField>
              <FormField label="Grace period after graduation" hint="days, before automatic deactivation" htmlFor="sl-grace" error={errors['studentLifecycle.autoDeactivateGraceDays']}>
                <Input id="sl-grace" type="number" min={0} max={365} value={str(lifecycle.autoDeactivateGraceDays)} onChange={(event) => setLifecycle({ ...lifecycle, autoDeactivateGraceDays: event.target.value })} />
              </FormField>
            </div>
            <Toggle
              label="Deactivate graduated students automatically"
              hint="Only enable with an approved institutional policy. Records and complaint history are always kept."
              checked={lifecycle.autoDeactivateAfterGraduation}
              onChange={(autoDeactivateAfterGraduation) => setLifecycle({ ...lifecycle, autoDeactivateAfterGraduation })}
            />
          </>
        )}
      </Section>

      <Section
        title="Staff specializations"
        icon={Wrench}
        description="Offered when adding maintenance staff. One per line."
        build={() => ({ staffSpecializations: specializations.split('\n').map((line) => line.trim()).filter(Boolean) })}
      >
        {(errors) => (
          <FormField htmlFor="specializations" error={errors.staffSpecializations}>
            <Textarea id="specializations" rows={6} value={specializations} onChange={(event) => setSpecializations(event.target.value)} />
          </FormField>
        )}
      </Section>
    </div>
  );
}
