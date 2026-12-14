# ADR-012: Local-First AI Runtime and Python Service Boundary

- **Status:** Accepted direction for current development/demo; provider abstraction required
- **Date:** 2026-11-24
- **Decision owner:** Project owner
- **Related:** ADR-002, ADR-004, ADR-005, ADR-009, ADR-011

## Context

The current prototype directly invokes Gemini cloud APIs for embeddings and generation. The project must support offline-first development and the user's available local hardware: Core i7-13700, 32 GB RAM and NVIDIA RTX 3050 8 GB. Ollama is already installed and tested locally.

## Decision

1. Python is the AI/document-processing boundary for OCR, parsing, chunking, embedding, retrieval and model orchestration.
2. The .NET API is the authoritative application/API boundary. It authenticates callers, enforces authorization, coordinates business workflows and calls private Python services.
3. The local default generation model is `qwen3.5:4b`.
4. The local default embedding model is `qwen3-embedding:0.6b`; the verified local embedding profile is 1024 dimensions.
5. Model/provider selection is configuration-driven and versioned. Gemini or another hosted provider may exist only as an optional adapter after explicit approval; the application must not require it for its local PoC.
6. Python tools are invoked through one versioned private service contract in the target architecture. Do not simultaneously maintain undocumented subprocess, stdin/stdout and HTTP invocation paths.
7. Heavy document processing is asynchronous/job-oriented. Bound concurrency and queue work to avoid loading multiple large models into 8 GB VRAM at once.
8. OCR uses native PDF extraction first and selective Tesseract OCR for low-quality/scanned pages; do not send every PDF page to an LLM as the default OCR strategy.

## Hardware constraints

- RTX 3050 8 GB is adequate for a 4B quantized local generation model and a small embedding model in a controlled single-user PoC, subject to context/KV-cache and runtime overhead.
- A 9B model file around 6.6 GB does not leave a safe VRAM margin for runtime buffers and context; CPU offload or reduced context may be needed. Do not assume it will fit fully or run concurrently with other models.
- OCR is primarily CPU-bound.
- Model residency, context length, batch size and concurrency must be measured on the actual machine. No throughput claim is accepted without a reproducible benchmark.

## Service contract requirements

- Versioned request/response DTOs.
- Authenticated service-to-service calls; not browser-accessible.
- Strict payload validation and maximum sizes.
- Correlation IDs and structured logs without prompts, document text or secrets.
- Explicit timeout, cancellation, retry, idempotency and job status semantics.
- Health and readiness checks must distinguish service availability from model availability.
- Model and embedding profile metadata must accompany each generated vector/index batch.

## Consequences

- The application can run without a hosted LLM API for the local PoC.
- The system gains replaceable model providers and reproducible embedding profiles.
- Local GPU memory becomes a managed resource; asynchronous queues and single-model residency may be needed.
- The current Gemini-only implementation and the heuristic-only Python tool module are not conformant and must be refactored.
