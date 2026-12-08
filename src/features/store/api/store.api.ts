import { apiRequest } from '../../../lib/api/client';
import { isApiEnvelope } from '../../../lib/api/envelope';
import { ApiError } from '../../../lib/api/errors';
import { createFileFormData, extractUploadedPath } from '../../../lib/api/upload';
import {
  requireOwnerStoreScope,
  isUuid,
  type OwnerStoreScope,
} from '../domain/ownership';
import { mapOwnerStore, type OwnerStore } from '../domain/store';
import { mapStoreRatingsPage, type StoreRatingsPage } from '../domain/storeRating';
import type {
  OwnerStoreUpdateRequest,
  PriceLevel,
  SetStoreActiveRequest,
  StoreDetailsResponse,
} from './store.types';

/**
 * Explicit runtime permission gate for Owner Store mutations.
 * Store updates target only the authenticated Owner's verified Login Store ID.
 * Icon upload stays blocked pending separate authorization evidence. SetActive
 * is also scoped to the verified store.
 */
export const OWNER_STORE_MUTATION_PERMISSIONS = {
  update: true,
  uploadIcon: false,
  setActive: true,
} as const;

export type StoreUpdateExecutor = (
  scope: OwnerStoreScope | null | undefined,
  request: OwnerStoreUpdateRequest,
  signal?: AbortSignal,
) => Promise<void>;

export type StoreIconUploadExecutor = (
  scope: OwnerStoreScope | null | undefined,
  file: File,
  signal?: AbortSignal,
) => Promise<string | undefined>;

/**
 * GET /api/Store/GetById/{id} — loads only the restaurant associated with the
 * authenticated Owner's trusted Login Store ID. Never calls Store/GetAll.
 */
export async function getStoreById(
  scope: OwnerStoreScope | null | undefined,
  signal?: AbortSignal,
): Promise<OwnerStore> {
  const verifiedScope = requireOwnerStoreScope(scope);
  const response = await apiRequest<StoreDetailsResponse>(
    `/api/Store/GetById/${verifiedScope.storeId}`,
    { signal },
  );

  if (!isApiEnvelope(response)) {
    throw new ApiError('invalid-response', 'GetById returned an invalid envelope.');
  }
  if (!response.isSucceeded) {
    throw new ApiError('business', 'GetById failed.');
  }
  if (!response.data) {
    throw new ApiError('invalid-response', 'GetById returned no restaurant data.');
  }

  return mapOwnerStore(response.data, verifiedScope);
}

/**
 * GET /api/Store/Ratings/{id}?pageNumber=&pageSize= — customer ratings and
 * comments for the authenticated Owner's own restaurant only. The store id
 * always comes from the verified Login scope, never from user input, and
 * ratings belonging to another store are dropped by the mapper.
 */
export async function getStoreRatings(
  scope: OwnerStoreScope | null | undefined,
  pageNumber = 1,
  pageSize = 10,
  signal?: AbortSignal,
): Promise<StoreRatingsPage> {
  const verifiedScope = requireOwnerStoreScope(scope);
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new ApiError('invalid-request', 'Ratings pagination is invalid.');
  }
  const query = new URLSearchParams({
    pageNumber: String(pageNumber),
    pageSize: String(pageSize),
  });
  const response = await apiRequest<unknown>(
    `/api/Store/Ratings/${verifiedScope.storeId}?${query.toString()}`,
    { signal },
  );
  if (!isApiEnvelope(response)) {
    throw new ApiError('invalid-response', 'Ratings returned an invalid envelope.');
  }
  if (!response.isSucceeded) {
    throw new ApiError('business', 'Ratings request failed.');
  }
  return mapStoreRatingsPage(response.data, verifiedScope, { pageNumber, pageSize });
}

function invalidStoreUpdate(): ApiError {
  return new ApiError('invalid-request', 'Store update fields are invalid.');
}

function isFiniteOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isNonNegativeIntegerOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0);
}

function isStringArrayOrNull(value: unknown): value is string[] | null {
  return (
    value === null ||
    (Array.isArray(value) && value.every((item) => typeof item === 'string'))
  );
}

function isPriceLevel(value: unknown): value is PriceLevel {
  return value === 1 || value === 2 || value === 3;
}

function isNullableUuid(value: unknown): value is string | null {
  return value === null || isUuid(value);
}

