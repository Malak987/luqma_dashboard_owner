import logo from '../../assets/brand/luqma-logo-on-light-480.png';
import { useRef } from 'react';
import { Printer } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { formatCurrency } from '../../lib/format';
import { Dialog } from '../../components/ui/Dialog';
import { Button } from '../../components/ui/Button';
import { orderLineName, searchDisplayId, type Order } from './domain/order';
import { OrderLocation } from './OrderLocation';
import './OrderInvoice.css';
import { printOrderElement } from './printOrder';

export function OrderReceipt({ order, variant = 'invoice' }: { order: Order; variant?: 'invoice' | 'ticket' }) {
  const { t, locale, dir } = useI18n();
  const ticket = variant === 'ticket';
  const storeName = locale === 'ar' ? order.storeNameAr || order.storeNameEn : order.storeNameEn || order.storeNameAr;
  return (
    <article className="order-receipt" data-layout={variant} dir={dir}>
      <header className="receipt-heading">
        <img src={logo} alt="Luqma · لقمة" width={130} />
        <div>
          <h2>{t(ticket ? 'orders.ticket' : 'orders.invoice')}</h2>
          <strong className="receipt-number">{searchDisplayId(order)}</strong>
          <p>{order.createdAt ? new Date(order.createdAt).toLocaleString(locale) : '—'}</p>
        </div>
      </header>
      <section className="receipt-parties">
        {!ticket && <div>
          <h3>{storeName || t('orders.store')}</h3>
          {order.storePhone && <p dir="ltr">{order.storePhone}</p>}
          {order.storeAddress && <p>{order.storeAddress}</p>}
        </div>}
        <div>
          <h3>{order.customerName || t('orders.unknownCustomer')}</h3>
          <p>{t('orders.phone')} · <bdi>{order.customerPhone || t('orders.unavailable')}</bdi></p>
          <p>{t('orders.deliveryAddress')} · {order.address || t('orders.unavailable')}</p>
          {order.tableName && <p>{t('orders.table')} · {order.tableName}</p>}
        </div>
      </section>
      {ticket ? (
        <ol className="ticket-items">
          {order.lines.map((line, index) => <li key={index}>
            <strong>{line.quantity} × {orderLineName(line, locale) || t('orders.unavailable')}</strong>
            {line.optionId && <p>{t('orders.option')} · <bdi>{line.optionId}</bdi></p>}
            {line.addons?.map((addon, i) => <p key={i}>+ {locale === 'ar' ? addon.nameAr || addon.nameEn : addon.nameEn || addon.nameAr}</p>)}
          </li>)}
        </ol>
      ) : (
        <table>
          <thead><tr>
            <th>{t('orders.itemsLabel')}</th><th>{t('orders.quantity')}</th>
            <th>{t('orders.unitPrice')}</th><th>{t('orders.table.total')}</th>
          </tr></thead>
          <tbody>{order.lines.map((line, index) => (
            <tr key={index}>
              <td>{orderLineName(line, locale) || t('orders.unavailable')}
                {line.optionId && <p>{t('orders.option')} · <bdi>{line.optionId}</bdi></p>}
                {line.addons?.map((addon, i) => <p key={i}>+ {locale === 'ar' ? addon.nameAr || addon.nameEn : addon.nameEn || addon.nameAr} · {formatCurrency(addon.price, locale)}</p>)}
              </td>
              <td>{line.quantity}</td>
              <td>{line.unitPrice === null ? t('orders.unknownPrice') : formatCurrency(line.unitPrice, locale)}</td>
              <td>{line.unitPrice === null ? '—' : formatCurrency(line.unitPrice * line.quantity, locale)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <dl className="receipt-totals">
        {order.subtotal !== null && <div><dt>{t('orders.subtotal')}</dt><dd>{formatCurrency(order.subtotal, locale)}</dd></div>}
        {order.deliveryFee !== null && <div><dt>{t('orders.deliveryFee')}</dt><dd>{formatCurrency(order.deliveryFee, locale)}</dd></div>}
        {order.serviceFee !== null && <div><dt>{t('orders.serviceFee')}</dt><dd>{formatCurrency(order.serviceFee, locale)}</dd></div>}
        {order.discount !== null && order.discount > 0 && <div><dt>{t('orders.discount')}</dt><dd>−{formatCurrency(order.discount, locale)}</dd></div>}
        <div className="receipt-total"><dt>{t('orders.total')}</dt><dd>{formatCurrency(order.total, locale)}</dd></div>
      </dl>
      <p>{t('orders.paymentMethod')} · {order.paymentMethod || t('orders.unavailable')}</p>
      {order.notes && <section className="receipt-notes"><h3>{t('orders.notes')}</h3><p>{order.notes}</p></section>}
      <OrderLocation order={order} />
    </article>
  );
}

export function OrderInvoice({ order, onClose }: { order: Order; onClose: () => void }) {
  const { t } = useI18n();
  const receipt = useRef<HTMLDivElement>(null);
  return (
    <Dialog open title={t('orders.invoice')} closeLabel={t('dialog.close')} onClose={onClose}
      footer={<Button icon={<Printer size={16} />} onClick={() => { if (receipt.current) printOrderElement(receipt.current, 'invoice'); }}>{t('orders.printInvoice')}</Button>}>
      <div ref={receipt}><OrderReceipt order={order} /></div>
    </Dialog>
  );
}
