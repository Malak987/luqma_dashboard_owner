import type { ApiEnvelope } from '../../../lib/api/envelope';
import type { OrderStatus, OrderType } from '../domain/orderStatus';

/** Query for `GET /api/Order/GetAll` (Owner, store-scoped) and `GetMyOrders`. */
export interface OrdersQuery {
  status?: OrderStatus;
  orderType?: OrderType;
  pageNumber: number;
  pageSize: number;
}

/** Normalized paginated result returned by the orders repository. */
export interface OrdersPageResult {
  orders: import('../domain/order').Order[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

/** Raw paginated shape (`PaginatedList<T>` on the backend). */
export interface PaginatedOrdersData {
  items?: unknown[];
  orders?: unknown[];
  data?: unknown[];
  pageNumber?: unknown;
  totalPages?: unknown;
  totalCount?: unknown;
  hasNextPage?: unknown;
  hasPreviousPage?: unknown;
}

export type OrdersResponse = ApiEnvelope<PaginatedOrdersData | unknown[] | null>;

/** Verified UpdateStatus request schema `UpdateOrderStatusRequest`. */
export interface UpdateOrderStatusRequest {
  status: number;
}
