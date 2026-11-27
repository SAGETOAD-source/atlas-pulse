"""Mocked unit and API tests for Atlas Pulse FastAPI backend (zero real Atlas writes)."""

from __future__ import annotations

import asyncio
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import psutil
import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.config_loader import sanitize_error
from backend.mongo_service import SYSTEM_DBS, MongoService
from backend.process_manager import ProcessManager

LOCAL_BASE_URL = "http://127.0.0.1:8000"
LOCAL_ORIGIN = {"Origin": "http://127.0.0.1:8000"}


class FakeCollection:
    def __init__(self, name: str, docs: list[dict[str, Any]] | None = None) -> None:
        self.name = name
        self.docs = list(docs or [])
        self.dropped = False
        self.last_replace: tuple[dict[str, Any], dict[str, Any], bool] | None = None

    def estimated_document_count(self) -> int:
        return len(self.docs)

    def find_one(self) -> dict[str, Any] | None:
        return self.docs[0] if self.docs else None

    def find(self, query: dict[str, Any], projection: dict[str, int] | None = None):
        class _Cursor:
            def __init__(self, rows: list[dict[str, Any]]) -> None:
                self._rows = list(rows)

            def sort(self, field: str, direction: int):
                self._rows.sort(key=lambda r: r.get(field, 0), reverse=(direction < 0))
                return self

            def limit(self, n: int):
                self._rows = self._rows[:n]
                return self

            def __iter__(self):
                return iter(self._rows)

        rows = self.docs
        if "_id" in query and "$gt" in query["_id"]:
            gt = query["_id"]["$gt"]
            rows = [d for d in rows if d["_id"] > gt]
        return _Cursor(rows)

    def replace_one(self, flt: dict[str, Any], doc: dict[str, Any], upsert: bool = False) -> None:
        self.last_replace = (flt, doc, upsert)

    def drop(self) -> None:
        self.dropped = True
        self.docs.clear()


class FakeDatabase:
    def __init__(self, name: str, stats: dict[str, int], collections: dict[str, FakeCollection]) -> None:
        self.name = name
        self._stats = stats
        self._collections = collections

    def __getitem__(self, item: str) -> FakeCollection:
        return self._collections[item]

    def command(self, cmd: str) -> dict[str, int]:
        assert cmd == "dbStats"
        return self._stats


class FakeMongoClient:
    def __init__(self) -> None:
        self.admin_pings = 0
        self.closed = False
        self.dbs: dict[str, FakeDatabase] = {
            "admin": FakeDatabase("admin", {"dataSize": 10_000_000, "indexSize": 5_000_000}, {}),
            "local": FakeDatabase("local", {"dataSize": 20_000_000, "indexSize": 5_000_000}, {}),
            "config": FakeDatabase("config", {"dataSize": 15_000_000, "indexSize": 5_000_000}, {}),
            "udb_assignment": FakeDatabase(
                "udb_assignment",
                {"dataSize": 120 * 1024 * 1024, "indexSize": 8 * 1024 * 1024},
                {
                    "readings": FakeCollection(
                        "readings",
                        [{"_id": 1, "instance": 101, "temperature": 25.0, "humidity": 50.0, "pressure": 1000.0, "payload": "x" * 500}],
                    ),
                    "storage_status": FakeCollection("storage_status"),
                },
            ),
            "bms": FakeDatabase(
                "bms",
                {"dataSize": 10 * 1024 * 1024, "indexSize": 2 * 1024 * 1024},
                {"users": FakeCollection("users", [{"_id": 1, "name": "keep"}])},
            ),
        }

        class _Admin:
            def __init__(self, outer: FakeMongoClient) -> None:
                self._outer = outer

            def command(self, cmd: str) -> dict[str, int]:
                assert cmd == "ping"
                self._outer.admin_pings += 1
                return {"ok": 1}

        self.admin = _Admin(self)

    def list_database_names(self) -> list[str]:
        return list(self.dbs.keys())

    def __getitem__(self, name: str) -> FakeDatabase:
        return self.dbs[name]

    def close(self) -> None:
        self.closed = True


