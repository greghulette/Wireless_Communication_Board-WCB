"""A board on a released firmware, updated to this one: does everything it held come through?

Every user's board is on the release this firmware replaces. The HIL suites run this firmware on boards configured by
this firmware, so nothing else tests that path. Here W2 is made into such a user's board - the released app (git: the
tag's Code/bin, so no download), a factory reset on it (?ERASE,NVS), its own config replayed line by line onto the
release, and a set of sequences of every shape the release stores - and then updated the way the Wizard and Intellex
update a board: the app only, over USB (hil/wcbflash.py). The release's own ?backup before is the user's config; this
firmware's ?backup after must hold all of it, and the sequences must be in the sequence store whole.

upgrade.from_release starts from the release users have (RELEASE_TAG, 7.1.2 since 2026-10-28). upgrade.from_6_2_1 keeps
the first test's starting point, 6.2.1 (Greg's pre-merge check for 7.0, 2026-10-15), for a board that skipped 7.x: its
sequences are in NVS and move into the store at the first boot.

upgrade.to_8mb_table is the other half of an update: on a board with 8 MB of flash or more, the Config Tool's Update
finds the 8 MB partition table in the build, sees the board's min_spiffs table differ, and writes the whole set -
bootloader, table, app (Wizard/flasher.js Step 3a-2, 3b) - and the first boot moves the 128 KB store's sequences into
wcbfs (WCB_SeqStore.cpp moveSmallStoreIn). W1 (16 MB) is put on 7.1.2's own image set with wcbfs erased, factory-reset,
given its config and a nearly full store, and written the way the Config Tool writes it.

Afterwards the board is put back on this firmware with its own config, the way intellex.flash_w2_factory puts it back
(?HW and a boot, WDP off, the Maestro table cleared, every line of its chain, WDP on, a boot, its learned peers), inside
config_guard over every WCB. A chain carries the mesh password and WiFi credentials: it is read from its board and given
back to that board only, never noted.
"""
import glob
import os
import re
import subprocess
import time

from hil import wcbflash
from hil.checkpoint import redact_token
from hil.intellex import REPO
from hil.runner import Skip, test
from hil.wcb import WCB, group_tokens
from suites.common import config_guard, token
from suites.s27_identity_destructive import _learned_peers
from suites.s31_password_erase import _replay, _replayable

RELEASE_TAG = "v7.1.2_281458ROCT2026"      # the release users have: what this firmware replaces
OLDER_TAG = "v6.2.1_021242RSEP2026"        # the last 6.x, which kept sequences in NVS
BUILDS = {"esp32": "wcb-esp32-meshq", "esp32s3": "wcb-esp32s3-meshq"}   # results/builds/<dir>/WCB.ino.bin: the bench image

# Sequences of every shape a user has: many short ones, a chain of steps joined by '^', commas inside the value, a key
# of the full 15 characters - and a long one, stored separately (LONG_TRIES).
SEQS = ([(f"upg{i:02d}", f";S1UPG{i:02d}") for i in range(1, 21)]
        + [("upgchain", ";S1UPGA^;t500^;S1UPGB^;t500^;S2UPGC"),
           ("upgcomma", ";S1UPG,with,commas"),
           ("upgkey15charsxx", ";S1UPGKEY15")])
# The longest the release takes. 7.x's file store takes 3,999 characters (SEQ_VALUE_MAX). 6.2.1's ceiling is NVS's
# 4,000-byte string, but a string that long needs a whole empty NVS page, and on a board in use there often is none:
# 6.2.1 answered "Failed to store sequence 'upglong' (NVS write rejected)" for 3,999 characters on W2 (run
# 20261015-143515) - a real limit users meet. So the longest of these the release accepts is the one carried across.
LONG_KEY = "upglong"
LONG_TRIES = (3999, 2000, 1000)


def _chip(tokens, board="W2"):
    """ESP32 or ESP32-S3 from the chain's ?HW (wcb_pin_map: hardware 3.x is the S3)."""
    hw = token(tokens, "?HW,")
    try:
        return "esp32s3" if int(hw.split(",")[1]) >= 30 else "esp32"
    except (AttributeError, IndexError, ValueError):
        raise Skip(f"{board}'s chain names no hardware version ({hw!r}): cannot tell which image it takes")


