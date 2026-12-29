"""Independent Linux launcher: FIFO input and file output survive API reloads."""
import json
import os
import tempfile
from pathlib import Path
import signal
import subprocess
import sys
import threading

from safe_shutdown import Shutdown


def main():
    fifo = sys.argv[1]
    descriptor = os.open(fifo, os.O_RDWR)
    process = subprocess.Popen(["/bin/sh", "./run.sh"], stdin=descriptor,
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                               text=True, encoding="utf-8", errors="replace", bufsize=1)
    os.close(descriptor)

    state = Path(".shutdown")
    lock = threading.Lock()

    def publish(phase):
        with tempfile.NamedTemporaryFile(mode="w", dir=".", delete=False) as output:
            json.dump(phase, output)
        os.replace(output.name, state)

    def send(command):
        try:
            fd = os.open(fifo, os.O_WRONLY | os.O_NONBLOCK)
            try:
                os.write(fd, (command + "\n").encode())
            finally:
                os.close(fd)
            return True
        except OSError:
            return False

    shutdown = Shutdown(send, publish)

    def collect():
        for line in process.stdout:
            try:
                sys.stdout.write(line)
                sys.stdout.flush()
                with lock:
                    shutdown.feed(line)
                if "Done (" in line:
                    Path(".server-ready").write_text(str(process.pid), encoding="ascii")
            except OSError:
                # Keep draining Java's pipe even if the log volume fills up.
                with lock:
                    shutdown.phase = "save_error"
                    shutdown.deadline = 0
                    try:
                        publish("save_error")
                    except OSError:
                        pass

    output = threading.Thread(target=collect, daemon=True)
    output.start()
    def forward(signum, _frame):
        if process.poll() is None:
            process.send_signal(signum)
    signal.signal(signal.SIGTERM, forward)
    signal.signal(signal.SIGINT, forward)
    while process.poll() is None:
        with lock:
            try:
                shutdown.poll()
                if not shutdown.deadline and state.is_file() and Path(".server-ready").exists():
                    with state.open("rb") as request:
                        if request.read(32) == b'"requested"':
                            shutdown.begin()
            except OSError:
                # A failed state write must never terminate the supervisor.
                shutdown.phase = "save_error"
                shutdown.deadline = 0
        try:
            process.wait(timeout=.5)
        except subprocess.TimeoutExpired:
            pass
    result = process.returncode
    output.join(timeout=2)
    sys.exit(result)


if __name__ == "__main__":
    main()