function assertStoreUpdate(value: unknown): asserts value is OwnerStoreUpdateRequest {
  if (!value || typeof value !== 'object') {
    throw invalidStoreUpdate();
  }

  const candidate = value as Record<string, unknown>;
  const strings = [
    candidate.nameAr,
    candidate.nameEn,
    candidate.phoneNumber,
    candidate.address,
    candidate.descriptionAr,
    candidate.descriptionEn,
  ];

  if (
    strings.some((item) => typeof item !== 'string') ||
    (candidate.iconUrl !== null && typeof candidate.iconUrl !== 'string') ||
    !isNullableUuid(candidate.mainCategoryId) ||
    (candidate.openTime !== null && typeof candidate.openTime !== 'string') ||
    (candidate.closeTime !== null && typeof candidate.closeTime !== 'string') ||
    !isPriceLevel(candidate.priceLevel) ||
    !isNonNegativeIntegerOrNull(candidate.deliveryTimeMinutes) ||
    !isFiniteOrNull(candidate.deliveryFee) ||
    (candidate.taxPercentage !== undefined && !isFiniteOrNull(candidate.taxPercentage)) ||
    (candidate.isPickup !== undefined && typeof candidate.isPickup !== 'boolean') ||
    (candidate.isDineIn !== undefined && typeof candidate.isDineIn !== 'boolean') ||
    (candidate.isDelivery !== undefined && typeof candidate.isDelivery !== 'boolean') ||
    (candidate.instaPayNumber !== undefined && typeof candidate.instaPayNumber !== 'string') ||
    (candidate.instaPayName !== undefined && typeof candidate.instaPayName !== 'string') ||
    (candidate.instaPayPaymentLink !== undefined && typeof candidate.instaPayPaymentLink !== 'string') ||
    !isFiniteOrNull(candidate.latitude) ||
    !isFiniteOrNull(candidate.longitude) ||
    !isStringArrayOrNull(candidate.cuisineIds) ||
    !isStringArrayOrNull(candidate.imageUrls)
  ) {
    throw invalidStoreUpdate();
  }

  if (
    (candidate.cuisineIds && !candidate.cuisineIds.every((id) => isUuid(id))) ||
    (candidate.imageUrls && !candidate.imageUrls.every((url) => url.trim() !== ''))
  ) {
    throw invalidStoreUpdate();
  }
}

/**
 * Builds only the documented, non-sensitive Store update properties. The
 * owner identity, password, and activation state are intentionally never read
 * from input and never serialized.
 */
export function serializeOwnerStoreUpdate(
  scope: OwnerStoreScope | null | undefined,
  request: OwnerStoreUpdateRequest,
): OwnerStoreUpdateRequest {
  requireOwnerStoreScope(scope);
  assertStoreUpdate(request);

  return {
    nameAr: request.nameAr,
    nameEn: request.nameEn,
    phoneNumber: request.phoneNumber,
    address: request.address,
    iconUrl: request.iconUrl,
    descriptionAr: request.descriptionAr,
    descriptionEn: request.descriptionEn,
    mainCategoryId: request.mainCategoryId,
    openTime: request.openTime,
    closeTime: request.closeTime,
    priceLevel: request.priceLevel,
    deliveryTimeMinutes: request.deliveryTimeMinutes,
    deliveryFee: request.deliveryFee,
    ...(request.taxPercentage !== undefined ? { taxPercentage: request.taxPercentage } : {}),
    ...(request.isPickup !== undefined ? { isPickup: request.isPickup } : {}),
    ...(request.isDineIn !== undefined ? { isDineIn: request.isDineIn } : {}),
    ...(request.isDelivery !== undefined ? { isDelivery: request.isDelivery } : {}),
    ...(request.instaPayNumber !== undefined ? { instaPayNumber: request.instaPayNumber } : {}),
    ...(request.instaPayName !== undefined ? { instaPayName: request.instaPayName } : {}),
    ...(request.instaPayPaymentLink !== undefined ? { instaPayPaymentLink: request.instaPayPaymentLink } : {}),
    latitude: request.latitude,
    longitude: request.longitude,
    cuisineIds: request.cuisineIds,
    imageUrls: request.imageUrls,
  };
}

export type StoreOwnerOperation = 'update' | 'uploadIcon';

