# ADR-016: Chunk Text Persistence Boundary (SQLite Vector Store vs SQL Server)

- **Status:** Accepted (`APPROVED` by Product Owner on 2026-12-14)
- **Date:** 2026-12-14
- **Decision owner:** Product Owner
- **Related:** `ADR-001`, `ADR-005`, `ADR-009`, `ADR-011`, `ADR-012`
- **Reconciles Spec v0.9 Open Item:** `OPEN-007`, `DBR-004`

## Context

Inspection of the observed SQL Server `document_chunks` schema (Spec v0.9 Section 10) revealed that it stores `document_id`, `version_id`, `chunk_index`, `content_sha256`, `char_count`, and `index_status`, without a full chunk text column. Meanwhile, the physically separate Python vector adapter (`src/ai/vector_store.py`, `SqliteVecVectorStore`) stores full chunk text (`content`) alongside `embedding_blob` and lineage identifiers (`project_id`, `document_id`, `version_id`, `chunk_id`, `source_sha256`, `model_name`, `dimensions`, `chunking_profile`) in SQLite/`sqlite-vec`.

An explicit data ownership decision was required to eliminate ambiguity (`OPEN-007` / `DBR-004`) and prevent duplicating large unstructured text blobs across both stores unintentionally.

## Decision

1. **SQL Server Owns Structured Metadata, Lifecycle, and Authorization:**
   - SQL Server is the authoritative system of record for `documents`, `document_versions`, `document_chunks` metadata (`document_id`, `version_id`, `chunk_index`, `content_sha256`, `char_count`, `index_status`), project membership, access scope, audit logs, and processing/indexing job states.
2. **SQLite / `sqlite-vec` Owns Full Chunk Text and Vector Embeddings (Derived Store):**
   - Full chunk text (`content`) and 1024-dimensional embeddings (`qwen3-embedding:0.6b`) are persisted in the physically separate SQLite / `sqlite-vec` vector database (`vector_chunks` + `vec_chunks_index`).
   - Vector/chunk text records are **derived, rebuildable artifacts** tied to immutable source files on the Windows Local File System (`ADR-013`) and SQL Server document/version IDs.
3. **Mandatory Cross-Store Integrity & Security Invariants:**
   - Every chunk stored in SQLite must match its SQL Server `project_id`, `document_id`, `version_id`, `chunk_id`, and `content_sha256`.
   - Retrieval must obey `Authorization First -> Retrieval Second -> LLM Third`: SQL Server resolves allowed `document_id`s first, SQLite searches only those authorized partitions (`project_id:document_id`), and `.NET` revalidates returned hits against SQL Server before LLM generation or citation delivery.
   - Document deletion, version replacement, or access revocation must trigger deletion/reconciliation in SQLite (`delete_by_document` / `reconcile_with_authorized_ids`), verified by automated cross-store integrity tests.

## Consequences

### Positive
- Keeps SQL Server lean and focused on transactional integrity, permissions, and lifecycle tracking.
- Aligns directly with the existing tested `SqliteVecVectorStore` implementation in `src/ai/vector_store.py` without requiring a destructive SQL Server migration.
- Ensures full rebuildability from original local files + OCR/extraction outputs if chunking or embedding models change.

### Trade-offs and Risks
- Cross-store consistency between SQL Server (`document_chunks.index_status`) and SQLite (`vector_chunks`) is not a single ACID transaction; requires idempotent upserts, explicit `index_status` transitions, and scheduled/triggered reconciliation tests.
- Backup/restore (`OPEN-018`) must either back up the SQLite vector file alongside SQL Server + local files or document a verified rebuild runbook from source files.

## Alternatives Considered

- **Store full chunk text in SQL Server `document_chunks` (`nvarchar(max)`):** Rejected by Product Owner for Phase A to avoid duplicating text payloads and bloating SQL Server when SQLite already holds chunk text for retrieval.
