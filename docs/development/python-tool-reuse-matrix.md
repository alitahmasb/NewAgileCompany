# Python Tool Reuse and Integration Matrix

## Purpose

This document inventories the previously prepared local Python tools and defines their target responsibility in IT Project Intelligence Copilot. The tools must be adapted and integrated; they must not be discarded and replaced with shallow placeholders without a technical reason.

## Asset inventory

| Tool | Responsibility | Target module | Reuse |
| --- | --- | --- | --- |
| `pdf_to_md.py` | Incremental PDF conversion, per-page quality analysis, selective OCR, page markers, state/reporting | Document extraction worker | High |
| `src/ai/ocr/pdf_ocr_hybrid.py` (v5.4.0) | Integrated hybrid Native/Tesseract OCR for Persian/Arabic/English official letters: char-geometry Bidi logical reconstruction, ZWNJ restoration, Otsu + table-line stripping, signature code extraction (double-escape regexes fixed), raw-file SHA-256 provenance, and Smart Worklist review flags | Active OCR engine adapter | Integrated |
| `pdf_ocr_V5.py` | Earlier archived baseline superseded by `src/ai/ocr/pdf_ocr_hybrid.py` v5.4.0 | Reference baseline | Superseded |
| `local_pdf_rag.py` | SQLite + Ollama embedding, hybrid semantic/lexical retrieval, local answer generation | Vector/RAG adapter | High, after refactor |
| `agri_project_indexer.py` | Project document metadata extraction with local Ollama and evidence outputs | Document intelligence / candidate extraction | High, after refactor |
| `src/ai/llm_tools.py` | Regex/heuristic meeting extraction, risk heuristics, chunking and graph shaping | Deterministic domain utilities | Partial |

## Integration boundaries

- Original file bytes are immutable inputs. Calculate source SHA-256 before extraction.
- Extracted text, OCR output, normalized Markdown and chunks are derived artifacts and must reference the original file hash and processing version.
- SQL Server stores document identity, project association, access scope, source metadata, processing jobs and approved extracted business records.
- Separate vector storage holds embeddings and the minimum chunk payload/metadata required for retrieval.
- Python workers do not assign business permissions and do not directly approve or persist authoritative actions/decisions/risks.
- AI-extracted fields are candidates with source evidence and require review where the business workflow says so.
- Outlook and SQL Server adapters must use approved Windows/tenant credentials and least privilege; no secrets in scripts, logs or source control.

## Known limitations in current archived tools

- `local_pdf_rag.py` stores vector bytes as BLOBs and computes cosine similarity in Python over retrieved rows; this is not sqlite-vec and will not scale linearly to the SPS target.
- `local_pdf_rag.py` is a local personal-folder tool and has no project ACL enforcement. It must not be connected directly to a multi-user bank corpus.
- `pdf_to_md.py` and `pdf_ocr_V5.py` have useful Persian-specific processing, but require a versioned test corpus for OCR quality and page/reading-order validation.
- `agri_project_indexer.py` emits review-oriented JSONL/CSV/Markdown and uses local model extraction. Model-produced dates, parties, status and reminders are not verified facts.
- `src/ai/llm_tools.py` currently uses regex/keyword heuristics; it does not invoke Ollama despite the LLM-oriented module name.
- The repository's `src/ai/requirements.txt` does not enumerate the dependencies of the archived tools.

## Hardware profile and model policy

Current development workstation: Core i7-13700, 32 GB RAM, RTX 3050 8 GB.

- Generation: `qwen3.5:4b` is the initial local default.
- Embeddings: `qwen3-embedding:0.6b`, 1024-dimensional local profile.
- OCR: PyMuPDF/native extraction + Tesseract; CPU-first.
- Do not load a 9B model and a separate large vision model concurrently on 8 GB VRAM without a benchmark.
- Use bounded background jobs and explicit concurrency/model-residency controls.
- Keep model name, digest/version, quantization, context, dimensions and chunk profile in run/index metadata.

## Required adapter contract

Every tool adapter must expose:
- versioned input/output schemas;
- source ID, source version and source SHA-256;
- correlation/job ID and idempotency key;
- processing status and structured error;
- model/OCR/chunking configuration version;
- page/section/source locator;
- cancellation/timeout behavior;
- no secret or full sensitive content in logs.

## Missing source files

The prior environment had successful SQL Server and Outlook Classic connectivity tests, but the current repository and inspected Python archive do not contain authoritative implementations of `database.py`, `outlook_adapter.py` or `filesystem_adapter.py`. Do not invent these adapters from test logs. Locate the actual latest files before code integration.
