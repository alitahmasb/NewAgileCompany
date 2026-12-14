# Security model

## Security invariant

The product's governing sequence is **Authorization First -> Retrieval Second -> LLM Third**. No document, chunk, metadata, attachment, graph edge, or citation enters retrieval or model context until the requesting user's current authorization has been evaluated. Fail closed if policy evaluation is unavailable.

## Access scopes and authorization concepts

The SPS describes these scopes:

| Scope | Source description | Required enforcement |
| --- | --- | --- |
| Personal | Creator only | Restrict to the authenticated creator. |
| Project | Project members | Validate current membership and operation permission. |
| Department | Department managers | Resolve approved department hierarchy and manager authority. |
| Organization | Senior managers | Resolve approved organization boundary and senior-manager authority. |
| System | Administrator | System operation capability; not an implicit bypass of content confidentiality. |

The SPS explicitly names **RBAC** and **ABAC** (ADR-009). RBAC assigns capabilities through roles; ABAC evaluates attributes such as project membership or department/organization scope. The policy engine should use both only after the role catalog, attributes, policy precedence, administrative exceptions and authoritative identity sources are defined. A role alone must not grant access to data outside the permitted scope.

### Authorization vocabulary and open decisions

The request asks to distinguish **RBAC/ABAP/ABAC**, but the Persian SPS defines only RBAC + ABAC. “ABAP” is not explained there and commonly can refer to SAP's programming language; do not implement it as a third access-control model or silently reinterpret it as a policy acronym. Clarify the intended meaning with the product/security owner. Until resolved, implement only the approved RBAC/ABAC concepts from ADR-009.

## RAG enforcement points

1. Authenticate caller and derive principal/claims server-side.
2. Resolve current policy for project, document, version, attachment and operation.
3. Restrict candidate IDs before vector or lexical retrieval. Do not rely solely on post-retrieval filtering.
4. Ensure embeddings/index payloads do not bypass the policy boundary; metadata itself may be sensitive.
5. Send only allowed, necessary evidence to the LLM Orchestrator.
6. Recheck each citation at response time and when opening/exporting it.
7. Revoke retrieval eligibility promptly when access is removed or a source is deleted/retained under policy.
8. Test negative cases, including cross-project, revoked membership, shared hashes, graph traversal and stale citations.

RAG must not expose unauthorized document existence, titles, counts, snippets, embeddings, ranking signals or citations through errors, timing, logs, reports or worklist items.

## Identity, integration and service boundaries

The local .NET development slice uses SQL Server-backed users/roles, ASP.NET Core `PasswordHasher<TUser>`, and an HttpOnly cookie. The first administrator is provisioned explicitly by the interactive `--bootstrap-admin` command; it never creates a default password or elevates an existing account. Local login applies account disablement, five-failure/15-minute lockout, per-IP rate limiting, antiforgery validation, and SQL audit writes. Cookie principals are revalidated against the current SQL account and role on each authenticated request.

Windows/Active Directory remains **prepared, not operational**: the API accepts only a trusted authenticated `WindowsIdentity` supplied by IIS integration, then resolves an explicit SQL Server external-identity mapping to the same internal user and role. Arbitrary identity headers are not trusted. IIS/domain testing and approved identity mappings remain deployment prerequisites.

The current database schema contains users, roles, user-role assignments, external identities and authentication audit events. The existing `AuthorizationPolicyEngine` still defines the role/scope checks; an approved SQL permission matrix and role-combination semantics do not yet exist. To avoid ambiguous privilege aggregation, a session requires exactly one recognized role assignment. Department and organization values are not defaulted. Any Outlook, folder scan, OCR, speech, embedding, LLM or reporting service identity must be least-privilege, scoped, rotated and separated from user identity. Never put tokens in source, docs, tests, URLs or logs.

An AI service is not a trusted authorization authority. The API/policy boundary must decide allowed scope; internal service calls must carry authenticated, auditable context or an equally approved constrained capability.

## Data protection and audit

- Apply encryption in transit and at rest as required by the SPS. Key management, algorithms, rotation, classification and data residency require approval.
- Protect SQL data, document binaries, extracted text, email, voice, transcripts, vector payloads, generated reports and backups consistently.
- Audit access decisions and important mutations/processing: actor or service, operation, target, time, outcome and correlation. Avoid storing full prompts/documents unless separately approved.
- Restrict audit-log reads and protect logs from alteration. Retention and deletion rules are unresolved.
- Enforce OWASP Top 10 protections: input validation, output encoding, authentication/session security, access control, secure configuration, dependency/file-processing controls, safe error handling and security monitoring.
- Validate uploads and archive/file parsing against malicious or malformed content; enforce approved size/type limits once defined.
- Protect generated exports with the source authorization policy. A report artifact must not outlive its allowed scope by default; exact behavior needs policy.

## Threat boundaries

| Boundary | Threats | Baseline controls |
| --- | --- | --- |
| Browser -> API | forged identity/scope, injection, CSRF/session abuse, enumeration | approved auth, server-derived claims, validation, rate/abuse controls and non-disclosing errors |
| API -> domain/SQL | IDOR, overbroad queries, injection, privilege escalation | service-level authorization, parameterized access, least privilege and audit |
| Files/folders -> extraction | malicious payloads, parser exploits, duplicate confusion, traversal | safe parsers, approved limits, isolated processing, normalized paths, SHA-256, failure state |
| Index -> RAG -> LLM | cross-tenant retrieval, prompt injection, poisoned source, citation leakage | authorization-before-retrieval, source provenance, content as untrusted data, output/citation checks |
| Outlook/Jira/external providers | token theft, excessive scope, sync drift | approved consent/scopes, secret store, least privilege, revocation and sync audit |
| AI output -> business record | hallucinated actions/decisions/risks, unsafe side effect | provenance, candidate status, human review and no consequential automation without approval |
| Background jobs -> data | service privilege expansion, stale index, retries/duplicates | scoped service identity, idempotency, audit, revocation propagation and visible failures |

## Security acceptance tests

- User outside a project cannot list, read, infer existence, retrieve or cite project content.
- A project member sees only documents permitted by policy; department and organization access obey approved hierarchy.
- Revoked membership blocks subsequent retrieval, citation fetch and report export.
- Unauthorized chunks never reach vector retrieval results or LLM input (assert at the boundary, not only the API response).
- Shared SHA-256 across differently scoped documents cannot merge access or expose metadata.
- Graph traversal, email attachments, meeting files, worklist items, reports and background jobs preserve source permissions.
- Prompt injection inside a document cannot override system authorization or invoke unapproved actions.
- Logs and error responses contain no tokens or unnecessary protected content.

## Open security decisions

Identity provider and claims; ABAP intended meaning; role catalog and policy precedence; department/organization source of truth; system-admin content access; service identity; secrets and key management; data classification/residency; upload limits/scanning; retention/legal hold/deletion; audit retention; AI provider data handling; incident response; availability measurement and recovery targets.
