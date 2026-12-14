# Project 360 Main-Branch Conformance Review — 2026-12-04

## 1. Review metadata

| Item | Value |
|---|---|
| Repository | `alitahmasb/IT-Project-Intelligence-Copilot` |
| Reviewed branch | `main` |
| Reviewed HEAD | `6e009a30d6f5934b8db9b651db0b9524c44dad18` |
| Previous comparison baseline | `7129cb8809d13c032ee4e33a71afc2ea970df09d` |
| New commits in comparison | `fc66a6ebce195aa4902fdea54f1edddda12ef09a`, `6e009a30d6f5934b8db9b651db0b9524c44dad18` |
| Review type | Source, architecture, and remediation tracking review |

This review supplements—and does not silently replace—[the 2026-11-24 implementation conformance audit](2026-11-24-implementation-conformance-audit.md).

## 2. Executive assessment

**Overall status: NOT READY for production or ingestion of real bank data until workstation/CI `.NET` build, SQL Server integration, `sqlite-vec` native extension loading, live Ollama inference, and Persian PDF OCR benchmarks pass.**

The Project 360 increments added meaningful capabilities (hybrid Persian OCR `v5.4.0`, per-user folder registration & project mapping, Expert approval queue, bilingual Persian/English RTL/LTR UI, and stricter RBAC/ABAC checks), while leaving core ADR-011 and ADR-012 architecture gaps open on `main`.

## 3. Conformance findings and remediation status (updated 2026-12-04)