class MockMongoService:
    """In-memory stand-in for MongoService (zero network / zero real Atlas calls)."""

    def __init__(self) -> None:
        self.ping_error: Exception | None = None
        self.storage_bytes: int = 128 * 1024 * 1024
        self.doc_size_bytes: int = 680
        self.storage_status_upserts: list[tuple[float, float]] = []
        self.drop_calls: int = 0
        self.bms_touched: bool = False
        self.docs: list[dict[str, Any]] = [
            {
                "id": "000000000000000000000001",
                "instance": 1001,
                "temperature": 24.5,
                "humidity": 52.1,
                "pressure": 1004.2,
                "time": datetime.now(timezone.utc).isoformat(),
            },
            {
                "id": "000000000000000000000002",
                "instance": 1002,
                "temperature": 27.3,
                "humidity": 61.0,
                "pressure": 998.4,
                "time": datetime.now(timezone.utc).isoformat(),
            },
        ]

    def add_readings(self, count: int, instance: int = 1001) -> None:
        start = len(self.docs) + 1
        for i in range(start, start + count):
            self.docs.append(
                {
                    "id": f"{i:024x}",
                    "instance": instance,
                    "temperature": 26.0 + (i % 9),
                    "humidity": 55.0 + (i % 12),
                    "pressure": 1000.0 + (i % 15),
                    "time": datetime.now(timezone.utc).isoformat(),
                }
            )

    def close(self) -> None:
        return None

    def ping(self) -> bool:
        if self.ping_error is not None:
            raise self.ping_error
        return True

    def estimated_count(self) -> int:
        return len(self.docs)

    def sample_doc_size(self) -> int:
        return self.doc_size_bytes

    def pull_recent(self, last_id: Any = None, limit: int = 80) -> tuple[list[dict[str, Any]], Any]:
        if last_id is None:
            sliced = self.docs[-min(limit, 40) :]
            return list(sliced), (sliced[-1]["id"] if sliced else None)
        newer = [d for d in self.docs if d["id"] > str(last_id)][:limit]
        next_id = newer[-1]["id"] if newer else last_id
        return newer, next_id

    def compute_storage_bytes(self) -> int:
        return self.storage_bytes

    def upsert_storage_status(self, used_mb: float, left_mb: float) -> None:
        self.storage_status_upserts.append((used_mb, left_mb))

    def drop_readings_only(self) -> int:
        self.drop_calls += 1
        count = len(self.docs)
        self.docs.clear()
        return count


class MockProcessManager:
    """In-memory ProcessManager supporting simulated managed workers and external conflicts."""

    def __init__(self) -> None:
        self._managed_pids: list[int] = []
        self._next_pid = 41000
        self._target_instances = 20
        self.external_procs: list[dict[str, Any]] = []
        self.killed_external = False
        self.shutdown_calls = 0

    @property
    def target_instances(self) -> int:
        return self._target_instances

    def reconcile_managed(self) -> tuple[list[int], list[int]]:
        return list(self._managed_pids), []

    def scan_processes(self) -> tuple[list[dict[str, Any]], list[int], list[str]]:
        rows: list[dict[str, Any]] = []
        for pid in self._managed_pids:
            rows.append(
                {
                    "pid": pid,
                    "script": "generator.py",
                    "memory_mb": 24.5,
                    "est_upload_kbps": None,
                    "origin": "managed",
                }
            )
        ext_gen_pids: list[int] = []
        ext_notes: list[str] = []
        for ext in self.external_procs:
            rows.append(dict(ext))
            script = ext["script"]
            pid = int(ext["pid"])
            if script in {"generator.py", "launcher.py", "pipeline.py"}:
                if script == "generator.py":
                    ext_gen_pids.append(pid)
                ext_notes.append(f"{script} (PID {pid})")
            elif script == "gauge_updater.py":
                ext_notes.append(f"gauge_updater.py (PID {pid})")
        return rows, sorted(ext_gen_pids), ext_notes

    def start(self, instances: int) -> list[int]:
        _, ext_gen_pids, ext_notes = self.scan_processes()
        if ext_gen_pids or any("launcher.py" in n or "pipeline.py" in n for n in ext_notes):
            from backend.process_manager import ExternalGeneratorConflictError

            raise ExternalGeneratorConflictError(ext_notes or ext_gen_pids)
        self._target_instances = instances
        while len(self._managed_pids) < instances:
            self._managed_pids.append(self._next_pid)
            self._next_pid += 1
        if len(self._managed_pids) > instances:
            self._managed_pids = self._managed_pids[:instances]
        return list(self._managed_pids)

    def scale(self, instances: int) -> list[int]:
        self._target_instances = instances
        if not self._managed_pids:
            return []
        _, ext_gen_pids, _ = self.scan_processes()
        if ext_gen_pids and len(self._managed_pids) < instances:
            from backend.process_manager import ExternalGeneratorConflictError

            raise ExternalGeneratorConflictError(ext_gen_pids)
        while len(self._managed_pids) < instances:
            self._managed_pids.append(self._next_pid)
            self._next_pid += 1
        if len(self._managed_pids) > instances:
            self._managed_pids = self._managed_pids[:instances]
        return list(self._managed_pids)

    def stop_managed(self) -> int:
        count = len(self._managed_pids)
        self._managed_pids.clear()
        return count

    def shutdown_all(self) -> int:
        self.shutdown_calls += 1
        return self.stop_managed()


