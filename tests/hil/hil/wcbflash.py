"""A WCB's app written with esptool, the way the Wizard's and Intellex's Update write it: the image into app0 (0x10000)
and the core's boot_app0.bin into otadata (0xe000), which selects app0 - nothing else. The bootloader, the partition
table, NVS and the sequence store stay as they are, which is the whole point for suites/s54_upgrade.py: a board moved
from the released firmware to this one keeps everything a user's board would.

write_set writes a whole image set instead - bootloader, partition table, otadata, app - the way the Config Tool's full
update does when it moves a board with 8 MB of flash or more onto the 8 MB table (upgrade.to_8mb_table). Still never NVS.

The port is handed to esptool and taken back with hil/intellex.py handed_over, which proves the board answers ?VERSION
afterwards. ncflash.guard_writes refuses any argv that would write elsewhere or erase.
"""
import os
import tempfile
import time

from . import ncflash

APP0_AT, OTADATA_AT = ncflash.APP0_AT, ncflash.OTADATA_AT

# write_set: a whole image set, the way the Config Tool's full update writes it (Wizard/flasher.js Step 3a-2 to 3c):
# the bootloader (0x1000 on the classic ESP32, 0x0 on the S3), the partition table, otadata erased to 0xFF (the
# bootloader then picks app0) and the app - never NVS (0x9000), which keeps the board's settings. The one erase allowed is
# wcbfs, the 4 MB above 0x400000 that only the 8 MB table names: what a board never given that table holds there.
SET_WRITES = frozenset((0x0, 0x1000, 0x8000, OTADATA_AT, APP0_AT))
WCBFS_AT, WCBFS_LEN = 0x400000, 0x400000
BLANK_OTADATA = b"\xff" * ncflash.OTADATA_LEN
BANNER = r"^Booting up the Wireless Communication Board"


def _check_set(images):
    """ValueError unless `images` ({address: bytes}) is a set write_set may write: only SET_WRITES, each image what its
    address takes (an ESP image's 0xE9 magic for a bootloader and the app, the partition table's 0xAA50 first entry,
    otadata's 8 KB of 0xFF)."""
    bad = sorted(hex(a) for a in images if a not in SET_WRITES)
    if bad:
        raise ValueError(f"write_set would write {bad}; it writes only {sorted(hex(a) for a in SET_WRITES)}")
    for addr, data in images.items():
        ok = (data == BLANK_OTADATA if addr == OTADATA_AT
              else data[:2] == b"\xaa\x50" if addr == 0x8000
              else len(data) > 1024 and data[0] == 0xE9)
        if not ok:
            raise ValueError(f"the image for 0x{addr:x} is not what that address takes ({len(data)} bytes, "
                             f"starts {data[:4].hex()})")


def write_set(bench, device, images, erase_wcbfs=False, timeout=600):
    """Write `images` ({address: bytes}) to `device` in one esptool connection, first erasing wcbfs when erase_wcbfs ->
    every line of the board's first boot afterwards. esptool leaves the chip in its loader (--after no-reset); the port
    is then taken back and the board reset into its app through the auto-reset circuit (RTS with DTR low, as esptool's
    hard reset does), so that first boot - where a new partition table's store is set up and moved into - is read
    whole, which a reset by esptool before the port is open loses. AssertionError when esptool fails or the board does
    not answer ?VERSION within 45 s of the reset."""
    from .serialdev import usb_jtag_reset
    from .wcb import WCB
    _check_set(images)
    port = bench.cfg["devices"][device]["port"]
    paths, failure = [], None
    try:
        for addr in sorted(images):
            fd, path = tempfile.mkstemp(prefix=f"wcb-{addr:x}-", suffix=".bin")
            with os.fdopen(fd, "wb") as f:
                f.write(images[addr])
            paths.append((addr, path))
        bench.close_device(device)
        base = ["--chip", "auto", "-p", port, "--before", "default-reset", "--after", "no-reset"]
        if erase_wcbfs:
            rc, out = ncflash.run_esptool(base + ["erase-region", f"0x{WCBFS_AT:x}", f"0x{WCBFS_LEN:x}"], timeout=timeout)
            if rc != 0:
                failure = f"esptool could not erase {device}'s wcbfs (exit {rc}): {out.strip().splitlines()[-3:]}"
        if failure is None:
            argv = base + ["write-flash", "-z", "--flash-mode", "keep", "--flash-freq", "keep", "--flash-size", "keep"]
            for addr, path in paths:
                argv += [f"0x{addr:x}", path]
            rc, out = ncflash.run_esptool(argv, timeout=timeout)
            if rc != 0:
                failure = f"esptool could not write {device}'s image set (exit {rc}): {out.strip().splitlines()[-3:]}"
    finally:
        for _, path in paths:
            try:
                os.remove(path)
            except OSError:
                pass
    # Back from the loader whatever happened: a failed write left the chip in it, on whatever it held before.
    dev = bench.dev(device)
    mark = dev.mark()
    usb_jtag_reset(dev)
    try:
        dev.expect(BANNER, timeout=30, since=mark)
    except Exception as e:  # noqa: BLE001 - named with esptool's failure below
        raise AssertionError(f"{failure + '; ' if failure else ''}{device} printed no boot banner after the reset: {e}") \
            from None
    end = time.monotonic() + 45
    while True:
        time.sleep(1.5)
        try:
            WCB(dev).version()
            break
        except AssertionError:
            if time.monotonic() > end:
                raise AssertionError(f"{failure + '; ' if failure else ''}{device} booted but did not answer ?VERSION "
                                     f"within 45 s") from None
    if failure:
        raise AssertionError(failure)
    return dev.since(mark)


def write_argv(port, app, otadata):
    """esptool: app0 and otadata, one connection, through the classic auto-reset circuit (DTR/RTS) - a WCB is not the
    S3 native USB that NaviCore's write_argv is for. --chip auto: the WCBs are ESP32 and ESP32-S3."""
    return ["--chip", "auto", "-p", port, "--before", "default-reset", "--after", "hard-reset", "write-flash", "-z",
            "--flash-mode", "keep", "--flash-freq", "keep", "--flash-size", "keep",
            f"0x{APP0_AT:x}", app, f"0x{OTADATA_AT:x}", otadata]


def write_app(bench, device, image, timeout=300):
    """Write `image` (bytes) as `device`'s app -> the tail of esptool's output. AssertionError when esptool fails; the
    board is then still on whatever it ran (esptool verifies before it resets)."""
    from .intellex import handed_over
    fd, path = tempfile.mkstemp(prefix="wcb-app-", suffix=".bin")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(image)
        with handed_over(bench, device) as port:
            argv = ncflash.guard_writes(write_argv(port, path, ncflash.boot_app0_path()))
            rc, out = ncflash.run_esptool(argv, timeout=timeout)
        tail = "\n".join(out.strip().splitlines()[-4:])
        if rc != 0:
            raise AssertionError(f"esptool could not write {device}'s app (exit {rc}): {tail}")
        return tail
    finally:
        try:
            os.remove(path)
        except OSError:
            pass
