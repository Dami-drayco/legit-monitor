"""
Pulls hardware identity (serial number, brand, model, hostname) using WMI -
the same Windows-native source the C# version used. The `wmi` package is
just a friendly Python wrapper around the same COM API .NET's
System.Management talks to, so the queries below map almost 1:1 to the
original C# ManagementObjectSearcher calls.

Install: pip install wmi pywin32
"""

import socket
from dataclasses import dataclass
import wmi


@dataclass
class DeviceInfo:
    serial_number: str
    manufacturer: str
    model: str
    hostname: str


class DeviceInfoService:
    def __init__(self):
        self._cached = None

    def get_device_info(self) -> DeviceInfo:
        if self._cached is not None:
            return self._cached
        c = wmi.WMI()
        serial = "UNKNOWN-SERIAL"
        try:
            bios = c.Win32_BIOS()[0]
            if bios.SerialNumber:
                serial = bios.SerialNumber.strip()
        except Exception:
            pass
        manufacturer = "UNKNOWN-BRAND"
        model = "UNKNOWN-MODEL"
        try:
            system = c.Win32_ComputerSystem()[0]
            manufacturer = (system.Manufacturer or manufacturer).strip()
            model = (system.Model or model).strip()
        except Exception:
            pass
        self._cached = DeviceInfo(
            serial_number=serial,
            manufacturer=manufacturer,
            model=model,
            hostname=socket.gethostname(),
        )
        return self._cached
