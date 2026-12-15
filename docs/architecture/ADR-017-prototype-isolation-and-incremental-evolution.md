# ADR-017: Incremental Evolution on Existing Repository and Prototype Isolation

- **Status:** Accepted (`APPROVED` by Product Owner on 2026-12-14)
- **Date:** 2026-12-14
- **Decision owner:** Product Owner
- **Related:** `ADR-001`, `ADR-002`, `ADR-003`, `ADR-011`, `ADR-012`
- **Supersedes (Draft Proposal Only):** Spec v0.9 Section 17 & Section 21 proposal to create a brand-new `ITProjectCopilot` repository from scratch

## Context

The comprehensive specification (v0.9, Section 17) was drafted prior to inspecting the source code and proposed creating a brand-new repository from Phase 0. Code inspection confirmed that the current repository already contains valuable, working, tested slices aligned with the target architecture:
- `.NET 8` + SQL Server authentication, CSRF, lockout, audit, Action Worklist (with human approval gates), Management Dashboard, and Instant Project Report (`src/dotnet-api/`).
- Python FastAPI service with fail-closed token auth, local Ollama providers (`qwen3.5:4b`, `qwen3-embedding:0.6b` 1024d), `SqliteVecVectorStore`, and hybrid Persian OCR `v5.4.0` (`src/ai/`).
- React 19 + Vite 8 + TypeScript + Tailwind CSS v4 Persian-first RTL/LTR client (`src/`).

At the same time, the repository still contains an earlier AI Studio cloud preview prototype (`server.ts` Express server, `src/db/*` Drizzle/PostgreSQL/pgvector, Firebase Auth, and `@google/genai`).

## Decision

1. **Continue on the Existing Repository:**
   - All further development proceeds incrementally on this repository. Creating a separate `ITProjectCopilot` repository from scratch is **cancelled**.
   - Existing working code across `.NET`, `React`, and `Python` is preserved and refactored incrementally toward the target architecture.
2. **Strict Prototype Isolation (No Unapproved Deletion):**
   - The authoritative runtime stack is strictly: **React -> ASP.NET Core (.NET 8) -> SQL Server + Windows Local FS + Private Python FastAPI -> Ollama + SQLite/`sqlite-vec`**.
   - `server.ts`, `src/db/*` (Drizzle/PostgreSQL/pgvector), `src/middleware/auth.ts`, `src/lib/firebase*.ts`, `firebase-applet-config.json`, `src/server/gemini.ts`, and `src/server/seed.ts` are classified exclusively as **Legacy AI Studio Cloud Preview Prototype** code.
   - No new business features, production routes, or runtime dependencies may be added to `server.ts`, PostgreSQL, Firebase, Supabase, or Gemini cloud APIs.
   - Existing prototype files and shared TypeScript utilities tested by `tests/policy.test.ts` (`src/server/policy.ts`, `src/server/validation.ts`, `src/server/aiProvider.ts`) must **not** be deleted until a dependency-impact review confirms zero active usage and the Product Owner explicitly authorizes removal.

## Consequences

### Positive
- Retains working SQL Server Auth, Action Worklist, Management Dashboard, Persian RTL UI, OCR v5.4.0, and `sqlite-vec` code and tests instead of discarding months of effort.
- Eliminates risk of accidental regression from premature deletion of shared preview/test files.

### Trade-offs and Risks
- `package.json` temporarily retains preview-only dependencies (`express`, `pg`, `drizzle-orm`, `firebase`, `firebase-admin`, `@google/genai`) until the formal prototype retirement gate is approved.
- Developers and agents must verify they target `src/dotnet-api/` (not `server.ts`) for all new backend work.

## Retirement Gate for Legacy Prototype

Before removing `server.ts` and its preview dependencies in a future dedicated PR:
1. Migrate remaining active frontend screens (`AdminFoldersView`, `ProjectWorkspace`) to authoritative `.NET 8` endpoints.
2. Migrate or decouple unit tests in `tests/policy.test.ts` from `src/server/*` if those files are retired (ensuring equivalent `.NET` tests cover all negative security cases).
3. Obtain explicit Product Owner sign-off and record the removal in a dedicated Git commit/PR.
