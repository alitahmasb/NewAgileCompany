# Implementation Conformance Audit — 2026-11-24

## Executive assessment

**Status: NOT READY for production or ingestion of real bank data.** The current `main` branch is a demonstration prototype containing useful UI and workflow fragments, but its runtime architecture materially conflicts with the product baseline and the project owner's current decisions.

This audit is based on the repository snapshot at the start of this branch (main commit `38e844fbc91e154b429cbe33b5500e7fbbd47be8`), repository documentation, code inspection, and the previously prepared local Python tools available in the project workspace/library. It is not a claim that the application has passed a full build, security assessment, or production test.

The most important correction is architectural: **SQL Server must be the authoritative relational database; embeddings/vector retrieval must use a physically separate store.** PostgreSQL/pgvector is not an acceptable substitute. The current local proof-of-concept vector store is SQLite; the intended local implementation should use a separate SQLite database with `sqlite-vec` (or a replaceable vector-store adapter). Production-scale vector technology remains a measured decision because the SPS scale target is 100,000,000+ chunks.

The target application shape is:
- React web client.
- .NET Core API/backend boundary.
- SQL Server for authoritative business entities and transactional records.
- Separate vector store for chunks/embeddings; local PoC: SQLite + sqlite-vec.
- Python AI/document-processing services.
- Ollama as the local model runtime for the current offline-first development/demo environment.
- Persian-first bilingual UI: Persian default + RTL; English selectable + LTR.

## Repository baseline and agent-instruction conformance

### Confirmed repository state

The default branch is `main`. The repository contains:
- React/Vite frontend under `src/`.
- A 1,407-line Express server at root `server.ts`.
- A .NET API skeleton under `src/dotnet-api/`.
- A Bun preview server under `backend/server.ts` that currently exposes only a health endpoint.
- PostgreSQL/pgvector persistence through Drizzle and Npgsql.
- Python scripts under `src/ai/`.
- Product, architecture, security, testing, and implementation documentation under `docs/`.

This is not a documentation-only repository. Both `AGENTS.md` and `GEMINI.md` still claim that there is no application code/dependency manifest/build configuration. Those statements are stale and must be corrected; an agent relying on them receives a false baseline.

### Did Gemini follow the Markdown instructions?

The repository contains `GEMINI.md`, `AGENTS.md`, and the canonical docs index. Their presence does not prove that Gemini read or followed them. Git history alone cannot prove an agent's internal reading behavior. We can, however, compare the current implementation with the written constraints.

The implementation is **not conformant** with the documented target in material areas:
- ADR-001 and `docs/architecture/solution-architecture.md` identify SQL Server as the primary relational database; the implementation uses PostgreSQL.
- The documented .NET Core + Python + React architecture has become a mixed Express/.NET/Bun runtime with overlapping responsibilities.
- The code embeds vectors in the same PostgreSQL database using pgvector, rather than a separate embedding store.
- The application depends directly on Gemini cloud APIs despite the offline-first/local Ollama development constraint.
- The UI is English-only and declares `lang="en"`; no complete Persian-first RTL language switch exists.
- Role assignment and authentication enforcement contain critical gaps.
- The current Python tool module is mostly deterministic heuristics, not the local LLM/OCR/RAG pipeline described by its module name and comments.

Conclusion: **the code does not demonstrate adherence to the project's architecture and constraints.** This is an evidence-based conformance finding, not a claim about what Gemini did or did not read.

## Findings by severity

### P0 — Blockers before any real bank data

| ID | Finding | Evidence | Required correction |
| --- | --- | --- | --- |
| SEC-001 | New users are assigned `Executive` by default. | `src/db/users.ts:getOrCreateUser` | Default to the least-privileged role; roles must come from an approved identity/administration workflow. |
| SEC-002 | Users can change their own role through `PATCH /api/v1/me/profile`. | `server.ts`, `src/db/users.ts:updateUserProfile`, `src/App.tsx:handleRoleChange` | Remove self-service role elevation. Role changes require a separately authorized administrative operation and audit evidence. |
| SEC-003 | .NET API reads claims but does not configure authentication/authorization middleware. | `src/dotnet-api/Program.cs`, `ProjectsController.ResolvePrincipal` | Configure and validate the approved authentication scheme; apply authorization policies to every protected route. |
| SEC-004 | Project-scope policy grants access to any `Executive` or `SystemAdmin` without an explicit approved content-access rule. | `src/server/policy.ts:canAccessScope`, `PolicyEngine.cs` | Enforce the approved RBAC+ABAC matrix and explicit administrative exceptions. System administration must not silently mean content access. |
| SEC-005 | Audit write failures are swallowed. | `src/server/policy.ts:recordAudit` | Define fail-closed behavior for security-critical operations; surface audit pipeline health and do not silently report success when mandatory audit persistence fails. |
| SEC-006 | Current prototype is not suitable for real bank data. | Combined findings above | Use synthetic fixtures only until identity, authorization, data classification, retention, encryption, audit, and deployment gates are approved and tested. |

