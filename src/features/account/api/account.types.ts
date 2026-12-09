/**
 * Contract types for the customer-identity endpoints the store legitimately
 * needs to fulfil its own orders:
 *
 * - `GET  /api/Account/GetUserById/{id}`
 * - `POST /api/Account/ConfirmPhoneNumber/{id}`
 *
 * Swagger publishes no response schema for either operation, so only the
 * fields the store actually needs (name + phone) are read out of the payload.
 * Email, address, role internals, timestamps, and archive flags are never
 * copied into dashboard state, even when the API returns them.
 */
export interface UserLookup {
  id: string;
  name: string;
  phoneNumber: string | null;
  /**
   * Server-reported phone verification when (and only when) the payload
   * actually carries a boolean for it; otherwise `null` = unknown.
   */
  phoneConfirmed: boolean | null;
}

/** Keys that could carry a phone-confirmation flag if the backend publishes one. */
export const PHONE_CONFIRMED_KEYS = [
  'phoneNumberConfirmed',
  'isPhoneNumberConfirmed',
  'isPhoneConfirmed',
  'phoneConfirmed',
] as const;
