from pymongo import MongoClient
from config import MONGO_URI

client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=10000)
client.admin.command("ping")
print("Connected to Atlas!")