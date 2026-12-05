import { Wrench } from 'lucide-react';
import { CATEGORY_ICONS } from './categoryIcons.js';

export default function CategoryIcon({ icon, className }) {
  const Icon = CATEGORY_ICONS[icon] ?? Wrench;
  return <Icon className={className} aria-hidden="true" />;
}
