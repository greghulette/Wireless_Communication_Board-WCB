#!/usr/bin/env python3
"""The 8 MB flash artifacts, made from a finished build (Code/bin/build.sh calls this).

Every build compiles with the stock min_spiffs table (4 MB). For a board with 8 MB of flash or more the Wizard's
flasher writes these instead (Wizard/flasher.js):

  --out-table       partitions_8MB.csv as a partition table, by the core's own gen_esp32part.py. Its first six
                    entries must be byte-identical to the compiled min_spiffs table of EACH target, or this exits 1:
                    a row that moved would put NVS, an OTA slot or the old sequence store somewhere else on a board
                    that switches tables (docs/SEQUENCE_INVENTORY.md 3d).
  --out-esp32-boot  the classic ESP32's compiled bootloader with its header declaring 8 MB. The table reaches past
                    4 MB, and the app reads only as much flash as the bootloader's header declares (the core is
                    built without CONFIG_SPI_FLASH_SIZE_OVERRIDE). Made the way esptool's write-flash/merge-bin make
                    it: the size nibble of header byte 3 changed and the appended SHA-256 recomputed - every other
                    byte is the build's. (The S3 already ships 8 MB and 16 MB bootloaders, build.sh.)

Exits non-zero, writing nothing, if any check fails, so build.sh publishes nothing.
"""
import argparse
import hashlib
import os
import struct
import subprocess
import sys
import tempfile

ENTRY = 32                 # one partition table entry
ENTRY_MAGIC = b"\xaa\x50"
SIZE_8MB = 3               # ESP image header byte 3, high nibble: 2 = 4 MB, 3 = 8 MB, 4 = 16 MB


def die(msg):
    print(f"make_8mb_artifacts: ERROR: {msg}", file=sys.stderr)
    sys.exit(1)


def entries(table):
    out = []
    for i in range(0, len(table), ENTRY):
        e = table[i:i + ENTRY]
        if e[:2] != ENTRY_MAGIC:
            break
        out.append(e)
    return out


def describe(e):
    ptype, sub, off, size = struct.unpack_from("<BBII", e, 2)
    return e[12:28].split(b"\0")[0].decode(), ptype, sub, off, size


def make_table(gen, csv, compiled_tables):
    with tempfile.TemporaryDirectory() as td:
        out = os.path.join(td, "p8.bin")
        r = subprocess.run([sys.executable, gen, "-q", csv, out], capture_output=True, text=True)
        if r.returncode != 0:
            die(f"gen_esp32part failed on {csv}: {r.stderr.strip() or r.stdout.strip()}")
        table = open(out, "rb").read()
    new = entries(table)
    for path in compiled_tables:
        old = entries(open(path, "rb").read())
        if len(old) != 6:
            die(f"{path} has {len(old)} entries, not min_spiffs's 6")
        for i in range(6):
            if new[i] != old[i]:
                die(f"entry {i} ({describe(new[i])[0]}) of {csv} differs from {path}: rows 0-5 must not move")
    if len(new) != 7:
        die(f"{csv} makes {len(new)} entries, expected 7")
    label, ptype, sub, off, size = describe(new[6])
    if (label, ptype, off, size) != ("wcbfs", 1, 0x400000, 0x400000):
        die(f"entry 6 is {label} type {ptype} at {off:#x} size {size:#x}, expected wcbfs data at 0x400000 size 0x400000")
    return table


def esp32_image_data_len(img):
    """Length of an ESP32 image up to and including its checksum byte (where an appended SHA-256 starts)."""
    if img[0] != 0xE9:
        die("bootloader image has no 0xE9 magic")
    off = 24                                   # 8-byte header + 16-byte extended header
    for _ in range(img[1]):
        _addr, length = struct.unpack_from("<II", img, off)
        off += 8 + length
    off += 15 - (off % 16)                     # padding, then the checksum byte at the end of a 16-byte block
    return off + 1


def make_esp32_boot(path):
    img = bytearray(open(path, "rb").read())
    if (img[3] >> 4) == SIZE_8MB:
        return bytes(img)
    img[3] = (SIZE_8MB << 4) | (img[3] & 0x0F)
    if img[23] == 1:                           # hash_appended
        n = esp32_image_data_len(img)
        if n + 32 > len(img):
            die(f"{path}: the appended SHA-256 would run past the end of the file")
        img[n:n + 32] = hashlib.sha256(bytes(img[:n])).digest()
    return bytes(img)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--gen", required=True, help="the core's tools/gen_esp32part.py")
    ap.add_argument("--csv", required=True, help="Code/bin/partitions_8MB.csv")
    ap.add_argument("--compiled-table", action="append", required=True,
                    help="a target's compiled min_spiffs partitions.bin (give each target's)")
    ap.add_argument("--esp32-boot", required=True, help="the classic ESP32 build's bootloader.bin")
    ap.add_argument("--out-table", required=True)
    ap.add_argument("--out-esp32-boot", required=True)
    a = ap.parse_args()

    table = make_table(a.gen, a.csv, a.compiled_table)
    boot = make_esp32_boot(a.esp32_boot)
    with open(a.out_table, "wb") as f:
        f.write(table)
    with open(a.out_esp32_boot, "wb") as f:
        f.write(boot)
    print(f"make_8mb_artifacts: 8 MB table ({len(entries(table))} entries, rows 0-5 = min_spiffs) and "
          f"classic 8 MB bootloader written")


if __name__ == "__main__":
    main()
