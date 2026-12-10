import type { ApiEnvelope } from '../../../lib/api/envelope';

/**
 * Read-only cuisine item returned by GET /api/Cuisine/GetAll.
 *
 * `mainCategoryId` is the link the store owner picks from: the Super Admin
 * creates cuisines under a main category, and the owner only chooses which of
 * those cuisines describe their restaurant (PUT /api/Store/Update `cuisineIds`).
 */
export interface CuisineData {
  id: string;
  nameAr: string;
  nameEn: string;
  imageUrl?: string | null;
  iconUrl?: string | null;
  displayOrder?: number;
  isActive: boolean;
  mainCategoryId?: string | null;
}

export type CuisineResponse = ApiEnvelope<CuisineData[]>;
