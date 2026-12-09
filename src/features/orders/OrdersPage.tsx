import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, Banknote, ReceiptText, RefreshCw, SearchX, ShoppingBag } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { useToast } from '../../components/feedback/ToastContext';
import { Button } from '../../components/ui/Button';
import { CompactStats } from '../../components/ui/CompactStats';
import { Input, Select } from '../../components/ui/Field';
import { Pagination } from '../../components/ui/Pagination';
import { EmptyState, PageHeader, Panel } from '../../components/ui/Panel';
import { Badge, SegmentedControl } from '../../components/ui/Primitives';
import { SearchBox } from '../../components/ui/SearchBox';
import { formatCurrency, formatNumber } from '../../lib/format';
import { ApiError } from '../../lib/api/errors';
import { getStoreName } from '../store/domain/store';
import { useStore } from '../store/session/context';
import { useOrdersCubit } from './cubit/useOrdersCubit';
import type { OrderStatusFilter, OrderTypeFilter } from './cubit/ordersCubit';
import {
  filterOrdersBySearch,
  filterOrdersByDate,
  type Order,
} from './domain/order';
import {
  ORDER_STATUSES,
  updateFailureMessage,
  type OrderStatus,
} from './domain/orderStatus';
import { OrderInvoice, OrderReceipt } from './OrderInvoice';
import { printOrderElement } from './printOrder';
import { OrderCard } from './OrderCard';
import { OrderDetailsPanel } from './OrderDetails';
import type { DeliveryDriverData } from '../deliveryDrivers/api/deliveryDriver.types';
import { useTableTimers } from '../tables/ui/useTableTimers';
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

/**
 * Owner-facing Orders page. Data comes from `GET /api/Order/GetAll` scoped
 * to the authenticated Owner's verified restaurant (`useStore().scope`) and
 * is managed by `OrdersCubit`: server-side status/type filters and
 * pagination, client-side search over the loaded page, and live status
 * updates via `PUT /api/Order/UpdateStatus/{id}`.
 */
export default function OrdersPage() {
  const { scope } = useStore();
  return <OrdersContent key={scope ? scope.ownerId + ':' + scope.storeId : 'unverified'} />;
}

