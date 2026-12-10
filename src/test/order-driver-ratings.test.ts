import { expect, it, vi } from 'vitest';
import {
  mapOrder,
  serializeUpdateOrderStatusRequest,
} from '../features/orders/api/order.api';
import { OrdersCubit } from '../features/orders/cubit/ordersCubit';
import { instaPayPaymentState, type Order } from '../features/orders/domain/order';
import {
  canAssignDeliveryDriver,
  requiresDriverBeforeNextStatus,
  updateFailureMessage,
} from '../features/orders/domain/orderStatus';
import { ApiError } from '../lib/api/errors';
import type { DeliveryDriverData } from '../features/deliveryDrivers/api/deliveryDriver.types';
import { createVerifiedOwnerStoreScope } from '../features/store/domain/ownership';
import {
  averageOfRatings,
  mapStoreRatingsPage,
  ratingDistribution,
} from '../features/store/domain/storeRating';

const storeId = '11af08ba-0a33-485c-8c37-2bf190c6ad03';
const ownerId = 'b7e4c1a9-2d6f-4b8e-9a30-6c5f1d3e7b44';
const driverId = '22bf08ba-0a33-485c-8c37-2bf190c6ad09';
const scope = createVerifiedOwnerStoreScope({ storeId, ownerId }, ownerId);

const readyOrder: Order = {
  id: '33cf08ba-0a33-485c-8c37-2bf190c6ad03',
  orderNumber: 'ORD-77',
  storeId,
  customerName: 'Mona Ali',
  customerPhone: '01001234567',
  orderType: 'delivery',
  status: 'ready',
  lines: [{ name: 'Meal', quantity: 1, unitPrice: 100 }],
  subtotal: 100,
  deliveryFee: 15,
  serviceFee: null,
  discount: null,
  total: 115,
  createdAt: '2026-12-02T10:00:00.000Z',
  address: 'Sohag — 15th Street',
  notes: null,
  paymentMethod: 'cash',
  paymentStatus: null,
};

const driver: DeliveryDriverData = {
  id: driverId,
  storeId,
  name: 'Mahmoud Driver',
  phoneNumber: '01007654321',
  motorcycleNumber: 'ABC 123',
  isActive: true,
};

const pageOf = (orders: Order[]) => ({
  orders,
  pageNumber: 1,
  pageSize: 10,
  totalCount: orders.length,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
});

it('serializes UpdateStatus with the enum status and optional driver id', () => {
  // Ready is OrderStatus 3 — assignment must never send a hard-coded 0.
  expect(serializeUpdateOrderStatusRequest('ready')).toEqual({ status: 3 });
  expect(serializeUpdateOrderStatusRequest('ready', driverId)).toEqual({
    status: 3,
    deliveryDriverId: driverId,
  });
  expect(serializeUpdateOrderStatusRequest('on_the_way', driverId)).toEqual({
    status: 4,
    deliveryDriverId: driverId,
  });
  expect(() => serializeUpdateOrderStatusRequest('ready', 'not-a-uuid')).toThrow();
});

it('maps the assigned driver, customer phone and coordinates from an order payload', () => {
  const order = mapOrder({
    id: readyOrder.id,
    storeId,
    orderType: 2,
    status: 3,
    totalAmount: 115,
    customerPhone: '01001234567',
    latitude: 26.55,
    longitude: 31.69,
    deliveryDriver: {
      id: driverId,
      name: 'Mahmoud Driver',
      phoneNumber: '01007654321',
      motorcycleNumber: 'ABC 123',
    },
  });
  expect(order.deliveryDriverId).toBe(driverId);
  expect(order.deliveryDriver?.name).toBe('Mahmoud Driver');
  expect(order.customerPhone).toBe('01001234567');
  expect(order.latitude).toBe(26.55);
  expect(order.longitude).toBe(31.69);
});

