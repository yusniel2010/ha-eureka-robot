"""Local Eureka robot integration."""

import logging
import os
from pathlib import Path

import voluptuous as vol
from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_HOST
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.service import async_register_platform_entity_service

from .cloud import (
    CONF_BROKER,
    CONF_CERTIFICATE,
    CONF_CLOUD_MAP,
    CONF_DEVICE_ID,
    CONF_REGION,
    CONF_SN8,
    CONF_USER_ID,
    DEFAULT_BROKER,
    EurekaCloudMap,
    certificate_path,
    write_certificate,
)
from .const import DOMAIN, PLATFORMS
from .coordinator import EurekaCoordinator
from .frontend import CARD_PATH, CARD_URL, async_register_card_resource
from .protocol.client import EurekaClient
from .util import is_mac, mac_for_host

_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    """Register actions and serve the bundled card once per HA process."""
    async_register_platform_entity_service(
        hass,
        DOMAIN,
        "clean_rooms",
        entity_domain="vacuum",
        schema={
            vol.Required("rooms"): vol.All(
                [vol.All(int, vol.Range(min=1, max=255))], vol.Length(min=1, max=10)
            ),
            vol.Optional("repeats", default=1): vol.All(int, vol.Range(min=1, max=3)),
        },
        func="async_clean_rooms",
    )
    url = CARD_PATH
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(
                url, str(Path(__file__).parent / "www/eureka-robot-card.js"), True
            )
        ]
    )
    await async_register_card_resource(hass)
    add_extra_js_url(hass, CARD_URL)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    coordinator = EurekaCoordinator(hass, entry, EurekaClient(entry.data[CONF_HOST]))
    await coordinator.async_config_entry_first_refresh()
    await _async_migrate_unique_id_to_mac(hass, entry)
    entry.runtime_data = coordinator
    await _async_start_cloud_map(hass, entry, coordinator)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_async_options_updated))
    return True


async def _async_start_cloud_map(hass: HomeAssistant, entry: ConfigEntry, coordinator) -> None:
    """Optional experimental live map; local control never depends on it."""
    options = entry.options
    path = certificate_path(hass, entry.entry_id)
    if not options.get(CONF_CLOUD_MAP) or not options.get(CONF_CERTIFICATE) or not options.get(CONF_DEVICE_ID):
        await hass.async_add_executor_job(_remove_file, path)
        return
    try:
        await hass.async_add_executor_job(write_certificate, path, options[CONF_CERTIFICATE])
        cloud = EurekaCloudMap(
            hass, entry.entry_id, coordinator, path,
            options[CONF_DEVICE_ID], options.get(CONF_BROKER) or DEFAULT_BROKER,
            (options.get(CONF_REGION, ""), options.get(CONF_USER_ID, ""), options.get(CONF_SN8, ""))
            if options.get(CONF_USER_ID) else None,
        )
        await cloud.async_start()
    except Exception:  # noqa: BLE001 - the map is optional
        _LOGGER.warning("Eureka cloud map could not start", exc_info=True)
        return
    coordinator.cloud = cloud
    entry.async_on_unload(cloud.async_stop)


async def _async_options_updated(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def _async_migrate_unique_id_to_mac(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Older entries used the IP as unique_id; switch to the MAC once it is known."""
    if is_mac(entry.unique_id):
        return
    mac = await hass.async_add_executor_job(mac_for_host, entry.data[CONF_HOST])
    if mac and not any(
        other.unique_id == mac
        for other in hass.config_entries.async_entries(DOMAIN)
        if other.entry_id != entry.entry_id
    ):
        hass.config_entries.async_update_entry(entry, unique_id=mac)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.async_add_executor_job(_remove_file, certificate_path(hass, entry.entry_id))


def _remove_file(path: str) -> None:
    try:
        os.remove(path)
    except FileNotFoundError:
        pass