function OrdersContent() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const { scope, store } = useStore();
  const { state, cubit } = useOrdersCubit(scope);
  const [searchParams] = useSearchParams();
  const { startTimer: startTableTimer } = useTableTimers(scope?.storeId);

  // Global topbar search lands here as ?q=… and drives the orders search.
  const searchQueryParam = searchParams.get('q');
  useEffect(() => {
    if (searchQueryParam !== null) cubit.setSearch(searchQueryParam);
  }, [searchQueryParam, cubit]);
  const orders = useMemo(() => state.orders.map((order) => ({
    ...order, storeNameAr: order.storeNameAr || store?.nameAr,
    storeNameEn: order.storeNameEn || store?.nameEn,
    storePhone: store?.phoneNumber, storeAddress: store?.address,
  })), [state.orders, store]);

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [openedOrder, setOpenedOrder] = useState<Order | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);

  useEffect(() => {
    cubit.trackOrders([openedOrder, invoiceOrder].filter((order): order is Order => order !== null));
  }, [cubit, openedOrder, invoiceOrder]);

  const selectedOrder = useMemo(
    () => orders.find((order) => order.id === openedOrder?.id) ?? (openedOrder && state.trackedOrders[openedOrder.id]) ?? openedOrder,
    [openedOrder, orders, state.trackedOrders],
  );

  const visibleOrders = useMemo(
    () => filterOrdersByDate(filterOrdersBySearch(orders, state.search), dateFrom, dateTo),
    [orders, state.search, dateFrom, dateTo],
  );

  // Escalate only unconfirmed orders after ten minutes. Keep the alert visible
  // until the order is confirmed/cancelled; a transient toast could be missed.
  const [alertClock, setAlertClock] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setAlertClock(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  const overdueOrders = useMemo(
    () => orders.filter((order) => order.status === 'pending' && order.createdAt && alertClock - Date.parse(order.createdAt) >= 10 * 60_000),
    [orders, alertClock],
  );
  useEffect(() => {
    if (overdueOrders.length === 0 || document.visibilityState !== 'visible') return;
    let audio: AudioContext | undefined;
    let stopped = false;
    const ring = () => {
      if (stopped || document.visibilityState !== 'visible') return;
      try {
        audio ??= new AudioContext();
        if (audio.state === 'suspended') void audio.resume();
        const now = audio.currentTime;
        // Three longer, alternating alarm blasts instead of the previous tiny
        // single chirp. A strong but bounded gain helps it cut through kitchen
        // noise without clipping the browser audio output.
        const pattern = [
          { offset: 0, duration: 0.48, frequency: 980 },
          { offset: 0.64, duration: 0.48, frequency: 760 },
          { offset: 1.28, duration: 0.82, frequency: 980 },
        ];
        for (const tone of pattern) {
          const oscillator = audio.createOscillator();
          const gain = audio.createGain();
          const start = now + tone.offset;
          oscillator.type = 'square';
          oscillator.frequency.setValueAtTime(tone.frequency, start);
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.58, start + 0.025);
          gain.gain.setValueAtTime(0.58, start + tone.duration - 0.06);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.duration);
          oscillator.connect(gain);
          gain.connect(audio.destination);
          oscillator.start(start);
          oscillator.stop(start + tone.duration);
        }
      } catch {
        // Browser audio may be blocked until the user interacts; the urgent
        // persistent visual alert remains available in that case.
      }
    };
    ring();
    const timer = window.setInterval(ring, 6_000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      void audio?.close();
    };
  }, [overdueOrders.length]);

  // Revenue follows the same definition as the Overview analytics and the
  // commission ledger: cancelled orders never count as sales.
  const billableOrders = useMemo(
    () => state.orders.filter((order) => order.status !== 'cancelled'),
    [state.orders],
  );
  const pageRevenue = useMemo(
    () => billableOrders.reduce((sum, order) => sum + order.total, 0),
    [billableOrders],
  );
  const pageAverage =
    billableOrders.length > 0 ? pageRevenue / billableOrders.length : 0;

  const hasFilters =
    state.search.trim() !== '' ||
    state.statusFilter !== 'all' ||
    state.orderTypeFilter !== 'all' || dateFrom !== '' || dateTo !== '';

  const clearFilters = () => {
    setDateFrom('');
    setDateTo('');
    cubit.setSearch('');
    cubit.setStatusFilter('all');
    cubit.setOrderTypeFilter('all');
  };

  const todayKey = (() => {
    const now = new Date();
    return [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
    ].join('-');
  })();
  const isTodayFilter = dateFrom === todayKey && dateTo === todayKey;
  const showTodayOrders = () => {
    setDateFrom(todayKey);
    setDateTo(todayKey);
  };

  const handleUpdateStatus = async (
    id: string,
    status: OrderStatus,
    driver?: DeliveryDriverData,
  ): Promise<boolean> => {
    const target =
      orders.find((order) => order.id === id) ?? state.trackedOrders[id];
    const ok = await cubit.updateStatus(id, status, driver);
    const failure = cubit.getState().updateError;
    toast(
      ok
        ? t('orders.updateSuccess')
        : failure instanceof ApiError && failure.kind === 'order-stale'
          ? `${t('orders.updateError')} ${t('orders.updateStaleStatus')}`
          : updateFailureMessage(failure, 'orders.updateError', t),
      ok ? 'success' : 'error',
    );
    // A rejected change means the dashboard's copy is out of date (another
    // device moved the order, the server imposed a rule, …). Re-read the real
    // state quietly so the next click is based on the truth.
    if (!ok) void cubit.silentRefresh();
    if (ok && status === 'delivered' && target?.orderType === 'dine_in' && target.tableId) {
      // The table stays unavailable for 30 more minutes, then the watcher
      // re-activates it on the backend automatically.
      startTableTimer(target.tableId, id, 30);
      toast(t('tables.timerStartedAuto'), 'info');
    }
    return ok;
  };

  const handleAssignDriver = async (id: string, driver: DeliveryDriverData): Promise<boolean> => {
    const ok = await cubit.assignDriver(id, driver);
    toast(
      ok
        ? t('orders.driverAssignSuccess')
        : updateFailureMessage(cubit.getState().updateError, 'orders.driverAssignError', t),
      ok ? 'success' : 'error',
    );
    return ok;
  };

  const isForbiddenError =
    state.error instanceof ApiError &&
    (state.error.kind === 'forbidden' || state.error.kind === 'ownership-unverified');

  const storeName = store ? getStoreName(store, locale) : null;
  const from =
    state.totalCount === 0 ? 0 : (state.pageNumber - 1) * state.pageSize + 1;
  const to = Math.min(state.pageNumber * state.pageSize, state.totalCount);


  return (
    <div>
      {overdueOrders.length > 0 && (
        <div className={styles.overdueAlert} role="alert" aria-live="assertive">
          <AlertTriangle size={21} aria-hidden="true" />
          <div>
            <strong>{t('orders.overdueAlertTitle', { count: overdueOrders.length })}</strong>
            <p>{overdueOrders.map((order) => order.orderNumber || `#${order.id.slice(0, 8)}`).join(' · ')}</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => { cubit.setStatusFilter('pending'); void cubit.refresh(); }}>
            {t('orders.overdueAlertAction')}
          </Button>
        </div>
      )}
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

          <div className={styles.workspace} data-open={selectedOrder ? true : undefined}>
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
              <Input type="date" label={t('orders.dateFrom')} value={dateFrom} max={dateTo || undefined} onChange={(event) => setDateFrom(event.target.value)} />
              <Input type="date" label={t('orders.dateTo')} value={dateTo} min={dateFrom || undefined} onChange={(event) => setDateTo(event.target.value)} />
              <div className={styles.quickFilters}>
                <Button
                  variant={isTodayFilter ? 'primary' : 'secondary'}
                  size="sm"
                  aria-pressed={isTodayFilter}
                  onClick={showTodayOrders}
                >
                  {t('orders.today')}
                </Button>
                {hasFilters && (
                  <Button variant="ghost" size="sm" onClick={clearFilters}>
                    {t('orders.clearFilters')}
                  </Button>
                )}
              </div>
            </div>


            <p className={styles.filterHint}>{t('orders.pageFilters')}</p>
            {dateFrom && dateTo && dateFrom > dateTo && <p role="alert">{t('orders.dateInvalid')}</p>}
            <div className={styles.cardGrid}>
              {visibleOrders.map((order, index) => (
                <OrderCard key={order.id} order={order} sequence={(state.pageNumber - 1) * state.pageSize + index + 1} selected={selectedOrder?.id === order.id}
                  onOpen={() => setOpenedOrder(order)}
                  onInvoice={() => setInvoiceOrder(order)}
                  onPrint={() => {
                    const receipt = document.getElementById('receipt-' + order.id);
                    if (receipt) printOrderElement(receipt, 'ticket');
                  }}
                />
              ))}
            </div>
            <div hidden>
              {visibleOrders.map((order) => <div key={order.id} id={'receipt-' + order.id}><OrderReceipt order={order} variant="ticket" /></div>)}
            </div>
            {visibleOrders.length === 0 && <EmptyState
              icon={<SearchX size={24} />} title={t(hasFilters ? 'orders.noResultsTitle' : 'orders.emptyTitle')}
              body={t(hasFilters ? 'orders.noResultsBody' : 'orders.emptyBody')}
              action={hasFilters ? <Button variant="secondary" onClick={clearFilters}>{t('orders.clearFilters')}</Button> : undefined}
            />}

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

          {selectedOrder && (
            <Panel className={styles.detailsPane}>
              <OrderDetailsPanel
                order={selectedOrder}
                updating={state.updatingId === selectedOrder.id}
                onClose={() => setOpenedOrder(null)}
                onUpdateStatus={handleUpdateStatus}
                onAssignDriver={handleAssignDriver}
              />
            </Panel>
          )}
          </div>
        </>
      )}

      {state.refreshError != null && <p role="status">{t('orders.refreshError')}</p>}
      {state.tableSyncError != null && <p role="alert">{t('orders.tableSyncError')}</p>}
      {invoiceOrder && <OrderInvoice order={orders.find((order) => order.id === invoiceOrder.id) ?? state.trackedOrders[invoiceOrder.id] ?? invoiceOrder} onClose={() => setInvoiceOrder(null)} />}
      {selectedOrder && !state.orders.some((order) => order.id === selectedOrder.id) && <p role="status">{t('orders.retained')}</p>}
    </div>
  );
}