it('only allows driver assignment for Ready delivery orders', () => {
  expect(canAssignDeliveryDriver('ready', 'delivery')).toBe(true);
  expect(canAssignDeliveryDriver('preparing', 'delivery')).toBe(false);
  expect(canAssignDeliveryDriver('ready', 'pickup')).toBe(false);
  expect(canAssignDeliveryDriver('on_the_way', 'delivery')).toBe(false);
});

it('assigns a driver through the repository and preserves the Ready status', async () => {
  const assignDriver = vi.fn().mockResolvedValue({
    ...readyOrder,
    deliveryDriverId: driverId,
    deliveryDriver: {
      id: driverId,
      name: driver.name,
      phoneNumber: driver.phoneNumber,
      motorcycleNumber: driver.motorcycleNumber,
    },
  });
  const cubit = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([readyOrder])),
    updateOrderStatus: vi.fn(),
    assignDriver,
  });
  cubit.setScope(scope);
  await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));

  expect(await cubit.assignDriver(readyOrder.id, driver)).toBe(true);
  expect(assignDriver).toHaveBeenCalledWith(scope, readyOrder.id, 'ready', driverId);
  const updated = cubit.getState().orders[0];
  expect(updated.status).toBe('ready');
  expect(updated.deliveryDriverId).toBe(driverId);
  expect(updated.deliveryDriver?.name).toBe('Mahmoud Driver');
  cubit.clearScope();
});

it('rejects inactive drivers, drivers of another store, and non-Ready orders before any request', async () => {
  const assignDriver = vi.fn();
  const cubit = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([readyOrder])),
    updateOrderStatus: vi.fn(),
    assignDriver,
  });
  cubit.setScope(scope);
  await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));

  expect(await cubit.assignDriver(readyOrder.id, { ...driver, isActive: false })).toBe(false);
  expect(
    await cubit.assignDriver(readyOrder.id, {
      ...driver,
      storeId: '44df08ba-0a33-485c-8c37-2bf190c6ad03',
    }),
  ).toBe(false);
  expect(assignDriver).not.toHaveBeenCalled();
  cubit.clearScope();

  const preparing: Order = { ...readyOrder, status: 'preparing' };
  const cubit2 = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([preparing])),
    updateOrderStatus: vi.fn(),
    assignDriver,
  });
  cubit2.setScope(scope);
  await vi.waitFor(() => expect(cubit2.getState().status).toBe('success'));
  expect(await cubit2.assignDriver(preparing.id, driver)).toBe(false);
  expect(assignDriver).not.toHaveBeenCalled();
  cubit2.clearScope();
});

it('keeps the order unchanged when the backend rejects the assignment', async () => {
  const cubit = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([readyOrder])),
    updateOrderStatus: vi.fn(),
    assignDriver: vi.fn().mockRejectedValue(new Error('driver unavailable')),
  });
  cubit.setScope(scope);
  await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));
  expect(await cubit.assignDriver(readyOrder.id, driver)).toBe(false);
  expect(cubit.getState().orders[0].deliveryDriverId).toBeUndefined();
  expect(cubit.getState().orders[0].status).toBe('ready');
  cubit.clearScope();
});

it('preserves the assigned driver when the order advances to OnTheWay', async () => {
  const withDriver: Order = {
    ...readyOrder,
    deliveryDriverId: driverId,
    deliveryDriver: {
      id: driverId,
      name: driver.name,
      phoneNumber: driver.phoneNumber,
      motorcycleNumber: driver.motorcycleNumber,
    },
  };
  const updateOrderStatus = vi.fn().mockResolvedValue({ ...withDriver, status: 'on_the_way' });
  const cubit = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([withDriver])),
    updateOrderStatus,
  });
  cubit.setScope(scope);
  await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));
  expect(await cubit.updateStatus(withDriver.id, 'on_the_way')).toBe(true);
  expect(updateOrderStatus).toHaveBeenCalledWith(
    scope,
    withDriver.id,
    'on_the_way',
    undefined,
    driverId,
  );
  cubit.clearScope();
});

