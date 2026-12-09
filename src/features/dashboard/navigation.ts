import {
  Armchair,
  Bike,
  LayoutDashboard,
  Megaphone,
  Settings,
  ShoppingBag,
  Star,
  Tags,
  TicketPercent,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { TranslationKey } from '../../i18n/en';

export interface NavItem {
  to: string;
  labelKey: TranslationKey;
  icon: LucideIcon;
  end?: boolean;
  badge?: number;
}

export interface NavGroup {
  titleKey: TranslationKey;
  items: NavItem[];
}

export const navigation: NavGroup[] = [
  {
    titleKey: 'nav.section.main',
    items: [{ to: '/', labelKey: 'nav.overview', icon: LayoutDashboard, end: true }],
  },
  {
    titleKey: 'nav.section.catalog',
    items: [{ to: '/categories', labelKey: 'nav.categories', icon: Tags }],
  },
  {
    titleKey: 'nav.section.operations',
    items: [
      { to: '/orders', labelKey: 'orders.title', icon: ShoppingBag },
      { to: '/customers', labelKey: 'nav.customers', icon: Users },
      { to: '/ratings', labelKey: 'nav.ratings', icon: Star },
      { to: '/commission', labelKey: 'nav.commission', icon: Wallet },
      { to: '/advertisements', labelKey: 'nav.ads', icon: Megaphone },
      { to: '/offers', labelKey: 'nav.offers', icon: TicketPercent },
      { to: '/tables', labelKey: 'nav.tables', icon: Armchair },
      { to: '/delivery-drivers', labelKey: 'nav.deliveryDrivers', icon: Bike },
    ],
  },
  {
    titleKey: 'nav.section.account',
    items: [{ to: '/settings', labelKey: 'nav.settings', icon: Settings }],
  },
];

export function currentNavItem(pathname: string): NavItem | undefined {
  return navigation
    .flatMap((group) => group.items)
    .find((item) => (item.end ? pathname === item.to : pathname.startsWith(item.to)));
}