def test_config_loader_sanitize_error_strips_uri_and_creds() -> None:
    raw = (
        "pymongo.errors.OperationFailure: bad auth for "
        "mongodb+srv://admin_user:TopSecretPass99@cluster0.abcde.mongodb.net/?retryWrites=true "
        "and fallback http://alice:pw123@proxy.local:8080"
    )
    cleaned = sanitize_error(raw)
    assert "TopSecretPass99" not in cleaned
    assert "admin_user" not in cleaned
    assert "cluster0.abcde.mongodb.net" not in cleaned
    assert "pw123" not in cleaned
    assert "[REDACTED_MONGO_URI]" in cleaned
    assert "[REDACTED]" in cleaned


def test_mongo_service_storage_skips_system_dbs_and_drops_only_readings() -> None:
    fake_client = FakeMongoClient()
    svc = MongoService(uri="mongodb://unused-fake")
    svc._client = fake_client  # type: ignore[assignment]

    assert SYSTEM_DBS == frozenset({"admin", "local", "config"})
    used_bytes = svc.compute_storage_bytes()
    expected = (120 + 8 + 10 + 2) * 1024 * 1024
    assert used_bytes == expected

    svc.upsert_storage_status(140.0, 372.0)
    assert fake_client.dbs["udb_assignment"]["storage_status"].last_replace == (
        {"_id": "storage"},
        {"used_mb": 140.0, "left_mb": 372.0},
        True,
    )

    pre_count = svc.drop_readings_only()
    assert pre_count == 1
    assert fake_client.dbs["udb_assignment"]["readings"].dropped is True
    assert fake_client.dbs["udb_assignment"]["storage_status"].dropped is False
    assert fake_client.dbs["bms"]["users"].dropped is False
    assert len(fake_client.dbs["bms"]["users"].docs) == 1


def test_health_state_security_headers_and_sanitized_ping_error() -> None:
    mongo = MockMongoService()
    pm = MockProcessManager()
    app = create_app(mongo_service=mongo, process_manager=pm, start_collector=False)

    with TestClient(app, base_url=LOCAL_BASE_URL) as client:
        res = client.get("/api/health")
        assert res.status_code == 200
        body = res.json()
        assert body["mode"] == "local"
        assert body["atlas_connected"] is True
        assert res.headers["X-Content-Type-Options"] == "nosniff"
        assert res.headers["Referrer-Policy"] == "no-referrer"
        assert "Content-Security-Policy" in res.headers
        assert res.headers["Cache-Control"] == "no-store"

        state = client.get("/api/state")
        assert state.status_code == 200
        assert state.json()["telemetry"]["doc_count"] == 0

        mongo.ping_error = RuntimeError("auth error at mongodb+srv://user:Secret999@cluster.mongodb.net/db")
        err_res = client.get("/api/health")
        assert err_res.status_code == 200
        err_body = err_res.json()
        assert err_body["atlas_connected"] is False
        assert "Secret999" not in (err_body["last_error"] or "")
        assert "cluster.mongodb.net" not in (err_body["last_error"] or "")
        assert "[REDACTED_MONGO_URI]" in (err_body["last_error"] or "")


