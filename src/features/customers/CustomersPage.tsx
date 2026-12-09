import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Ban, RefreshCw, SearchX, ShieldCheck, ShieldQuestion, Users } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { useToast } from '../../components/feedback/ToastContext';
import { useSilentRefresh } from '../../lib/hooks';
import { ApiError } from '../../lib/api/errors';
import { formatCurrency, formatNumber, formatRelativeMinutes } from '../../lib/format';
import { Avatar, Badge, SegmentedControl } from '../../components/ui/Primitives';
import { Button } from '../../components/ui/Button';
import { CompactStats } from '../../components/ui/CompactStats';
import { DataTable, type Column } from '../../components/ui/DataTable';
import { EmptyState, PageHeader, Panel } from '../../components/ui/Panel';
import { Pagination } from '../../components/ui/Pagination';
import { SearchBox } from '../../components/ui/SearchBox';
import { useStore } from '../store/session/context';
import { getAllOrders } from '../orders/api/order.api';
import { confirmUserPhoneNumber, getUserLookups } from '../account/api/account.api';
import { orderPaymentKind } from '../orders/domain/order';
import {
  buildOrderCustomers,
  canConfirmPhone,
  customerMatchesSearch,
  markPhoneConfirmed,
  phoneState,
  type OrderCustomer,
  type PhoneState,
} from './domain/customer';
import styles from './CustomersPage.module.css';

const PAGE_SIZE = 8;

/** Whole minutes since an ISO timestamp; `null` when absent or unparseable. */
function minutesAgo(iso: string | null): number | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  return Math.max(0, Math.round((Date.now() - time) / 60_000));
}
type PhoneFilter = PhoneState | 'all';

/**
 * Store customers.
 *
 * The list is derived **only** from `GET /api/Order/GetAll` for the verified
 * owner store plus `GET /api/Account/GetUserById` for the name/phone of the
 * customers who actually ordered. The store never receives emails, full
 * profiles, or platform-wide customer data — name, phone, payment method and
 * delivery address are the only fields exposed, and every one of them comes
 * from the store's own orders.
 *
 * `POST /api/Account/ConfirmPhoneNumber/{id}` lets the owner mark a customer's
 * phone as verified once they have checked it.
 */
export default function CustomersPage() {
  const { scope } = useStore();
  return <CustomersContent key={scope ? `${scope.ownerId}:${scope.storeId}` : 'unverified'} />;
}

