"""Small, idempotent schema upgrades for databases created by older versions.

db.create_all() creates missing tables but never adds columns to tables that
already exist. Columns added to the models after the first deployment are
listed in ADDED_COLUMNS and added here when they are missing.

ensure_schema() runs when the app starts (including under gunicorn) and from
create_tables.py. It only inspects the database when nothing is missing.
"""

from sqlalchemy import inspect, text

from config import app, db
from models import Patient, Payment

# (table, column, column definition). The definition must work on MySQL and
# on SQLite (used by the tests).
ADDED_COLUMNS = [
    (Payment.__table__.name, "appointment_id", "INTEGER NULL"),
    (Patient.__table__.name, "waiver_signed", "BOOLEAN NOT NULL DEFAULT 0"),
]


def column_names(table):
    return {column["name"] for column in inspect(db.engine).get_columns(table)}


def add_missing_columns():
    for table, column, definition in ADDED_COLUMNS:
        if column in column_names(table):
            continue

        try:
            with db.engine.begin() as connection:
                connection.execute(text(
                    f"ALTER TABLE {table} ADD COLUMN {column} {definition}"
                ))
            app.logger.info("Added missing column %s.%s", table, column)
        except Exception:
            # Another worker may have added the column at the same moment.
            if column not in column_names(table):
                raise


def ensure_schema():
    """Create missing tables, then add missing columns. Needs an app context."""
    db.create_all()
    add_missing_columns()
