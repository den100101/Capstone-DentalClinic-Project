"""Test setup: run the Flask app against an in-memory SQLite database.

config.py builds a MySQL URL from environment variables when it is imported,
so Flask-SQLAlchemy's init_app is patched to use SQLite *before* the app is
imported. The tests need no MySQL server, .env file, network or SMTP account.

Run from the backend folder:

    pip install -r requirements-dev.txt
    python -m pytest
"""

import os
import sys

import pytest
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy.pool import StaticPool

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

os.environ["SECRET_KEY"] = "test-secret-key"
os.environ["RATELIMIT_STORAGE_URI"] = "memory://"

_original_init_app = SQLAlchemy.init_app


def _init_app_with_sqlite(self, app):
    app.config["SQLALCHEMY_DATABASE_URI"] = "sqlite://"
    app.config["SQLALCHEMY_ENGINE_OPTIONS"] = {
        "poolclass": StaticPool,
        "connect_args": {"check_same_thread": False},
    }
    return _original_init_app(self, app)


SQLAlchemy.init_app = _init_app_with_sqlite

import main  # noqa: E402  (must come after the patch above)


@pytest.fixture
def app():
    main.app.config["TESTING"] = True
    main.limiter.enabled = False

    with main.app.app_context():
        main.db.drop_all()
        main.db.create_all()
        yield main.app
        main.db.session.remove()


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture
def sent_emails(monkeypatch):
    """Capture emails instead of sending them."""
    sent = []
    monkeypatch.setattr(main.mail, "send", sent.append)
    return sent
