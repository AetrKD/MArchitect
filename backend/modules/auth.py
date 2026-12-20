"""Discord configuration, session checks and role-based access."""
import asyncio
import hashlib
import json
import secrets
import os
import time
from functools import wraps
from pathlib import Path

import aiosqlite
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status

from modules.discord_config import discord_settings

router = APIRouter(prefix="/auth", tags=["auth"])
AUTH_DATABASE = Path(os.getenv("MARCHITECT_AUTH_DB", "/data/marchitect.sqlite3"))
DISCORD = None
SESSIONS: dict[str, dict] = {}
SESSION_SECONDS = 12 * 60 * 60
REMEMBER_SECONDS = 30 * 24 * 60 * 60
COOKIE_PATH = "/api/auth/"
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
        await db.execute("""CREATE TABLE IF NOT EXISTS browser_sessions (
            digest TEXT PRIMARY KEY, discord_id TEXT NOT NULL, expires INTEGER NOT NULL
        )""")
        await db.execute("DELETE FROM browser_sessions WHERE expires <= ?", (int(time.time()),))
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


def check_origin(request):
    origin = request.headers.get("origin", "")
    if not DISCORD or DISCORD["redirect_uri"] != origin + "/discord/callback":
        raise HTTPException(403, "Discord에 등록한 주소에서 로그인하세요.")


def cookie_name(name):
    return ("__Secure-" if DISCORD["redirect_uri"].startswith("https://") else "") + "marchitect-" + name


def cookie(response, name, value, seconds):
    response.set_cookie(cookie_name(name), value, max_age=seconds, path=COOKIE_PATH,
                        secure=DISCORD["redirect_uri"].startswith("https://"),
                        httponly=True, samesite="lax")


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def browser_key(request):
    return digest(request.cookies.get(cookie_name("browser"), ""))


def revoke_browser(key):
    for token, session in list(SESSIONS.items()):
        if session.get("browser") == key or session["expires"] <= time.monotonic():
            SESSIONS.pop(token, None)


def access(key, user_id, expires):
    # Only short-lived API tokens reach JavaScript. Reuse one across tabs.
    role = "admin" if user_id == DISCORD["admin_id"] else "user"
    now = time.monotonic()
    for token, session in list(SESSIONS.items()):
        if session["expires"] <= now:
            SESSIONS.pop(token, None)
        elif session.get("browser") == key and session["discord_id"] == user_id:
            return {"role": role, "token": token}
    token = secrets.token_urlsafe(32)
    SESSIONS[token] = {"browser": key, "role": role, "discord_id": user_id,
                       "expires": now + min(SESSION_SECONDS, expires - time.time())}
    return {"role": role, "token": token}


async def allowed(db, user_id):
    return user_id == DISCORD["admin_id"] or await fetch_one(
        db, "SELECT 1 FROM discord_users WHERE id=?", (user_id,))


@serialized_auth
async def sign_in(request, response, user_id, remember):
    previous = browser_key(request)
    secret = secrets.token_urlsafe(32)
    lifetime = REMEMBER_SECONDS if remember else SESSION_SECONDS
    now = int(time.time())
    async with aiosqlite.connect(AUTH_DATABASE) as db:
        if not await allowed(db, user_id):
            raise HTTPException(403, "등록되지 않은 Discord 계정입니다.")
        await db.execute("DELETE FROM browser_sessions WHERE digest=? OR expires<=?", (previous, now))
        await db.execute("INSERT INTO browser_sessions VALUES (?,?,?)", (digest(secret), user_id, now + lifetime))
        await db.commit()
    revoke_browser(previous)
    cookie(response, "browser", secret, lifetime if remember else None)
    return access(digest(secret), user_id, now + lifetime)


@router.post("/session")
@serialized_auth
async def restore(request: Request, response: Response):
    check_origin(request)
    response.headers["Cache-Control"] = "no-store"
    if not request.cookies.get(cookie_name("browser")):
        return None
    key = browser_key(request)
    async with aiosqlite.connect(AUTH_DATABASE) as db:
        row = await fetch_one(db, "SELECT discord_id, expires FROM browser_sessions WHERE digest=?", (key,))
        if row and row[1] > time.time() and await allowed(db, row[0]):
            return access(key, *row)
        if row:
            await db.execute("DELETE FROM browser_sessions WHERE digest=?", (key,))
            await db.commit()
    revoke_browser(key)
    return None


@router.post("/logout")
@serialized_auth
async def logout(request: Request, response: Response, x_marchitect_token: str | None = Header(default=None)):
    check_origin(request)
    key = browser_key(request)
    async with aiosqlite.connect(AUTH_DATABASE) as db:
        await db.execute("DELETE FROM browser_sessions WHERE digest=?", (key,))
        await db.commit()
    revoke_browser(key)
    SESSIONS.pop(x_marchitect_token, None)
    cookie(response, "browser", "", 0)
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