function CustomersContent() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const { scope } = useStore();

  const [customers, setCustomers] = useState<OrderCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [search, setSearch] = useState('');
  const [phoneFilter, setPhoneFilter] = useState<PhoneFilter>('all');
  const [page, setPage] = useState(1);
  const [confirmingKey, setConfirmingKey] = useState<string | null>(null);
  const deferredSearch = useDeferredValue(search);

  const load = useCallback(
    async (silent = false) => {
      if (!scope) return;
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        const orders = await getAllOrders(scope, undefined, { maxPages: 10 });
        const lookups = await getUserLookups(
          orders.flatMap((order) => (order.userId ? [order.userId] : [])),
        );
        setCustomers(buildOrderCustomers(orders, lookups));
      } catch (error) {
        if (!silent) setLoadError(error);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [scope],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useSilentRefresh(() => load(true), { paused: loading || confirmingKey !== null });

  const counts = useMemo(
    () => ({
      all: customers.length,
      confirmed: customers.filter((customer) => phoneState(customer) === 'confirmed').length,
      pending: customers.filter((customer) => phoneState(customer) === 'pending').length,
      unknown: customers.filter((customer) => phoneState(customer) === 'unknown').length,
    }),
    [customers],
  );

  const filtered = useMemo(() => {
    return customers.filter((customer) => {
      if (phoneFilter !== 'all' && phoneState(customer) !== phoneFilter) return false;
      return customerMatchesSearch(customer, deferredSearch);
    });
  }, [customers, deferredSearch, phoneFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const from = filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const to = Math.min(safePage * PAGE_SIZE, filtered.length);

  const totalSpend = useMemo(
    () => customers.reduce((sum, customer) => sum + customer.totalSpend, 0),
    [customers],
  );
  const repeatCustomers = useMemo(
    () => customers.filter((customer) => customer.ordersCount > 1).length,
    [customers],
  );

  const confirm = useCallback(
    async (customer: OrderCustomer) => {
      if (!customer.userId || !canConfirmPhone(customer)) return;
      setConfirmingKey(customer.key);
      try {
        await confirmUserPhoneNumber(customer.userId);
        setCustomers((current) => markPhoneConfirmed(current, customer.key));
        toast(t('customers.phoneConfirmedToast'), 'success');
      } catch (error) {
        // A confirmed server rejection is authoritative — reflect it instead
        // of leaving a pending button that will keep failing.
        if (error instanceof ApiError && error.kind === 'business') {
          setCustomers((current) =>
            current.map((entry) =>
              entry.key === customer.key ? { ...entry, phoneConfirmed: true } : entry,
            ),
          );
          toast(t('customers.phoneAlreadyConfirmedToast'), 'info');
        } else {
          toast(t('customers.confirmPhoneError'), 'error');
        }
      } finally {
        setConfirmingKey(null);
      }
    },
    [t, toast],
  );

  const phoneBadge = (customer: OrderCustomer) => {
    const state = phoneState(customer);
    if (state === 'confirmed') {
      return (
        <Badge tone="success" dot>
          <ShieldCheck size={12} strokeWidth={1.9} aria-hidden="true" /> {t('customers.phoneConfirmed')}
        </Badge>
      );
    }
    if (state === 'pending') {
      return (
        <Badge tone="warning" dot>
          <ShieldQuestion size={12} strokeWidth={1.9} aria-hidden="true" /> {t('customers.phonePending')}
        </Badge>
      );
    }
    return (
      <Badge tone="neutral" dot>
        {t('customers.phoneUnknown')}
      </Badge>
    );
  };

  const confirmButton = (customer: OrderCustomer) => {
    if (phoneState(customer) === 'confirmed') return null;
    if (!customer.userId || !canConfirmPhone(customer)) {
      return <span className={styles.mutedAction}>{t('customers.phoneNoAction')}</span>;
    }
    return (
      <Button
        variant="ghost"
        size="sm"
        loading={confirmingKey === customer.key}
        icon={<ShieldCheck size={14} strokeWidth={1.8} aria-hidden="true" />}
        onClick={() => void confirm(customer)}
      >
        {t('customers.confirmPhone')}
      </Button>
    );
  };

  const paymentLabel = (customer: OrderCustomer) =>
    t(
      ({
        instaPay: 'orders.paymentInstaPay',
        cash: 'orders.paymentCash',
        wallet: 'orders.paymentWallet',
        unknown: 'orders.paymentUnknown',
        other: 'orders.paymentOther',
      } as const)[orderPaymentKind(customer.paymentMethod)],
    );

  const columns: Column<OrderCustomer>[] = [
    {
      key: 'customer',
      header: t('customers.table.customer'),
      render: (customer) => (
        <div className={styles.customerCell}>
          <Avatar
            name={customer.name || customer.phoneNumber || '?'}
            tone={0}
            size="sm"
          />
          <div className={styles.customerCopy}>
            <span className={styles.customerName}>
              {customer.name || t('customers.nameUnavailable')}
            </span>
            <span className={`${styles.phone} force-ltr`}>
              {customer.phoneNumber ?? t('orders.unavailable')}
            </span>
          </div>
        </div>
      ),
    },
    { key: 'phone', header: t('customers.table.phoneStatus'), render: (customer) => phoneBadge(customer) },
    {
      key: 'payment',
      header: t('customers.table.payment'),
      render: (customer) => <span className={styles.cellText}>{paymentLabel(customer)}</span>,
    },
    {
      key: 'address',
      header: t('customers.table.address'),
      render: (customer) => (
        <span className={styles.address} title={customer.address ?? undefined}>
          {customer.address ?? t('orders.unavailable')}
        </span>
      ),
    },
    {
      key: 'orders',
      header: t('customers.table.orders'),
      align: 'center',
      render: (customer) => (
        <span className={styles.orders}>{formatNumber(customer.ordersCount, locale)}</span>
      ),
    },
    {
      key: 'spend',
      header: t('customers.table.spend'),
      align: 'end',
      render: (customer) => (
        <span className={styles.spend}>{formatCurrency(customer.totalSpend, locale)}</span>
      ),
    },
    {
      key: 'lastOrder',
      header: t('customers.table.lastOrder'),
      render: (customer) => (
        <span className={styles.lastOrder}>
          {minutesAgo(customer.lastOrderAt) !== null
            ? formatRelativeMinutes(minutesAgo(customer.lastOrderAt)!, locale)
            : t('orders.unavailable')}
        </span>
      ),
    },
    {
      key: 'action',
      header: t('customers.table.action'),
      align: 'end',
      render: (customer) => confirmButton(customer),
    },
  ];

  const noAccess = !scope;
  const loadFailed = loadError instanceof ApiError;

  return (
    <div>
      <PageHeader
        eyebrow={t('customers.eyebrow')}
        title={t('customers.title')}
        description={t('customers.subtitle')}
        actions={
          <Button
            variant="secondary"
            loading={loading}
            icon={<RefreshCw size={15} strokeWidth={1.8} aria-hidden="true" />}
            onClick={() => void load()}
          >
            {t('orders.refresh')}
          </Button>
        }
      />

      <CompactStats
        items={[
          {
            icon: <Users size={17} strokeWidth={1.8} aria-hidden="true" />,
            label: t('customers.statTotal'),
            value: formatNumber(customers.length, locale),
          },
          {
            icon: <ShieldCheck size={17} strokeWidth={1.8} aria-hidden="true" />,
            label: t('customers.statConfirmed'),
            value: formatNumber(counts.confirmed, locale),
            tone: 'success',
          },
          {
            icon: <Ban size={17} strokeWidth={1.8} aria-hidden="true" />,
            label: t('customers.statRepeat'),
            value: formatNumber(repeatCustomers, locale),
            tone: 'accent',
          },
          {
            icon: <Users size={17} strokeWidth={1.8} aria-hidden="true" />,
            label: t('customers.statSpend'),
            value: formatCurrency(totalSpend, locale),
            tone: 'info',
          },
        ]}
      />

      <p className={styles.privacyNote}>{t('customers.privacyNote')}</p>

      {noAccess || loadFailed ? (
        <EmptyState
          icon={<SearchX size={22} strokeWidth={1.8} aria-hidden="true" />}
          title={t('customers.loadErrorTitle')}
          body={t('customers.loadErrorBody')}
          action={
            <Button variant="secondary" size="sm" onClick={() => void load()}>
              {t('profile.retry')}
            </Button>
          }
        />
      ) : (
        <>
          <div className={styles.filters}>
            <SearchBox
              className={styles.search}
              value={search}
              onChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
              placeholder={t('customers.searchPlaceholder')}
              ariaLabel={t('a11y.search')}
            />
            <SegmentedControl
              ariaLabel={t('customers.phoneFilterLabel')}
              value={phoneFilter}
              onChange={(value) => {
                setPhoneFilter(value);
                setPage(1);
              }}
              options={[
                { value: 'all', label: t('customers.filterAll'), count: counts.all },
                { value: 'confirmed', label: t('customers.phoneConfirmed'), count: counts.confirmed },
                { value: 'pending', label: t('customers.phonePending'), count: counts.pending },
                { value: 'unknown', label: t('customers.phoneUnknown'), count: counts.unknown },
              ]}
            />
          </div>

          <Panel padded={false} className={styles.tableCard}>
            <DataTable
              columns={columns}
              rows={visible}
              rowKey={(customer) => customer.key}
              caption={t('customers.title')}
              empty={
                <EmptyState
                  icon={<SearchX size={22} strokeWidth={1.8} aria-hidden="true" />}
                  title={t('customers.noResultsTitle')}
                  body={
                    loading
                      ? t('customers.loading')
                      : customers.length === 0
                        ? t('customers.noCustomersBody')
                        : t('customers.noResultsBody')
                  }
                  action={
                    customers.length > 0 ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setSearch('');
                          setPhoneFilter('all');
                        }}
                      >
                        {t('orders.clearFilters')}
                      </Button>
                    ) : undefined
                  }
                />
              }
              mobileCard={(customer) => (
                <div className={styles.mobileCustomer}>
                  <div className={styles.mobileTop}>
                    <div className={styles.customerCell}>
                      <Avatar name={customer.name || customer.phoneNumber || '?'} tone={0} />
                      <div className={styles.customerCopy}>
                        <span className={styles.customerName}>
                          {customer.name || t('customers.nameUnavailable')}
                        </span>
                        <span className={`${styles.phone} force-ltr`}>
                          {customer.phoneNumber ?? t('orders.unavailable')}
                        </span>
                      </div>
                    </div>
                    {phoneBadge(customer)}
                  </div>
                  <div className={styles.mobileStats}>
                    <span>
                      <span className={styles.mobileLabel}>{t('customers.table.orders')}</span>
                      {formatNumber(customer.ordersCount, locale)}
                    </span>
                    <span>
                      <span className={styles.mobileLabel}>{t('customers.table.spend')}</span>
                      {formatCurrency(customer.totalSpend, locale)}
                    </span>
                    <span>
                      <span className={styles.mobileLabel}>{t('customers.table.payment')}</span>
                      {paymentLabel(customer)}
                    </span>
                  </div>
                  <p className={styles.mobileAddress}>
                    <span className={styles.mobileLabel}>{t('customers.table.address')}</span>{' '}
                    {customer.address ?? t('orders.unavailable')}
                  </p>
                  <div className={styles.mobileFooter}>{confirmButton(customer)}</div>
                </div>
              )}
            />

            {filtered.length > 0 && (
              <Pagination
                page={safePage}
                pageCount={pageCount}
                onPageChange={setPage}
                from={from}
                to={to}
                total={filtered.length}
              />
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
