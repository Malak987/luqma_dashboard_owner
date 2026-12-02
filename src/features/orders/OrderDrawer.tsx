import { useEffect, useRef, useState } from 'react';
import { Printer, Receipt, Check, Clock3, CreditCard, MapPin, NotebookPen, User, UtensilsCrossed } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { localeTag } from '../../i18n/locale';
import { formatCurrency, formatRelativeMinutes } from '../../lib/format';
import { orderStatusMeta } from '../../lib/status';
import { Dialog } from '../../components/ui/Dialog';
import { Button } from '../../components/ui/Button';
import { Badge, StatusBadge } from '../../components/ui/Primitives';
import { Select } from '../../components/ui/Field';
import { orderLineName, searchDisplayId, orderMinutesAgo, type Order } from './domain/order';
import {
  allowedOwnerStatuses,
  canUpdateOrderStatus,
  getNextOrderStatus,
  getOrderTimelineProgress,
  type OrderStatus,
} from './domain/orderStatus';
import { OrderInvoice, OrderReceipt } from './OrderInvoice';
import { printOrderElement } from './printOrder';
import { OrderLocation } from './OrderLocation';
import styles from './OrderDrawer.module.css';

interface OrderDrawerProps {
  order: Order | null;
  updating?: boolean;
  previewMinutesAgo?: number;
  onClose: () => void;
  onUpdateStatus?: (id: string, status: OrderStatus) => Promise<boolean>;
}

const TIMELINE_STEP_LABEL_KEY: Record<OrderStatus, 'orders.placed' | 'status.confirmed' | 'status.preparing' | 'status.ready' | 'status.on_the_way' | 'status.delivered' | 'status.cancelled'> = {
  pending: 'orders.placed',
  confirmed: 'status.confirmed',
  preparing: 'status.preparing',
  ready: 'status.ready',
  on_the_way: 'status.on_the_way',
  delivered: 'status.delivered',
  cancelled: 'status.cancelled',
};

const ORDER_TYPE_LABEL_KEY: Record<Order['orderType'], 'orders.typeDelivery' | 'orders.typePickup' | 'orders.typeDineIn'> = {
  delivery: 'orders.typeDelivery',
  pickup: 'orders.typePickup',
  dine_in: 'orders.typeDineIn',
};

const ORDER_TYPE_TONE: Record<Order['orderType'], 'primary' | 'accent' | 'info'> = {
  delivery: 'primary',
  pickup: 'accent',
  dine_in: 'info',
};

