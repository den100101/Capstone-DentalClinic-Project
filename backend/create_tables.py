from config import app
from schema import ensure_schema

with app.app_context():
    ensure_schema()
    print("Database tables and columns are up to date.")
