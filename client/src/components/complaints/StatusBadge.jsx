import Badge from '@/components/ui/Badge.jsx';
import { COMPLAINT_STATUS } from '@/constants/complaints.js';

export default function StatusBadge({ status, size }) {
  const meta = COMPLAINT_STATUS[status] ?? { label: status ?? 'Unknown', tone: 'gray' };
  return (
    <Badge tone={meta.tone} size={size} dot>
      {meta.label}
    </Badge>
  );
}
