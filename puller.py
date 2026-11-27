import time
from pymongo import MongoClient
from config import MONGO_URI

client = MongoClient(MONGO_URI)
col = client.udb_assignment.readings

last = col.find_one(sort=[("_id", -1)])
last_id = last["_id"] if last else None
print("Waiting for new data... Ctrl+C to stop")

try:
    while True:
        query = {"_id": {"$gt": last_id}} if last_id else {}
        docs = list(col.find(query, {"payload": 0}).sort("_id", 1).limit(100))
        for d in docs:
            print(d["instance"], d["temperature"], d["humidity"], d["pressure"])
        if docs:
            last_id = docs[-1]["_id"]
            print(f"--- pulled {len(docs)} records ---")
        time.sleep(3)
except KeyboardInterrupt:
    print("Stopped.")