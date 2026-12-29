import unittest
from unittest.mock import patch

from modules.safe_shutdown import Shutdown

PREFIX = "[01:59:59] [Server thread/INFO] [minecraft/MinecraftServer]: "
EMPTY = "There are 0 of a max of 20 players online: "
START = "Saving the game (this may take a moment!)"
DONE = "Saved the game"


class ShutdownTests(unittest.TestCase):
    def setUp(self):
        self.commands = []
        self.flow = Shutdown(lambda c: self.commands.append(c) or True, lambda phase: None)
        self.flow.begin()
        self.flow.probe_at = 1
        self.flow.poll()

    def feed(self, *messages):
        for message in messages:
            self.flow.feed(PREFIX + message)

    def test_success_requires_fresh_ordered_responses(self):
        self.feed(DONE, EMPTY, DONE)
        self.assertEqual(self.flow.phase, "saving")
        self.feed(START, "<player> Saved the game")
        self.flow.feed("[01:59:59] [Worker/INFO]: Saved the game")
        self.assertEqual(self.flow.phase, "flushing")
        self.feed(DONE, EMPTY)
        self.assertEqual(self.commands[2:], ["list", "execute unless entity @a run save-all flush",
                                              "list", "execute unless entity @a run stop"])
        self.assertEqual(self.flow.phase, "exiting")
        self.feed("ThreadedAnvilChunkStorage: All dimensions are saved")
        self.assertEqual(self.flow.phase, "saved")

    def test_player_returns_before_stop(self):
        self.feed(EMPTY, START, DONE, "There are 1 of a max of 20 players online: test")
        self.assertEqual(self.flow.phase, "disconnecting")
        self.assertTrue(self.commands[-1].startswith("kick @a"))
        self.feed("test joined the game", "test joined the game")
        self.assertEqual(self.flow.phase, "rejoined")

    def test_join_invalidates_pending_flush(self):
        self.feed(EMPTY, START)
        self.flow.feed("[02:00:00] [Server thread/INFO] [net.minecraft.server.players.PlayerList/]: test joined the game")
        self.assertTrue(self.commands[-1].startswith("kick @a"))
        self.feed(DONE, EMPTY)
        self.assertEqual(self.flow.phase, "disconnecting")
        self.flow.probe_at = 1
        self.flow.poll()
        self.feed(EMPTY, START, DONE, EMPTY)
        self.assertEqual(self.commands.count("execute unless entity @a run save-all flush"), 2)
        self.assertTrue(self.commands[-1].endswith("run stop"))

    def test_save_error_even_if_success_follows(self):
        self.feed(EMPTY, START)
        self.flow.feed("[02:00:00] [IO/ERROR]: Failed to save chunk")
        self.feed(DONE, EMPTY)
        self.assertEqual(self.flow.phase, "save_error")
        self.assertFalse(any(c.endswith("stop") for c in self.commands))

    def test_timeout_is_terminal(self):
        self.feed(EMPTY)
        with patch("modules.safe_shutdown.time.monotonic", return_value=self.flow.deadline + 1):
            self.flow.poll()
        self.feed(START, DONE, EMPTY)
        self.assertEqual(self.flow.phase, "timeout")
        self.assertFalse(any(c.endswith("stop") for c in self.commands))

    def test_failed_console_write(self):
        self.flow.send = lambda c: False
        self.feed(EMPTY)
        self.assertEqual(self.flow.phase, "console_error")

    def test_unverified_exit_blocks_automatic_restart(self):
        from tempfile import TemporaryDirectory
        from pathlib import Path
        from modules import instance_store, server_process
        with TemporaryDirectory() as folder, patch.object(server_process, "find_process_id", return_value=None):
            path = Path(folder)
            instance_store.write_instance(path, {"status": "stopping", "id": "test"})
            instance_store.atomic_json(path / ".shutdown", "flushing")
            state = server_process.synchronize_status(path)
            self.assertEqual(state["status"], "stopped")
            self.assertEqual(state["shutdown_error"], "unverified")
