import { ApiError } from '../../../lib/api/errors';
import { AuthError } from '../../auth/domain/session';

export interface OwnerProfile {
  id: string;
  name: string;
  email: string;
  phoneNumber: string;
  address: string;
  role: 'Owner';
  emailConfirmed: boolean;
  /**
   * Phone verification as reported by the API. `null` means the endpoint did
   * not publish a boolean for it — the UI must then not claim anything.
   */
  phoneConfirmed: boolean | null;
  isArchived: boolean;
  createAt: string;
  updateAt: string;
}

/**
 * Maps the supplied GetProfile example. Swagger provides no response schema, so
 * only the identity fields are strict; optional display fields fall back safely.
 * A non-Owner role is an authorization failure, not a parse failure.
 */
export function mapOwnerProfile(data: unknown): OwnerProfile {
  if (!data || typeof data !== 'object') {
    throw new ApiError('invalid-response', 'GetProfile returned no profile object.');
  }

  const candidate = data as Record<string, unknown>;
  if (candidate.role !== 'Owner') {
    throw new AuthError('role-not-allowed');
  }

  if (
    typeof candidate.id !== 'string' ||
    candidate.id.trim() === '' ||
    typeof candidate.name !== 'string' ||
    candidate.name.trim() === '' ||
    typeof candidate.email !== 'string' ||
    candidate.email.trim() === '' ||
    (candidate.phoneNumber !== null && typeof candidate.phoneNumber !== 'string') ||
    (candidate.address !== null && typeof candidate.address !== 'string') ||
    typeof candidate.emailConfirmed !== 'boolean' ||
    typeof candidate.isArchived !== 'boolean' ||
    typeof candidate.createAt !== 'string' ||
    typeof candidate.updateAt !== 'string'
  ) {
    throw new ApiError('invalid-response', 'GetProfile is missing required profile fields.');
  }

  const phoneConfirmed = [
    'phoneNumberConfirmed',
    'isPhoneNumberConfirmed',
    'isPhoneConfirmed',
    'phoneConfirmed',
  ].reduce<boolean | null>((found, key) => {
    if (found !== null) return found;
    return typeof candidate[key] === 'boolean' ? (candidate[key] as boolean) : null;
  }, null);

  return {
    id: candidate.id,
    name: candidate.name,
    email: candidate.email,
    phoneNumber: candidate.phoneNumber ?? '',
    address: candidate.address ?? '',
    role: 'Owner',
    emailConfirmed: candidate.emailConfirmed,
    phoneConfirmed,
    isArchived: candidate.isArchived,
    createAt: candidate.createAt,
    updateAt: candidate.updateAt,
  };
}
