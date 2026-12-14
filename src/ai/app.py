"""
Private Versioned HTTP/FastAPI Service for Python AI, Hybrid OCR, & Separate Vector Store
(ADR-004, ADR-011, ADR-012, SEC-012-01).

Security invariants:
  - SEC-012-01 (Fail-Closed): Protected endpoints REQUIRE `PYTHON_SERVICE_TOKEN` to be configured
    and matched via constant-time comparison (`X-Internal-Service-Token`). Missing configuration
    fails closed with HTTP 503; missing/invalid token fails closed with HTTP 401.
  - Private network boundary only: never expose directly to browser clients.
  - Authorization First: vector search strictly requires `allowed_document_ids` resolved by
    the authoritative API (.NET Core + SQL Server) and returns empty when none are permitted.
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from env_loader import is_sqlite_vec_required, load_dotenv_if_present
from llm_tools import (
    analyze_meeting,
    build_knowledge_graph,
    detect_contradictions_and_risks,
    hash_and_chunk,
)
from ocr.pdf_ocr_hybrid import (
    VERSION as OCR_VERSION,
    extract_pdf_with_report,
    get_ocr_engine_profile,
)
from providers import EmbeddingDimensionError, get_default_providers, get_local_index_profile
from service_auth import verify_internal_service_token
from vector_store import SqliteVecVectorStore, VectorChunkRecord

# Load repository `.env` (without overriding explicit process env vars) so Uvicorn
# honors REQUIRE_SQLITE_VEC, PYTHON_SERVICE_TOKEN, and VECTOR_DB_PATH automatically.
load_dotenv_if_present()

app = FastAPI(
    title="Enterprise IT Project Intelligence — Private Python AI & Hybrid OCR Service",
    version="1.2.0",
)

# In-memory job registry for asynchronous OCR ingestion contract (OCR-360-01)
_INGESTION_JOBS: dict[str, dict[str, Any]] = {}
_VECTOR_STORE: SqliteVecVectorStore | None = None


def _get_configured_token() -> str:
    return os.environ.get("PYTHON_SERVICE_TOKEN", "").strip()


def _get_vector_store() -> SqliteVecVectorStore:
    global _VECTOR_STORE
    if _VECTOR_STORE is None:
        profile = get_local_index_profile()
        db_path = Path(os.environ.get("VECTOR_DB_PATH", "data/vectors/project_vectors.sqlite"))
        _VECTOR_STORE = SqliteVecVectorStore(
            db_path=db_path,
            dimensions=profile.dimensions,
            model_name=profile.embedding_model,
            require_sqlite_vec=is_sqlite_vec_required(),
        )
    return _VECTOR_STORE


def require_internal_service_token(
    x_internal_service_token: str | None = Header(default=None),
) -> None:
    """
    SEC-012-01: Strictly fail-closed service authentication.
    - Returns HTTP 503 if PYTHON_SERVICE_TOKEN is not configured.
    - Returns HTTP 401 if X-Internal-Service-Token header is absent or invalid.
    """
    result = verify_internal_service_token(
        provided_token=x_internal_service_token,
        configured_token=_get_configured_token(),
    )
    if not result.allowed:
        raise HTTPException(status_code=result.status_code, detail=result.detail)


class ToolPayload(BaseModel):
    data: dict[str, Any]


class OcrExtractRequest(BaseModel):
    pdf_path: str
    mode: str = "auto"
    lang: str = "fas+ara+eng"
    dpi: int = 300
    date_format: str = "ymd"
    no_letter_struct: bool = False


class OcrJobCreateRequest(BaseModel):
    project_id: int
    document_id: int
    version_id: int
    pdf_path: str
    mode: str = "auto"


class VectorUpsertItem(BaseModel):
    project_id: int
    document_id: int
    version_id: int
    chunk_id: int
    chunk_index: int
    access_scope: str
    source_sha256: str
    content: str
    embedding: list[float]


class VectorUpsertRequest(BaseModel):
    chunks: list[VectorUpsertItem]


class VectorSearchRequest(BaseModel):
    project_id: int
    query_embedding: list[float]
    allowed_document_ids: list[int] = Field(default_factory=list)
    top_k: int = 6


class LocalRagRequest(BaseModel):
    question: str
    project_summary: str
    authorized_chunks: list[dict[str, Any]]


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "python-ai-ocr-service",
        "ocr_version": OCR_VERSION,
        "auth_configured": bool(_get_configured_token()),
    }


@app.get("/ready")
def ready() -> dict[str, Any]:
    """
    Deployment readiness check:
      - Fails closed (503) if PYTHON_SERVICE_TOKEN is not configured.
      - Fails closed (503) if REQUIRE_SQLITE_VEC is enabled (default) and sqlite-vec cannot load.
    """
    if not _get_configured_token():
        raise HTTPException(
            status_code=503,
            detail="Service not ready: PYTHON_SERVICE_TOKEN is required.",
        )
    try:
        store_stats = _get_vector_store().get_stats()
    except RuntimeError as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Service not ready: {exc}",
        ) from exc
    profile = get_local_index_profile()
    return {
        "status": "ready",
        "provider_profile": profile.to_dict(),
        "vector_store": store_stats,
        "ocr_version": OCR_VERSION,
    }


@app.get("/api/v1/tools/providers/profile", dependencies=[Depends(require_internal_service_token)])
def tool_providers_profile() -> dict[str, Any]:
    return {
        "ai_profile": get_local_index_profile().to_dict(),
        "vector_store": _get_vector_store().get_stats(),
    }


@app.get("/api/v1/tools/ocr/profile", dependencies=[Depends(require_internal_service_token)])
def tool_ocr_profile() -> dict[str, Any]:
    return get_ocr_engine_profile()


@app.post("/api/v1/tools/ocr/extract", dependencies=[Depends(require_internal_service_token)])
def tool_ocr_extract(req: OcrExtractRequest) -> dict[str, Any]:
    if req.mode not in ("auto", "full", "off"):
        raise HTTPException(status_code=400, detail="mode must be auto, full, or off.")
    try:
        return extract_pdf_with_report(
            pdf_path=req.pdf_path,
            mode=req.mode,
            lang=req.lang,
            dpi=req.dpi,
            date_format=req.date_format,
            no_letter_struct=req.no_letter_struct,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/v1/tools/ocr/jobs", dependencies=[Depends(require_internal_service_token)])
def create_ocr_job(req: OcrJobCreateRequest) -> dict[str, Any]:
    """Explicit asynchronous ingestion job contract (queued | processing | succeeded | failed | needs_review)."""
    job_id = f"ocr-{uuid.uuid4().hex[:12]}"
    now = datetime.now(timezone.utc).isoformat()
    job = {
        "job_id": job_id,
        "project_id": req.project_id,
        "document_id": req.document_id,
        "version_id": req.version_id,
        "mode": req.mode,
        "status": "queued",
        "ocr_version": OCR_VERSION,
        "created_at": now,
        "updated_at": now,
        "error": None,
    }
    _INGESTION_JOBS[job_id] = job
    return job


@app.get("/api/v1/tools/ocr/jobs/{job_id}", dependencies=[Depends(require_internal_service_token)])
def get_ocr_job(job_id: str) -> dict[str, Any]:
    job = _INGESTION_JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="OCR ingestion job not found.")
    return job


@app.post("/api/v1/tools/vectors/upsert", dependencies=[Depends(require_internal_service_token)])
def tool_vectors_upsert(req: VectorUpsertRequest) -> dict[str, Any]:
    store = _get_vector_store()
    profile = get_local_index_profile()
    try:
        records = [
            VectorChunkRecord(
                project_id=c.project_id,
                document_id=c.document_id,
                version_id=c.version_id,
                chunk_id=c.chunk_id,
                chunk_index=c.chunk_index,
                access_scope=c.access_scope,
                source_sha256=c.source_sha256,
                content=c.content,
                embedding=c.embedding,
                model_name=profile.embedding_model,
                model_version=profile.embedding_model_version,
                chunking_profile=profile.chunking_profile,
            )
            for c in req.chunks
        ]
        written = store.upsert_chunks(records)
        return {"upserted": written, "store": store.get_stats()}
    except EmbeddingDimensionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/v1/tools/vectors/search", dependencies=[Depends(require_internal_service_token)])
def tool_vectors_search(req: VectorSearchRequest) -> dict[str, Any]:
    store = _get_vector_store()
    try:
        hits = store.search_authorized(
            project_id=req.project_id,
            query_embedding=req.query_embedding,
            allowed_document_ids=req.allowed_document_ids,
            top_k=req.top_k,
        )
        return {"hits": hits, "authorized_document_count": len(req.allowed_document_ids)}
    except EmbeddingDimensionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/v1/tools/rag/answer", dependencies=[Depends(require_internal_service_token)])
def tool_local_rag_answer(req: LocalRagRequest) -> dict[str, Any]:
    _, generator, _ = get_default_providers()
    try:
        return generator.generate_grounded_answer(
            question=req.question,
            project_summary=req.project_summary,
            authorized_chunks=req.authorized_chunks,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/v1/tools/hash-and-chunk", dependencies=[Depends(require_internal_service_token)])
def tool_hash_and_chunk(req: ToolPayload) -> dict[str, Any]:
    return hash_and_chunk(req.data)


@app.post("/api/v1/tools/analyze-meeting", dependencies=[Depends(require_internal_service_token)])
def tool_analyze_meeting(req: ToolPayload) -> dict[str, Any]:
    return analyze_meeting(req.data)


@app.post("/api/v1/tools/detect-risks", dependencies=[Depends(require_internal_service_token)])
def tool_detect_risks(req: ToolPayload) -> dict[str, Any]:
    return detect_contradictions_and_risks(req.data)


@app.post("/api/v1/tools/knowledge-graph", dependencies=[Depends(require_internal_service_token)])
def tool_knowledge_graph(req: ToolPayload) -> dict[str, Any]:
    return build_knowledge_graph(req.data)
