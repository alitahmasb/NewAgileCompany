# API contract outline

## Status

The SPS specifies a .NET Core API Gateway but no API protocol, route naming, payloads, identity provider or wire compatibility. This document proposes REST/JSON as the initial client contract for review; gRPC is not required by the source. Most routes, DTO names and statuses are proposals. The local authentication
routes listed below are implemented by the .NET API as a development/local
authentication slice; this does not approve an organization-wide identity
provider or a production role/permission matrix.

## Proposed conventions

- Prefix: `/api/v1`; JSON DTOs use PascalCase in documentation and repository-standard serialization at implementation.
- The API derives the caller identity from the approved authentication mechanism; never trust a client-supplied user ID or access scope.
- Return standard HTTP status codes and a consistent `ProblemDetails`-style error body; exact error schema remains to be selected.
- Use pagination for collections, UTC ISO-8601 timestamps, opaque stable IDs, and explicit concurrency/idempotency behavior where needed.
- Validate authorization in API and owning service; recheck source authorization before returning RAG citations or exports.
- Do not return secrets, raw tokens, or unauthorized resource existence in error messages.
- Cookie-authenticated state-changing requests require the `RequestVerificationToken` header from `/api/auth/csrf`.
- Local API sessions are SQL-backed and revalidated against current account status and the one supported role assignment on each authenticated request. No client-supplied identity or role is accepted.

## Proposed endpoints and DTOs

| Method and route | Purpose | Request/response contract |
| --- | --- | --- |
| `GET /api/auth/csrf` | Issue antiforgery cookie and request token | `CsrfTokenDto` |
| `POST /api/auth/local/login` | Verify local credentials and issue cookie | `LocalLoginRequest` -> `AuthenticatedSessionDto` |
| `GET /api/auth/me` | Resolve current cookie session | `AuthenticatedSessionDto` |
| `POST /api/auth/logout` | Expire session and audit logout | no content |
| `POST /api/auth/windows/login` | Optional trusted IIS Windows identity mapping | `AuthenticatedSessionDto`; disabled by default |
| `GET /api/v1/management-dashboard` | Return server-aggregated metrics for currently authorized project memberships | `ManagementDashboardResponse` |
| `GET /api/v1/projects/{projectId}/instant-report` | Build an on-demand report from one currently authorized project | `InstantProjectReportResponse`; inaccessible projects return `404` |
| `POST /api/v1/projects` | Create project | `CreateProjectRequest` -> `ProjectResponse` |
| `GET /api/v1/projects` | List caller-visible projects | paged `ProjectSummaryResponse[]` |
| `GET /api/v1/projects/{projectId}` | Project 360 summary | `ProjectResponse` / `Project360Response` |
| `POST /api/v1/projects/{projectId}/members` | Assign member/role | `AssignProjectMemberRequest` -> `ProjectMemberResponse` |
| `GET /api/v1/projects/{projectId}/actions` | List project actions | paged `ActionResponse[]` |
| `POST /api/v1/projects/{projectId}/actions` | Create action | `CreateActionRequest` -> `ActionResponse` |
| `PATCH /api/v1/actions/{actionId}/status` | Change action status | `UpdateActionStatusRequest` -> `ActionResponse` |
| `GET /api/v1/action-projects` | List active operational projects for active members | `ActionProjectResponse[]` |
| `POST /api/v1/action-projects` | Create an operational project and add its creator as `ProjectManager` | `CreateOperationalProjectRequest` -> `ActionProjectResponse` |
| `GET /api/v1/action-projects/{projectId}/members` | List current and inactive project memberships | `ProjectMemberResponse[]` |
| `POST /api/v1/action-projects/{projectId}/members` | Add or reactivate an enabled account (project owner only) | `AddProjectMemberRequest` -> `ProjectMemberResponse` |
| `DELETE /api/v1/action-projects/{projectId}/members/{userId}` | Deactivate membership and preserve history | `204` |
| `GET /api/v1/action-projects/{projectId}/actions` | List project actions with optional status, priority, owner and due-date filters | `{ items, count }` |
| `POST /api/v1/action-projects/{projectId}/actions` | Create a manual action; optional assignee must be an active project member | `CreateManualActionRequest` -> `ManagedActionResponse` |
| `POST /api/v1/action-projects/{projectId}/action-proposals` | Create an unassigned, pending human-review AI proposal with evidence | `CreateAiActionProposalRequest` -> `ManagedActionResponse` |
| `GET /api/v1/actions` | List actions through active memberships with project, owner, priority, status and due-date filters | `{ items, count }` |
| `GET /api/v1/actions/summary` | Return filtered total/new/pending/in-progress/overdue/completed counts | `ActionSummaryResponse` |
| `GET /api/v1/actions/{actionId}` | Read an action visible through active project membership | `ManagedActionResponse` |
| `PUT /api/v1/actions/{actionId}` | Edit a manual action and record history | `UpdateManualActionRequest` -> `ManagedActionResponse` |
| `PATCH /api/v1/actions/{actionId}/proposal` | Edit a pending AI proposal without assigning or approving it | `UpdateAiActionProposalRequest` -> `ManagedActionResponse` |
| `POST /api/v1/actions/{actionId}/approve` | Human-review a proposal and assign it to an active project member | `ApproveAiActionRequest` -> `ManagedActionResponse` |
| `POST /api/v1/actions/{actionId}/reject` | Reject a proposal without deleting its evidence | `RejectAiActionRequest` -> `ManagedActionResponse` |
| `POST /api/v1/actions/{actionId}/follow-ups` | Append a follow-up note to action history | `AddActionFollowUpRequest` -> `ActionHistoryResponse` |
| `GET /api/v1/actions/{actionId}/history` | Read the authorized action audit history | `ActionHistoryResponse[]` |
| `POST /api/v1/projects/{projectId}/documents` | Register/ingest document | `DocumentIngestRequest` -> `DocumentResponse` |
| `POST /api/v1/projects/{projectId}/folder-scans` | Start manual scan | `FolderScanRequest` -> `FolderScanResponse` |
| `GET /api/v1/folder-scans/{scanId}` | Inspect scan status | `FolderScanResponse` |
| `POST /api/v1/projects/{projectId}/chat/queries` | Ask a project question | `ChatQueryRequest` -> `ChatAnswerResponse` |
| `GET /api/v1/projects/{projectId}/worklist` | List permitted work items | paged `WorklistItemResponse[]` |
| `POST /api/v1/worklist/{itemId}/resolve` | Resolve work item | `ResolveWorklistItemRequest` -> `WorklistItemResponse` |
| `POST /api/v1/projects/{projectId}/reports` | Request report generation | `CreateReportRequest` -> `ReportResponse` |
| `GET /api/v1/reports/{reportId}` | Read report metadata/status | `ReportResponse` |

