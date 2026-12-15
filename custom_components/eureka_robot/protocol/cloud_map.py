"""Live map stream state, fed by the vendor cloud's `map/{device}/up` MQTT topic.

Optional and experimental: the stock firmware publishes the live map and robot
track only to the cloud broker, and only while a client keeps the stream alive
with `start`/`keepalive` messages on `map/{device}/down`.
"""
import base64
import binascii
import json
import uuid
import zlib
from dataclasses import dataclass, field

from .map_snapshot import MapGrid, decode_map

MAX_TRACK_BYTES = 4_000_000
MAX_POINTS = 200_000
SEGMENT_BREAK = 2400


def stream_request(device_id: str, product_id: str, command: str) -> bytes:
    """Payload for `map/{device}/down`: `start` once, then `keepalive` every <30 s."""
    if command not in ("start", "keepalive"):
        raise ValueError("Unsupported map stream command")
    return json.dumps(
        {
            "nonce": uuid.uuid4().hex,
            "version": 1,
            "protocol": "map",
            "productId": product_id,
            "deviceId": device_id,
            "data": {"command": command, "countDown": 30},
        }
    ).encode()


def decode_binary_track(encoded: str) -> list[tuple[int, int, int]]:
    """Live tracks are base64 zlib of big-endian u16 `x, y, tag` triples."""
    try:
        data = base64.b64decode(encoded, validate=True)
        decoder = zlib.decompressobj()
        raw = decoder.decompress(data, MAX_TRACK_BYTES + 1)
    except (binascii.Error, zlib.error, ValueError) as err:
        raise ValueError("Invalid track data") from err
    if len(raw) > MAX_TRACK_BYTES or not decoder.eof or len(raw) % 6:
        raise ValueError("Invalid track length")
    return [
        (
            int.from_bytes(raw[i : i + 2], "big"),
            int.from_bytes(raw[i + 2 : i + 4], "big"),
            int.from_bytes(raw[i + 4 : i + 6], "big"),
        )
        for i in range(0, len(raw), 6)
    ]


@dataclass
class CloudMapState:
    grid: MapGrid | None = None
    points: list[tuple[int, int, int]] = field(default_factory=list)
    map_timestamp: int | None = None
    _chunks: dict[int, str] = field(default_factory=dict)

    @property
    def robot(self) -> tuple[int, int] | None:
        """Last reported track point: the robot's current position."""
        for x, y, tag in reversed(self.points):
            if tag != SEGMENT_BREAK:
                return x, y
        return None

    def apply(self, payload: bytes) -> bool:
        """Apply one `map/{device}/up` message. Returns True when the picture changed."""
        try:
            message = json.loads(payload)
            protocol, data = message["protocol"], message["data"]
        except (ValueError, KeyError, TypeError):
            return False
        if not isinstance(data, dict):
            return False
        if protocol == "map" and isinstance(data.get("fullMap"), str):
            try:
                grid = decode_map(data["fullMap"])
            except ValueError:
                return False
            changed = grid != self.grid
            self.grid, self.map_timestamp = grid, data.get("timestamp")
            return changed
        if protocol != "track":
            return False
        changed = False
        full, index = data.get("fullTrack"), str(data.get("fullTrackIndex") or "")
        if full and "-" in index:
            part, _, total = index.partition("-")
            if part.isdigit() and total.isdigit() and 1 <= int(part) <= int(total) <= 64:
                if int(part) == 1:
                    self._chunks = {}
                self._chunks[int(part)] = full
                if len(self._chunks) == int(total):
                    parts = [self._chunks.get(i, "") for i in range(1, int(total) + 1)]
                    points = None
                    try:  # one stream split across messages
                        points = decode_binary_track("".join(parts))
                    except ValueError:
                        try:  # or one stream per message
                            points = [p for chunk in parts for p in decode_binary_track(chunk)]
                        except ValueError:
                            points = None
                    self._chunks = {}
                    if points is not None:
                        self.points, changed = points[-MAX_POINTS:], True
        increment = data.get("incrementalTrack")
        if increment:
            try:
                points = decode_binary_track(increment)
            except ValueError:
                return changed
            if points and self.points and points[0] == self.points[-1]:
                points = points[1:]
            if points:
                self.points = (self.points + points)[-MAX_POINTS:]
                changed = True
        return changed
