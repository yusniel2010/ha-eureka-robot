"""Decode offsets confirmed by the vendor's J15 control panel tables."""

from dataclasses import dataclass

from .errors import EurekaProtocolError

WORK_STATES = {
    1: "returning",
    2: "charging",
    3: "return_paused",
    4: "charged",
    5: "cleaning",
    6: "paused",
    7: "stopped",
    8: "updating",
    9: "fault",
    10: "sleeping",
    11: "relocating",
    12: "exploring",
    13: "washing",
    14: "washing",
    15: "wash_paused",
    16: "drying",
    17: "manual",
    18: "on_station",
    19: "cruising",
    20: "cruise_paused",
    21: "explore_paused",
    22: "finding_station",
    23: "location_reminder",
}
# Station work the robot returns for during a task (water, mop wash, drain, dust).
MID_TASK_STATION = {2, 3, 9, 10, 11, 13}

STATION_STATES = {
    0: "idle",
    1: "charging",
    2: "filling_water",
    3: "washing",
    4: "drying",
    5: "air_drying",
    6: "error",
    7: "charged",
    8: "sleeping",
    9: "self_cleaning",
    10: "emptying",
    11: "cutting_hair",
    12: "waiting_to_charge",
    13: "draining",
}

# Vendor alert catalog: robot alerts are 01xx, station alerts FFxx.
ROBOT_FAULTS = {
    "0101": "dust_bin_missing",
    "0102": "wheel_suspended",
    "0103": "wheel_stuck",
    "0104": "side_brush_stuck",
    "0105": "roller_brush_stuck",
    "0107": "bumper_stuck",
    "0108": "radar_cover_stuck",
    "0109": "cliff_sensor_blocked",
    "010a": "battery_low",
    "010b": "tilted",
    "010c": "radar_blocked",
    "0110": "radar_stuck",
    "0111": "mop_disc_dropped",
    "0115": "mop_disc_stuck",
    "0118": "overheated",
    "0120": "hair_cut_failed",
    "012b": "recharge_failed",
    "0143": "recharge_failed",
    "0144": "recharge_failed",
    "0154": "cannot_leave_station",
    "0155": "trapped",
    "015d": "trapped",
    "0157": "robot_failure",
    "0158": "carpet_while_mopping",
    "0159": "no_go_zone",
    "015a": "no_go_zone",
    "015b": "no_go_zone",
    "015e": "mapping_fault",
    "0160": "narrow_area",
    "01a0": "radar_error",
    "01a4": "relocation_failed",
    "01a5": "robot_failure",
    "01a6": "robot_failure",
}
STATION_FAULTS = {
    "ff64": "station_bluetooth",
    "ff65": "mop_wash_failed",
    "ff69": "wash_tray_misplaced",
    "ff6a": "water_tank_empty",
    "ff6b": "task_interrupted",
    "ff6d": "air_dry_failed",
    "ff6f": "wash_tray_full",
    "ff72": "mop_disc_misplaced",
    "ff76": "water_filling_fault",
    "ff77": "drainage_fault",
    "ff79": "dust_bag_full",
    "ff7d": "station_communication",
    "ff81": "dust_bag_missing",
    "ff90": "wash_tray_full",
    "ff94": "dust_collection_failed",
    "ff95": "self_cleaning_fault",
    "ff96": "self_cleaning_fault",
    "ff97": "heater_fault",
    "ff98": "waste_tank_full",
    "ff99": "clean_tank_overfull",
}
WATER_SHORTAGE = "ff6a"


@dataclass(frozen=True)
class Status:
    work_status: int
    station_status: int
    battery: int | None
    fan: int
    water: int
    area: int | None = None
    clean_minutes: int | None = None
    has_mop: bool | None = None
    mop_mode: int | None = None
    robot_fault: str | None = None
    station_fault: str | None = None
    has_task: bool | None = False
    volume: int | None = None
    carpet_boost: bool | None = None
    auto_empty_frequency: int | None = None
    tray_clean_frequency: int | None = None
    auto_drying: bool | None = None
    smart_auto_empty: bool | None = None

    @property
    def activity(self) -> str | None:
        if self.work_status == 9 or self.station_status == 6:
            return "error"
        if self.work_status in (2, 4, 13, 14, 16, 18):
            # Back at the station mid-job to wash mops, refill or empty: the task goes on.
            if self.has_task and (
                self.work_status in (13, 14) or self.station_status in MID_TASK_STATION
            ):
                return "cleaning"
            return "docked"
        if self.work_status in (1, 22):
            return "returning"
        if self.work_status in (5, 11, 12, 19):
            return "cleaning"
        if self.work_status in (3, 6, 15, 20, 21):
            return "paused"
        if self.work_status in (7, 8, 10, 17, 23):
            return "idle"
        return None

    @property
    def active(self) -> bool:
        return self.activity in ("cleaning", "returning", "paused")