def test_host_and_origin_enforcement_on_all_post_and_ws() -> None:
    mongo = MockMongoService()
    pm = MockProcessManager()
    app = create_app(mongo_service=mongo, process_manager=pm, start_collector=False)

    post_cases = [
        ("/api/generators/start", {"instances": 2}),
        ("/api/generators/scale", {"instances": 2}),
        ("/api/generators/stop", {}),
        ("/api/reset", {"confirm": "DELETE"}),
    ]

    with TestClient(app, base_url=LOCAL_BASE_URL) as client:
        for path, payload in post_cases:
            r_no_origin = client.post(path, json=payload)
            assert r_no_origin.status_code == 403, f"Expected 403 without Origin on {path}"

            r_evil_origin = client.post(path, json=payload, headers={"Origin": "https://evil.example"})
            assert r_evil_origin.status_code == 403, f"Expected 403 for foreign Origin on {path}"

            r_bad_port = client.post(path, json=payload, headers={"Origin": "http://127.0.0.1:9999"})
            assert r_bad_port.status_code == 403, f"Expected 403 for mismatched port on {path}"

            r_bad_host = client.post(
                path,
                json=payload,
                headers={"Host": "evil.example:8000", "Origin": "http://127.0.0.1:8000"},
            )
            assert r_bad_host.status_code == 403, f"Expected 403 for bad Host on {path}"

        # WebSocket rejects bad origin or bad host with 1008
        with pytest.raises(Exception):
            with client.websocket_connect(
                "/ws", headers={"Host": "127.0.0.1:8000", "Origin": "https://evil.example"}
            ) as ws:
                ws.receive_json()

        with pytest.raises(Exception):
            with client.websocket_connect(
                "/ws", headers={"Host": "evil.example:8000", "Origin": "http://127.0.0.1:8000"}
            ) as ws:
                ws.receive_json()

        # WebSocket accepts matching loopback Host + Origin and emits snapshot frame
        with client.websocket_connect(
            "/ws", headers={"Host": "127.0.0.1:8000", "Origin": "http://127.0.0.1:8000"}
        ) as ws:
            frame = ws.receive_json()
            assert frame["type"] == "snapshot"
            assert frame["data"]["mode"] == "local"


def test_process_manager_real_dummy_no_duplicates_scale_and_cleanup(tmp_path: Path) -> None:
    dummy_gen = tmp_path / "generator.py"
    dummy_gen.write_text("import time\ntime.sleep(30)\n", encoding="utf-8")

    pm = ProcessManager(project_root=tmp_path)
    try:
        pids_first = pm.start(2)
        assert len(pids_first) == 2
        assert all(psutil.pid_exists(pid) for pid in pids_first)

        # Calling start again with same count must NOT spawn duplicate workers
        pids_repeat = pm.start(2)
        assert pids_repeat == pids_first

        # Scaling up adds only the delta while preserving original PIDs
        pids_scaled_up = pm.start(4)
        assert len(pids_scaled_up) == 4
        assert set(pids_first).issubset(set(pids_scaled_up))

        # Scaling down kills excess children cleanly
        pids_scaled_down = pm.scale(1)
        assert len(pids_scaled_down) == 1
        removed = set(pids_scaled_up) - set(pids_scaled_down)
        time.sleep(0.2)
        for pid in removed:
            assert not psutil.pid_exists(pid)
    finally:
        stopped = pm.shutdown_all()
        assert stopped >= 0
        time.sleep(0.2)
        assert pm.reconcile_managed() == ([], [])


def test_external_generator_and_pipeline_warning_and_block() -> None:
    mongo = MockMongoService()
    pm = MockProcessManager()
    pm.external_procs = [
        {"pid": 99101, "script": "pipeline.py", "memory_mb": 19.4, "est_upload_kbps": None, "origin": "external"},
        {"pid": 99102, "script": "generator.py", "memory_mb": 22.8, "est_upload_kbps": None, "origin": "external"},
    ]
    app = create_app(mongo_service=mongo, process_manager=pm, start_collector=False)

    asyncio.run(app.state.collector.sample_once(force_storage=True))

    with TestClient(app, base_url=LOCAL_BASE_URL) as client:
        state = client.get("/api/state").json()["telemetry"]
        assert state["external_generators"] == [99102]
        assert "pipeline.py" in (state["external_warning"] or "")
        assert "generator.py" in (state["external_warning"] or "")

        start_res = client.post("/api/generators/start", json={"instances": 2}, headers=LOCAL_ORIGIN)
        assert start_res.status_code == 409
        assert "never kill" in start_res.json()["detail"].lower()

        reset_res = client.post("/api/reset", json={"confirm": "DELETE"}, headers=LOCAL_ORIGIN)
        assert reset_res.status_code == 409
        assert mongo.drop_calls == 0
        assert len(pm.external_procs) == 2


