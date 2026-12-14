# Solution architecture

## Status and architecture baseline

This is the target architecture in SPS v1.0, clarified by ADR-011 and ADR-012. The current repository contains a prototype that does not yet conform; see the 2026-11-24 implementation conformance audit. Target stack: React client, .NET Core authoritative API, SQL Server relational system of record, physically separate vector store, Python AI/document-processing services, and local Ollama runtime for the offline-first PoC. Local vector PoC: a separate SQLite database with sqlite-vec. Production vector technology remains open pending representative scale, ACL, recovery and operations tests. PostgreSQL/pgvector is not an approved substitute.

## Logical architecture

```text
React Client
    |
.NET Core API Gateway
    |-- Project Services
    |-- Reporting Services
    `-- AI Gateway
          |
       SQL Server (primary database)
          |
       Python AI Services
          |-- Vector DB
          |-- RAG Engine
          |-- LLM Orchestrator
          `-- Embedding Model
```

The diagram preserves the SPS logical components. It does not imply that SQL Server hosts vectors, that the AI service directly bypasses the API authorization boundary, or that every component must be a separate deployable.

## Component and ownership boundaries

| Component | Responsibilities and subsystem mapping | Suggested module ownership |
| --- | --- | --- |
| React Client | Project 360, dashboards, chat, reports, exports, Smart Worklist | `src/web/` (proposal) |
| .NET Core API Gateway | REST API, authentication integration, authorization policy enforcement, validation, audit context and routing | `src/api/` and `src/platform/` (proposal) |
| Project Services | Project type, membership, status, KPI, schedule, actions, contracts, meetings and project links; SUB-01, SUB-03–05 | `src/modules/projects/`, `actions/`, `contracts/`, `meetings/` (proposal) |
| Document Intelligence | Upload/folder scan, SHA-256 duplicate detection, metadata/versioning, extraction, OCR, tagging/classification; SUB-02 | `src/modules/documents/` (proposal) |
| Email Intelligence | Outlook ingest, project classification and extraction of candidate actions/decisions; SUB-06 | `src/modules/email/` (proposal) |
| Organization Knowledge | Organization, department, title, responsibility context; SUB-07 | `src/modules/organization/` (proposal) |
| Knowledge Graph | Project links among Contract, Meeting, Email, Action, Risk, Decision and Document; SUB-08 | `src/modules/knowledge-graph/` (proposal) |
| AI Gateway | Authenticated internal boundary for indexing, retrieval and generation requests; no protected content bypass | `src/modules/ai-gateway/` (proposal) |
| Python AI Services | Embeddings, RAG, LLM orchestration, speech, background analysis; SUB-09, SUB-13 | `src/ai/` (proposal) |
| Reporting Services | Executive, Project Health, Contract, Risk, Delay, Meeting and Comparative Analysis; SUB-10–12 | `src/modules/reporting/` (proposal) |
| Smart Worklist | Missing metadata, unknown values and conflicts requiring human resolution | `src/modules/worklist/` (proposal) |
| SQL Server | Primary relational system of record (ADR-001) | Schema/migrations owned by the relevant module (proposal) |
| Separate Vector Store | Embeddings, chunk retrieval and index metadata; not authoritative for permissions or business facts | Python vector-store adapter; SQLite + sqlite-vec for local PoC |

Each module owns its domain rules and persistence contract. Cross-module dependencies should use explicit application interfaces/DTOs and events; avoid direct table ownership by unrelated modules. These are boundary recommendations, not a commitment to microservices.

## Key data flows

### Project documents and folder scans

1. An authorized user or scheduled Folder Intelligence Service requests a manual/scheduled scan of a project folder.
2. The scanner validates project access and supported file type; computes SHA-256.
3. An existing hash is ignored as a duplicate; a new file receives a Document and DocumentVersion record and enters extraction/OCR/tagging/classification.
4. Processing status and failure are visible. Derived chunks and embeddings are created only after source access scope is known.
5. Indexing records source document/version, chunk lineage, and permission metadata. Reindexing removes or supersedes stale content without widening access.

### Authorization-first RAG

1. Client submits `ChatQueryRequest` to the .NET API.
2. API resolves user identity and applicable Personal/Project/Department/Organization/System policy.
3. Only allowed document/version/chunk IDs are sent to the RAG retrieval boundary.
4. RAG retrieves and reranks within the allowed candidate set; it sends bounded evidence to the LLM Orchestrator.
5. The response includes answer status and citations. API revalidates citations against current access before returning.
6. Audit records capture the access/query operation without storing unnecessary sensitive prompt or document content.

This flow enforces **Authorization First, Retrieval Second, LLM Third**. A vector DB filter alone is not the security authority.

### Meetings and speech

Audio (wav, mp3, m4a) or text is processed into transcript, summary, participants, decisions, actions and risks. Incomplete/ambiguous results create Smart Worklist items such as Unknown Attendees, Unknown Meeting Time, or Missing Action Owner. Candidate records retain source references and do not become authoritative until reviewed under an approved workflow.

