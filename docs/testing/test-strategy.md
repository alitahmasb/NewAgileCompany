# Test strategy

**Observed baseline (2026-12-14):** The repository now contains automated unit/conformance test suites across three stacks—`.NET 8` xUnit tests (`tests/dotnet-api.Tests/`), TypeScript policy & API-error tests (`tests/policy.test.ts`, `tests/apiErrors.test.ts`), and Python conformance/vector-store tests (`tests/test_conformance.py`, `tests/benchmark_vector_store.py`). Live SQL Server, `BackgroundService` queue recovery, Ollama, `sqlite-vec` native extension, Tesseract OCR, and end-to-end tests remain required exit gates on the target Windows environment/CI. Every test must use isolated fixtures and fake credentials/principals; never depend on production tenants or expose real content.

## Test layers

| Layer | Scope | Examples |
| --- | --- | --- |
| Unit | Domain rules and pure processing | Project type validation; all six Action statuses; SHA-256 duplicate result; risk/worklist category mapping; DTO validation. |
| Service/integration | Module contracts and SQL Server persistence | Project/action ownership; document/version lifecycle; transaction and audit hooks; idempotent scans. |
| API | Routes, DTOs, policy checks and errors | Create/read project; action lifecycle; unauthorized access; pagination; non-disclosing failures. |
| External integration | Outlook, folder access, OCR/speech, vector/LLM | Contract tests using mocks/sandboxes; token/scope failure; timeout/retry behavior; schema drift. No real external connection in ordinary tests. |
| RAG quality | Retrieval, citations, answer behavior | Relevant authorized evidence retrieved; citations resolve; insufficient evidence response; version freshness. |
| Security | Authorization, isolation, adversarial inputs | Cross-project/department/organization denial; RAG boundary assertions; prompt injection; file parsing; IDOR; secrets/logging. |
| Performance/scale | NFRs under agreed representative workload | RAG <= 3 seconds; chat <= 5 seconds; target project/document/chunk volumes; 99.9% availability measurement. |
| Acceptance | End-to-end user outcomes | Project 360; scan dedup; meeting to worklist; Outlook candidate action; cited management report/export. |

## Focused first-slice test plan

For [Slice 0](../implementation/backlog.md#slice-0-project-and-action-foundation):

1. Unit-test project type representation and Action status validation.
2. API-test project create/read, action create/list/status update and malformed status rejection.
3. Use at least two fake principals: authorized project creator/member and out-of-scope user. Verify denied reads and writes at API and service boundaries.
4. Verify an action cannot be read or changed through another project context.
5. Integration-test persistence/migrations against an approved isolated SQL Server test instance. If unavailable, report the test as blocked; an in-memory substitute is not evidence that SQL Server migrations work.
6. Verify audit event/hook behavior without logging secrets or protected source content.

## RAG evaluation and security

Build a versioned, permission-labeled evaluation corpus only after data rights and labels are approved. Evaluate both answer quality and isolation:

- Retrieval relevance/recall and citation correctness against reviewed expected sources.
- Unsupported-answer behavior when no permitted evidence exists.
- Query sets for conflicting documents and stale versions.
- Unauthorized candidate IDs are absent before retrieval and before LLM invocation.
- Citation fetch rechecks current authorization after revocation.
- Prompt-injection documents cannot change policy, expose hidden sources or trigger consequential tools.
- Record model, prompt, embedding, chunking, corpus and evaluation-set versions for reproducibility.

Do not fabricate quality thresholds. Product owners must approve thresholds and acceptance datasets.

## Performance and availability

SPS targets are chat <= 5 seconds, RAG retrieval <= 3 seconds, 10,000+ projects, 50,000,000+ documents, 100,000,000+ chunks, and 99.9% availability. Before pass/fail runs, agree on percentile, request mix, concurrency, corpus distribution, index state, network, cold/warm behavior, error budget window and what time interval the latency measures. Report measured results, not extrapolated estimates. Define recovery objectives separately because none are specified.

## Test data and safety

- Use synthetic projects (including internal and outsourced types), documents, identities, organizations and actions.
- Use synthetic-only messages/voice files; never use production Outlook mail or personally identifying data without approval.
- Store no credentials in test fixtures. Inject fake token/identity services.
- Mark model outputs as nondeterministic; test contract, policy and citations deterministically, and evaluate quality against reviewed datasets.
- Ensure test cleanup targets only isolated test resources and never broad production/shared directories.

## Entry/exit criteria

**Entry:** accepted behavior/contract, identified owner and dependencies, test data source, and security scope.

**Exit:** focused tests pass; relevant negative authorization tests pass; failures are visible; docs and links are updated; applicable NFR/security evidence is recorded; unavailable checks or open decisions are listed in handoff.