def _tag_bin(tag, suffix, least):
    """Code/bin/WCB_<version>_main_<suffix> as the release `tag` published it -> its bytes."""
    name = f"Code/bin/WCB_{tag[1:]}_main_{suffix}"
    r = subprocess.run(["git", "-C", REPO, "show", f"{tag}:{name}"], capture_output=True, timeout=60)
    if r.returncode != 0 or len(r.stdout) < least:
        raise Skip(f"the released file {tag}:{name} is not in this repo's history")
    return r.stdout


def _release_image(tag, chip):
    return _tag_bin(tag, f"{'ESP32S3' if chip == 'esp32s3' else 'ESP32'}.bin", 100_000)


def _current_bin(suffix):
    """The one Code/bin/WCB_*_<suffix> this checkout's CI build left -> its bytes: what the Config Tool built from this
    branch fetches (the 8 MB partition table and the bootloader declaring 8 MB do not change with the app)."""
    found = sorted(glob.glob(os.path.join(REPO, "Code", "bin", f"WCB_*_{suffix}")))
    if len(found) != 1:
        raise Skip(f"Code/bin holds {len(found)} files named WCB_*_{suffix}, not one: {[os.path.basename(f) for f in found]}")
    return open(found[0], "rb").read()


def _bench_image(chip, running, board="W2"):
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "results", "builds", BUILDS[chip],
                        "WCB.ino.bin")
    try:
        data = open(path, "rb").read()
    except OSError:
        raise Skip(f"no bench image at {path}: build it (the WCB build into results/builds/{BUILDS[chip]})")
    if running.encode() not in data:
        raise Skip(f"results/builds/{BUILDS[chip]}/WCB.ino.bin is not the firmware {board} runs ({running}): rebuild "
                   f"it, or the test would leave {board} on another build")
    return data


def _verb(t):
    """A config line named for a report: its command and first field (?MAESTRO,REMOTE), redacted - a credential's line
    (?EPASS, the WiFi lines) gives its verb only."""
    short = ",".join(t.split(",")[:2])
    return short if redact_token(t) == t and redact_token(short) == short else t.split(",")[0]


def _seqs(tokens):
    """{key: value} of the ?SEQ,SAVE lines in a chain (its '^'-joined steps put back together)."""
    out = {}
    for t in group_tokens(tokens):
        m = re.match(r"^\?SEQ,SAVE,([^,]+),(.*)$", t, re.S | re.I)
        if m:
            out[m.group(1)] = m.group(2)
    return out


# The boot banner both firmwares print (WCB.ino setup). The harness's wait_boot waits for a later setup line this
# firmware prints and the release does not, and WCB.reboot for this firmware's deferred "Reboot queued": neither
# works on the release, which restarts 2 s after a legacy ?reboot and after its ?ERASE,NVS's quiet window.
BANNER = r"^Booting up the Wireless Communication Board"


def _wait_up(w, mark, timeout=45.0):
    """The board rebooted since `mark` and answers ?VERSION again (whichever firmware) -> its version."""
    w.dev.expect(BANNER, timeout=timeout, since=mark)
    end = time.monotonic() + 20
    while True:
        time.sleep(1.5)                       # the USB reader's start delay drops what comes sooner
        try:
            return w.version()
        except AssertionError:
            if time.monotonic() > end:
                raise


def _reboot_any(w):
    m = w.dev.mark()
    w.dev.send("?reboot")
    return _wait_up(w, m)


def _onto(w, tokens, hw):
    """A board fresh from a factory reset given `tokens`: the pin map and a boot first, WDP off and the Maestro table
    cleared while the lines go in, WDP back, a boot -> the lines refused (redacted)."""
    w.run(hw)
    _reboot_any(w)
    w.run("?WDP,OFF")
    w.run("?MAESTRO,CLEAR,ALL", timeout=8)
    refused = _replay(w, tokens)
    if "?WDP,OFF" not in tokens:
        w.run("?WDP,ON")
    _reboot_any(w)
    return refused