### Outlook email

An approved Outlook integration ingests authorized mail and attachments, classifies project association, and extracts candidate actions and decisions. Mailbox/tenant scope, consent, delegated access, token handling, data retention and synchronization semantics are approval gates. The integration does not expand scope into an organizational correspondence system.

### Background AI and reporting

Background AI runs deep analysis, risk detection, data validation, report preparation and opportunity detection against permission-scoped data. Findings and generated reports carry provenance and run state; policies for review/approval and retention must be decided before autonomous side effects are implemented.

## API and internal contract names

See the [API contract](api-contract.md) for proposed routes and policy requirements. Initial boundary DTOs: `CreateProjectRequest`, `ProjectResponse`, `ProjectSummaryResponse`, `CreateActionRequest`, `ActionResponse`, `UpdateActionStatusRequest`, `DocumentIngestRequest`, `DocumentResponse`, `FolderScanRequest`, `FolderScanResponse`, `ChatQueryRequest`, `ChatAnswerResponse`, `CitationDto`, `CreateWorklistItemRequest`, and `ResolveWorklistItemRequest`.

Proposed events: `ProjectCreated`, `ProjectMemberAssigned`, `ActionCreated`, `ActionStatusChanged`, `DocumentIngestRequested`, `DocumentIngested`, `DocumentDuplicateDetected`, `FolderScanRequested`, `FolderScanCompleted`, `MeetingAnalysisCompleted`, `WorklistItemCreated`, `WorklistItemResolved`, `EmailIngested`, `RiskFindingCreated`, and `ReportGenerated`. Events are internal contracts, not assumed broker messages; transport, schema versioning, retry, and delivery guarantees are open decisions.

## Security, reliability and scale

- Apply the [security model](../security/security-model.md) at API, service, indexing, retrieval, generation, export and audit boundaries.
- SQL Server is the primary database by ADR-001. Encrypt data in transit and at rest; specific key management and classification are unresolved.
- Enforce OWASP Top 10 protections, RBAC and ABAC (ADR-009), audit logs, input validation, safe file processing, and least privilege.
- Availability target: 99.9%. No recovery-time/recovery-point targets are specified.
- Scale targets: 10,000+ projects; 50,000,000+ documents; 100,000,000+ RAG chunks.
- Performance targets: chat <= 5 seconds; RAG retrieval <= 3 seconds. Measurement start/end, percentile, load shape and cold/warm conditions must be agreed before performance sign-off.
- Design for idempotent file ingestion by SHA-256 and observable failures; scan scheduling, retention and retry policy require decisions.
- Do not select sharding, cache, queue, graph database, orchestration platform, or cloud topology without workload/security decision.

## Persistence ownership

SQL Server owns business entities, identities, memberships, ACL metadata, document/version records, source-file hashes, processing jobs, approvals, reports, worklists and audit records. The separate vector store owns derived chunk/vector records and minimal retrieval metadata. Every vector record references stable SQL Server project/document/version/chunk identifiers.

The existing local_pdf_rag.py stores vectors as BLOBs and computes cosine similarity in Python; it is not yet a sqlite-vec implementation. Cross-store writes require idempotent indexing jobs, explicit index states, retries, reconciliation and revocation/deletion propagation.

## ADR summary

| ADR | Decision in SPS | Current interpretation |
| --- | --- | --- |
| ADR-001 | SQL Server primary database | Relational system of record. |
| ADR-002 | .NET Core backend | API gateway and backend services. |
| ADR-003 | React frontend | Web client. |
| ADR-004 | Python AI Services | AI processing boundary. |
| ADR-005 | Embedding-based RAG | Embeddings support indexing/retrieval; vector persistence is separate by ADR-011. |
| ADR-006 | Outlook Integration | Outlook is the email source. |
| ADR-007 | Background AI | Background analysis capability. |
| ADR-008 | Knowledge Graph | Project Knowledge Graph capability; storage/technology open. |
| ADR-009 | RBAC + ABAC | Authorization policy combines roles and attributes; vocabulary and precedence require confirmation. |
| ADR-010 | Hash-based deduplication | SHA-256 duplicate detection over original file bytes. |
| ADR-011 | Separate relational/vector persistence | SQL Server + separate vector store; local PoC SQLite + sqlite-vec. |
| ADR-012 | Local-first AI runtime | Ollama local default; Python service boundary; replaceable providers. |

## Open decisions and risks

The SPS does not decide identity provider, organization/department authority, user provisioning, authorization-policy precedence, storage of binary files, vector DB or graph implementation, queue/scheduler, LLM/embedding model, Outlook consent and token architecture, Jira scope, file limits, retention/deletion policy, audit retention, recovery targets, production topology, report formulas, or operational ownership. These are decision gates, not defaults to silently fill in.
