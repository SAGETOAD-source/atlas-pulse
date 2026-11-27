"""Child process manager for generator.py workers (no duplicates, kill-on-exit, external detection)."""

from __future__ import annotations

import os
import subprocess
import sys
import threading
from pathlib import Path
from typing import Literal

import psutil

PROJECT_ROOT = Path(__file__).resolve().parent.parent
GENERATOR_PATH = PROJECT_ROOT / "generator.py"
TRACKED_SCRIPTS = ("generator.py", "puller.py", "gauge_updater.py", "launcher.py", "pipeline.py")
EXTERNAL_CONFLICT_SCRIPTS = frozenset({"generator.py", "launcher.py", "pipeline.py"})


class ExternalGeneratorConflictError(RuntimeError):
    """Raised when generator.py workers started outside this backend are running."""

    def __init__(self, details: list[str] | list[int]) -> None:
        self.details = [str(d) for d in details]
        joined = ", ".join(self.details)
        super().__init__(
            f"External worker processes detected ({joined}). "
            "Stop them manually before starting or resetting; backend will never kill external processes."
        )


class ProcessManager:
    """Owns 1..20 managed generator.py subprocesses with strict duplicate and exit safety."""

    def __init__(self, project_root: Path = PROJECT_ROOT) -> None:
        self._root = project_root
        self._lock = threading.RLock()
        self._managed: dict[int, subprocess.Popen[bytes]] = {}
        self._target_instances = 20

    @property
    def target_instances(self) -> int:
        with self._lock:
            return self._target_instances

    def reconcile_managed(self) -> tuple[list[int], list[int]]:
        """Drop finished processes from tracking and return (alive_pids, newly_exited_pids)."""
        with self._lock:
            alive: list[int] = []
            exited: list[int] = []
            for pid, proc in list(self._managed.items()):
                if proc.poll() is None:
                    alive.append(pid)
                else:
                    exited.append(pid)
                    self._managed.pop(pid, None)
            return sorted(alive), sorted(exited)

    def scan_processes(self) -> tuple[list[dict], list[int], list[str]]:
        """Inspect running Python scripts via psutil; never kills external processes."""
        with self._lock:
            managed_pids = set(self._managed.keys())

        rows: list[dict] = []
        external_gen_pids: list[int] = []
        external_warnings: list[str] = []

        for proc in psutil.process_iter(["pid", "cmdline", "memory_info"]):
            try:
                cmdline = proc.info.get("cmdline") or []
                names = [os.path.basename(arg) for arg in cmdline]
                matched = next((s for s in TRACKED_SCRIPTS if s in names), None)
                if not matched:
                    continue
                pid = int(proc.info["pid"])
                mem_info = proc.info.get("memory_info")
                mem_mb = round(mem_info.rss / (1024**2), 2) if mem_info else 0.0
                origin: Literal["managed", "external"] = "managed" if pid in managed_pids else "external"
                rows.append(
                    {
                        "pid": pid,
                        "script": matched,
                        "memory_mb": mem_mb,
                        "est_upload_kbps": None,
                        "origin": origin,
                    }
                )
                if origin == "external" and matched in EXTERNAL_CONFLICT_SCRIPTS:
                    if matched == "generator.py":
                        external_gen_pids.append(pid)
                    external_warnings.append(f"{matched} (PID {pid})")
                elif origin == "external" and matched == "gauge_updater.py":
                    external_warnings.append(f"gauge_updater.py (PID {pid})")
            except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                continue

        rows.sort(key=lambda r: (0 if r["origin"] == "managed" else 1, r["script"], r["pid"]))
        return rows, sorted(external_gen_pids), external_warnings

    def _spawn_one(self) -> int:
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        proc = subprocess.Popen(
            [sys.executable, str(self._root / "generator.py")],
            cwd=str(self._root),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=creationflags,
        )
        self._managed[proc.pid] = proc
        return proc.pid

    def _terminate_pid(self, pid: int, proc: subprocess.Popen[bytes] | None) -> None:
        try:
            parent = psutil.Process(pid)
            children = parent.children(recursive=True)
            for child in children:
                try:
                    child.terminate()
                except psutil.Error:
                    pass
            parent.terminate()
            _, alive = psutil.wait_procs([parent, *children], timeout=2.0)
            for p in alive:
                try:
                    p.kill()
                except psutil.Error:
                    pass
        except psutil.NoSuchProcess:
            pass
        if proc is not None and proc.poll() is None:
            try:
                proc.terminate()
                proc.wait(timeout=1.5)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass

    def start(self, instances: int) -> list[int]:
        if not 1 <= instances <= 20:
            raise ValueError("instances must be between 1 and 20.")
        with self._lock:
            self.reconcile_managed()
            _, external_gen_pids, external_notes = self.scan_processes()
            if external_gen_pids or any("launcher.py" in n or "pipeline.py" in n for n in external_notes):
                raise ExternalGeneratorConflictError(external_notes or external_gen_pids)

            self._target_instances = instances
            current = len(self._managed)
            if current < instances:
                for _ in range(instances - current):
                    self._spawn_one()
            elif current > instances:
                self.scale(instances)
            return sorted(self._managed.keys())

    def scale(self, instances: int) -> list[int]:
        if not 1 <= instances <= 20:
            raise ValueError("instances must be between 1 and 20.")
        with self._lock:
            alive, _ = self.reconcile_managed()
            self._target_instances = instances
            if not alive:
                return []

            _, external_gen_pids, _ = self.scan_processes()
            if external_gen_pids and len(alive) < instances:
                raise ExternalGeneratorConflictError(external_gen_pids)

            if len(alive) < instances:
                for _ in range(instances - len(alive)):
                    self._spawn_one()
            elif len(alive) > instances:
                to_stop = alive[instances:]
                for pid in to_stop:
                    proc = self._managed.pop(pid, None)
                    self._terminate_pid(pid, proc)
            return sorted(self._managed.keys())

    def stop_managed(self) -> int:
        with self._lock:
            items = list(self._managed.items())
            self._managed.clear()
        for pid, proc in items:
            self._terminate_pid(pid, proc)
        return len(items)

    def shutdown_all(self) -> int:
        """Called on FastAPI exit / signals to kill all backend-spawned children."""
        return self.stop_managed()
