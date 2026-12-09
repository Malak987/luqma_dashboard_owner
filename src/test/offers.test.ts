import { afterEach, expect, it, vi } from 'vitest';
import {
  createOffer,
  getOfferById,
  getOffers,
  mapOffer,
  serializeSaveOfferRequest,
  serializeUpdateOfferRequest,
} from '../features/offers/api/offer.api';
import { offerWindowStatus } from '../features/offers/domain/offer';
import { configureApiAuth, resetApiAuth } from '../lib/api/client';
import { createVerifiedOwnerStoreScope } from '../features/store/domain/ownership';

const ownerId = 'b7e4c1a9-2d6f-4b8e-9a30-6c5f1d3e7b44';
const storeId = '11af08ba-0a33-485c-8c37-2bf190c6ad03';
const offerId = '7ddbaf9e-33fa-4d70-b3ec-1d60bf90864b';
const scope = createVerifiedOwnerStoreScope({ storeId, ownerId }, ownerId);

afterEach(() => {
  vi.unstubAllGlobals();
  resetApiAuth();
});

it('maps an offer DTO and computes its window status', () => {
  const offer = mapOffer(
    {
      id: offerId,
      storeId,
      titleAr: 'خصم 20%',
      titleEn: '20% off',
      startDate: '2026-12-06T12:57:04.459Z',
      endDate: '2026-12-12T12:57:04.459Z',
      discountPercentage: 20,
      isFreeDelivery: true,
      maxUsage: 15,
      usedCount: 3,
      remainingUsage: 12,
      isActive: true,
      isRunning: true,
      createdDateTime: '2026-12-06T12:57:53.985883Z',
    },
    scope,
  );
  expect(offer.discountPercentage).toBe(20);
  expect(offer.remainingUsage).toBe(12);
  expect(offerWindowStatus(offer)).toBe('running');
  expect(offerWindowStatus({ ...offer, isRunning: false, isActive: false })).toBe('off');
  expect(
    offerWindowStatus({ ...offer, isRunning: false, startDate: '2027-01-01T00:00:00.000Z' }),
  ).toBe('scheduled');
});

it('creates offers with the verified storeId only', async () => {
  configureApiAuth({ getToken: () => 'synthetic-test-token' });
  let sentBody: unknown = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toContain('/api/Offer/Create');
      sentBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({ message: 'ok', data: { id: offerId }, isSucceeded: true, timestamp: '' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }),
  );
  await createOffer(scope, {
    titleAr: 'خصم',
    titleEn: 'Off',
    startDate: '2026-12-06T00:00:00.000Z',
    endDate: '2026-12-12T00:00:00.000Z',
    discountPercentage: 15,
    isFreeDelivery: false,
    maxUsage: 1,
    isActive: true,
  });
  expect((sentBody as { storeId: string }).storeId).toBe(storeId);
});

