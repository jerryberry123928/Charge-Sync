from contextlib import contextmanager
import psycopg
from psycopg.rows import dict_row
from app.config import DATABASE_URL


@contextmanager
def get_conn(dict_cursor: bool = True):
    row_factory = dict_row if dict_cursor else None
    conn = psycopg.connect(DATABASE_URL, row_factory=row_factory)
    try:
        yield conn
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
