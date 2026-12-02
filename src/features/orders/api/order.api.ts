import { apiRequest } from '../../../lib/api/client';
import { isApiEnvelope } from '../../../lib/api/envelope';
import { ApiError } from '../../../lib/api/errors';
import { sameUuid } from '../../../lib/uuid';
import {
  isUuid,
  requireOwnerStoreScope,
  type OwnerStoreScope,
} from '../../store/domain/ownership';
import type { Order, OrderLine } from '../domain/order';
import {
  orderStatusToInt,
  orderTypeToInt,
  parseOrderStatus,
  parseOrderType,
  type OrderStatus,
} from '../domain/orderStatus';
import type {
  OrdersPageResult,
  OrdersQuery,
  OrdersResponse,
  UpdateOrderStatusRequest,
} from './order.types';

export const ORDERS_PAGE_SIZE = 10;

function invalidOrderRequest(message = 'Order request is invalid.'): ApiError {
  return new ApiError('invalid-request', message);
}

function invalidOrderResponse(message = 'Order response is invalid.'): ApiError {
  return new ApiError('invalid-response', message);
}

function requireOrderId(value: unknown): string {
  if (!isUuid(value)) {
    throw invalidOrderRequest('Order ID must be a valid UUID.');
  }
  return value.trim();
}

function requirePageNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw invalidOrderRequest('Page number must be a positive integer.');
  }
  return value;
}

function requirePageSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 100) {
    throw invalidOrderRequest('Page size must be an integer between 1 and 100.');
  }
  return value;
}

/** Serializes `PUT /api/Order/UpdateStatus/{id}` body `{ status }`. */
export function serializeUpdateOrderStatusRequest(status: OrderStatus): UpdateOrderStatusRequest {
  if (typeof status !== 'string' || parseOrderStatus(status) === null) {
    throw invalidOrderRequest('Order status is invalid.');
  }
  return { status: orderStatusToInt(status) };
}

/** Builds the `GET /api/Order/GetAll` query string from the trusted scope. */
export function buildOrdersQuery(
  scope: OwnerStoreScope | null | undefined,
  query: OrdersQuery,
): string {
  const verifiedScope = requireOwnerStoreScope(scope);
  const params = new URLSearchParams({
    storeId: verifiedScope.storeId,
    pageNumber: String(requirePageNumber(query.pageNumber)),
    pageSize: String(requirePageSize(query.pageSize)),
  });
  if (query.status !== undefined) {
    params.set('status', String(orderStatusToInt(query.status)));
  }
  if (query.orderType !== undefined) {
    params.set('orderType', String(orderTypeToInt(query.orderType)));
  }
  return params.toString();
}

/** Builds the `GET /api/Order/GetMyOrders` query string (customer endpoint). */
export function buildMyOrdersQuery(query: OrdersQuery): string {
  const params = new URLSearchParams({
    pageNumber: String(requirePageNumber(query.pageNumber)),
    pageSize: String(requirePageSize(query.pageSize)),
  });
  if (query.status !== undefined) {
    params.set('status', String(orderStatusToInt(query.status)));
  }
  return params.toString();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function firstString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim() !== '') {
      return value.trim();
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
  }
  return null;
}

function firstNumber(record: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return null;
}

function parseCustomerName(record: Record<string, unknown>): string {
  const direct = firstString(record, [
    'customerName',
    'customerUserName',
    'userName',
    'customer',
    'name',
  ]);
  if (direct) {
    return direct;
  }
  const customer = asRecord(record.customer);
  if (customer) {
    return (
      firstString(customer, ['name', 'nameEn', 'nameAr', 'fullName', 'userName']) ?? ''
    );
  }
  return '';
}

function parseOrderLines(record: Record<string, unknown>): OrderLine[] {
  const rawLines =
    record.items ?? record.orderItems ?? record.lines ?? record.details ?? record.orderDetails;
  if (!Array.isArray(rawLines)) {
    return [];
  }
  const lines: OrderLine[] = [];
  for (const raw of rawLines) {
    const line = asRecord(raw);
    if (!line) {
      continue;
    }
    const name =
      firstString(line, ['name', 'nameEn', 'nameAr', 'menuItemName', 'itemName']) ?? '';
    const quantity = firstNumber(line, ['quantity', 'qty']) ?? 1;
    const unitPrice = firstNumber(line, ['unitPrice', 'price']);
    lines.push({
      name,
      nameAr: firstString(line, ['nameAr']),
      nameEn: firstString(line, ['nameEn']),
      quantity: Number.isInteger(quantity) && quantity > 0 ? quantity : 1,
      unitPrice: unitPrice !== null && unitPrice >= 0 ? unitPrice : null,
      optionId: firstString(line, ['menuItemOptionId']),
      addons: Array.isArray(line.addons) ? line.addons.flatMap((rawAddon) => {
        const addon = asRecord(rawAddon);
        const price = addon && firstNumber(addon, ['price']);
        return addon && price !== null ? [{
          nameAr: firstString(addon, ['nameAr']) ?? '',
          nameEn: firstString(addon, ['nameEn']) ?? '',
          price,
        }] : [];
      }) : [],
    });
  }
  return lines;
}

