/**
 * One store offer (GET/POST /api/Offer/*): a discount percentage and/or
 * free delivery, valid in a date window with an optional usage cap.
 * Customers apply it at Checkout (`offerId`); the order then carries
 * `discountAmount`. `isRunning` is the server verdict (active + inside
 * the window + usage left).
 */
export interface OfferData {
  id: string;
  storeId: string;
  /** Customer-entered promo code (`SaveOfferRequest.code`), when set. */
  code: string | null;
  titleAr: string | null;
  titleEn: string | null;
  startDate: string | null;
  endDate: string | null;
  discountPercentage: number;
  isFreeDelivery: boolean;
  maxUsage: number | null;
  usedCount: number;
  remainingUsage: number | null;
  isActive: boolean;
  isRunning: boolean;
  createdAt: string | null;
}

export type OfferWindowStatus = 'running' | 'scheduled' | 'ended' | 'off';

export function offerWindowStatus(
  offer: Pick<OfferData, 'isActive' | 'isRunning' | 'startDate' | 'endDate'>,
  now = Date.now(),
): OfferWindowStatus {
  if (offer.isRunning) return 'running';
  if (!offer.isActive) return 'off';
  if (offer.startDate && Date.parse(offer.startDate) > now) return 'scheduled';
  if (offer.endDate && Date.parse(offer.endDate) <= now) return 'ended';
  return 'off';
}

export function offerTitle(offer: Pick<OfferData, 'titleAr' | 'titleEn' | 'id'>, locale: 'ar' | 'en'): string {
  return (locale === 'ar' ? offer.titleAr || offer.titleEn : offer.titleEn || offer.titleAr) ?? offer.id;
}
