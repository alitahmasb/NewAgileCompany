"""Reproducible sqlite-vec KNN versus explicit Python cosine fallback benchmark.

Run with the project's configured interpreter:
    python tests/benchmark_vector_store.py

The fixed synthetic corpus contains 10,000 1024-dimensional vectors, generated
with random.Random(36011), assigned as 100 chunks per document across 100
documents. Retrieval is scoped to 10 documents (10% document selectivity) with
top_k=10. Three warmups and eleven timed runs are measured with perf_counter;
the reported value is the median end-to-end search latency, including per-doc
ACL partition queries. This microbenchmark is not representative of production
corpus scale or concurrent workload.
"""

from __future__ import annotations

import platform
import random
import sqlite3
import statistics
import sys
import tempfile
import time
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src" / "ai"))

from vector_store import SqliteVecVectorStore, VectorChunkRecord  # noqa: E402


DIMENSIONS = 1024
DOCUMENT_COUNT = 100
CHUNKS_PER_DOCUMENT = 100
AUTHORIZED_DOCUMENT_COUNT = 10
TOP_K = 10
SEED = 36011
WARMUPS = 3
RUNS = 11
BATCH_SIZE = 100


def _record(chunk_id: int, document_id: int, embedding: list[float]) -> VectorChunkRecord:
    return VectorChunkRecord(
        project_id=1,
        document_id=document_id,
        version_id=1,
        chunk_id=chunk_id,
        chunk_index=chunk_id % CHUNKS_PER_DOCUMENT,
        access_scope="Project",
        source_sha256=f"{chunk_id:064x}",
        content=f"Synthetic benchmark chunk {chunk_id}",
        embedding=embedding,
    )


def _measure(store: SqliteVecVectorStore, query: list[float], allowed_ids: list[int]) -> float:
    store.search_authorized(1, query, allowed_ids, top_k=TOP_K)
    samples: list[float] = []
    for _ in range(WARMUPS):
        store.search_authorized(1, query, allowed_ids, top_k=TOP_K)
    for _ in range(RUNS):
        started = time.perf_counter()
        store.search_authorized(1, query, allowed_ids, top_k=TOP_K)
        samples.append(time.perf_counter() - started)
    return statistics.median(samples) * 1000


def main() -> None:
    rng = random.Random(SEED)
    allowed_ids = list(range(1, AUTHORIZED_DOCUMENT_COUNT + 1))
    query = [rng.random() for _ in range(DIMENSIONS)]
    with tempfile.TemporaryDirectory(prefix="sqlite-vec-benchmark-") as tmpdir:
        sqlite_store = SqliteVecVectorStore(
            Path(tmpdir) / "sqlite-vec.sqlite",
            dimensions=DIMENSIONS,
            require_sqlite_vec=True,
        )
        try:
            with patch.dict(sys.modules, {"sqlite_vec": None}):
                python_store = SqliteVecVectorStore(
                    Path(tmpdir) / "python-fallback.sqlite",
                    dimensions=DIMENSIONS,
                    require_sqlite_vec=False,
                )
            try:
                batch: list[VectorChunkRecord] = []
                for chunk_id in range(DOCUMENT_COUNT * CHUNKS_PER_DOCUMENT):
                    document_id = chunk_id // CHUNKS_PER_DOCUMENT + 1
                    embedding = [rng.random() for _ in range(DIMENSIONS)]
                    batch.append(_record(chunk_id + 1, document_id, embedding))
                    if len(batch) == BATCH_SIZE:
                        sqlite_store.upsert_chunks(batch)
                        python_store.upsert_chunks(batch)
                        batch = []
                if batch:
                    sqlite_store.upsert_chunks(batch)
                    python_store.upsert_chunks(batch)

                knn_ids = [
                    hit["chunkId"]
                    for hit in sqlite_store.search_authorized(1, query, allowed_ids, top_k=TOP_K)
                ]
                fallback_ids = [
                    hit["chunkId"]
                    for hit in python_store.search_authorized(1, query, allowed_ids, top_k=TOP_K)
                ]
                if knn_ids != fallback_ids:
                    raise RuntimeError("The benchmark engines returned different top-k chunk IDs.")

                sqlite_ms = _measure(sqlite_store, query, allowed_ids)
                python_ms = _measure(python_store, query, allowed_ids)
                print(f"python_version={platform.python_version()}")
                print(f"sqlite_version={sqlite3.sqlite_version}")
                print(f"platform={platform.platform()}")
                print(f"processor={platform.processor() or 'not reported'}")
                print(f"sqlite_vec_version={sqlite_store._conn.execute('SELECT vec_version()').fetchone()[0]}")
                print(f"dataset_vectors={DOCUMENT_COUNT * CHUNKS_PER_DOCUMENT}")
                print(f"dimensions={DIMENSIONS}")
                print(f"top_k={TOP_K}")
                print(
                    "acl_selectivity="
                    f"{AUTHORIZED_DOCUMENT_COUNT / DOCUMENT_COUNT:.0%} docs "
                    f"({AUTHORIZED_DOCUMENT_COUNT * CHUNKS_PER_DOCUMENT} vectors)"
                )
                print(f"warmups={WARMUPS}; measured_runs={RUNS}; statistic=median")
                print(f"sqlite_vec_knn_median_ms={sqlite_ms:.3f}")
                print(f"python_cosine_fallback_median_ms={python_ms:.3f}")
                print(f"knn_over_fallback_ratio={sqlite_ms / python_ms:.3f}")
            finally:
                python_store.close()
        finally:
            sqlite_store.close()


if __name__ == "__main__":
    main()
