"""Optional, experimental live map from the vendor cloud (MQTT with the account certificate).

Robot control stays local. This only reads the map stream, and only keeps it
alive while the robot is working (plus a short window after connecting, so a
docked robot still shows its last map).
"""
from __future__ import annotations

import logging
import os
import ssl
import time
from datetime import datetime, timedelta, timezone

import paho.mqtt.client as mqtt
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_track_time_interval

from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .map_render import render
from .protocol.midea_map import MIDEA_HOSTS, fetch_room_names
from .protocol.cloud_map import CloudMapState, stream_request

_LOGGER = logging.getLogger(__name__)

CONF_CLOUD_MAP = "cloud_map"
CONF_CERTIFICATE = "certificate"
CONF_DEVICE_ID = "cloud_device_id"
CONF_BROKER = "cloud_broker"
CONF_USER_ID = "cloud_user_id"
CONF_SN8 = "cloud_sn8"
CONF_REGION = "cloud_region"
CONF_PICTURE = "cloud_picture"
CONF_STATE_PICTURES = "cloud_state_pictures"
NAMES_INTERVAL = timedelta(minutes=30)
DEFAULT_BROKER = "connect-us-prod.mzrobo.com"
PRODUCT_ID = "750Y000R"
KEEPALIVE = timedelta(seconds=20)
WARMUP_SECONDS = 60
RENDER_INTERVAL = 2.0


def signal_map_updated(entry_id: str) -> str:
    return f"eureka_robot_map_{entry_id}"


def certificate_path(hass: HomeAssistant, entry_id: str) -> str:
    return hass.config.path(".storage", f"eureka_robot_{entry_id}.pem")


