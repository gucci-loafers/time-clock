import sqlite3


def get_db():
    db = sqlite3.connect("timeclock.db")
    db.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, first_name TEXT, last_name TEXT);
        CREATE TABLE IF NOT EXISTS pending (
            token TEXT PRIMARY KEY, email TEXT, password TEXT, code TEXT,
            expires TEXT, attempts INTEGER DEFAULT 0, first_name TEXT, last_name TEXT);
        CREATE TABLE IF NOT EXISTS shifts (
            id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL,
            start TEXT NOT NULL, end TEXT);
    """)
    return db