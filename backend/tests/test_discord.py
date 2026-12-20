import asyncio
import base64
import hashlib
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from modules import auth, discord_auth as discord

ADMIN = "100000000000000001"
USER = "100000000000000002"
APP = "100000000000000003"
SITE = "https://panel.example.org"


class DiscordTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.db = Path(folder) / "auth.sqlite3"
        self.enterContext(patch.object(auth, "AUTH_DATABASE", self.db))
        self.enterContext(patch.object(auth, "DISCORD", None))
        self.enterContext(patch.dict(os.environ, {
            "MARCHITECT_DISCORD_CLIENT_ID": APP, "MARCHITECT_DISCORD_ADMIN_ID": ADMIN,
            "MARCHITECT_PUBLIC_ORIGIN": SITE,
        }))
        for data in (auth.SESSIONS, discord.PENDING):
            self.enterContext(patch.dict(data, {}, clear=True))
        asyncio.run(auth.initialize_auth_database())
        app = FastAPI()
        app.include_router(auth.router)
        app.include_router(discord.router)
        self.app = FastAPI()
        self.app.mount("/api", app)
        self.client = self.new_browser()
        self.identity = self.enterContext(patch.object(discord, "identity", return_value=ADMIN))

    def new_browser(self):
        return self.enterContext(TestClient(self.app, base_url=SITE + "/api/", headers={"Origin": SITE}))

    def begin(self, remember=True):
        response = self.client.post("/auth/discord/start", params={"remember": remember})
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        params = parse_qs(urlsplit(data["url"]).query)
        self.assertEqual(params["scope"], ["identify"])
        self.assertEqual(params["redirect_uri"], [SITE + "/discord/callback"])
        self.assertEqual(set(data), {"url"})
        state = params["state"][0]
        verifier = discord.PENDING[state]["verifier"]
        digest = hashlib.sha256(verifier.encode()).digest()
        self.assertEqual(params["code_challenge"], [base64.urlsafe_b64encode(digest).rstrip(b"=").decode()])
        self.assertNotIn(discord.PENDING[state]["proof"], data["url"])
        self.assertIn("HttpOnly", response.headers["set-cookie"])
        return {"code": "mock", "state": state}

    def finish(self, data):
        return self.client.post("/auth/discord/finish", json=data)

    def test_activation_and_persistence(self):
        data = self.begin()
        stranger = self.new_browser()
        self.assertEqual(stranger.post("/auth/discord/finish", json=data).status_code, 409)
        stranger.cookies.set(auth.cookie_name("flow-" + data["state"]), "a"*43)
        self.assertEqual(stranger.post("/auth/discord/finish", json=data).status_code, 400)
        self.identity.assert_not_called()
        result = self.finish(data)
        self.assertEqual(result.json()["role"], "admin")
        self.assertIn(self.finish(data).status_code, (400, 409))
        self.assertEqual(len(auth.SESSIONS), 1)
        token = result.json()["token"]
        self.client.post("/auth/logout", headers={"X-MArchitect-Token": token})
        self.assertIsNone(auth.session_role(token))
        token = self.finish(self.begin()).json()["token"]
        auth.SESSIONS[token]["expires"] = 0
        self.assertIsNone(auth.session_role(token))

    def test_new_tab_and_restart(self):
        data = self.begin()
        tab = self.new_browser()
        tab.cookies.update(self.client.cookies)
        result = tab.post("/auth/discord/finish", json=data)
        self.assertEqual(result.status_code, 200, result.text)
        cookie = result.headers["set-cookie"]
        for option in ("HttpOnly", "Secure", "SameSite=lax", "Max-Age=2592000", "Path=/api/auth/"):
            self.assertIn(option, cookie)
        self.assertEqual(self.finish(data).status_code, 400)
        secret = tab.cookies.get(auth.cookie_name("browser"))
        with closing(sqlite3.connect(self.db)) as db:
            self.assertEqual(db.execute("SELECT digest FROM browser_sessions").fetchone()[0], auth.digest(secret))
        auth.SESSIONS.clear()
        asyncio.run(auth.initialize_auth_database())
        self.assertEqual(tab.post("/auth/session", headers={"Origin":"https://other.example.org"}).status_code, 403)
        session = tab.post("/auth/session").json()
        self.assertEqual(session["role"], "admin")
        self.assertNotEqual(session["token"], secret)
        self.assertEqual(tab.post("/auth/session").json(), session)
        self.client.cookies.update(tab.cookies)
        self.assertEqual(tab.post("/auth/logout").status_code, 200)
        self.assertIsNone(auth.session_role(session["token"]))
        self.assertIsNone(self.client.post("/auth/session").json())

    def test_independent_flows_and_devices(self):
        a, b = self.begin(), self.begin()
        first = self.finish(a).json()
        second = self.finish(b).json()
        self.assertIsNone(auth.session_role(first["token"]))
        phone = self.client
        self.client = self.new_browser()
        desktop = self.finish(self.begin()).json()
        self.assertEqual(phone.post("/auth/session").json(), second)
        self.assertEqual(phone.post("/auth/logout", headers={"Origin": "https://other.example.org"}).status_code, 403)
        self.assertEqual(phone.post("/auth/session").json(), second)
        phone.post("/auth/logout")
        self.assertIsNone(auth.session_role(second["token"]))
        self.assertEqual(self.client.post("/auth/session").json(), desktop)

    def test_browser_session_expiry_and_opt_out(self):
        result = self.finish(self.begin(False))
        cookie = next(c for c in result.headers.get_list("set-cookie") if auth.cookie_name("browser") in c)
        self.assertNotIn("Max-Age", cookie)
        self.assertIsNone(self.new_browser().post("/auth/session").json())
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("UPDATE browser_sessions SET expires=0")
            db.commit()
        self.assertIsNone(self.client.post("/auth/session").json())
        self.assertIsNone(auth.session_role(result.json()["token"]))

    def test_upgrade_preserves_discord_only(self):
        with closing(sqlite3.connect(self.db)) as db:
            db.execute("INSERT INTO discord_users VALUES (?)", (USER,))
            db.execute("INSERT INTO settings VALUES ('admin_code_hash', 'obsolete')")
            db.execute("CREATE TABLE user_codes(id INTEGER)")
            db.commit()
        with patch.dict(os.environ, {"MARCHITECT_DISCORD_ADMIN_ID": USER}):
            asyncio.run(auth.initialize_auth_database())
            asyncio.run(auth.initialize_auth_database())
        self.assertEqual(auth.DISCORD["admin_id"], ADMIN)
        with closing(sqlite3.connect(self.db)) as db:
            self.assertIsNone(db.execute("SELECT 1 FROM settings WHERE key='admin_code_hash'").fetchone())
            self.assertIsNone(db.execute("SELECT 1 FROM sqlite_master WHERE name='user_codes'").fetchone())
            self.assertEqual(db.execute("SELECT id FROM discord_users").fetchone(), (USER,))
        routes = self.client.get("/openapi.json").json()["paths"]
        self.assertEqual(set(routes), {"/auth/logout", "/auth/session", "/auth/discord/start", "/auth/discord/finish",
                                       "/auth/discord/users", "/auth/discord/users/{user_id}"})

    def test_allowlist_and_revoke(self):
        admin = {"X-MArchitect-Token": self.finish(self.begin()).json()["token"]}
        endpoint = "/auth/discord/users"
        self.client = self.new_browser()
        self.identity.return_value = USER
        self.assertEqual(self.finish(self.begin()).status_code, 403)
        self.assertEqual(self.client.post(endpoint, json={"id":USER}, headers=admin).status_code, 200)
        session = self.finish(self.begin()).json()
        self.assertEqual(session["role"], "user")
        self.assertEqual(self.client.get(endpoint, headers={"X-MArchitect-Token":session["token"]}).status_code, 403)
        self.client.delete(endpoint + "/" + USER, headers=admin)
        self.assertIsNone(auth.session_role(session["token"]))
        self.assertIsNone(self.client.post("/auth/session").json())
        self.assertEqual(self.finish(self.begin()).status_code, 403)
        self.client.post(endpoint, json={"id":USER}, headers=admin)
        self.assertIsNone(self.client.post("/auth/session").json())

    def test_origin_and_required_settings(self):
        for origin in ("http://public.example.org", "https://other.example.org"):
            self.assertEqual(self.client.post("/auth/discord/start", headers={"Origin": origin}).status_code, 403)
        for invalid in ({"MARCHITECT_DISCORD_ADMIN_ID": ""}, {"MARCHITECT_PUBLIC_ORIGIN": "http://public.example.org"}):
            with self.assertRaises(ValueError):
                auth.discord_settings(None, {**os.environ, **invalid})

    def test_expired_flow(self):
        flow = self.begin()
        discord.PENDING[flow["state"]]["until"] = 0
        self.assertEqual(self.finish(flow).status_code, 400)
        self.identity.assert_not_called()


class ExchangeTests(unittest.IsolatedAsyncioTestCase):
    async def test_discord_http_contract(self):
        def respond(request):
            if request.method == "POST":
                self.assertEqual(str(request.url), "https://discord.com/api/oauth2/token")
                form = parse_qs(request.content.decode())
                self.assertEqual(form["code_verifier"], ["verifier"])
                self.assertNotIn("client_secret", form)
                return httpx.Response(200, json={"access_token":"mock-token"})
            self.assertEqual(str(request.url), "https://discord.com/api/v10/users/@me")
            self.assertEqual(request.headers["Authorization"], "Bearer mock-token")
            return httpx.Response(200, json={"id":ADMIN})
        client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
        with patch.object(httpx, "AsyncClient", return_value=client):
            self.assertEqual(await discord.identity({"client_id": APP, "redirect_uri": SITE + "/discord/callback"},
                                                    "verifier", "mock-code"), ADMIN)
