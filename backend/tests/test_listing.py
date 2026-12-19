import base64
import io
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from modules import auth, instances, instance_store as store, server_listing as listing


def png(size=64):
    stream = io.BytesIO()
    Image.new("RGBA", (size, size), "#7777ff").save(stream, "PNG")
    return stream.getvalue()


class ListingTests(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.path = root / "one"
        store.write_instance(self.path, {"id": "one", "status": "stopped"})
        self.file = self.path / "server.properties"
        self.enterContext(patch.object(store, "INSTANCE_DIR", root))
        tokens = {role: {"role": role, "expires": time.monotonic() + 60} for role in ("admin", "user")}
        self.enterContext(patch.dict(auth.SESSIONS, tokens))
        app = FastAPI()
        app.include_router(instances.router)
        self.url = "/instances/one/listing"
        self.client = self.enterContext(TestClient(app, headers={"X-MArchitect-Token": "admin"}))

    def test_roundtrip_preserves_settings(self):
        rest = b"# other\r\nserver-port=25572\r\nfoo=abc\\\r\n motd=continued\r\n"
        self.file.write_bytes(b"motd=old\r\n" + rest + b" motd : last\\u0021\r\n")
        self.assertEqual(self.client.get(self.url).json()["motd"], "last!")
        value = " §a초록 🌳\nserver-port=1\\literal"
        result = self.client.put(self.url, data={"motd": value}, files={"icon_file": ("icon.png", png())})
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json()["motd"], value)
        self.assertEqual(self.client.get(self.url).json(), result.json())
        self.assertEqual(self.file.read_bytes().splitlines(keepends=True)[:-1], rest.splitlines(keepends=True))
        self.assertEqual(self.file.read_bytes().count(b"\nmotd="), 1)
        self.assertIn(b"\\ud83c\\udf33", self.file.read_bytes())
        icon = self.path / "server-icon.png"
        self.assertEqual(base64.b64decode(result.json()["icon"].split(",")[1]), icon.read_bytes())
        self.assertIn("server_icon_updated_at", store.read_instance(self.path))
        self.assertEqual(self.client.put(self.url, data={"remove_icon": "true"}).json(), {"motd": value, "icon": None})
        self.assertFalse(icon.exists())
        self.assertNotIn("server_icon_updated_at", store.read_instance(self.path))

    def test_only_admin_and_valid_changes(self):
        self.assertEqual(self.client.put(self.url, data={"motd":"test"}, headers={"X-MArchitect-Token":"user"}).status_code, 403)
        for content in [png()[:24], png(32), b"bad"]:
            self.assertEqual(self.client.put(self.url, data={"motd": "test"}, files={"icon_file": ("bad.png", content)}).status_code, 422)
        self.assertEqual(self.client.put(self.url, data={"motd":"a\nb\nc"}).status_code, 422)
        self.assertFalse(self.file.exists())
        self.assertEqual(self.client.put(self.url, data={"motd":"welcome"}).json()["motd"], "welcome")
        self.assertEqual(listing.properties(self.path)[0], "welcome")
