"""Room names from the vendor's map service (optional; cloud sign-in only).

The app's map pages first get a short-lived token from `h5/login`, with the
device and user ids AES-encrypted using a constant key from the app's own
(unpacked) panel code and the request id as IV, then read `map/list`.
"""
from __future__ import annotations

import base64
import json
import time
import uuid

import aiohttp
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

MIDEA_HOSTS = {"na": "https://api-ca.midea.com"}
KEY = b"Midea@@iot-video"
TIMEOUT = aiohttp.ClientTimeout(total=20)


def encrypt_field(text: str, request_id: int) -> str:
    """AES-128-CBC, PKCS7, key `KEY`, IV = the 16-digit request id as ASCII."""
    iv = str(request_id).encode()
    if len(iv) != 16:
        raise ValueError("Request id must have 16 digits")
    padder = padding.PKCS7(128).padder()
    data = padder.update(text.encode()) + padder.finalize()
    encryptor = Cipher(algorithms.AES(KEY), modes.CBC(iv)).encryptor()
    return base64.b64encode(encryptor.update(data) + encryptor.finalize()).decode()


def _headers(device_id: str, sn8: str, token: str | None = None) -> dict[str, str]:
    headers = {
        "Content-Type": "application/json",
        "nonce": uuid.uuid4().hex,
        "X-Timestamp": str(int(time.time() * 1000)),
        "x-mz-mfr": "meizhi",
        "X-SN8": sn8,
        "X-DEVICE-ID": device_id,
        "Cache-Control": "no-cache",
        "Accept": "application/json, text/plain, */*",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
        headers["X-Token"] = str(uuid.uuid4())
    return headers


async def _post(session, url, body, headers):
    async with session.post(url, json=body, headers=headers, timeout=TIMEOUT) as response:
        try:
            data = await response.json(content_type=None)
        except (aiohttp.ClientError, ValueError):
            data = None
        return response.status, data


def parse_room_names(maps) -> dict[int, str]:
    """Pick the map with real names; the app fills unused ids with letters A..Z."""
    best: dict[int, str] = {}
    candidates = [m for m in maps if isinstance(m, dict)]
    candidates.sort(key=lambda m: not m.get("isUsingMap"))
    for entry in candidates:
        try:
            raw = json.loads(entry.get("room") or "{}")
        except ValueError:
            continue
        names: dict[int, str] = {}
        for key, name in raw.items():
            if not (isinstance(name, str) and str(key).isdigit()):
                continue
            room = int(key)
            if name.strip() and name != chr(64 + room if 1 <= room <= 26 else 0):
                names[room] = name.strip()
        if len(names) > len(best):
            best = names
            if entry.get("isUsingMap"):
                break
    return best


async def fetch_room_names(session, base: str, device_id: str, user_id: str, sn8: str) -> dict[int, str]:
    """Room id -> name as set in the official app. Raises ValueError on any failure."""
    request_id = int(time.time() * 1000) * 1000
    status, data = await _post(
        session,
        f"{base}/api/h5/login",
        {
            "deviceId": encrypt_field(device_id, request_id),
            "userId": encrypt_field(user_id, request_id),
            "requestId": request_id,
        },
        _headers(device_id, sn8),
    )
    token = data.get("data") if isinstance(data, dict) else None
    if status != 200 or not isinstance(token, str):
        raise ValueError("Map service login failed")
    status, data = await _post(
        session,
        f"{base}/api/app2pro/m7/map/list",
        {"deviceId": device_id, "userId": user_id, "sn8": sn8, "homeId": user_id},
        _headers(device_id, sn8, token),
    )
    maps = data.get("data") if isinstance(data, dict) else None
    if status != 200 or not isinstance(maps, list):
        raise ValueError("Map list request failed")
    return parse_room_names(maps)
