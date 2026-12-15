# Documentation index

This documentation set translates the Enterprise IT Project Intelligence Copilot Software Production Specification (SPS), version 1.0, into a repository-ready product and engineering baseline. The current application code is a prototype and must be checked against the canonical requirements and accepted architecture decisions.

## Start here

- [Product vision, goals, scope and constraints](product/vision-and-scope.md)
- [Implementation backlog and first vertical slice](implementation/backlog.md)
- [Solution architecture and module boundaries](architecture/solution-architecture.md)
- [Security model and authorization-first RAG](security/security-model.md)
- [Development setup and agent handoff workflow](development/setup-and-workflows.md)
- [2026-11-24 implementation conformance audit](reviews/2026-11-24-implementation-conformance-audit.md)
- [2026-12-04 Project 360 main-branch conformance review](reviews/2026-12-04-project-360-main-conformance-review.md)
- [2026-12-14 Project 360 reconciliation, Requirement-to-Code matrix, and phased plan](reviews/2026-12-14-project-360-reconciliation-and-roadmap.md)

## Product

- [Vision, scope, personas and success metrics](product/vision-and-scope.md)
- [Epics and user stories](product/user-stories.md)
- [Persian-first bilingual UI requirements](product/bilingual-ui-requirements.md)

## Architecture

- [Central ADR Index (ADR-001 through ADR-017)](architecture/ADR-INDEX.md)
- [Solution architecture, integrations and module boundaries](architecture/solution-architecture.md)
- [Data model and relationships](architecture/data-model.md)
- [API contract outline](architecture/api-contract.md)
- [ADR-011: SQL Server and separate vector persistence](architecture/ADR-011-persistence-separation.md)
- [ADR-012: Local-first AI runtime and Python boundary](architecture/ADR-012-local-ai-runtime.md)
- [ADR-013: Document storage, async intake (202), and durable FIFO queue](architecture/ADR-013-document-storage-and-intake-queue.md)
- [ADR-014: Isolated report queue and hybrid report model (Option B)](architecture/ADR-014-report-processing-isolation-and-hybrid-model.md)
- [ADR-015: User/project folder mapping and demo agent boundary](architecture/ADR-015-folder-mapping-and-demo-agent-boundary.md)
- [ADR-016: Chunk text persistence boundary (SQLite vs SQL Server)](architecture/ADR-016-chunk-text-persistence-boundary.md)
- [ADR-017: Incremental evolution on existing repository and prototype isolation](architecture/ADR-017-prototype-isolation-and-incremental-evolution.md)

## Implementation and operations

- [Phased roadmap and dependencies](implementation/roadmap.md)
- [Implementation-ready backlog](implementation/backlog.md)
- [Security model](security/security-model.md)
- [Test strategy](testing/test-strategy.md)
- [Development setup, branching and workflows](development/setup-and-workflows.md)
- [Python tool reuse and integration matrix](development/python-tool-reuse-matrix.md)

## Agent entry points

- Repository-wide rules: [AGENTS.md](../AGENTS.md)
- GitHub Copilot: [copilot-instructions.md](../.github/copilot-instructions.md)
- Gemini: [GEMINI.md](../GEMINI.md)

## Source and terminology

The source is the supplied **Enterprise IT Project Intelligence Copilot — Software Production Specification (SPS), version 1.0**, in Persian. Preserve its named entities, subsystem IDs, ADR IDs, phase names, scope, and NFR targets. The SPS explicitly names RBAC and ABAC; do not invent ABAP as a third authorization model.
