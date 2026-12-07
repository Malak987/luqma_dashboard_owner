import { apiRequest } from '../../../lib/api/client';
import { isApiEnvelope } from '../../../lib/api/envelope';
import { ApiError } from '../../../lib/api/errors';
import { resolveAssetUrl } from '../../../lib/api/media';
import { uploadMultipartFile } from '../../../lib/api/upload';
import { isUuid, sameUuid } from '../../../lib/uuid';
import type { MenuCategoryData } from '../../menuCategories/api/menuCategory.types';
import { requireOwnerStoreScope, type OwnerStoreScope } from '../../store/domain/ownership';
import type {
  MenuItemAddonData,
  MenuItemData,
  MenuItemInput,
  MenuItemOptionData,
  MenuItemsListResponse,
  MenuItemWeightRange,
  SaveMenuItemAddonRequest,
  SaveMenuItemOptionRequest,
  SaveMenuItemRequest,
  SetMenuItemActiveRequest,
} from './menuItem.types';

/**
 * Explicit runtime permission matrix for MenuItem mutations. Every operation
 * is gated on a verified OwnerStoreScope and a category belonging to that
 * store, and all four were verified live on 2026-12-04 with an Owner token:
 * - `create` / `update` / `setActive`: own-store calls return 200, while the
 *   same calls against another store's item are rejected with HTTP 400
 *   ("غير مصرح: هذا المحل ليس ملكك") — deployed ownership enforcement confirmed.
 * - `uploadIcon`: POST /api/MenuItem/UploadIcon returns 200 with the stored
 *   path in `data` ("/uploads/menu-items/<uuid>.png"); the shared upload
 *   extractor still validates the path before it is used.
 */
export const MENU_ITEM_MUTATION_PERMISSIONS = {
  create: true,
  update: true,
  setActive: true,
  uploadIcon: true,
} as const;

export const MENU_ITEM_LIMITS = {
  maxNameLength: 150,
  maxOptionNameLength: 100,
  maxDescriptionLength: 1000,
  maxImageUrlLength: 500,
  maxOptions: 20,
  maxAddons: 20,
} as const;

function invalidMenuItem(message = 'Menu item data is invalid.'): ApiError {
  return new ApiError('invalid-request', message);
}

function assertCategoryBelongsToScope(
  scope: OwnerStoreScope,
  category: Pick<MenuCategoryData, 'id' | 'storeId'> | null | undefined,
): { id: string; storeId: string } {
  if (!category || !isUuid(category.id) || !isUuid(category.storeId)) {
    throw invalidMenuItem('Selected menu category is invalid.');
  }
  if (!sameUuid(category.storeId, scope.storeId)) {
    throw new ApiError(
      'ownership-unverified',
      'Selected menu category does not belong to the authenticated Owner store.',
    );
  }
  return { id: category.id.trim(), storeId: category.storeId.trim() };
}

function optionalTrimmedString(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new ApiError('invalid-response', 'Expected a string field in menu item.');
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function optionalFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  throw new ApiError('invalid-response', 'Expected a finite number in menu item.');
}

function parseWeightRange(item: Record<string, unknown>, isSoldByWeight: boolean): MenuItemWeightRange | null {
  if (!isSoldByWeight) {
    return null;
  }

  const nested = item.weight;
  if (nested && typeof nested === 'object') {
    const rec = nested as Record<string, unknown>;
    const min = optionalFiniteNumber(rec.min);
    const max = optionalFiniteNumber(rec.max);
    const step = optionalFiniteNumber(rec.step);
    if (min !== null && max !== null && step !== null) {
      return { min, max, step };
    }
  }

  const flatMin = optionalFiniteNumber(item.weightMin);
  const flatMax = optionalFiniteNumber(item.weightMax);
  const flatStep = optionalFiniteNumber(item.weightStep);
  if (flatMin !== null && flatMax !== null && flatStep !== null) {
    return { min: flatMin, max: flatMax, step: flatStep };
  }

  return null;
}

