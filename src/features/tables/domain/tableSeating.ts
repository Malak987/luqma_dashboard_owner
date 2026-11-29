import type { TranslationKey } from '../../../i18n/en';

export type TableSeatingTier = 'chairs' | 'booth' | 'doubleBooth' | 'banquet';

export const TABLE_TIER_LABEL_KEY: Record<TableSeatingTier, TranslationKey> = {
  chairs: 'tables.tierChairs',
  booth: 'tables.tierBooth',
  doubleBooth: 'tables.tierDoubleBooth',
  banquet: 'tables.tierBanquet',
};

/**
 * Resolves the top-down seating illustration tier from table capacity:
 * - 1–2 seats: bistro table + chairs
 * - 3–4 seats: rectangular table + booth sofa & chairs
 * - 5–6 seats: long table + two opposing sofas (double booth)
 * - 7+ seats: banquet table + two long sofas & end chairs
 */
export function getTableSeatingTier(capacity: number): TableSeatingTier {
  const normalized = Number.isFinite(capacity) ? Math.max(1, Math.floor(capacity)) : 1;
  if (normalized <= 2) {
    return 'chairs';
  }
  if (normalized <= 4) {
    return 'booth';
  }
  if (normalized <= 6) {
    return 'doubleBooth';
  }
  return 'banquet';
}
