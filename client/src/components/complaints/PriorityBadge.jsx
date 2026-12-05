import Badge from '@/components/ui/Badge.jsx';
import { PRIORITY } from '@/constants/complaints.js';

export default function PriorityBadge({ priority, size }) {
  const meta = PRIORITY[priority] ?? { label: priority ?? 'Unknown', tone: 'gray' };
  const isEmergency = priority === 'emergency';
  return (
    <Badge tone={meta.tone} size={size} dot={isEmergency} pulse={isEmergency} className={isEmergency ? 'font-semibold' : undefined}>
      {meta.label}
    </Badge>
  );
}
