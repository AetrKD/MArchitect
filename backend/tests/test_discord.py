import asyncio
import base64
import hashlib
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
        self.enterContext(patch.object(auth, "INITIAL_ADMIN_CODE", "test-only-admin"))
        self.enterContext(patch.object(auth, "INITIAL_USER_CODE", "test-only-user"))
        for data in (auth.SESSIONS, auth.LOGIN_ATTEMPTS, discord.PENDING):
            self.enterContext(patch.dict(data, {}, clear=True))
        asyncio.run(auth.initialize_auth_database())
        app = FastAPI()
        app.include_router(auth.router)
        app.include_router(discord.router)
        self.client = self.enterContext(TestClient(app, headers={"Origin": SITE}))
        self.admin = {"X-MArchitect-Token": self.sign_in("test-only-admin")}
        self.user = {"X-MArchitect-Token": self.sign_in("test-only-user")}
        self.identity = self.enterContext(patch.object(discord, "identity", return_value=ADMIN))

    def sign_in(self, code):
        return self.client.post("/auth/login", json={"code": code}).json()["token"]

    def begin(self, link=True):
        if link:
            response = self.client.post("/auth/discord/link", headers=self.admin,
                                        json={"client_id": APP, "admin_id": ADMIN})
        else:
            response = self.client.post("/auth/discord/start")
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        params = parse_qs(urlsplit(data["url"]).query)
        self.assertEqual(params["scope"], ["identify"])
        self.assertEqual(params["redirect_uri"], [SITE + "/discord/callback"])
        verifier = discord.PENDING[data["state"]]["verifier"]
        digest = hashlib.sha256(verifier.encode()).digest()
        self.assertEqual(params["code_challenge"], [base64.urlsafe_b64encode(digest).rstrip(b"=").decode()])
        self.assertNotIn(data["proof"], data["url"])
        return {"code": "mock", "state": data["state"], "proof": data["proof"]}

    def finish(self, data):
        return self.client.post("/auth/discord/finish", json=data)

    def test_activation_and_persistence(self):
        data = self.begin()
        self.assertEqual(self.finish({**data, "proof": "a"*43}).status_code, 400)
        self.identity.assert_not_called()
        result = self.finish(data)
        self.assertEqual(result.json()["role"], "admin")
        self.assertEqual(self.finish(data).status_code, 400)
        self.assertEqual(len(auth.SESSIONS), 1)
        self.assertEqual(self.client.get("/auth/discord/users", headers=self.admin).status_code, 401)
        asyncio.run(auth.initialize_auth_database())
        self.assertTrue(self.client.get("/auth/mode").json()["discord"])
        with closing(sqlite3.connect(self.db)) as db:
            self.assertIsNone(db.execute("SELECT value FROM settings WHERE key='admin_code_hash'").fetchone())
            self.assertEqual(db.execute("SELECT count(*) FROM user_codes").fetchone()[0], 0)
        for code in ("test-only-admin", "test-only-user"):
            self.assertEqual(self.client.post("/auth/login", json={"code": code}).status_code, 410)
        headers = {"X-MArchitect-Token": result.json()["token"]}
        self.assertEqual(self.client.post("/auth/user-codes", headers=headers).status_code, 410)
        self.assertEqual(self.finish(self.begin(False)).json()["role"], "admin")

    def test_allowlist_and_revoke(self):
        admin = {"X-MArchitect-Token": self.finish(self.begin()).json()["token"]}
        endpoint = "/auth/discord/users"
        self.identity.return_value = USER
        self.assertEqual(self.finish(self.begin(False)).status_code, 403)
        self.assertEqual(self.client.post(endpoint, json={"id":USER}, headers=admin).status_code, 200)
        session = self.finish(self.begin(False)).json()
        self.assertEqual(session["role"], "user")
        self.assertEqual(self.client.get(endpoint, headers={"X-MArchitect-Token":session["token"]}).status_code, 403)
        self.client.delete(endpoint + "/" + USER, headers=admin)
        self.assertIsNone(auth.session_role(session["token"]))
        self.assertEqual(self.finish(self.begin(False)).status_code, 403)

    def test_failed_link_does_not_retire_codes(self):
        body = {"client_id":APP, "admin_id":ADMIN}
        self.assertEqual(self.client.post("/auth/discord/link", headers=self.user, json=body).status_code, 403)
        self.assertEqual(self.client.post("/auth/discord/link", headers={**self.admin, "Origin":"http://public.example.org"}, json=body).status_code, 400)
        self.identity.return_value = USER
        self.assertEqual(self.finish(self.begin()).status_code, 403)
        self.identity.return_value = ADMIN
        data = self.begin()
        self.client.post("/auth/logout", headers=self.admin)
        self.assertEqual(self.finish(data).status_code, 403)
        self.assertFalse(self.client.get("/auth/mode").json()["discord"])
        self.assertTrue(self.sign_in("test-only-admin"))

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