### P1 — Architecture and data-integrity blockers

| ID | Finding | Evidence | Required correction |
| --- | --- | --- | --- |
| ARC-001 | PostgreSQL is used for the primary relational store. | `src/db/schema.ts`, `src/db/index.ts`, `src/dotnet-api/Program.cs`, `.csproj` | Replace with SQL Server persistence. Do not add a second PostgreSQL implementation. |
| ARC-002 | pgvector is colocated with business records. | `src/db/schema.ts:documentChunks.embedding`; `LlmRuntimeService` | Move chunks/embeddings to a separate vector-store adapter/database. SQL Server remains authoritative for document, version, project, membership, ACL, and audit records. |
| ARC-003 | There are three overlapping backend entry points. | root `server.ts`, `src/dotnet-api/`, `backend/server.ts` | Select one authoritative API runtime. Target: .NET Core API. Keep preview/demo servers explicitly isolated or remove them in a separately reviewed change. |
| ARC-004 | Python invocation paths conflict. | `src/server/pythonTools.ts`, `src/ai/app.py`, `LlmRuntimeService.InvokePythonToolAsync` | Select one supported service contract. For the target architecture, .NET calls a private Python service over a versioned internal HTTP contract; do not mix subprocess stdin/stdout and FastAPI without an explicit adapter. |
| ARC-005 | The subprocess hardcodes `python3`. | `src/server/pythonTools.ts` | Windows development requires a configured interpreter or service URL. Never assume the executable name or working directory. |
| ARC-006 | The product is directly coupled to Gemini cloud services. | `src/server/gemini.ts`, `LlmRuntimeService`, seed code | Introduce model-provider interfaces; Ollama is the current local default. External providers are optional adapters only after explicit approval. |
| ARC-007 | Embedding dimension/model are hardcoded to Gemini 768 dimensions. | `src/server/gemini.ts`, `LlmRuntimeService`, schema | Store model name, version, dimensions, and embedding profile as index metadata; validate dimensions at write/read boundaries. Current local Qwen embedding profile is 1024 dimensions. |
| ARC-008 | The schema stores extracted document content in relational version records and vectors in the same database. | `src/db/schema.ts` | Keep SQL Server metadata and lifecycle authoritative; store vector/chunk payloads separately with stable source IDs/version IDs and explicit index lifecycle. |
| ARC-009 | The root agent instructions are stale. | `AGENTS.md`, `GEMINI.md` | Update both instruction files and link the accepted architecture and audit. |

### P1 — Product and UX gaps

| ID | Finding | Evidence | Required correction |
| --- | --- | --- | --- |
| UX-001 | The app defaults to English. | `index.html:lang="en"`, `src/App.tsx` | Default to Persian (`fa`) and set document `lang="fa"`, `dir="rtl"`. |
| UX-002 | No complete language/direction abstraction exists. | `src/App.tsx`, `src/index.css` | Add a centralized translation/resource layer and runtime language switch. English must use LTR; Persian must use RTL. |
| UX-003 | Static English labels and product claims are hardcoded. | `src/App.tsx` | Move all user-visible strings to locale resources; avoid mixing translation logic into business components. |
| UX-004 | The dashboard presents PostgreSQL/pgvector and Gemini as the architecture. | `src/App.tsx` architecture/status panel | Update product-visible technical labels only after the underlying runtime is corrected; do not merely relabel the current implementation. |

### P2 — Python and AI quality gaps

| ID | Finding | Evidence | Required correction |
| --- | --- | --- | --- |
| AI-001 | `src/ai/llm_tools.py` does not call Ollama or another model. | Regex-based meeting parsing, keyword tagging, rule-based risk heuristics | Treat as deterministic prototype utilities; do not describe these functions as LLM inference. Add model-backed extraction behind a provider interface and keep deterministic validation separate. |
| AI-002 | `hash_and_chunk` hashes extracted text, not the original source file bytes. | `compute_sha256(content)` | Compute SHA-256 from the original binary file before extraction. Keep separate hashes for source bytes and normalized extracted text if needed. |
| AI-003 | Chunking is character-based and has no page/source locator contract in the new API. | `hash_and_chunk` | Preserve page/section, source offsets, version ID, chunking profile, and model/index version. Evaluate token-aware chunking for each document type. |
| AI-004 | Python requirements do not describe the actual toolchain. | `src/ai/requirements.txt` | Separate minimal service dependencies from optional OCR/document dependencies; pin and test supported versions. |
| AI-005 | The FastAPI endpoints have no visible internal authentication boundary. | `src/ai/app.py` | Bind privately, authenticate service-to-service calls, validate payload schemas and request sizes, and never expose the tool service directly to browsers. |
| AI-006 | Current vector retrieval scans all BLOB vectors in Python. | Previously prepared `local_pdf_rag.py` | Use the separate vector-store adapter; implement SQLite+sqlite-vec for the local PoC. Benchmark before selecting production-scale vector infrastructure. |

