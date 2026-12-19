"""Small Java Edition status client and sleeping-server responder."""
import asyncio
import json
import struct


def varint(value):
    value &= 0xffffffff
    data = bytearray()
    while value > 127:
        data.append((value & 127) | 128)
        value >>= 7
    data.append(value)
    return bytes(data)


def string(text):
    data = text.encode()
    return varint(len(data)) + data


def packet(payload):
    return varint(len(payload)) + payload


async def integer(reader):
    value = 0
    for shift in range(0, 35, 7):
        byte = (await reader.readexactly(1))[0]
        value |= (byte & 127) << shift
        if byte < 128:
            if value > 0xffffffff:
                break
            return value
    raise ValueError("Invalid VarInt")


async def frame(reader, limit=2048):
    size = await integer(reader)
    if not 0 < size <= limit:
        raise ValueError("Unexpected packet size")
    data = asyncio.StreamReader()
    data.feed_data(await reader.readexactly(size))
    data.feed_eof()
    return data


async def text(reader, limit):
    size = await integer(reader)
    if size > limit:
        raise ValueError("Oversized string")
    return (await reader.readexactly(size)).decode()


async def online(port):
    async with asyncio.timeout(3):
        reader, writer = await asyncio.open_connection("127.0.0.1", port)
        try:
            hello = b"\x00" + varint(-1) + string("localhost") + struct.pack(">H", port) + b"\x01"
            writer.write(packet(hello) + packet(b"\x00"))
            await writer.drain()
            data = await frame(reader, 131072)
            if await integer(data) != 0:
                raise ValueError("Missing status response")
            result = json.loads(await text(data, 131067))
            count = result["players"]["online"]
            if type(count) is not int or count < 0:
                raise ValueError("Invalid online count")
            return count
        finally:
            writer.close()


async def respond(reader, writer, handle, appearance=None):
    """Only a Login Start may wake Java. Status requests are read-only."""
    try:
        async with asyncio.timeout(5):
            hello = await frame(reader)
            if await integer(hello) != 0:
                return
            version = await integer(hello)
            await text(hello, 1024)
            await hello.readexactly(2)
            intent = await integer(hello)
            if intent not in (1, 2) or not hello.at_eof():
                return
            request = await frame(reader)
            if await integer(request) != 0:
                return
            if intent == 1:
                if not request.at_eof():
                    return
                payload = {"version": {"name": "MArchitect", "protocol": version},
                           "players": {"max": 0, "online": 0},
                           "description": {"text": handle(False)}}
                if appearance:
                    info = await asyncio.to_thread(appearance)
                    if info.get("motd"):
                        payload["description"]["text"] = info["motd"][:512]
                    if info.get("icon"):
                        payload["favicon"] = info["icon"]
            else:
                name = await text(request, 64)
                if not 1 <= len(name.strip()) <= 16:
                    return
                payload = {"text": handle(True)}
            writer.write(packet(b"\x00" + string(json.dumps(payload, ensure_ascii=False))))
            await writer.drain()
            if intent == 1:
                ping = await frame(reader, 9)
                if await integer(ping) == 1:
                    writer.write(packet(b"\x01" + await ping.readexactly(8)))
                    await writer.drain()
    except (OSError, asyncio.IncompleteReadError, TimeoutError, ValueError):
        pass
    finally:
        writer.close()
