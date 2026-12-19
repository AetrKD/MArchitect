"""Minecraft list appearance shared by Java and the wake listener."""
import base64
import io
import os
import re
import tempfile
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

from fastapi import HTTPException
from PIL import Image

from modules.instance_store import MAINTENANCE, instance_lock, read_instance, write_instance

DEFAULT = "A Minecraft Server"
ICON_LIMIT = 2 * 1024 * 1024
KEY = re.compile(r"^[ \t\f]*motd(?=$|[ \t\f:=])[ \t\f]*[=:]?[ \t\f]*")
ESCAPE = re.compile(r"\\(?:u([0-9a-fA-F]{4})|(.))")


def decode(value):
    def unescape(match):
        if match[1]:
            return chr(int(match[1], 16))
        return {"n": "\n", "t": "\t", "r": "\r", "f": "\f"}.get(match[2], match[2])
    text = ESCAPE.sub(unescape, value)
    return text.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace")


def encode(text):
    # ASCII escapes work with both UTF-8 and legacy Java property loaders.
    units = text.encode("utf-16-be")
    result = []
    for i in range(0, len(units), 2):
        n = int.from_bytes(units[i:i+2], "big")
        if n == 10:
            result.append(r"\n")
        elif n == 92:
            result.append(r"\\")
        elif 32 < n < 127 or (n == 32 and i):
            result.append(chr(n))
        else:
            result.append(f"\\u{n:04x}")
    return "".join(result)


def properties(path):
    file = path / "server.properties"
    if file.is_symlink():
        raise ValueError("Invalid properties path")
    raw = file.read_bytes() if file.is_file() else b""
    lines = re.findall(r"[^\r\n]*(?:\r\n|\r|\n|$)", raw.decode("utf-8", "surrogateescape"))
    value, other = None, []
    i = 0
    while i < len(lines):
        start = i
        logical = lines[i].rstrip("\r\n")
        i += 1
        if not logical.lstrip().startswith(("#", "!")):
            while (len(logical) - len(logical.rstrip("\\"))) % 2 and i < len(lines):
                logical = logical[:-1] + lines[i].lstrip(" \t\f").rstrip("\r\n")
                i += 1
        key = KEY.match(logical)
        if key:
            value = decode(logical[key.end():])
        else:
            other.extend(lines[start:i])
    return value, "".join(other).encode("utf-8", "surrogateescape")


@lru_cache(maxsize=16)
def normalize_icon(content):
    try:
        with Image.open(io.BytesIO(content), formats=["PNG"]) as image:
            if image.size != (64, 64):
                raise ValueError
            png = io.BytesIO()
            image.convert("RGBA").save(png, format="PNG")
            return png.getvalue()
    except (OSError, ValueError, Image.DecompressionBombError) as error:
        raise ValueError("Invalid 64x64 PNG") from error


def icon_bytes(path):
    file = path / "server-icon.png"
    if file.is_symlink() or not file.is_file() or file.stat().st_size > ICON_LIMIT:
        return None
    try:
        return normalize_icon(file.read_bytes())
    except (ValueError, OSError):
        return None


def listing(path):
    value, _ = properties(path)
    png = icon_bytes(path)
    return {"motd": value, "icon": "data:image/png;base64," + base64.b64encode(png).decode() if png else None}


def replace(file, content):
    with tempfile.NamedTemporaryFile(dir=file.parent, delete=False) as tmp:
        temp = Path(tmp.name)
        try:
            tmp.write(content)
            tmp.close()
            os.replace(temp, file)
        finally:
            temp.unlink(missing_ok=True)


def save_listing(path, motd=None, icon=None, remove=False):
    if motd is not None and (len(motd) > 256 or motd.count("\n") > 1 or "\r" in motd or "\0" in motd):
        raise HTTPException(422, "서버 설명은 두 줄, 256자까지 입력하세요.")
    if icon is not None:
        if remove or len(icon) > ICON_LIMIT:
            raise HTTPException(422, "아이콘 파일을 확인하세요.")
        try:
            icon = normalize_icon(icon)
        except ValueError:
            raise HTTPException(422, "올바른 64 × 64 PNG 파일을 선택하세요.") from None
    with instance_lock(path):
        if str(path.resolve()) in MAINTENANCE:
            raise HTTPException(409, "파일 작업이 끝난 뒤 저장하세요.")
        instance = read_instance(path)
        if motd is not None:
            file = path / "server.properties"
            if file.is_symlink():
                raise HTTPException(409, "서버 설정 경로를 확인하세요.")
            _, rest = properties(path)
            newline = b"\r\n" if b"\r\n" in rest else b"\n"
            if rest and not rest.endswith((b"\n", b"\r")):
                rest += newline
            replace(file, rest + b"motd=" + encode(motd if motd.strip() else DEFAULT).encode() + newline)
        if icon is not None or remove:
            file = path / "server-icon.png"
            if remove:
                file.unlink(missing_ok=True)
                instance.pop("server_icon_updated_at", None)
            else:
                replace(file, icon)
                instance["server_icon_updated_at"] = datetime.now(timezone.utc).isoformat()
            write_instance(path, instance)
        return instance
