"""
Local-first AI Provider Abstractions (ADR-012 / ARC-012-01).

Defaults strictly to local Ollama:
  - Generation model: qwen3.5:4b
  - Embedding model:  qwen3-embedding:0.6b (1024-dimensional verified local profile)

Zero cloud API credentials (such as GEMINI_API_KEY) are required on this path.
Dimensions are tracked as model-profile metadata and validated strictly on every call.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass
from typing import Any


DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434"
DEFAULT_GENERATION_MODEL = "qwen3.5:4b"
DEFAULT_EMBEDDING_MODEL = "qwen3-embedding:0.6b"
DEFAULT_EMBEDDING_DIMENSIONS = 1024
DEFAULT_CHUNKING_PROFILE = "char_900_overlap_120_v1"


@dataclass(frozen=True)
class ModelIndexProfile:
    provider: str
    embedding_model: str
    embedding_model_version: str
    dimensions: int
    normalization: str
    chunking_profile: str
    generation_model: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class EmbeddingDimensionError(ValueError):
    """Raised when an embedding vector does not match the configured index profile dimensions."""


class EmbeddingProvider(ABC):
    @property
    @abstractmethod
    def model_name(self) -> str:
        ...

    @property
    @abstractmethod
    def expected_dimensions(self) -> int:
        ...

    @abstractmethod
    def embed(self, text: str) -> list[float]:
        ...

    def validate_vector(self, vector: list[float]) -> list[float]:
        if len(vector) != self.expected_dimensions:
            raise EmbeddingDimensionError(
                f"Incompatible embedding dimensions for {self.model_name}: "
                f"expected {self.expected_dimensions}, got {len(vector)}."
            )
        return [float(x) for x in vector]


class GenerationProvider(ABC):
    @property
    @abstractmethod
    def model_name(self) -> str:
        ...

    @abstractmethod
    def generate_grounded_answer(
        self,
        question: str,
        project_summary: str,
        authorized_chunks: list[dict[str, Any]],
    ) -> dict[str, Any]:
        ...


class OllamaEmbeddingProvider(EmbeddingProvider):
    """Local Ollama embedding provider (default: qwen3-embedding:0.6b, 1024d)."""

    def __init__(
        self,
        base_url: str | None = None,
        model: str | None = None,
        dimensions: int | None = None,
        timeout_seconds: float = 30.0,
    ) -> None:
        self._base_url = (
            base_url or os.environ.get("OLLAMA_BASE_URL") or DEFAULT_OLLAMA_BASE_URL
        ).rstrip("/")
        self._model = model or os.environ.get("OLLAMA_EMBED_MODEL") or DEFAULT_EMBEDDING_MODEL
        raw_dim = dimensions if dimensions is not None else int(
            os.environ.get("OLLAMA_EMBED_DIMENSIONS") or DEFAULT_EMBEDDING_DIMENSIONS
        )
        if raw_dim <= 0:
            raise ValueError("Embedding dimensions must be positive.")
        self._dimensions = raw_dim
        self._timeout = timeout_seconds

    @property
    def model_name(self) -> str:
        return self._model

    @property
    def expected_dimensions(self) -> int:
        return self._dimensions

    @property
    def base_url(self) -> str:
        return self._base_url

    def embed(self, text: str) -> list[float]:
        payload = json.dumps({"model": self._model, "input": text}).encode("utf-8")
        req = urllib.request.Request(
            f"{self._base_url}/api/embed",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=self._timeout) as resp:
                body = json.loads(resp.read().decode("utf-8"))
        except urllib.error.URLError as exc:
            raise RuntimeError(
                f"Local Ollama embedding endpoint unavailable at {self._base_url}: {exc}"
            ) from exc

        embeddings = body.get("embeddings")
        if isinstance(embeddings, list) and embeddings and isinstance(embeddings[0], list):
            vec = embeddings[0]
        elif isinstance(body.get("embedding"), list):
            vec = body["embedding"]
        else:
            raise RuntimeError("Ollama embed response did not contain an embedding vector.")
        return self.validate_vector(vec)


class OllamaGenerationProvider(GenerationProvider):
    """Local Ollama generation provider (default: qwen3.5:4b)."""

    def __init__(
        self,
        base_url: str | None = None,
        model: str | None = None,
        timeout_seconds: float = 90.0,
    ) -> None:
        self._base_url = (
            base_url or os.environ.get("OLLAMA_BASE_URL") or DEFAULT_OLLAMA_BASE_URL
        ).rstrip("/")
        self._model = model or os.environ.get("OLLAMA_GEN_MODEL") or DEFAULT_GENERATION_MODEL
        self._timeout = timeout_seconds

    @property
    def model_name(self) -> str:
        return self._model

    @property
    def base_url(self) -> str:
        return self._base_url

    def generate_grounded_answer(
        self,
        question: str,
        project_summary: str,
        authorized_chunks: list[dict[str, Any]],
    ) -> dict[str, Any]:
        if not authorized_chunks:
            return {
                "answer": "Insufficient authorized evidence in this project Digital Brain to answer the question.",
                "answerStatus": "InsufficientEvidence",
                "citedChunkIds": [],
                "model": self._model,
                "provider": "ollama",
            }

        evidence_block = "\n\n---\n\n".join(
            f"[ChunkID: {c.get('chunkId')} | Doc #{c.get('documentId')} v{c.get('versionId')}: "
            f"{c.get('documentTitle', '')} | Scope: {c.get('accessScope', 'Project')}]\n"
            f"{c.get('content', '')}"
            for c in authorized_chunks
        )
        system_prompt = (
            "You are the Enterprise IT Project Intelligence Copilot. Answer in the SAME language as the question "
            "(Persian or English). Rely STRICTLY on the provided authorized evidence chunks. Never fabricate dates, "
            "amounts, or citations. Return valid JSON with keys: answer (string), answerStatus ('Grounded' or "
            "'InsufficientEvidence'), and citedChunkIds (array of integer chunk IDs)."
        )
        user_prompt = (
            f"Project Snapshot:\n{project_summary}\n\n"
            f"Authorized Evidence Chunks:\n{evidence_block}\n\n"
            f"Question:\n{question}"
        )
        payload = json.dumps(
            {
                "model": self._model,
                "stream": False,
                "format": "json",
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            f"{self._base_url}/api/chat",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=self._timeout) as resp:
                body = json.loads(resp.read().decode("utf-8"))
        except urllib.error.URLError as exc:
            raise RuntimeError(
                f"Local Ollama generation endpoint unavailable at {self._base_url}: {exc}"
            ) from exc

        raw_content = (body.get("message") or {}).get("content", "{}")
        try:
            parsed = json.loads(raw_content)
        except json.JSONDecodeError:
            parsed = {"answer": raw_content, "answerStatus": "Grounded", "citedChunkIds": []}

        return {
            "answer": str(parsed.get("answer") or "No grounded answer generated."),
            "answerStatus": (
                "InsufficientEvidence"
                if parsed.get("answerStatus") == "InsufficientEvidence"
                else "Grounded"
            ),
            "citedChunkIds": [
                int(cid)
                for cid in (parsed.get("citedChunkIds") or [])
                if isinstance(cid, (int, float))
            ],
            "model": self._model,
            "provider": "ollama",
        }


def get_local_index_profile() -> ModelIndexProfile:
    embedder = OllamaEmbeddingProvider()
    generator = OllamaGenerationProvider()
    return ModelIndexProfile(
        provider="ollama",
        embedding_model=embedder.model_name,
        embedding_model_version=os.environ.get("OLLAMA_EMBED_VERSION", "local-latest"),
        dimensions=embedder.expected_dimensions,
        normalization="l2",
        chunking_profile=os.environ.get("CHUNKING_PROFILE", DEFAULT_CHUNKING_PROFILE),
        generation_model=generator.model_name,
    )


def get_default_providers() -> tuple[EmbeddingProvider, GenerationProvider, ModelIndexProfile]:
    """Return local-first Ollama providers with zero cloud API key requirement."""
    embedder = OllamaEmbeddingProvider()
    generator = OllamaGenerationProvider()
    profile = get_local_index_profile()
    return embedder, generator, profile
