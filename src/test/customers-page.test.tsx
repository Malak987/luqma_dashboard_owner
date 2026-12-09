import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { ToastContext } from '../components/feedback/ToastContext';
import CustomersPage from '../features/customers/CustomersPage';
import type { Order } from '../features/orders/domain/order';
import { StoreContext } from '../features/store/session/context';
import { createVerifiedOwnerStoreScope } from '../features/store/domain/ownership';
import { I18nContext } from '../i18n/context';
import { en } from '../i18n/en';

const storeId = '11af08ba-0a33-485c-8c37-2bf190c6ad03';
const ownerId = 'b7e4c1a9-2d6f-4b8e-9a30-6c5f1d3e7b44';
const customerId = 'a5b4c3d2-1111-4222-8333-444455556666';

const order = {
  id: '9f8e7d6c-5b4a-4321-8765-0a1b2c3d4e5f',
  orderNumber: 'ORD-1',
  storeId,
  customerName: '',
  userId: customerId,
  customerPhone: null,
  orderType: 'delivery',
  status: 'delivered',
  lines: [],
  subtotal: null,
  deliveryFee: null,
  serviceFee: null,
  discount: null,
  total: 250,
  createdAt: '2026-12-01T10:00:00.000Z',
  address: 'Sohag, El Horeya st',
  notes: null,
  paymentMethod: 'cash',
  paymentStatus: null,
} as unknown as Order;

function render(envelope: unknown) {
  return new Response(JSON.stringify(envelope), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderPage(scope: ReturnType<typeof createVerifiedOwnerStoreScope> | null) {
  return renderToStaticMarkup(
    <I18nContext.Provider
      value={{
        locale: 'en',
        dir: 'ltr',
        t: (key) => en[key],
        setLocale: vi.fn(),
        toggleLocale: vi.fn(),
      }}
    >
      <ToastContext.Provider value={{ toast: vi.fn(), dismiss: vi.fn() }}>
        <StoreContext.Provider
          value={{
            store: null,
            scope,
            status: 'idle',
            error: null,
            saving: false,
            saveError: null,
            reload: vi.fn(),
            updateStore: vi.fn(),
            uploadIcon: vi.fn(),
            clearSaveError: vi.fn(),
          }}
        >
          <MemoryRouter>
            <CustomersPage />
          </MemoryRouter>
        </StoreContext.Provider>
      </ToastContext.Provider>
    </I18nContext.Provider>,
  );
}

it('renders the customers page shell with no store scope and shows no customer data', () => {
  const markup = renderPage(null);
  expect(markup).toMatch(/<h1[^>]*>Customers<\/h1>/);
  // Without a verified store scope the page must not fetch or invent rows.
  expect(markup).not.toContain('ORD-1');
  expect(markup).toContain(en['customers.privacyNote']);
});

it('derives store customers from the store orders without exposing email', async () => {
  const scope = createVerifiedOwnerStoreScope({ storeId, ownerId }, ownerId);
  const fetchMock = vi.fn(async (url: string) => {
    if (url.includes('/api/Order/GetAll')) {
      return render({
        message: 'ok',
        data: { items: [order], totalCount: 1, totalPages: 1, pageNumber: 1 },
        isSucceeded: true,
      });
    }
    if (url.includes('/api/Account/GetUserById/')) {
      return render({
        message: 'ok',
        data: {
          id: customerId,
          name: 'Sara Customer',
          phoneNumber: '01000000000',
          email: 'leak@example.com',
          address: 'customer private home',
          phoneNumberConfirmed: true,
        },
        isSucceeded: true,
      });
    }
    throw new Error(`unexpected ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  const { configureApiAuth, resetApiAuth } = await import('../lib/api/client');
  configureApiAuth({ getToken: () => 'synthetic-token' });

  try {
    const { getAllOrders } = await import('../features/orders/api/order.api');
    const { getUserLookups } = await import('../features/account/api/account.api');
    const { buildOrderCustomers, phoneState } = await import('../features/customers/domain/customer');

    const orders = await getAllOrders(scope);
    const lookups = await getUserLookups(orders.flatMap((entry) => (entry.userId ? [entry.userId] : [])));
    const customers = buildOrderCustomers(orders, lookups);

    expect(customers).toHaveLength(1);
    const [customer] = customers;
    expect(customer.name).toBe('Sara Customer');
    expect(customer.phoneNumber).toBe('01000000000');
    expect(customer.paymentKind).toBe('cash');
    expect(customer.address).toBe('Sohag, El Horeya st');
    expect(phoneState(customer)).toBe('confirmed');
    // Nothing outside the allowed fields exists on the model at all.
    expect(Object.keys(customer)).not.toContain('email');
    expect(JSON.stringify(customer)).not.toContain('leak@example.com');
    expect(JSON.stringify(customer)).not.toContain('customer private home');
  } finally {
    resetApiAuth();
    vi.unstubAllGlobals();
  }
});
