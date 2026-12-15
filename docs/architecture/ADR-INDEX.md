# Central Architecture Decision Record (ADR) Index

- **Last updated:** 2026-12-14
- **Governance policy (`APPROVED`):**
  1. Existing ADR numbers (`ADR-001` through `ADR-012`) are **immutable** and must never be renumbered.
  2. New architecture decisions continue sequentially from `ADR-013`.
  3. Obsolete decisions are **never deleted**; their status is changed to `Superseded` with an explicit link to the superseding ADR.
  4. Adding new runtime infrastructure, cloud databases, external providers, or message brokers requires a new ADR approved by the Product Owner.

## Canonical ADR Registry

| ADR ID | Title | Status | Source / File | Summary |
| --- | --- | --- | --- | --- |
| `ADR-001` | SQL Server primary database | `Accepted` (SPS v1.0) | [Solution Architecture](solution-architecture.md#adr-summary) | Microsoft SQL Server is the authoritative relational system of record. PostgreSQL is not an approved substitute. |
| `ADR-002` | .NET Core / .NET 8 authoritative backend | `Accepted` (SPS v1.0) | [Solution Architecture](solution-architecture.md#adr-summary) | ASP.NET Core / .NET 8 owns authentication, authorization, business workflows, and API contracts. |
| `ADR-003` | React web client | `Accepted` (SPS v1.0 + PO 2026-12-14) | [Solution Architecture](solution-architecture.md#adr-summary), [Bilingual UI](../product/bilingual-ui-requirements.md) | React 19 + Vite 8 + TypeScript + Tailwind CSS v4, Persian-first RTL with selectable English LTR. |
| `ADR-004` | Python AI and document processing services | `Accepted` (SPS v1.0 + PO 2026-12-14) | [ADR-012](ADR-012-local-ai-runtime.md) | Python + FastAPI owns OCR, extraction, chunking, embeddings, vector search, and AI orchestration behind a private HTTP boundary. |
| `ADR-005` | Embedding-based RAG | `Accepted` (SPS v1.0) | [ADR-011](ADR-011-persistence-separation.md), [ADR-012](ADR-012-local-ai-runtime.md) | Grounded evidence-based RAG with local embeddings and authorization-before-retrieval. |
| `ADR-006` | Outlook Integration | `Accepted direction` (Integration gates open) | [Solution Architecture](solution-architecture.md#adr-summary) | Outlook is the target email intelligence source; live connection blocked pending consent/scope/retention gates. |
| `ADR-007` | Background AI | `Accepted direction` | [Solution Architecture](solution-architecture.md#adr-summary), [ADR-013](ADR-013-document-storage-and-intake-queue.md), [ADR-014](ADR-014-report-processing-isolation-and-hybrid-model.md) | Asynchronous background processing for ingestion, reporting, and analytical workloads with human review gates. |
| `ADR-008` | Project Knowledge Graph | `Open / Phase-gated` | [Solution Architecture](solution-architecture.md#adr-summary) | Conceptual entity graph; do not introduce a dedicated graph database in Phase A without comparative proof and PO approval. |
| `ADR-009` | RBAC + ABAC Authorization | `Accepted` (Policy matrix refinement open) | [Security Model](../security/security-model.md) | Enforces `Authorization First -> Retrieval Second -> LLM Third` using server-derived principals and SQL Server checks. |
| `ADR-010` | Hash-based deduplication (SHA-256) | `Accepted` | [ADR-013](ADR-013-document-storage-and-intake-queue.md) | Server computes SHA-256 over original source file bytes before extraction; never trust client/agent hashes. |
| `ADR-011` | Separate SQL Server System of Record from Vector Persistence | `Accepted` | [ADR-011-persistence-separation.md](ADR-011-persistence-separation.md) | Physically separates SQL Server business records from the vector store (local PoC: SQLite + `sqlite-vec`). |
| `ADR-012` | Local-First AI Runtime and Python Service Boundary | `Accepted` | [ADR-012-local-ai-runtime.md](ADR-012-local-ai-runtime.md) | Local Ollama defaults (`qwen3.5:4b`, `qwen3-embedding:0.6b` 1024d) and private FastAPI HTTP contract with `X-Internal-Service-Token`. |
| `ADR-013` | Document Storage, Async Intake (`202`), and Durable FIFO Processing Queue | `Accepted` (2026-12-14) | [ADR-013-document-storage-and-intake-queue.md](ADR-013-document-storage-and-intake-queue.md) | Windows Local File System storage (no MinIO/S3), safe server-generated paths, server-side SHA-256/byte-size, `202 Accepted`, SQL Server durable queue, single-worker FIFO `.NET BackgroundService`, no Message Broker. |
| `ADR-014` | Isolated Report Processing Queue and Hybrid Report Model (Option B) | `Accepted` (2026-12-14) | [ADR-014-report-processing-isolation-and-hybrid-model.md](ADR-014-report-processing-isolation-and-hybrid-model.md) | Independent SQL Server report queue and `.NET BackgroundService` isolated from document ingestion; reports strictly separate verified SQL facts from AI analysis/evidence. |
| `ADR-015` | User- & Project-Specific Folder Mapping and Demo Agent Boundary | `Accepted` (2026-12-14) | [ADR-015-folder-mapping-and-demo-agent-boundary.md](ADR-015-folder-mapping-and-demo-agent-boundary.md) | Multi-user/multi-project local folder mappings; Agent submits files only over `.NET API` with no direct DB or server FS access; no dedicated Agent token/certificate in the 5-PC demo network. |
| `ADR-016` | Chunk Text Persistence Boundary (SQLite Vector Store vs SQL Server) | `Accepted` (2026-12-14) | [ADR-016-chunk-text-persistence-boundary.md](ADR-016-chunk-text-persistence-boundary.md) | Full chunk text (`content`) and embeddings are stored in SQLite/`sqlite-vec`; SQL Server owns document/version/chunk structured metadata, lifecycle, and authorization. |
| `ADR-017` | Incremental Evolution on Existing Repository and Prototype Isolation | `Accepted` (2026-12-14) | [ADR-017-prototype-isolation-and-incremental-evolution.md](ADR-017-prototype-isolation-and-incremental-evolution.md) | Continue on the existing repository (no greenfield rewrite); isolate legacy `server.ts` / PostgreSQL / Firebase / Gemini prototype from the production runtime and do not remove it without dependency analysis and PO approval. |

## Cross-Reference: Spec v0.9 Section 24 Draft ADR Numbers -> Canonical Repository ADR IDs

The comprehensive Persian specification (`Project360_Comprehensive_Specification_FA`, v0.9, Section 24) included a draft numbering table (`ADR-001`..`ADR-015`) created before source-code inspection. Per Product Owner decision (2026-12-14), existing repository ADR numbers are preserved and mapped as follows:

| Spec v0.9 Section 24 Draft ID | Spec Topic | Canonical Repository ADR |
| --- | --- | --- |
| Spec ADR-001 | Backend (`.NET 8 / ASP.NET Core`) | `ADR-002` |
| Spec ADR-002 | Database (`Microsoft SQL Server`) | `ADR-001` |
| Spec ADR-003 | AI Runtime (`Ollama` local) | `ADR-012` |
| Spec ADR-004 | AI Processing (`Python`) | `ADR-004`, `ADR-012` |
| Spec ADR-005 | Embedding (local model) | `ADR-005`, `ADR-012` |
| Spec ADR-006 | Vector PoC (`SQLite / sqlite-vec`) | `ADR-011`, `ADR-016` |
| Spec ADR-007 | Document Storage (`Windows local file system`, no MinIO/S3) | `ADR-013` |
| Spec ADR-008 | Document Processing (`SQL durable queue + BackgroundService`, 1 worker FIFO) | `ADR-013` |
| Spec ADR-009 | Report Isolation (independent queue & `BackgroundService`) | `ADR-014` |
| Spec ADR-010 | No Message Broker in current version | `ADR-013`, `ADR-014` |
| Spec ADR-011 | Agent Auth (no dedicated token/cert in 5-PC demo; server validation mandatory) | `ADR-015` |
| Spec ADR-012 | Async Upload (`202 Accepted` + durable Job) | `ADR-013` |
| Spec ADR-013 | Hybrid Reports (Option B: SQL data + AI analysis separated) | `ADR-014` |
| Spec ADR-014 | Folder Mapping (user-specific & project-specific) | `ADR-015` |
| Spec ADR-015 | File Integrity (safe path, no overwrite, server SHA-256/size, cleanup, recovery) | `ADR-010`, `ADR-013` |
