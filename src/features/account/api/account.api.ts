import { apiRequest } from '../../../lib/api/client';
import { isApiEnvelope } from '../../../lib/api/envelope';
import { ApiError } from '../../../lib/api/errors';
import { isUuid, sameUuid } from '../../../lib/uuid';
import { PHONE_CONFIRMED_KEYS, type UserLookup } from './account.types';

/**
 * A store only ever needs the customer's **name** and **phone number** to
 * fulfil an order. Every other field the backend may return for
 * `GetUserById` (email, address, role, archive flag, timestamps) is dropped
 * at this boundary and never reaches the UI, a cache, the export, or a log.
 */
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

function readPhoneConfirmed(record: Record<string, unknown>): boolean | null {
  for (const key of PHONE_CONFIRMED_KEYS) {
    const value = record[key];
    if (typeof value === 'boolean') return value;
  }
  return null;
}

export function mapUser(value: unknown): UserLookup {
  const record = asRecord(value);
  if (!record) throw new ApiError('invalid-response', 'User entry is malformed.');
  if (!isUuid(record.id)) throw new ApiError('invalid-response', 'User entry has no valid ID.');
  return {
    id: record.id.trim(),
    name: firstString(record, ['name', 'userName', 'customerName']) ?? '',
    phoneNumber: firstString(record, ['phoneNumber', 'phone', 'mobileNumber']),
    phoneConfirmed: readPhoneConfirmed(record),
  };
}

/**
 * `GET /api/Account/GetUserById/{id}` — resolves the name and phone of one
 * customer of the store's own orders. The returned ID must match the one
 * requested: a different identity is rejected rather than displayed.
 */
export async function getUserById(
  id: string,
  signal?: AbortSignal,
): Promise<UserLookup> {
  if (!isUuid(id)) {
    throw new ApiError('invalid-request', 'User ID must be a valid UUID.');
  }
  const requestedId = id.trim();
  const response = await apiRequest<unknown>(`/api/Account/GetUserById/${requestedId}`, { signal });
  if (!isApiEnvelope(response)) {
    throw new ApiError('invalid-response', 'GetUserById returned an invalid envelope.');
  }
  if (!response.isSucceeded) {
    throw new ApiError('business', 'GetUserById failed.');
  }
  const user = mapUser(response.data);
  if (!sameUuid(user.id, requestedId)) {
    throw new ApiError('invalid-response', 'GetUserById returned a different user.');
  }
  return user;
}

/**
 * Bounded, de-duplicated batch lookup used when a page of orders needs the
 * customer name/phone. Failures are isolated per customer: a missing or
 * forbidden customer leaves that row's phone empty instead of failing the
 * whole list, and no alternative identity source (GetAllUsers…) is used.
 */
export async function getUserLookups(
  ids: string[],
  signal?: AbortSignal,
): Promise<Map<string, UserLookup>> {
  const unique = [...new Set(ids.filter((id) => isUuid(id)).map((id) => id.trim()))];
  const results = new Map<string, UserLookup>();
  await Promise.all(
    unique.map(async (id) => {
      try {
        results.set(id, await getUserById(id, signal));
      } catch {
        // Leave this customer unresolved — never substitute another record.
      }
    }),
  );
  return results;
}

/**
 * `POST /api/Account/ConfirmPhoneNumber/{id}` — marks the customer's phone as
 * verified. Swagger documents no request body and no response schema; a
 * returned envelope that reports failure is treated as a business failure.
 * Success is only reported when the API confirms it.
 */
export async function confirmUserPhoneNumber(
  id: string,
  signal?: AbortSignal,
): Promise<void> {
  if (!isUuid(id)) {
    throw new ApiError('invalid-request', 'User ID must be a valid UUID.');
  }
  const response = await apiRequest<unknown>(
    `/api/Account/ConfirmPhoneNumber/${id.trim()}`,
    { method: 'POST', signal },
  );
  if (isApiEnvelope(response) && response.isSucceeded === false) {
    throw new ApiError('business', 'ConfirmPhoneNumber failed.');
  }
}
