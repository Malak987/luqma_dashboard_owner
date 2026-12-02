import { useMemo, useState } from 'react';
import { AlertTriangle, Banknote, Eye, Printer, Receipt, ReceiptText, RefreshCw, SearchX, ShoppingBag } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { useToast } from '../../components/feedback/ToastContext';
import { Button } from '../../components/ui/Button';
import { CompactStats } from '../../components/ui/CompactStats';
import { DataTable, type Column } from '../../components/ui/DataTable';
import { Select } from '../../components/ui/Field';
import { IconButton } from '../../components/ui/IconButton';
import { Pagination } from '../../components/ui/Pagination';
import { EmptyState, PageHeader, Panel } from '../../components/ui/Panel';
import { Avatar, Badge, SegmentedControl, StatusBadge } from '../../components/ui/Primitives';
import { SearchBox } from '../../components/ui/SearchBox';
import { formatCurrency, formatNumber, formatRelativeMinutes } from '../../lib/format';
import { orderStatusMeta } from '../../lib/status';
import { ApiError } from '../../lib/api/errors';
import { getStoreName } from '../store/domain/store';
import { useStore } from '../store/session/context';
import { useOrdersCubit } from './cubit/useOrdersCubit';
import type { OrderStatusFilter, OrderTypeFilter } from './cubit/ordersCubit';
import {
  filterOrdersBySearch,
  searchDisplayId,
  orderItemsCount,
  orderMinutesAgo,
  type Order,
} from './domain/order';
import {
  ORDER_STATUSES,
  type OrderStatus,
  type OrderType,
} from './domain/orderStatus';
import { OrderInvoice, OrderReceipt } from './OrderInvoice';
import { printOrderElement } from './printOrder';
import { OrderDrawer } from './OrderDrawer';
import styles from './OrdersPage.module.css';

const STATUS_TAB_LABEL_KEY: Record<OrderStatus, 'orders.tabPending' | 'orders.tabConfirmed' | 'orders.tabPreparing' | 'orders.tabReady' | 'orders.tabOnTheWay' | 'orders.tabDelivered' | 'orders.tabCancelled'> = {
  pending: 'orders.tabPending',
  confirmed: 'orders.tabConfirmed',
  preparing: 'orders.tabPreparing',
  ready: 'orders.tabReady',
  on_the_way: 'orders.tabOnTheWay',
  delivered: 'orders.tabDelivered',
  cancelled: 'orders.tabCancelled',
};

const ORDER_TYPE_LABEL_KEY: Record<OrderType, 'orders.typeDelivery' | 'orders.typePickup' | 'orders.typeDineIn'> = {
  delivery: 'orders.typeDelivery',
  pickup: 'orders.typePickup',
  dine_in: 'orders.typeDineIn',
};

const ORDER_TYPE_TONE: Record<OrderType, 'primary' | 'accent' | 'info'> = {
  delivery: 'primary',
  pickup: 'accent',
  dine_in: 'info',
};

/**
 * Owner-facing Orders page. Data comes from `GET /api/Order/GetAll` scoped
 * to the authenticated Owner's verified restaurant (`useStore().scope`) and
 * is managed by `OrdersCubit`: server-side status/type filters and
 * pagination, client-side search over the loaded page, and live status
 * updates via `PUT /api/Order/UpdateStatus/{id}`.
 */
