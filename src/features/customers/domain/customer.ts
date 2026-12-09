import type { Order } from '../../orders/domain/order';
import { orderPaymentKind, type OrderPaymentKind } from '../../orders/domain/order';
import type { UserLookup } from '../../account/api/account.types';

/**
 * What the store is allowed to see about a customer: the contact details
 * needed to deliver the order and nothing else.
 *
 * Deliberately **no** email, national ID, full profile, loyalty segment, or
 * lifetime spend. A store only receives name + phone (and the payment method
 * and delivery address of orders that belong to it).
 */
export interface OrderCustomer {
  /** Stable grouping key: the customer's user id when the order carries one. */
  key: string;
  userId: string | null;
  name: string;
  phoneNumber: string | null;
  /** Server phone verification; `null` = the API did not report one. */
  phoneConfirmed: boolean | null;
  ordersCount: number;
  /** Sum of the store's own order totals for this customer (EGP). */
  totalSpend: number;
  lastOrderAt: string | null;
  /** Latest known payment method label shipped with the order. */
  paymentMethod: string | null;
  paymentKind: OrderPaymentKind;
  /** Latest known delivery address for this store's orders. */
  address: string | null;
  /** True while the phone is the only identity we could resolve. */
  nameUnavailable: boolean;
}

export type PhoneState = 'confirmed' | 'pending' | 'unknown';

export function phoneState(customer: Pick<OrderCustomer, 'phoneConfirmed'>): PhoneState {
  if (customer.phoneConfirmed === true) return 'confirmed';
  if (customer.phoneConfirmed === false) return 'pending';
  return 'unknown';
}

/** A customer can only be confirmed when a phone exists and is not verified yet. */
export function canConfirmPhone(
  customer: Pick<OrderCustomer, 'phoneConfirmed' | 'phoneNumber' | 'userId'>,
): boolean {
  return (
    Boolean(customer.userId) &&
    customer.phoneConfirmed !== true &&
    (customer.phoneNumber ?? '').trim() !== ''
  );
}

function customerKeyOf(order: Order): string {
  if (order.userId) return order.userId.trim().toLowerCase();
  const name = order.customerName.trim().toLowerCase();
  const phone = (order.customerPhone ?? '').trim();
  return `anon:${name}|${phone}`;
}

function latest(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isFinite(ta)) return b;
  if (!Number.isFinite(tb)) return a;
  return ta >= tb ? a : b;
}

function newerOrder(current: Order | null, candidate: Order): boolean {
  if (!current) return true;
  const a = current.createdAt ? Date.parse(current.createdAt) : Number.NaN;
  const b = candidate.createdAt ? Date.parse(candidate.createdAt) : Number.NaN;
  if (!Number.isFinite(a)) return Number.isFinite(b);
  if (!Number.isFinite(b)) return false;
  return b >= a;
}

/**
 * Builds the store's customer list **only** from orders that belong to the
 * store. Names/phones are taken from the validated `GetUserById` lookups when
 * available; otherwise the contact data that arrived on the store's own order
 * is used. Nothing is synthesized: a missing phone stays missing.
 */
export function buildOrderCustomers(
  orders: Order[],
  lookups: Map<string, UserLookup> = new Map(),
): OrderCustomer[] {
  const groups = new Map<
    string,
    {
      userId: string | null;
      ordersCount: number;
      totalSpend: number;
      lastOrderAt: string | null;
      latestOrder: Order | null;
    }
  >();

  for (const order of orders) {
    const key = customerKeyOf(order);
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, {
        userId: order.userId ? order.userId.trim() : null,
        ordersCount: 1,
        totalSpend: order.total,
        lastOrderAt: order.createdAt,
        latestOrder: order,
      });
      continue;
    }
    existing.ordersCount += 1;
    existing.totalSpend += order.total;
    existing.lastOrderAt = latest(existing.lastOrderAt, order.createdAt);
    if (newerOrder(existing.latestOrder, order)) existing.latestOrder = order;
  }

  const customers: OrderCustomer[] = [];
  for (const [key, group] of groups) {
    const order = group.latestOrder;
    const lookup = group.userId ? lookups.get(group.userId) : undefined;
    const phoneNumber = (lookup?.phoneNumber ?? order?.customerPhone ?? '').trim() || null;
    const name = (lookup?.name ?? order?.customerName ?? '').trim();
    customers.push({
      key,
      userId: group.userId,
      name,
      phoneNumber,
      phoneConfirmed: lookup?.phoneConfirmed ?? null,
      ordersCount: group.ordersCount,
      totalSpend: group.totalSpend,
      lastOrderAt: group.lastOrderAt,
      paymentMethod: order?.paymentMethod ?? null,
      paymentKind: orderPaymentKind(order?.paymentMethod),
      address: order?.address ?? null,
      nameUnavailable: name === '',
    });
  }

  return customers.sort((a, b) => {
    const ta = a.lastOrderAt ? Date.parse(a.lastOrderAt) : 0;
    const tb = b.lastOrderAt ? Date.parse(b.lastOrderAt) : 0;
    if (tb !== ta) return tb - ta;
    return a.name.localeCompare(b.name);
  });
}

/** Client-side search across name and phone only. */
export function customerMatchesSearch(customer: OrderCustomer, search: string): boolean {
  const query = search.trim().toLowerCase();
  if (!query) return true;
  return [customer.name, customer.phoneNumber ?? '']
    .join(' ')
    .toLowerCase()
    .includes(query);
}

/**
 * Applies a confirmed phone verification to the list. The UI only calls this
 * after the API accepted the request; the flag is never set optimistically.
 */
export function markPhoneConfirmed(
  customers: OrderCustomer[],
  key: string,
): OrderCustomer[] {
  return customers.map((customer) =>
    customer.key === key ? { ...customer, phoneConfirmed: true } : customer,
  );
}