## Python asset reuse assessment

The following assets were inspected from the previously prepared project toolkit. They are not currently integrated into the repository as production modules.

| Asset | Current role | Reuse decision | Required adaptation |
| --- | --- | --- | --- |
| `pdf_to_md.py` | Incremental PDF-to-Markdown conversion, SHA-256, per-page quality analysis, selective OCR, page markers, retry/lock/report state | **Reuse — high** | Wrap as an ingestion worker; make input/output paths configuration-driven; persist processing state and source/version identifiers in SQL Server; preserve original file. |
| `pdf_ocr_V5.py` | Advanced Persian/Arabic/English native extraction and OCR with layout/row/cell ordering, normalization and diagnostics | **Reuse — high** | Keep as a specialized OCR engine; add deterministic test corpus and output-quality evaluation; run CPU-first. |
| `local_pdf_rag.py` | SQLite metadata/chunks, Ollama embeddings, semantic+lexical scoring and local chat | **Reuse with refactor — high** | Replace full-table BLOB cosine scan with SQLite+sqlite-vec; expose an adapter; add project/document/version/chunk IDs and authorization filters; move final authorization decisions to SQL Server. |
| `agri_project_indexer.py` | Offline project-document metadata extraction using Ollama; JSONL/CSV/Markdown with source evidence | **Reuse with refactor — high** | Convert extracted fields to candidate records; preserve evidence spans and confidence; do not write directly to authoritative entities without human review. |
| `src/ai/llm_tools.py` | Deterministic hash/chunk, regex meeting parser, heuristic risk detection and graph construction | **Partial reuse — low/medium** | Keep deterministic pure functions where tests prove value; separate heuristics from LLM services; correct source-byte hashing and provenance. |
| `src/ai/app.py` | FastAPI wrapper around prototype functions | **Reuse as scaffold only** | Version the internal API, secure it, add health/readiness, timeouts, structured errors and tests. |

### What is not yet available for code-level integration

Prior development confirmed that the local environment could connect to SQL Server and Outlook Classic through Windows COM. However, the actual authoritative source files for the intended `database.py`, `outlook_adapter.py`, and `filesystem_adapter.py` are not present in this repository snapshot or in the Python archive inspected for this audit. Do not fabricate or recreate these adapters from connection-test logs. Locate the latest source files before integrating them.

### Python validation performed for this audit

The following checks passed in the audit environment:
- Python syntax compilation (`py_compile`) for the archived `pdf_to_md.py`, `local_pdf_rag.py`, `agri_project_indexer.py`, and `pdf_ocr_V5.py`.
- CLI help/surface checks for all four scripts.

The following checks were **not** performed:
- Windows-specific Outlook COM integration.
- SQL Server connectivity or migrations.
- Tesseract language-pack/runtime quality tests.
- Ollama inference, embedding throughput, or VRAM profiling.
- End-to-end ingestion and RAG security tests.
- C#/.NET build and frontend build in the target Windows environment.

Passing syntax and CLI checks is not proof of OCR accuracy, extraction quality, vector correctness, or production readiness.

## Target architecture and data boundaries

### Authoritative business database — SQL Server

Owns:
- Projects and project types.
- Users, role assignments, memberships and organization/department references.
- Contracts, amendments, guarantees, payments and deliverables.
- Meetings, attendees, decisions and actions.
- Documents, document versions, source file metadata, SHA-256, processing state and ACL metadata.
- Outlook email metadata and attachment references.
- Risks, worklist items, reports, approvals and audit records.
- Indexing jobs, model/index profiles and references to vector records.

SQL Server is the system of record. Vector data must never become the only source for a business fact or permission decision.

### Separate vector/embedding store

Local PoC direction:
- Separate SQLite database file.
- SQLite vector extension (`sqlite-vec`) for vector search.
- Store chunk IDs, source document/version IDs, page/section locator, embedding model/profile, dimensions, and the vector.
- Keep the vector index rebuildable from authorized source documents and extraction outputs.

The existing archived `local_pdf_rag.py` uses SQLite but stores vectors as BLOBs and computes cosine similarity in Python. It is a useful PoC, not the final `sqlite-vec` implementation.

Production-scale decision:
- The SPS states 100,000,000+ RAG chunks.
- Do not claim SQLite is proven for that scale.
- Keep an interface that allows a dedicated vector engine later; select it only after representative load, ACL-filtering, backup/restore, and operational tests.
- No PostgreSQL/pgvector fallback is permitted as a shortcut around SQL Server.

