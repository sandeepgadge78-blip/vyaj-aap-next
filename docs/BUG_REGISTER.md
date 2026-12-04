# Risk and bug register
Status open for new implementation unless verified by tests.
- NAV-01 legacy stale modal history: one router and repeated Back regression.
- FIN-01 principal edit vs displayed balance/interest mismatch: single ledger/projection golden test.
- FIN-02 repeated payment retries: atomic idempotency and concurrent tests.
- LEG-01 restore/soft delete across >5 months; preserve history and bounded staged recovery.
- LEG-02 profile metadata vs closed month controls; separate financial commands.
- LEG-03 missing original principal; evidence-based migration, no invention.
- LEG-04 udhaari payment restoration consistency; replay and reconciliation.
- LEG-05 rules expression diagnostics; bounded rule complexity, emulator negative tests.
- LEG-06 oversized modal modules; independent feature boundaries.
- CLOUD-01 free-only trusted backend limitations; fail closed if invariants not enforceable.
- BACKUP-01 OAuth token expiry/background restrictions; catch-up, visible status.
- SEC-01 prior demo backup secret visible in screenshot, replacement observed; verify old revoked, never persist or use disclosed value.
- REPORT-01 old PDF Letter page size and repeated totals; true A4 and labeled totals.
No claimed fixes yet. New runtime not implemented.
