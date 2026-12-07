
## تحصيل crash fix (2026-12-03)

- Root cause: `formatDate`/`formatShortDate` appended `T00:00:00Z` to full
  ISO timestamps (`collectedAt`, `lastCollectedAt`, `createdAt`), producing
  Invalid Date → `RangeError` while rendering commission history — the
  whole console appeared to fall over. Formatters now accept date-only and
  full timestamps and degrade to "—"; route `ErrorBoundary`s are keyed by
  pathname so one bad screen can never stick to the rest of the console.
  Regression tests use the exact live commission payloads.
