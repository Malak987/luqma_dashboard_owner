export type ApiErrorKind =
  | 'network'
  | 'timeout'
  | 'http'
  | 'unauthorized'
  | 'forbidden'
  | 'invalid-response'
  | 'business'
  | 'invalid-request'
  | 'ownership-unverified'
  /** The order moved on elsewhere: the status the UI showed is out of date. */
  | 'order-stale'
  /** A local order rule refused the action (driver before Ready, etc.). */
  | 'order-rule'
  | 'unknown';

/**
 * Safe, normalized error metadata. Response bodies, tokens, passwords, and
 * server stack traces are deliberately never attached to this error.
 */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  /**
   * The rejection reason the API itself reported (`message` / `title` from the
   * response body). It is operator-facing text only — never a token, stack
   * trace, or customer record — and it is truncated before being shown.
   */
  readonly serverMessage?: string;

  constructor(kind: ApiErrorKind, message: string, status?: number, serverMessage?: string) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.serverMessage = serverMessage;
  }
}

/** Longest server rejection we are willing to show in a toast. */
export const SERVER_MESSAGE_MAX_LENGTH = 220;

/**
 * Extracts the human-readable rejection from an API error body, e.g.
 * `{ message: "يجب اختيار سائق…", isSucceeded: false }` or a ProblemDetails
 * payload (`title` / `errors`). Returns null when nothing usable is present.
 */
export function extractServerMessage(body: unknown): string | null {
  if (!body || typeof body !== 'object') {
    return null;
  }
  const record = body as Record<string, unknown>;
  const candidates = [record.message, record.title, record.detail, record.error];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '') {
      return candidate.trim().slice(0, SERVER_MESSAGE_MAX_LENGTH);
    }
  }
  const errors = record.errors;
  if (errors && typeof errors === 'object') {
    for (const value of Object.values(errors as Record<string, unknown>)) {
      if (Array.isArray(value)) {
        const first = value.find((item) => typeof item === 'string' && item.trim() !== '');
        if (typeof first === 'string') return first.trim().slice(0, SERVER_MESSAGE_MAX_LENGTH);
      }
      if (typeof value === 'string' && value.trim() !== '') {
        return value.trim().slice(0, SERVER_MESSAGE_MAX_LENGTH);
      }
    }
  }
  return null;
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}