export default function OrdersPage() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const { scope, store } = useStore();
  const { state, cubit } = useOrdersCubit(scope);

  const [openedOrder, setOpenedOrder] = useState<Order | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);

  const selectedOrder = useMemo(
    () => state.orders.find((order) => order.id === openedOrder?.id) ?? openedOrder,
    [openedOrder, state.orders],
  );

  const visibleOrders = useMemo(
    () => filterOrdersBySearch(state.orders, state.search),
    [state.orders, state.search],
  );

  const pageRevenue = useMemo(
    () => state.orders.reduce((sum, order) => sum + order.total, 0),
    [state.orders],
  );
  const pageAverage =
    state.orders.length > 0 ? pageRevenue / state.orders.length : 0;

  const hasFilters =
    state.search.trim() !== '' ||
    state.statusFilter !== 'all' ||
    state.orderTypeFilter !== 'all';

  const clearFilters = () => {
    cubit.setSearch('');
    cubit.setStatusFilter('all');
    cubit.setOrderTypeFilter('all');
  };

  const handleUpdateStatus = async (id: string, status: OrderStatus): Promise<boolean> => {
    const ok = await cubit.updateStatus(id, status);
    toast(ok ? t('orders.updateSuccess') : t('orders.updateError'), ok ? 'success' : 'error');
    return ok;
  };

  const isForbiddenError =
    state.error instanceof ApiError &&
    (state.error.kind === 'forbidden' || state.error.kind === 'ownership-unverified');

  const storeName = store ? getStoreName(store, locale) : null;
  const from =
    state.totalCount === 0 ? 0 : (state.pageNumber - 1) * state.pageSize + 1;
  const to = Math.min(state.pageNumber * state.pageSize, state.totalCount);

  const columns: Column<Order>[] = [
    {
      key: 'order',
      header: t('orders.table.order'),
      render: (order) => (
        <div className={styles.orderCell}>
          <span className={styles.orderId}>{searchDisplayId(order)}</span>
          <span className={styles.orderItems}>
            {t('common.items', { count: orderItemsCount(order) })}
          </span>
        </div>
      ),
    },
    {
      key: 'customer',
      header: t('orders.table.customer'),
      render: (order) => {
        const name = order.customerName || t('orders.unknownCustomer');
        return (
          <div className={styles.customerCell}>
            <Avatar name={name} tone={0} size="sm" />
            <span>{name}</span>
          </div>
        );
      },
    },
    {
      key: 'type',
      header: t('orders.table.type'),
      render: (order) => (
        <Badge tone={ORDER_TYPE_TONE[order.orderType]}>
          {t(ORDER_TYPE_LABEL_KEY[order.orderType])}
        </Badge>
      ),
    },
    {
      key: 'items',
      header: t('orders.table.items'),
      align: 'center',
      render: (order) => <span className={styles.itemsCount}>{orderItemsCount(order)}</span>,
    },
    {
      key: 'total',
      header: t('orders.table.total'),
      align: 'end',
      render: (order) => (
        <span className={styles.amount}>{formatCurrency(order.total, locale)}</span>
      ),
    },
    {
      key: 'status',
      header: t('orders.table.status'),
      render: (order) => <StatusBadge meta={orderStatusMeta[order.status]} />,
    },
    {
      key: 'time',
      header: t('orders.table.time'),
      align: 'end',
      render: (order) => {
        const minutesAgo = orderMinutesAgo(order);
        return (
          <span className={styles.time}>
            {minutesAgo === null ? '—' : formatRelativeMinutes(minutesAgo, locale)}
          </span>
        );
      },
    },
    {
      key: 'action',
      header: '',
      align: 'end',
      render: (order) => (
        <span style={{ display: 'flex', gap: 8 }}>
        <IconButton label={t('orders.invoice')} onClick={(event) => { event.stopPropagation(); setInvoiceOrder(order); }}><Receipt size={16} /></IconButton>
        <IconButton label={t('orders.print')} onClick={(event) => {
          event.stopPropagation();
          const receipt = document.getElementById('receipt-' + order.id);
          if (receipt) printOrderElement(receipt);
        }}><Printer size={16} /></IconButton>
        <span hidden id={'receipt-' + order.id}><OrderReceipt order={order} /></span>
        <IconButton
          label={t('orders.table.view')}
          size="sm"
          onClick={(event) => {
            event.stopPropagation();
            setOpenedOrder(order);
          }}
        >
          <Eye size={14} strokeWidth={1.8} aria-hidden="true" />
        </IconButton></span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        eyebrow={t('orders.eyebrow')}
        title={t('orders.title')}
        description={t('orders.subtitle')}
        meta={storeName ? <Badge tone="accent">{storeName}</Badge> : undefined}
        actions={
          <Button
            variant="secondary"
            icon={<RefreshCw size={15} strokeWidth={1.8} aria-hidden="true" />}
            onClick={() => void cubit.refresh()}
          >
            {t('orders.refresh')}
          </Button>
        }
      />

      {state.status === 'loading' && state.orders.length === 0 ? (
        <div
          className={styles.loadingList}
          aria-busy="true"
          aria-label={t('orders.loading')}
        >
          {[0, 1, 2, 3].map((slot) => (
            <div className={styles.skeletonRow} key={slot} />
          ))}
        </div>
      ) : state.status === 'error' ? (
        <Panel>
          <div className={styles.errorState} role="alert">
            <div className={styles.errorCopy}>
              <span className={styles.errorIcon} aria-hidden="true">
                <AlertTriangle size={18} strokeWidth={1.8} />
              </span>
              <div>
                <h2 className={styles.errorTitle}>{t('orders.loadErrorTitle')}</h2>
                <p className={styles.errorBody}>
                  {isForbiddenError ? t('orders.forbiddenError') : t('orders.loadErrorBody')}
                </p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />}
              onClick={() => void cubit.refresh()}
            >
              {t('common.retry')}
            </Button>
          </div>
        </Panel>
      ) : (
        <>
          <div className={styles.stats}>
            <CompactStats
              items={[
                {
                  icon: <ShoppingBag size={16} strokeWidth={1.8} />,
                  label: t('orders.statTotal'),
                  value: formatNumber(state.totalCount, locale),
                  tone: 'primary',
                },
                {
                  icon: <Banknote size={16} strokeWidth={1.8} />,
                  label: t('orders.statRevenue'),
                  value: formatCurrency(pageRevenue, locale),
                  tone: 'success',
                },
                {
                  icon: <ReceiptText size={16} strokeWidth={1.8} />,
                  label: t('orders.statAverage'),
                  value: formatCurrency(pageAverage, locale, {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  }),
                  tone: 'accent',
                },
              ]}
            />
          </div>

          <div className={styles.tabs}>
            <SegmentedControl
              ariaLabel={t('orders.table.status')}
              value={state.statusFilter}
              onChange={(value) => cubit.setStatusFilter(value as OrderStatusFilter)}
              options={[
                { value: 'all', label: t('orders.tabAll') },
                ...ORDER_STATUSES.map((status) => ({
                  value: status,
                  label: t(STATUS_TAB_LABEL_KEY[status]),
                })),
              ]}
            />
          </div>

          <Panel padded={false} className={styles.tableCard}>
            <div className={styles.toolbar}>
              <SearchBox
                className={styles.search}
                value={state.search}
                onChange={(value) => cubit.setSearch(value)}
                placeholder={t('orders.searchPlaceholder')}
                ariaLabel={t('a11y.search')}
              />
              <Select
                label={t('orders.orderType')}
                hideLabel
                value={state.orderTypeFilter}
                onChange={(event) =>
                  cubit.setOrderTypeFilter(event.target.value as OrderTypeFilter)
                }
                options={[
                  { value: 'all', label: t('orders.allTypes') },
                  { value: 'delivery', label: t('orders.typeDelivery') },
                  { value: 'pickup', label: t('orders.typePickup') },
                  { value: 'dine_in', label: t('orders.typeDineIn') },
                ]}
                containerClassName={styles.select}
              />
            </div>

            <DataTable
              columns={columns}
              rows={visibleOrders}
              rowKey={(order) => order.id}
              caption={t('orders.title')}
              onRowClick={(order) => setOpenedOrder(order)}
              empty={
                <EmptyState
                  icon={<SearchX size={22} strokeWidth={1.8} aria-hidden="true" />}
                  title={
                    state.totalCount === 0 && !hasFilters
                      ? t('orders.emptyTitle')
                      : t('orders.noResultsTitle')
                  }
                  body={
                    state.totalCount === 0 && !hasFilters
                      ? t('orders.emptyBody')
                      : t('orders.noResultsBody')
                  }
                  action={
                    hasFilters ? (
                      <Button variant="secondary" size="sm" onClick={clearFilters}>
                        {t('orders.clearFilters')}
                      </Button>
                    ) : undefined
                  }
                />
              }
              mobileCard={(order) => {
                const name = order.customerName || t('orders.unknownCustomer');
                const minutesAgo = orderMinutesAgo(order);
                return (
                  <div>
                  <button
                    type="button"
                    className={styles.mobileOrder}
                    onClick={() => setOpenedOrder(order)}
                  >
                    <span className={styles.mobileTop}>
                      <span className={styles.orderId}>{searchDisplayId(order)}</span>
                      <StatusBadge meta={orderStatusMeta[order.status]} />
                    </span>
                    <span className={styles.mobileMid}>
                      <span>
                        <Avatar name={name} tone={0} size="sm" />
                        {name}
                      </span>
                      <Badge tone={ORDER_TYPE_TONE[order.orderType]}>
                        {t(ORDER_TYPE_LABEL_KEY[order.orderType])}
                      </Badge>
                    </span>
                    <span className={styles.mobileBottom}>
                      <span className={styles.amount}>
                        {formatCurrency(order.total, locale)}
                      </span>
                      <span className={styles.time}>
                        {minutesAgo === null ? '—' : formatRelativeMinutes(minutesAgo, locale)}
                      </span>
                    </span>
                  </button>
                  <Button variant="secondary" icon={<Receipt size={16} />} onClick={() => setInvoiceOrder(order)}>{t('orders.invoice')}</Button>
                  <Button variant="secondary" icon={<Printer size={16} />} onClick={() => {
                    const element = document.getElementById('receipt-' + order.id);
                    if (element) printOrderElement(element);
                  }}>{t('orders.print')}</Button>
                  </div>
                );
              }}
            />

            {state.totalCount > 0 && (
              <Pagination
                page={state.pageNumber}
                pageCount={state.totalPages}
                onPageChange={(page) => cubit.setPage(page)}
                from={from}
                to={to}
                total={state.totalCount}
              />
            )}
          </Panel>
        </>
      )}

      {state.refreshError != null && <p role="status">{t('orders.refreshError')}</p>}
      {state.tableSyncError != null && <p role="alert">{t('orders.tableSyncError')}</p>}
      {invoiceOrder && <OrderInvoice order={state.orders.find((order) => order.id === invoiceOrder.id) ?? invoiceOrder} onClose={() => setInvoiceOrder(null)} />}
      <OrderDrawer
        order={selectedOrder}
        updating={selectedOrder !== null && state.updatingId === selectedOrder.id}
        onClose={() => setOpenedOrder(null)}
        onUpdateStatus={handleUpdateStatus}
      />
    </div>
  );
}
