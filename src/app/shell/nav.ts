import { BookA, BookOpen, Camera, TrendingUp } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

/** The four destinations. There are only ever four. */
export const NAV_ITEMS: NavItem[] = [
  { to: '/learn', label: 'Learn', icon: BookOpen },
  { to: '/lens', label: 'Lens', icon: Camera },
  { to: '/dictionary', label: 'Dictionary', icon: BookA },
  { to: '/progress', label: 'Progress', icon: TrendingUp },
];
