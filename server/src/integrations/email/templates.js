import { env } from '../../config/env.js';
import { formatInstitutionDateTime } from '../../utils/time.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const PRIORITY_COLOURS = { emergency: '#dc2626', high: '#ea580c', medium: '#0284c7', low: '#64748b' };
const PRIORITY_LABELS = { emergency: 'Emergency', high: 'High', medium: 'Medium', low: 'Low' };

/** Simple, email-client-safe layout (inline styles, single column). */
function layout({ heading, intro, rows = [], note, buttonLabel, url }) {
  const rowHtml = rows
    .map(
      ([label, value]) => `
        <tr>
          <td style="padding:6px 0;color:#64748b;font-size:13px;width:110px;vertical-align:top">${escapeHtml(label)}</td>
          <td style="padding:6px 0;color:#0f172a;font-size:14px;font-weight:600">${value}</td>
        </tr>`,
    )
    .join('');
  return `<!doctype html>
<html><body style="margin:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0">
        <tr><td style="padding:24px 28px 0">
          <p style="margin:0;font-size:13px;font-weight:700;color:#3538cd">DSU Help Desk · Dhanalakshmi Srinivasan University</p>
          <h1 style="margin:12px 0 6px;font-size:20px;line-height:1.3;color:#0f172a">${escapeHtml(heading)}</h1>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#475569">${escapeHtml(intro)}</p>
        </td></tr>
        ${rows.length ? `<tr><td style="padding:0 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;padding:8px 0">${rowHtml}</table></td></tr>` : ''}
        ${note ? `<tr><td style="padding:16px 28px 0"><p style="margin:0;padding:12px 14px;background:#f8fafc;border-radius:10px;font-size:14px;line-height:1.5;color:#334155">${escapeHtml(note)}</p></td></tr>` : ''}
        ${url ? `<tr><td style="padding:22px 28px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#444ce7;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 18px;border-radius:10px">${escapeHtml(buttonLabel)}</a></td></tr>` : ''}
        <tr><td style="padding:24px 28px 26px"><p style="margin:0;font-size:12px;line-height:1.5;color:#94a3b8">You're receiving this because of your role in the hostel help desk. Sign in to see all updates.</p></td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/**
 * Turn an in-app notification (plus its stored data) into an email.
 * @param {{ type: string, title: string, message: string, link?: string, data: object, full_name: string, destination: string }} row
 */
export function renderNotificationEmail(row) {
  const url = row.link ? `${env.appPublicUrl}${row.link}` : env.appPublicUrl;
  const data = row.data ?? {};

  if (row.type === 'complaint.assigned_to_you' || row.type === 'complaint.reassigned_to_you') {
    const priority = PRIORITY_LABELS[data.priority] ?? data.priority;
    const subject = `New complaint assigned: ${data.ticketId} · ${data.title} (${priority})`;
    const lines = [
      `Hi ${row.full_name},`,
      '',
      `${data.assignedBy ?? 'The hostel office'} has assigned you a maintenance complaint.`,
      '',
      `Ticket:    ${data.ticketId}`,
      `Problem:   ${data.title}${data.category ? ` (${data.category})` : ''}`,
      `Priority:  ${priority}`,
      `Location:  ${data.location}`,
      data.studentName ? `Student:   ${data.studentName}` : null,
      data.description ? `Details:   ${data.description}` : null,
      data.note ? `Note from the hostel office: ${data.note}` : null,
      '',
      `Open the complaint to accept it and start work: ${url}`,
    ].filter((line) => line !== null);
    return {
      to: row.destination,
      subject,
      text: lines.join('\n'),
      html: layout({
        heading: `New complaint assigned to you`,
        intro: `Hi ${row.full_name}, ${data.assignedBy ?? 'the hostel office'} has assigned you a maintenance complaint.`,
        rows: [
          ['Ticket', `<span style="font-family:Menlo,Consolas,monospace">${escapeHtml(data.ticketId)}</span>`],
          ['Problem', escapeHtml(`${data.title}${data.category ? ` · ${data.category}` : ''}`)],
          ['Priority', `<span style="color:${PRIORITY_COLOURS[data.priority] ?? '#0f172a'}">${escapeHtml(priority)}</span>`],
          ['Location', escapeHtml(data.location)],
          ...(data.studentName ? [['Student', escapeHtml(data.studentName)]] : []),
          ...(data.description ? [['Details', `<span style="font-weight:400">${escapeHtml(data.description)}</span>`]] : []),
        ],
        note: data.note ? `Note from the hostel office: ${data.note}` : null,
        buttonLabel: 'Open complaint',
        url,
      }),
    };
  }

  if (SUBMISSION_TYPES.has(row.type)) return renderSubmissionEmail(row, data, url);

  // Generic notification email.
  return {
    to: row.destination,
    subject: row.title,
    text: `Hi ${row.full_name},\n\n${row.message}\n\nOpen: ${url}`,
    html: layout({ heading: row.title, intro: row.message, buttonLabel: 'Open DSU Help Desk', url }),
  };
}

const SUBMISSION_TYPES = new Set(['complaint.new', 'complaint.high_priority', 'complaint.emergency']);

/**
 * "New Hostel Complaint" email to the Admin / Hostel Coordinator, Warden(s),
 * Estate Manager(s) and the routed Supervisor. Subject and body follow the
 * institution's agreed format.
 */
function renderSubmissionEmail(row, data, url) {
  const priority = PRIORITY_LABELS[data.priority] ?? data.priority ?? '';
  const submittedOn = data.submittedAt ? formatInstitutionDateTime(data.submittedAt) : '';
  const category = data.category ?? 'Complaint';
  const subject = `New Hostel Complaint | ${data.ticketId} | ${category}`;
  const details = [
    ['Complaint Token', data.ticketId],
    ['Student Name', data.studentName],
    ['Registration Number', data.registerNumber],
    ['Hostel', data.hostel],
    ['Block', data.block],
    ['Room Number', data.roomNumber],
    ['Category', category],
    ...(data.stateClassification ? [['State/Menu Section', data.stateClassification]] : []),
    ...(data.title ? [['Subcategory', data.title]] : []),
    ['Priority', priority],
    ['Submitted On', submittedOn],
  ];
  const text = [
    'Dear Sir/Madam,',
    '',
    'A new hostel complaint has been registered.',
    '',
    ...details.map(([label, value]) => `${label}: ${value ?? ''}`),
    '',
    'Complaint Description:',
    data.description || data.title || '-',
    '',
    'Please review the complaint through the Hostel Help Desk portal.',
    url,
    '',
    'Regards,',
    'Hostel Help Desk System',
  ].join('\n');
  return {
    to: row.destination,
    subject,
    text,
    html: layout({
      heading: 'A new hostel complaint has been registered',
      intro: 'Dear Sir/Madam, please review the complaint through the Hostel Help Desk portal.',
      rows: [
        ...details.map(([label, value]) => [
          label,
          label === 'Complaint Token'
            ? `<span style="font-family:Menlo,Consolas,monospace">${escapeHtml(value)}</span>`
            : label === 'Priority'
              ? `<span style="color:${PRIORITY_COLOURS[data.priority] ?? '#0f172a'}">${escapeHtml(value)}</span>`
              : escapeHtml(value),
        ]),
        ['Description', `<span style="font-weight:400">${escapeHtml(data.description || data.title || '-')}</span>`],
      ],
      note: 'Regards, Hostel Help Desk System',
      buttonLabel: 'Review complaint',
      url,
    }),
  };
}