def test_90_percent_cutoff_autostop_and_start_block() -> None:
    mongo = MockMongoService()
    mongo.storage_bytes = 20 * 1024 * 1024  # Safe at first (~3.9%)
    pm = MockProcessManager()
    app = create_app(mongo_service=mongo, process_manager=pm, start_collector=False)

    with TestClient(app, base_url=LOCAL_BASE_URL) as client:
        r_start = client.post("/api/generators/start", json={"instances": 3}, headers=LOCAL_ORIGIN)
        assert r_start.status_code == 200
        assert r_start.json()["active_generators"] == 3

        # Simulate cluster hitting 470 MB (> 90% of 512 MB = 460.8 MB)
        mongo.storage_bytes = 470 * 1024 * 1024
        storage = asyncio.run(app.state.collector.refresh_storage_once())
        assert storage.cutoff_triggered is True
        assert storage.percent > 90.0
        assert pm.reconcile_managed() == ([], [])
        assert "90%" in (app.state.collector.stop_reason or "")
        assert len(mongo.storage_status_upserts) >= 1

        # Restart blocked until Reset clears storage below 90%
        r_blocked = client.post("/api/generators/start", json={"instances": 2}, headers=LOCAL_ORIGIN)
        assert r_blocked.status_code == 409
        assert "90%" in r_blocked.json()["detail"]


def test_collector_rate_estimated_upload_validation_and_reset_flow() -> None:
    mongo = MockMongoService()
    pm = MockProcessManager()
    app = create_app(mongo_service=mongo, process_manager=pm, start_collector=False)

    with TestClient(app, base_url=LOCAL_BASE_URL) as client:
        # Invalid instance bounds
        assert client.post("/api/generators/start", json={"instances": 0}, headers=LOCAL_ORIGIN).status_code == 422
        assert client.post("/api/generators/start", json={"instances": 21}, headers=LOCAL_ORIGIN).status_code == 422
        assert client.post("/api/generators/scale", json={"instances": 21}, headers=LOCAL_ORIGIN).status_code == 422

        # Start 2 workers, simulate inserts across two samples
        assert client.post("/api/generators/start", json={"instances": 2}, headers=LOCAL_ORIGIN).status_code == 200
        mongo.add_readings(60, instance=2002)
        asyncio.run(app.state.collector.sample_once(force_storage=True))

        snap = client.get("/api/state").json()
        tel = snap["telemetry"]
        assert tel["atlas_connected"] is True
        assert tel["doc_count"] == 62
        assert tel["inserts_per_sec"] > 0
        assert tel["est_upload_per_gen_kbps"] > 0
        assert 2002 in tel["distinct_pids"]
        assert all(p["est_upload_kbps"] is not None for p in tel["processes"])

        # Wrong confirm rejected with 400
        bad_reset = client.post("/api/reset", json={"confirm": "delete"}, headers=LOCAL_ORIGIN)
        assert bad_reset.status_code == 400
        assert mongo.drop_calls == 0

        # Exact DELETE drops readings only and refreshes storage
        ok_reset = client.post("/api/reset", json={"confirm": "DELETE"}, headers=LOCAL_ORIGIN)
        assert ok_reset.status_code == 200
        res_body = ok_reset.json()
        assert res_body["dropped_collection"] == "udb_assignment.readings"
        assert res_body["deleted_estimated_count"] == 62
        assert "bms untouched" in res_body["message"]
        assert mongo.drop_calls == 1
        assert mongo.bms_touched is False
        assert len(mongo.docs) == 0

        # Shutdown cleans up workers
        assert client.post("/api/generators/stop", headers=LOCAL_ORIGIN).status_code == 200
    assert pm.shutdown_calls >= 1
