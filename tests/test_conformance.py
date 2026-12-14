"""
Automated Conformance & Security Tests (QA-360-01).

Covers:
  - SEC-012-01: Fail-closed internal service token verification (503 unset, 401 invalid, 200 valid).
  - ARC-012-01: Local-first Ollama provider defaults (qwen3.5:4b, qwen3-embedding:0.6b, 1024d)
                with zero GEMINI_API_KEY dependency and strict dimension mismatch rejection.
  - ARC-011-01: Separate SQLite vector store adapter (1024d enforcement, fail-closed ACL
                allowed_document_ids pre-filtering, document deletion, cross-store reconciliation,
                and honest sqlite_vec_loaded reporting).
  - OCR-360-01: Integrated Hybrid OCR v5.4.0 signature selection (Persian/Latin digits) & raw SHA-256.
"""

from __future__ import annotations

import hashlib
import os
import sqlite3
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event
from typing import Any
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src" / "ai"))

from env_loader import is_sqlite_vec_required, load_dotenv_if_present  # noqa: E402
from ocr.pdf_ocr_hybrid import (  # noqa: E402
    VERSION as OCR_VERSION,
    _select_signature_code,
    compute_file_sha256,
    get_ocr_engine_profile,
)
from providers import (  # noqa: E402
    EmbeddingDimensionError,
    OllamaEmbeddingProvider,
    get_default_providers,
)
from service_auth import verify_internal_service_token  # noqa: E402
from vector_store import SqliteVecVectorStore, VectorChunkRecord  # noqa: E402


class TestSec01201FailClosedAuth(unittest.TestCase):
    def test_unset_configured_token_fails_closed_503(self) -> None:
        res = verify_internal_service_token(provided_token="anything", configured_token="")
        self.assertFalse(res.allowed)
        self.assertEqual(res.status_code, 503)

    def test_missing_header_fails_closed_401(self) -> None:
        res = verify_internal_service_token(provided_token=None, configured_token="secret-token-123")
        self.assertFalse(res.allowed)
        self.assertEqual(res.status_code, 401)

    def test_wrong_header_fails_closed_401(self) -> None:
        res = verify_internal_service_token(provided_token="wrong-token", configured_token="secret-token-123")
        self.assertFalse(res.allowed)
        self.assertEqual(res.status_code, 401)

    def test_valid_header_succeeds_200(self) -> None:
        res = verify_internal_service_token(provided_token="secret-token-123", configured_token="secret-token-123")
        self.assertTrue(res.allowed)
        self.assertEqual(res.status_code, 200)


class TestArc01201LocalOllamaDefaults(unittest.TestCase):
    def test_defaults_require_zero_gemini_key(self) -> None:
        old_key = os.environ.pop("GEMINI_API_KEY", None)
        try:
            embedder, generator, profile = get_default_providers()
            self.assertEqual(profile.provider, "ollama")
            self.assertEqual(generator.model_name, "qwen3.5:4b")
            self.assertEqual(embedder.model_name, "qwen3-embedding:0.6b")
            self.assertEqual(embedder.expected_dimensions, 1024)
            self.assertEqual(profile.dimensions, 1024)
        finally:
            if old_key is not None:
                os.environ["GEMINI_API_KEY"] = old_key

    def test_dimension_mismatch_rejected(self) -> None:
        embedder = OllamaEmbeddingProvider(dimensions=1024)
        with self.assertRaises(EmbeddingDimensionError):
            embedder.validate_vector([0.1] * 768)
        valid = embedder.validate_vector([0.5] * 1024)
        self.assertEqual(len(valid), 1024)


