"""Robot speaker volume, without optimistic state updates."""
from homeassistant.components.number import NumberEntity, NumberMode
from .entity import EurekaEntity

async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([EurekaVoiceVolume(entry.runtime_data, entry, "voice_volume")])

class EurekaVoiceVolume(EurekaEntity, NumberEntity):
    _attr_translation_key = "voice_volume"
    _attr_native_min_value = 0
    _attr_native_max_value = 99
    _attr_native_step = 1
    _attr_mode = NumberMode.SLIDER
    _attr_icon = "mdi:volume-high"

    @property
    def native_value(self):
        return self.coordinator.data.volume

    @property
    def available(self):
        return super().available and self.native_value is not None

    async def async_set_native_value(self, value):
        await self.coordinator.command("volume", int(value))