function parseCreatedAt(record: Record<string, unknown>): string | null {
  const raw = firstString(record, [
    'createdAt',
    'createdDateTime',
    'created',
    'orderDate',
    'placedAt',
    'date',
  ]);
  if (!raw || !Number.isFinite(Date.parse(raw))) {
    return null;
  }
  return new Date(Date.parse(raw)).toISOString();
}

/**
 * Maps one raw order item to the domain entity. Only `id`, `status`, and
 * `total` are required; every other field degrades to a safe default
 * because Swagger publishes no order response schema.
 */
export function mapOrder(value: unknown, scope?: OwnerStoreScope | null): Order {
  const record = asRecord(value);
  if (!record) {
    throw invalidOrderResponse('Order entry is malformed.');
  }

  const id = record.id ?? record.orderId;
  if (!isUuid(id)) {
    throw invalidOrderResponse('Order entry is missing a valid ID.');
  }

  if (scope) {
    const verifiedScope = requireOwnerStoreScope(scope);
    const rawStoreId = record.storeId;
    if (rawStoreId !== undefined && rawStoreId !== null) {
      if (!isUuid(rawStoreId) || !sameUuid(rawStoreId, verifiedScope.storeId)) {
        throw new ApiError('ownership-unverified', 'The order belongs to another restaurant.');
      }
    }
  }

  const status = parseOrderStatus(record.status);
  if (!status) {
    throw invalidOrderResponse('Order entry has an unknown status.');
  }

  const orderType = parseOrderType(record.orderType);
  if (!orderType) throw invalidOrderResponse('Unknown order type.');
  const subtotal = firstNumber(record, ['subtotal', 'subTotal', 'itemsTotal']);
  const total = firstNumber(record, ['total', 'grandTotal', 'totalAmount', 'amount', 'totalPrice']) ?? subtotal ?? 0;

  return {
    id: id.trim(),
    orderNumber: firstString(record, ['orderNumber', 'orderNo', 'number']),
    storeId: isUuid(record.storeId) ? record.storeId.trim() : null,
    customerName: parseCustomerName(record),
    addressId: isUuid(record.addressId) ? record.addressId : null,
    storeNameAr: firstString(record, ['storeNameAr']),
    storeNameEn: firstString(record, ['storeNameEn']),
    userId: firstString(record, ['userId']),
    tableId: isUuid(record.tableId) ? record.tableId : null,
    tableName: firstString(record, ['tableName']),
    commissionAmount: firstNumber(record, ['commissionAmount']),
    orderType,
    status,
    lines: parseOrderLines(record),
    subtotal,
    deliveryFee: firstNumber(record, ['deliveryFee']),
    serviceFee: firstNumber(record, ['serviceFee']),
    discount: firstNumber(record, ['discount']),
    total,
    createdAt: parseCreatedAt(record),
    address: firstString(record, ['address', 'deliveryAddress', 'addressTitle']),
    notes: firstString(record, ['notes', 'note', 'customerNotes']),
    paymentMethod: firstString(record, ['paymentMethod', 'paymentType', 'payment']),
  };
}

function parseOrdersPage(
  response: unknown,
  query: OrdersQuery,
  scope?: OwnerStoreScope | null,
): OrdersPageResult {
  if (!isApiEnvelope(response)) {
    throw invalidOrderResponse('Orders GetAll returned an invalid envelope.');
  }
  if (!response.isSucceeded) {
    throw new ApiError('business', 'Orders GetAll request failed.');
  }

  const data = response.data;
  let rawItems: unknown[] | null = null;
  let totalCount: number | null = null;
  let totalPages: number | null = null;
  let pageNumber: number | null = null;
  let hasNextPage: boolean | null = null;
  let hasPreviousPage: boolean | null = null;

  if (Array.isArray(data)) {
    rawItems = data;
  } else {
    const record = asRecord(data);
    if (record) {
      const nested = record.items ?? record.orders ?? record.data;
      if (Array.isArray(nested)) {
        rawItems = nested;
      }
      totalCount = firstNumber(record, ['totalCount', 'total', 'count']);
      totalPages = firstNumber(record, ['totalPages', 'pages']);
      pageNumber = firstNumber(record, ['pageNumber', 'page']);
      if (typeof record.hasNextPage === 'boolean') {
        hasNextPage = record.hasNextPage;
      }
      if (typeof record.hasPreviousPage === 'boolean') {
        hasPreviousPage = record.hasPreviousPage;
      }
    }
  }

  if (!rawItems) {
    throw invalidOrderResponse('Orders GetAll data is not a list.');
  }

  const orders = rawItems.map((item) => mapOrder(item, scope));
  const resolvedTotalCount = totalCount ?? orders.length;
  const resolvedTotalPages =
    totalPages ?? Math.max(1, Math.ceil(resolvedTotalCount / query.pageSize));
  const resolvedPageNumber = pageNumber ?? query.pageNumber;

  return {
    orders,
    pageNumber: resolvedPageNumber,
    pageSize: query.pageSize,
    totalCount: resolvedTotalCount,
    totalPages: resolvedTotalPages,
    hasNextPage: hasNextPage ?? resolvedPageNumber < resolvedTotalPages,
    hasPreviousPage: hasPreviousPage ?? resolvedPageNumber > 1,
  };
}

