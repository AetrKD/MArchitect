"""Single-process Java wake listener and running-server access policy."""
import asyncio
import logging
import os
import re
import time
from datetime import datetime, timezone

from fastapi import HTTPException
from modules.instance_store import read_instance
from modules.server_listing import listing
from modules import instance_rules as rules, minecraft_status as protocol, server_process as process

log = logging.getLogger(__name__)


def port_of(path):
    file = path / "server.properties"
    port = 25565
    if file.is_file():
        for line in file.read_text(encoding="utf-8-sig").splitlines():
            match = re.match(r"^\s*server-port\s*[:=]\s*(.*?)\s*$", line)
            if match:
                port = int(match[1])
    if not 1024 <= port <= 65535 or port == 8000:
        raise ValueError("Invalid game port")
    return port


def paths():
    return [p for p in rules.INSTANCE_DIR.iterdir()
            if not p.name.startswith(".") and (p / "instance.json").is_file()]


def warn(path, config, now):
    boundary = rules.closing_soon(config, now)
    if not boundary or boundary[0] not in (5, 10):
        return
    minutes, end = boundary
    marker = path / ".last-access-warning.json"
    key = f"{end.isoformat()}/{minutes}"
    if marker.exists() and marker.read_text(encoding="utf-8").strip() == key:
        return
    clock = rules.service_local_time(end).strftime("%H:%M")
    if process.send_command(path.name, f"say [MArchitect] 접속 가능 시간이 {minutes}분 후({clock})에 끝납니다. 서버가 종료될 예정입니다."):
        marker.write_text(key, encoding="utf-8")