it('maps store ratings defensively and never leaks another store rating', () => {
  const page = mapStoreRatingsPage(
    {
      items: [
        {
          id: 'r1',
          storeId,
          rating: 5,
          comment: 'Great food',
          userName: 'Mona Ali',
          createdAt: '2026-12-01T10:00:00Z',
        },
        { id: 'r2', storeId, rating: 4, comment: null, customerName: 'Omar' },
        {
          id: 'r3',
          storeId: '44df08ba-0a33-485c-8c37-2bf190c6ad03',
          rating: 1,
          comment: 'belongs to another store',
        },
        { id: 'r4', storeId, rating: 99, comment: 'invalid rating' },
      ],
      pageNumber: 1,
      totalPages: 1,
      totalCount: 2,
      hasNextPage: false,
      hasPreviousPage: false,
    },
    scope,
    { pageNumber: 1, pageSize: 10 },
  );
  expect(page.ratings).toHaveLength(2);
  expect(page.ratings[0]).toMatchObject({ rating: 5, comment: 'Great food', authorName: 'Mona Ali' });
  expect(averageOfRatings(page.ratings)).toBe(4.5);
  expect(ratingDistribution(page.ratings)).toEqual([
    { stars: 5, count: 1 },
    { stars: 4, count: 1 },
    { stars: 3, count: 0 },
    { stars: 2, count: 0 },
    { stars: 1, count: 0 },
  ]);
});

it('accepts a delivery order without a driver (driver is chosen at Ready only)', async () => {
  const pending: Order = { ...readyOrder, status: 'pending', deliveryDriverId: undefined, deliveryDriver: undefined };
  const updateOrderStatus = vi.fn().mockResolvedValue({ ...pending, status: 'confirmed' });
  const cubit = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([pending])),
    updateOrderStatus,
  });
  cubit.setScope(scope);
  await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));

  // No driver argument is passed at acceptance, and no driverId is sent.
  expect(await cubit.updateStatus(pending.id, 'confirmed')).toBe(true);
  expect(updateOrderStatus).toHaveBeenCalledWith(scope, pending.id, 'confirmed', undefined, undefined);
  expect(cubit.getState().orders[0].status).toBe('confirmed');
  cubit.clearScope();
});

it('rejects attaching a driver before the order is Ready', async () => {
  const driver = {
    id: driverId,
    storeId,
    name: 'Driver',
    phoneNumber: null,
    motorcycleNumber: null,
    isActive: true,
  } as unknown as Parameters<OrdersCubit['updateStatus']>[2];
  for (const status of ['pending', 'confirmed', 'preparing'] as const) {
    const order: Order = { ...readyOrder, status, deliveryDriverId: undefined, deliveryDriver: undefined };
    const updateOrderStatus = vi.fn();
    const cubit = new OrdersCubit({
      getOrders: vi.fn().mockResolvedValue(pageOf([order])),
      updateOrderStatus,
    });
    cubit.setScope(scope);
    await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));
    const next = status === 'pending' ? 'confirmed' : status === 'confirmed' ? 'preparing' : 'ready';
    expect(await cubit.updateStatus(order.id, next, driver)).toBe(false);
    expect(updateOrderStatus).not.toHaveBeenCalled();
    cubit.clearScope();
  }
});

it('assigns the driver after preparation, and never twice', async () => {
  const ready: Order = { ...readyOrder, status: 'ready', deliveryDriverId: undefined, deliveryDriver: undefined };
  const assignDriver = vi.fn().mockResolvedValue({ ...ready, deliveryDriverId: driverId });
  const cubit = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([ready])),
    updateOrderStatus: vi.fn(),
    assignDriver,
  });
  cubit.setScope(scope);
  await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));
  expect(await cubit.assignDriver(ready.id, driver)).toBe(true);
  expect(assignDriver).toHaveBeenCalledWith(scope, ready.id, 'ready', driverId);
  expect(cubit.getState().orders[0].deliveryDriverId).toBe(driverId);
  // The order keeps its Ready status, and a second driver is refused.
  expect(cubit.getState().orders[0].status).toBe('ready');
  expect(await cubit.assignDriver(ready.id, driver)).toBe(false);
  cubit.clearScope();
});

