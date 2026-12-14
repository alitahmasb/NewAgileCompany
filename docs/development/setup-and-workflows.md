# Development setup and workflows

## Repository baseline

The repository currently contains a React/Vite frontend, an Express prototype server, a .NET API skeleton, a Bun preview server, TypeScript/Drizzle PostgreSQL code, and Python prototype services. These are not yet a coherent production implementation. See the 2026-11-24 implementation conformance audit. The target architecture is React + .NET Core + SQL Server + separate vector storage + Python AI services + local Ollama. Read ADR-011 and ADR-012 before changing persistence or AI runtime. Do not use the current PostgreSQL/pgvector prototype as authority for the target design.

## Verified local development profile

- Windows host.
- Python 3.13 environment: D:\\OfflineKit\\venv\\Scripts\\python.exe.
- Ollama endpoint: http://127.0.0.1:11434.
- Local generation model: qwen3.5:4b.
- Local embedding model: qwen3-embedding:0.6b (1024-dimensional profile).
- Hardware: Core i7-13700, 32 GB RAM, NVIDIA RTX 3050 8 GB.

Do not hardcode these paths or machine details into production services. Use configuration and environment-specific examples. Never put credentials in tracked files.

## Current repository commands

The root package.json defines bun run dev (Express/TypeScript prototype), bun run build (Vite frontend), and bun run lint/check (tsc --noEmit). These scripts do not prove that the .NET API or Python services build or that integration/security behavior is correct. There is no complete automated test suite or single authoritative production run command. The Bun preview under backend/server.ts is a health-only server.

## Python toolchain

Previously prepared tools are inventoried in python-tool-reuse-matrix.md: pdf_to_md.py, pdf_ocr_V5.py, local_pdf_rag.py and agri_project_indexer.py. Syntax and CLI help checks passed during the 2026-11-24 audit; this is not a runtime-quality or integration certification. Tesseract, Ollama, SQL Server, Outlook COM and real PDF corpus behavior must be tested in the Windows environment.

## Setup checklist (once implementation stack is approved)

1. Install the exact approved .NET Core/.NET SDK, React/Node package manager and Python runtime used by the implementation; record pinned versions in repository-native manifests.
2. Clone and create a feature branch from the selected base; never commit directly to a protected branch.
3. Configure local-only secrets through the approved secret mechanism; use placeholders in example files and never commit credentials.
4. Provision only approved local/test dependencies and an isolated SQL Server test database. Do not connect test tooling to production data.
5. Restore dependencies using committed lockfiles where supported; run repository-provided format, lint, test and build commands.
6. Document commands and expected results in the applicable service README after the first executable scaffold exists.

Exact commands, ports, service topology and environment variable names remain open until the stack is approved.

## Branching and change hygiene

- Use a focused feature branch and small cohesive commits; branch naming should follow repository/organization policy once defined.
- Inspect `git status` before edits and before commits. Preserve unrelated work and never discard user changes.
- Keep product requirements in `docs/product/`, architecture contracts in `docs/architecture/`, security in `docs/security/`, and delivery sequence in `docs/implementation/`.
- Update module ownership and API/event contracts when implementation boundaries change.
- Do not commit generated secrets, real user/project documents, model prompts containing protected data, or production logs.

## Agent workflow: plan -> implement -> test -> document -> handoff

### Plan

Read `AGENTS.md`, the relevant product/architecture/security docs and current worktree changes. Identify owning module, exact acceptance criteria, dependencies and applicable commands. Call out unresolved decisions; ask the user/product owner rather than inventing credentials, business rules, identities, retention or integrations.

### Implement

Make the smallest end-to-end vertical slice. Follow the module boundary and API contract; separate DTOs from persistence. Enforce authorization in service/API boundaries, not only the client. Keep AI output attributed, cited and reviewable. Do not add speculative infrastructure.

### Test

Run the narrowest applicable tests first, then related integration/security checks. Test both authorized and denied paths. For RAG, assert forbidden data is blocked before retrieval/LLM invocation. Report exact commands and unavailable dependencies; do not replace failed integration evidence with a passing mock.

### Document

Update canonical contracts and behavior docs, setup commands, tests and links. Keep one source of truth for each requirement. Mark unapproved decisions as proposals/open questions.

### Handoff

Report summary, files/modules changed, checks and outcomes, known limitations, approval gates, and next dependency. Confirm the change does not claim unsupported behavior. For a release, include migration/configuration and operational impact.

## Stop conditions and ask-for-input rules

Stop before production-impacting work if any of the following is unresolved:

- Identity provider, credentials, service-account permissions, mailbox consent or tenant/folder access.
- Meaning of “ABAP” in the requested RBAC/ABAP/ABAC distinction.
- Authorization precedence, organization/department hierarchy, administrator data access or membership source of truth.
- Business definitions for project health, overdue, near contract expiry, weakest contractor, risk thresholds or action transitions.
- Document/email/voice retention, deletion, legal hold, data residency, encryption keys or audit retention.
- LLM/embedding/vector/speech provider, model-data handling or autonomous side effects.
- API compatibility, deployment topology, recovery targets or production-scale acceptance conditions.

Use fake identities, synthetic data and mocked providers only for isolated tests; label them as test fixtures.

## Validation and exit criteria

Run checks available for the changed stack:
- TypeScript: `bun run lint` and `bun run build`.
- .NET: build and test the authoritative API project using the pinned SDK.
- Python: `py_compile`, CLI contract tests, service tests and integration tests with isolated fixtures.
- SQL Server: migrations and persistence tests against an isolated SQL Server test database.
- Vector store: dimension, upsert/search/delete, rebuild and authorization-filter tests.
- Security: cross-project denial, revoked membership, unauthorized candidate exclusion before LLM, citation revalidation and audit failure behavior.
- UI: Persian default/RTL, English/LTR, language switch, mixed-script and responsive visual tests.

Report checks not run and why. A passing mock is not evidence that SQL Server, Outlook, Tesseract, Ollama or the vector runtime works.
