from pymongo import MongoClient
from config import MONGO_URI

db = MongoClient(MONGO_URI)["udb_assignment"]

print("Records stored:", db.readings.estimated_document_count())
if input("Type DELETE to erase them: ") == "DELETE":
    db.readings.drop()
    print("All readings deleted.")
else:
    print("Cancelled.")