it('parses a nested address object and its coordinates from an order payload', () => {
  const order = mapOrder({
    id: readyOrder.id,
    storeId,
    orderType: 2,
    status: 3,
    totalAmount: 115,
    address: {
      title: 'Home',
      details: 'Building 4, Floor 2',
      district: 'Girga',
      city: 'Sohag',
      latitude: 26.33,
      longitude: 31.89,
    },
  });
  expect(order.address).toBe('Home, Building 4, Floor 2, Girga, Sohag');
  expect(order.latitude).toBe(26.33);
  expect(order.longitude).toBe(31.89);
});

it('updates an order that is only open from trackedOrders (page/filter changed)', async () => {
  // The Owner opens an order, then the list moves on (another page or filter):
  // the order only survives in `trackedOrders`. The action must still reach
  // the API instead of silently doing nothing.
  const pending: Order = { ...readyOrder, status: 'pending', deliveryDriverId: undefined, deliveryDriver: undefined };
  const other: Order = { ...readyOrder, id: '55ef08ba-0a33-485c-8c37-2bf190c6ad05', status: 'ready' };
  const getOrders = vi.fn()
    .mockResolvedValueOnce(pageOf([pending, other]))
    .mockResolvedValue(pageOf([other]));
  const updateOrderStatus = vi.fn().mockResolvedValue({ ...pending, status: 'confirmed' });
  const cubit = new OrdersCubit({ getOrders, updateOrderStatus });
  cubit.setScope(scope);
  await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));
  cubit.trackOrders([pending]);

  // A reload that no longer contains the opened order.
  await cubit.refresh();
  expect(cubit.getState().orders.some((order) => order.id === pending.id)).toBe(false);
  expect(cubit.getState().trackedOrders[pending.id]?.status).toBe('pending');

  expect(await cubit.updateStatus(pending.id, 'confirmed')).toBe(true);
  expect(updateOrderStatus).toHaveBeenCalledWith(scope, pending.id, 'confirmed', undefined, undefined);
  cubit.clearScope();
});

it('reports a stale status instead of failing silently', async () => {
  const pending: Order = { ...readyOrder, status: 'pending' };
  const updateOrderStatus = vi.fn();
  const cubit = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([pending])),
    updateOrderStatus,
  });
  cubit.setScope(scope);
  await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));

  // Jumping Pending → Ready is not a legal one-step move.
  expect(await cubit.updateStatus(pending.id, 'ready')).toBe(false);
  expect(updateOrderStatus).not.toHaveBeenCalled();
  expect((cubit.getState().updateError as ApiError).kind).toBe('order-stale');
  cubit.clearScope();
});

it('keeps the requested status when the API echoes an older one', async () => {
  const pending: Order = { ...readyOrder, status: 'pending' };
  const cubit = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([pending])),
    // A 200 that still reports Pending must not undo the Owner's action.
    updateOrderStatus: vi.fn().mockResolvedValue({ ...pending, status: 'pending' }),
  });
  cubit.setScope(scope);
  await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));
  expect(await cubit.updateStatus(pending.id, 'confirmed')).toBe(true);
  cubit.clearScope();
});

