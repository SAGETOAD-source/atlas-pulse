"""Pydantic schemas for Atlas Pulse REST and WebSocket contracts."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class StartRequest(BaseModel):
    instances: int = Field(default=20, ge=1, le=20)


class ScaleRequest(BaseModel):
    instances: int = Field(ge=1, le=20)


class ResetRequest(BaseModel):
    confirm: str = Field(min_length=1, max_length=32)


class ProcessInfo(BaseModel):
    pid: int
    script: str
    memory_mb: float
    est_upload_kbps: float | None = None
    origin: Literal["managed", "external"]


class ReadingDoc(BaseModel):
    id: str
    instance: int
    temperature: float
    humidity: float
    pressure: float
    time: str


class StorageSnapshot(BaseModel):
    used_bytes: int = 0
    used_mb: float = 0.0
    left_mb: float = 512.0
    limit_mb: float = 512.0
    percent: float = 0.0
    cutoff_percent: float = 90.0
    cutoff_triggered: bool = False
    updated_at: str | None = None


class HistorySeries(BaseModel):
    labels: list[str]
    inserts_per_sec: list[float]
    script_memory_mb: list[float]
    upload_kbps: list[float]
    download_kbps: list[float]


class TelemetryPayload(BaseModel):
    timestamp: str
    atlas_connected: bool
    running: bool
    target_instances: int
    active_generators: int
    stop_reason: str | None = None
    last_error: str | None = None
    doc_count: int
    inserts_per_sec: float
    script_memory_mb: float
    upload_kbps: float
    download_kbps: float
    est_upload_per_gen_kbps: float
    processes: list[ProcessInfo]
    external_generators: list[int]
    external_warning: str | None = None
    recent_docs: list[ReadingDoc]
    distinct_pids: list[int]
    history: HistorySeries


class StateSnapshot(BaseModel):
    mode: Literal["local"] = "local"
    telemetry: TelemetryPayload
    storage: StorageSnapshot


class HealthResponse(BaseModel):
    mode: Literal["local"] = "local"
    atlas_connected: bool
    running: bool
    active_generators: int
    external_generators: list[int]
    cutoff_triggered: bool
    last_error: str | None = None


class ActionResponse(BaseModel):
    ok: bool
    running: bool
    target_instances: int
    active_generators: int
    message: str


class ResetResponse(BaseModel):
    ok: bool
    deleted_estimated_count: int
    dropped_collection: str
    storage: StorageSnapshot
    message: str
