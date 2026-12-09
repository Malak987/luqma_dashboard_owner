import { apiRequest } from '../../../lib/api/client';
import { isApiEnvelope } from '../../../lib/api/envelope';
import { ApiError, extractServerMessage } from '../../../lib/api/errors';
import { isUuid, requireOwnerStoreScope, type OwnerStoreScope } from '../../store/domain/ownership';
import type { OfferData } from '../domain/offer';

function invalidResponse(message = 'Offer response is invalid.'): ApiError {
  return new ApiError('invalid-response', message);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function firstString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return null;
}

function firstNumber(record: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return null;
}

function parseDate(value: string | null): string | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export function mapOffer(value: unknown, scope: OwnerStoreScope): OfferData {
  const record = asRecord(value);
  if (!record) throw invalidResponse('Offer entry is malformed.');
  if (!isUuid(record.id)) throw invalidResponse('Offer entry is missing a valid ID.');
  return {
    id: record.id.trim(),
    storeId: isUuid(record.storeId) ? record.storeId.trim() : scope.storeId,
    code: firstString(record, ['code', 'offerCode']),
    titleAr: firstString(record, ['titleAr']),
    titleEn: firstString(record, ['titleEn', 'title']),
    startDate: parseDate(firstString(record, ['startDate', 'startsAt'])),
    endDate: parseDate(firstString(record, ['endDate', 'endsAt'])),
    discountPercentage: firstNumber(record, ['discountPercentage', 'discount']) ?? 0,
    isFreeDelivery: record.isFreeDelivery === true,
    maxUsage: firstNumber(record, ['maxUsage']),
    usedCount: firstNumber(record, ['usedCount']) ?? 0,
    remainingUsage: firstNumber(record, ['remainingUsage']),
    isActive: record.isActive === true,
    isRunning: record.isRunning === true,
    createdAt: parseDate(firstString(record, ['createdDateTime', 'createdAt'])),
  };
}

export interface OfferSaveInput {
  /** Optional promo code customers type at checkout. */
  code?: string | null;
  titleAr: string;
  titleEn: string;
  startDate: string;
  endDate: string;
  discountPercentage: number;
  isFreeDelivery: boolean;
  /** Backend requires 1..100000; dashboards send 100000 for "unlimited". */
  maxUsage: number;
  isActive: boolean;
}

/**
 * GET /api/Offer/GetAll?storeId=&isActive=&isRunning=&pageNumber=&pageSize=
 * — own offers only. The verified store id always comes from the Owner scope;
 * `isActive` / `isRunning` mirror the Swagger query parameters.
 */
export async function getOffers(
  scope: OwnerStoreScope | null | undefined,
  signal?: AbortSignal,
  query: { isActive?: boolean; isRunning?: boolean; pageNumber?: number; pageSize?: number } = {},
): Promise<OfferData[]> {
  const verifiedScope = requireOwnerStoreScope(scope);
  if (query.pageNumber !== undefined && (!Number.isInteger(query.pageNumber) || query.pageNumber < 1)) {
    throw new ApiError('invalid-request', 'Page number must be a positive integer.');
  }
  if (
    query.pageSize !== undefined &&
    (!Number.isInteger(query.pageSize) || query.pageSize < 1 || query.pageSize > 100)
  ) {
    throw new ApiError('invalid-request', 'Page size must be an integer between 1 and 100.');
  }
  const params = new URLSearchParams({
    storeId: verifiedScope.storeId,
    pageNumber: String(query.pageNumber ?? 1),
    pageSize: String(query.pageSize ?? 100),
  });
  if (typeof query.isActive === 'boolean') params.set('isActive', String(query.isActive));
  if (typeof query.isRunning === 'boolean') params.set('isRunning', String(query.isRunning));
  const response = await apiRequest<unknown>(`/api/Offer/GetAll?${params.toString()}`, { signal });
  if (!isApiEnvelope(response)) throw invalidResponse('Offers GetAll returned an invalid envelope.');
  if (!response.isSucceeded) throw new ApiError('business', 'Offers GetAll failed.');
  const data = response.data as { items?: unknown[] } | unknown[] | null;
  const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : null;
  if (!items) throw invalidResponse('Offers GetAll data is not a list.');
  return items.map((item) => mapOffer(item, verifiedScope));
}

/**
 * Serializes `POST /api/Offer/Create` from the verified `SaveOfferRequest`
 * schema (`additionalProperties: false`): storeId is always taken from the
 * Owner scope and never from the form, `code` is optional, and `maxUsage`
 * must be 1..100000 (the backend rejects 0 with
 * «عدد مرات استخدام العرض يجب أن يكون بين 1 و100000»).
 */
export function serializeSaveOfferRequest(
  scope: OwnerStoreScope | null | undefined,
  input: OfferSaveInput,
  includeStoreId: boolean,
): Record<string, unknown> {
  const body = serializeOfferFields(input);
  if (includeStoreId) {
    const verifiedScope = requireOwnerStoreScope(scope);
    return { storeId: verifiedScope.storeId, ...body };
  }
  return body;
}

/**
 * Serializes `PUT /api/Offer/Update/{id}` from the verified
 * `UpdateOfferRequest` schema — every field nullable, and **no `storeId`**.
 */
export function serializeUpdateOfferRequest(input: OfferSaveInput): Record<string, unknown> {
  return serializeOfferFields(input);
}