it('shows the API rejection reason next to the localized failure message', () => {
  const translate = (key: string) => {
    const table: Record<string, string> = {
      'orders.updateError': 'تعذّر تحديث حالة الطلب.',
      'orders.driverAssignError': 'تعذّر إسناد السائق.',
      'orders.serverUnavailable': 'الخدمة متوقفة.',
      'orders.serverReason': 'سبب الرفض من الخادم:',
    };
    return table[key] ?? key;
  };
  const rejected = new ApiError('http', 'boom', 400, 'يجب اختيار سائق التوصيل عند قبول طلب التوصيل');
  expect(updateFailureMessage(rejected, 'orders.updateError', translate)).toBe(
    'تعذّر تحديث حالة الطلب. سبب الرفض من الخادم: يجب اختيار سائق التوصيل عند قبول طلب التوصيل',
  );
  expect(updateFailureMessage(new Error('offline'), 'orders.updateError', translate)).toBe(
    'تعذّر تحديث حالة الطلب.',
  );
  expect(updateFailureMessage(new ApiError('http', 'boom', 500), 'orders.updateError', translate)).toBe(
    'الخدمة متوقفة.',
  );
});

it('advances 0 → 1 → 2 → 3 without any driver, and only blocks 3 → 4', () => {
  // Live API: the whole lifecycle up to Ready is accepted with a null driver.
  for (const status of ['pending', 'confirmed', 'preparing'] as const) {
    expect(requiresDriverBeforeNextStatus(status, 'delivery', false)).toBe(false);
  }
  // Ready → On the way is the single transition that requires one
  // (400 «يجب تعيين سائق التوصيل قبل خروج الطلب للتوصيل»).
  expect(requiresDriverBeforeNextStatus('ready', 'delivery', false)).toBe(true);
  expect(requiresDriverBeforeNextStatus('ready', 'delivery', true)).toBe(false);
  // Pickup / dine-in never pass through "on the way".
  expect(requiresDriverBeforeNextStatus('ready', 'pickup', false)).toBe(false);
  expect(requiresDriverBeforeNextStatus('ready', 'dine_in', false)).toBe(false);
});

it('accepts a delivery order with no driver and reaches Ready step by step', async () => {
  let order: Order = { ...readyOrder, status: 'pending', deliveryDriverId: undefined, deliveryDriver: undefined };
  const updateOrderStatus = vi.fn(
    async (
      _scope: unknown,
      _id: string,
      status: Order['status'],
      _signal?: AbortSignal,
      _driverId?: string | null,
    ) => {
      order = { ...order, status };
      return order;
    },
  );
  const cubit = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([order])),
    updateOrderStatus,
  });
  cubit.setScope(scope);
  await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));

  expect(await cubit.updateStatus(order.id, 'confirmed')).toBe(true);
  expect(cubit.getState().orders[0].status).toBe('confirmed');
  expect(await cubit.updateStatus(order.id, 'preparing')).toBe(true);
  expect(cubit.getState().orders[0].status).toBe('preparing');
  expect(await cubit.updateStatus(order.id, 'ready')).toBe(true);
  expect(cubit.getState().orders[0].status).toBe('ready');

  // Every one of those calls sent `{ status }` with no driver id.
  for (const call of updateOrderStatus.mock.calls) {
    expect(call[4]).toBeUndefined();
  }

  // Dispatching without a driver is refused locally with a precise reason.
  expect(await cubit.updateStatus(order.id, 'on_the_way')).toBe(false);
  expect((cubit.getState().updateError as ApiError).kind).toBe('order-rule');
  expect(cubit.getState().orders[0].status).toBe('ready');
  cubit.clearScope();
});

it('dispatches Ready → On the way by sending the selected driver in the same request', async () => {
  // Mirrors the verified live call: { status: 4, deliveryDriverId } → 200.
  const ready = { ...readyOrder, status: 'ready' as const, deliveryDriverId: undefined, deliveryDriver: undefined };
  const updateOrderStatus = vi.fn().mockResolvedValue({
    ...ready,
    status: 'on_the_way',
    deliveryDriverId: driverId,
    deliveryDriver: { id: driverId, name: driver.name },
  });
  const cubit = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([ready])),
    updateOrderStatus,
  });
  cubit.setScope(scope);
  await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));

  expect(await cubit.updateStatus(ready.id, 'on_the_way', driver)).toBe(true);
  expect(updateOrderStatus).toHaveBeenCalledWith(scope, ready.id, 'on_the_way', undefined, driverId);
  expect(cubit.getState().orders[0].status).toBe('on_the_way');
  expect(cubit.getState().orders[0].deliveryDriverId).toBe(driverId);
  cubit.clearScope();
});