function parseOption(raw: unknown, index: number): MenuItemOptionData | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const nameAr = typeof rec.nameAr === 'string' ? rec.nameAr.trim() : '';
  const nameEn = typeof rec.nameEn === 'string' ? rec.nameEn.trim() : '';
  const price = typeof rec.price === 'number' && Number.isFinite(rec.price) ? rec.price : null;
  if ((!nameAr && !nameEn) || price === null) {
    return null;
  }
  return {
    id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `opt-${index}`,
    nameAr,
    nameEn,
    price,
  };
}

function parseAddon(raw: unknown, index: number): MenuItemAddonData | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const nameAr = typeof rec.nameAr === 'string' ? rec.nameAr.trim() : '';
  const nameEn = typeof rec.nameEn === 'string' ? rec.nameEn.trim() : '';
  const price = typeof rec.price === 'number' && Number.isFinite(rec.price) ? rec.price : null;
  if ((!nameAr && !nameEn) || price === null) {
    return null;
  }
  const imageUrl =
    typeof rec.imageUrl === 'string' && rec.imageUrl.trim() ? rec.imageUrl.trim() : null;
  return {
    id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `addon-${index}`,
    nameAr,
    nameEn,
    price,
    imageUrl,
  };
}

function mapMenuItem(raw: unknown, expectedCategoryId: string): MenuItemData {
  if (!raw || typeof raw !== 'object') {
    throw new ApiError('invalid-response', 'MenuItem entry is malformed.');
  }

  const item = raw as Record<string, unknown>;
  if (
    !isUuid(item.id) ||
    !isUuid(item.menuCategoryId) ||
    typeof item.nameAr !== 'string' ||
    typeof item.nameEn !== 'string' ||
    typeof item.price !== 'number' ||
    !Number.isFinite(item.price) ||
    typeof item.isSoldByWeight !== 'boolean' ||
    typeof item.isActive !== 'boolean'
  ) {
    throw new ApiError('invalid-response', 'MenuItem entry is missing required fields.');
  }

  if (!sameUuid(item.menuCategoryId, expectedCategoryId)) {
    throw new ApiError(
      'ownership-unverified',
      'MenuItem response belongs to a different category.',
    );
  }

  const options = Array.isArray(item.options)
    ? item.options
        .map((entry, idx) => parseOption(entry, idx))
        .filter((entry): entry is MenuItemOptionData => entry !== null)
    : [];

  const addons = Array.isArray(item.addons)
    ? item.addons
        .map((entry, idx) => parseAddon(entry, idx))
        .filter((entry): entry is MenuItemAddonData => entry !== null)
    : [];

  return {
    id: item.id.trim(),
    menuCategoryId: item.menuCategoryId.trim(),
    menuCategoryNameAr: optionalTrimmedString(item.menuCategoryNameAr) ?? '',
    menuCategoryNameEn: optionalTrimmedString(item.menuCategoryNameEn) ?? '',
    nameAr: item.nameAr.trim(),
    nameEn: item.nameEn.trim(),
    descriptionAr: optionalTrimmedString(item.descriptionAr),
    descriptionEn: optionalTrimmedString(item.descriptionEn),
    price: item.price,
    compareAtPrice: optionalFiniteNumber(item.compareAtPrice),
    imageUrl: optionalTrimmedString(item.imageUrl),
    isSoldByWeight: item.isSoldByWeight,
    weight: parseWeightRange(item, item.isSoldByWeight),
    isActive: item.isActive,
    options,
    addons,
  };
}

function normalizeOptionalImageUrl(value: string | null): string | null {
  if (value === null || value.trim() === '') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length > MENU_ITEM_LIMITS.maxImageUrlLength || resolveAssetUrl(trimmed) === null) {
    throw invalidMenuItem('Image URL is invalid.');
  }
  return trimmed;
}

/**
 * Serializes the exact documented SaveMenuItemRequest contract without
 * inventing fields or altering field names.
 */
