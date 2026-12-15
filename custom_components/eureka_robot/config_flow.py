"""Configure a local robot without a cloud account."""

import ipaddress
import re

import voluptuous as vol
from homeassistant.components import network
from homeassistant.config_entries import ConfigEntry, ConfigFlow, OptionsFlow
from homeassistant.core import callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import (
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)
from homeassistant.const import CONF_HOST
from homeassistant.helpers.device_registry import format_mac

from .cloud import (
    CONF_BROKER,
    CONF_CERTIFICATE,
    CONF_CLOUD_MAP,
    CONF_DEVICE_ID,
    CONF_PICTURE,
    CONF_REGION,
    CONF_SN8,
    CONF_STATE_PICTURES,
    CONF_USER_ID,
    DEFAULT_BROKER,
    validate_certificate,
)
from .const import DOMAIN
from .protocol.client import EurekaClient
from .protocol.cloud_login import CloudAuthError, CloudError, CloudUnreachable, login
from .protocol.discovery import discover_networks, networks_from_adapters, parse_network
from .protocol.errors import EurekaError
from .util import is_mac, mac_for_host

TITLE = "Eureka J15 Pro Ultra"


def normalize_host(value: str) -> str:
    host = value.strip().lower().rstrip(".")
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        if (
            len(host) > 253
            or not host
            or any(
                not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", part)
                for part in host.split(".")
            )
        ):
            raise ValueError("Enter an IP address or hostname") from None
        return host


class EurekaConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return EurekaOptionsFlow()

    def __init__(self):
        self._scan_task = None
        self._candidates = []
        self._scan_network = ""
        self._scan_networks = []
        self._discovered_host = ""

    async def _unique_id_for(self, host):
        """MAC when the ARP cache knows it (stable across IP changes), else host."""
        return await self.hass.async_add_executor_job(mac_for_host, host) or host

    async def async_step_dhcp(self, discovery_info):
        host = discovery_info.ip
        await self.async_set_unique_id(format_mac(discovery_info.macaddress))
        self._abort_if_unique_id_configured(updates={CONF_HOST: host})
        if any(e.data[CONF_HOST] == host for e in self._async_current_entries()):
            return self.async_abort(reason="already_configured")
        try:
            await EurekaClient(host).status()
        except (EurekaError, OSError, TimeoutError):
            return self.async_abort(reason="not_eureka_robot")
        self._discovered_host = host
        self.context["title_placeholders"] = {"host": host}
        return await self.async_step_discovery_confirm()

    async def async_step_discovery_confirm(self, user_input=None):
        errors = {}
        if user_input is not None:
            if user_input.get("confirm_model"):
                return self.async_create_entry(
                    title=TITLE, data={CONF_HOST: self._discovered_host}
                )
            errors["base"] = "confirm_model"
        return self.async_show_form(
            step_id="discovery_confirm",
            data_schema=vol.Schema({vol.Required("confirm_model", default=False): bool}),
            description_placeholders={"host": self._discovered_host},
            errors=errors,
        )

    async def async_step_scan(self, user_input=None):
        """Infer networks from every enabled HA adapter; no CIDR form."""
        self._scan_networks = networks_from_adapters(
            await network.async_get_adapters(self.hass)
        )
        return await self._start_scan(self._scan_networks)

    async def _start_scan(self, networks):
        self._scan_networks = networks
        self._scan_task = self.hass.async_create_background_task(
            discover_networks(networks), "Eureka LAN discovery"
        )
        return await self.async_step_scan_progress()

    async def async_step_network(self, user_input=None):
        """Optional advanced fallback for routed networks, never the default."""
        errors = {}
        if user_input:
            try:
                subnet = parse_network(user_input["network"])
            except ValueError:
                errors["network"] = "invalid_network"
            else:
                self._scan_network = str(subnet)
                return await self._start_scan([self._scan_network])
        return self.async_show_form(
            step_id="network",
            data_schema=vol.Schema(
                {vol.Required("network", default=self._scan_network or ""): str}
            ),
            errors=errors,
        )

    async def async_step_scan_progress(self, user_input=None):
        if self._scan_task.done():
            try:
                self._candidates = self._scan_task.result()
            except (OSError, ValueError):
                self._candidates = []
            configured = {e.data[CONF_HOST] for e in self._async_current_entries()}
            found_any = bool(self._candidates)
            self._candidates = [
                host for host in self._candidates if host not in configured
            ]
            if found_any and not self._candidates:
                return self.async_abort(reason="already_configured")
            return self.async_show_progress_done(
                next_step_id="choose_device" if self._candidates else "no_devices"
            )
        return self.async_show_progress(
            step_id="scan_progress",
            progress_action="scanning",
            progress_task=self._scan_task,
            description_placeholders={
                "networks": ", ".join(self._scan_networks) or "—"
            },
        )

    async def async_step_no_devices(self, user_input=None):
        return self.async_show_menu(
            step_id="no_devices", menu_options=["scan", "manual", "network"]
        )

    async def async_step_choose_device(self, user_input=None):
        errors = {}
        if user_input:
            if not user_input.get("confirm_model"):
                errors["base"] = "confirm_model"
            elif user_input.get(CONF_HOST) not in self._candidates:
                errors["base"] = "cannot_connect"
            else:
                result = await self._form("user", {CONF_HOST: user_input[CONF_HOST]})
                if result["type"] != "form":
                    return result
                errors = result.get("errors", {})
        return self.async_show_form(
            step_id="choose_device",
            data_schema=vol.Schema(
                {
                    vol.Required(CONF_HOST): vol.In(self._candidates),
                    vol.Required("confirm_model", default=False): bool,
                }
            ),
            errors=errors,
        )

    async def async_step_manual(self, user_input=None):
        return await self._form("manual", user_input)

    async def _form(self, step_id, user_input):
        errors = {}
        entry = self._get_reconfigure_entry() if step_id == "reconfigure" else None
        if user_input is not None:
            try:
                host = normalize_host(user_input[CONF_HOST])
            except ValueError:
                errors[CONF_HOST] = "invalid_host"
            else:
                for configured in self._async_current_entries():
                    if (
                        configured.entry_id != (entry.entry_id if entry else None)
                        and configured.data[CONF_HOST] == host
                    ):
                        return self.async_abort(reason="already_configured")
                try:
                    await EurekaClient(host).status()
                except (EurekaError, OSError, TimeoutError):
                    errors["base"] = "cannot_connect"
                else:
                    unique_id = await self._unique_id_for(host)
                    if entry:
                        if (
                            is_mac(entry.unique_id)
                            and is_mac(unique_id)
                            and unique_id != entry.unique_id
                        ):
                            return self.async_abort(reason="wrong_device")
                        if not is_mac(unique_id) and is_mac(entry.unique_id):
                            unique_id = entry.unique_id
                        return self.async_update_reload_and_abort(
                            entry, data_updates={CONF_HOST: host}, unique_id=unique_id
                        )
                    await self.async_set_unique_id(unique_id)
                    self._abort_if_unique_id_configured(updates={CONF_HOST: host})
                    return self.async_create_entry(title=TITLE, data={CONF_HOST: host})
        default = entry.data[CONF_HOST] if entry else ""
        return self.async_show_form(
            step_id=step_id,
            data_schema=vol.Schema({vol.Required(CONF_HOST, default=default): str}),
            errors=errors,
        )

    async def async_step_user(self, user_input=None):
        if user_input is not None:
            return await self._form("user", user_input)
        return self.async_show_menu(step_id="user", menu_options=["scan", "manual"])

    async def async_step_reconfigure(self, user_input=None):
        return await self._form("reconfigure", user_input)


