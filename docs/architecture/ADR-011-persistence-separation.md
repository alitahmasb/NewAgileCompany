# ADR-011: Separate SQL Server System of Record from Vector Persistence

- **Status:** Accepted (`APPROVED`; SQL Server auth/actions/reporting & Python `sqlite-vec` adapter implemented; Migration 003 sync & live integration tests pending)
- **Date:** 2026-11-24 (updated 2026-12-14)
- **Decision owner:** Project owner
- **Supersedes:** Any prototype implementation that colocates relational business data and embeddings in PostgreSQL/pgvector
- **Related:** ADR-001, ADR-005, ADR-009, ADR-010, [ADR-013](ADR-013-document-storage-and-intake-queue.md), [ADR-016](ADR-016-chunk-text-persistence-boundary.md), [ADR-017](ADR-017-prototype-isolation-and-incremental-evolution.md)

## Context

The product requires a durable, auditable relational system of record and a separate embedding/vector retrieval capability. The current prototype uses PostgreSQL for all business entities and pgvector for embeddings in the same database. This conflicts with the SQL Server primary-database requirement and the project owner's explicit requirement to separate relational and vector persistence.

The project already has a local SQLite/Ollama RAG proof of concept. Its current vector implementation stores float arrays as BLOBs and scans them in Python; it is not yet a sqlite-vec implementation.

## Decision

1. **SQL Server is the authoritative relational database.** It owns business entities, relationships, identities, memberships, role assignments, document metadata/version records, ACL metadata, processing states, source references, audit events, approvals, reports and job metadata.
2. **Embeddings and vector retrieval are physically separate from SQL Server.** They must not be stored in the same relational database/schema as business records.
3. **Local PoC implementation:** use a separate SQLite database with the SQLite vector extension `sqlite-vec`. Existing BLOB-based `local_pdf_rag.py` is a migration/reference asset, not proof that sqlite-vec is already installed.
4. **Production vector engine remains open** until measured against the SPS target of 100,000,000+ chunks, authorization-filtered retrieval, operational resilience, backup/restore and lifecycle requirements.
5. Python AI services own extraction, chunking, embedding generation and vector-store operations behind explicit interfaces. The .NET API owns identity, authorization and business transactions.
6. Every vector record must reference stable SQL Server identifiers for project, document, document version and chunk lineage. Vector records are derived/rebuildable data, not authoritative business records.
7. Embedding model name, version, dimension, normalization and chunking profile must be explicit index metadata. Do not hardcode one model's dimension into the business schema.
8. Deletion, reprocessing, version replacement and access revocation must propagate to the vector index. The SQL Server source remains authoritative if the stores become inconsistent.

## Security contract

- Authorization is resolved from SQL Server before candidate text is returned from vector search or sent to an LLM.
- Vector metadata may accelerate filtering but is not the source of truth for access decisions.
- Returned document/version/chunk IDs are revalidated against SQL Server before generation and before citation delivery.
- Policy evaluation or source revalidation failure must fail closed.
- A shared source hash must not merge document ownership or widen access across projects/scopes.

## PR-B local retrieval implementation and benchmark

The local Python adapter uses sqlite-vec cosine KNN with a `project_id:document_id`
partition key. After the .NET authorization boundary supplies permitted document
IDs, the adapter requests at least `top_k + 1` neighbors independently from each
allowed partition. If the `top_k` boundary is tied, it expands that partition's
candidate set until the tie is resolved or the partition is exhausted. It merges
using unrounded cosine distance and breaks exact ties by ascending chunk ID;
public similarity scores are rounded only after ranking. This returns the exact
global top-K within that authorized union: a chunk outside the first K of its
own partition cannot be in the first K of the union. Unauthorized partitions
are never part of a KNN request. Empty ACL input returns no results.

Each store serializes access to its shared SQLite connection. The adapter checks
authoritative/index counts for each queried partition and validates each returned
KNN candidate's chunk identity, partition, and embedding bytes against the
authoritative record; detected mismatches and KNN errors fail closed. This
candidate check avoids a full index scan on every search. Insert/upsert, delete
and reconciliation update the authoritative chunk table and vec0 index in one
SQLite transaction; opening a vec-enabled store rebuilds the index from
authoritative chunk records.
When `REQUIRE_SQLITE_VEC=false`, Python cosine remains supported only if the
extension cannot be loaded, and `get_stats()` labels that engine explicitly.
KNN or consistency errors do not activate that fallback.

Reproducible benchmark command: `python tests/benchmark_vector_store.py`.
The fixed synthetic dataset has 10,000 vectors (100 documents x 100 chunks),
1024 dimensions, values generated by `random.Random(36011).random()`,
`top_k=10`, and 10% ACL document selectivity (10 documents / 1,000 candidate
vectors). It checks that both implementations return identical top-K chunk IDs,
performs three warmups and eleven timed runs using `time.perf_counter()`, and
reports median end-to-end search latency.

Measured on 2026-12-05 with Python 3.13.17, SQLite 3.50.4, sqlite-vec 0.1.9,
Windows 10 build 19045, Intel64 Family 6 Model 183:

| Engine | Median latency |
| --- | ---: |
| sqlite-vec ACL-partitioned KNN | 301.350 ms |
| Python cosine fallback | 88.034 ms |

This synthetic local run measured sqlite-vec at 3.423x the Python fallback
latency; it does not demonstrate a performance improvement. Per-document
partition queries, ACL distribution, corpus shape, storage and hardware affect
results. The benchmark is a reproducibility check, not an NFR acceptance test;
it does not establish production performance or the 100,000,000+ chunk scale.

## Consequences

### Positive
- SQL Server remains the bank-aligned system of record.
- Vector workloads can be tuned, rebuilt, backed up and scaled independently.
- Local development can operate offline with Ollama and SQLite.
- Model changes do not require changing relational business schemas.

### Trade-offs and risks
- Cross-store consistency is not an ACID transaction. Use an indexing job/outbox pattern, idempotent upserts, explicit index states and reconciliation.
- SQLite+sqlite-vec is a local/single-node PoC choice; the SPS production scale target is not proven by this choice.
- Authorization filters and revocation propagation require explicit design and security tests.
- Reindexing must be versioned and observable.

## Required implementation work

- Replace PostgreSQL/Drizzle/Npgsql business persistence with SQL Server persistence.
- Remove pgvector from the business database.
- Define a `IVectorStore`/Python equivalent contract with upsert, search, delete, health and rebuild operations.
- Implement the local SQLite+sqlite-vec adapter and integration tests.
- Add SQL Server document/chunk metadata and indexing job records.
- Add consistency reconciliation and revocation tests.
