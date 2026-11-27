import os, random, time
from datetime import datetime, timezone
from pymongo import MongoClient
from config import MONGO_URI

client = MongoClient(MONGO_URI)
db = client["udb_assignment"]
LIMIT = 512 * 1024 * 1024  # free tier

def used_bytes():
    total = 0
    for name in client.list_database_names():
        if name not in ("admin", "local", "config"):
            s = client[name].command("dbStats")
            total += s["dataSize"] + s["indexSize"]
    return total

count = 0
while True:
    if count % 10 == 0 and used_bytes() > 0.9 * LIMIT:
        print("Storage 90% full, stopping.")
        break

    docs = [{
        "instance": os.getpid(),
        "temperature": round(random.uniform(20, 45), 2),
        "humidity": round(random.uniform(30, 90), 2),
        "pressure": round(random.uniform(980, 1030), 2),
        "payload": "x" * 500,
        "time": datetime.now(timezone.utc),
    } for _ in range(random.randint(25, 55))]

    db.readings.insert_many(docs)
    count += 1
    print(f"[{os.getpid()}] inserted {len(docs)}")
    time.sleep(random.uniform(0.25, 1.5))