_FROM = ("updated to this one the way the Wizard does it (app only, over USB) keeps everything: W2 on the release, "
         "factory-reset, its own config replayed and 24 sequences of every shape stored (20 short, a '^' chain, commas, a "
         "15-character key, and the longest the release takes of 3,999 / 2,000 / 1,000 characters); after the update "
         "every line of the release's ?backup is in this firmware's, and every sequence is whole and in the sequence "
         "store. W2 is put back after (destructive: a factory reset and two flashes)")


@test("upgrade.from_release", f"A board on the release users have ({RELEASE_TAG[1:]}) " + _FROM, needs=["wcb2"])
def from_release(bench):
    _from(bench, RELEASE_TAG)


@test("upgrade.from_6_2_1", f"A board that skipped 7.x, on {OLDER_TAG[1:]} with its sequences in NVS, " + _FROM,
      needs=["wcb2"])
def from_6_2_1(bench):
    _from(bench, OLDER_TAG)


def _from(bench, tag):
    test_id = "upgrade.from_release" if tag == RELEASE_TAG else "upgrade.from_6_2_1"
    release_version = tag[1:]
    w2 = WCB(bench.dev("wcb2"))
    running = w2.version()
    tokens = w2.backup_chain()[0]
    _replayable(tokens)
    hw, q = token(tokens, "?HW,"), token(tokens, "?WCBQ,")
    if hw is None or hw.upper() == "?HW,0" or q is None:
        raise Skip("W2's chain has no hardware version or ?WCBQ to restore")
    chip = _chip(tokens)
    new_image, rel_image = _bench_image(chip, running), _release_image(tag, chip)
    floor = int(q.split(",")[1])
    learned = _learned_peers(w2, floor)
    problems, notes = [], []
    with config_guard(bench, *bench.wcb_numbers()):
        on_release = False
        try:
            # 1. A user's board: the released app, a factory reset, its config, its sequences.
            wcbflash.write_app(bench, "wcb2", rel_image)
            on_release = True
            w2 = WCB(bench.dev("wcb2"))
            v = w2.version()
            if v != release_version:
                raise AssertionError(f"W2 runs {v} after writing the released app, not {release_version}")
            m = w2.dev.mark()
            w2.dev.send("?ERASE,NVS")
            _wait_up(w2, m)
            refused = _onto(w2, tokens, hw)
            if refused:
                notes.append(f"{len(refused)} line(s) of W2's chain the release refused (this firmware's own settings)")
            for k, val in SEQS:
                w2.run(f"?SEQ,SAVE,{k},{val}", timeout=8)
            stored_long = 0
            for n in LONG_TRIES:
                out = w2.run(f"?SEQ,SAVE,{LONG_KEY},;S1" + "L" * (n - 3), timeout=8)
                if not any("Failed to store" in x for x in out):
                    stored_long = n
                    break
            notes.append(f"the release stored a {stored_long}-character sequence" if stored_long
                         else "the release stored no long sequence (all of " + str(LONG_TRIES) + " refused)")
            rel_chain = w2.backup_chain()[0]
            rel_seqs = _seqs(rel_chain)
            lost = [k for k, val in SEQS if rel_seqs.get(k) != val]
            if lost:
                raise AssertionError(f"the release itself did not store {lost} whole: the starting point is wrong")

            # 2. The update: this firmware's app, nothing else.
            wcbflash.write_app(bench, "wcb2", new_image)
            on_release = False
            w2 = WCB(bench.dev("wcb2"))
            v = w2.version()
            if v != running:
                problems.append(f"W2 runs {v} after the update, not {running}")
            new_chain = w2.backup_chain()[0]
            new_grouped = group_tokens(new_chain)
            missing = [t for t in group_tokens(rel_chain)
                       if not t.upper().startswith(("?CHK", "?PEERSLIVE")) and t not in new_grouped]
            if missing:
                problems.append(f"{len(missing)} line(s) of the release's config are not in this firmware's after the "
                                f"update: {[_verb(t) for t in missing][:12]}")
            new_seqs = _seqs(new_chain)
            moved_wrong = [k for k, val in rel_seqs.items() if new_seqs.get(k) != val]
            if moved_wrong:
                problems.append(f"sequences not whole after the update: {moved_wrong[:10]}")
            store = next((x for x in w2.run("?NVS", timeout=8) if x.startswith("Sequences:")), "")
            mm = re.match(r"^Sequences: (\d+) in the sequence store", store)
            if not mm or int(mm.group(1)) != len(rel_seqs):
                problems.append(f"?NVS says {store!r}; expected all {len(rel_seqs)} sequences in the sequence store")
            bench.note(f"{test_id}: {release_version} -> {running}: {len(group_tokens(rel_chain))} config "
                       f"line(s), {len(rel_seqs)} sequence(s) on the release; after the update {len(missing)} line(s) "
                       f"missing, {len(moved_wrong)} sequence(s) not whole; {store}" + (f"; {'; '.join(notes)}" if notes
                                                                                         else ""))
        finally:
            # 3. W2 back: this firmware, its own config, its own sequences only, its learned peers.
            if on_release:
                wcbflash.write_app(bench, "wcb2", new_image)
            w2 = WCB(bench.dev("wcb2"))
            for k in [k for k, _ in SEQS] + [LONG_KEY]:
                w2.run(f"?SEQ,CLEAR,{k}", timeout=8)
            refused = _onto(w2, tokens, hw)
            if refused:
                problems.append("lines refused when W2 was put back: " + "; ".join(refused))
            for n in learned:
                w2.run(f"?WDP,ADD,{n}")
    now = _learned_peers(WCB(bench.dev("wcb2")), floor)
    if now != learned:
        problems.append(f"W2's learned peers after the restore: {now}, before: {learned}")
    assert not problems, "; ".join(problems)


