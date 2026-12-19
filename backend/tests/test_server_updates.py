import asyncio
import io
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch
from fastapi import HTTPException, UploadFile

from modules import instances, server_process as process, task_store as tasks
from modules.worlds import stage_upload, world_root


def upload(name, data=b"new"):
    return UploadFile(io.BytesIO(data), filename=name)


class WorldTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name)
        self.root = self.path / "world"
        self.root.mkdir()
        (self.root / "level.dat").write_bytes(b"old")

    def test_failed_validation_does_not_change_first_file(self):
        with self.assertRaises(HTTPException):
            stage_upload(self.root, [upload("world/level.dat"), upload("invalid")])
        self.assertEqual((self.root / "level.dat").read_bytes(), b"old")

    def test_failed_write_preserves_original(self):
        bad = upload("world/region/r.mca")
        bad.file.close()
        with self.assertRaises(ValueError):
            stage_upload(self.root, [upload("world/level.dat"), bad])
        self.assertEqual((self.root / "level.dat").read_bytes(), b"old")
        self.assertFalse(list(self.path.glob(".world-stage-*")))

    def test_rollback_on_failed_rename(self):
        rename = Path.rename
        def fail_stage(source, target):
            if source.parent.name.startswith(".world-stage-"):
                raise OSError("write failure")
            return rename(source, target)
        with patch.object(Path, "rename", fail_stage), self.assertRaises(OSError):
            stage_upload(self.root, [upload("world/level.dat")])
        self.assertEqual((self.root / "level.dat").read_bytes(), b"old")

    def test_upload_merges_and_keeps_previous_copy(self):
        (self.root / "unchanged").touch()
        with patch.object(instances, "get_instance_path", return_value=self.path), patch.object(process, "find_process_id", return_value=None):
            result = asyncio.run(instances.upload_world_directory("id", [upload("map/level.dat")]))
        self.assertTrue((self.root / "unchanged").exists())
        self.assertEqual((self.root / "level.dat").read_bytes(), b"new")
        self.assertEqual((self.path / result["backup"] / "level.dat").read_bytes(), b"old")

    def test_export_configured_dimensions(self):
        (self.path / "server.properties").write_text("level-name=custom")
        for folder in ("custom", "custom_nether", "custom_the_end"):
            (self.path / folder).mkdir()
            (self.path / folder / "level.dat").touch()
        with patch.object(instances, "get_instance_path", return_value=self.path), patch.object(process, "find_process_id", return_value=None):
            response = asyncio.run(instances.download_world("id"))
        try:
            with zipfile.ZipFile(response.path) as archive:
                self.assertEqual(set(archive.namelist()), {"custom/level.dat", "custom_nether/level.dat", "custom_the_end/level.dat"})
        finally:
            asyncio.run(response.background())

    def test_files_locked_while_launcher_is_starting(self):
        (self.path / "instance.json").write_text('{"supervisor_pid": 123}')
        with patch.object(process, "find_process_id", return_value=None), patch.object(process, "_is_supervisor", return_value=True):
            with self.assertRaises(HTTPException):
                with instances.maintenance(self.path):
                    self.fail("Unexpected maintenance access")

    def test_invalid_world_name(self):
        for name in ("..", "plugins", ".world-backup-1", "a/b"):
            (self.path / "server.properties").write_text("level-name=" + name)
            with self.assertRaises(HTTPException):
                world_root(self.path)


class OperationsTests(unittest.TestCase):
    def test_shutdown_waits_and_blocks_start(self):
        self.addCleanup(process.SHUTTING_DOWN.clear)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "server"
            path.mkdir()
            (path / "instance.json").touch()
            states = [{"status": s} for s in ("running", "stopping", "stopped")]
            with patch.object(process, "INSTANCE_DIR", Path(temp)), patch.object(process, "stop") as stop, patch.object(process, "synchronize_status", side_effect=states), patch.object(process.time, "sleep") as sleep:
                process.drain_servers()
                stop.assert_called_once_with(path)
                self.assertEqual(sleep.call_count, 2)
                with self.assertRaises(HTTPException):
                    process.start(path)

    def test_progress_writes_only_changed_values(self):
        record = tasks.TaskRecord()
        with patch.object(tasks, "persist_tasks") as save:
            tasks.update_progress(record, 10, "loading")
            tasks.update_progress(record, 10, "loading")
            save.assert_called_once()
            self.assertEqual(record["message"], "loading")

    def test_running_tasks_survive_history_limit(self):
        records = {"active": {"status": "running"}}
        records.update({str(i): {"status": "completed"} for i in range(210)})
        with patch.object(tasks, "TASKS", records), patch.object(tasks, "atomic_json"):
            tasks.persist_tasks()
            self.assertIn("active", records)
            self.assertIn("209", records)
            self.assertEqual(len(records), 201)
