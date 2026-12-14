# Data model

## Modeling principles

The SPS names the entities below but does not define columns, keys, lifecycle rules or cardinalities. This is a conceptual relational model aligned with ADR-001 (SQL Server primary database); exact schema/migrations remain implementation decisions. Use stable IDs, explicit foreign keys, UTC timestamps, and controlled status values in a future schema. Keep generated/extracted data traceable to its source and distinguish it from reviewed records.

## Named entities

| Entity | Concept and principal relationships |
| --- | --- |
| `Projects` | Root project record; references `ProjectTypes`, members/roles, and linked contracts, meetings, actions, risks, issues, documents, emails and reports. |
| `ProjectTypes` | Internal Project (Type A) or Outsourced Project (Type B). |
| `Contracts` | Project contract; parent of `ContractAmendments`, `Guarantees`, `Payments` and `Deliverables`. Associated with outsourced projects according to approved rules. |
| `ContractAmendments` | Contract amendment; belongs to a `Contract`. |
| `Guarantees` | Guarantee associated with a `Contract`. |
| `Payments` | Payment record associated with a `Contract`; excluded financial system is not replaced. |
| `Deliverables` | Contract deliverable, associated with a `Contract`. |
| `Meetings` | Project meeting; associated with files, attendees, decisions and potentially derived actions/risks. |
| `MeetingFiles` | File/source attached to a `Meeting`; may refer to a `Documents`/`DocumentVersions` record. |
| `MeetingAttendees` | Attendee participation in a `Meeting`; may be unresolved and produce a worklist item. |
| `MeetingDecisions` | Decision recorded/extracted from a `Meeting`; source and review state required. |
| `Actions` | Project action; may originate from meeting/email/document analysis and have an owner, status and due date. |
| `Risks` | Project risk, including detected categories; may link to source documents, actions, meetings or contracts. |
| `Issues` | Project issue; detailed semantics and relation to risk are not defined by the SPS. |
| `Documents` | Logical document with project/access scope and processing state. |
| `DocumentVersions` | Version/source file for a `Document`; hash, metadata, extraction status and derived chunks should trace to this version. |
| `Emails` | Outlook email metadata and project association; subject/content retention and source identity require policy. |
| `EmailAttachments` | Attachment associated with an `Email`; may link to a `Document`/version. |
| `VoiceFiles` | Audio input (wav, mp3, m4a) associated with meeting/speech analysis and resulting transcript. |
| `Reports` | Generated report and output, with type, as-of time, source references and generation status. |
| `Users` | Actor identity reference; identity source and lifecycle are open decisions. |
| `Roles` | Role assignments used by RBAC; role catalog and assignment authority require approval. |
| `Permissions` | Permission/policy data; exact representation and relationship to roles/attributes are open. |
| `Departments` | Department hierarchy/context for department-scoped access; source of truth requires approval. |
| `Organizations` | Organization scope; hierarchy and tenant boundaries require approval. |
| `Worklists` | Review tasks for unknown, missing or conflicting data; links to source entity and resolution audit. |
| `AuditLogs` | Audit trail for security-relevant access, changes and processing events; retention/content policy open. |

## Relationships (conceptual)

```text
Organization 1---* Department
ProjectType  1---* Project
Project      1---* Contract 1---* ContractAmendment
                              |---* Guarantee
                              |---* Payment
                              `---* Deliverable
Project      1---* Meeting 1---* MeetingFile
                         |---* MeetingAttendee
                         `---* MeetingDecision
Project      1---* Action
Project      1---* Risk
Project      1---* Issue
Project      1---* Document 1---* DocumentVersion
Project      1---* Email 1---* EmailAttachment
Project      1---* VoiceFile
Project      1---* Report
User         *---* Role / Permission (assignment model to be defined)
Project      *---* User (membership/role model to be defined)
Worklist     *---1 source entity (polymorphic reference or typed references TBD)
```

The multiplicities show expected conceptual associations, not validated cardinality rules. Some entities may be organization-scoped rather than project-scoped; the SPS does not specify enough detail to constrain them.

## Important value sets and derived data

- `Actions` statuses, exactly as specified: `Open`, `InProgress`, `Blocked`, `Delayed`, `Completed`, `Cancelled`.
- The current SQL Server operational slice uses `projects`, `project_members`, `project_member_history`, `actions`, and `action_history`. Membership is explicit and active state is checked on every action read/write; the project creator's initial manager membership is recorded transactionally.
- Operational action priorities are `Critical`, `High`, `Medium`, `Low` (default `Medium`). Overdue is derived from `due_date` and a non-terminal status; it is not an additional persisted status.
- An AI proposal is an `actions` row with `is_ai_candidate = 1`, `review_status = PendingApproval`, and no assignee. Its source type/reference, evidence text, confidence and human review identity/time remain available after approval or rejection. Only an explicit human approval can assign it.
- Risk categories: Contract, Schedule, Dependency, Resource, Knowledge, Vendor and Governance.
- Worklist reasons: Unknown Attendees, Unknown Meeting Time, Missing Contract Data, Missing Action Owner, Data Conflict and Missing Metadata.
- Document support: PDF, Word, Excel, PowerPoint, Email, Voice and Image. Audio file extensions explicitly listed: wav, mp3 and m4a.
- SHA-256 hash identifies duplicate file content. Define whether deduplication is global or project-scoped, and how same bytes with different permissions are represented, before implementation.
- RAG chunks, embeddings, transcripts, classifications, summaries and risk findings are derived data. Their source version, processing/configuration version, timestamp and authorization scope must be preserved; lifecycle/retention is unresolved.

## Suggested boundaries and invariants

1. A project association does not itself grant access; evaluate the user's policy at use time.
2. Project Type A does not require a Contract. Type B features are only required if approved business rules say so.
3. Every `DocumentVersion` has one content hash and a processing state; duplicate handling does not silently reassign ownership or broaden visibility.
4. Every citation/chunk points to a source document version; deleting or revoking a source must invalidate retrieval eligibility.
5. Extracted `Actions` and `MeetingDecisions` retain provenance and are distinguishable from human-confirmed records.
6. `Worklists` refer to the unresolved source/field and a resolution event; the source remains protected.
7. Audit records identify actor, operation, target, time and outcome without needlessly copying sensitive content.

## Open schema decisions

Resolve identity keys, soft-delete versus hard-delete, retention/legal hold, document binary storage, project membership/history, access-scope representation, cross-project shared documents, payment semantics, contract status/expiry definitions, issue/risk distinction, worklist ownership/SLAs, graph edge lifecycle, chunking/embedding versioning, and audit-log retention before finalizing migrations.
