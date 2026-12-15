"""Decode an explicitly imported map snapshot offline, not a live map source.

The stock LAN status API does not provide these grids or paths. A decoded
snapshot must retain its original timestamp/source when displayed.
"""
import base64
import binascii
import zlib
from dataclasses import dataclass

MAX_CELLS = 1_048_576
MAX_TRACK_BYTES = 4_000_000
MAX_POINTS = 200_000


def _inflate(encoded: str, limit: int) -> bytes:
    if not isinstance(encoded, str) or len(encoded) > 6_000_000:
        raise ValueError("Encoded snapshot is too large")
    try:
        data = base64.b64decode(encoded, validate=True)
        decoder = zlib.decompressobj()
        raw = decoder.decompress(data, limit + 1)
    except (binascii.Error, zlib.error, ValueError) as err:
        raise ValueError("Invalid compressed snapshot") from err
    if len(raw) > limit or not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
        raise ValueError("Truncated or oversized snapshot")
    return raw


@dataclass(frozen=True)
class MapGrid:
    width: int
    height: int
    min_x: int
    min_y: int
    cells: bytes

    @property
    def room_ids(self) -> tuple[int, ...]:
        return tuple(sorted(set(self.cells) - {0, 255}))


def decode_map(value: str) -> MapGrid:
    if not isinstance(value, str) or len(value) > 6_000_000:
        raise ValueError("Invalid map snapshot")
    fields = value.split()
    if len(fields) != 7 or fields[0] != "info_map":
        raise ValueError("Unsupported map header")
    try:
        bounds = list(map(int, fields[2:6]))
    except ValueError as err:
        raise ValueError("Invalid map bounds") from err
    min_x, min_y, max_x, max_y = bounds
    width, height = max_x - min_x + 1, max_y - min_y + 1
    if any(not 0 <= n <= 65535 for n in bounds) or width <= 0 or height <= 0 or width * height > MAX_CELLS:
        raise ValueError("Invalid map dimensions")
    cells = _inflate(fields[6], width * height)
    if len(cells) != width * height:
        raise ValueError("Map grid size does not match dimensions")
    return MapGrid(width, height, min_x, min_y, cells)


def decode_track(value: str) -> list[list[tuple[int, int, int]]]:
    """Keep point tags opaque. Tag2400 breaks paths; it is not a position.

    Coordinates share the map grid's frame. Tags are vendor path classes,
    not heading angles and not a claim about how much floor is clean.
    """
    try:
        text = _inflate(value, MAX_TRACK_BYTES).decode("ascii")
        fields = text.rstrip(",").split(",") if text else []
        points = list(map(int, fields))
    except (UnicodeError, ValueError) as err:
        raise ValueError("Invalid track snapshot") from err
    if len(points) % 3 or len(points) // 3 > MAX_POINTS:
        raise ValueError("Unsupported track length")
    segments, current = [], []
    for i in range(0, len(points), 3):
        x, y, tag = points[i:i + 3]
        if any(not 0 <= n <= 65535 for n in (x, y, tag)):
            raise ValueError("Track coordinates out of range")
        if tag == 2400:
            if current:
                segments.append(current)
                current = []
        else:
            current.append((x, y, tag))
    if current:
        segments.append(current)
    return segments
