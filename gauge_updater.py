import time
from pymongo import MongoClient
from config import MONGO_URI

client = MongoClient(MONGO_URI)

while True:
    used = 0
    for name in client.list_database_names():
        if name not in ("admin", "local", "config"):
            s = client[name].command("dbStats")
            used += s["dataSize"] + s["indexSize"]
    used_mb = round(used / 1024**2, 2)
    left_mb = round(512 - used_mb, 2)
    client.udb_assignment.storage_status.replace_one(
        {"_id": "storage"},
        {"used_mb": used_mb, "left_mb": left_mb},
        upsert=True)
    print(f"Used: {used_mb} MB | Left: {left_mb} MB")
    time.sleep(10)