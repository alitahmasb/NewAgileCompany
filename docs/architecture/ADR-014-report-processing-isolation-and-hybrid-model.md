# ADR-014: Isolated Report Processing Queue and Hybrid Report Model (Option B)

- **Status:** Accepted (`APPROVED` by Product Owner on 2026-12-14)
- **Date:** 2026-12-14
- **Decision owner:** Product Owner
- **Related:** `ADR-001`, `ADR-002`, `ADR-007`, `ADR-012`, `ADR-013`
- **Reconciles Spec v0.9 Draft IDs:** Spec ADR-009, Spec ADR-010, Spec ADR-013

## Context

Management reporting combines authoritative operational facts from SQL Server (project status, progress, actions, deadlines, history) with documentary evidence and local AI analysis (risks, delays, recommendations, conflict callouts). Heavy document ingestion batches can occupy the document worker for extended periods. Running report generation on the same queue or synchronously in HTTP would either block reports behind PDF backlogs or time out user requests.

## Decision

1. **Hybrid Report Model (Option B):**
   - Generated management reports combine **authoritative SQL Server facts** with **evidence-backed AI analysis/conclusions**.
   - Deterministic system data (SQL Server) and AI-generated interpretation/recommendations must be **visually and structurally separated** in both API contracts and rendered outputs.
   - AI-generated recommendations must be explicitly labeled as suggestions/analysis, never presented as verified system facts.
   - Reports must include generation timestamp (UTC), project scope, applied filters, and explicit data limitations/conflicts (including unavailable source sections such as unpopulated meetings/contracts).
2. **Independent Report Queue and `.NET BackgroundService`:**
   - Report generation uses its own **dedicated SQL Server durable queue table** and an **independent `.NET BackgroundService`**, physically and logically isolated from the Document Processing queue/worker (`ADR-013`).
   - Report submission endpoints validate authorization/inputs, enqueue a durable `ReportJob`, and return `202 Accepted` with `jobId` and `correlationId`.
   - Report Worker failures or long runs must not block Document Ingestion, and Document Ingestion backlogs must not block Report Generation.
   - No external Message Broker is introduced.
3. **Coexistence with Existing On-Demand Instant Report:**
   - The currently implemented synchronous `GET /api/v1/projects/{projectId}/instant-report` (SQL-only printable snapshot) remains preserved until explicitly superseded or extended per the Product Owner's incremental evolution policy (`ADR-017`).

## Consequences

### Positive
- Prevents document ingestion spikes from starving executive reporting.
- Preserves strict provenance and trust by preventing AI prose from obscuring authoritative SQL metrics.
- Reuses SQL Server and `.NET BackgroundService` without adding broker infrastructure.

### Trade-offs and Open Gates
- Concurrent Ollama calls from Document Worker (embeddings) and Report Worker (generation) on an 8 GB GPU (`RTX 3050`) require bounded concurrency/VRAM testing on target hardware.
- Output formats (HTML/PDF/Word/Excel) and artifact storage/retention (`OPEN-011`) plus manual vs scheduled triggers (`OPEN-012`) remain open decisions to confirm prior to Priority Step 9 implementation.

## Alternatives Considered

- **Shared queue for documents and reports:** Rejected; violates `FR-016` and allows ingestion backlogs to starve reporting.
- **SQL-only reporting without AI analysis:** Rejected; does not fulfill Product Owner's Option B decision (`FR-015`).
- **Pure AI narrative reporting:** Rejected; risks hallucinating KPIs and conflating factual metrics with inference.
