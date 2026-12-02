import { Clock3, Printer, Receipt, ArrowUpRight } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { formatCurrency, formatRelativeMinutes } from '../../lib/format';
import { orderStatusMeta } from '../../lib/status';
import { Badge, StatusBadge } from '../../components/ui/Primitives';
import { Button } from '../../components/ui/Button';
import { searchDisplayId, orderMinutesAgo, type Order } from './domain/order';
import styles from './OrdersPage.module.css';

export function OrderCard({ order, onOpen, onInvoice, onPrint }: {
  order: Order;
  onOpen: () => void;
  onInvoice: () => void;
  onPrint: () => void;
}) {
  const { t, locale } = useI18n();
  const minutes = orderMinutesAgo(order);
  const attention = order.status === 'pending' || order.status === 'ready';
  const typeKey = { delivery: 'orders.typeDelivery', pickup: 'orders.typePickup', dine_in: 'orders.typeDineIn' } as const;
  return (
    <article className={styles.orderCard} data-attention={attention || undefined}>
      <button type="button" className={styles.cardMain} onClick={onOpen}>
        <span className={styles.cardHeader}>
          <span className={styles.reference}>{searchDisplayId(order)}</span>
          <StatusBadge meta={orderStatusMeta[order.status]} />
        </span>
        <strong className={styles.cardCustomer}>{order.customerName || t('orders.unknownCustomer')}</strong>
        <span className={styles.cardMeta}>
          <span>{t(typeKey[order.orderType])}</span>
          <span title={order.createdAt ? new Date(order.createdAt).toLocaleString(locale) : undefined}><Clock3 size={13} /> {minutes === null ? '—' : formatRelativeMinutes(minutes, locale)}</span>
        </span>
        <span className={styles.cardFooter}>
          <strong className={styles.cardTotal}>{formatCurrency(order.total, locale)}</strong>
          <ArrowUpRight size={18} aria-hidden="true" />
        </span>
      </button>
      {attention && <div className={styles.attention}><Badge tone={order.status === 'pending' ? 'primary' : 'accent'}>{t(order.status === 'pending' ? 'orders.newOrder' : 'orders.needsAction')}</Badge></div>}
      <div className={styles.cardActions}>
        <Button variant="secondary" size="sm" icon={<Receipt size={15} />} onClick={onInvoice}>{t('orders.invoice')}</Button>
        <Button variant="secondary" size="sm" icon={<Printer size={15} />} onClick={onPrint}>{t('orders.print')}</Button>
      </div>
    </article>
  );
}
