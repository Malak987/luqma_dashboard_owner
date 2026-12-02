# Owner Orders integration

The supplied OWNER_API_ORDER_DELIVERY_TABLES_AR.md contract, measured on 2026-12-02, is the authority for Order values and response shapes. The repository Swagger snapshot predates Orders. A read-only attempt to fetch current Swagger returned HTTP 403. No live API mutations were used for development or verification.

## Implemented

- The existing Owner scope, API client, Cubit, dialogs and localization are reused.
- Correct type serialization is pickup 0, dine-in/table 1, delivery 2.
- Loaded pages sort newest first. Missing dates sort last with stable input ordering.
- Silent refresh runs every minute while visible and stops on unmount. Requests are serialized, obsolete responses ignored, unchanged order objects reused, and refresh failures retain the current list.
- Details and invoices preserve the selected order when it leaves the current result page. Such retained details represent the last received snapshot.
- API item add-ons, option IDs and table names are displayed. Missing unit prices are explicitly unavailable.
- Status updates consume the full returned OrderDto. Owner actions allow forward transitions and cancellation only while pending. Terminal orders cannot change.
- Table deactivation follows successful confirmation from pending and checks the table against the verified store first. Existing inactive tables are skipped. The mutation lock spans both operations. A partial failure is reported and the confirmed order remains confirmed.
- Invoice dialogs, separate invoice actions, quick print and A5 print layout use the same receipt. Arabic and English direction are preserved.

## Backend gaps and limits

- OrderDto has userId but no customer name/phone, full address, payment details or coordinates. Existing optional values are rendered when supplied. Customer fallback is explicit. AddressId cannot be resolved through an undocumented endpoint.
- No coordinate fields or Owner address lookup are documented. No QR is generated. The receipt states that the customer location is unavailable. The backend must supply owner-authorized latitude/longitude before a validated Google Maps QR can be implemented.
- Item prices and option names are absent from the supplied measured DTO. The UI renders available names, quantities and add-on prices, and labels missing item prices. It cannot reconstruct a fully itemized financial invoice from these responses.
- No driver assignment endpoint, driverId on OrderDto, or availability semantics exist. Driver management remains the existing employee registry. At Ready, delivery orders explain the gap. No selectable Active-only list is used. Backend must add an owner-authorized assignment operation, server-side Ready validation, availability and assigned driver data.
- Status history is absent. The timeline shows the current status and inferred lifecycle position, with an explicit note. It cannot establish which statuses were actually traversed because backend jumps are allowed.
- Server-side sort is undocumented. Newest-first ordering is guaranteed within the returned page only. Globally correct pagination requires a backend newest-first ordering guarantee.
- Status update and table deactivation are separate API transactions. A network failure can leave a confirmed order with an active table. The UI reports it for correction in Tables management. Backend should perform atomic reservation confirmation with ownership checks, idempotency and concurrency control. Cross-tab/cross-owner atomicity cannot be guaranteed by a frontend lock.
- No completion/reservation-release contract exists. Tables are never automatically reactivated.
- The backend allows backward nonterminal transitions. The Owner UI and Cubit enforce the stricter requested policy, while server enforcement is still required against other clients.

## Validation

Run npm run typecheck, npm run lint, npm test and npm run build. Regression tests cover rendered order rows, enum mapping, sorting, effect cleanup, concurrent silent refresh, refresh failure retention, forward-only actions and table deactivation after confirmation. Printing uses an isolated iframe with escaped React output, image readiness and print-only styles. Browser print-dialog output and live authenticated integration require separate validation with an authorized account.

A local Chromium harness with mocked reads also verified StrictMode loading, opening order details, silent refresh while preserving the row and dialog DOM, and opening the invoice. All HTTP mutations were prohibited by the harness. Print-frame content was checked independently of a physical printer.
