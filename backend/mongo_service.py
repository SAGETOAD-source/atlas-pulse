"""PyMongo data-access wrapper for Atlas Pulse (never touches bms)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import bson
from bson import ObjectId
from pymongo import MongoClient

from backend.config_loader import load_mongo_uri

SYSTEM_DBS = frozenset({"admin", "local", "config"})
TARGET_DB = "udb_assignment"
READINGS_COLLECTION = "readings"
STORAGE_STATUS_COLLECTION = "storage_status"


class MongoService:
    """Encapsulates all Atlas reads, storage_status upserts, and readings-only drop."""

    def __init__(self, uri: str | None = None) -> None:
        self._uri = uri
        self._client: MongoClient | None = None

    def _get_client(self) -> MongoClient:
        if self._client is None:
            resolved_uri = self._uri or load_mongo_uri()
            self._client = MongoClient(
                resolved_uri,
                serverSelectionTimeoutMS=5000,
                connectTimeoutMS=5000,
                socketTimeoutMS=8000,
            )
        return self._client

    def close(self) -> None:
        if self._client is not None:
            self._client.close()
            self._client = None

    def ping(self) -> bool:
        self._get_client().admin.command("ping")
        return True

    def estimated_count(self) -> int:
        col = self._get_client()[TARGET_DB][READINGS_COLLECTION]
        return int(col.estimated_document_count())

    def sample_doc_size(self) -> int:
        col = self._get_client()[TARGET_DB][READINGS_COLLECTION]
        sample = col.find_one() or {"payload": "x" * 600}
        return len(bson.encode(sample))

    def pull_recent(self, last_id: Any = None, limit: int = 80) -> tuple[list[dict[str, Any]], Any]:
        col = self._get_client()[TARGET_DB][READINGS_COLLECTION]
        if last_id is not None:
            query = {"_id": {"$gt": last_id}}
            cursor = col.find(query, {"payload": 0}).sort("_id", 1).limit(limit)
            docs = list(cursor)
            next_id = docs[-1]["_id"] if docs else last_id
        else:
            cursor = col.find({}, {"payload": 0}).sort("_id", -1).limit(min(limit, 40))
            docs = list(reversed(list(cursor)))
            next_id = docs[-1]["_id"] if docs else None

        formatted = []
        for d in docs:
            ts = d.get("time")
            if isinstance(ts, datetime):
                if ts.tzinfo is None:
                    ts = ts.replace(tzinfo=timezone.utc)
                time_iso = ts.isoformat()
            else:
                time_iso = str(ts or "")

            formatted.append(
                {
                    "id": str(d.get("_id", "")),
                    "instance": int(d.get("instance", 0)),
                    "temperature": float(d.get("temperature", 0.0)),
                    "humidity": float(d.get("humidity", 0.0)),
                    "pressure": float(d.get("pressure", 0.0)),
                    "time": time_iso,
                }
            )
        return formatted, next_id

    def compute_storage_bytes(self) -> int:
        client = self._get_client()
        total = 0
        for name in client.list_database_names():
            if name not in SYSTEM_DBS:
                stats = client[name].command("dbStats")
                total += int(stats.get("dataSize", 0)) + int(stats.get("indexSize", 0))
        return total

    def upsert_storage_status(self, used_mb: float, left_mb: float) -> None:
        col = self._get_client()[TARGET_DB][STORAGE_STATUS_COLLECTION]
        col.replace_one(
            {"_id": "storage"},
            {"used_mb": round(used_mb, 2), "left_mb": round(left_mb, 2)},
            upsert=True,
        )

    def drop_readings_only(self) -> int:
        """Drop ONLY udb_assignment.readings. Never touches bms or any other collection."""
        db = self._get_client()[TARGET_DB]
        col = db[READINGS_COLLECTION]
        assert db.name == "udb_assignment" and col.name == "readings"
        pre_count = int(col.estimated_document_count())
        col.drop()
        return pre_count


def parse_object_id(raw: str | None) -> ObjectId | None:
    if not raw:
        return None
    try:
        return ObjectId(raw)
    except Exception:
        return None
