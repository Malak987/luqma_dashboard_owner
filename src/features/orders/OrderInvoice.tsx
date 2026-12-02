import logo from '../../assets/brand/luqma-logo-on-light-480.png';
import { useRef } from 'react';
import { Printer } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { formatCurrency } from '../../lib/format';
import { Dialog } from '../../components/ui/Dialog';
import { Button } from '../../components/ui/Button';
import { searchDisplayId, type Order } from './domain/order';
import './OrderInvoice.css';
import { printOrderElement } from './printOrder';

export function OrderReceipt({ order }: { order: Order }) {
  const { t, locale, dir } = useI18n();
  return (
    <article className="order-receipt" dir={dir}>
      <img src={logo} alt="Luqma · لقمة" style={{ width: 150 }} />
      <h2>{t('orders.invoice')} {searchDisplayId(order)}</h2>
      <p>{order.createdAt ? new Date(order.createdAt).toLocaleString(locale) : '—'}</p>
      <p>{t('orders.table.customer')}: {order.customerName || t('orders.unknownCustomer')}</p>
      <p>{t('orders.missingCustomer')}</p>
      {order.tableName && <p>{t('orders.table')}: {order.tableName}</p>}
      <table>
        <thead><tr><th>{t('orders.itemsLabel')}</th><th>{t('orders.table.items')}</th><th>{t('orders.table.total')}</th></tr></thead>
        <tbody>{order.lines.map((line, index) => (
          <tr key={index}>
            <td>{line.name}
              {line.optionId && <p>{t('orders.option')}: {line.optionId}</p>}
              {line.addons?.map((addon, i) => <p key={i}>{locale === 'ar' ? addon.nameAr || addon.nameEn : addon.nameEn || addon.nameAr} — {formatCurrency(addon.price, locale)}</p>)}
            </td>
            <td>{line.quantity}</td>
            <td>{line.unitPrice === null ? t('orders.unknownPrice') : formatCurrency(line.unitPrice * line.quantity, locale)}</td>
          </tr>
        ))}</tbody>
      </table>
      {order.subtotal !== null && <p>{t('orders.subtotal')}: {formatCurrency(order.subtotal, locale)}</p>}
      {order.deliveryFee !== null && <p>{t('orders.deliveryFee')}: {formatCurrency(order.deliveryFee, locale)}</p>}
      <h2>{t('orders.total')}: {formatCurrency(order.total, locale)}</h2>
      {order.paymentMethod && <p>{t('orders.paymentMethod')}: {order.paymentMethod}</p>}
      {order.address && <p>{t('orders.deliveryAddress')}: {order.address}</p>}
      {order.notes && <p>{t('orders.notes')}: {order.notes}</p>}
      <p>{t('orders.missingLocation')}</p>
    </article>
  );
}

export function OrderInvoice({ order, onClose }: { order: Order; onClose: () => void }) {
  const { t } = useI18n();
  const receipt = useRef<HTMLDivElement>(null);
  return (
    <Dialog open title={t('orders.invoice')} closeLabel={t('dialog.close')} onClose={onClose}
      footer={<Button icon={<Printer size={16} />} onClick={() => { if (receipt.current) printOrderElement(receipt.current); }}>{t('orders.printInvoice')}</Button>}>
      <div ref={receipt}><OrderReceipt order={order} /></div>
    </Dialog>
  );
}
