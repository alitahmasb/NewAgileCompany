# Implementation backlog

Items are implementation-ready at the contract and behavior level; unresolved platform/business decisions are recorded as gates. Paths, routes and DTO names are proposed until the repository selects a code stack. Dependencies are explicit: “none” means the item has no prerequisite in this backlog.

## Slice 0 — Project and Action Foundation

**Goal:** an executable, testable first vertical slice that creates and reads a project, then creates, lists and transitions a project action through the specified statuses.

**Proposed ownership:** `src/modules/projects/` owns project creation/read and project type; `src/modules/actions/` owns Action lifecycle; `src/platform/authorization/` owns policy interfaces; `src/api/` exposes the REST boundary; `tests/` owns unit/API/integration tests. These folders are proposals only. SQL Server is the specified primary database, but local developer credentials and provisioning are not specified.

**Sequence**

1. **GATE-0 — Select executable stack and test setup.** Confirm .NET SDK/runtime version, React/Python scope for the slice, SQL Server test strategy, repository commands and migration tool. Do not fabricate credentials. A fake/test authorization principal is permitted only in isolated tests.
2. **STORY-0.1 — Define project/action contracts.** Add proposed `CreateProjectRequest`, `ProjectResponse`, `CreateActionRequest`, `ActionResponse`, `UpdateActionStatusRequest`; define `ProjectCreated`, `ActionCreated`, `ActionStatusChanged` only if eventing is needed by approved design.
3. **STORY-0.2 — Create and read projects.** Persist project ID, name, project type, status and timestamps; support Internal and Outsourced types without assuming both require identical data. `POST /api/v1/projects`; `GET /api/v1/projects/{projectId}`.
4. **STORY-0.3 — Enforce project policy seam.** Resolve actor through an injected identity/policy interface; tests prove creator/member access and denial. Do not select production identity provider or invent department rules.
5. **STORY-0.4 — Manage project actions.** Add/list actions and update status using the exact values Open, InProgress, Blocked, Delayed, Completed and Cancelled. Proposed routes: `POST /api/v1/projects/{projectId}/actions`, `GET /api/v1/projects/{projectId}/actions`, `PATCH /api/v1/actions/{actionId}/status`.
6. **STORY-0.5 — Verify persistence and audit boundary.** Use SQL Server integration tests if an approved isolated test instance is available; otherwise make SQL-backed integration validation a documented blocker, not a passing substitute. Assert project/action authorization and mutation audit hook behavior.

**Acceptance:** create/read project; action create/list/status update; invalid status rejected; access denied for out-of-scope principal; action cannot be accessed through another project; no production credentials committed; focused tests and setup docs pass. Transition graph, required fields and membership authority must be approved before final business validation.

## EPIC-01 — Foundation and Project 360

- **STORY-01.1 — Project lifecycle:** define project type, status, members, roles, KPI and schedule. **AC:** authorized create/read/update; Type A/Type B represented; validation reflects approved policy. **Tasks:** contract; SQL schema/migration; API; project summary; tests. **Depends:** GATE-0, identity scope decision.
- **STORY-01.2 — Project 360 view:** show authorized linked project knowledge. **AC:** each displayed item is source-linked and authorized; hidden records do not leak names/counts. **Tasks:** summary query/read model; UI; policy tests. **Depends:** 01.1 and owning entity modules.

## EPIC-02 — Documents and Folder Intelligence (SUB-02)

- **STORY-02.1 — Register and version documents:** support PDF, Word, Excel, PowerPoint, Email, Voice and Image metadata. **AC:** logical `Documents` and `DocumentVersions`; processing state visible; authorization at ingest/read. **Tasks:** source reference/storage decision; DTOs; migration; tests. **Depends:** 01.1, storage/retention decision.
- **STORY-02.2 — Deduplicate files:** compute SHA-256 for new file. **AC:** identical hash is ignored per SPS behavior and outcome is observable; no cross-scope data leak. **Tasks:** hashing; idempotency; duplicate tests. **Depends:** 02.1, hash scope decision.
- **STORY-02.3 — Scan project folder:** scheduled and manual scan. **AC:** new, duplicate, processed and failed items distinguishable; repeated scan is safe. **Tasks:** folder access contract; scan coordinator; schedule trigger; audit/telemetry. **Depends:** 02.1–02.2, folder identity/scheduler decisions.
- **STORY-02.4 — Extract/OCR/classify:** extract, OCR, tag and classify supported files. **AC:** failures visible; derived output references source version. **Tasks:** parser/OCR selection; processing pipeline; evaluation fixtures. **Depends:** 02.1, approved libraries/providers.

## EPIC-03 — Contracts (SUB-03)

- **STORY-03.1 — Manage contract records:** Contract, Amendment, Guarantee, Payment and Deliverable. **AC:** records link to contract/project; Type A does not require contract. **Tasks:** schema/API/UI/validation. **Depends:** 01.1, business definitions.
- **STORY-03.2 — Contract report and expiry view:** show expiry dates and completeness. **AC:** exact date shown; alert threshold only applied after approval. **Depends:** 03.1 and expiry rule decision.

## EPIC-04 — Meetings and Speech (SUB-04)

- **STORY-04.1 — Meeting records:** meeting, file, attendee and decision. **AC:** source references retained; unknown attendee/time creates Worklist item. **Tasks:** models/API/UI/policy tests. **Depends:** 01.1, 02.1.
- **STORY-04.2 — Speech analysis:** accept wav/mp3/m4a and produce transcript, participants, decisions and actions. **AC:** provenance retained; incomplete output routed to review; no fabricated values. **Tasks:** speech provider decision, pipeline, evaluation. **Depends:** 04.1 and provider approval.