it('finishes and cancels a dispatched order without resending the driver', async () => {
  // The driver travels with 3 → 4 only; the terminal steps are plain updates.
  const onTheWay: Order = {
    ...readyOrder,
    status: 'on_the_way',
    deliveryDriverId: driverId,
    deliveryDriver: {
      id: driverId,
      name: driver.name,
      phoneNumber: driver.phoneNumber,
      motorcycleNumber: driver.motorcycleNumber,
    },
  };
  const updateOrderStatus = vi.fn(
    async (_scope: unknown, _id: string, status: Order['status']) => ({ ...onTheWay, status }),
  );
  const cubit = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([onTheWay])),
    updateOrderStatus,
  });
  cubit.setScope(scope);
  await vi.waitFor(() => expect(cubit.getState().status).toBe('success'));

  expect(await cubit.updateStatus(onTheWay.id, 'delivered')).toBe(true);
  expect(updateOrderStatus).toHaveBeenLastCalledWith(
    scope, onTheWay.id, 'delivered', undefined, undefined,
  );
  expect(cubit.getState().orders[0].status).toBe('delivered');
  cubit.clearScope();

  const ready: Order = {
    ...readyOrder,
    deliveryDriverId: driverId,
    deliveryDriver: {
      id: driverId,
      name: driver.name,
      phoneNumber: driver.phoneNumber,
      motorcycleNumber: driver.motorcycleNumber,
    },
  };
  const cancelUpdate = vi.fn(async (_scope: unknown, _id: string, status: Order['status']) => ({ ...ready, status }));
  const cubit2 = new OrdersCubit({
    getOrders: vi.fn().mockResolvedValue(pageOf([ready])),
    updateOrderStatus: cancelUpdate,
  });
  cubit2.setScope(scope);
  await vi.waitFor(() => expect(cubit2.getState().status).toBe('success'));
  expect(await cubit2.updateStatus(ready.id, 'cancelled')).toBe(true);
  expect(cancelUpdate).toHaveBeenLastCalledWith(scope, ready.id, 'cancelled', undefined, undefined);
  cubit2.clearScope();
});

it('classifies the InstaPay settlement status from the API payload', () => {
  expect(instaPayPaymentState('paid')).toBe('paid');
  expect(instaPayPaymentState('Confirmed')).toBe('paid');
  expect(instaPayPaymentState('pending')).toBe('unpaid');
  expect(instaPayPaymentState('unpaid')).toBe('unpaid');
  expect(instaPayPaymentState(null)).toBe('unknown');
  expect(instaPayPaymentState('')).toBe('unknown');
});

it('maps the InstaPay payment status from the order payload', () => {
  const nested = mapOrder({
    id: readyOrder.id,
    storeId,
    orderType: 2,
    status: 1,
    totalAmount: 115,
    instaPayPayment: { storeId, status: 'paid' },
  });
  expect(nested.paymentMethod).toBe('instaPay');
  expect(nested.paymentStatus).toBe('paid');

  const flat = mapOrder({
    id: readyOrder.id,
    storeId,
    orderType: 2,
    status: 1,
    totalAmount: 115,
    paymentMethod: 'instaPay',
    paymentStatus: 'pending',
  });
  expect(flat.paymentStatus).toBe('pending');

  const cash = mapOrder({
    id: readyOrder.id,
    storeId,
    orderType: 2,
    status: 1,
    totalAmount: 115,
    paymentMethod: 'cash',
  });
  expect(cash.paymentStatus).toBeNull();
});
