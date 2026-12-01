import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ToastContext } from '../components/feedback/ToastContext';
import { OrdersCubit, initialOrdersState } from '../features/orders/cubit/ordersCubit';
import { useOrdersCubit } from '../features/orders/cubit/useOrdersCubit';
import type { Order } from '../features/orders/domain/order';
import OrdersPage from '../features/orders/OrdersPage';
import { createVerifiedOwnerStoreScope } from '../features/store/domain/ownership';
import { StoreContext } from '../features/store/session/context';
import { I18nContext } from '../i18n/context';
import { en } from '../i18n/en';

vi.mock('../features/orders/cubit/useOrdersCubit', () => ({ useOrdersCubit: vi.fn() }));

const order: Order = {
  id: 'sample-order-id',
  orderNumber: 'ORD-123',
  storeId: null,
  customerName: 'Sample Customer',
  orderType: 'delivery',
  status: 'pending',
  lines: [],
  subtotal: null,
  deliveryFee: null,
  serviceFee: null,
  discount: null,
  total: 300,
  createdAt: null,
  address: null,
  notes: null,
  paymentMethod: null,
};

const result = {
  orders: [order],
  pageNumber: 1,
  pageSize: 10,
  totalCount: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

it('renders the Orders heading and the loaded order reference', () => {
  const cubit = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(result),
    updateOrderStatus: vi.fn(),
  });
  vi.mocked(useOrdersCubit).mockReturnValue({
    cubit,
    state: { ...initialOrdersState, ...result, status: 'success' },
  });
  const markup = renderToStaticMarkup(
    <I18nContext.Provider value={{
      locale: 'en', dir: 'ltr', t: (key) => en[key],
      setLocale: vi.fn(), toggleLocale: vi.fn(),
    }}>
      <ToastContext.Provider value={{ toast: vi.fn(), dismiss: vi.fn() }}>
        <StoreContext.Provider value={{
          store: null, scope: null, status: 'idle', error: null, saving: false, saveError: null,
          reload: vi.fn(), updateStore: vi.fn(), uploadIcon: vi.fn(), clearSaveError: vi.fn(),
        }}>
          <OrdersPage />
        </StoreContext.Provider>
      </ToastContext.Provider>
    </I18nContext.Provider>,
  );
  expect(markup).toMatch(/<h1[^>]*>Orders<\/h1>/);
  expect(markup).toContain('ORD-123');
  expect(markup).toContain('Sample Customer');
});

it('loads orders after effect cleanup and setup with the same store scope', async () => {
  const storeId = '11af08ba-0a33-485c-8c37-2bf190c6ad03';
  const ownerId = 'b7e4c1a9-2d6f-4b8e-9a30-6c5f1d3e7b44';
  const scope = createVerifiedOwnerStoreScope({ storeId, ownerId }, ownerId);
  const getOrders = vi.fn().mockResolvedValue(result);
  const cubit = new OrdersCubit({ getOrders, updateOrderStatus: vi.fn() });

  cubit.setScope(scope);
  cubit.clearScope();
  cubit.setScope(scope);

  expect(getOrders).toHaveBeenCalledTimes(2);
  expect(getOrders.mock.calls[0][2].aborted).toBe(true);
  await vi.waitFor(() => expect(cubit.getState()).toMatchObject({
    status: 'success',
    orders: [order],
  }));
});