/**
 * GET /api/Order/GetAll?storeId={storeId}&status=&orderType=&pageNumber=&pageSize=
 * Owner-facing and strictly scoped to the authenticated Owner's restaurant.
 */
export async function getOrders(
  scope: OwnerStoreScope | null | undefined,
  query: OrdersQuery,
  signal?: AbortSignal,
): Promise<OrdersPageResult> {
  const verifiedScope = requireOwnerStoreScope(scope);
  const response = await apiRequest<OrdersResponse>(
    `/api/Order/GetAll?${buildOrdersQuery(verifiedScope, query)}`,
    { signal },
  );
  const page = parseOrdersPage(response, query, verifiedScope);
  const lookups = new Map<string, Promise<Record<string, unknown> | null>>();
  page.orders = await Promise.all(page.orders.map((order) => enrichOrder(order, lookups, signal)));
  return page;
}

/**
 * GET /api/Order/GetMyOrders?pageNumber=&pageSize=&status=
 * Customer-facing endpoint (orders of the signed-in customer). Kept in the
 * data layer for completeness; the Owner dashboard uses `getOrders`.
 */
export async function getMyOrders(
  query: OrdersQuery,
  signal?: AbortSignal,
): Promise<OrdersPageResult> {
  const response = await apiRequest<OrdersResponse>(
    `/api/Order/GetMyOrders?${buildMyOrdersQuery(query)}`,
    { signal },
  );
  return parseOrdersPage(response, query, null);
}

/** PUT /api/Order/UpdateStatus/{id} with `{ status }`. */
export async function updateOrderStatus(
  scope: OwnerStoreScope | null | undefined,
  id: string,
  status: OrderStatus,
  signal?: AbortSignal,
): Promise<Order> {
  const verifiedScope = requireOwnerStoreScope(scope);
  const verifiedId = requireOrderId(id);
  const response = await apiRequest<unknown>(`/api/Order/UpdateStatus/${verifiedId}`, {
    method: 'PUT', body: serializeUpdateOrderStatusRequest(status), signal,
  });
  if (!isApiEnvelope(response) || !response.isSucceeded) {
    throw new ApiError('business', 'Order status update failed.');
  }
  const updated = mapOrder(response.data, verifiedScope);
  if (updated.status !== status || !sameUuid(updated.id, verifiedId)) throw invalidOrderResponse('Order identity changed.');
  return enrichOrder(updated, new Map(), signal);
}

/** Optional display enrichment through documented read endpoints. Failures never broaden access. */
async function lookupOrderParty(
  path: string,
  id: string,
  lookups: Map<string, Promise<Record<string, unknown> | null>>,
  signal?: AbortSignal,
): Promise<Record<string, unknown> | null> {
  if (!isUuid(id)) return null;
  const key = path + id;
  if (!lookups.has(key)) {
    lookups.set(key, apiRequest<unknown>(key, { signal }).then((response) => {
      if (!isApiEnvelope(response) || !response.isSucceeded) return null;
      const record = asRecord(response.data);
      return record && isUuid(record.id) && sameUuid(record.id, id) ? record : null;
    }).catch(() => null));
  }
  return lookups.get(key)!;
}

async function enrichOrder(
  order: Order,
  lookups: Map<string, Promise<Record<string, unknown> | null>>,
  signal?: AbortSignal,
): Promise<Order> {
  const [user, address] = await Promise.all([
    order.userId ? lookupOrderParty('/api/Account/GetUserById/', order.userId, lookups, signal) : null,
    order.addressId ? lookupOrderParty('/api/Address/GetById/', order.addressId, lookups, signal) : null,
  ]);
  return {
    ...order,
    customerName: order.customerName || (user ? firstString(user, ['name', 'userName']) ?? '' : ''),
    customerPhone: user ? firstString(user, ['phoneNumber']) : null,
    address: order.address || (address ? ['title', 'details', 'district', 'city']
      .map((key) => typeof address[key] === 'string' ? address[key].trim() : '')
      .filter(Boolean).join(', ') || null : null),
    latitude: address && typeof address.latitude === 'number' ? address.latitude : null,
    longitude: address && typeof address.longitude === 'number' ? address.longitude : null,
  };
}
