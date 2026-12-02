import type { OrderStatus, OrderType } from './orderStatus';

/** One line of an order as shown in the table and the details drawer. */
export interface OrderLine {
  name: string;
  quantity: number;
  unitPrice: number | null;
  addons?: { nameAr: string; nameEn: string; price: number }[];
  optionId?: string | null;
}

/**
 * Domain order entity. The API response schema is not published in Swagger,
 * so every field except `id`, `status`, and `total` is optional and the
 * mapper in `order.api.ts` degrades gracefully when a field is absent.
 */
export interface Order {
  id: string;
  orderNumber: string | null;
  storeId: string | null;
  customerName: string;
  userId?: string | null;
  tableId?: string | null;
  tableName?: string | null;
  commissionAmount?: number | null;
  orderType: OrderType;
  status: OrderStatus;
  lines: OrderLine[];
  subtotal: number | null;
  deliveryFee: number | null;
  serviceFee: number | null;
  discount: number | null;
  total: number;
  /** ISO timestamp when the order was placed, when the API provides one. */
  createdAt: string | null;
  address: string | null;
  notes: string | null;
  paymentMethod: string | null;
}

export function orderItemsCount(order: Order): number {
  return order.lines.reduce((sum, line) => sum + line.quantity, 0);
}

/** Human-friendly order reference: the backend order number, else a short id. */
export function searchDisplayId(order: Order): string {
  if (order.orderNumber && order.orderNumber.trim() !== '') {
    return order.orderNumber.trim();
  }
  return `#${order.id.slice(0, 8)}`;
}

/** Whole minutes between the order creation time and `now` (never negative). */
export function orderMinutesAgo(order: Order, now = Date.now()): number | null {
  if (!order.createdAt) {
    return null;
  }
  const created = Date.parse(order.createdAt);
  if (!Number.isFinite(created)) {
    return null;
  }
  return Math.max(0, Math.round((now - created) / 60_000));
}

/** Client-side search across the loaded page (the API has no search param). */
export function orderMatchesSearch(order: Order, search: string): boolean {
  const query = search.trim().toLowerCase();
  if (!query) {
    return true;
  }
  const haystack = [
    order.id,
    order.orderNumber ?? '',
    order.customerName,
    order.address ?? '',
    order.notes ?? '',
    ...order.lines.map((line) => line.name),
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(query);
}

export function filterOrdersBySearch(orders: Order[], search: string): Order[] {
  if (!search.trim()) {
    return orders;
  }
  return orders.filter((order) => orderMatchesSearch(order, search));
}

/** Stable newest-first ordering within the server page. Undated orders remain last. */
export function sortOrdersNewestFirst(orders: Order[]): Order[] {
  const timestamp = (order: Order) => {
    const value = Date.parse(order.createdAt ?? '');
    return Number.isFinite(value) ? value : -Infinity;
  };
  return [...orders].sort((a, b) => timestamp(b) - timestamp(a));
}