def decode_status(frame: bytes) -> Status:
    if (
        len(frame) < 49
        or frame[0] != 0xAA
        or frame[1] + 1 != len(frame)
        or frame[2] != 0xB8
        or sum(frame[1:]) & 0xFF
        or frame[9] not in (3, 4)
        or frame[10:13] != b"\xaa\x01\x01"
    ):
        raise EurekaProtocolError("Invalid status response")
    battery = frame[23]
    return Status(
        frame[13],
        frame[46],
        battery if battery <= 100 else None,
        frame[18],
        frame[20],
        volume=frame[21] if frame[21] <= 100 else None,
        carpet_boost=bool(frame[29]) if frame[29] in (0, 1) else None,
        auto_empty_frequency=frame[38] if frame[38] in (0, 1, 3, 5) else None,
        tray_clean_frequency=frame[67] if len(frame) > 68 and frame[67] in (0, 1, 3, 5) else None,
        auto_drying=bool(frame[66] & 16) if len(frame) > 67 else None,
        smart_auto_empty=bool(frame[80] & 2) if len(frame) > 81 else None,
        area=frame[19] + ((frame[32] & 15) << 8),
        clean_minutes=frame[24] + ((frame[32] >> 4) << 8),
        has_mop=bool(frame[28] & 1),
        mop_mode=frame[44],
        robot_fault=f"{frame[26]:02x}{frame[27]:02x}"
        if frame[26] in (1, 2, 3, 255) and frame[27]
        else None,
        station_fault=f"ff{frame[45]:02x}" if frame[45] else None,
        has_task=frame[47] in (1, 2) if frame[47] in (0, 1, 2) else None,
    )


def decode_rooms(frame: bytes) -> dict[int, str]:
    """Local room IDs; names are cloud metadata and are never invented."""
    if (
        len(frame) < 15
        or frame[0] != 0xAA
        or len(frame) != frame[1] + 1
        or frame[2] != 0xB8
        or sum(frame[1:]) & 255
        or frame[9] != 3
        or frame[10] != 0xAA
        or frame[11] not in (1, 2)
        or frame[12] != 0x28
    ):
        raise EurekaProtocolError("Invalid room response")
    count = frame[13]
    if frame[11] == 1:
        stride, start = 5, 15
    else:
        if len(frame) < 17:
            raise EurekaProtocolError("Truncated room response")
        stride, start = frame[15] or 8, 16
    if stride < 5 or (count and start + count * stride > len(frame) - 1):
        raise EurekaProtocolError("Truncated or unsupported room list")
    return {
        room: f"Room {room}"
        for i in range(count)
        if (room := frame[start + i * stride]) != 0
    }


def decode_mop_wash(frame: bytes) -> tuple[int, ...]:
    """Mop wash settings from the `aa 02 93` query (reply function `aa 01 93`).

    Fields: mode, wash area (m²), wash intensity, custom area, custom intensity.
    """
    if (len(frame) < 19 or frame[0] != 0xAA or frame[1] + 1 != len(frame)
        or frame[2] != 0xB8 or frame[9] != 3 or frame[10] != 0xAA
        or frame[11] not in (1, 2) or frame[12] != 0x93 or sum(frame[1:]) & 255):
        raise EurekaProtocolError("Invalid mop wash settings response")
    return tuple(frame[13:18])


def decode_drying_program(frame: bytes) -> str | None:
    """Read the existing program without assuming a default for unknown modes."""
    if (len(frame) < 15 or frame[0] != 0xAA or frame[1] + 1 != len(frame)
        or frame[2] != 0xB8 or frame[9] != 3 or frame[10:13] != b"\xaa\x01\x94"
        or sum(frame[1:]) & 255):
        raise EurekaProtocolError("Invalid drying settings response")
    return {5: "hot_2h", 6: "hot_3h", 7: "air_6h"}.get(frame[13])
