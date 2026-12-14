# Agent execution guide

## Mission and authoritative sources

Build the **Enterprise IT Project Intelligence Copilot** as an evidence-based project Digital Brain platform. Product scope and named requirements are defined by the SPS-derived documents under `docs/product/`; the documentation index is `docs/README.md`.

Read these before implementation:
1. `docs/product/vision-and-scope.md`
2. `docs/architecture/solution-architecture.md` and `docs/architecture/data-model.md`
3. `docs/security/security-model.md`
4. `docs/implementation/roadmap.md` and `docs/implementation/backlog.md`
5. The accepted architecture decisions, especially ADR-011 and ADR-012, and `docs/product/bilingual-ui-requirements.md`
6. The current code and repository history. Documentation is not evidence that existing code conforms.

The repository **already contains application code** (React/Vite, an Express prototype, a .NET API skeleton, a Bun health-only preview, and Python tools). Do not repeat the obsolete claim that this is a docs-only repository. Treat current application code as a prototype until it passes the documented architecture and security gates.

## Approved target architecture

- React web client.
- .NET Core is the authoritative application API/backend boundary.
- SQL Server is the authoritative relational system of record.
- Embeddings and vector retrieval are stored in a physically separate vector store. Local PoC direction: separate SQLite database with `sqlite-vec`; the existing BLOB-based SQLite RAG script is not yet sqlite-vec.
- Python services/workers own OCR, document extraction, chunking, embedding, vector operations and model orchestration.
- Ollama is the default local model runtime for the current offline-first development/demo environment.
- Default local generation model: `qwen3.5:4b`.
- Default local embedding model: `qwen3-embedding:0.6b`, with the verified local profile at 1024 dimensions. Dimensions are model-profile metadata, not a universal constant.
- Persian is the default UI language and RTL direction. English is selectable and uses LTR.
- PostgreSQL/pgvector is not an approved substitute for SQL Server plus a separate vector store. Gemini cloud APIs must not be a hard runtime dependency.

See:
- [ADR-011 — persistence separation](docs/architecture/ADR-011-persistence-separation.md)
- [ADR-012 — local-first AI runtime](docs/architecture/ADR-012-local-ai-runtime.md)
- [Bilingual UI requirements](docs/product/bilingual-ui-requirements.md)
- [Implementation audit](docs/reviews/2026-11-24-implementation-conformance-audit.md)

## Scope

In scope: Project Management; Document Intelligence; Contract Management; Meeting Intelligence; Action Management; Outlook-based Email Intelligence; Organization Knowledge; Project Knowledge Graph; RAG; Chat; Reporting; Presentation Generation; Background AI; Folder Intelligence; Speech Intelligence; Smart Worklist; dashboards and decision support.

Out of scope: organizational correspondence system, enterprise BPM, ERP, financial system and HR system. Internal projects may have multiple Jira projects, internal teams and budgets, and no contract. Outsourced projects may have contractors, contracts, amendments, guarantees and payments. Do not force every entity onto every project.

## Mandatory execution workflow

Use **plan -> implement -> test -> document -> handoff**:
1. Inspect branch, status, current code, canonical docs, dependency graph and tests.
2. State the bounded task, impacted modules, acceptance criteria and unresolved decisions before coding.
3. Implement the smallest coherent vertical slice. Preserve unrelated changes.
4. Run applicable build, lint, unit, integration and security tests. Report exact commands and results; never claim unrun tests passed.
5. Update the canonical docs, contracts, ADRs and tests affected by behavior changes.
6. Handoff changed paths, behavior, validation evidence, risks, unresolved decisions and next dependency.

Use a task-specific branch and open a PR. Do not merge a PR or release unless the project owner explicitly authorizes that action. Do not modify the Governance or Phase 01 baseline branches as part of an unrelated implementation task.

## Non-negotiable security rules

- **Authorization First -> Retrieval Second -> LLM Third.** Resolve permissions from SQL Server before vector retrieval. Vector metadata is a filter/cache, never the authority.
- Revalidate document/version/chunk authorization before generation and before returning citations or exports.
- Fail closed when identity, policy evaluation, source lookup, audit requirements or citation revalidation fails.
- New users receive the least-privileged approved role. Users cannot grant or elevate their own roles.
- System administration does not implicitly grant access to confidential project content.
- Generated actions, decisions, risks, contractor evaluations and reports remain candidates until approved through a defined human workflow.
- Never place secrets, access tokens, raw protected document contents or sensitive prompts in source control or logs.
- Use synthetic fixtures only until identity, data classification, retention/legal hold, encryption, audit and production access decisions are approved.

## Python tool reuse

Inspect and reuse the existing project tools before replacing them:
- `pdf_to_md.py`: incremental PDF-to-Markdown and selective OCR.
- `pdf_ocr_V5.py`: Persian/Arabic/English OCR and layout-aware extraction.
- `local_pdf_rag.py`: local SQLite/Ollama RAG prototype; currently BLOB vectors + Python cosine scan, not sqlite-vec.
- `agri_project_indexer.py`: local project document metadata extraction with evidence.
- `src/ai/llm_tools.py`: deterministic heuristic prototype, not an Ollama inference implementation.

The Python reuse matrix and limitations are in `docs/development/python-tool-reuse-matrix.md`. Do not invent missing Outlook/SQL Server adapter source files from connectivity logs.

## Engineering conventions

- Preserve SPS identifiers SUB-01–SUB-13, ADR IDs, phase names, entity names, exact action statuses and NFR values.
- Keep SQL Server business persistence separate from vector persistence.
- Keep model name/version/dimension, OCR profile, chunking profile and source version in index metadata.
- Use explicit DTOs/contracts at service boundaries; separate persistence entities from API payloads.
- Every derived artifact must preserve source references, source hash, processing status/version and timestamps.
- Use CSS logical properties and locale resources; do not hardcode left/right assumptions.
- Keep canonical API identifiers and persisted enum values language-neutral; translate only presentation labels.
- Do not add speculative infrastructure, providers or dependencies. Mark proposals and alternatives clearly.

## Completion criteria

A task is complete only when its requested behavior is implemented, relevant docs and tests are updated, applicable checks pass, relative links are valid, and the handoff reports exact results. Inspect `git diff` and `git status`. Unrun checks and unresolved decisions must be explicit.
