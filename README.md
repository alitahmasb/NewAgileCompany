# IT Project Intelligence Copilot

Enterprise IT Project Intelligence Platform: an independent, evidence-backed Digital Brain for each project.

## Project status

The current application is a prototype, not production-ready. Do not connect real bank documents, mailboxes, or confidential data until the P0 security and P1 architecture blockers in the [implementation conformance audit](docs/reviews/2026-11-24-implementation-conformance-audit.md) are resolved and verified.

## Target architecture

- React bilingual client (Persian default, RTL; English selectable, LTR).
- .NET Core authoritative API.
- SQL Server authoritative relational system of record.
- Separate vector/embedding store (local PoC: SQLite + sqlite-vec).
- Python document/AI services.
- Ollama local-first inference.

## Documentation

Start with [the documentation index](docs/README.md), then read [AGENTS.md](AGENTS.md) or [GEMINI.md](GEMINI.md) before using a coding agent.