# upgrade.to_8mb_table: sequences of 3,999 characters (SEQ_VALUE_MAX) fill the 7.1.2 store to within FILL_SLACK of its
# 32 KB file, so the move copies a store as full as a user's can be. Letters and digits only: no '^' or ',' to group.
SMALL_FILE_MAX = 32 * 1024
FILL_SLACK = 2048
FILL_LEN = 3999
MOVED = r"^\[SEQ\] Moved (\d+) sequence\(s\) \((\d+) bytes\) from the 128 KB store into wcbfs\."
FIRST_USE = r"^\[SEQ\] Setting up the large sequence store on wcbfs \(first use\)"


def _fill_value(i):
    return (f";S1FILL{i:02d}" + "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvwxyz" * 70)[:FILL_LEN]


def _store(w):
    """(count, bytes) from ?NVS's 'Sequences: N in the sequence store, x of y bytes' line, on 7.1.2 and on this
    firmware alike -> AssertionError naming the line when it is not there."""
    line = next((x.strip() for x in w.run("?NVS", timeout=8) if x.startswith("Sequences:")), "")
    m = re.match(r"^Sequences: (\d+) in the sequence store, (\d+) of (\d+) bytes", line)
    if not m:
        raise AssertionError(f"{w.dev.name}'s ?NVS store line is {line!r}")
    return int(m.group(1)), int(m.group(2))


def _seqget(w, key):
    """`key`'s value from ?SEQ,GET ('[MGMT:SEQVAL,n]key,OK,value', on 7.1.2 and on this firmware), None when NOTFOUND."""
    for x in w.run(f"?SEQ,GET,{key}", timeout=8):
        m = re.match(r"^\[MGMT:SEQVAL,\d+\]" + re.escape(key) + r",(OK|NOTFOUND),(.*)$", x.rstrip("\r\n"), re.S)
        if m:
            return m.group(2) if m.group(1) == "OK" else None
    raise AssertionError(f"?SEQ,GET,{key} printed no [MGMT:SEQVAL,...] line")