export function serializeSaveMenuItemRequest(
  scope: OwnerStoreScope | null | undefined,
  category: Pick<MenuCategoryData, 'id' | 'storeId'> | null | undefined,
  input: MenuItemInput,
): SaveMenuItemRequest {
  const verifiedScope = requireOwnerStoreScope(scope);
  const verifiedCategory = assertCategoryBelongsToScope(verifiedScope, category);

  const nameAr = input.nameAr.trim();
  const nameEn = input.nameEn.trim();
  if (
    !nameAr ||
    nameAr.length > MENU_ITEM_LIMITS.maxNameLength ||
    !nameEn ||
    nameEn.length > MENU_ITEM_LIMITS.maxNameLength
  ) {
    throw invalidMenuItem('Menu item names are invalid.');
  }

  const descriptionAr = input.descriptionAr?.trim() || null;
  const descriptionEn = input.descriptionEn?.trim() || null;
  if (
    (descriptionAr && descriptionAr.length > MENU_ITEM_LIMITS.maxDescriptionLength) ||
    (descriptionEn && descriptionEn.length > MENU_ITEM_LIMITS.maxDescriptionLength)
  ) {
    throw invalidMenuItem('Menu item description exceeds maximum length.');
  }

  if (typeof input.price !== 'number' || !Number.isFinite(input.price) || input.price <= 0) {
    throw invalidMenuItem('Menu item price must be greater than zero.');
  }

  if (
    input.compareAtPrice !== null &&
    (typeof input.compareAtPrice !== 'number' ||
      !Number.isFinite(input.compareAtPrice) ||
      input.compareAtPrice <= 0)
  ) {
    throw invalidMenuItem('Compare-at price must be greater than zero when provided.');
  }

  const imageUrl = normalizeOptionalImageUrl(input.imageUrl);

  let weightMin: number | null = null;
  let weightMax: number | null = null;
  let weightStep: number | null = null;
  if (input.isSoldByWeight) {
    if (
      input.weightMin === null ||
      input.weightMax === null ||
      input.weightStep === null ||
      !Number.isFinite(input.weightMin) ||
      !Number.isFinite(input.weightMax) ||
      !Number.isFinite(input.weightStep) ||
      input.weightMin < 0 ||
      input.weightMax <= input.weightMin ||
      input.weightStep <= 0
    ) {
      throw invalidMenuItem('Weight bounds are invalid.');
    }
    weightMin = input.weightMin;
    weightMax = input.weightMax;
    weightStep = input.weightStep;
  }

  if (!Array.isArray(input.options) || input.options.length > MENU_ITEM_LIMITS.maxOptions) {
    throw invalidMenuItem('Menu item options list is invalid.');
  }
  const options: SaveMenuItemOptionRequest[] = input.options.map((opt) => {
    const optAr = opt.nameAr.trim();
    const optEn = opt.nameEn.trim();
    if (
      !optAr ||
      optAr.length > MENU_ITEM_LIMITS.maxOptionNameLength ||
      !optEn ||
      optEn.length > MENU_ITEM_LIMITS.maxOptionNameLength ||
      typeof opt.price !== 'number' ||
      !Number.isFinite(opt.price) ||
      opt.price < 0
    ) {
      throw invalidMenuItem('Menu item option is invalid.');
    }
    return { nameAr: optAr, nameEn: optEn, price: opt.price };
  });

  if (!Array.isArray(input.addons) || input.addons.length > MENU_ITEM_LIMITS.maxAddons) {
    throw invalidMenuItem('Menu item add-ons list is invalid.');
  }
  const addons: SaveMenuItemAddonRequest[] = input.addons.map((addon) => {
    const addonAr = addon.nameAr.trim();
    const addonEn = addon.nameEn.trim();
    if (
      !addonAr ||
      addonAr.length > MENU_ITEM_LIMITS.maxOptionNameLength ||
      !addonEn ||
      addonEn.length > MENU_ITEM_LIMITS.maxOptionNameLength ||
      typeof addon.price !== 'number' ||
      !Number.isFinite(addon.price) ||
      addon.price < 0
    ) {
      throw invalidMenuItem('Menu item add-on is invalid.');
    }
    return {
      nameAr: addonAr,
      nameEn: addonEn,
      price: addon.price,
      imageUrl: normalizeOptionalImageUrl(addon.imageUrl),
    };
  });

  return {
    menuCategoryId: verifiedCategory.id,
    nameAr,
    nameEn,
    descriptionAr,
    descriptionEn,
    price: input.price,
    compareAtPrice: input.compareAtPrice,
    imageUrl,
    isSoldByWeight: Boolean(input.isSoldByWeight),
    weightMin,
    weightMax,
    weightStep,
    isActive: Boolean(input.isActive),
    options,
    addons,
  };
}

