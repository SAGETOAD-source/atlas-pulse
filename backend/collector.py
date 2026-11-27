"""Background 2s telemetry + 10s storage collector with 90% auto-stop and WebSocket broadcast."""

from __future__ import annotations

import asyncio
from collections import deque
from datetime import datetime, timezone
from typing import Any

import psutil
from fastapi import WebSocket

from backend.config_loader import sanitize_error
from backend.models import (
    HistorySeries,
    ProcessInfo,
    ReadingDoc,
    StateSnapshot,
    StorageSnapshot,
    TelemetryPayload,
)
from backend.mongo_service import MongoService
from backend.process_manager import ProcessManager

FREE_TIER_LIMIT_BYTES = 512 * 1024 * 1024
CUTOFF_RATIO = 0.90
CUTOFF_MB = round((FREE_TIER_LIMIT_BYTES * CUTOFF_RATIO) / (1024**2), 1)


class TelemetryCollector:
    """Samples PC metrics & Atlas counts every 2s, storage every 10s, and broadcasts over /ws."""

    def __init__(
        self,
        mongo: MongoService,
        process_manager: ProcessManager,
        sample_interval: float = 2.0,
        storage_interval: float = 10.0,
    ) -> None:
        self.mongo = mongo
        self.pm = process_manager
        self.sample_interval = sample_interval
        self.storage_interval = storage_interval

        self._clients: set[WebSocket] = set()
        self._task: asyncio.Task[None] | None = None
        self._stop_event = asyncio.Event()
        self._collect_lock = asyncio.Lock()

        # Rolling 60-sample windows matching monitor.py
        self._labels: deque[str] = deque(["0s"] * 60, maxlen=60)
        self._inserts_hist: deque[float] = deque([0.0] * 60, maxlen=60)
        self._memory_hist: deque[float] = deque([0.0] * 60, maxlen=60)
        self._upload_hist: deque[float] = deque([0.0] * 60, maxlen=60)
        self._download_hist: deque[float] = deque([0.0] * 60, maxlen=60)
        self._recent_docs: deque[dict[str, Any]] = deque(maxlen=80)

        self._prev_net = psutil.net_io_counters()
        self._prev_time: float | None = None
        self._prev_doc_count: int | None = None
        self._doc_size_bytes: int = 650
        self._last_doc_id: Any = None
        self._last_storage_at: float = 0.0

        self.atlas_connected: bool = False
        self.last_error: str | None = None
        self.stop_reason: str | None = None
        self.doc_count: int = 0
        self.inserts_per_sec: float = 0.0
        self.script_memory_mb: float = 0.0
        self.upload_kbps: float = 0.0
        self.download_kbps: float = 0.0
        self.est_upload_per_gen_kbps: float = 0.0
        self.processes: list[ProcessInfo] = []
        self.external_generators: list[int] = []
        self.external_warning: str | None = None
        self.storage = StorageSnapshot()

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._stop_event.clear()
            self._task = asyncio.create_task(self._run_loop())

    async def stop(self) -> None:
        self._stop_event.set()
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def register_ws(self, ws: WebSocket) -> None:
        self._clients.add(ws)
        await ws.send_json({"type": "snapshot", "data": self.snapshot().model_dump()})

    def unregister_ws(self, ws: WebSocket) -> None:
        self._clients.discard(ws)

    async def broadcast(self, message: dict[str, Any]) -> None:
        dead: list[WebSocket] = []
        for ws in list(self._clients):
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self._clients.discard(ws)

    async def emit_event(self, kind: str, message: str, extra: dict[str, Any] | None = None) -> None:
        payload = {"kind": kind, "message": message, "timestamp": datetime.now(timezone.utc).isoformat()}
        if extra:
            payload.update(extra)
        await self.broadcast({"type": "event", "data": payload})

    def snapshot(self) -> StateSnapshot:
        managed_alive, _ = self.pm.reconcile_managed()
        distinct_pids = sorted({int(d["instance"]) for d in self._recent_docs if d.get("instance")})
        telemetry = TelemetryPayload(
            timestamp=datetime.now(timezone.utc).isoformat(),
            atlas_connected=self.atlas_connected,
            running=len(managed_alive) > 0,
            target_instances=self.pm.target_instances,
            active_generators=sum(1 for p in self.processes if p.script == "generator.py"),
            stop_reason=self.stop_reason,
            last_error=self.last_error,
            doc_count=self.doc_count,
            inserts_per_sec=round(self.inserts_per_sec, 2),
            script_memory_mb=round(self.script_memory_mb, 2),
            upload_kbps=round(self.upload_kbps, 2),
            download_kbps=round(self.download_kbps, 2),
            est_upload_per_gen_kbps=round(self.est_upload_per_gen_kbps, 2),
            processes=list(self.processes),
            external_generators=list(self.external_generators),
            external_warning=self.external_warning,
            recent_docs=[ReadingDoc(**d) for d in reversed(list(self._recent_docs))],
            distinct_pids=distinct_pids,
            history=HistorySeries(
                labels=list(self._labels),
                inserts_per_sec=list(self._inserts_hist),
                script_memory_mb=list(self._memory_hist),
                upload_kbps=list(self._upload_hist),
                download_kbps=list(self._download_hist),
            ),
        )
        return StateSnapshot(telemetry=telemetry, storage=self.storage)

    async def refresh_storage_once(self) -> StorageSnapshot:
        used_bytes = await asyncio.to_thread(self.mongo.compute_storage_bytes)
        used_mb = round(used_bytes / (1024**2), 2)
        left_mb = round(512.0 - used_mb, 2)
        percent = round((used_bytes / FREE_TIER_LIMIT_BYTES) * 100.0, 2)
        cutoff = used_bytes > CUTOFF_RATIO * FREE_TIER_LIMIT_BYTES

        await asyncio.to_thread(self.mongo.upsert_storage_status, used_mb, left_mb)

        self.storage = StorageSnapshot(
            used_bytes=used_bytes,
            used_mb=used_mb,
            left_mb=left_mb,
            limit_mb=512.0,
            percent=percent,
            cutoff_percent=90.0,
            cutoff_triggered=cutoff,
            updated_at=datetime.now(timezone.utc).isoformat(),
        )

        if cutoff:
            reason = (
                f"Auto-stopped at {percent:.1f}% storage ({used_mb:.2f} / 512 MB; "
                f"90% safety cutoff is {CUTOFF_MB} MB)."
            )
            managed_alive, _ = self.pm.reconcile_managed()
            if managed_alive:
                await asyncio.to_thread(self.pm.stop_managed)
                self.stop_reason = reason
                await self.emit_event("auto_stopped_90pct", reason, {"storage": self.storage.model_dump()})
            elif not self.stop_reason:
                self.stop_reason = reason

        return self.storage

    async def sample_once(self, force_storage: bool = False) -> None:
        async with self._collect_lock:
            now_mono = asyncio.get_running_loop().time()
            dt = max(0.25, now_mono - self._prev_time) if self._prev_time is not None else self.sample_interval
            self._prev_time = now_mono

            managed_alive, newly_exited = self.pm.reconcile_managed()
            raw_rows, ext_gen_pids, ext_notes = self.pm.scan_processes()
            self.external_generators = ext_gen_pids
            if ext_notes:
                self.external_warning = (
                    "External Python script(s) running outside this backend: "
                    + ", ".join(ext_notes)
                    + ". Start and Reset are blocked while external generators run; backend will never terminate them."
                )
            else:
                self.external_warning = None

            net_now = psutil.net_io_counters()
            up_kbps = max(0.0, (net_now.bytes_sent - self._prev_net.bytes_sent) / 1024.0 / dt)
            down_kbps = max(0.0, (net_now.bytes_recv - self._prev_net.bytes_recv) / 1024.0 / dt)
            self._prev_net = net_now

            total_mem_mb = round(sum(r["memory_mb"] for r in raw_rows), 2)

            try:
                doc_count, doc_size, pulled = await asyncio.gather(
                    asyncio.to_thread(self.mongo.estimated_count),
                    asyncio.to_thread(self.mongo.sample_doc_size),
                    asyncio.to_thread(self.mongo.pull_recent, self._last_doc_id, 60),
                )
                self.atlas_connected = True
                self.last_error = None
                self._doc_size_bytes = doc_size
                docs, next_id = pulled
                if next_id is not None:
                    self._last_doc_id = next_id
                for d in docs:
                    self._recent_docs.append(d)

                if self._prev_doc_count is None:
                    rate = 0.0
                else:
                    rate = max(doc_count - self._prev_doc_count, 0) / dt
                self._prev_doc_count = doc_count
                self.doc_count = doc_count
                self.inserts_per_sec = round(rate, 2)
            except Exception as exc:
                self.atlas_connected = False
                self.last_error = f"Atlas read failed: {sanitize_error(exc)}"
                self.inserts_per_sec = 0.0

            gens = sum(1 for r in raw_rows if r["script"] == "generator.py")
            each_est = round((self.inserts_per_sec * self._doc_size_bytes / 1024.0 / gens), 2) if gens else 0.0
            self.est_upload_per_gen_kbps = each_est
            self.script_memory_mb = total_mem_mb
            self.upload_kbps = round(up_kbps, 2)
            self.download_kbps = round(down_kbps, 2)

            self.processes = [
                ProcessInfo(
                    pid=r["pid"],
                    script=r["script"],
                    memory_mb=r["memory_mb"],
                    est_upload_kbps=each_est if r["script"] == "generator.py" else None,
                    origin=r["origin"],
                )
                for r in raw_rows
            ]

            ts_label = datetime.now(timezone.utc).strftime("%H:%M:%S")
            self._labels.append(ts_label)
            self._inserts_hist.append(self.inserts_per_sec)
            self._memory_hist.append(self.script_memory_mb)
            self._upload_hist.append(self.upload_kbps)
            self._download_hist.append(self.download_kbps)

            # Update storage every 10s (or forced on startup/reset)
            if force_storage or (now_mono - self._last_storage_at >= self.storage_interval):
                self._last_storage_at = now_mono
                try:
                    await self.refresh_storage_once()
                    await self.broadcast({"type": "storage", "data": self.storage.model_dump()})
                except Exception as exc:
                    self.atlas_connected = False
                    self.last_error = f"Atlas storage check failed: {sanitize_error(exc)}"

            if newly_exited and not managed_alive and self.storage.cutoff_triggered and not self.stop_reason:
                self.stop_reason = (
                    f"Generators exited at {self.storage.percent:.1f}% storage "
                    f"({self.storage.used_mb:.2f} / 512 MB; 90% cutoff)."
                )

            await self.broadcast({"type": "telemetry", "data": self.snapshot().telemetry.model_dump()})

    def reset_feed_cache(self) -> None:
        self._recent_docs.clear()
        self._last_doc_id = None
        self._prev_doc_count = 0
        self.doc_count = 0
        self.inserts_per_sec = 0.0

    async def _run_loop(self) -> None:
        await self.sample_once(force_storage=True)
        while not self._stop_event.is_set():
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=self.sample_interval)
            except asyncio.TimeoutError:
                await self.sample_once(force_storage=False)