class TestArc01101SeparateVectorStore(unittest.TestCase):
    def _unit_vec(self, index: int, dims: int = 1024) -> list[float]:
        vec = [0.0] * dims
        vec[index] = 1.0
        return vec

    def _record(
        self,
        chunk_id: int,
        document_id: int,
        embedding: list[float],
        *,
        project_id: int = 10,
        content: str | None = None,
    ) -> VectorChunkRecord:
        return VectorChunkRecord(
            project_id=project_id,
            document_id=document_id,
            version_id=1,
            chunk_id=chunk_id,
            chunk_index=chunk_id,
            access_scope="Project",
            source_sha256=f"{chunk_id:064x}",
            content=content or f"chunk {chunk_id}",
            embedding=embedding,
        )

    def _index_entries(self, store: SqliteVecVectorStore) -> list[tuple[int, str, bytes]]:
        return [
            (row["chunk_id"], row["acl_partition"], row["embedding"])
            for row in store._conn.execute(
                "SELECT chunk_id, acl_partition, embedding FROM vec_chunks_index ORDER BY chunk_id"
            ).fetchall()
        ]

    def _assert_index_matches_source(self, store: SqliteVecVectorStore) -> None:
        source = {
            row["chunk_id"]: (
                f'{row["project_id"]}:{row["document_id"]}',
                row["embedding_blob"],
            )
            for row in store._conn.execute(
                "SELECT chunk_id, project_id, document_id, embedding_blob FROM vector_chunks"
            ).fetchall()
        }
        index = {
            chunk_id: (partition, embedding)
            for chunk_id, partition, embedding in self._index_entries(store)
        }
        self.assertEqual(index, source)

    def test_acl_filtering_deletion_and_reconciliation(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "vectors.sqlite"
            store = SqliteVecVectorStore(
                db_path=db_path,
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                self.assertTrue(store.sqlite_vec_loaded)
                # Reject incompatible 768d vector
                bad_rec = VectorChunkRecord(
                    project_id=10,
                    document_id=1,
                    version_id=1,
                    chunk_id=101,
                    chunk_index=0,
                    access_scope="Project",
                    source_sha256="a" * 64,
                    content="Bad dim chunk",
                    embedding=[0.1] * 768,
                )
                with self.assertRaises(EmbeddingDimensionError):
                    store.upsert_chunks([bad_rec])

                # Upsert two 1024d chunks across two documents
                rec1 = VectorChunkRecord(
                    project_id=10,
                    document_id=1,
                    version_id=1,
                    chunk_id=101,
                    chunk_index=0,
                    access_scope="Project",
                    source_sha256="1" * 64,
                    content="Authorized contract milestone document",
                    embedding=self._unit_vec(0),
                )
                rec2 = VectorChunkRecord(
                    project_id=10,
                    document_id=2,
                    version_id=1,
                    chunk_id=102,
                    chunk_index=0,
                    access_scope="Personal",
                    source_sha256="2" * 64,
                    content="Restricted executive personal note",
                    embedding=self._unit_vec(0),  # identical similarity to prove ACL blocks it!
                )
                written = store.upsert_chunks([rec1, rec2])
                self.assertEqual(written, 2)

                # Fail closed when allowed_document_ids is empty
                empty_hits = store.search_authorized(
                    project_id=10,
                    query_embedding=self._unit_vec(0),
                    allowed_document_ids=[],
                )
                self.assertEqual(empty_hits, [])

                # Restricted doc #2 must NEVER leak when only doc #1 is allowed
                hits = store.search_authorized(
                    project_id=10,
                    query_embedding=self._unit_vec(0),
                    allowed_document_ids=[1],
                )
                self.assertEqual(len(hits), 1)
                self.assertEqual(hits[0]["documentId"], 1)
                self.assertEqual(hits[0]["dimensions"], 1024)

                # Reconciliation removes orphaned doc #2 when SQL Server only has {1}
                removed = store.reconcile_with_authorized_ids(project_id=10, valid_document_ids={1})
                self.assertEqual(removed, 1)

                # Delete remaining doc #1
                deleted = store.delete_by_document(project_id=10, document_id=1)
                self.assertEqual(deleted, 1)

                stats = store.get_stats()
                self.assertEqual(stats["chunk_count"], 0)
                self.assertEqual(stats["dimensions"], 1024)
                self.assertEqual(stats["store_type"], "sqlite-vec")
                self.assertEqual(stats["retrieval_engine"], "sqlite-vec-knn")
                self.assertEqual(self._index_entries(store), [])
            finally:
                store.close()

    def test_real_knn_order_top_k_and_response_contract(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "knn.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                query = self._unit_vec(0)
                nearest = [0.9, (1.0 - 0.9**2) ** 0.5] + [0.0] * 1022
                second = [0.8, 0.6] + [0.0] * 1022
                third = [0.6, 0.8] + [0.0] * 1022
                store.upsert_chunks(
                    [
                        self._record(101, 1, third),
                        self._record(102, 1, nearest),
                        self._record(103, 2, second),
                    ]
                )

                hits = store.search_authorized(10, query, [1, 2], top_k=2)

                self.assertEqual([hit["chunkId"] for hit in hits], [102, 103])
                self.assertGreater(hits[0]["similarityScore"], hits[1]["similarityScore"])
                self.assertEqual(
                    set(hits[0]),
                    {
                        "chunkId",
                        "projectId",
                        "documentId",
                        "versionId",
                        "chunkIndex",
                        "accessScope",
                        "sourceSha256",
                        "modelName",
                        "dimensions",
                        "chunkingProfile",
                        "content",
                        "similarityScore",
                    },
                )
                self.assertTrue(store.sqlite_vec_loaded)
            finally:
                store.close()

    def test_acl_partition_returns_nearest_authorized_past_global_top_k(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "acl.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                query = self._unit_vec(0)
                store.upsert_chunks(
                    [
                        self._record(201, 99, query, content="unauthorized closest"),
                        self._record(202, 1, [0.9, (1.0 - 0.9**2) ** 0.5] + [0.0] * 1022),
                        self._record(203, 2, [0.8, 0.6] + [0.0] * 1022),
                        self._record(204, 3, [0.7, (1.0 - 0.7**2) ** 0.5] + [0.0] * 1022),
                    ]
                )

                hits = store.search_authorized(10, query, [3, 2, 1], top_k=2)

                self.assertEqual([hit["chunkId"] for hit in hits], [202, 203])
                self.assertNotIn(99, [hit["documentId"] for hit in hits])
                self.assertNotIn("unauthorized closest", [hit["content"] for hit in hits])
            finally:
                store.close()

    def test_empty_acl_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "empty-acl.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                store.upsert_chunks([self._record(301, 1, self._unit_vec(0))])
                self.assertEqual(
                    store.search_authorized(10, self._unit_vec(0), [], top_k=1),
                    [],
                )
            finally:
                store.close()

    def test_upsert_changed_embedding_updates_knn_index(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "upsert.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                store.upsert_chunks([self._record(401, 1, self._unit_vec(1))])
                old_hit = store.search_authorized(10, self._unit_vec(0), [1])[0]
                self.assertEqual(old_hit["similarityScore"], 0.0)

                store.upsert_chunks([self._record(401, 1, self._unit_vec(0))])

                hit = store.search_authorized(10, self._unit_vec(0), [1])[0]
                self.assertEqual(hit["chunkId"], 401)
                self.assertEqual(hit["similarityScore"], 1.0)
                self.assertEqual(len(self._index_entries(store)), 1)
                authoritative = store._conn.execute(
                    "SELECT embedding_blob FROM vector_chunks WHERE chunk_id = 401"
                ).fetchone()[0]
                self.assertEqual(self._index_entries(store)[0][2], authoritative)
            finally:
                store.close()

    def test_close_scores_are_ranked_before_response_rounding(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "close-scores.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                query = self._unit_vec(0)
                lower_score = 0.90003
                higher_score = 0.90004
                store.upsert_chunks(
                    [
                        self._record(
                            409,
                            1,
                            [lower_score, (1.0 - lower_score**2) ** 0.5] + [0.0] * 1022,
                        ),
                        self._record(
                            410,
                            2,
                            [higher_score, (1.0 - higher_score**2) ** 0.5] + [0.0] * 1022,
                        ),
                    ]
                )

                hits = store.search_authorized(10, query, [1, 2], top_k=1)

                self.assertEqual([hit["chunkId"] for hit in hits], [410])
                self.assertEqual(hits[0]["similarityScore"], 0.9)
            finally:
                store.close()

    def test_equal_scores_use_chunk_id_as_deterministic_tie_breaker(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "equal-scores.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                equal_vector = [0.9, (1.0 - 0.9**2) ** 0.5] + [0.0] * 1022
                store.upsert_chunks(
                    [
                        self._record(424, 1, equal_vector),
                        self._record(423, 1, equal_vector),
                        self._record(422, 1, equal_vector),
                        self._record(421, 1, equal_vector),
                        self._record(420, 2, equal_vector),
                    ]
                )

                first = store.search_authorized(10, self._unit_vec(0), [1, 2], top_k=2)
                second = store.search_authorized(10, self._unit_vec(0), [2, 1], top_k=2)

                self.assertEqual([hit["chunkId"] for hit in first], [420, 421])
                self.assertEqual([hit["chunkId"] for hit in second], [420, 421])
            finally:
                store.close()

    def test_concurrent_upserts_of_same_chunk_are_serialized(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "concurrent-upserts.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            first = self._record(430, 1, self._unit_vec(0), content="first-write")
            second = self._record(430, 1, self._unit_vec(1), content="second-write")
            first_waiting = Event()
            release_first = Event()
            second_started = Event()
            second_done = Event()
            original_upsert_index = store._upsert_vector_index_record

            def pause_first_index_write(rec: VectorChunkRecord, embedding: bytes) -> None:
                if rec.content == "first-write":
                    first_waiting.set()
                    if not release_first.wait(5):
                        raise TimeoutError("Timed out waiting to release the first index write.")
                original_upsert_index(rec, embedding)

            def write_second() -> int:
                second_started.set()
                result = store.upsert_chunks([second])
                second_done.set()
                return result

            try:
                with patch.object(
                    store,
                    "_upsert_vector_index_record",
                    side_effect=pause_first_index_write,
                ):
                    with ThreadPoolExecutor(max_workers=2) as executor:
                        first_future = executor.submit(store.upsert_chunks, [first])
                        self.assertTrue(first_waiting.wait(2))
                        second_future = executor.submit(write_second)
                        self.assertTrue(second_started.wait(2))
                        second_completed_while_first_paused = second_done.wait(0.2)
                        release_first.set()
                        self.assertEqual(first_future.result(timeout=5), 1)
                        self.assertEqual(second_future.result(timeout=5), 1)

                self.assertFalse(second_completed_while_first_paused)
                self._assert_index_matches_source(store)
                source = store._conn.execute(
                    "SELECT content, embedding_blob FROM vector_chunks WHERE chunk_id = 430"
                ).fetchone()
                self.assertEqual(source["content"], "second-write")
                hit = store.search_authorized(10, self._unit_vec(0), [1], top_k=1)[0]
                self.assertEqual(hit["similarityScore"], 0.0)
                self.assertEqual(hit["content"], "second-write")
            finally:
                release_first.set()
                store.close()

    def test_concurrent_search_and_upsert_preserve_index_parity(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "concurrent-search-upsert.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            store.upsert_chunks(
                [self._record(440, 1, self._unit_vec(0), content="before-upsert")]
            )
            search_entered = Event()
            release_search = Event()
            upsert_started = Event()
            upsert_done = Event()
            original_run_knn = store._run_knn

            def pause_search(*args: Any, **kwargs: Any) -> list[sqlite3.Row]:
                search_entered.set()
                if not release_search.wait(5):
                    raise TimeoutError("Timed out waiting to release the KNN query.")
                return original_run_knn(*args, **kwargs)

            def write_updated_chunk() -> int:
                upsert_started.set()
                result = store.upsert_chunks(
                    [self._record(440, 1, self._unit_vec(1), content="after-upsert")]
                )
                upsert_done.set()
                return result

            try:
                with patch.object(store, "_run_knn", side_effect=pause_search):
                    with ThreadPoolExecutor(max_workers=2) as executor:
                        search_future = executor.submit(
                            store.search_authorized,
                            10,
                            self._unit_vec(0),
                            [1],
                            1,
                        )
                        self.assertTrue(search_entered.wait(2))
                        upsert_future = executor.submit(write_updated_chunk)
                        self.assertTrue(upsert_started.wait(2))
                        upsert_completed_while_search_paused = upsert_done.wait(0.2)
                        release_search.set()
                        hits = search_future.result(timeout=5)
                        self.assertEqual(upsert_future.result(timeout=5), 1)

                self.assertFalse(upsert_completed_while_search_paused)
                self.assertEqual(hits[0]["content"], "before-upsert")
                self._assert_index_matches_source(store)
                current = store._conn.execute(
                    "SELECT content FROM vector_chunks WHERE chunk_id = 440"
                ).fetchone()
                self.assertEqual(current["content"], "after-upsert")
            finally:
                release_search.set()
                store.close()

    def test_delete_reconciliation_and_startup_repair_remove_stale_index_entries(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "reconcile.sqlite"
            store = SqliteVecVectorStore(
                db_path,
                dimensions=1024,
                require_sqlite_vec=True,
            )
            store.upsert_chunks(
                [
                    self._record(501, 1, self._unit_vec(0)),
                    self._record(502, 2, self._unit_vec(1)),
                ]
            )
            self.assertEqual(store.delete_by_document(10, 1), 1)
            self.assertEqual([entry[0] for entry in self._index_entries(store)], [502])
            self.assertEqual(store.reconcile_with_authorized_ids(10, set()), 1)
            self.assertEqual(self._index_entries(store), [])

            store.upsert_chunks([self._record(503, 3, self._unit_vec(2))])
            embedding = store._conn.execute(
                "SELECT embedding_blob FROM vector_chunks WHERE chunk_id = 503"
            ).fetchone()[0]
            store._conn.execute(
                "INSERT INTO vec_chunks_index (chunk_id, acl_partition, embedding) VALUES (?, ?, ?)",
                (999, "10:999", embedding),
            )
            store._conn.commit()
            store.close()

            reopened = SqliteVecVectorStore(
                db_path,
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                self.assertEqual([entry[0] for entry in self._index_entries(reopened)], [503])
            finally:
                reopened.close()

    def test_upsert_exception_rolls_back_authoritative_and_vec_records(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "rollback.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                store.upsert_chunks(
                    [self._record(601, 1, self._unit_vec(0), content="original")]
                )
                original_index = self._index_entries(store)
                replacement = self._record(
                    601,
                    1,
                    self._unit_vec(1),
                    content="replacement",
                )

                original_upsert_index = store._upsert_vector_index_record

                def mutate_then_fail(rec: VectorChunkRecord, embedding: bytes) -> None:
                    original_upsert_index(rec, embedding)
                    raise sqlite3.OperationalError("synthetic failure after vec0 mutation")

                with patch.object(store, "_upsert_vector_index_record", side_effect=mutate_then_fail):
                    with self.assertRaisesRegex(sqlite3.OperationalError, "synthetic"):
                        store.upsert_chunks([replacement])

                row = store._conn.execute(
                    "SELECT content FROM vector_chunks WHERE chunk_id = 601"
                ).fetchone()
                self.assertEqual(row["content"], "original")
                self.assertEqual(self._index_entries(store), original_index)
                self._assert_index_matches_source(store)
            finally:
                store.close()

    def test_strict_knn_error_fails_without_python_fallback(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "knn-failure.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                store.upsert_chunks([self._record(701, 1, self._unit_vec(0))])
                with patch.object(
                    store,
                    "_run_knn",
                    side_effect=sqlite3.OperationalError("synthetic KNN failure"),
                ), patch.object(store, "_python_fallback_search") as fallback:
                    with self.assertRaisesRegex(RuntimeError, "KNN retrieval failed"):
                        store.search_authorized(10, self._unit_vec(0), [1])
                    fallback.assert_not_called()
            finally:
                store.close()

    def test_index_inconsistency_fails_closed_without_python_fallback(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "inconsistent.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                store.upsert_chunks([self._record(801, 1, self._unit_vec(0))])
                store._conn.execute("DELETE FROM vec_chunks_index WHERE chunk_id = 801")
                store._conn.commit()
                with patch.object(store, "_python_fallback_search") as fallback:
                    with self.assertRaisesRegex(RuntimeError, "inconsistent"):
                        store.search_authorized(10, self._unit_vec(0), [1])
                    fallback.assert_not_called()
            finally:
                store.close()

    def test_same_count_embedding_mismatch_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "same-count-embedding-mismatch.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                store.upsert_chunks(
                    [
                        self._record(810, 1, self._unit_vec(1)),
                        self._record(811, 1, self._unit_vec(2)),
                    ]
                )
                replacement_embedding = store._conn.execute(
                    "SELECT embedding_blob FROM vector_chunks WHERE chunk_id = 811"
                ).fetchone()[0]
                store._conn.execute(
                    "UPDATE vec_chunks_index SET embedding = ? WHERE chunk_id = 810",
                    (replacement_embedding,),
                )
                store._conn.commit()
                self.assertEqual(
                    store._conn.execute(
                        "SELECT COUNT(*) FROM vec_chunks_index WHERE acl_partition = '10:1'"
                    ).fetchone()[0],
                    2,
                )

                with patch.object(store, "_python_fallback_search") as fallback:
                    with self.assertRaisesRegex(RuntimeError, "contents do not match"):
                        store.search_authorized(10, self._unit_vec(0), [1], top_k=2)
                    fallback.assert_not_called()
            finally:
                store.close()

    def test_same_count_partition_mismatch_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            store = SqliteVecVectorStore(
                Path(tmpdir) / "same-count-partition-mismatch.sqlite",
                dimensions=1024,
                require_sqlite_vec=True,
            )
            try:
                store.upsert_chunks(
                    [
                        self._record(820, 1, self._unit_vec(0)),
                        self._record(821, 2, self._unit_vec(1)),
                    ]
                )
                entries = self._index_entries(store)
                store._conn.execute("DELETE FROM vec_chunks_index WHERE chunk_id IN (820, 821)")
                store._conn.executemany(
                    """
                    INSERT INTO vec_chunks_index (chunk_id, acl_partition, embedding)
                    VALUES (?, ?, ?)
                    """,
                    [
                        (chunk_id, "10:2" if chunk_id == 820 else "10:1", embedding)
                        for chunk_id, _, embedding in entries
                    ],
                )
                store._conn.commit()

                with self.assertRaisesRegex(RuntimeError, "contents do not match"):
                    store.search_authorized(10, self._unit_vec(0), [1, 2], top_k=1)
            finally:
                store.close()

    def test_non_strict_missing_extension_uses_labeled_python_fallback(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir, patch.dict(sys.modules, {"sqlite_vec": None}):
            store = SqliteVecVectorStore(
                Path(tmpdir) / "fallback.sqlite",
                dimensions=1024,
                require_sqlite_vec=False,
            )
            try:
                store.upsert_chunks([self._record(901, 1, self._unit_vec(0))])
                hits = store.search_authorized(10, self._unit_vec(0), [1])
                self.assertEqual([hit["chunkId"] for hit in hits], [901])
                self.assertEqual(store.get_stats()["retrieval_engine"], "python-cosine-fallback")
                self.assertFalse(store.sqlite_vec_loaded)
            finally:
                store.close()

    def test_strict_missing_extension_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir, patch.dict(sys.modules, {"sqlite_vec": None}):
            with self.assertRaisesRegex(RuntimeError, "required but unavailable"):
                SqliteVecVectorStore(
                    Path(tmpdir) / "strict-missing.sqlite",
                    dimensions=1024,
                    require_sqlite_vec=True,
                )

    def test_require_sqlite_vec_fails_closed_and_env_loader_works(self) -> None:
        # PR #10 / Codex P2: REQUIRE_SQLITE_VEC defaults to True (fail-closed) when unset
        self.assertTrue(is_sqlite_vec_required({}))
        self.assertTrue(is_sqlite_vec_required({"REQUIRE_SQLITE_VEC": "true"}))
        self.assertFalse(is_sqlite_vec_required({"REQUIRE_SQLITE_VEC": "false"}))

        with tempfile.TemporaryDirectory() as tmpdir:
            env_file = Path(tmpdir) / ".env"
            env_file.write_text(
                "# comment\nREQUIRE_SQLITE_VEC=true\nVECTOR_DB_PATH=\"custom/vec.sqlite\"\n",
                encoding="utf-8",
            )
            env_map: dict[str, str] = {"VECTOR_DB_PATH": "already/exported.sqlite"}
            loaded = load_dotenv_if_present(env_path=env_file, environ=env_map)
            self.assertEqual(loaded, env_file)
            self.assertEqual(env_map["REQUIRE_SQLITE_VEC"], "true")
            # Explicit exported env var must not be overwritten by .env
            self.assertEqual(env_map["VECTOR_DB_PATH"], "already/exported.sqlite")

            # Verify fail-closed behavior when sqlite_vec is unavailable
            try:
                import sqlite_vec  # type: ignore[import-not-found]  # noqa: F401
                has_sqlite_vec = True
            except Exception:
                has_sqlite_vec = False

            if not has_sqlite_vec:
                with self.assertRaises(RuntimeError):
                    SqliteVecVectorStore(
                        db_path=Path(tmpdir) / "strict.sqlite",
                        dimensions=1024,
                        require_sqlite_vec=True,
                    )
            else:
                strict_store = SqliteVecVectorStore(
                    db_path=Path(tmpdir) / "strict.sqlite",
                    dimensions=1024,
                    require_sqlite_vec=True,
                )
                try:
                    self.assertTrue(strict_store.sqlite_vec_loaded)
                    self.assertEqual(strict_store.get_stats()["store_type"], "sqlite-vec")
                finally:
                    strict_store.close()


class TestOcr36001HybridOcrHelpers(unittest.TestCase):
    def test_profile_and_signature_selection(self) -> None:
        profile = get_ocr_engine_profile()
        self.assertEqual(profile["version"], OCR_VERSION)
        self.assertEqual(profile["version"], "5.4.0")

        code, reason = _select_signature_code(
            [
                ("۴۷۹۰۶", 88.0),
                ("47906", 81.0),
            ]
        )
        self.assertEqual(code, "47906")
        self.assertEqual(reason, "consensus")

        single_code, single_reason = _select_signature_code([("91234", 91.0)])
        self.assertEqual(single_code, "91234")
        self.assertEqual(single_reason, "single_high_confidence")

    def test_raw_file_sha256(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            sample = Path(tmpdir) / "sample.bin"
            payload = b"synthetic-persian-pdf-bytes-\xd8\xb3\xd9\x84\xd8\xa7\xd9\x85"
            sample.write_bytes(payload)
            expected = hashlib.sha256(payload).hexdigest()
            self.assertEqual(compute_file_sha256(sample), expected)


if __name__ == "__main__":
    unittest.main()