| Finding ID | Priority | Original Finding | Remediation Implemented in Workspace | Remaining Exit Criteria (Requires Target Workstation / CI) |
|---|---|---|---|---|
| **DOC-INDEX-01** (PR #9 Codex P2) | P2 | Review document missing from `docs/README.md`. | **Closed**: Added review file and indexed it under `Start here` in [docs/README.md](../README.md). | None. |
| **SEC-012-01** | P1 | Python FastAPI internal token check failed open when `PYTHON_SERVICE_TOKEN` was absent. | **Closed in code & unit tests**: Extracted fail-closed `verify_internal_service_token` in `src/ai/service_auth.py` used by `src/ai/app.py`; returns HTTP `503` when unconfigured, HTTP `401` on missing/invalid `X-Internal-Service-Token`, plus `/ready` failing closed with `503`. | Verify against live FastAPI process behind private network boundary. |
| **ARC-012-01** | P0 | Direct Gemini coupling (`gemini-embedding-2` 768d, `gemini-4-hydrogen`); Ollama not default provider. | **Partially closed (abstractions & local defaults implemented & unit-tested)**: Added `src/ai/providers.py` (`OllamaEmbeddingProvider` 1024d `qwen3-embedding:0.6b`, `OllamaGenerationProvider` `qwen3.5:4b`, strict dimension mismatch rejection), `src/server/aiProvider.ts` (defaulting to Ollama with zero cloud key; Gemini strictly opt-in preview), updated `src/dotnet-api/Services/LlmRuntimeService.cs` and `server.ts`. | Run live end-to-end RAG & embedding tests against local Ollama daemon (`qwen3.5:4b`, `qwen3-embedding:0.6b`). |
| **ARC-011-01** | P0 | PostgreSQL/pgvector used in schema and `.NET` project instead of SQL Server + physically separate SQLite/`sqlite-vec`. | **Partially closed**: Removed all `Npgsql` and `Pgvector` references from `src/dotnet-api/` (`ProjectIntelligence.Api.csproj`, `Program.cs`, `ProjectsController.cs`, `LlmRuntimeService.cs`, `README.md`) and migrated `.NET` queries to `Microsoft.Data.SqlClient` T-SQL + `SearchAuthorizedVectorsAsync` calling the separate Python vector store. Added separate `SqliteVecVectorStore` (`src/ai/vector_store.py`) supporting `vec0` when `sqlite_vec` is installed, honest `sqlite_vec_loaded` status reporting, strict 1024d validation, fail-closed `allowed_document_ids` pre-filter, deletion, and reconciliation (unit-tested). | Execute SQL Server DDL migrations & integration tests against live SQL Server; load native `sqlite-vec` extension and pass cross-store reconciliation tests. Note: root `src/db/*` remains the isolated AI Studio cloud preview persistence layer. |
| **ARC-012-02** | P1 | Three overlapping backend runtimes (Express `server.ts`, `.NET` skeleton, Bun `backend/server.ts`). | **Partially closed**: Removed obsolete Bun health-only stub (`backend/server.ts`, `backend/README.md`). Authoritative target API is `src/dotnet-api/`; root `server.ts` is strictly the isolated AI Studio preview runtime. | Complete remaining `.NET` Core API vertical slice endpoints and run live integration suite. |
| **ARC-012-03** | P1 | Competing raw `execFileAsync('python3', ...)` subprocess call in `server.ts` alongside FastAPI contract. | **Closed**: Removed `execFileAsync` from `server.ts`; unified all Python tool & OCR profile calls through `src/server/pythonTools.ts` prioritizing `PYTHON_SERVICE_URL` + fail-closed `X-Internal-Service-Token`, with configurable `PYTHON_EXECUTABLE` preview fallback. `.NET` calls `/api/v1/tools/*` exclusively over HTTP. | Verify private HTTP integration between `.NET` API and FastAPI service (timeouts, retries, cancellation). |
| **FOLD-360-01** | P1 | Browser directory picker phrasing could be mistaken for an OS-level background folder scanner / ingestion worker. | **Closed in UI/validation/docs**: Accurately renamed UI strings in `src/i18n/LocaleContext.tsx` to **Browser-Assisted Folder Discovery** (metadata-only, no OS background watcher, no file-content upload) and unit-tested `validateLocalPath` path-traversal blocking and per-user ownership isolation in `tests/policy.test.ts`. | Implement signed/managed workstation folder sync agent separately if scheduled local filesystem ingestion is required. |
| **OCR-360-01** | P1 | OCR integration lacked async ingestion job states and corpus verification. | **Partially closed**: Added explicit async OCR job states (`queued \| processing \| succeeded \| failed \| needs_review`) in `src/ai/app.py`, fixed regex escapes in `src/ai/ocr/pdf_ocr_hybrid.py`, and unit-tested signature selection & raw-file SHA-256. | Benchmark `pdf_ocr_hybrid.py` on representative Persian scanned/native PDFs with PyMuPDF + Tesseract installed on Windows workstation. |
| **DOTNET-360-01** | P2 | `.NET` project referenced Npgsql/Pgvector packages and PostgreSQL SQL syntax. | **Closed in source & CI config**: Replaced Npgsql/Pgvector with `Microsoft.EntityFrameworkCore.SqlServer` + `Microsoft.Data.SqlClient` across all `.NET` files, added authorization check on `UpdateActionStatus`, and added `.github/workflows/ci.yml` enforcing zero Npgsql/Pgvector references + `dotnet build`. | Run `.github/workflows/ci.yml` (`dotnet build` + SQL Server integration tests) on a runner/workstation with .NET 8 SDK. |
| **QA-360-01** | P2 | New capabilities lacked automated acceptance tests and CI checks. | **Partially closed**: Added `.github/workflows/ci.yml` and executed Python conformance tests (`tests/test_conformance.py`) and TypeScript negative RBAC/ABAC, SEC-005 audit fail-closed, path traversal, folder ownership, and AI provider tests (`tests/policy.test.ts`), plus `py_compile`, `tsc --noEmit`, and `vite build`. | Run full CI pipeline including `.NET` build, SQL Server, `sqlite-vec`, Ollama, and Tesseract integration tests on target environment. |

## 4. Data-handling and release gate

Until all P0 and security-critical P1 workstation integration tests pass:
- Use synthetic or explicitly approved non-sensitive test data only.
- Do not connect the prototype to real bank mailboxes, document shares, contracts, or production databases.
- Do not interpret UI presence, endpoint presence, or a successful health response as proof of production readiness.

## 5. Related architecture records

- [ADR-011: SQL Server and separate vector persistence](../architecture/ADR-011-persistence-separation.md)
- [ADR-012: Local-first AI runtime and Python boundary](../architecture/ADR-012-local-ai-runtime.md)
- [2026-11-24 implementation conformance audit](2026-11-24-implementation-conformance-audit.md)
