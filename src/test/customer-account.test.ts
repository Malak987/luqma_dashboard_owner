import { afterEach, expect, it, vi } from 'vitest';
import {
  confirmUserPhoneNumber,
  getUserById,
  getUserLookups,
  mapUser,
} from '../features/account/api/account.api';
import {
  buildOrderCustomers,
  canConfirmPhone,
  customerMatchesSearch,
  markPhoneConfirmed,
  phoneState,
} from '../features/customers/domain/customer';
import type { Order } from '../features/orders/domain/order';
import { configureApiAuth, resetApiAuth } from '../lib/api/client';

const customerId = 'a5b4c3d2-1111-4222-8333-444455556666';
const otherId = 'b6c5d4e3-7777-4888-9999-aaaabbbbcccc';

afterEach(() => {
  vi.unstubAllGlobals();
  resetApiAuth();
});

function envelope(data: unknown) {
  return new Response(
    JSON.stringify({ message: 'ok', data, isSucceeded: true, timestamp: '' }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function order(overrides: Partial<Order>): Order {
  return {
    id: 'o1',
    orderNumber: null,
    storeId: null,
    customerName: '',
    orderType: 'delivery',
    status: 'delivered',
    lines: [],
    subtotal: null,
    deliveryFee: null,
    serviceFee: null,
    discount: null,
    total: 100,
    createdAt: null,
    address: null,
    notes: null,
    paymentMethod: null,
  paymentStatus: null,
    ...overrides,
  } as Order;
}

it('GetUserById keeps only name + phone and rejects a different identity', async () => {
  configureApiAuth({ getToken: () => 'synthetic-token' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      expect(url).toBe(`https://luqma-api.runasp.net/api/Account/GetUserById/${customerId}`);
      return envelope({
        id: customerId,
        name: 'Sara Customer',
        email: 'should-never-be-read@example.com',
        address: 'private home',
        phoneNumber: '01000000000',
        role: 'User',
        phoneNumberConfirmed: true,
        isArchived: false,
      });
    }),
  );
  const user = await getUserById(customerId);
  expect(user.name).toBe('Sara Customer');
  expect(user.phoneNumber).toBe('01000000000');
  expect(user.phoneConfirmed).toBe(true);
  // Nothing beyond the whitelisted contact fields is carried forward.
  expect(Object.keys(user).sort()).toEqual(['id', 'name', 'phoneConfirmed', 'phoneNumber']);
});

it('rejects a GetUserById response for a different user', async () => {
  configureApiAuth({ getToken: () => 'synthetic-token' });
  vi.stubGlobal('fetch', vi.fn(async () => envelope({ id: otherId, name: 'Other', phoneNumber: '1' })));
  await expect(getUserById(customerId)).rejects.toMatchObject({ kind: 'invalid-response' });
});

it('keeps unresolved customers unresolved instead of failing the batch', async () => {
  configureApiAuth({ getToken: () => 'synthetic-token' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.endsWith(customerId)
        ? envelope({ id: customerId, name: 'Found', phoneNumber: '01011112222' })
        : new Response(JSON.stringify({ message: 'nope', isSucceeded: false }), { status: 200 }),
    ),
  );
  const lookups = await getUserLookups([customerId, otherId, 'not-a-uuid']);
  expect(lookups.get(customerId)?.name).toBe('Found');
  expect(lookups.has(otherId)).toBe(false);
});

it('confirm phone posts to the documented route with no body', async () => {
  configureApiAuth({ getToken: () => 'synthetic-token' });
  let seen: { url: string; method?: string; body?: unknown } | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      seen = { url, method: init?.method, body: init?.body };
      return envelope(null);
    }),
  );
  await confirmUserPhoneNumber(customerId);
  expect(seen).not.toBeNull();
  expect(seen!.url).toBe(
    `https://luqma-api.runasp.net/api/Account/ConfirmPhoneNumber/${customerId}`,
  );
  expect(seen!.method).toBe('POST');
  expect(seen!.body).toBeUndefined();
});

it('treats a failed ConfirmPhoneNumber envelope as a business failure', async () => {
  configureApiAuth({ getToken: () => 'synthetic-token' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(
        JSON.stringify({ message: 'الرقم مؤكد بالفعل', data: null, isSucceeded: false }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ),
  );
  await expect(confirmUserPhoneNumber(customerId)).rejects.toMatchObject({ kind: 'business' });
});

it('never reports a phone flag the API did not publish', () => {
  expect(mapUser({ id: customerId, name: 'X', phoneNumber: '010' }).phoneConfirmed).toBeNull();
  expect(phoneState({ phoneConfirmed: null })).toBe('unknown');
  expect(phoneState({ phoneConfirmed: false })).toBe('pending');
  expect(phoneState({ phoneConfirmed: true })).toBe('confirmed');
});

it('builds store customers only from the store orders and merges verified contact data', () => {
  const lookups = new Map([[customerId, { id: customerId, name: 'Sara', phoneNumber: '01099998888', phoneConfirmed: null }]]);
  const customers = buildOrderCustomers(
    [
      order({
        id: 'o1',
        userId: customerId,
        customerName: '',
        total: 120,
        createdAt: '2026-12-01T10:00:00.000Z',
        address: 'Sohag, El Horeya st',
        paymentMethod: 'cash',
      }),
      order({
        id: 'o2',
        userId: customerId,
        total: 80,
        createdAt: '2026-12-05T10:00:00.000Z',
        paymentMethod: 'instaPay',
      }),
      order({ id: 'o3', userId: null, customerName: 'Walk-in', customerPhone: '0111', total: 50 }),
    ],
    lookups,
  );

  const sara = customers.find((customer) => customer.userId === customerId)!;
  expect(sara.name).toBe('Sara');
  expect(sara.phoneNumber).toBe('01099998888');
  expect(sara.ordersCount).toBe(2);
  expect(sara.totalSpend).toBe(200);
  expect(sara.lastOrderAt).toBe('2026-12-05T10:00:00.000Z');
  // latest order decides payment method / address shown
  expect(sara.paymentMethod).toBe('instaPay');
  expect(sara.address).toBeNull();

  const walkIn = customers.find((customer) => customer.userId === null)!;
  expect(walkIn.name).toBe('Walk-in');
  expect(walkIn.phoneNumber).toBe('0111');
  expect(walkIn.phoneConfirmed).toBeNull();
  // A customer without a user id cannot have their phone confirmed.
  expect(canConfirmPhone(walkIn)).toBe(false);
});

it('searches only by name and phone, and confirmation is applied explicitly', () => {
  const [customer] = buildOrderCustomers([
    order({ id: 'o1', userId: customerId, customerName: 'Sara', customerPhone: '0100', total: 10 }),
  ]);
  expect(customerMatchesSearch(customer, 'sar')).toBe(true);
  expect(customerMatchesSearch(customer, '0100')).toBe(true);
  expect(customerMatchesSearch(customer, 'email@example.com')).toBe(false);

  expect(canConfirmPhone({ phoneConfirmed: null, phoneNumber: '0100', userId: customerId })).toBe(true);
  expect(canConfirmPhone({ phoneConfirmed: true, phoneNumber: '0100', userId: customerId })).toBe(false);
  expect(canConfirmPhone({ phoneConfirmed: false, phoneNumber: '', userId: customerId })).toBe(false);

  const [confirmed] = markPhoneConfirmed([customer], customer.key);
  expect(phoneState(confirmed)).toBe('confirmed');
});