class Automation:
    def __init__(self):
        self.lock = asyncio.Lock()
        self.listener = None
        self.owner = None
        self.port = None
        self.state = "off"
        self.idle = {}
        self.probes = {}
        self.next_probe = {}
        self.clients = set()

    def describe(self, target):
        return {"instance_id": target, "port": self.port, "state": self.state}

    def check_port(self, path):
        try:
            port = port_of(path)
            bounds = os.getenv("MARCHITECT_MINECRAFT_PORT_RANGE", "25565-25665").split("-")
            if int(bounds[0]) <= port <= int(bounds[-1]):
                return port
        except ValueError:
            pass
        raise HTTPException(422, "server-port가 공개된 게임 포트 범위에 있는지 확인하세요.")

    def release(self):
        if self.listener:
            self.listener.close()
        self.listener = self.port = self.owner = None
        self.state = "off"

    def busy_port(self, path, port, servers):
        # Do not reclaim a port while another JVM is still starting.
        for other in servers:
            if other == path:
                continue
            try:
                if (port_of(other) == port and read_instance(other).get("status") != "stopped"
                        and process.synchronize_status(other)["status"] != "stopped"):
                    return True
            except (ValueError, OSError):
                continue
        return False

    def before_start(self, path):
        if not self.listener:
            return
        try:
            if path == self.owner or port_of(path) == self.port:
                self.release()
        except ValueError:
            raise HTTPException(422, "server-port 설정을 확인하세요.")

    def wake(self, path, port, login):
        if (not self.listener or path != self.owner or port != self.port
                or path.name != rules.selected() or port_of(path) != port
                or process.SHUTTING_DOWN.is_set()):
            return "서버 상태가 변경되었습니다. 다시 접속하세요."
        if rules.is_start_restricted(path):
            return "현재는 접속 가능 시간이 아닙니다."
        if not login:
            return "대기 중 · 입장을 시도하면 서버가 켜집니다."
        self.release()
        try:
            process.start(path)
        except (HTTPException, OSError, ValueError):
            log.exception("Could not wake %s", path.name)
            return "서버를 시작할 수 없습니다. 관리자에게 문의하세요."
        return "서버를 켜고 있습니다. 잠시 후 다시 접속해 주세요."

    async def client(self, path, port, reader, writer):
        if len(self.clients) >= 64:
            writer.close()
            return
        task = asyncio.current_task()
        self.clients.add(task)
        try:
            def appearance():
                try:
                    info = listing(path)
                    if rules.is_start_restricted(path):
                        info["motd"] = None
                    return info
                except (OSError, ValueError):
                    return {}
            await protocol.respond(reader, writer, lambda login: self.wake(path, port, login), appearance)
        finally:
            self.clients.discard(task)

    def reset_idle(self, path):
        self.idle.pop(path, None)
        self.next_probe.pop(path, None)
        probe = self.probes.pop(path, None)
        if probe:
            probe.cancel()

    async def probe(self, path, port, pid):
        try:
            count = await protocol.online(port)
            config = rules.load_rules(path)
            if count or not config.idle_minutes or port_of(path) != port or self.busy_port(path, port, paths()):
                self.idle.pop(path, None)
                return
            current = process.synchronize_status(path)
            if current.get("shutdown_error") or current["status"] != "running" or current.get("supervisor_pid") != pid:
                self.idle.pop(path, None)
                return
            now = time.monotonic()
            since = self.idle.setdefault(path, now)
            if now - since >= config.idle_minutes * 60:
                process.stop(path)
                self.idle.pop(path, None)
        except Exception:
            # A missing or uncertain count is never evidence of an empty server.
            self.idle.pop(path, None)
            log.debug("Cannot verify player count for %s", path.name, exc_info=True)

    def apply(self, path, status, config, now):
        if status.get("shutdown_error") or status["status"] not in ("running", "starting"):
            self.reset_idle(path)
            return
        if rules.restricted(config, now):
            self.reset_idle(path)
            process.stop(path)
            return
        if status["status"] != "running" or not config.idle_minutes:
            self.reset_idle(path)
        elif (time.monotonic() >= self.next_probe.get(path, 0)
              and (path not in self.probes or self.probes[path].done())):
            self.next_probe[path] = time.monotonic() + 5
            self.probes[path] = asyncio.create_task(self.probe(path, port_of(path), status.get("supervisor_pid")))
        if status["status"] == "running":
            warn(path, config, now)

    async def refresh(self):
        async with self.lock:
            target = rules.selected()
            now = datetime.now(timezone.utc)
            servers = paths()
            for old in self.next_probe.keys() - set(servers):
                self.reset_idle(old)
            candidate = None
            state = "missing" if target else "off"
            for path in servers:
                try:
                    config = rules.load_rules(path)
                    if not (config.limited or config.idle_minutes or path.name == target):
                        self.reset_idle(path)
                        continue
                    status = process.synchronize_status(path)
                    self.apply(path, status, config, now)
                    if path.name == target:
                        if status.get("shutdown_error"):
                            state = "unavailable"
                        elif status["status"] == "stopped":
                            candidate = (path, self.check_port(path))
                        else:
                            state = "active"
                except HTTPException:
                    if path.name == target:
                        state = "unavailable"
                except Exception:
                    log.exception("Cannot evaluate access policy for %s", path.name)
            if candidate and candidate == (self.owner, self.port) and self.listener:
                return
            self.release()
            self.state = state
            if not candidate or process.SHUTTING_DOWN.is_set():
                return
            path, port = candidate
            if self.busy_port(path, port, servers):
                self.state = "unavailable"
                return
            try:
                self.listener = await asyncio.start_server(
                    lambda r, w: self.client(path, port, r, w), "0.0.0.0", port,
                    limit=4096, backlog=32)
                self.owner, self.port, self.state = path, port, "listening"
            except OSError:
                self.state = "unavailable"

    async def run(self):
        try:
            while True:
                try:
                    await self.refresh()
                except Exception:
                    self.release()
                    log.exception("Cannot refresh server automation")
                await asyncio.sleep(2)
        finally:
            self.release()
            for task in [*self.clients, *self.probes.values()]:
                task.cancel()
            await asyncio.gather(*self.clients, *self.probes.values(), return_exceptions=True)
            self.probes.clear()
            self.next_probe.clear()
            self.idle.clear()


manager = Automation()
