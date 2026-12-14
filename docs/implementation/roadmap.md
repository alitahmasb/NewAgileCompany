# Implementation roadmap

The SPS defines four phases. The sequencing details below are proposed dependencies, not expanded product commitments. Each phase should exit with tested behavior, documentation, security evidence and an operational handoff.

## Phase 1 — Foundation

**Specified capabilities:** Security, Project360, Documents, Actions, Folder Scan.

**Recommended order:**

1. Resolve identity source, organization/project authorization scope, document binary storage, folder scan boundary, and audit/encryption requirements.
2. Establish .NET Core API and SQL Server schema boundary (ADR-001/002), React client skeleton (ADR-003), migrations and test harness only after the repository stack is approved.
3. Implement project type, project read/create, project membership authorization, and Project 360 summary.
4. Implement Action lifecycle and project-scoped CRUD.
5. Implement Document/DocumentVersion metadata, upload/reference contract, SHA-256 duplicate detection and observable processing status.
6. Implement manual folder scan, then scheduled scan when scheduler/identity decisions are resolved.

**Exit:** authorized project and action vertical slice passes; folder ingestion deduplicates; unauthorized project/document access is denied; audit and encryption checks are defined; Phase 1 capacity/security criteria are measured.

## Phase 2 — Knowledge Platform

**Specified capabilities:** RAG, Chat, Outlook, Meetings, Contracts.

**Dependencies:** Phase 1 project/document IDs and permission scope; approved Outlook access and retention; approved contract rules; speech/transcription inputs; embedding/vector/LLM decisions; retrieval performance environment.

**Recommended order:** contract/meeting records and provenance; Outlook ingestion; document extraction and chunk lineage; authorization-filtered indexing/retrieval; citation-backed chat; speech-derived meeting knowledge and worklist resolution.

**Exit:** security tests prove denied content never reaches retrieval/model context; cited responses meet retrieval/chat targets under agreed load; missing/ambiguous data enters Worklist.

## Phase 3 — Intelligence

**Specified capabilities:** Knowledge Graph, Reporting, PowerPoint, Blueprint.

**Dependencies:** stable Phase 1–2 entity IDs/provenance and permission checks; approved health/delay/risk/report definitions; output templates/formats; graph relationship semantics.

**Recommended order:** project graph links; permission-filtered reports; PowerPoint and blueprint/diagram/timeline generation; comparative analysis.

**Exit:** generated report and presentation source data are authorized, cited, timestamped and reproducible; graph traversal does not bypass access checks.

## Phase 4 — Autonomous Intelligence

**Specified capabilities:** Background AI, Risk Engine, Executive Copilot, Predictive Analysis.

**Dependencies:** approved risk/contractor/project-health rules, labeled evaluation data, model governance, monitoring, human review and side-effect approval boundaries.

**Recommended order:** scheduled data validation and report preparation; reviewer-facing risk/opportunity findings; executive queries; predictive analysis only after defined evaluation and approval.

**Exit:** model quality, drift/failure monitoring, human oversight and rollback are established; no unreviewed consequential action is taken.

## Cross-phase NFR work

Targets from the SPS: chat <= 5 seconds; RAG retrieval <= 3 seconds; 10,000+ projects; 50,000,000+ documents; 100,000,000+ RAG chunks; 99.9% availability; OWASP Top 10 protections, RBAC, ABAC, audit log and encryption. Capture a measurable baseline early; define percentile, workload, freshness, availability window and recovery objectives with stakeholders rather than inventing them.

## Dependencies and major risks

| Risk/dependency | Affected work | Mitigation / gate |
| --- | --- | --- |
| Identity provider and scope semantics undefined | All access, project membership, RAG | Resolve before production data; use test-only fake principals in isolated tests. |
| Outlook consent, mailbox scope, token handling undefined | Phase 2 | Approve integration/security model before live connection. |
| No retention/deletion policy | Documents, email, voice, vectors, audit | Define source and derived-data lifecycle before production ingestion. |
| “Health,” “near expiry,” “weakest contractor,” “overdue” lack formulas | Reporting/Executive Copilot | Display source facts until approved rules exist. |
| Extraction/model errors or hallucinations | Meetings, RAG, reports, risk | Provenance, confidence/quality measures, human review, failure-visible states. |
| Scale targets lack workload profile | Indexing, retrieval, storage, availability | Benchmark representative data and agree measurement conditions. |
| Repository has no implementation stack or checks | Phase 1 execution | Approve scaffold/SDK/dependency choices before introducing runtime code. |

## First implementation slice

See [backlog](backlog.md#slice-0-project-and-action-foundation). The recommended first slice is Project creation/read plus project-scoped Action lifecycle with authorization seams and tests. It deliberately avoids real credentials, production identity, folder paths, Outlook, or model-provider setup. Production deployment is blocked until those decisions are made.
