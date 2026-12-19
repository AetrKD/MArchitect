import asyncio
import json
import os
import socket
import struct
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException
from modules import automation as auto, instance_rules as rules, minecraft_status as mc
from modules import instance_store, server_process as process, time_settings


def local(clock):
    return datetime.fromisoformat("2026-11-02T" + clock + ":00+09:00")


def window(start="09:00", end="21:00", days=(0,)):
    return rules.Window(days=list(days), time=start, end_time=end)


class AutomationTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.path = self.root / "one"
        self.other = self.root / "two"
        self.manager = auto.Automation()
        self.addCleanup(self.manager.release)
        self.enterContext(patch.object(auto, "manager", self.manager))
        self.enterContext(patch.object(rules, "INSTANCE_DIR", self.root))
        self.enterContext(patch.object(instance_store, "INSTANCE_DIR", self.root))
        self.enterContext(patch.object(time_settings, "SERVICE_TIMEZONE", "Asia/Seoul"))
        self.enterContext(patch.dict(os.environ, MARCHITECT_MINECRAFT_PORT_RANGE="1024-65535"))
        self.status = self.enterContext(patch.object(process, "synchronize_status", return_value={"status": "stopped"}))
        self.start = self.enterContext(patch.object(process, "start"))
        self.stop = self.enterContext(patch.object(process, "stop"))
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        for path in (self.path, self.other):
            path.mkdir()
            instance_store.write_instance(path, {"id": path.name, "status": "stopped"})
            (path / "server.properties").write_text(f"server-port={self.port}\n")

    async def select(self, name):
        return await rules.put_target(rules.WakeTarget(instance_id=name))

    async def login(self):
        reader, writer = await asyncio.open_connection("127.0.0.1", self.port)
        try:
            hello = b"\x00" + mc.varint(767) + mc.string("localhost") + struct.pack(">H", self.port)
            writer.write(mc.packet(hello + b"\x02") + mc.packet(b"\x00" + mc.string("Guest") + bytes(16)))
            await writer.drain()
            reply = await asyncio.wait_for(mc.frame(reader), 3)
            self.assertEqual(await mc.integer(reply), 0)
            return json.loads(await mc.text(reply, 1024))["text"]
        finally:
            writer.close()
            await writer.wait_closed()

    async def test_status_listing_refreshes_without_starting(self):
        from modules.server_listing import save_listing
        from PIL import Image
        await self.select("one")
        Image.new("RGB", (64, 64)).save(self.path / "server-icon.png")
        for message in ["첫 줄\n둘째 줄", "§bupdated"]:
            save_listing(self.path, message)
            reader, writer = await asyncio.open_connection("127.0.0.1", self.port)
            try:
                hello = b"\x00" + mc.varint(767) + mc.string("localhost") + struct.pack(">H", self.port)
                writer.write(mc.packet(hello + b"\x01") + mc.packet(b"\x00"))
                await writer.drain()
                reply = await asyncio.wait_for(mc.frame(reader, 131072), 3)
                self.assertEqual(await mc.integer(reply), 0)
                payload = json.loads(await mc.text(reply, 131067))
                self.assertEqual(payload["description"]["text"], message)
                self.assertTrue(payload["favicon"].startswith("data:image/png;base64,"))
            finally:
                writer.close()
                await writer.wait_closed()
        self.start.assert_not_called()

    async def test_only_selected_login_wakes_and_port_is_released(self):
        self.assertEqual((await self.select("one"))["state"], "listening")
        self.assertEqual(await mc.online(self.port), 0)
        self.start.assert_not_called()
        await self.select("two")
        self.assertEqual(rules.selected(), "two")
        self.assertIn("다시 접속", await self.login())
        self.start.assert_called_once_with(self.other)
        self.assertIsNone(self.manager.listener)
        with socket.socket() as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind(("0.0.0.0", self.port))

    async def test_limit_switch_applies_to_next_login(self):
        await self.select("one")
        await rules.put_rules("one", rules.Rules(limited=True))
        self.assertIn("가능 시간", await self.login())
        self.start.assert_not_called()
        await rules.put_rules("one", rules.Rules(limited=False))
        await self.login()
        self.start.assert_called_once_with(self.path)

    async def test_disabling_target_and_manual_start(self):
        await self.select("one")
        self.manager.before_start(self.other)
        self.assertIsNone(self.manager.listener)
        await self.manager.refresh()
        await self.select(None)
        self.assertIsNone(self.manager.listener)
        self.start.assert_not_called()

    async def test_incomplete_login_is_ignored(self):
        await self.select("one")
        reader, writer = await asyncio.open_connection("127.0.0.1", self.port)
        writer.write(mc.packet(b"\x00" + mc.varint(767) + mc.string("localhost") + struct.pack(">H", self.port) + b"\x02"))
        await writer.drain()
        writer.write_eof()
        self.assertEqual(await asyncio.wait_for(reader.read(), 2), b"")
        writer.close()
        self.start.assert_not_called()

    async def test_closing_is_not_a_start_schedule(self):
        config = rules.Rules(limited=True, windows=[window("08:00", "12:00"), window("12:00", "20:30"), window("20:00")])
        self.assertIsNone(rules.closing_soon(config, local("11:55")))
        self.assertIsNone(rules.closing_soon(config, local("20:25")))
        with patch.object(process, "send_command", return_value=True) as send:
            for clock in ("09:00", "20:49", "20:50", "20:50", "20:55", "20:55", "21:00"):
                self.manager.apply(self.path, {"status":"running"}, config, local(clock))
            self.assertEqual(send.call_count, 2)
            for call, minutes in zip(send.call_args_list, (10, 5)):
                self.assertIn(f"{minutes}분 후(21:00)", call.args[1])
        self.stop.assert_called_once_with(self.path)
        self.start.assert_not_called()

    async def test_overnight_and_all_day(self):
        config = rules.Rules(limited=True, windows=[window("22:00", "06:00", [6])])
        self.assertFalse(rules.restricted(config, local("05:59")))
        self.assertTrue(rules.restricted(config, local("06:00")))
        config.windows.append(window("00:00", "00:00"))
        self.assertFalse(rules.restricted(config, local("23:59")))
        self.assertEqual(rules.closing_soon(config, local("23:55"))[0], 5)

    async def test_immediate_stop_even_when_occupied(self):
        self.status.return_value = {"status":"running"}
        await rules.put_rules("one", rules.Rules(limited=True))
        self.stop.assert_called_once_with(self.path)
        await rules.put_rules("one", rules.Rules())
        self.start.assert_not_called()

    async def test_idle_requires_continuous_confirmed_zero(self):
        self.status.return_value = {"status":"running"}
        instance_store.atomic_json(self.path / "rules.json", rules.Rules(idle_minutes=1).model_dump())
        poll = AsyncMock(side_effect=[0, 1, 0, TimeoutError(), 0, 0, 0])
        with patch.object(mc, "online", poll):
            for index, seconds in enumerate([0, 61, 62, 125, 130, 189, 190]):
                with patch.object(auto.time, "monotonic", return_value=seconds):
                    await self.manager.probe(self.path, self.port, None)
                if index < 6:
                    self.stop.assert_not_called()
        self.stop.assert_called_once_with(self.path)

    async def test_out_of_range_target_does_not_replace_selection(self):
        await self.select("one")
        (self.other / "server.properties").write_text("server-port=8000")
        with self.assertRaises(HTTPException):
            await self.select("two")
        self.assertEqual(rules.selected(), "one")
