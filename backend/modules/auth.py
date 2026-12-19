"""Discord configuration, session checks and role-based access."""
import asyncio
import json
import os
import time
from functools import wraps
from pathlib import Path

import aiosqlite
from fastapi import APIRouter, Depends, Header, HTTPException, status

from modules.discord_config import discord_settings

router = APIRouter(prefix="/auth", tags=["auth"])
AUTH_DATABASE = Path(os.getenv("MARCHITECT_AUTH_DB", "/data/marchitect.sqlite3"))
DISCORD = None
SESSIONS: dict[str, dict] = {}
SESSION_SECONDS = 12 * 60 * 60
AUTH_LOCK = asyncio.Lock()


def serialized_auth(function):
    @wraps(function)
    async def guarded(*args, **kwargs):
        async with AUTH_LOCK:
            return await function(*args, **kwargs)
    return guarded


async def fetch_one(database: aiosqlite.Connection, query: str, parameters: tuple = ()):
    """aiosqlite 커서에서 결과 행 하나만 읽어 호출 코드를 단순하게 만듭니다."""
    cursor = await database.execute(query, parameters)
    return await cursor.fetchone()


async def initialize_auth_database() -> None:
    global DISCORD
    AUTH_DATABASE.parent.mkdir(parents=True, exist_ok=True)
    async with aiosqlite.connect(AUTH_DATABASE) as db:
        await db.execute("BEGIN IMMEDIATE")
        await db.execute("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        await db.execute("CREATE TABLE IF NOT EXISTS discord_users (id TEXT PRIMARY KEY)")
        row = await fetch_one(db, "SELECT value FROM settings WHERE key='discord_auth'")
        settings = discord_settings(row[0] if row else None)
        if not row:
            await db.execute("INSERT INTO settings VALUES ('discord_auth', ?)", (json.dumps(settings),))
        # Retire the old schema only after validating the replacement configuration.
        await db.execute("DELETE FROM settings WHERE key='admin_code_hash'")
        await db.execute("DROP TABLE IF EXISTS user_codes")
        await db.commit()
        DISCORD = settings


def session_role(token: str | None) -> str | None:
    """Return the signed-in role for a session token, if it is still valid."""
    record = SESSIONS.get(token) if token else None
    if not record:
        return None
    if record["expires"] <= time.monotonic():
        SESSIONS.pop(token, None)
        return None
    return record["role"]


async def require_authenticated(x_marchitect_token: str | None = Header(default=None)) -> str:
    """Allow only requests carrying an active administrator or user session."""
    role = session_role(x_marchitect_token)
    if role not in {"admin", "user"}:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="로그인이 필요합니다.")
    return role


async def require_admin(role: str = Depends(require_authenticated)) -> str:
    """관리자 권한이 필요한 요청을 검사합니다."""
    if role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="관리자 권한이 필요합니다.")
    return role


@router.post("/logout")
async def logout(x_marchitect_token: str | None = Header(default=None)):
    SESSIONS.pop(x_marchitect_token, None)
    return {"message": "로그아웃했습니다."}


if __name__ == "__main__":
    # Initialize as the runtime user before importing the rest of the app.
    import sys

    print(f"[marchitect] initializing SQLite database at {AUTH_DATABASE.resolve()}", flush=True)
    try:
        asyncio.run(initialize_auth_database())
    except Exception as error:
        print(f"[marchitect] error: SQLite initialization failed at {AUTH_DATABASE.resolve()}: {error}", file=sys.stderr)
        sys.exit(1)
    print(f"[marchitect] SQLite database ready at {AUTH_DATABASE.resolve()}", flush=True)
