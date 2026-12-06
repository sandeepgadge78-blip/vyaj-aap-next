# Customer & guarantor directory — Phase 06A

Customer profile and independent guarantor identity are separate from financial accounts. Use stable explicit IDs; repeated phone numbers do not merge people. Strict validated profile commands, append-only history, atomic batches, stale revision rejection, deterministic replay, Roman Marathi search, explicit many-to-many link/unlink. No money/terms or financial account closure command in this module.

- Build: `tsc -p tsconfig.customers.json`.
- Domain: `CustomerDirectory(owner)` (memory only; snapshot contains PII, never log/upload plaintext).
- Demo browser: `openWebCustomerDirectory({name,owner,key,gate,session})` requires name beginning `vyaj-demo-customers-`, nonextractable AES-256-GCM key and a live AppLock session with critical permit API. Initialize only a new database, retain returned trusted anchor; each commit/search uses the current verified anchor. On interrupted write use inspectRecovery and explicit restore PIN permit for its exact pending anchor. Close on teardown. Do not enroll over existing history.
- The profile checkpoint is isolated from the financial database; the customer-specific replay adapter still verifies every event. No key provision, external anchor persistence, independent profile-file backup, or native/cloud integration in this step. Local demo data only. See [Phase 06A status](../../docs/PHASE06A_CUSTOMER_DIRECTORY.md).