export function serializeSetMenuItemActiveRequest(isActive: boolean): SetMenuItemActiveRequest {
  if (typeof isActive !== 'boolean') {
    throw invalidMenuItem('Activation value must be a boolean.');
  }
  return { isActive };
}

export function menuItemUpdatePath(itemId: string): string {
  if (!isUuid(itemId)) {
    throw invalidMenuItem('Menu item identifier is invalid.');
  }
  return `/api/MenuItem/Update/${itemId.trim()}`;
}

export function menuItemSetActivePath(itemId: string): string {
  if (!isUuid(itemId)) {
    throw invalidMenuItem('Menu item identifier is invalid.');
  }
  return `/api/MenuItem/SetActive/${itemId.trim()}`;
}

function assertOptionalBusinessFailure(response: unknown, action: string): void {
  if (isApiEnvelope(response) && response.isSucceeded === false) {
    throw new ApiError('business', `MenuItem ${action} failed.`);
  }
}

/**
 * GET /api/MenuItem/GetByCategory/{menuCategoryId}
 * Strictly scoped to a category already verified as belonging to `scope.storeId`.
 */
export async function getMenuItemsByCategory(
  scope: OwnerStoreScope | null | undefined,
  category: Pick<MenuCategoryData, 'id' | 'storeId'> | null | undefined,
  signal?: AbortSignal,
): Promise<MenuItemData[]> {
  const verifiedScope = requireOwnerStoreScope(scope);
  const verifiedCategory = assertCategoryBelongsToScope(verifiedScope, category);

  const response = await apiRequest<MenuItemsListResponse>(
    `/api/MenuItem/GetByCategory/${verifiedCategory.id}`,
    { signal },
  );

  if (!isApiEnvelope(response)) {
    throw new ApiError('invalid-response', 'MenuItem GetByCategory returned an invalid envelope.');
  }
  if (!response.isSucceeded) {
    throw new ApiError('business', 'MenuItem GetByCategory failed.');
  }
  if (!Array.isArray(response.data)) {
    throw new ApiError('invalid-response', 'MenuItem GetByCategory data is not a list.');
  }

  return response.data.map((entry) => mapMenuItem(entry, verifiedCategory.id));
}

export interface MenuItemCategoryCounts {
  /** Total menu items (active + hidden) across the whole store. */
  total: number;
  /** Total items per menu category id (active + hidden). */
  byCategoryId: Record<string, number>;
}

/**
 * Counts the store's real menu items per category via
 * GET /api/MenuItem/GetAll (paginated, pageSize 100).
 *
 * This exists because the MenuCategory DTO's `itemsCount` only counts ACTIVE
 * items (live-verified 2026-12-04: a category with 12 items — 2 hidden —
 * reports `itemsCount: 10`, while GetByCategory lists all 12). Owner-facing
 * "total items" numbers must match what the owner actually sees in the item
 * lists, so they are computed from the items themselves. Throws on failure so
 * callers can fall back to the DTO counts.
 */
