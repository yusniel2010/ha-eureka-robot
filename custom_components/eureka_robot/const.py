"""Integration constants."""

from homeassistant.const import Platform

DOMAIN = "eureka_robot"
PLATFORMS = [
    Platform.VACUUM,
    Platform.SENSOR,
    Platform.BINARY_SENSOR,
    Platform.BUTTON,
    Platform.SELECT,
    Platform.NUMBER,
    Platform.SWITCH,
    Platform.IMAGE,
]
VERSION = "0.9.1"