function serializeOfferFields(input: OfferSaveInput): Record<string, unknown> {
  const titleAr = input.titleAr.trim();
  const start = Date.parse(input.startDate);
  const end = Date.parse(input.endDate);
  if (titleAr === '') throw new ApiError('invalid-request', 'Offer title is required.');
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    throw new ApiError('invalid-request', 'Offer dates must be valid ISO timestamps.');
  }
  if (end <= start) {
    throw new ApiError('invalid-request', 'Offer end date must be after its start date.');
  }
  if (
    typeof input.discountPercentage !== 'number' ||
    !Number.isFinite(input.discountPercentage) ||
    input.discountPercentage < 0 ||
    input.discountPercentage > 100
  ) {
    throw new ApiError('invalid-request', 'Discount percentage must be between 0 and 100.');
  }
  const maxUsage = Math.min(100000, Math.max(1, Math.floor(input.maxUsage)));
  return {
    // The form already normalizes the code to upper case; the serializer only
    // trims and converts an empty value to null (the schema allows null).
    code: input.code && input.code.trim() !== '' ? input.code.trim() : null,
    titleAr,
    titleEn: input.titleEn.trim() || titleAr,
    startDate: new Date(start).toISOString(),
    endDate: new Date(end).toISOString(),
    discountPercentage: input.discountPercentage,
    isFreeDelivery: input.isFreeDelivery === true,
    maxUsage,
    isActive: input.isActive === true,
  };
}

/**
 * POST /api/Offer/Create — the backend enforces store ownership (400 foreign).
 * Swagger publishes no response schema; when the response carries the new
 * offer's id it is returned so the caller can re-read it via GetById.
 */
export async function createOffer(
  scope: OwnerStoreScope | null | undefined,
  input: OfferSaveInput,
  signal?: AbortSignal,
): Promise<string | null> {
  const verifiedScope = requireOwnerStoreScope(scope);
  const response = await apiRequest<unknown>('/api/Offer/Create', {
    method: 'POST',
    body: serializeSaveOfferRequest(verifiedScope, input, true),
    signal,
  });
  if (isApiEnvelope(response)) {
    if (!response.isSucceeded) {
      throw new ApiError('business', 'Offer Create failed.', undefined, extractServerMessage(response) ?? undefined);
    }
    const data = asRecord(response.data);
    const id = data && (data.id ?? data.offerId);
    return isUuid(id) ? id.trim() : null;
  }
  return null;
}

/** PUT /api/Offer/Update/{id} — full Update body (no storeId). */
export async function updateOffer(
  scope: OwnerStoreScope | null | undefined,
  id: string,
  input: OfferSaveInput,
  signal?: AbortSignal,
): Promise<void> {
  requireOwnerStoreScope(scope);
  if (!isUuid(id)) throw new ApiError('invalid-request', 'Offer ID must be a valid UUID.');
  const response = await apiRequest<unknown>(`/api/Offer/Update/${id.trim()}`, {
    method: 'PUT',
    body: serializeUpdateOfferRequest(input),
    signal,
  });
  if (isApiEnvelope(response) && !response.isSucceeded) {
    throw new ApiError('business', 'Offer Update failed.', undefined, extractServerMessage(response) ?? undefined);
  }
}

/** DELETE /api/Offer/Delete/{id}. */
export async function deleteOffer(
  scope: OwnerStoreScope | null | undefined,
  id: string,
  signal?: AbortSignal,
): Promise<void> {
  requireOwnerStoreScope(scope);
  if (!isUuid(id)) throw new ApiError('invalid-request', 'Offer ID must be a valid UUID.');
  const response = await apiRequest<unknown>(`/api/Offer/Delete/${id.trim()}`, {
    method: 'DELETE',
    signal,
  });
  if (isApiEnvelope(response) && !response.isSucceeded) {
    throw new ApiError('business', 'Offer Delete failed.');
  }
}

/**
 * GET /api/Offer/GetById/{id} — re-reads one offer of the verified store.
 * Used after a mutation so the row shows the server's own values (usage
 * counters, running verdict) instead of the values we sent. The returned
 * offer must belong to the verified store, and its id must match.
 */
export async function getOfferById(
  scope: OwnerStoreScope | null | undefined,
  id: string,
  signal?: AbortSignal,
): Promise<OfferData> {
  const verifiedScope = requireOwnerStoreScope(scope);
  if (!isUuid(id)) throw new ApiError('invalid-request', 'Offer ID must be a valid UUID.');
  const requestedId = id.trim();
  const response = await apiRequest<unknown>(`/api/Offer/GetById/${requestedId}`, { signal });
  if (!isApiEnvelope(response)) throw invalidResponse('Offer GetById returned an invalid envelope.');
  if (!response.isSucceeded) throw new ApiError('business', 'Offer GetById failed.');
  const offer = mapOffer(response.data, verifiedScope);
  if (offer.id.toLowerCase() !== requestedId.toLowerCase()) {
    throw invalidResponse('Offer GetById returned a different offer.');
  }
  if (!isUuid(offer.storeId) || offer.storeId.toLowerCase() !== verifiedScope.storeId.toLowerCase()) {
    throw new ApiError('ownership-unverified', 'The offer belongs to another restaurant.');
  }
  return offer;
}