function ownerOperationUnavailable(operation: StoreOwnerOperation): ApiError {
  const labels: Record<StoreOwnerOperation, string> = {
    update: 'Store update',
    uploadIcon: 'Store icon upload',
  };

  return new ApiError(
    'forbidden',
    `${labels[operation]} is not available for Owner accounts.`,
  );
}

/** The exact body required by PUT /api/Store/SetActive/{id}. */
export function serializeStoreActiveRequest(value: unknown): SetStoreActiveRequest {
  if (!value || typeof value !== 'object' || typeof (value as Record<string, unknown>).isActive !== 'boolean') {
    throw new ApiError('invalid-request', 'Store activation state is invalid.');
  }

  return { isActive: (value as SetStoreActiveRequest).isActive };
}

/** Builds PUT /api/Store/Update/{id} strictly from a verified OwnerStoreScope. */
export function storeUpdatePath(scope: OwnerStoreScope | null | undefined): string {
  return `/api/Store/Update/${requireOwnerStoreScope(scope).storeId}`;
}

/**
 * Builds the activation path only from the verified Owner Login scope.
 */
export function storeActivePath(scope: OwnerStoreScope | null | undefined): string {
  return `/api/Store/SetActive/${requireOwnerStoreScope(scope).storeId}`;
}

/**
 * Prepares the multipart FormData payload for POST /api/Store/UploadIcon using
 * the exact documented `File` field name without inventing undocumented file
 * size or MIME restrictions. Rejects non-File or empty 0-byte inputs.
 */
export function prepareStoreIconUpload(
  scope: OwnerStoreScope | null | undefined,
  file: unknown,
): FormData {
  requireOwnerStoreScope(scope);
  if (typeof File === 'undefined' || !(file instanceof File) || file.size === 0) {
    throw new ApiError('invalid-request', 'The selected file is invalid.');
  }
  return createFileFormData(file);
}

/**
 * Parses a POST /api/Store/UploadIcon response strictly via the shared upload
 * extractor. Rejects failed envelopes and returns undefined for undocumented or
 * unsafe values so an existing valid iconUrl is always preserved.
 */
export function parseStoreUploadIconResponse(response: unknown): string | undefined {
  if (isApiEnvelope(response) && response.isSucceeded === false) {
    throw new ApiError('business', 'Store icon upload failed.');
  }
  return extractUploadedPath(response);
}

/** PUT /api/Store/SetActive/{id} with `{ isActive }` for the verified Owner store. */
export async function setOwnerStoreActive(
  scope: OwnerStoreScope | null | undefined,
  isActive: boolean,
  signal?: AbortSignal,
): Promise<void> {
  const verifiedScope = requireOwnerStoreScope(scope);
  const body = serializeStoreActiveRequest({ isActive });
  const response = await apiRequest<unknown>(storeActivePath(verifiedScope), {
    method: 'PUT',
    body,
    signal,
  });

  if (isApiEnvelope(response) && !response.isSucceeded) {
    throw new ApiError('business', 'Store activation update failed.');
  }
}

/**
 * POST /api/Store/UploadIcon. File validation and multipart construction are
 * shared with MenuCategory uploads, but the Owner operation is deliberately
 * blocked because the reviewed backend source authorizes Store UploadIcon for
 * Admin/SuperAdmin only and the deployed response contract is incomplete.
 */
export async function uploadOwnerStoreIcon(
  scope: OwnerStoreScope | null | undefined,
  file: File,
  signal?: AbortSignal,
): Promise<string | undefined> {
  prepareStoreIconUpload(scope, file);
  void signal;
  throw ownerOperationUnavailable('uploadIcon');
}

/** PUT /api/Store/Update/{id} using the authenticated Owner's verified store scope. */
export async function updateOwnerStore(
  scope: OwnerStoreScope | null | undefined,
  request: OwnerStoreUpdateRequest,
  signal?: AbortSignal,
): Promise<void> {
  const verifiedScope = requireOwnerStoreScope(scope);
  const body = serializeOwnerStoreUpdate(verifiedScope, request);
  const response = await apiRequest<unknown>(storeUpdatePath(verifiedScope), {
    method: 'PUT',
    body,
    signal,
  });
  if (isApiEnvelope(response) && !response.isSucceeded) {
    throw new ApiError('business', 'Store update failed.');
  }
}
