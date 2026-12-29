"""Supervisor-owned shutdown protocol. Only fresh server console responses count."""
import re
import time

ANSI = re.compile(r"\x1b\[[0-9;]*m")
INFO = re.compile(
    r"^\[[^\]]+\] \[Server thread/INFO\](?: \[(?:minecraft/|net\.minecraft\.server\.(?:players\.|dedicated\.)?)?(?:MinecraftServer|DedicatedServer|Console|PlayerList)/?\])?: "
    r"|^\[\d\d:\d\d:\d\d INFO\]: "
)
KICK = "kick @a 서버 저장 후 종료합니다. 잠시 후 다시 접속해 주세요."
PLAYERS = re.compile(r"There are (\d+) of a max of \d+ players online:.*")
FAILURE = re.compile(
    r"(?:failed|unable|couldn't|could not|error|exception) (?:to |while )?(?:sav|writ|flush|serializ)"
    r"|no space left|read-only file system|IOException|OutOfMemoryError|Server Watchdog"
    r"|(?:ERROR|FATAL)\].*(?:playerdata|chunk|region|save|storage|inventory)", re.I
)


class Shutdown:
    def __init__(self, send, publish):
        self.send = send
        self.publish = publish
        self.phase = None
        self.deadline = 0
        self.probe_at = 0
        self.rechecks = 0
        self.dirty = False

    def change(self, phase, timeout=0):
        self.phase = phase
        self.deadline = time.monotonic() + timeout if timeout else 0
        self.publish(phase)

    def command(self, command):
        if not self.send(command):
            self.change("console_error")
            return False
        return True

    def begin(self):
        self.rechecks = 0
        self.dirty = False
        self.change("disconnecting", 20)
        if self.command("say [MArchitect] 서버 종료를 위해 접속을 종료하고 월드를 저장합니다."):
            if self.command(KICK):
                # Disconnect callbacks can run on a later tick.
                self.probe_at = time.monotonic() + 1

    def disconnect_again(self):
        # Never reuse a flush if a player could have interacted with the world.
        self.rechecks += 1
        if self.rechecks > 2:
            self.change("rejoined")
            return
        self.dirty = False
        self.change("disconnecting", 20)
        if self.command(KICK):
            self.probe_at = time.monotonic() + 1

    def poll(self):
        if self.deadline and time.monotonic() >= self.deadline:
            self.change("exit_pending" if self.phase == "exiting" else "timeout")
        elif self.phase == "disconnecting" and self.probe_at and time.monotonic() >= self.probe_at:
            self.probe_at = 0
            self.command("list")

    def feed(self, raw):
        if not self.deadline and self.phase != "exit_pending":
            return
        line = ANSI.sub("", raw).strip()
        match = INFO.match(line)
        message = line[match.end():] if match else ""
        if message.startswith(("<", "[", "* ")) or "[CHAT]" in line:
            return
        if FAILURE.search(line):
            self.change("save_error")
            return
        if message.endswith(" joined the game"):
            if self.phase in ("flushing", "saving"):
                # Consume the outstanding response before requesting a new flush.
                self.dirty = True
                self.command(KICK)
            elif self.phase in ("checking", "disconnecting"):
                self.disconnect_again()
            else:
                if self.command(KICK):
                    self.change("rejoined")
            return
        if self.phase in ("exiting", "exit_pending"):
            if message.endswith("All dimensions are saved") or (
                    "Server thread/INFO]" in line and line.endswith("All dimensions are saved")):
                self.change("saved")
            return
        count = PLAYERS.fullmatch(message)
        if count and not self.probe_at and self.phase in ("disconnecting", "checking"):
            if int(count[1]) and self.phase == "disconnecting":
                self.probe_at = time.monotonic() + 1
            elif int(count[1]):
                self.disconnect_again()
            elif self.phase == "disconnecting":
                self.change("saving", 120)
                self.command("execute unless entity @a run save-all flush")
            else:
                # Check again on the game thread in the same command as stop.
                self.change("exiting", 90)
                self.command("execute unless entity @a run stop")
        elif self.phase == "saving" and message.startswith("Saving the game"):
            self.change("flushing", 120)
        elif self.phase == "flushing" and message == "Saved the game":
            if self.dirty:
                self.disconnect_again()
            else:
                self.change("checking", 15)
                self.command("list")
