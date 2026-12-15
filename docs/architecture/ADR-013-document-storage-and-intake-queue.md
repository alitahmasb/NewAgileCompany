# ADR-013: Document Storage, Async Intake (202 Accepted), and Durable FIFO Processing Queue

- **Status:** Accepted (`APPROVED` by Product Owner on 2026-12-14)
- **Date:** 2026-12-14
- **Decision owner:** Product Owner
- **Related:** `ADR-001`, `ADR-002`, `ADR-004`, `ADR-010`, `ADR-011`, `ADR-012`, `ADR-015`, `ADR-016`
- **Reconciles Spec v0.9 Draft IDs:** Spec ADR-007, Spec ADR-008, Spec ADR-010, Spec ADR-012, Spec ADR-015

## Context

Document ingestion involves validating user/project permissions, persisting uploaded binary files safely, computing cryptographic integrity hashes, running CPU-bound PDF/OCR extraction (via Python), chunking, generating local embeddings via Ollama (`qwen3-embedding:0.6b`), and indexing into SQLite/`sqlite-vec`. Running extraction or LLM/embedding calls inside an HTTP upload request violates responsiveness, causes timeouts, risks VRAM contention on an 8 GB GPU (`RTX 3050`), and provides no crash recovery.

## Decision

1. **Document Binary Storage (Windows Local File System):**
   - Store uploaded source binaries on the **Windows Local File System** under a single configured canonical root directory.
   - Do **not** add MinIO, Amazon S3, cloud object storage, or speculative storage adapter frameworks in Phase A.
2. **Safe File Handling & Server-Side Integrity:**
   - Storage paths are generated exclusively by the `.NET` server (never derived directly from client-supplied paths); canonical path checks must prevent Path Traversal and accidental overwrite.
   - The `.NET` server validates file extension, content/MIME type, filename, and maximum size (exact policy limits tracked in `OPEN-016`).
   - The `.NET` server computes **SHA-256** and **byte size** directly over the received raw binary bytes; client/agent-reported hashes or sizes are never trusted.
   - File write and SQL Server document/version/job registration must maintain consistency via atomic ordering plus controlled compensation/orphan cleanup on failure.
3. **Asynchronous Intake (`202 Accepted`):**
   - The Document Intake API validates authorization and file integrity, stores the file, persists document/version metadata and a durable SQL Server queue job, and immediately returns **`202 Accepted`** with `jobId`, `status`, status endpoint URL, and `correlationId`.
   - No PDF extraction, OCR, chunking, embedding, or LLM call may execute inside the HTTP intake request path.
4. **SQL Server Durable Queue + `.NET BackgroundService` (No Message Broker):**
   - Persist document processing jobs in Microsoft SQL Server (not in-memory dictionaries).
   - Process jobs via a `.NET BackgroundService` worker using **atomic claim semantics** (preventing double execution), **FIFO ordering**, and **single-worker / one-document-at-a-time** concurrency in Phase A/demo.
   - Do **not** introduce RabbitMQ, Kafka, Redis Streams, Azure Service Bus, or any external Message Broker.
   - Support crash recovery for jobs stranded in `Processing`, bounded retries with backoff, poison/dead-letter `Failed` state, and full observability (`correlationId`, `jobId`, timestamps, duration, attempt count, structured error).

## Consequences

### Positive
- Simple, auditable, Windows/local-network friendly operations with zero extra broker/storage infrastructure.
- Protects the 8 GB VRAM GPU and CPU from concurrent OCR/embedding exhaustion.
- Survives API/worker restarts without losing accepted upload jobs.

### Trade-offs and Open Gates
- Single-worker FIFO throughput is bounded by local hardware; future horizontal scaling will require a new ADR.
- Exact retry counts, backoff schedule, poison-job thresholds (`OPEN-010`), and file size/type/encrypted-PDF limits (`OPEN-016`) must be confirmed before implementing Migration 004 / worker logic.
- Backup/restore procedures must coordinate SQL Server backups with the Windows local document root (`OPEN-018`).

## Alternatives Considered

- **MinIO / S3 object storage:** Rejected for Phase A due to operational overhead on a local 5-PC Windows demo setup.
- **External Message Broker (RabbitMQ/Kafka):** Rejected; SQL Server durable queues meet Phase A reliability and simplicity targets.
- **Synchronous HTTP processing or in-memory Python job registry (`_INGESTION_JOBS`):** Rejected; violates crash recovery (`NFR-002`) and non-blocking upload (`FR-005`).
