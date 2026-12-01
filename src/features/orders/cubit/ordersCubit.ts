import { ApiError } from '../../../lib/api/errors';
import type { OwnerStoreScope } from '../../store/domain/ownership';
import type { Order } from '../domain/order';
import type { OrderStatus, OrderType } from '../domain/orderStatus';
import type { OrdersPageResult, OrdersQuery } from '../api/order.types';

export const ORDERS_DEFAULT_PAGE_SIZE = 10;

export type OrdersLoadStatus = 'idle' | 'loading' | 'success' | 'error';
export type OrderStatusFilter = OrderStatus | 'all';
export type OrderTypeFilter = OrderType | 'all';

export interface OrdersState {
  status: OrdersLoadStatus;
  orders: Order[];
  pageNumber: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  statusFilter: OrderStatusFilter;
  orderTypeFilter: OrderTypeFilter;
  /** Client-side search over the loaded page (the API has no search param). */
  search: string;
  error: unknown;
  updatingId: string | null;
  updateError: unknown;
  lastLoadedAt: number | null;
}

export const initialOrdersState: OrdersState = {
  status: 'idle',
  orders: [],
  pageNumber: 1,
  pageSize: ORDERS_DEFAULT_PAGE_SIZE,
  totalCount: 0,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
  statusFilter: 'all',
  orderTypeFilter: 'all',
  search: '',
  error: null,
  updatingId: null,
  updateError: null,
  lastLoadedAt: null,
};

/**
 * Data-layer port (Clean Architecture): the Cubit depends on this interface,
 * never on HTTP directly. The production implementation delegates to
 * `order.api.ts`; tests inject a fake.
 */
export interface OrdersRepository {
  getOrders(
    scope: OwnerStoreScope | null | undefined,
    query: OrdersQuery,
    signal?: AbortSignal,
  ): Promise<OrdersPageResult>;
  updateOrderStatus(
    scope: OwnerStoreScope | null | undefined,
    id: string,
    status: OrderStatus,
    signal?: AbortSignal,
  ): Promise<void>;
}

type Listener = () => void;

function scopeKey(scope: OwnerStoreScope | null): string | null {
  return scope ? `${scope.ownerId}:${scope.storeId}` : null;
}

/**
 * OrdersCubit — the presentation state holder (Cubit pattern).
 *
 * Owns filtering, server pagination, loading/error states, and status
 * updates for the Owner's orders. All network access goes through the
 * injected {@link OrdersRepository}; the Cubit itself is framework-agnostic
 * and unit-testable without React or HTTP.
 */
export class OrdersCubit {
  private state: OrdersState = initialOrdersState;
  private readonly listeners = new Set<Listener>();
  private scope: OwnerStoreScope | null = null;
  private requestId = 0;
  private controller: AbortController | null = null;
  private disposed = false;

  constructor(private readonly repository: OrdersRepository) {}

  getState = (): OrdersState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(patch: Partial<OrdersState>): void {
    if (this.disposed) {
      return;
    }
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  /** Binds the verified Owner store scope; reloads when the scope changes. */
  setScope(scope: OwnerStoreScope | null): void {
    if (scopeKey(scope) === scopeKey(this.scope)) {
      return;
    }
    this.scope = scope;
    this.controller?.abort();
    this.controller = null;
    this.requestId += 1;
    void this.load();
  }

  load(): Promise<void> {
    const scope = this.scope;
    if (!scope) {
      this.emit({
        status: 'error',
        orders: [],
        error: new ApiError(
          'ownership-unverified',
          'The authenticated owner restaurant could not be verified.',
        ),
      });
      return Promise.resolve();
    }

    const requestId = ++this.requestId;
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;

    const query: OrdersQuery = {
      pageNumber: this.state.pageNumber,
      pageSize: this.state.pageSize,
      ...(this.state.statusFilter !== 'all' ? { status: this.state.statusFilter } : {}),
      ...(this.state.orderTypeFilter !== 'all' ? { orderType: this.state.orderTypeFilter } : {}),
    };

    this.emit({ status: 'loading', error: null });

    return this.repository
      .getOrders(scope, query, controller.signal)
      .then((result) => {
        if (this.disposed || requestId !== this.requestId || controller.signal.aborted) {
          return;
        }
        this.emit({
          status: 'success',
          orders: result.orders,
          pageNumber: result.pageNumber,
          pageSize: result.pageSize,
          totalCount: result.totalCount,
          totalPages: result.totalPages,
          hasNextPage: result.hasNextPage,
          hasPreviousPage: result.hasPreviousPage,
          error: null,
          lastLoadedAt: Date.now(),
        });
      })
      .catch((caught) => {
        if (this.disposed || requestId !== this.requestId || controller.signal.aborted) {
          return;
        }
        if (caught instanceof Error && caught.name === 'AbortError') {
          return;
        }
        this.emit({ status: 'error', orders: [], error: caught });
      });
  }

  refresh(): Promise<void> {
    return this.load();
  }

  setStatusFilter(filter: OrderStatusFilter): void {
    if (filter === this.state.statusFilter) {
      return;
    }
    this.emit({ statusFilter: filter, pageNumber: 1 });
    void this.load();
  }

  setOrderTypeFilter(filter: OrderTypeFilter): void {
    if (filter === this.state.orderTypeFilter) {
      return;
    }
    this.emit({ orderTypeFilter: filter, pageNumber: 1 });
    void this.load();
  }

  setSearch(search: string): void {
    if (search === this.state.search) {
      return;
    }
    this.emit({ search });
  }

  setPage(pageNumber: number): void {
    const clamped = Math.max(1, Math.min(pageNumber, Math.max(1, this.state.totalPages)));
    if (clamped === this.state.pageNumber) {
      return;
    }
    this.emit({ pageNumber: clamped });
    void this.load();
  }

  clearUpdateError(): void {
    if (this.state.updateError !== null) {
      this.emit({ updateError: null });
    }
  }

  /**
   * Moves one order to a new status via `PUT /api/Order/UpdateStatus/{id}`.
   * The local list is updated only after the API confirms success; when the
   * active status filter no longer matches, the order leaves the list.
   * Returns true on success so the UI can toast accordingly.
   */
  async updateStatus(id: string, status: OrderStatus): Promise<boolean> {
    const scope = this.scope;
    if (!scope || this.state.updatingId !== null) {
      return false;
    }
    const requestScopeKey = scopeKey(scope);
    this.emit({ updatingId: id, updateError: null });

    try {
      await this.repository.updateOrderStatus(scope, id, status);
      if (this.disposed || scopeKey(this.scope) !== requestScopeKey) {
        return false;
      }
      const filter = this.state.statusFilter;
      const removed = filter !== 'all' && filter !== status;
      const orders = this.state.orders
        .map((order) => (order.id === id ? { ...order, status } : order))
        .filter((order) => !(removed && order.id === id));
      this.emit({
        orders,
        totalCount: removed
          ? Math.max(0, this.state.totalCount - 1)
          : this.state.totalCount,
        updatingId: null,
        updateError: null,
      });
      return true;
    } catch (caught) {
      if (!this.disposed && scopeKey(this.scope) === requestScopeKey) {
        this.emit({ updatingId: null, updateError: caught });
      }
      return false;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.controller?.abort();
    this.controller = null;
    this.listeners.clear();
  }
}
