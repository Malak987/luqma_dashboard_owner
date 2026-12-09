import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { mapOrder } from '../features/orders/api/order.api';
import { ORDER_PAYMENT_LABEL_KEY, orderPaymentKind } from '../features/orders/domain/order';
import { OrderReceipt } from '../features/orders/OrderInvoice';
import { I18nContext } from '../i18n/context';
import { en } from '../i18n/en';

const dto = {
  id: '11af08ba-0a33-485c-8c37-2bf190c6ad03',
  userId: 'b7e4c1a9-2d6f-4b8e-9a30-6c5f1d3e7b44',
  orderType: 2,
  status: 3,
  subTotal: 50,
  deliveryFee: 10,
  totalAmount: 60,
  createdDateTime: '2026-12-02T00:51:37Z',
  items: [{
    nameAr: 'وجبة',
    quantity: 1,
    addons: [{ nameAr: 'أرز', nameEn: 'Rice', price: 30 }],
  }],
};

it('maps the measured OrderDto without inventing item prices or customer details', () => {
  const order = mapOrder(dto);
  expect(order.orderType).toBe('delivery');
  expect(order.lines[0].unitPrice).toBeNull();
  expect(order.lines[0].addons).toEqual(dto.items[0].addons);
  expect(order.total).toBe(60);
  expect(order.createdAt).toBe('2026-12-02T00:51:37.000Z');
  expect(order.customerName).toBe('');
});

it('renders invoice totals, addons and the missing-location message with escaped notes', () => {
  const order = mapOrder({ ...dto, notes: '<script>injected</script>' });
  const markup = renderToStaticMarkup(
    <I18nContext.Provider value={{
      locale: 'en', dir: 'ltr', t: (key) => en[key],
      setLocale: () => undefined, toggleLocale: () => undefined,
    }}>
      <OrderReceipt order={order} />
    </I18nContext.Provider>,
  );
  expect(markup).toContain('Rice');
  expect(markup).toContain(en['orders.missingLocation']);
  expect(markup).toContain(en['orders.unknownPrice']);
  expect(markup).toContain('Luqma');
  expect(markup).toContain('&lt;script&gt;');
  expect(markup).not.toContain('<script>');
  expect(markup).not.toContain('maps.google');
});

it('normalizes payment method variants and treats missing methods as unknown', () => {
  expect(orderPaymentKind('instaPay')).toBe('instaPay');
  expect(orderPaymentKind('Insta Pay')).toBe('instaPay');
  expect(orderPaymentKind('cash')).toBe('cash');
  expect(orderPaymentKind('cash_on_delivery')).toBe('cash');
  expect(orderPaymentKind('wallet')).toBe('wallet');
  expect(orderPaymentKind(null)).toBe('unknown');
  // The API sometimes sends the numeric PaymentMethod enum instead of a name:
  // 0 = cash, 1 = InstaPay. It must never reach the invoice as a bare number.
  expect(orderPaymentKind(0)).toBe('cash');
  expect(orderPaymentKind(1)).toBe('instaPay');
  expect(orderPaymentKind('0')).toBe('cash');
  expect(orderPaymentKind('1')).toBe('instaPay');
});

it('prints the payment method name on the invoice, never the raw enum number', () => {
  const render = (paymentMethod: string | number | null) => renderToStaticMarkup(
    <I18nContext.Provider value={{
      locale: 'en', dir: 'ltr', t: (key) => en[key],
      setLocale: () => undefined, toggleLocale: () => undefined,
    }}>
      <OrderReceipt order={{ ...mapOrder(dto), paymentMethod: String(paymentMethod) }} />
    </I18nContext.Provider>,
  );
  // dto has no paymentMethod → the invoice says it is not specified.
  expect(renderToStaticMarkup(
    <I18nContext.Provider value={{
      locale: 'en', dir: 'ltr', t: (key) => en[key],
      setLocale: () => undefined, toggleLocale: () => undefined,
    }}>
      <OrderReceipt order={mapOrder(dto)} />
    </I18nContext.Provider>,
  )).toContain(en[ORDER_PAYMENT_LABEL_KEY.unknown]);
  expect(render('1')).toContain(en[ORDER_PAYMENT_LABEL_KEY.instaPay]);
  expect(render('1')).not.toMatch(/طريقة الدفع · 1|Payment method · 1/);
  expect(render('0')).toContain(en[ORDER_PAYMENT_LABEL_KEY.cash]);
  expect(render('0')).not.toMatch(/Payment method · 0/);
  expect(render('cash')).toContain(en[ORDER_PAYMENT_LABEL_KEY.cash]);
});

it('prints the InstaPay paid / not-paid marker on the invoice', () => {
  const render = (paymentStatus: string | null) => renderToStaticMarkup(
    <I18nContext.Provider value={{
      locale: 'en', dir: 'ltr', t: (key) => en[key],
      setLocale: () => undefined, toggleLocale: () => undefined,
    }}>
      <OrderReceipt order={{
        ...mapOrder(dto),
        paymentMethod: 'instaPay',
        paymentStatus,
      }} />
    </I18nContext.Provider>,
  );
  expect(render('paid')).toContain(en['orders.paid']);
  expect(render('paid')).not.toContain(en['orders.notPaid']);
  expect(render('pending')).toContain(en['orders.notPaid']);
  expect(render(null)).not.toContain(en['orders.paid']);
  expect(render(null)).not.toContain(en['orders.notPaid']);
});

it('maps InstaPay payment details when the order response uses the nested contract', () => {
  const order = mapOrder({ ...dto, instaPayPayment: { storeId: 'store', status: 'pending' } });
  expect(order.paymentMethod).toBe('instaPay');
});

it('rejects unknown order types instead of treating them as delivery', () => {
  expect(() => mapOrder({ ...dto, orderType: 99 })).toThrow();
});