### Retrieval security contract

1. Authenticate the caller at the .NET API.
2. Resolve project/document authorization from SQL Server using the current principal and approved RBAC+ABAC rules.
3. Apply the resulting permitted scope to vector search before any candidate text reaches the LLM.
4. Revalidate returned chunk/document/version references against SQL Server before generation and before returning citations.
5. Fail closed if policy evaluation, source lookup, or citation revalidation fails.
6. Treat vector metadata as a search filter/cache, never as the authoritative permission source.
7. Ensure revoked memberships and changed document scopes invalidate vector eligibility promptly.

### Local model/runtime contract

- Default local generation model for current hardware: `qwen3.5:4b`.
- Default local embedding model: `qwen3-embedding:0.6b` (1024-dimensional output in the verified local environment).
- Keep generation and embedding behind interfaces; do not hardcode Gemini model names or dimensions in persistence schema.
- Do not assume that 9B or vision models can remain resident alongside all other workloads on an 8GB GPU.
- Use a bounded job queue and explicit model/runtime configuration; avoid concurrent model loads that exhaust VRAM.
- OCR with Tesseract/PyMuPDF is primarily CPU work and should not require the LLM to extract text from every page.

## Bilingual UI acceptance requirements

- Initial/default locale: Persian (`fa`).
- Initial/default document direction: RTL.
- English locale: `en`, direction LTR.
- Language selection is available from the main application shell and affects all screens, dialogs, forms, tables, notifications, validation messages and generated UI labels.
- Use CSS logical properties (`margin-inline`, `padding-inline`, `inset-inline`, `text-align: start/end`) instead of left/right assumptions.
- Mirror directional icons only where their meaning is directional; do not mirror logos or non-directional icons.
- Isolate Latin identifiers, URLs, email addresses, hashes, file paths, code and numeric IDs with appropriate bidi handling.
- Format dates, numbers and currency according to locale; preserve canonical machine values in APIs and databases.
- The language switch must update both the translation catalog and the root `lang`/`dir` attributes.
- Do not translate database enum values, API identifiers, status codes or persisted canonical values; translate only their presentation labels.
- Add RTL/LTR visual tests for navigation, forms, dialogs, tables, charts and mixed Persian/Latin text.

## Recommended correction sequence

### Gate 0 — Freeze and document the baseline
- Preserve the current prototype branch and synthetic data.
- Correct `AGENTS.md` and `GEMINI.md` so agents receive the actual repository state and approved target.
- Publish this audit and the persistence/local-AI/bilingual decisions.
- No real bank data.

### Gate 1 — Establish one runtime and secure identity
- Select .NET as the authoritative API.
- Remove duplicate runtime paths only after route parity is documented.
- Configure authentication and server-derived principal claims.
- Remove self-service role elevation and default privilege.
- Implement SQL Server connection, migrations and integration tests.

### Gate 2 — Split persistence
- Move authoritative entities to SQL Server.
- Introduce a separate vector-store interface and SQLite+sqlite-vec local implementation.
- Store source/version/chunk lineage and model profile.
- Add migration/rebuild tooling and consistency checks.

### Gate 3 — Integrate Python tools
- Wrap PDF conversion, OCR, project indexing and RAG as private Python services/workers.
- Use stable request/response contracts, idempotency, retries, timeouts and structured job states.
- Reuse actual Windows Outlook/SQL Server adapters only after their source files are located and reviewed.

### Gate 4 — Local AI and RAG security
- Route embedding and generation to Ollama by default.
- Enforce authorization-before-retrieval and citation revalidation.
- Add synthetic evaluation corpus and cross-project denial tests.
- Measure latency/VRAM on the actual i7-13700/32GB/RTX 3050 8GB machine.

### Gate 5 — Persian-first bilingual UI
- Implement central locale resources and runtime language switch.
- Default Persian + RTL; English + LTR.
- Add layout and mixed-script regression tests.

### Gate 6 — Functional parity and demo
- Deliver a single vertical slice: project -> document -> OCR/extraction -> chunk/index -> authorized search/chat -> citations -> audit.
- Then add contracts, meetings, actions, Outlook and reporting in bounded slices.
- Do not claim SPS-scale NFRs until measured.

## Release decision

**Current release decision: HOLD.** The current prototype may be used with synthetic data for UI discussion only. It must not be merged as a production architecture or connected to real bank documents/mailboxes until P0 security and P1 architecture blockers are resolved and verified.

## Review limitations and open decisions

- This audit is static and source-based; no claim of complete dynamic security review is made.
- The precise identity provider, approved role catalogue, department hierarchy, retention/legal hold, source-file storage, production vector engine, backup/restore, data residency, and production deployment topology remain owner decisions.
- The exact source files for the previously tested Outlook and SQL Server adapters must be located before implementation.
