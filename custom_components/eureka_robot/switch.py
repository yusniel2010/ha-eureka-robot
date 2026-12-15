"""Read-back-driven official cleaning and station preferences."""
from homeassistant.components.switch import SwitchEntity
from .entity import EurekaEntity

KEYS = ("carpet_boost", "auto_drying", "smart_auto_empty")

async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([EurekaPreferenceSwitch(entry.runtime_data, entry, key) for key in KEYS])

class EurekaPreferenceSwitch(EurekaEntity, SwitchEntity):
    def __init__(self, coordinator, entry, key):
        super().__init__(coordinator, entry, key)
        self.key = key
        self._attr_translation_key = key

    @property
    def is_on(self):
        return getattr(self.coordinator.data, self.key)

    @property
    def available(self):
        return super().available and self.is_on is not None

    async def async_turn_on(self, **kwargs):
        await self.coordinator.command(self.key, True)

    async def async_turn_off(self, **kwargs):
        await self.coordinator.command(self.key, False)