### Management dashboard and instant project report

The current .NET 8 implementation reads the operational `projects`,
`project_members`, `actions`, `action_history`, and `AppUsers` tables in SQL
Server. Both endpoints require cookie authentication. The API filters to active
project memberships and applies the project scope policy before returning
project data; action counts are aggregated in SQL Server, project status counts
are derived server-side from the authorized project list, and dashboard action
detail lists are bounded. The instant report is generated on demand and is not
stored as a report artifact.

The report includes the project status/progress, server-side action counts,
persisted action ownership and due dates, completion dates derived from action
history, action history/follow-ups, and recorded action source references.
Meeting, decision, risk, dependency, and document tables are not present in the
current operational schema, so those sections are marked unavailable; the
client must display “داده‌ای ثبت نشده است” in Persian (or its English locale
equivalent), not infer or fabricate content. The report page supports browser
printing and Save as PDF; a generated PDF file is not produced by the API.
These endpoints do not require a schema migration.

## DTO fields (proposed minimum)

- `CreateProjectRequest`: `name`, `projectType`, optional approved descriptive fields; do not assume contract or budget fields are required for every type.
- `ProjectResponse`: `id`, `name`, `projectType`, `status`, authorized memberships/summary, `createdAt`, `updatedAt`.
- `AssignProjectMemberRequest`: `userId`, `roleId`; actor identity is not client-selected. Assignment authority must be approved.
- `CreateActionRequest`: `title`, `description`, optional `ownerId`, optional `dueAt`, `sourceReference`; project comes from route.
- `UpdateActionStatusRequest`: `status`, optional `reason`; allowed transitions require business rules.
- Operational actions use `Open`, `InProgress`, `Blocked`, `Delayed`, `Completed`, or `Cancelled`; priorities are `Critical`, `High`, `Medium`, or `Low` (default `Medium`). Overdue is derived from the due date and is not a stored status.
- AI-derived actions remain unassigned with `PendingApproval` until a `ProjectManager` explicitly approves them and selects an active project member. Source type, source reference, evidence text, confidence and review state are retained.
- Action reads and mutations require active project membership. Action management is limited to the project owner, action creator or assigned member; AI proposal review requires the `ProjectManager` membership role. System-wide account roles do not bypass project membership.
- `POST /api/v1/action-projects` creates an approved operational project and explicitly inserts the creator's initial `ProjectManager` membership in the same SQL transaction. This is separate from the existing project-proposal workflow at `POST /api/v1/projects`, which remains pending expert review.
- `DocumentIngestRequest`: source metadata and an approved upload/reference mechanism; never accept a client-asserted permission scope as authoritative.
- `FolderScanRequest`: approved folder reference and scan options; credentials are provisioned out-of-band and never sent in request body.
- `ChatQueryRequest`: `question` and optional explicitly permitted query context; caller identity and access scope come from server-side policy.
- `ChatAnswerResponse`: `answer`, `answerStatus`, `citations`, `asOf`, `traceId`. `CitationDto` includes accessible `documentId`, `versionId`, excerpt/reference and source location as approved.
- `ResolveWorklistItemRequest`: resolution action and corrected value/reference; reviewer identity comes from authentication and resolution is audited.
- `CreateReportRequest`: report type, project/scope and requested output format constrained by caller access and enabled capabilities.

