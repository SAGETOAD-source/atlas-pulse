"""FastAPI application entrypoint for Atlas Pulse (binds 127.0.0.1, serves /api/*, /ws, and /web)."""

from __future__ import annotations

import asyncio
import atexit
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect, status
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.collector import TelemetryCollector
from backend.config_loader import sanitize_error
from backend.models import (
    ActionResponse,
    HealthResponse,
    ResetRequest,
    ResetResponse,
    ScaleRequest,
    StartRequest,
    StateSnapshot,
)
from backend.mongo_service import MongoService
from backend.process_manager import ExternalGeneratorConflictError, ProcessManager
from backend.security import (
    SecurityHeadersMiddleware,
    verify_post_host_and_origin,
    verify_ws_host_and_origin,
)

PROJECT_ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = PROJECT_ROOT / "web"


def create_app(
    mongo_service: MongoService | None = None,
    process_manager: ProcessManager | None = None,
    start_collector: bool = True,
) -> FastAPI:
    mongo = mongo_service or MongoService()
    pm = process_manager or ProcessManager(PROJECT_ROOT)
    collector = TelemetryCollector(mongo=mongo, process_manager=pm)

    def _cleanup_children() -> None:
        pm.shutdown_all()
        mongo.close()

    atexit.register(_cleanup_children)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if start_collector:
            collector.start()
        try:
            yield
        finally:
            await collector.stop()
            pm.shutdown_all()
            mongo.close()

    app = FastAPI(title="Atlas Pulse API", version="1.0.0", lifespan=lifespan)
    app.state.mongo = mongo
    app.state.process_manager = pm
    app.state.collector = collector
    app.add_middleware(SecurityHeadersMiddleware)

    @app.exception_handler(Exception)
    async def sanitized_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": f"Internal server error: {sanitize_error(exc)}"},
        )

    @app.get("/api/health")
    def get_health() -> HealthResponse:
        try:
            connected = mongo.ping()
            err = collector.last_error
        except Exception as exc:
            connected = False
            err = f"Atlas connection failed: {sanitize_error(exc)}"
        alive, _ = pm.reconcile_managed()
        _, ext_pids, _ = pm.scan_processes()
        return HealthResponse(
            atlas_connected=connected,
            running=len(alive) > 0,
            active_generators=len(alive),
            external_generators=ext_pids,
            cutoff_triggered=collector.storage.cutoff_triggered,
            last_error=err,
        )

    @app.get("/api/state")
    def get_state() -> StateSnapshot:
        return collector.snapshot()

    @app.post("/api/generators/start", dependencies=[Depends(verify_post_host_and_origin)])
    async def start_generators(body: StartRequest) -> ActionResponse:
        try:
            storage = await collector.refresh_storage_once()
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Cannot verify Atlas storage before start: {sanitize_error(exc)}",
            ) from exc

        if storage.cutoff_triggered:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Start blocked: Atlas storage is at {storage.percent:.1f}% "
                    f"({storage.used_mb:.2f} / 512 MB, 90% cutoff)."
                ),
            )

        try:
            pids = await asyncio.to_thread(pm.start, body.instances)
        except ExternalGeneratorConflictError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc

        collector.stop_reason = None
        await collector.emit_event("started", f"Started {len(pids)} managed generator.py workers.")
        await collector.sample_once(force_storage=False)
        return ActionResponse(
            ok=True,
            running=len(pids) > 0,
            target_instances=pm.target_instances,
            active_generators=len(pids),
            message=f"Running {len(pids)} managed generator.py instance(s).",
        )

    @app.post("/api/generators/scale", dependencies=[Depends(verify_post_host_and_origin)])
    async def scale_generators(body: ScaleRequest) -> ActionResponse:
        alive, _ = pm.reconcile_managed()
        if len(alive) < body.instances and collector.storage.cutoff_triggered:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Scale-up blocked: cluster storage reached the 90% safety cutoff.",
            )
        try:
            pids = await asyncio.to_thread(pm.scale, body.instances)
        except ExternalGeneratorConflictError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc

        await collector.emit_event("scaled", f"Target workers set to {body.instances} ({len(pids)} active).")
        await collector.sample_once(force_storage=False)
        return ActionResponse(
            ok=True,
            running=len(pids) > 0,
            target_instances=pm.target_instances,
            active_generators=len(pids),
            message=f"Scaled target to {body.instances} ({len(pids)} active).",
        )

    @app.post("/api/generators/stop", dependencies=[Depends(verify_post_host_and_origin)])
    async def stop_generators() -> ActionResponse:
        stopped = await asyncio.to_thread(pm.stop_managed)
        collector.stop_reason = "Stopped manually by operator."
        await collector.emit_event("stopped", f"Stopped {stopped} managed generator.py worker(s).")
        await collector.sample_once(force_storage=False)
        return ActionResponse(
            ok=True,
            running=False,
            target_instances=pm.target_instances,
            active_generators=0,
            message=f"Stopped {stopped} managed worker(s).",
        )

    @app.post("/api/reset", dependencies=[Depends(verify_post_host_and_origin)])
    async def reset_readings(body: ResetRequest) -> ResetResponse:
        if body.confirm != "DELETE":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Confirmation failed: type exact DELETE to erase udb_assignment.readings.",
            )

        _, ext_gen_pids, ext_notes = pm.scan_processes()
        if ext_gen_pids or any("launcher.py" in n or "pipeline.py" in n for n in ext_notes):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "Reset blocked: external generator.py/launcher.py/pipeline.py processes are running "
                    f"({', '.join(ext_notes)}). Stop them manually first."
                ),
            )

        await asyncio.to_thread(pm.stop_managed)
        try:
            deleted_est = await asyncio.to_thread(mongo.drop_readings_only)
            collector.reset_feed_cache()
            collector.stop_reason = None
            storage = await collector.refresh_storage_once()
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Reset failed: {sanitize_error(exc)}",
            ) from exc

        msg = f"Dropped udb_assignment.readings (~{deleted_est} docs); bms untouched."
        await collector.emit_event("reset_complete", msg, {"storage": storage.model_dump()})
        await collector.sample_once(force_storage=False)
        return ResetResponse(
            ok=True,
            deleted_estimated_count=deleted_est,
            dropped_collection="udb_assignment.readings",
            storage=storage,
            message=msg,
        )

    @app.websocket("/ws")
    async def websocket_endpoint(websocket: WebSocket) -> None:
        if not verify_ws_host_and_origin(websocket):
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        await websocket.accept()
        await collector.register_ws(websocket)
        try:
            while True:
                # Keep socket open and ignore unexpected client payloads safely
                await websocket.receive_text()
        except WebSocketDisconnect:
            pass
        finally:
            collector.unregister_ws(websocket)

    if WEB_DIR.is_dir():
        app.mount("/", StaticFiles(directory=str(WEB_DIR), html=True), name="web")

    return app


app = create_app()
