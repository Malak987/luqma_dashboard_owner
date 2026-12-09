import { apiRequest } from '../../../lib/api/client';
import { isApiEnvelope } from '../../../lib/api/envelope';
import { ApiError } from '../../../lib/api/errors';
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

/** GET /api/Offer/GetAll?storeId={verifiedStoreId} — own offers only. */
export async function getOffers(
  scope: OwnerStoreScope | null | undefined,
  signal?: AbortSignal,
): Promise<OfferData[]> {
  const verifiedScope = requireOwnerStoreScope(scope);
  const params = new URLSearchParams({
    storeId: verifiedScope.storeId,
    pageNumber: '1',
    pageSize: '100',
  });
  const response = await apiRequest<unknown>(`/api/Offer/GetAll?${params.toString()}`, { signal });
  if (!isApiEnvelope(response)) throw invalidResponse('Offers GetAll returned an invalid envelope.');
  if (!response.isSucceeded) throw new ApiError('business', 'Offers GetAll failed.');
  const data = response.data as { items?: unknown[] } | unknown[] | null;
  const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : null;
  if (!items) throw invalidResponse('Offers GetAll data is not a list.');
  return items.map((item) => mapOffer(item, verifiedScope));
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
    body: { storeId: verifiedScope.storeId, ...input },
    signal,
  });
  if (isApiEnvelope(response)) {
    if (!response.isSucceeded) throw new ApiError('business', 'Offer Create failed.');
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
    body: input,
    signal,
  });
  if (isApiEnvelope(response) && !response.isSucceeded) {
    throw new ApiError('business', 'Offer Update failed.');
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