export function OrderDrawer({ order, updating = false, previewMinutesAgo, onClose, onUpdateStatus }: OrderDrawerProps) {
  const { t, locale } = useI18n();
  const receipt = useRef<HTMLDivElement>(null);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState<OrderStatus>('pending');

  const orderId = order?.id;
  const orderStatus = order?.status;

  useEffect(() => {
    setSelectedStatus(orderStatus ?? 'pending');
  }, [orderId, orderStatus]);

  useEffect(() => { setInvoiceOpen(false); }, [orderId]);

  if (!order) {
    return null;
  }

  const minutesAgo = previewMinutesAgo ?? orderMinutesAgo(order);
  const createdLabel = order.createdAt && Number.isFinite(Date.parse(order.createdAt))
    ? new Intl.DateTimeFormat(localeTag(locale), {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(order.createdAt))
    : null;
  const nextStatus = getNextOrderStatus(order.status, order.orderType);
  const canUpdate = canUpdateOrderStatus(order.status);
  const completed = order.status === 'cancelled' ? 0 : getOrderTimelineProgress(order.status, order.orderType);

  const steps =
    order.orderType === 'delivery'
        ? (['pending', 'confirmed', 'preparing', 'ready', 'on_the_way', 'delivered', 'cancelled'] as const)
        : (['pending', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled'] as const);

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('orders.drawerTitle')}
      description={t('orders.drawerSubtitle')}
      closeLabel={t('dialog.close')}
      placement="end"
      size="md"
      footer={
        onUpdateStatus && nextStatus ? (
          <Button
            size="sm"
            loading={updating}
            icon={<Check size={14} strokeWidth={2} aria-hidden="true" />}
            onClick={() => void onUpdateStatus(order.id, nextStatus)}
          >
            {t('orders.advanceTo', { status: t(orderStatusMeta[nextStatus].labelKey) })}
          </Button>
        ) : undefined
      }
    >
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <Button icon={<Printer size={16} />} onClick={() => { if (receipt.current) printOrderElement(receipt.current, 'ticket'); }}>{t('orders.print')}</Button>
        <Button variant="secondary" icon={<Receipt size={16} />} onClick={() => setInvoiceOpen(true)}>{t('orders.invoice')}</Button>
      </div>
      <div hidden ref={receipt}><OrderReceipt order={order} variant="ticket" /></div>
      {invoiceOpen && <OrderInvoice order={order} onClose={() => setInvoiceOpen(false)} />}
      <section className={styles.customerInformation}>
        <strong>{order.customerName || t('orders.unknownCustomer')}</strong>
        <p>{t('orders.phone')} · <bdi>{order.customerPhone || t('orders.unavailable')}</bdi></p>
        <p>{t('orders.deliveryAddress')} · {order.address || t('orders.unavailable')}</p>
      </section>
      {order.commissionAmount != null && <p>{t('orders.commission')}: {formatCurrency(order.commissionAmount, locale)}</p>}
      {order.tableName && <p>{t('orders.table')}: {order.tableName}</p>}
      {order.status === 'ready' && order.orderType === 'delivery' && <p>{t('orders.driverGap')}</p>}
      <div className={styles.orderHead}>
        <div>
          <p className={styles.orderId}>
            <span className={styles.orderIdLabel}>{t('orders.orderId')}</span>
            <span className="force-ltr">{searchDisplayId(order)}</span>
          </p>
          <p className={styles.orderTime}>
            <Clock3 size={12} strokeWidth={1.8} aria-hidden="true" />
            {minutesAgo !== null
              ? formatRelativeMinutes(minutesAgo, locale)
              : (createdLabel ?? '—')}
          </p>
          {createdLabel && minutesAgo !== null && (
            <p className={styles.orderTime}>{createdLabel}</p>
          )}
        </div>
        <div className={styles.headBadges}>
          <Badge tone={ORDER_TYPE_TONE[order.orderType]}>
            {t(ORDER_TYPE_LABEL_KEY[order.orderType])}
          </Badge>
          <StatusBadge meta={orderStatusMeta[order.status]} />
        </div>
      </div>

      <div className={styles.parties}>
        <div className={styles.party}>
          <span className={styles.partyIcon} aria-hidden="true">
            <User size={15} strokeWidth={1.8} />
          </span>
          <span>
            <span className={styles.partyLabel}>{t('orders.customerDetails')}</span>
            <span className={styles.partyName}>
              {order.customerName || t('orders.unknownCustomer')}
            </span>
          </span>
        </div>
        <div className={styles.party}>
          <span className={styles.partyIcon} aria-hidden="true">
            <UtensilsCrossed size={15} strokeWidth={1.8} />
          </span>
          <span>
            <span className={styles.partyLabel}>{t('orders.orderType')}</span>
            <span className={styles.partyName}>
              {t(ORDER_TYPE_LABEL_KEY[order.orderType])}
            </span>
          </span>
        </div>
      </div>

      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>{t('orders.timeline')}</h3><p>{t('orders.timelineNote')}</p>
        <ol className={styles.timeline}>
          {steps.map((step, index) => {
            const done = index < completed;
            const isLast = index === steps.length - 1;
            return (
              <li
                key={step}
                className={styles.timelineItem}
                data-done={done || undefined}
                data-current={step === order.status || undefined}
              >
                <span className={styles.timelineMarker} aria-hidden="true">
                  {done ? (
                    <Check size={10} strokeWidth={3} />
                  ) : (
                    <span className={styles.timelineDot} />
                  )}
                </span>
                {!isLast && <span className={styles.timelineLine} aria-hidden="true" />}
                <span className={styles.timelineCopy}>
                  <span className={styles.timelineLabel}>
                    {t(TIMELINE_STEP_LABEL_KEY[step])}
                  </span>
                  {index === 0 && createdLabel && (
                    <span className={styles.timelineTime}>{createdLabel}</span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      {order.lines.length > 0 && (
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>{t('orders.itemsLabel')}</h3>
          <ul className={styles.itemList}>
            {order.lines.map((line, index) => (
              <li className={styles.item} key={`${line.name}-${index}`}>
                <span className={styles.itemQty}>{line.quantity}×</span>
                <span className={styles.itemName} dir="auto">
                  {orderLineName(line, locale) || '—'}
                </span>
                <span className={styles.itemPrice}>
                  {line.unitPrice === null ? t('orders.unknownPrice') : formatCurrency(line.quantity * line.unitPrice, locale)}
                </span>
                {line.addons?.map((addon, i) => <span key={i}>{locale === 'ar' ? addon.nameAr || addon.nameEn : addon.nameEn || addon.nameAr} — {formatCurrency(addon.price, locale)}</span>)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(order.address || order.paymentMethod || order.notes) && (
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>{t('orders.customerDetails')}</h3>
          <div className={styles.detailsGrid}>
            {order.address && (
              <div className={styles.detailRow}>
                <MapPin size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>
                  <span className={styles.detailLabel}>{t('orders.deliveryAddress')}</span>
                  <span className={styles.detailValue} dir="auto">
                    {order.address}
                  </span>
                </span>
              </div>
            )}
            {order.paymentMethod && (
              <div className={styles.detailRow}>
                <CreditCard size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>
                  <span className={styles.detailLabel}>{t('orders.paymentMethod')}</span>
                  <span className={styles.detailValue} dir="auto">
                    {order.paymentMethod}
                  </span>
                </span>
              </div>
            )}
            {order.notes && (
              <div className={styles.detailRow}>
                <NotebookPen size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>
                  <span className={styles.detailLabel}>{t('orders.notes')}</span>
                  <span className={styles.detailValue} dir="auto">
                    {order.notes}
                  </span>
                </span>
              </div>
            )}
          </div>
        </section>
      )}

      <OrderLocation order={order} />
      <section className={styles.summary}>
        <h3 className={styles.sectionTitle}>{t('orders.summary')}</h3>
        <dl className={styles.summaryList}>
          {order.subtotal !== null && (
            <div>
              <dt>{t('orders.subtotal')}</dt>
              <dd>{formatCurrency(order.subtotal, locale)}</dd>
            </div>
          )}
          {order.deliveryFee !== null && (
            <div>
              <dt>{t('orders.deliveryFee')}</dt>
              <dd>{formatCurrency(order.deliveryFee, locale)}</dd>
            </div>
          )}
          {order.serviceFee !== null && (
            <div>
              <dt>{t('orders.serviceFee')}</dt>
              <dd>{formatCurrency(order.serviceFee, locale)}</dd>
            </div>
          )}
          {order.discount !== null && order.discount > 0 && (
            <div className={styles.discount}>
              <dt>{t('orders.discount')}</dt>
              <dd>−{formatCurrency(order.discount, locale)}</dd>
            </div>
          )}
          <div className={styles.totalRow}>
            <dt>{t('orders.total')}</dt>
            <dd>{formatCurrency(order.total, locale)}</dd>
          </div>
        </dl>
      </section>

      {onUpdateStatus && canUpdate && (
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>{t('orders.updateStatusTitle')}</h3>
          <div className={styles.statusActions}>
            <Select
              label={t('orders.updateStatusLabel')}
              hideLabel
              value={selectedStatus}
              disabled={updating}
              onChange={(event) => setSelectedStatus(event.target.value as OrderStatus)}
              options={[order.status, ...allowedOwnerStatuses(order.status, order.orderType)].map((status) => ({
                value: status,
                label: t(orderStatusMeta[status].labelKey),
              }))}
              containerClassName={styles.statusSelect}
            />
            <Button
              variant="secondary"
              size="sm"
              loading={updating}
              disabled={selectedStatus === order.status}
              onClick={() => void onUpdateStatus(order.id, selectedStatus)}
            >
              {t('orders.applyStatus')}
            </Button>
          </div>
        </section>
      )}
    </Dialog>
  );
}