## EPIC-05 — Actions (SUB-05)

- **STORY-05.1 — Action lifecycle:** implement specified statuses and ownership. **AC:** all six values supported; due/owner changes audited; missing owner routes to Worklist. **Tasks:** schema/API/UI/tests. **Depends:** Slice 0; final transition/overdue rules approved.

## EPIC-06 — Email Intelligence (SUB-06)

- **STORY-06.1 — Outlook ingestion:** ingest permitted messages and attachments. **AC:** mailbox scope and project association traceable; errors visible; no unauthorized content. **Tasks:** tenant/consent/auth/retention decisions; connector; sync state. **Depends:** 02.1, 01.1 and approved Outlook security model.
- **STORY-06.2 — Extract project/action/decision candidates:** classify subject/project and extract candidate actions/decisions. **AC:** source cited; human confirmation path; no mail sending. **Depends:** 06.1, worklist.

## EPIC-07 — Organization Knowledge (SUB-07)

- **STORY-07.1 — Organization context:** organizations, units/departments, titles and responsibilities. **AC:** source of truth and department policy approved; reads respect scope. **Tasks:** source integration, model and tests. **Depends:** identity/hierarchy decision.

## EPIC-08 — Knowledge Graph (SUB-08)

- **STORY-08.1 — Link project entities:** Project links to Contract, Meeting, Email, Action, Risk, Decision and Document. **AC:** traversals return only authorized nodes and edges. **Tasks:** relationship schema/API/query/tests. **Depends:** entity modules and authorization filter.

## EPIC-09 — Authorization-first RAG and Chat (SUB-09)

- **STORY-09.1 — Index source versions:** chunk, embed, index and reindex. **AC:** each chunk traces to version and policy scope; revocation/deletion removes eligibility. **Tasks:** chunk contract, embedding selection, vector store, lifecycle. **Depends:** 02.1, ADR-005 implementation decision, deletion policy.
- **STORY-09.2 — Retrieve and cite:** retrieve only authorized chunks. **AC:** unauthorized candidates never reach retrieval/LLM; citation resolves to accessible source/version; retrieval <= 3 seconds under agreed load. **Tasks:** policy-filtered retrieval boundary, citation DTO, adversarial tests. **Depends:** 09.1, security-model approval.
- **STORY-09.3 — Chat answer:** answer with cited evidence and explicit insufficient-evidence behavior. **AC:** citation rechecked on response; chat <= 5 seconds under agreed load; failures visible. **Tasks:** AI gateway, API, UX, RAG evaluation. **Depends:** 09.2, LLM/provider and measurement decisions.

## EPIC-10 — Executive Copilot (SUB-10)

- **STORY-10.1 — Management queries:** high-risk projects, near-expiry contracts, overdue actions, contractor analysis. **AC:** outputs authorized and evidence-backed; ranking requires approved definitions. **Depends:** 03, 05, 09 and business metric approval.

## EPIC-11 — Reporting (SUB-11)

- **STORY-11.1 — Generate report types:** Executive, Project Health, Contract, Risk, Delay, Meeting and Comparative Analysis. **AC:** as-of timestamp, authorized source set and citations; formulas versioned. **Depends:** relevant modules and approved definitions.

**Current implementation slice:** the Management Dashboard and an on-demand,
printable per-project report are implemented for SQL Server project, action,
and action-history records. Meeting, decision, risk, dependency, and document
sources are not present in the current operational schema and are identified
as unavailable in the report. This slice does not complete STORY-11.1's
remaining report types, source integrations, or formula/citation requirements.

## EPIC-12 — Presentation Generator (SUB-12)

- **STORY-12.1 — Export documents and diagrams:** Word, PDF, Excel, PowerPoint, Architecture Diagram, Flow Diagram, Blueprint, Dashboard, Executive Summary, Comparative Report, Diagram and Timeline. **AC:** output status/format accurate; source and access scope retained. **Depends:** 11.1, output-template/security decisions.

## EPIC-13 — Background AI and Risk Engine (SUB-13)

- **STORY-13.1 — Background analysis:** Deep Analysis, Risk Detection, Data Validation, Report Preparation, Opportunity Detection. **AC:** run status and provenance recorded; failures visible; human review before consequential action. **Depends:** source modules, scheduler, model governance.
- **STORY-13.2 — Risk categories:** Contract, Schedule, Dependency, Resource, Knowledge, Vendor and Governance. **AC:** each finding has evidence, category and review status; quality evaluated against labeled data. **Depends:** 13.1 and approved risk definitions.

## EPIC-14 — Smart Worklist

- **STORY-14.1 — Create and resolve review items:** six specified reasons: Unknown Attendees, Unknown Meeting Time, Missing Contract Data, Missing Action Owner, Data Conflict, Missing Metadata. **AC:** source and unresolved field visible only to authorized reviewer; resolution audited. **Depends:** source modules, identity/review policy.

## Cross-cutting gates

- `GATE-0`: implementation stack, SDKs, repository checks and SQL Server test strategy.
- `GATE-SEC`: identity provider, Personal/Project/Department/Organization/System policy, RBAC/ABAC precedence, ABAP terminology, audit and encryption/key management.
- `GATE-DATA`: binary storage, scope-aware SHA-256 dedup, retention/deletion and derived-data invalidation.
- `GATE-AI`: embedding/vector/LLM/speech providers, evaluation data, provenance, model governance and human approval.
- `GATE-INTEGRATION`: Outlook tenant/consent/tokens, Jira scope, folder access and scheduling.
- `GATE-METRIC`: definitions of health, near expiry, overdue, contractor performance, comparative metrics, and performance measurement.
