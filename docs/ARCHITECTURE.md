# Architecture contract
Modular monolith, clean/hexagonal boundaries, feature-first domains, deterministic financial core, event-driven projections, repositories, versioned storage, transactional outbox, CQRS-inspired read models, feature flags. Dependency direction UI → application commands → domain → ports; adapters implement ports. Domain has no Firebase, React, browser or AI dependencies. No cycles or UI direct financial writes. Cross-module commands use explicit contracts. Security and validation remain active regardless of visibility flags.
## Proposed technology
Strict TypeScript, React/Vite PWA, Capacitor Android, IndexedDB web and encrypted SQLite adapter native, Firebase Auth/Firestore Spark, Web Crypto/Android Keystore, device OCR, optional local AI. Vitest/Playwright/emulator/native tests. Pin reviewed dependencies and lockfiles; no dependency versions chosen yet.
## Logical module inventory (75)
- Foundation (9): Application Shell; Lifecycle; Navigation; Modal/Drawer; State; Feature Registry; Adaptive Feature Manager; Design System; Language/Accessibility.
- Relationships (6): Customer 360; Guarantor 360; Relationships; Identity Resolver; Risk; Document Vault.
- Finance (15): Loan; Principal; Interest; Historical Terms; Compound; Late Fee; Advance Wallet; Payment; Allocation; Settlement; Udhaari; Central Ledger; Double Entry; Cashbook; Capital.
- Operations (10): Promise; Notification; Recovery Queue; Calendar; Daily Business; Monthly Activity; Month Closing; Financial Year; Receipt; Calculators.
- Data (10): Transaction Manager; Duplicate Guard; Validator; Local DB; Cloud Repository; Offline Queue; Sync; Conflict Resolver; Migration; Integrity.
- Security/recovery (9): Authentication; Lock; Security Policy; Encryption Keys; Device; Audit; Backup; Retention; Disaster Recovery.
- Reporting/intelligence (11): PDF; Excel/CSV; Import/Export; Custom Reports; Analytics; Time Machine; Version Compare; Simulation; Hybrid AI; Voice/OCR; Automation.
- System (5): Plugin Manager; Performance; Guardian; Update/Rollback; Testing.
## Data flow
Validate command/owner/period/version/ID → atomic local journal+outbox → pending view → online conditional commit/ack → consistent projections. No last-write-wins for financial changes. Remote authorization must enforce invariants with bounded rules; if impossible under free plan, fail closed. Read models are rebuildable, never independent truth.
## Performance
Incremental projections, bounded pagination, virtualized customer list, avoid whole database listeners, clean resources on lifecycle, lazy load reports/AI, test quotas and large histories. No auto-upgrade to paid services.