## Authorization matrix

The exact role-to-action mapping is unresolved; enforce policy gates as follows:

| Operation | Minimum policy check |
| --- | --- |
| Project list/read | Only projects visible under Personal/Project/Department/Organization/System policy. |
| Project create/update | Authenticated actor plus approved create/update capability; validate requested scope server-side. |
| Member assignment | Approved project membership administration policy; cannot assign a role beyond actor's authority. |
| Action read/write | Active project membership, plus project-owner/action-creator/assignee checks for mutations; proposal approval requires `ProjectManager`. |
| Document ingest/read | Access to project and document operation; scan and ingestion act under an approved service identity and scope. |
| Chat/RAG | Resolve current policy first; send only authorized candidates to retrieval; revalidate every citation before response. |
| Worklist read/resolve | Access to both work item and its protected source; resolution requires authorized reviewer capability. |
| Report/export | Authorize every included source, filter to permitted data, and authorize the resulting artifact on every read/download. |
| Audit access | Separate approved audit-reader permission; never expose audit contents to ordinary project queries by default. |

Personal = creator only; Project = project members; Department = department managers; Organization = senior managers; System = administrators, as stated by the SPS. These are scope descriptions, not a full role/action matrix. Define precedence, membership proof, hierarchy and administrative exceptions before production.

## Events (internal proposal)

Suggested event names: `ProjectCreated`, `ProjectMemberAssigned`, `ActionCreated`, `ActionStatusChanged`, `DocumentIngestRequested`, `DocumentIngested`, `DocumentDuplicateDetected`, `FolderScanRequested`, `FolderScanCompleted`, `MeetingAnalysisCompleted`, `EmailIngested`, `WorklistItemCreated`, `WorklistItemResolved`, `RiskFindingCreated`, `ReportGenerated`.

Payloads should include event ID, schema version, occurred-at, aggregate ID, actor/service identity, correlation ID and source reference where appropriate. Avoid embedding document/email contents. Transport, retries, ordering, outbox/inbox and idempotency policy are not specified and must be decided before asynchronous integration.

## API error and security cases

- `401` when authentication is absent/invalid; `403` for a known caller lacking an operation, unless existence concealment policy requires a non-disclosing `404`.
- `400` for invalid payload/unsupported status; `404` for inaccessible or absent resources according to concealment policy; `409` for approved conflict/concurrency behavior.
- Do not return a citation that fails current authorization; fail closed if policy evaluation is unavailable.
- Log correlation identifiers and outcomes, not bearer tokens, raw sensitive prompts or protected source text.

## Open API decisions

Authentication protocol/provider, exact RBAC/ABAC evaluation and ABAP terminology, concealment behavior, pagination limits, upload/download mechanism, idempotency, concurrency, error schema, report formats, streaming chat, versioning/compatibility, rate limits and public vs internal endpoint boundaries.