@test("upgrade.to_8mb_table", "A 16 MB board on 7.1.2 updated by the Config Tool gets the 8 MB partition table and keeps "
      "every sequence: W1 on 7.1.2's own image set (min_spiffs, wcbfs erased as on a board never given the 8 MB table), "
      "factory-reset, its config replayed, the 24 sequences of every shape and 3,999-character ones to within 2 KB of the "
      "32 KB store; then the set the Config Tool writes to a board with 8 MB or more (the 8 MB bootloader and table, this "
      "app, otadata erased). Its first boot sets up wcbfs and prints '[SEQ] Moved <n> sequence(s) (<bytes> bytes) from "
      "the 128 KB store into wcbfs.' with 7.1.2's count and bytes; ?VERSION names wcbfs; ?SEQ,GET gives every sequence "
      "back whole; every line of 7.1.2's ?backup is in this firmware's. W1 is put back after (destructive: a factory "
      "reset and two whole-set flashes)", needs=["wcb1"])
def to_8mb_table(bench):
    w1 = WCB(bench.dev("wcb1"))
    running = w1.version()
    store_line = next((x.strip() for x in w1.run("?VERSION") if x.startswith("Sequence store:")), "")
    if "partition wcbfs" not in store_line:
        raise Skip(f"W1 is not on the 8 MB table ({store_line!r}): the test needs a board with 8 MB of flash or more, "
                   f"and puts it back on that table")
    tokens = w1.backup_chain()[0]
    _replayable(tokens)
    hw, q = token(tokens, "?HW,"), token(tokens, "?WCBQ,")
    if hw is None or hw.upper() == "?HW,0" or q is None:
        raise Skip("W1's chain has no hardware version or ?WCBQ to restore")
    chip = _chip(tokens, "W1")
    if chip != "esp32":
        raise Skip("W1 is an ESP32-S3: this test writes the classic ESP32's image set (its bootloader at 0x1000)")
    new_app = _bench_image(chip, running, "W1")
    big = {0x1000: _current_bin("ESP32_boot_8MB.bin"), 0x8000: _current_bin("ESP32_part_8MB.bin"),
           wcbflash.OTADATA_AT: wcbflash.BLANK_OTADATA, wcbflash.APP0_AT: new_app}
    rel = {0x1000: _tag_bin(RELEASE_TAG, "ESP32_boot.bin", 10_000), 0x8000: _tag_bin(RELEASE_TAG, "ESP32_part.bin", 3072),
           wcbflash.OTADATA_AT: wcbflash.BLANK_OTADATA, wcbflash.APP0_AT: _release_image(RELEASE_TAG, chip)}
    release_version = RELEASE_TAG[1:]
    own = _seqs(tokens)
    floor = int(q.split(",")[1])
    learned = _learned_peers(w1, floor)
    problems, notes, fills = [], [], []
    with config_guard(bench, *bench.wcb_numbers()):
        on_big = True          # W1 holds the 8 MB set and this app, as it did before
        try:
            # 1. A user's 16 MB board on 7.1.2: the release's whole set, a factory reset, its config, a nearly full store.
            on_big = False     # from here on a failure puts the 8 MB set back, even one inside this write
            wcbflash.write_set(bench, "wcb1", rel, erase_wcbfs=True)
            w1 = WCB(bench.dev("wcb1"))
            v = w1.version()
            if v != release_version:
                raise AssertionError(f"W1 runs {v} after writing 7.1.2's image set, not {release_version}")
            m = w1.dev.mark()
            w1.dev.send("?ERASE,NVS")
            _wait_up(w1, m)
            refused = _onto(w1, tokens, hw)
            if refused:
                notes.append(f"{len(refused)} line(s) of W1's chain 7.1.2 refused (this firmware's own settings)")
            for k, val in SEQS:
                w1.run(f"?SEQ,SAVE,{k},{val}", timeout=8)
            rel_chain = w1.backup_chain()[0]         # before the fill: ?backup carries every sequence
            _, used = _store(w1)
            while used + FILL_LEN + 20 <= SMALL_FILE_MAX - FILL_SLACK:
                key, val = f"upgfill{len(fills):02d}", _fill_value(len(fills))
                out = w1.run(f"?SEQ,SAVE,{key},{val}", timeout=8)
                fills.append((key, val))
                n_now, grown = _store(w1)
                if grown <= used:
                    raise AssertionError(f"7.1.2 did not store {key} ({FILL_LEN} characters): {[x[:80] for x in out][-2:]}")
                used = grown
            want = dict(own)
            want.update(SEQS)
            want.update(fills)
            on_rel = {k: _seqget(w1, k) for k in want}
            wrong = [k for k in [k for k, _ in SEQS] + [k for k, _ in fills] if on_rel[k] != want[k]]
            if wrong:
                raise AssertionError(f"7.1.2 itself did not store {wrong} whole: the starting point is wrong")
            want = {k: val for k, val in on_rel.items() if val is not None}
            rel_n, rel_bytes = _store(w1)

            # 2. The Config Tool's update of a board with 8 MB or more: the 8 MB bootloader and table, this app.
            boot = [x.strip() for x in wcbflash.write_set(bench, "wcb1", big)]
            on_big = True
            w1 = WCB(bench.dev("wcb1"))
            first = any(re.match(FIRST_USE, x) for x in boot)
            moved = next((re.match(MOVED, x) for x in boot if re.match(MOVED, x)), None)
            seq_lines = [x[:160] for x in boot if x.startswith("[SEQ]")]
            if not first:
                problems.append(f"the first boot on the 8 MB table did not set up wcbfs as a first use: {seq_lines}")
            if not moved:
                problems.append(f"the first boot printed no 'Moved ... into wcbfs' line: {seq_lines}")
            elif (int(moved.group(1)), int(moved.group(2))) != (rel_n, rel_bytes):
                problems.append(f"the move says {moved.group(1)} sequence(s), {moved.group(2)} bytes; 7.1.2 held "
                                f"{rel_n}, {rel_bytes}")
            v = w1.version()
            if v != running:
                problems.append(f"W1 runs {v} after the update, not {running}")
            store_now = next((x.strip() for x in w1.run("?VERSION") if x.startswith("Sequence store:")), "")
            if "partition wcbfs" not in store_now:
                problems.append(f"?VERSION after the update: {store_now!r}")
            n_new, bytes_new = _store(w1)
            if (n_new, bytes_new) != (rel_n, rel_bytes):
                problems.append(f"?NVS after the update: {n_new} sequence(s), {bytes_new} bytes; 7.1.2 held {rel_n}, "
                                f"{rel_bytes}")
            not_whole = [k for k, val in want.items() if _seqget(w1, k) != val]
            if not_whole:
                problems.append(f"sequences not whole after the move: {not_whole[:10]}")
            for k, _ in fills:
                w1.run(f"?SEQ,CLEAR,{k}", timeout=8)
            new_grouped = group_tokens(w1.backup_chain()[0])
            missing = [t for t in group_tokens(rel_chain)
                       if not t.upper().startswith(("?CHK", "?PEERSLIVE")) and t not in new_grouped]
            if missing:
                problems.append(f"{len(missing)} line(s) of 7.1.2's config are not in this firmware's after the update: "
                                f"{[_verb(t) for t in missing][:12]}")
            bench.note(f"upgrade.to_8mb_table: {release_version} (min_spiffs) -> {running} (8 MB table): 7.1.2 held "
                       f"{rel_n} sequence(s), {rel_bytes} of {SMALL_FILE_MAX} bytes ({len(fills)} of {FILL_LEN} "
                       f"characters); first boot: {' | '.join(x for x in seq_lines if 'wcbfs' in x)[:400]}; "
                       f"{len(not_whole)} not whole, {len(missing)} config line(s) missing"
                       + (f"; {'; '.join(notes)}" if notes else ""))
        finally:
            # 3. W1 back: the 8 MB set and this firmware, its own config and sequences only, its learned peers.
            if not on_big:
                wcbflash.write_set(bench, "wcb1", big)
            w1 = WCB(bench.dev("wcb1"))
            for k in [k for k, _ in SEQS] + [k for k, _ in fills]:
                w1.run(f"?SEQ,CLEAR,{k}", timeout=8)
            refused = _onto(w1, tokens, hw)
            if refused:
                problems.append("lines refused when W1 was put back: " + "; ".join(refused))
            for n in learned:
                w1.run(f"?WDP,ADD,{n}")
    now = _learned_peers(WCB(bench.dev("wcb1")), floor)
    if now != learned:
        problems.append(f"W1's learned peers after the restore: {now}, before: {learned}")
    assert not problems, "; ".join(problems)
