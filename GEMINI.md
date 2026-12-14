# Gemini agent instructions

## Read first — mandatory

Before changing code, read:
- [AGENTS.md](AGENTS.md)
- [docs/README.md](docs/README.md)
- [docs/product/vision-and-scope.md](docs/product/vision-and-scope.md)
- [docs/architecture/solution-architecture.md](docs/architecture/solution-architecture.md)
- [docs/architecture/data-model.md](docs/architecture/data-model.md)
- [docs/security/security-model.md](docs/security/security-model.md)
- [docs/implementation/roadmap.md](docs/implementation/roadmap.md)
- [docs/implementation/backlog.md](docs/implementation/backlog.md)
- [docs/architecture/ADR-011-persistence-separation.md](docs/architecture/ADR-011-persistence-separation.md)
- [docs/architecture/ADR-012-local-ai-runtime.md](docs/architecture/ADR-012-local-ai-runtime.md)
- [docs/product/bilingual-ui-requirements.md](docs/product/bilingual-ui-requirements.md)
- [docs/reviews/2026-11-24-implementation-conformance-audit.md](docs/reviews/2026-11-24-implementation-conformance-audit.md)

The repository already contains application code. Inspect the actual branch/worktree and its dependencies; do not assume it is a docs-only starter repository.

## Approved target

- React client.
- .NET Core authoritative API/backend.
- SQL Server authoritative relational database.
- Separate vector database/store. Local PoC: SQLite + sqlite-vec; do not claim the existing SQLite BLOB implementation is sqlite-vec.
- Python document/AI services.
- Ollama local-first model runtime.
- Local generation default: `qwen3.5:4b`.
- Local embedding default: `qwen3-embedding:0.6b`, 1024-dimensional profile.
- Persian-first bilingual UI: Persian default + RTL; English selectable + LTR.

**Do not substitute PostgreSQL/pgvector for SQL Server plus separate vector storage. Do not make Gemini cloud APIs a required runtime dependency.** Model providers and vector engines must be behind replaceable interfaces. The production-scale vector engine remains open pending representative performance/security evaluation.

## Required workflow

Use **plan -> implement -> test -> document -> handoff**.

1. Inspect branch/status, docs, source code, build configuration and tests.
2. Before coding, report the intended files, bounded scope, acceptance criteria, dependencies and unresolved decisions.
3. Implement only the assigned task. Do not redesign unrelated modules or silently change ADRs.
4. Run focused checks and relevant tests. Report exact commands, pass/fail and any checks that could not run.
5. Update docs/contracts/tests and relative links.
6. Handoff changed files, behavior, test evidence, risks and next dependencies.

Use a task-specific branch and open a PR. Never merge or release unless the project owner explicitly authorizes it.

## Security and data integrity

- Enforce **Authorization First -> Retrieval Second -> LLM Third**.
- SQL Server is the permission authority. Filter vector retrieval before candidate text reaches an LLM, then revalidate source/version/chunk permissions before generation and citation delivery.
- Fail closed on missing identity, unavailable policy evaluation, audit failure where mandatory, or failed citation validation.
- Never assign Executive/SystemAdmin by default. Users cannot elevate their own role.
- AI-extracted actions, meeting decisions, risks, metadata and reports are candidates with evidence, not approved business facts.
- Hash original source-file bytes before extraction; a hash of extracted text is not a substitute for source SHA-256.
- Do not log credentials, access tokens, protected document text or unnecessary prompts.
- Use synthetic fixtures only until production security/data-governance gates are approved.

## Python tools

Reuse the previously prepared tools where suitable: `pdf_to_md.py`, `pdf_ocr_V5.py`, `local_pdf_rag.py`, and `agri_project_indexer.py`. Their integration requirements and limitations are in [the Python reuse matrix](docs/development/python-tool-reuse-matrix.md). The current `src/ai/llm_tools.py` uses regex/keyword heuristics; it is not an Ollama-backed LLM implementation. Do not replace the Persian OCR/RAG assets with shallow placeholders.

## Bilingual UI

All user-visible UI strings must use locale resources. Default locale is Persian (`fa`) with RTL. English (`en`) uses LTR. Update root `lang` and `dir` attributes on language change. Use CSS logical properties and test mixed Persian/Latin identifiers. Do not translate persisted enums, API routes or database values.

## Completion rules

Never claim a feature is complete because a component renders or a route returns HTTP 200. Completion requires behavior, authorization, provenance, tests and documentation. Preserve user changes; inspect diffs; report all unrun checks and unresolved decisions.