def write_certificate(path: str, pem: str) -> None:
    """Store the PEM next to HA's other private data, readable only by HA."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as handle:
        handle.write(pem.strip() + "\n")


def validate_certificate(pem: str, scratch_path: str) -> bool:
    """True when the text holds a client certificate and its private key."""
    if "BEGIN CERTIFICATE" not in pem or "PRIVATE KEY" not in pem:
        return False
    try:
        write_certificate(scratch_path, pem)
        ssl.create_default_context().load_cert_chain(scratch_path)
        return True
    except (ssl.SSLError, OSError, ValueError):
        return False
    finally:
        try:
            os.remove(scratch_path)
        except OSError:
            pass


class EurekaCloudMap:
    def __init__(self, hass: HomeAssistant, entry_id: str, coordinator, cert_path: str, device_id: str, broker: str, names_source: tuple[str, str, str] | None = None):
        self.hass = hass
        self.entry_id = entry_id
        self.coordinator = coordinator
        self.cert_path = cert_path
        self.device_id = device_id
        self.broker = broker
        self.names_source = names_source  # (region, user id, sn8) when signed in
        self.state = CloudMapState()
        self.image: bytes | None = None
        self.meta: dict = {}
        self.updated: datetime | None = None
        self.connected = False
        self.error: str | None = None
        self._client: mqtt.Client | None = None
        self._connected_at = 0.0
        self._last_render = 0.0
        self._render_pending = False
        self._streaming = False
        self._unsubs: list = []

    async def async_start(self) -> None:
        self._client = await self.hass.async_add_executor_job(self._build_client)
        self._client.connect_async(self.broker, 8883, keepalive=60)
        self._client.loop_start()
        self._unsubs.append(async_track_time_interval(self.hass, self._async_keepalive, KEEPALIVE))
        self._unsubs.append(self.coordinator.async_add_listener(self._robot_updated))
        if self.names_source:
            self.hass.async_create_task(self.async_refresh_names())
            self._unsubs.append(async_track_time_interval(self.hass, self._async_names_tick, NAMES_INTERVAL))

    def _build_client(self) -> mqtt.Client:
        client = mqtt.Client(
            mqtt.CallbackAPIVersion.VERSION2,
            client_id=f"ha_eureka_{os.urandom(8).hex()}",
        )
        context = ssl.create_default_context()
        context.load_cert_chain(self.cert_path)
        client.tls_set_context(context)
        client.reconnect_delay_set(5, 300)
        client.on_connect = self._on_connect
        client.on_disconnect = self._on_disconnect
        client.on_connect_fail = self._on_connect_fail
        client.on_message = self._on_message
        return client

    async def async_stop(self) -> None:
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()
        if self._client is not None:
            client, self._client = self._client, None
            await self.hass.async_add_executor_job(self._shutdown, client)

    @staticmethod
    def _shutdown(client: mqtt.Client) -> None:
        client.disconnect()
        client.loop_stop()

    # paho thread callbacks
    def _on_connect(self, client, userdata, flags, reason, properties=None):
        if reason.is_failure:
            _LOGGER.warning("Eureka cloud map connection refused: %s", reason)
            self.hass.loop.call_soon_threadsafe(self._set_error, f"Cloud refused the connection ({reason})")
            return
        client.subscribe(f"map/{self.device_id}/up")
        self.hass.loop.call_soon_threadsafe(self._connected)

    def _on_connect_fail(self, client, userdata):
        _LOGGER.warning("Eureka cloud map could not reach %s:8883", self.broker)
        self.hass.loop.call_soon_threadsafe(self._set_error, "Cannot reach the cloud broker")

    def _on_disconnect(self, client, userdata, flags, reason, properties=None):
        self.hass.loop.call_soon_threadsafe(self._set_connected, False)

    def _on_message(self, client, userdata, message):
        self.hass.loop.call_soon_threadsafe(self._handle, message.payload)

    # event loop
    @callback
    def _connected(self) -> None:
        self._set_connected(True)
        self._connected_at = time.monotonic()
        self._send("start")

    @callback
    def _set_error(self, message: str) -> None:
        self.error = message
        async_dispatcher_send(self.hass, signal_map_updated(self.entry_id))

    @callback
    def _set_connected(self, value: bool) -> None:
        self.connected = value
        if value:
            self.error = None
        async_dispatcher_send(self.hass, signal_map_updated(self.entry_id))

    def _send(self, command: str) -> None:
        if self._client is not None and self.connected:
            self._client.publish(
                f"map/{self.device_id}/down",
                stream_request(self.device_id, PRODUCT_ID, command),
            )

    def _wanted(self) -> bool:
        status = self.coordinator.data
        working = status is not None and (status.active or status.has_task)
        return working or time.monotonic() - self._connected_at < WARMUP_SECONDS

    @callback
    def _async_keepalive(self, _now) -> None:
        if self._wanted():
            self._send("keepalive")

    @callback
    def _robot_updated(self) -> None:
        status = self.coordinator.data
        if status is not None and (status.active or status.has_task) and self.connected:
            # Restart the stream when work begins after it lapsed.
            if not self._streaming:
                self._send("start")
            self._streaming = True
        else:
            self._streaming = False

    @callback
    def _handle(self, payload: bytes) -> None:
        if not self.state.apply(payload):
            return
        if self._render_pending:
            return
        delay = max(0.0, RENDER_INTERVAL - (time.monotonic() - self._last_render))
        self._render_pending = True
        self.hass.loop.call_later(delay, lambda: self.hass.async_create_task(self._async_render()))

    async def _async_render(self) -> None:
        self._render_pending = False
        self._last_render = time.monotonic()
        try:
            result = await self.hass.async_add_executor_job(render, self.state)
        except Exception:  # noqa: BLE001 - a bad frame must not stop the stream
            _LOGGER.debug("Map render failed", exc_info=True)
            return
        if result is None:
            return
        self.image, self.meta = result
        self.updated = datetime.now(timezone.utc)
        async_dispatcher_send(self.hass, signal_map_updated(self.entry_id))

    async def _async_names_tick(self, _now) -> None:
        await self.async_refresh_names()

    async def async_refresh_names(self) -> None:
        """Room names as set in the official app (best effort; never blocks the map)."""
        region, user_id, sn8 = self.names_source
        base = MIDEA_HOSTS.get(region)
        if not base or not user_id or not sn8:
            return
        try:
            names = await fetch_room_names(
                async_get_clientsession(self.hass), base, self.device_id, user_id, sn8
            )
        except Exception:  # noqa: BLE001
            _LOGGER.debug("Could not read room names from the cloud", exc_info=True)
            return
        if names and names != self.coordinator.app_room_names:
            self.coordinator.app_room_names = names
            self.coordinator.async_update_listeners()
