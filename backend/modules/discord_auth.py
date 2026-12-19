"""Discord OAuth2 login and administrator-managed allowlist."""
import base64
import hashlib
import re
import secrets
import time
from urllib.parse import urlencode

import aiosqlite
import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from modules import auth
from modules.discord_config import DISCORD_ID

router = APIRouter(prefix="/auth", tags=["Discord"])
PENDING = {}


class Callback(BaseModel):
    code: str = Field(min_length=1, max_length=1024)
    state: str = Field(min_length=32, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")
    proof: str = Field(min_length=32, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")


class Member(BaseModel):
    id: str = Field(pattern=DISCORD_ID)


def valid_origin(request):
    origin = request.headers.get("origin", "")
    return bool(auth.DISCORD and auth.DISCORD["redirect_uri"] == origin + "/discord/callback")


def begin(settings):
    now = time.monotonic()
    for key, item in list(PENDING.items()):
        if item["until"] <= now:
            PENDING.pop(key, None)
    if len(PENDING) >= 512:
        raise HTTPException(429, "잠시 후 다시 시도하세요.")
    state = secrets.token_urlsafe(32)
    proof = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    PENDING[state] = {"settings": settings, "until": now + 300, "proof": proof,
                      "verifier": verifier}
    params = {"client_id": settings["client_id"], "redirect_uri": settings["redirect_uri"],
              "response_type": "code", "scope": "identify", "state": state,
              "code_challenge_method": "S256", "code_challenge": challenge}
    return {"url": "https://discord.com/oauth2/authorize?" + urlencode(params), "proof": proof, "state": state}


@router.post("/discord/start")
async def start(request: Request):
    if not valid_origin(request):
        raise HTTPException(400, "Discord에 등록한 주소에서 로그인하세요.")
    return begin(auth.DISCORD)


async def identity(settings, verifier, code):
    try:
        async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
            response = await client.post("https://discord.com/api/oauth2/token", data={
                "grant_type": "authorization_code", "client_id": settings["client_id"],
                "code": code, "code_verifier": verifier, "redirect_uri": settings["redirect_uri"],
            })
            response.raise_for_status()
            token = response.json()["access_token"]
            user = await client.get("https://discord.com/api/v10/users/@me",
                                    headers={"Authorization": "Bearer " + token})
            user.raise_for_status()
            return Member.model_validate(user.json()).id
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        raise HTTPException(502, "Discord 계정 확인에 실패했습니다.") from None


@router.post("/discord/finish")
async def finish(data: Callback, request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    flow = PENDING.get(data.state)
    if (not flow or flow["until"] <= time.monotonic()
            or not secrets.compare_digest(flow["proof"], data.proof)
            or flow["settings"] != auth.DISCORD or not valid_origin(request)):
        raise HTTPException(400, "연결 요청이 만료되었거나 유효하지 않습니다.")
    del PENDING[data.state]
    settings = flow["settings"]
    user_id = await identity(settings, flow["verifier"], data.code)
    async with auth.AUTH_LOCK:
        admin = user_id == settings["admin_id"]
        if not admin:
            async with aiosqlite.connect(auth.AUTH_DATABASE) as db:
                if not await auth.fetch_one(db, "SELECT 1 FROM discord_users WHERE id=?", (user_id,)):
                    raise HTTPException(403, "등록되지 않은 Discord 계정입니다.")
        now = time.monotonic()
        for key, session in list(auth.SESSIONS.items()):
            if session["expires"] <= now:
                auth.SESSIONS.pop(key, None)
        token = secrets.token_urlsafe(32)
        role = "admin" if admin else "user"
        auth.SESSIONS[token] = {"role": role, "discord_id": user_id,
                                "expires": now + auth.SESSION_SECONDS}
        return {"role": role, "token": token}


@router.get("/discord/users", dependencies=[Depends(auth.require_admin)])
async def members():
    async with aiosqlite.connect(auth.AUTH_DATABASE) as db:
        rows = await db.execute_fetchall("SELECT id FROM discord_users ORDER BY rowid DESC")
    return {"admin_id": auth.DISCORD["admin_id"], "users": [r[0] for r in rows]}


@router.post("/discord/users", dependencies=[Depends(auth.require_admin)])
@auth.serialized_auth
async def add_member(member: Member):
    if member.id == auth.DISCORD["admin_id"]:
        raise HTTPException(409, "Discord 연결과 사용자 ID를 확인하세요.")
    async with aiosqlite.connect(auth.AUTH_DATABASE) as db:
        await db.execute("INSERT OR IGNORE INTO discord_users(id) VALUES (?)", (member.id,))
        await db.commit()
    return {"id": member.id}


@router.delete("/discord/users/{user_id}", dependencies=[Depends(auth.require_admin)])
@auth.serialized_auth
async def remove_member(user_id: str):
    if not re.fullmatch(DISCORD_ID, user_id):
        raise HTTPException(422, "Discord 사용자 ID를 확인하세요.")
    async with aiosqlite.connect(auth.AUTH_DATABASE) as db:
        await db.execute("DELETE FROM discord_users WHERE id=?", (user_id,))
        await db.commit()
    for token, record in list(auth.SESSIONS.items()):
        if record.get("discord_id") == user_id and record["role"] == "user":
            auth.SESSIONS.pop(token, None)
    return {"id": user_id}
