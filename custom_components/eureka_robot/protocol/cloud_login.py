"""Eureka (RoboZone) cloud login for the optional live map.

Only used to fetch the per-account MQTT client certificate and the device id,
with a plaintext email/password login (no request signing). Robot control
never goes through here. Endpoints are from community reverse engineering of
the official app; see docs/eureka-api-findings.md.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass

import aiohttp

CLIENT_ID = "1301"
HOSTS = {
    "na": "https://naprod.mzrobo.com",
    "eu": "https://euprod.mzrobo.com",
    "global": "https://global.mzrobo.com",
}
WRONG_REGION = {"0051204", "0051213"}
BAD_CREDENTIALS = {"0051001", "0051002", "0051004"}
TIMEOUT = aiohttp.ClientTimeout(total=20)


class CloudError(Exception):
    """The cloud could not be reached or returned an unexpected answer."""


class CloudUnreachable(CloudError):
    """No HTTP answer at all."""


class CloudAuthError(CloudError):
    """The email or password was rejected."""


@dataclass
class CloudCredentials:
    certificate: str
    device_id: str
    broker: str
    region: str
    user_id: str = ""
    sn8: str = ""
    model: str = ""
    picture: str = ""
    state_pictures: dict | None = None


def _headers(token: str | None = None) -> dict[str, str]:
    headers = {
        "Accept-Language": "en",
        "nonce": uuid.uuid4().hex,
        "x-platform": "Android29",
        "x-app-version": "1.2.1.26101001",
        "x-app-env": "prod",
        "x-timezone-id": "UTC",
        "Content-Type": "application/json",
        "User-Agent": "okhttp/4.10.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def _error_code(data) -> str | None:
    if not isinstance(data, dict):
        return None
    code = data.get("errorCode")
    if code in (None, "", "0", 0):
        return None
    return str(code)


async def _json(response: aiohttp.ClientResponse):
    try:
        return await response.json(content_type=None)
    except (aiohttp.ClientError, ValueError):
        return None


async def _login_region(session, region, email, password) -> tuple[str, str | None, str] | None:
    """Return (access, refresh) tokens for this region, None to try the next, else raise."""
    url = f"{HOSTS[region]}/auth/login/email-password?clientId={CLIENT_ID}"
    try:
        async with session.post(
            url, json={"email": email, "password": password}, headers=_headers(), timeout=TIMEOUT
        ) as response:
            data = await _json(response)
            status = response.status
    except aiohttp.ClientError as err:
        raise CloudUnreachable("The Eureka cloud cannot be reached") from err
    code = _error_code(data)
    if status == 401 or code in BAD_CREDENTIALS:
        raise CloudAuthError((data or {}).get("msg") or "Wrong email or password")
    if code in WRONG_REGION:
        return None
    if status < 200 or status >= 300 or not isinstance(data, dict):
        raise CloudError(f"Login failed (HTTP {status})")
    if code:
        raise CloudError(f"Login failed ({code})")
    token = (data.get("data") or {}).get("accessToken")
    refresh = (data.get("data") or {}).get("refreshToken")
    if not token:
        raise CloudError("Login reply had no token")
    return token, refresh, str((data.get("data") or {}).get("userId") or "")


async def _fetch_certificate(session, host, token) -> tuple[str, str]:
    async with session.get(f"{host}/acl/user", headers=_headers(token), timeout=TIMEOUT) as response:
        data = await _json(response)
        if response.status != 200 or not isinstance(data, dict):
            raise CloudError("Could not read the account certificate")
    body = data.get("data") if isinstance(data.get("data"), dict) else data
    pem, key = body.get("certificatePem"), body.get("privateKey")
    broker = body.get("serverAddress") or "connect-us-prod.mzrobo.com"
    if not pem or not key:
        raise CloudError("The account has no MQTT certificate")
    certificate = pem.strip() + "\n" + key.strip() + "\n"
    return certificate, broker


async def _fetch_device(session, host, token) -> dict:
    url = f"{host}/app/devices?version=1&isShared=false"
    async with session.get(url, headers=_headers(token), timeout=TIMEOUT) as response:
        data = await _json(response)
        if response.status != 200:
            raise CloudError("Could not list the account devices")
    devices = data.get("data") if isinstance(data, dict) else data
    if not isinstance(devices, list) or not devices:
        raise CloudError("No robots found in the account")
    robots = [d for d in devices if isinstance(d, dict) and d.get("deviceId")]
    if not robots:
        raise CloudError("No robots found in the account")

    def is_j15(device) -> bool:
        product = device.get("product")
        return isinstance(product, dict) and "J15" in str(product.get("productModel", ""))

    return next((d for d in robots if is_j15(d)), robots[0])


async def login(session: aiohttp.ClientSession, email: str, password: str) -> CloudCredentials:
    """Log in, then fetch the MQTT certificate and the device id."""
    tokens = None
    region = ""
    unreachable = 0
    for candidate in HOSTS:
        try:
            tokens = await _login_region(session, candidate, email, password)
        except CloudUnreachable:
            unreachable += 1
            continue
        if tokens:
            region = candidate
            break
    if tokens is None:
        if unreachable == len(HOSTS):
            raise CloudUnreachable("The Eureka cloud cannot be reached")
        raise CloudAuthError("Account not found in any region")
    token, _refresh, user_id = tokens
    host = HOSTS[region]
    certificate, broker = await _fetch_certificate(session, host, token)
    device = await _fetch_device(session, host, token)
    product = device.get("product") if isinstance(device.get("product"), dict) else {}
    images = product.get("workStateImage") if isinstance(product.get("workStateImage"), dict) else {}
    return CloudCredentials(
        certificate,
        str(device["deviceId"]),
        broker,
        region,
        user_id=user_id,
        sn8=str(product.get("sn8") or ""),
        model=str(product.get("productModel") or ""),
        picture=str(product.get("bigPic") or images.get("defaultImage") or ""),
        state_pictures={k: v for k, v in images.items() if isinstance(v, str) and v.startswith("https://")},
    )
