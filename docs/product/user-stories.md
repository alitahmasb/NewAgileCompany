# Product epics and user stories

Stories express intended outcomes. Acceptance criteria are testable behavioral baselines; business thresholds not set by the SPS remain explicit decision points.

## EPIC-01 — Project 360 Core (SUB-01)

**US-01.1 — Register a project.** As a project manager, I can create a project with its type, status, members, roles, KPIs and schedule so that it has a managed project record.

- Given valid project details and authorization, when I create a project, then it receives a stable ID and is visible only to authorized users.
- A project can be classified as Internal or Outsourced without forcing the other type's contract data onto it.
- Validation of required fields and allowed transitions must follow approved policy; unknown fields are not invented.

**US-01.2 — View project 360.** As an authorized member or manager, I can see linked documents, contracts, meetings, actions, risks, decisions, KPIs and schedule in one project view.

- Each linked item identifies its source record and permission scope.
- An unauthorized item is omitted, not disclosed as a count, title or citation.

## EPIC-02 — Document and Folder Intelligence (SUB-02)

**US-02.1 — Ingest and classify project knowledge.** As a project member, I can add PDF, Word, Excel, PowerPoint, email, voice and image files and see extraction/OCR, tagging and classification status.

- Supported source type is recorded; extraction failures are visible and do not appear as successful processing.
- SHA-256 is computed for new files; identical hashes follow the specified duplicate-ignore behavior.
- The document and version are linked to a project only after authorization.

**US-02.2 — Scan a project folder.** As an authorized operator, I can trigger or schedule a scan and inspect new, duplicate, processed and failed files.

- Repeated scans do not reprocess an identical SHA-256 file.
- Manual and scheduled scans use the same authorization and audit controls.

## EPIC-03 — Contract Management (SUB-03)

**US-03.1 — Track outsourced obligations.** As an authorized project manager, I can manage Contracts, Amendments, Guarantees, Payments and Deliverables and see upcoming expiry or missing data.

- Related items resolve to the correct project and contract.
- “Near expiry” alerts use an approved configurable business rule; until defined, the system exposes expiry dates but does not guess the threshold.

## EPIC-04 — Meeting and Speech Intelligence (SUB-04)

**US-04.1 — Convert a meeting source into reviewable knowledge.** As a project member, I can submit audio or text and receive a transcript, summary, participants, decisions, actions and risks with source references.

- Audio formats include wav, mp3 and m4a.
- Unknown attendees, unknown meeting time, or incomplete extraction create a Smart Worklist item rather than fabricated values.
- Extracted decisions/actions remain candidates until accepted under an approved workflow.

## EPIC-05 — Action Management (SUB-05)

**US-05.1 — Track an action lifecycle.** As an action owner or authorized project manager, I can view and update actions through Open, InProgress, Blocked, Delayed, Completed and Cancelled.

- Action owner, due date, project, status and provenance are available to authorized users.
- Missing owner creates a worklist item; exact transition constraints require business approval.

## EPIC-06 — Email Intelligence (SUB-06)

**US-06.1 — Derive project knowledge from Outlook.** As an authorized user, I can connect approved Outlook data for project classification and candidate action/decision extraction.

- Ingested email and attachments retain source linkage and access boundaries.
- Analysis does not silently send mail or make a candidate authoritative.
- Tenant, consent, mailbox scope, delegated access and data-retention behavior are approved before live integration.

## EPIC-07 — Organization Knowledge (SUB-07)

**US-07.1 — Use organizational context safely.** As an authorized administrator, I can maintain or consume approved organizations, departments, titles and responsibilities.

- Department-scoped data is only visible according to approved department policy.
- Organizational hierarchy and source of truth are not inferred from names or email content.

## EPIC-08 — Project Knowledge Graph (SUB-08)

**US-08.1 — Navigate project relationships.** As an authorized user, I can discover links among Project, Contract, Meeting, Email, Action, Risk, Decision and Document.

- Graph traversal applies the same access checks as direct retrieval.
- A hidden node or edge cannot leak protected content or existence.

## EPIC-09 — RAG Engine and Chat (SUB-09)

**US-09.1 — Ask an evidence-based project question.** As an authorized user, I can ask a natural-language question and receive a cited answer from permitted project knowledge.

- Authorization filtering occurs before retrieval; unauthorized documents/chunks never reach retrieval or the LLM.
- Each factual citation resolves to an accessible source/version; unsupported answers state insufficient evidence.
- Retrieval latency target is <= 3 seconds and chat response target <= 5 seconds under agreed measurement conditions.

## EPIC-10 — Executive Copilot (SUB-10)

**US-10.1 — Ask for management insight.** As a manager, I can request authorized views of high-risk projects, near-expiry contracts, overdue actions and contractor performance.

- Results include scope, evidence, freshness and the approved scoring/filter definition.
- Until “high-risk,” “near expiry,” “overdue,” and contractor performance are defined, show source facts or require a configured rule; do not invent rankings.

## EPIC-11 — Reporting Engine (SUB-11)

**US-11.1 — Generate an authorized report.** As a manager, I can request Executive, Project Health, Contract, Risk, Delay, Meeting or Comparative Analysis reports.

- Report is permission-scoped and has an as-of time and traceable source references.
- Health, delay and comparison formulas are versioned and approved before being represented as authoritative.

## EPIC-12 — Presentation Generator (SUB-12)

**US-12.1 — Export project intelligence.** As an authorized user, I can generate Word, PDF, Excel, PowerPoint, Architecture Diagram, Flow Diagram, Blueprint, Dashboard, Executive Summary, Comparative Report, Diagram and Timeline outputs.

- Export content preserves source citations, access scope and generation time.
- Output format availability and template ownership are explicit; no unsupported format is represented as generated. The required product outputs are Word, PDF, Excel, PowerPoint, Architecture Diagram, Flow Diagram, Blueprint, Dashboard, Executive Summary and Comparative Report. SUB-12 additionally specifies Diagram and Timeline outputs.

## EPIC-13 — Background AI Engine (SUB-13)

**US-13.1 — Prepare findings for human review.** As a project manager, I can review background deep analysis, risk detection, data validation, report preparation and opportunity detection.

- Each run is attributable and its inputs/model/configuration and result status are recorded according to approved audit policy.
- Generated findings remain reviewable suggestions; failures and stale runs are visible.

## EPIC-14 — Smart Worklist

**US-14.1 — Resolve incomplete or conflicting data.** As an authorized reviewer, I can work items for Unknown Attendees, Unknown Meeting Time, Missing Contract Data, Missing Action Owner, Data Conflict and Missing Metadata.

- Each item identifies the missing/conflicting field, source, owner/queue and status.
- Resolution records who decided what and links back to the source; permissions apply to both item and evidence.

## EPIC-15 — Security and audit

**US-15.1 — Access only permitted information.** As an organization, we need Personal, Project, Department, Organization and System scopes enforced before content retrieval.

- Tests prove unauthorized content, metadata and citations cannot flow to retrieval, model context or API responses.
- Access and sensitive mutations are auditable; encryption and OWASP Top 10 protections are verified.
