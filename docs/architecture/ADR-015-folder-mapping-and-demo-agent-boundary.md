# ADR-015: User- & Project-Specific Folder Mapping and Demo Agent Boundary

- **Status:** Accepted (`APPROVED` by Product Owner on 2026-12-14)
- **Date:** 2026-12-14
- **Decision owner:** Product Owner
- **Related:** `ADR-002`, `ADR-009`, `ADR-013`, `ADR-017`
- **Reconciles Spec v0.9 Draft IDs:** Spec ADR-011, Spec ADR-014

## Context

IT specialists maintain project documents in local folders on their Windows workstations. Different specialists may organize local folders differently while contributing to the same project, and one specialist may map distinct local folders to multiple projects. A workstation Agent is needed to monitor selected folders and submit files into Project 360 without exposing database credentials or server filesystem shares.

## Decision

1. **User-Specific and Project-Specific Folder Mapping (`FR-003`):**
   - Folder mappings in SQL Server are scoped by `(user_id, project_id)` (plus folder root/path metadata and active/disabled state).
   - Multiple users can map independent local folders to the **same project**.
   - A single user can map distinct local folders to **different projects**.
   - Creating or modifying a mapping requires server-side verification that the user has active authorization on the target project and that paths pass traversal/control-character validation.
2. **API-Only Agent Boundary:**
   - The workstation Agent submits files **exclusively through the `.NET API`** (`ADR-013`).
   - The Agent must **never** connect directly to SQL Server, SQLite, or the server's Windows Local File System storage root.
3. **Demo Authentication Scope (5-PC Test Network):**
   - For the Phase A/demo environment restricted to **5 test PCs on a controlled local network**, do **not** build a dedicated Agent Token or client-certificate PKI infrastructure.
   - Server-side authentication, project membership/authorization checks, file validation, path sanitization, and server-side SHA-256/byte-size calculation remain **strictly mandatory** on every submission.
   - Any future rollout beyond the 5-PC test network requires a new ADR defining Agent identity/token/certificate management.

## Consequences

### Positive
- Supports realistic multi-user workstation workflows without forcing a single shared directory layout.
- Avoids overengineering PKI/token infrastructure during Phase A while keeping the server security boundary intact.

### Trade-offs and Open Gates
- Browser-based folder selection (`AdminFoldersView.tsx` — metadata-only Browser-Assisted Folder Discovery) is not a replacement for the desktop Agent; its legacy Express endpoints must be migrated cleanly to `.NET` Folder Mapping endpoints.
- Desktop Agent runtime/packaging, `FileSystemWatcher` vs polling, rename/delete semantics, offline retry queue, and upgrade strategy (`OPEN-003`) remain open until Priority Step 11.

## Alternatives Considered

- **Direct SMB/UNC share mount from server to user PCs:** Rejected; brittle permissions, security exposure, and breaks user-scoped ownership.
- **Full mTLS / Agent Certificate PKI in Phase A:** Rejected by Product Owner as out of scope for the 5-PC demo.