it('lists own offers from Offer/GetAll scoped by storeId', async () => {
  configureApiAuth({ getToken: () => 'synthetic-test-token' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      expect(url).toContain('/api/Offer/GetAll');
      expect(url).toContain(`storeId=${storeId}`);
      return new Response(
        JSON.stringify({
          message: 'ok',
          data: { items: [{ id: offerId, storeId, discountPercentage: 20, isActive: true, isRunning: true }], totalPages: 1 },
          isSucceeded: true,
          timestamp: '',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }),
  );
  const offers = await getOffers(scope);
  expect(offers).toHaveLength(1);
  expect(offers[0].id).toBe(offerId);
});

it('sends the promo code and reads an offer back from GetById, rejecting a foreign store', async () => {
  configureApiAuth({ getToken: () => 'synthetic-test-token' });
  let createBody: Record<string, unknown> | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/Offer/Create')) {
        createBody = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({ message: 'ok', data: { id: offerId }, isSucceeded: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      expect(url).toContain(`/api/Offer/GetById/${offerId}`);
      return new Response(
        JSON.stringify({
          message: 'ok',
          data: {
            id: offerId,
            storeId,
            code: 'LUQMA20',
            discountPercentage: 20,
            maxUsage: 15,
            usedCount: 3,
            isActive: true,
            isRunning: true,
          },
          isSucceeded: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }),
  );

  const createdId = await createOffer(scope, {
    code: 'luqma20',
    titleAr: 'خصم',
    titleEn: 'Off',
    startDate: '2026-12-06T00:00:00.000Z',
    endDate: '2026-12-12T00:00:00.000Z',
    discountPercentage: 20,
    isFreeDelivery: false,
    maxUsage: 15,
    isActive: true,
  });
  expect(createdId).toBe(offerId);
  expect(createBody!.code).toBe('luqma20');
  expect(createBody!.storeId).toBe(storeId);

  const fresh = await getOfferById(scope, offerId);
  expect(fresh.code).toBe('LUQMA20');
  expect(fresh.usedCount).toBe(3);

  // A response for another restaurant is rejected, never rendered.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(
        JSON.stringify({
          message: 'ok',
          data: { id: offerId, storeId: 'ffffffff-ffff-4fff-8fff-ffffffffffff', discountPercentage: 5 },
          isSucceeded: true,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ),
  );
  await expect(getOfferById(scope, offerId)).rejects.toMatchObject({
    kind: 'ownership-unverified',
  });
});

const input = {
  code: ' luqma20 ',
  titleAr: 'خصم 20%',
  titleEn: '',
  startDate: '2026-12-06T12:00:00.000Z',
  endDate: '2026-12-12T12:00:00.000Z',
  discountPercentage: 20,
  isFreeDelivery: true,
  maxUsage: 0,
  isActive: true,
};

it('serializes SaveOfferRequest exactly as Swagger declares it (storeId from the scope only)', () => {
  const body = serializeSaveOfferRequest(scope, input, true);
  // additionalProperties: false → no extra keys are ever sent.
  expect(Object.keys(body).sort()).toEqual([
    'code', 'discountPercentage', 'endDate', 'isActive', 'isFreeDelivery',
    'maxUsage', 'startDate', 'storeId', 'titleAr', 'titleEn',
  ]);
  expect(body.storeId).toBe(storeId);
  expect(body.code).toBe('luqma20');
  expect(body.endDate).toBe('2026-12-12T12:00:00.000Z');
  // The form's empty English title falls back to the Arabic one.
  expect(body.titleEn).toBe('خصم 20%');
  // maxUsage 0 is rejected by the backend → clamped into 1..100000.
  expect(body.maxUsage).toBe(1);
  expect(serializeSaveOfferRequest(scope, { ...input, maxUsage: 500000 }, true).maxUsage).toBe(100000);
});

it('serializes UpdateOfferRequest without a storeId (nullable schema has no store field)', () => {
  const body = serializeUpdateOfferRequest(input);
  expect(body.storeId).toBeUndefined();
  expect(body.titleAr).toBe('خصم 20%');
});

it('rejects an offer body the backend would refuse before sending it', () => {
  expect(() => serializeUpdateOfferRequest({ ...input, titleAr: '  ' })).toThrow();
  expect(() => serializeUpdateOfferRequest({ ...input, endDate: '2020-01-01T00:00:00.000Z' })).toThrow();
  expect(() => serializeUpdateOfferRequest({ ...input, discountPercentage: 120 })).toThrow();
});

it('passes the Swagger GetAll filters (isActive / isRunning) and keeps the scope storeId', async () => {
  configureApiAuth({ getToken: () => 'synthetic-test-token' });
  const fetch = vi.fn(async () => new Response(
    JSON.stringify({ isSucceeded: true, data: { items: [] } }),
    { status: 200 },
  ));
  vi.stubGlobal('fetch', fetch);
  await getOffers(scope, undefined, { isRunning: true, pageNumber: 2, pageSize: 25 });
  const url = new URL((fetch.mock.calls[0] as unknown as [string])[0]);
  expect(url.pathname).toBe('/api/Offer/GetAll');
  expect(url.searchParams.get('storeId')).toBe(storeId);
  expect(url.searchParams.get('isRunning')).toBe('true');
  expect(url.searchParams.get('pageNumber')).toBe('2');
  expect(url.searchParams.get('pageSize')).toBe('25');
});

it('shows the API rejection reason when Offer Update is refused', async () => {
  configureApiAuth({ getToken: () => 'synthetic-test-token' });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(
    JSON.stringify({
      isSucceeded: false,
      data: null,
      message: 'عدد مرات استخدام العرض يجب أن يكون بين 1 و100000',
    }),
    { status: 200 },
  )));
  await expect(createOffer(scope, input)).rejects.toMatchObject({
    serverMessage: 'عدد مرات استخدام العرض يجب أن يكون بين 1 و100000',
  });
});