class EurekaOptionsFlow(OptionsFlow):
    """Experimental cloud map; local control never depends on it."""

    async def async_step_init(self, user_input=None):
        enabled = bool(self.config_entry.options.get(CONF_CLOUD_MAP))
        menu = ["sign_in", "certificate"] + (["disable"] if enabled else [])
        return self.async_show_menu(
            step_id="init",
            menu_options=menu,
            description_placeholders={"state": "on" if enabled else "off"},
        )

    async def async_step_sign_in(self, user_input=None):
        """Log in once to fetch the certificate. The password is never stored."""
        errors = {}
        if user_input is not None:
            try:
                creds = await login(
                    async_get_clientsession(self.hass),
                    user_input["email"].strip(),
                    user_input["password"],
                )
            except CloudAuthError:
                errors["base"] = "invalid_auth"
            except CloudUnreachable:
                errors["base"] = "cannot_connect"
            except CloudError:
                errors["base"] = "cloud_error"
            else:
                return self.async_create_entry(
                    data={
                        CONF_CLOUD_MAP: True,
                        CONF_DEVICE_ID: creds.device_id,
                        CONF_CERTIFICATE: creds.certificate,
                        CONF_BROKER: creds.broker,
                        CONF_REGION: creds.region,
                        CONF_USER_ID: creds.user_id,
                        CONF_SN8: creds.sn8,
                        CONF_PICTURE: creds.picture,
                        CONF_STATE_PICTURES: creds.state_pictures or {},
                    }
                )
        return self.async_show_form(
            step_id="sign_in",
            data_schema=vol.Schema(
                {
                    vol.Required("email"): TextSelector(
                        TextSelectorConfig(type=TextSelectorType.EMAIL)
                    ),
                    vol.Required("password"): TextSelector(
                        TextSelectorConfig(type=TextSelectorType.PASSWORD)
                    ),
                }
            ),
            errors=errors,
        )

    async def async_step_certificate(self, user_input=None):
        """Advanced: paste the account certificate yourself."""
        options = self.config_entry.options
        errors = {}
        if user_input is not None:
            pem = (user_input.get(CONF_CERTIFICATE) or "").strip() or options.get(CONF_CERTIFICATE, "")
            device_id = (user_input.get(CONF_DEVICE_ID) or "").strip()
            if not device_id.isdigit():
                errors[CONF_DEVICE_ID] = "invalid_device_id"
            elif not pem or not await self.hass.async_add_executor_job(
                validate_certificate,
                pem,
                self.hass.config.path(".storage", f"eureka_robot_{self.config_entry.entry_id}.check"),
            ):
                errors[CONF_CERTIFICATE] = "invalid_certificate"
            if not errors:
                return self.async_create_entry(
                    data={
                        CONF_CLOUD_MAP: True,
                        CONF_DEVICE_ID: device_id,
                        CONF_CERTIFICATE: pem,
                        CONF_BROKER: (user_input.get(CONF_BROKER) or DEFAULT_BROKER).strip(),
                    }
                )
        return self.async_show_form(
            step_id="certificate",
            data_schema=vol.Schema(
                {
                    vol.Required(CONF_DEVICE_ID, default=options.get(CONF_DEVICE_ID, "")): str,
                    # Never echo the stored key back into the form.
                    vol.Optional(CONF_CERTIFICATE): TextSelector(TextSelectorConfig(multiline=True)),
                    vol.Optional(CONF_BROKER, default=options.get(CONF_BROKER, DEFAULT_BROKER)): str,
                }
            ),
            errors=errors,
            description_placeholders={"has_certificate": "yes" if options.get(CONF_CERTIFICATE) else "no"},
        )

    async def async_step_disable(self, user_input=None):
        """Turn the map off and forget the stored certificate."""
        return self.async_create_entry(data={CONF_CLOUD_MAP: False})
