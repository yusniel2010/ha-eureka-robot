"""Live map image (optional cloud map stream)."""
from homeassistant.components.image import ImageEntity
from homeassistant.core import callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from .cloud import signal_map_updated
from .entity import EurekaEntity


async def async_setup_entry(hass, entry, async_add_entities):
    cloud = entry.runtime_data.cloud
    if cloud is not None:
        async_add_entities([EurekaMapImage(hass, entry.runtime_data, entry, cloud)])


class EurekaMapImage(EurekaEntity, ImageEntity):
    _attr_translation_key = "map"
    _attr_content_type = "image/png"

    def __init__(self, hass, coordinator, entry, cloud):
        EurekaEntity.__init__(self, coordinator, entry, "map")
        ImageEntity.__init__(self, hass)
        self._cloud = cloud
        self._entry_id = entry.entry_id

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self.async_on_remove(
            async_dispatcher_connect(self.hass, signal_map_updated(self._entry_id), self._updated)
        )

    @callback
    def _updated(self) -> None:
        if self._cloud.updated is not None:
            self._attr_image_last_updated = self._cloud.updated
        self.async_write_ha_state()

    @property
    def extra_state_attributes(self):
        # Stay available while connecting so the card can say what is happening.
        return {
            "eureka_role": "map",
            "cloud_connected": self._cloud.connected,
            "cloud_error": self._cloud.error,
            **self._cloud.meta,
        }

    async def async_image(self) -> bytes | None:
        return self._cloud.image
