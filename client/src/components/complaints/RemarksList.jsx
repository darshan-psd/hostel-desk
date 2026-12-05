import { EyeOff, MessageSquare, Star } from 'lucide-react';
import Avatar from '@/components/ui/Avatar.jsx';
import Badge from '@/components/ui/Badge.jsx';
import { REMARK_VISIBILITY, ROLE_LABELS } from '@/constants/complaints.js';
import { formatDateTime, formatRelative } from '@/utils/format.js';

/** Remarks from the hostel office and maintenance staff (already filtered by the API for the viewer). */
export default function RemarksList({ remarks, showVisibility = false, emptyText = 'No remarks yet.' }) {
  if (!remarks.length) {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-500">
        <MessageSquare className="size-4" aria-hidden="true" />
        {emptyText}
      </p>
    );
  }
  return (
    <ul className="space-y-4">
      {remarks.map((remark) => (
        <li key={remark.id} className="flex gap-3">
          <Avatar name={remark.author.name ?? ROLE_LABELS[remark.author.role]} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="text-sm font-semibold text-slate-900">{remark.author.name ?? ROLE_LABELS[remark.author.role]}</p>
              <span className="text-xs text-slate-500">{ROLE_LABELS[remark.author.role]}</span>
              {remark.isImportant && (
                <Badge tone="amber" size="sm">
                  <Star className="size-3" aria-hidden="true" /> Important
                </Badge>
              )}
              {showVisibility && remark.visibility !== 'all' && (
                <Badge tone="gray" size="sm">
                  <EyeOff className="size-3" aria-hidden="true" /> {REMARK_VISIBILITY[remark.visibility]?.label}
                </Badge>
              )}
              <time className="ml-auto text-xs text-slate-400" dateTime={remark.createdAt} title={formatDateTime(remark.createdAt)}>
                {formatRelative(remark.createdAt)}
              </time>
            </div>
            <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-700">{remark.body}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