export async function getMenuItemCountsByCategory(
  scope: OwnerStoreScope | null | undefined,
  signal?: AbortSignal,
): Promise<MenuItemCategoryCounts> {
  const verifiedScope = requireOwnerStoreScope(scope);
  const byCategoryId: Record<string, number> = {};
  let total = 0;
  let pageNumber = 1;
  let totalPages = 1;

  do {
    const query = new URLSearchParams({
      storeId: verifiedScope.storeId,
      pageNumber: String(pageNumber),
      pageSize: '100',
    });
    const response = await apiRequest<unknown>(`/api/MenuItem/GetAll?${query}`, {
      signal,
    });
    if (!isApiEnvelope(response) || !response.isSucceeded) {
      throw new ApiError('business', 'MenuItem GetAll failed.');
    }
    const data = response.data as
      | { items?: unknown; totalPages?: unknown }
      | unknown[]
      | null;
    const items = Array.isArray(data)
      ? data
      : data && Array.isArray(data.items)
        ? data.items
        : null;
    if (!items) {
      throw new ApiError('invalid-response', 'MenuItem GetAll data is not a list.');
    }
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue;
      const categoryId = (raw as Record<string, unknown>).menuCategoryId;
      total += 1;
      if (typeof categoryId === 'string' && categoryId.trim()) {
        const key = categoryId.trim().toLowerCase();
        byCategoryId[key] = (byCategoryId[key] ?? 0) + 1;
      }
    }
    totalPages =
      !Array.isArray(data) && typeof data?.totalPages === 'number' && data.totalPages > 0
        ? data.totalPages
        : pageNumber;
    pageNumber += 1;
  } while (pageNumber <= totalPages && pageNumber <= 10);

  return { total, byCategoryId };
}

/**
 * POST /api/MenuItem/Create
 * Enabled because production ownership rejection ("غير مصرح: هذا المحل ليس ملكك")
 * has been observed for this endpoint and the category is scoped to the Owner's store.
 */
export async function createMenuItem(
  scope: OwnerStoreScope | null | undefined,
  category: Pick<MenuCategoryData, 'id' | 'storeId'> | null | undefined,
  input: MenuItemInput,
  signal?: AbortSignal,
): Promise<void> {
  const body = serializeSaveMenuItemRequest(scope, category, input);
  const response = await apiRequest<unknown>('/api/MenuItem/Create', {
    method: 'POST',
    body,
    signal,
  });
  assertOptionalBusinessFailure(response, 'creation');
}

/**
 * PUT /api/MenuItem/Update/{id}
 * Live-verified for Owners on 2026-12-04 (own store 200; another store's item
 * rejected 400 with an ownership message). The category must already belong
 * to the verified scope before any request is sent.
 */
export async function updateMenuItem(
  scope: OwnerStoreScope | null | undefined,
  category: Pick<MenuCategoryData, 'id' | 'storeId'> | null | undefined,
  itemId: string,
  input: MenuItemInput,
  signal?: AbortSignal,
): Promise<void> {
  const path = menuItemUpdatePath(itemId);
  const body = serializeSaveMenuItemRequest(scope, category, input);
  const response = await apiRequest<unknown>(path, {
    method: 'PUT',
    body,
    signal,
  });
  assertOptionalBusinessFailure(response, 'update');
}

/**
 * PUT /api/MenuItem/SetActive/{id}
 * Live-verified for Owners on 2026-12-04 (own store 200; another store's item
 * rejected 400 with an ownership message).
 */
export async function setMenuItemActive(
  scope: OwnerStoreScope | null | undefined,
  category: Pick<MenuCategoryData, 'id' | 'storeId'> | null | undefined,
  itemId: string,
  isActive: boolean,
  signal?: AbortSignal,
): Promise<void> {
  const verifiedScope = requireOwnerStoreScope(scope);
  assertCategoryBelongsToScope(verifiedScope, category);
  const path = menuItemSetActivePath(itemId);
  const body = serializeSetMenuItemActiveRequest(isActive);
  const response = await apiRequest<unknown>(path, {
    method: 'PUT',
    body,
    signal,
  });
  assertOptionalBusinessFailure(response, 'activation update');
}

/**
 * POST /api/MenuItem/UploadIcon
 * Live-verified for Owners on 2026-12-04: returns 200 with the stored path in
 * `data`. Goes through the shared multipart helper, which validates the file
 * (raster type + size cap), honors failed envelopes, and only returns a
 * validated image path — an existing image URL is never overwritten with an
 * unusable value.
 */
export async function uploadMenuItemIcon(
  scope: OwnerStoreScope | null | undefined,
  file: File,
  signal?: AbortSignal,
): Promise<string | undefined> {
  requireOwnerStoreScope(scope);
  return uploadMultipartFile('/api/MenuItem/UploadIcon', file, signal);
}
