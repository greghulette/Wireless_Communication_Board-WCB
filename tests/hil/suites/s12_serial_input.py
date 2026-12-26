"""Serial INPUT — bytes a device sends INTO WCB ports, injected by the probes.

Built from the verified serial_input specs. A test whose title starts "(should)" asserts the
INTENDED behaviour where the firmware has a probable bug, and fails until that is fixed; its
docstring names the code. Tests that change saved config run inside config_guard.

Markers are alphanumeric and start HIL: plain text from a port is broadcast to W2 and NaviCore,
and a ';' anywhere in a line diverts it into the timer engine.
"""
import re
import threading
import time
import zlib
from contextlib import contextmanager

from hil.links import SW_MAX_BAUD
from hil.probe import HW_ONLY_HEADERS, PROBE_LEVELRX_VERSION, SW_CHANNELS
from hil.runner import Skip, test
from hil.wcb import WCB
from suites.common import (Console, Watch, config_guard, link, marker, nonce, padded, prime, quiet_lines,
                           require_tokens, send_chunked, snapshot, token, usb_wcb, usb_wcb_number)
from suites.s18_etm_config_wdp import HOLD_BAUD, _hold_line


def _has(lines, text):
    return any(text in x for x in lines)


def _raw_attempts(w):
    lines = w.run("?STATS")
    for i, x in enumerate(lines):
        if x.startswith("Raw Data (Kyber Bridging):"):
            m = re.search(r"Attempts: (\d+)", lines[i + 1] if i + 1 < len(lines) else "")
            return int(m.group(1)) if m else 0
    return 0


# ============================================================ framing and line assembly
@test("input.cmd_to_usb", "A ? command typed on a port prints on USB, never back on a port", needs=["wcb1"])
def cmd_to_usb(bench):
    ports = [link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")]
    usb = usb_wcb(bench).dev
    prime(*ports)
    time.sleep(0.5)
    for src in ports:
        w = Watch(*ports)
        m = usb.mark()
        src.send(b"?VERSION\r")
        usb.expect(r"^Software Version: \S+", timeout=2, since=m)
        usb.expect(r"^End of Version", timeout=2, since=m)
        w.silent(*ports, window=1.0)


@test("input.line_cap_drops_whole", "A port line over 4096 characters is dropped whole with one '[SERIAL] S2: line longer than 4096 characters - dropped' line - its head does not run - and the next line on that port runs (re-scan #23)", needs=["wcb1"])
def line_cap_drops_whole(bench):
    """WCB coverage re-scan #23. processIncomingSerial appended every byte until a line end, so a device that never sent
    one could take the whole heap (about 19 KB in AP mode, CLAUDE.md rule 14). A line is capped now - 4 KB on S1-S5,
    32 KB on USB, where a whole ?backup chain is pasted - and an over-long one is dropped whole: its head, run alone,
    would have lost the ^?CHK that verifies a chain and cut its last token. The line is a ;S0 whose text runs past the
    cap, so a head that ran would print on USB."""
    s2 = link(bench, 1, "S2")
    usb = usb_wcb(bench)
    head, after = marker("h"), marker("n")
    prime(s2)
    time.sleep(0.5)
    m = usb.dev.mark()
    send_chunked(s2, f";S0{head}".encode() + b"X" * 4200 + b"\r")
    time.sleep(1.5)
    s2.send(f";S0{after}\r".encode())
    usb.dev.expect(rf"^{after}$", timeout=4, since=m)
    lines = [x.rstrip() for x in usb.dev.since(m)]
    assert "[SERIAL] S2: line longer than 4096 characters - dropped" in lines, f"no drop line: {lines[:6]}"
    assert not any(x.startswith(head) for x in lines), "the head of the over-long line ran"


@test("input.usb_long_chain_backpressure", "One USB line of 250 commands - more than the 200-slot command queue holds - runs every one: the serial reader waits for room instead of dropping tokens (re-scan #24)", needs=["wcb1"], links=[])
def usb_long_chain_backpressure(bench):
    """WCB coverage re-scan #24 (WCB-WP12 row 1 (f)). A pasted ?backup of more than 200 tokens lost everything past the
    queue's capacity, one "Command queue is full! Discarding command." line per token. enqueueCommand now lets the
    serial reader (serialCommandTask), and only it, wait for room: the loop task drains the queue, and the WiFi task
    never blocks (CLAUDE.md rule 11). Each token prints its own numbered marker on USB."""
    w = usb_wcb(bench)
    m = marker("b")
    wm = w.dev.mark()
    w.dev.send("^".join(f";S0{m}{k:03d}" for k in range(250)))
    w.dev.expect(rf"^{m}249$", timeout=20, since=wm)
    time.sleep(1.0)
    lines = [x.rstrip() for x in w.dev.since(wm)]
    got = [x for x in lines if x.startswith(m)]
    full = sum(1 for x in lines if x.startswith("Command queue is full"))
    assert not full, f"{full} token(s) dropped with 'Command queue is full'"
    assert got == [f"{m}{k:03d}" for k in range(250)], f"{len(got)} of 250 ran, in order: {got[:3]} ... {got[-3:]}"


def _stats_low_waits(w):
    """W1's ?STATS: (min free since boot, times serial input waited for the command queue's byte budget)."""
    out = w.run("?STATS", timeout=8)
    low = next((int(m.group(1)) for x in out for m in [re.search(r"min free since boot (\d+)", x)] if m), None)
    waits = next((int(m.group(1)) for x in out for m in [re.search(r"serial input waited (\d+) time", x)] if m), 0)
    return low, waits


# Bytes a held 40-line burst may take off W1's low. With the budget: 4,216 (run 20261223-203256) - the 2 KB budget, the
# 363-character hold line as the reader's String, its queue copy and the loop's copy (~1.5 KB), the line waiting in the
# reader. Without it the 40 queued copies alone are ~5.6 KB (~140 B each), ~7.8 KB with the rest.
QUEUE_BURST_SLACK = 5000


@test("input.usb_burst_held_to_queue_bytes", "With W1's loop held ~6 s by a slow ;S3 line, 40 USB lines of ~120 characters all run, in order, once it ends, none discarded: the serial reader waited for the command queue's 2 KB byte budget (?STATS 'Command queue: serial input waited N time(s)' rises) instead of queuing them all, and W1's min free heap since boot (restarted first) fell no more than 5 KB in the burst (~7.8 KB with the lines queued whole)", needs=["wcb1"], links=["W1S3"])
def usb_burst_held_to_queue_bytes(bench):
    """Heap probe 2026-12-23 (run 20261223-194650): with W1's loop held, 40 typed lines of ~120 characters each sat in
    the command queue as their own heap copies (200 slots, any length) - ~5.5 KB, and W1's lowest point of the run, 2,288
    bytes free with a WebSocket client on its access point. enqueueCommand now holds serial input to
    COMMAND_QUEUE_SERIAL_BYTES (WCB_Storage.h, 2 KB) of queued heap: past it the serial reader waits for the loop, as it
    already did for a slot, and the bytes wait in the UART's ring (8 KB on USB), allocated anyway. The loop is held as
    ws.drop_reports holds it (S3 at s18's HOLD_BAUD); W1 is restarted first so 'min since boot' is this burst's."""
    w = usb_wcb(bench)
    base_s3 = token(snapshot(bench, 1), "?BAUD,S3,") or "?BAUD,S3,9600"
    bm = w.reboot()
    w.dev.expect(r"^\[WS\] command endpoint ready|^\[WIFI\] |^Booting up", timeout=15, since=bm)
    time.sleep(3.0)
    tag = marker("U")
    try:
        if not any(f"Baud rate for Serial3 updated to {HOLD_BAUD}" in x for x in w.run(f"?BAUD,S3,{HOLD_BAUD}")):
            raise AssertionError(f"setup: ?BAUD,S3,{HOLD_BAUD} did not confirm")
        low0, waits0 = _stats_low_waits(w)
        m = w.dev.mark()
        w.dev.send(_hold_line(6.0))                          # holds W1's loop ~6 s, printing nothing
        time.sleep(0.5)
        for k in range(40):
            w.dev.send(f";S0{tag}{k:02d}{'z' * 100}")
        try:
            w.dev.expect(rf"^{tag}39z", timeout=40, since=m)
        except AssertionError:
            pass                                             # counted below
        time.sleep(0.5)
        out = [x.rstrip() for x in w.dev.since(m)]
        low1, waits1 = _stats_low_waits(w)
    finally:
        w.run(base_s3, timeout=20)                           # after the hold
    got = [x[len(tag):len(tag) + 2] for x in out if x.startswith(tag)]
    full = sum(1 for x in out if x.startswith("Command queue is full"))
    bench.note(f"input.usb_burst_held_to_queue_bytes: {len(got)} of 40 lines ran, {full} discarded; min free since "
               f"boot {low0} -> {low1}; serial waits {waits0} -> {waits1}")
    problems = []
    if got != [f"{k:02d}" for k in range(40)]:
        problems.append(f"{len(got)} of the 40 lines ran, in order: {got[:3]} ... {got[-3:]}")
    if full:
        problems.append(f"{full} line(s) discarded with 'Command queue is full'")
    if waits1 <= waits0:
        problems.append(f"?STATS counts no wait of serial input for the command queue's byte budget ({waits0} -> "
                        f"{waits1}): the 40 lines were queued whole")
    if low0 is not None and low1 is not None and low0 - low1 > QUEUE_BURST_SLACK:
        problems.append(f"W1's min free heap since boot fell {low0 - low1} bytes in the burst ({low0} -> {low1}), more "
                        f"than {QUEUE_BURST_SLACK}: the queued lines held more than the budget")
    assert not problems, "; ".join(problems)


@test("input.terminators", "CR, LF, CRLF and LFCR each end exactly one line", needs=["wcb1"])
def terminators(bench):
    s3, s4 = link(bench, 1, "S3"), link(bench, 1, "S4")
    prime(s3)
    time.sleep(0.3)
    marks = [marker(t) for t in "abcd"]
    w = Watch(s4)
    for mk, term in zip(marks, (b"\r", b"\n", b"\r\n", b"\n\r")):
        s3.send(b";S4" + mk.encode() + term)
        time.sleep(0.3)
    expected = b"".join(mk.encode() + b"\r" for mk in marks)
    w.expect(s4, expected, timeout=3)
    time.sleep(0.5)
    assert w.got(s4) == expected, f"expected exactly {expected!r}, got {w.got(s4)!r}"


@test("input.partial_line_waits", "An unterminated line waits in its port buffer until CR/LF arrives", needs=["wcb1"])
def partial_line_waits(bench):
    s3, s4 = link(bench, 1, "S3"), link(bench, 1, "S4")
    prime(s3)
    time.sleep(0.3)
    t = marker()
    half = len(t) // 2
    w = Watch(s4)
    s3.send(b";S4" + t[:half].encode())
    time.sleep(2.0)
    assert not w.got(s4), f"S4 wrote before the terminator arrived: {w.got(s4)!r}"
    s3.send(t[half:].encode() + b"\r")
    w.expect(s4, t.encode() + b"\r", timeout=2)


@test("input.per_port_buffers", "Each port assembles its own line", needs=["wcb1"])
def per_port_buffers(bench):
    s3, s4, s5 = link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")
    prime(s3, s4)
    time.sleep(0.3)
    a, b = marker("a"), marker("b")
    w = Watch(s5)
    s3.send(b";S5" + a.encode())
    s4.send(b";S5" + b.encode() + b"\r")
    time.sleep(0.5)
    s3.send(b"\r")
    w.expect(s5, a.encode() + b"\r", timeout=3)
    time.sleep(0.3)
    got = w.got(s5)
    assert got == b.encode() + b"\r" + a.encode() + b"\r", f"expected <b> then <a> once each, got {got!r}"


@test("input.partial_poisons_next", "Leftover bytes turn the next command on that port into a plain broadcast", needs=["wcb1"])
def partial_poisons_next(bench):
    s2, s3, s4, s5 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")
    require_tokens(bench, 1, "?BCAST,OUT,S2,ON", "?BCAST,OUT,S4,ON", "?BCAST,OUT,S5,ON", "?BCAST,IN,S3,ON")
    remote = [bench.links.get(2, p) for p in ("S3", "S4", "S5")]
    if any(remote):
        require_tokens(bench, 2, "?BCAST,OUT,S3,ON", "?BCAST,OUT,S4,ON", "?BCAST,OUT,S5,ON")
    prime(s3)
    time.sleep(0.3)
    t = marker()
    line = f"zz;S4{t}\r".encode()
    w = Watch(s2, s3, s4, s5, *remote)
    s3.send(b"zz")
    time.sleep(0.2)
    s3.send(f";S4{t}\r".encode())
    for l in (s2, s4, s5):
        w.expect(l, line, timeout=2)
    for l in remote:
        if l:
            w.expect(l, line, timeout=3)
    time.sleep(0.5)
    assert not w.got(s3), f"the source port S3 received its own broadcast: {w.got(s3)!r}"
    assert w.got(s4).count(t.encode()) == 1, f"S4 also ran the command: {w.got(s4)!r}"


@test("input.trim_and_blank", "Leading/trailing spaces and tabs are trimmed; whitespace-only lines do nothing", needs=["wcb1"])
def trim_and_blank(bench):
    s2, s3, s4, s5 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")
    usb = usb_wcb(bench).dev
    prime(s3)
    time.sleep(0.3)
    t = marker()
    w = Watch(s4)
    s3.send(b"  \t;S4" + t.encode() + b"  \t\r")
    w.expect(s4, t.encode() + b"\r", timeout=2)
    time.sleep(0.3)
    assert w.got(s4) == t.encode() + b"\r", f"expected exactly <t>CR, got {w.got(s4)!r}"
    w = Watch(s2, s4, s5)
    m = usb.mark()
    s3.send(b"\r\n   \r\n\t\r")
    w.silent(s2, s4, s5, window=1.5)
    assert not quiet_lines(usb, m), f"a blank line produced output: {quiet_lines(usb, m)}"


@test("input.nul_ignored", "(should) A NUL (a break on the line) is dropped: the command after it still runs, and a NUL-only line broadcasts nothing", needs=["wcb1"])
def nul_ignored(bench):
    """Tracker #79. A UART reads a break - the line held low by a device resetting, a cable being plugged, or a sender
    re-configuring its pin - as 0x00. processIncomingSerial (WCB.ino) used to append it to the line: String counts it,
    but every c_str() consumer stops at it, so '<NUL>;S4<t>' went to every port and the mesh as an EMPTY broadcast (a
    lone CR on S2, S4 and S5) and the command was lost. The probe's own re-bind glitch hit this in
    kyber.local_port_move_releases_old until wcb_probe 5 held the line high."""
    s2, s3, s4, s5 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")
    require_tokens(bench, 1, "?BCAST,OUT,S2,ON", "?BCAST,OUT,S4,ON", "?BCAST,OUT,S5,ON", "?BCAST,IN,S3,ON")
    prime(s3)
    time.sleep(0.3)
    t = marker()
    w = Watch(s2, s4, s5)
    s3.send(b"\x00\x00;S4" + t.encode() + b"\r")
    w.expect(s4, t.encode() + b"\r", timeout=2)
    time.sleep(0.5)
    assert w.got(s4) == t.encode() + b"\r", f"expected exactly <t>CR on S4, got {w.got(s4)!r}"
    assert not w.got(s2) and not w.got(s5), f"the NUL-led line was broadcast: S2 {w.got(s2)!r}, S5 {w.got(s5)!r}"
    w = Watch(s2, s4, s5)
    s3.send(b"\x00\r")
    w.silent(s2, s4, s5, window=1.5)


@test("input.multi_line_and_chain", "Several lines in one burst, and a ^ chain typed on a port, all run in order", needs=["wcb1"])
def multi_line_and_chain(bench):
    s2, s4, s5 = link(bench, 1, "S2"), link(bench, 1, "S4"), link(bench, 1, "S5")
    prime(s2)
    time.sleep(0.3)
    a, b, c, d, e = (marker(x) for x in "abcde")
    w = Watch(s4, s5)
    s2.send(f";S4{a}\r;S5{b}\r;S4{c}\r".encode())
    time.sleep(1.0)
    s2.send(f";S4{d}^;S5{e}\r".encode())
    w.expect(s4, f"{a}\r{c}\r{d}\r".encode(), timeout=3)
    w.expect(s5, f"{b}\r{e}\r".encode(), timeout=3)
    time.sleep(0.3)
    assert w.got(s4) == f"{a}\r{c}\r{d}\r".encode(), f"S4 got {w.got(s4)!r}"
    assert w.got(s5) == f"{b}\r{e}\r".encode(), f"S5 got {w.got(s5)!r}"


@test("input.long_line_soft", "A 300-char line on a soft port (95-byte RX buffer) arrives intact", needs=["wcb1"])
def long_line_soft(bench):
    s2 = link(bench, 1, "S2")
    sources = [link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")]
    prime(*sources)
    time.sleep(0.5)
    for src in sources:
        p = padded("L", 300).encode()
        w = Watch(s2)
        src.send(b";S2" + p + b"\r")
        w.expect(s2, p + b"\r", timeout=6)
        time.sleep(0.3)
        assert w.got(s2) == p + b"\r", f"from {src.key}: got {w.got(s2)!r}"
        assert not s2.errors(w.marks[s2.key]), f"framing errors on S2: {s2.errors(w.marks[s2.key])}"
        time.sleep(0.5)


@test("input.queue_overflow", "A 250-token chain typed on a port: executed + discarded = 250 (200-item queue)", needs=["wcb1"])
def queue_overflow(bench):
    s2 = link(bench, 1, "S2")
    w = usb_wcb(bench)
    name = "hq" + marker()[3:7].lower()
    prime(s2)
    time.sleep(0.3)
    try:
        m = w.dev.mark()
        send_chunked(s2, ("^".join([f";V,{name},INC"] * 250) + "\r").encode())
        last, stable = None, 0
        for _ in range(40):
            time.sleep(0.5)
            out = w.run(f"?VAR,GET,{name}")
            v = next((int(x.split("=")[1]) for x in out if x.startswith(f"[VAR] {name} = ")), 0)
            stable = stable + 1 if v == last else 0
            last = v
            if stable >= 3:
                break
        discarded = sum(1 for x in w.dev.since(m) if "Command queue is full! Discarding command." in x)
        oom = [x for x in w.dev.since(m) if "Out of memory while enqueuing command" in x]
        bench.note(f"queue_overflow: executed {last}, discarded {discarded}")
        assert not oom, f"out-of-memory while enqueuing: {oom}"
        assert last + discarded == 250, f"executed {last} + discarded {discarded} != 250"
    finally:
        w.run(f"?VAR,CLEAR,{name}")


# ============================================================ broadcast from ports
@test("input.bcast_fanout", "Plain text from a port reaches every other eligible port and the mesh; from USB nothing is skipped", needs=["wcb1"])
def bcast_fanout(bench):
    s2, s3, s4, s5 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")
    require_tokens(bench, 1, *[f"?BCAST,OUT,S{n},ON" for n in "2345"], *[f"?BCAST,IN,S{n},ON" for n in "2345"],
                   "?BCAST,OUT,S0,OFF")
    w1s1 = bench.links.get(1, "S1")
    remote_ok = [bench.links.get(2, p) for p in ("S3", "S4", "S5")]
    remote_quiet = [bench.links.get(2, "S1"), bench.links.get(2, "S2")]
    if any(remote_ok):
        require_tokens(bench, 2, "?BCAST,OUT,S2,OFF", "?BCAST,OUT,S3,ON", "?BCAST,OUT,S4,ON", "?BCAST,OUT,S5,ON")
    usb = usb_wcb(bench)
    locals_ = [s2, s3, s4, s5]
    prime(*locals_)
    time.sleep(0.5)
    for src in locals_ + ["usb"]:
        t = marker()
        w = Watch(*locals_, w1s1, *remote_ok, *remote_quiet)
        m = usb.dev.mark()
        if src == "usb":
            usb.send(t)
        else:
            src.send(t.encode() + b"\r")
        for l in locals_:
            if l is not src:
                w.expect(l, t.encode() + b"\r", timeout=1.5)
        for l in remote_ok:
            if l:
                w.expect(l, t.encode() + b"\r", timeout=3)
        w.silent(*([src] if src != "usb" else []), w1s1, *remote_quiet, window=1.5)
        assert not any(x.strip() == t for x in usb.dev.since(m)), "the broadcast was echoed on USB with S0 echo off"
        time.sleep(0.5)


@test("input.bcast_mesh_under_traffic", "A line typed on W1's console reaches the mesh and W1's own port while W2 sends W1 a command every 50 ms: a received command no longer decides a local broadcast's origin (re-scan #3)", needs=["wcb1", "wcb2"])
def bcast_mesh_under_traffic(bench):
    """WCB coverage re-scan #3 (docs/hil_plan/WCB.md WCB-WP14). The ESP-NOW receive callback (the WiFi task) used to
    write lastReceivedViaESPNOW, the one global that gates every broadcast's mesh copy (CLAUDE.md rule 3), while
    processBroadcastCommand read it only after writing the line to the local ports - and a soft-port write blocks
    until the bytes are on the wire, 43 ms a port for these 41-byte lines at 9600 baud. A command that arrived in that
    window made the typed line look mesh-originated: its mesh copy was dropped while W1's own ports still printed it.
    The load is W2 sending ;W1,?STATS,RPT, stored in RAM and printed only under ?DEBUG,MGMT (etm.reboot_stats_rpt),
    which counts that the load really reached W1. The unloaded arm is the control: a loss there is the link, not the
    race."""
    usb, w2 = usb_wcb(bench), WCB(bench.dev("wcb2"))
    near, far = link(bench, 1, "S3"), link(bench, 2, "S3")
    require_tokens(bench, 1, "?BCAST,OUT,S3,ON", "?BCAST,OUT,S0,OFF")
    require_tokens(bench, 2, "?BCAST,OUT,S3,ON")
    rpt = ";W1,?STATS,RPT,2,0,0,0,0,0,0,0"
    results, loads = {}, 0
    usb.run("?DEBUG,MGMT,ON")
    try:
        for arm, count in (("C", 10), ("L", 30)):
            prime(near, far)
            time.sleep(0.5)
            lines = [padded(arm, 40) for _ in range(count)]
            stop = threading.Event()

            def loader():
                while not stop.is_set():
                    w2.dev.send(rpt)
                    time.sleep(0.05)

            th = threading.Thread(target=loader, daemon=True) if arm == "L" else None
            m = usb.dev.mark()
            watch = Watch(near, far)
            if th:
                th.start()
                time.sleep(1.0)
            try:
                for x in lines:
                    usb.send(x)
                    time.sleep(0.4)
            finally:   # a failed send must not leave W2 loading W1 through every later test
                if th:
                    stop.set()
                    th.join()
            time.sleep(2.0)
            got_near, got_far = watch.got(near), watch.got(far)
            results[arm] = (sum(1 for x in lines if x.encode() + b"\r" in got_near),
                            sum(1 for x in lines if x.encode() + b"\r" in got_far), count)
            if th:
                loads = sum(1 for x in usb.dev.since(m) if x.startswith("[STATS] RPT from WCB2:"))
    finally:
        usb.run("?DEBUG,MGMT,OFF")
    bench.note(f"lines at W1 S3 / W2 S3 of each arm: {results}; {loads} commands from W2 reached W1 under the load")
    assert results["C"][0] == results["C"][1] == 10, f"the control lost lines - suspect the wires, not the race: {results}"
    assert loads >= 100, f"only {loads} of W2's commands reached W1 during the loaded arm: the race was not loaded"
    assert results["L"][0] == 30, f"W1's own port lost lines under the load: {results}"
    assert results["L"][1] == 30, f"typed lines lost their mesh copy while W2's commands arrived: {results}"


def _bind_soft_in_order(bench, *wires):
    """Bind `wires` to probe SOFTWARE channels in the order given; returns {wire key: channel}. LinkManager.bind()
    hands out the first free letter of SW_CHANNELS, so with every soft channel on those probes released first the
    first wire gets C and the next D. That is the only handle a test has on which channel serves which wire."""
    probes = {l.probe_name for l in wires}
    for l in bench.links.all():
        if l.probe_name in probes and l.channel in SW_CHANNELS:
            l.release()
    for l in wires:
        l.listen(hw=False)
    return {l.key: l.channel for l in wires}


def _fanout_lines(src, wires, count, period, width):
    """Type `count` unique plain lines into `src`, one every `period` s. Returns (lines, {wire key: (lines that did
    not arrive exact, up to 3 received lines that match none of them, RXERR lines)})."""
    prime(src)
    time.sleep(0.3)
    lines = [padded(f"Q{i:03d}", width).encode() for i in range(count)]
    watch = Watch(*wires)
    t0 = time.monotonic()
    for i, x in enumerate(lines):
        time.sleep(max(0.0, t0 + i * period - time.monotonic()))
        src.send(x + b"\r")
    time.sleep(2.0)   # the last fan-out, and W2 writing out its mesh copies before the next pass or test
    out = {}
    for l in watch.links:
        got = set(watch.got(l).split(b"\r"))
        out[l.key] = ([x for x in lines if x not in got], sorted(g for g in got - set(lines) if g)[:3],
                      l.errors(watch.marks[l.key]))
    return lines, out


@test("probe.soft_concurrent_rx", "W1 S3's broadcast fans out to S2 + S4 at once: exact with one probe soft channel receiving (control) and with two (wcb_probe 6's level-triggered RX, ESP32 erratum GPIO-3.14)", needs=["wcb1"])
def soft_concurrent_rx(bench):
    """Instrument check, not a firmware test. A broadcast typed on W1 S3 goes to S2, a hardware UART that queues it
    and returns, then to S4, whose RMT write blocks until sent (the fan-out loop in processBroadcastCommand,
    WcbSoftSerial::write), so both lines are on the wire at once.

    Onto two probe SOFTWARE channels, that moment used to lose ~0.2-1 % of lines. The probe's soft RX pins all sit
    in GPIO0-31, which share one interrupt status register, and per ESP32 erratum GPIO-3.14 (all revisions, no fix)
    the dispatcher's W1TC clear for one pin's edge swallows another pin's edge arriving at that moment - about the
    ISR latency after it. Each bad byte was exactly one lost edge: a flipped run of bits, a merged line when the
    lost edge was in the CR, or a slipped frame for the rest of the burst (tracker #78). wcb_probe 6 receives on
    level-triggered, polarity-flipping interrupts - the WCB's own patched EspSoftwareSerial - which the erratum
    cannot lose.

    So: (1) CONTROL - W1S2 on a probe HARDWARE channel, W1S4 on a soft one. W1 does exactly the same work, but only
    one probe pin takes edge interrupts. Every line must be exact: that rules the WCB and the wire in or out (with
    1000 lines, P(0 wrong) is ~0.7 % if they caused a 0.5 %/line loss). (2) TWO SOFT - both on soft channels, the
    erratum's case. On wcb_probe 6 every line must be exact too; an older probe skips this arm (its edge-triggered
    soft RX would measure itself, not W1). W1 S5, written after S4 finishes, is recorded as a lone-soft-channel
    control and not asserted."""
    s2, s3, s4 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4")
    require_tokens(bench, 1, "?BCAST,IN,S3,ON", "?BCAST,OUT,S2,ON", "?BCAST,OUT,S4,ON", "?BCAST,OUT,S0,OFF")
    tokens = bench.config_tokens(1)
    if token(tokens, "?MAP,SERIAL,S3"):
        raise Skip("W1 S3 has a serial mapping, which replaces its broadcast")
    if s2.probe_name != s4.probe_name or s2.header in HW_ONLY_HEADERS or s4.header in HW_ONLY_HEADERS:
        raise Skip(f"{s2} and {s4} are not two soft-capable headers of one probe, so no two probe soft channels "
                   f"receive the fan-out at once")
    bauds = [bench.port_baud(1, p) for p in ("S2", "S4")]
    if max(bauds) > SW_MAX_BAUD:
        raise Skip(f"W1 S2/S4 run at {bauds} baud, above what a probe soft channel receives ({SW_MAX_BAUD})")
    if bench.port_baud(1, "S3") > SW_MAX_BAUD:   # W1's own soft RX is not exact there (input.soft_rx_baud_sweep)
        raise Skip(f"W1 S3 runs above {SW_MAX_BAUD} baud, so W1's own soft RX would lose lines before the fan-out")
    s5 = bench.links.get(1, "S5")
    if not (s5 and s5.probe_name == s2.probe_name and s5.header not in HW_ONLY_HEADERS
            and token(tokens, "?BCAST,OUT,S5,ON") and bench.port_baud(1, "S5") <= SW_MAX_BAUD):
        s5 = None
    width = 20
    frame = (width + 1) * 10 / min(bauds)
    # W1 writes S5 after the S2/S4 pair, and W2 writes its mesh copy to three soft ports one after another. Four
    # frame-times per line keeps every board ahead of the stream: at 9600 that is 0.1 s per line.
    period = max(0.1, 4 * frame)
    ctl_count, soft_count = min(1000, int(100 / period)), min(300, int(30 / period))
    notes, bad = [], []

    def run_arm(label, count):
        s3.listen(hw=True)   # inject from a probe hardware UART, so the probe's own soft TX is not in question
        lines, res = _fanout_lines(s3, [s2, s4, s5], count, period, width)
        chans = {l.key: l.channel for l in (s2, s4, s5) if l}
        lost = {key: set(v[0]) for key, v in res.items()}
        notes.append(f"{label}: " + ", ".join(f"{key} ch {chans[key]} {len(lines) - len(lost[key])}/{len(lines)}"
                                              + (" alone" if s5 and key == s5.key else "") for key in res))
        return lines, res, lost, chans

    # (1) control: W1S2 on a hardware channel, W1S4 alone on a soft one
    for l in bench.links.all():
        if l.probe_name == s2.probe_name and l.channel in SW_CHANNELS:
            l.release()
    s2.listen(hw=True)
    s4.listen(hw=False)
    if s5:
        s5.listen(hw=False)
    lines, res, lost, chans = run_arm("control (one probe edge-interrupt pin)", ctl_count)
    for key in (s2.key, s4.key):
        if lost[key]:
            bad.append(f"control {key} ch {chans[key]}: {len(lost[key])} of {len(lines)} lines not exact with only one "
                       f"probe edge-interrupt pin receiving - so NOT the probe's GPIO-3.14; W1 or the wire, got e.g. "
                       f"{res[key][1]}")

    # (2) two soft channels at once: the erratum's case, exact on level-triggered soft RX (wcb_probe 6)
    probe = s2.probe
    probe.hello()
    if probe.version.isdigit() and int(probe.version) >= PROBE_LEVELRX_VERSION:
        s2.release()
        _bind_soft_in_order(bench, s2, s4, *([s5] if s5 else []))
        lines, res, lost, chans = run_arm("two soft channels", soft_count)
        for key in (s2.key, s4.key):
            if lost[key]:
                bad.append(f"two soft {key} ch {chans[key]}: {len(lost[key])} of {len(lines)} lines not exact with two "
                           f"level-triggered probe soft channels receiving at once, got e.g. {res[key][1]}")
    else:
        notes.append(f"two soft channels: skipped - {s2.probe_name} runs wcb_probe v{probe.version}, whose "
                     f"edge-triggered soft RX loses edges to GPIO-3.14 itself; flash tests/hil/wcb_probe "
                     f"(v{PROBE_LEVELRX_VERSION})")
    bench.note("soft concurrent RX exact lines: " + " | ".join(notes))
    assert not bad, "; ".join(bad) + " || " + " | ".join(notes)


@test("input.bcast_in_block", "?BCAST,IN,S3,OFF blocks broadcasts from S3 but not ; commands", needs=["wcb1"])
def bcast_in_block(bench):
    s2, s3, s4, s5 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")
    w = usb_wcb(bench)
    with config_guard(bench, 1):
        try:
            assert _has(w.run("?BCAST,IN,S3,OFF"), "Broadcast INPUT on S3: Disabled")
            prime(s3)
            time.sleep(0.3)
            a, b = marker("a"), marker("b")
            watch = Watch(s2, s4, s5, bench.links.get(2, "S3"))
            m = w.dev.mark()
            s3.send(a.encode() + b"\r")
            w.dev.expect(r"^Broadcast blocked from Serial3 \(input blocking enabled\)", timeout=2, since=m)
            watch.silent(s2, s4, s5, bench.links.get(2, "S3"), window=1.5)
            watch = Watch(s4)
            s3.send(f";S4{b}\r".encode())
            watch.expect(s4, b.encode() + b"\r", timeout=2)
        finally:
            w.run("?BCAST,IN,S3,ON")


@test("input.bcast_out_block", "?BCAST,OUT,S4,OFF removes only S4 from broadcasts; ;S4 still writes", needs=["wcb1"])
def bcast_out_block(bench):
    s2, s3, s4, s5 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")
    w = usb_wcb(bench)
    with config_guard(bench, 1):
        try:
            assert _has(w.run("?BCAST,OUT,S4,OFF"), "Broadcast OUTPUT on S4: Disabled")
            a, b = marker("a"), marker("b")
            watch = Watch(s2, s3, s4, s5)
            w.send(a)
            for l in (s2, s3, s5):
                watch.expect(l, a.encode() + b"\r", timeout=2)
            watch.silent(s4, window=1.5)
            watch = Watch(s4)
            w.send(f";S4{b}")
            watch.expect(s4, b.encode() + b"\r", timeout=2)
        finally:
            w.run("?BCAST,OUT,S4,ON")


@test("input.bcast_parsing", "?BCAST argument handling: only exact ON enables; only the port digit is read; error messages", needs=["wcb1"])
def bcast_parsing(bench):
    s5 = link(bench, 1, "S5")
    require_tokens(bench, 1, "?BCAST,OUT,S5,ON")   # the checks end with S5 output enabled (A11)
    w = usb_wcb(bench)
    with config_guard(bench, 1):
      try:
        assert _has(w.run("?BCAST,OUT,S5,yes"), "Broadcast OUTPUT on S5: Disabled")
        t = marker()
        watch = Watch(s5)
        w.send(t)
        watch.silent(s5, window=1.5)
        checks = [
            ("?bcast,out,s5,on", "Broadcast OUTPUT on S5: Enabled"),
            ("?BCAST,OUT,Q5,OFF", "Broadcast OUTPUT on S5: Disabled"),
            ("?BCAST,OUT,S5, ON", "Broadcast OUTPUT on S5: Disabled"),
            ("?BCAST,OUT,S5,ON", "Broadcast OUTPUT on S5: Enabled"),
            ("?BCAST,OUT,S1", "Invalid format. Use: ?BCAST,IN/OUT,Sx,ON/OFF"),
            ("?BCAST,UP,S2,ON", "Invalid direction. Use IN or OUT"),
            ("?BCAST,OUT,S6,ON", "Invalid port. Must be S1-S5 (S0 = OUT only)"),
            ("?BCAST,IN,S0,ON", "Invalid port. Must be S1-S5 (S0 = OUT only)"),
        ]
        bad = [f"{cmd!r} -> {out}" for cmd, want in checks for out in [w.run(cmd)] if not _has(out, want)]
      finally:
        w.run("?BCAST,OUT,S5,ON")
    assert not bad, "; ".join(bad)


@test("input.bcast_legacy_forms", "Legacy ?SBIS/?SBOS/?Sxn forms work; the ?SBOx1 form the warning and wiki recommend is rejected (characterisation)", needs=["wcb1"])
def bcast_legacy_forms(bench):
    """Doc/code disagreement: the ?Sx0/1 deprecation warning (WCB.ino:6236) and the wiki (Broadcast.md:364-367)
    recommend ?SBOx1/?SBIx0, which updateBroadcastOutputSetting/InputSetting reject (WCB.ino:6117-6229)."""
    s3 = link(bench, 1, "S3")
    w = usb_wcb(bench)
    require_tokens(bench, 1, "?BCAST,IN,S3,ON", "?BCAST,OUT,S4,ON", "?BCAST,OUT,S0,OFF")
    with config_guard(bench, 1):
      try:
        assert _has(w.run("?SBIS3OFF"), "Serial3 broadcast input: DISABLED")
        prime(s3)
        time.sleep(0.3)
        m = w.dev.mark()
        s3.send(marker().encode() + b"\r")
        w.dev.expect(r"^Broadcast blocked from Serial3 \(input blocking enabled\)", timeout=2, since=m)
        checks = [
            ("?SBIS3ON", ["Serial3 broadcast input: ENABLED"]),
            ("?SBOS4OFF", ["Serial4 broadcast output: DISABLED"]),
            ("?SBOS4ON", ["Serial4 broadcast output: ENABLED"]),
            ("?SBOS0ON", ["S0/USB broadcast output: ENABLED"]),
            ("?SBOS0OFF", ["S0/USB broadcast output: DISABLED"]),
            ("?SBOS9ON", ["Invalid port number. Must be 0-5 (0 = USB)"]),
            ("?SBIS0ON", ["Invalid port number. Must be 1-5"]),
            ("?S40", ["is being deprecated", "Serial4 broadcast Disabled and stored in NVS"]),
            ("?S41", ["is being deprecated", "Serial4 broadcast Enabled and stored in NVS"]),
            ("?SBO41", ["Invalid format. Use: ?SBOSxON or ?SBOSxOFF where x=1-5"]),
            ("?SBI30", ["Invalid format. Use: ?SBISxON or ?SBISxOFF where x=1-5"]),
        ]
        bad = []
        for cmd, wants in checks:
            out = w.run(cmd)
            if not all(_has(out, want) for want in wants):
                bad.append(f"{cmd!r} -> {out}")
      finally:
        for cmd in ("?BCAST,IN,S3,ON", "?BCAST,OUT,S4,ON", "?BCAST,OUT,S0,OFF"):   # the required baseline
            w.run(cmd)
    assert not bad, "; ".join(bad)


@test("input.bcast_s0_echo_local", "?BCAST,OUT,S0,ON echoes broadcasts on USB, including ones typed on USB", needs=["wcb1"])
def bcast_s0_echo_local(bench):
    s3 = link(bench, 1, "S3")
    w = usb_wcb(bench)
    with config_guard(bench, 1):
      try:
        z = marker("z")
        m = w.dev.mark()
        w.send(z)
        time.sleep(1.0)
        assert not any(x.strip() == z for x in w.dev.since(m)), "S0 echo is on before the test turned it on"
        assert _has(w.run("?BCAST,OUT,S0,ON"), "Broadcast OUTPUT on S0 (USB): Enabled")
        a = marker("a")
        m = w.dev.mark()
        w.send(a)
        w.dev.expect(rf"^{a}$", timeout=2, since=m)
        prime(s3)
        time.sleep(0.3)
        b = marker("b")
        m = w.dev.mark()
        s3.send(b.encode() + b"\r")
        w.dev.expect(rf"^{b}$", timeout=2, since=m)
        w.run("?BCAST,IN,S3,OFF")
        c = marker("c")
        m = w.dev.mark()
        s3.send(c.encode() + b"\r")
        w.dev.expect(r"^Broadcast blocked from Serial3", timeout=2, since=m)
        time.sleep(0.5)
        assert not any(x.strip() == c for x in w.dev.since(m)), "a blocked broadcast was still echoed"
      finally:
        w.run("?BCAST,IN,S3,ON")
        w.run("?BCAST,OUT,S0,OFF")


@test("input.bcast_s0_echo_remote", "W2 with S0 echo on echoes a mesh-received broadcast on its console", needs=["wcb1"], links=[])
def bcast_s0_echo_remote(bench):
    w = usb_wcb(bench)
    with config_guard(bench, 2), Console(bench, 2) as c2:
        try:
            m = c2.send("?BCAST,OUT,S0,ON")
            c2.expect(r"Broadcast OUTPUT on S0 \(USB\): Enabled", since=m)
            t = marker()
            m = c2.mark()
            w.send(t)
            c2.expect(rf"{t}$", timeout=4, since=m)
        finally:
            c2.send("?BCAST,OUT,S0,OFF")
            time.sleep(1.0)


@test("input.bcast_wled_port_not_excluded", "A WLED port is not excluded from broadcasts once its output is forced on", needs=["wcb1"])
def bcast_wled_port_not_excluded(bench):
    w2s2 = link(bench, 2, "S2")
    w = usb_wcb(bench)
    orig = token(bench.config_tokens(2, refresh=True), "?BCAST,OUT,S2,")
    with config_guard(bench, 2), Console(bench, 2) as c2:
        try:
            m = c2.send("?BCAST,OUT,S2,ON")
            c2.expect(r"Broadcast OUTPUT on S2: Enabled", since=m)
            t = marker()
            watch = Watch(w2s2)
            w.send(t)
            watch.expect(w2s2, t.encode() + b"\r", timeout=3)
        finally:
            c2.send(orig or "?BCAST,OUT,S2,OFF")
            time.sleep(1.0)


@test("input.bcast_json_local_only", "A '{' line from a port reaches local ports but is sent untracked and never acted on remotely", needs=["wcb1"])
def bcast_json_local_only(bench):
    s2, s3, s4 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4")
    remote = [bench.links.get(2, "S3"), bench.links.get(2, "S4")]
    w = usb_wcb(bench)
    t = marker()
    payload = f'{{"hil":"{t}"}}'
    try:
        w.run("?DEBUG,ETM,ON")
        prime(s3)
        time.sleep(0.3)
        watch = Watch(s2, s3, s4, *remote)
        m = w.dev.mark()
        s3.send(payload.encode() + b"\r")
        for l in (s2, s4):
            watch.expect(l, payload.encode() + b"\r", timeout=2)
        sent = w.dev.expect(rf"^\[ETM\] Sent seq (\d+): {re.escape(payload)}", timeout=2, since=m)
        seq = sent.group(1)
        watch.silent(s3, *remote, window=2.0)
        acks = [x for x in w.dev.since(m) if re.search(rf"\[ETM\] (ACK received from WCB\d+ for seq {seq}|Seq {seq} fully acknowledged)", x)]
        assert not acks, f"a JSON broadcast was ACKed: {acks}"
    finally:
        w.run("?DEBUG,ETM,OFF")


@test("input.bcast_too_long_local_only", "A 188-char broadcast from a port is delivered locally but refused on the mesh (CHKSM on)", needs=["wcb1"])
def bcast_too_long_local_only(bench):
    s2, s3 = link(bench, 1, "S2"), link(bench, 1, "S3")
    w2s3 = bench.links.get(2, "S3")
    require_tokens(bench, 1, "?ETM,CHKSM,ON", "?BCAST,OUT,S3,ON", "?BCAST,IN,S2,ON")
    w = usb_wcb(bench)
    prime(s2)
    time.sleep(0.3)
    ok_line = padded("K", 187)
    watch = Watch(s3, w2s3)
    s2.send(ok_line.encode() + b"\r")
    watch.expect(s3, ok_line.encode() + b"\r", timeout=3)
    if w2s3:
        watch.expect(w2s3, ok_line.encode() + b"\r", timeout=4)
    time.sleep(1.0)
    long_line = padded("X", 188)
    watch = Watch(s3, w2s3)
    m = w.dev.mark()
    s2.send(long_line.encode() + b"\r")
    watch.expect(s3, long_line.encode() + b"\r", timeout=3)
    w.dev.expect(r"^\[ETM\] Command 188 chars exceeds the 187-char limit under \?ETM,CHKSM", timeout=2, since=m)
    if w2s3:
        watch.silent(w2s3, window=2.0)


@test("input.bcast_text_traps", "Port text containing ^ is split into two broadcasts; text starting *** is swallowed", needs=["wcb1"])
def bcast_text_traps(bench):
    s2, s3, s4 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4")
    w = usb_wcb(bench)
    prime(s3)
    time.sleep(0.3)
    a, b, c = marker("a"), marker("b"), marker("c")
    watch = Watch(s2, s3, s4)
    s3.send(f"{a}^{b}\r".encode())
    for l in (s2, s4):
        watch.expect(l, f"{a}\r{b}\r".encode(), timeout=2)
    watch.silent(s3, window=0.8)
    watch = Watch(s2, s3, s4)
    m = w.dev.mark()
    s3.send(f"***{c}\r".encode())
    w.dev.expect(rf"^Ignored chain command: \*\*\*{c}$", timeout=2, since=m)
    watch.silent(s2, s3, s4, window=1.0)


@test("input.timer_keeps_source", "(should) A port line containing ;T keeps its source skip and obeys input blocking", needs=["wcb1"])
def timer_keeps_source(bench):
    """Probable firmware bug: processSerialCommandHelper passes a ';T' line to parseCommandGroups without the
    sourceID (WCB.ino:7163-7166) and each group fires as parseCommandsAndEnqueue(cmd, 0) (command_timer.cpp:237),
    so the broadcast echoes back to the source port and ?BCAST,IN,Sx,OFF does not stop it."""
    s2, s3, s4, s5 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")
    require_tokens(bench, 1, *[f"?BCAST,OUT,S{n},ON" for n in "2345"], "?BCAST,IN,S3,ON")
    w = usb_wcb(bench)
    problems = []
    prime(s3)
    time.sleep(0.3)
    t1 = marker("a")
    watch = Watch(s2, s3, s4, s5)
    s3.send(f";T100^{t1}\r".encode())
    for l in (s2, s4, s5):
        watch.expect(l, t1.encode() + b"\r", timeout=2)
    time.sleep(1.0)
    if t1.encode() in watch.got(s3):
        problems.append("a ;T chain typed on S3 echoed its broadcast back to S3")
    with config_guard(bench, 1):
        try:
            w.run("?BCAST,IN,S3,OFF")
            t4 = marker("d")
            watch = Watch(s2, s3, s4, s5)
            s3.send(f";T100^{t4}\r".encode())
            time.sleep(2.0)
            leaked = [l.key for l in (s2, s3, s4, s5) if t4.encode() in watch.got(l)]
            if leaked:
                problems.append(f"input blocking on S3 did not stop a ;T chain — it reached {leaked}")
        finally:
            w.run("?BCAST,IN,S3,ON")
    assert not problems, "; ".join(problems)


@test("input.recall_keeps_source", ";C recall typed on a port keeps its source-port skip", needs=["wcb1"])
def recall_keeps_source(bench):
    s2, s3, s4 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4")
    w = usb_wcb(bench)
    key = "hr" + marker()[3:7].lower()
    a = marker("a")
    with config_guard(bench, 1):
        try:
            assert _has(w.run(f"?SEQ,SAVE,{key},{a}"), f"Stored: Key='{key}'")
            prime(s3)
            time.sleep(0.3)
            watch = Watch(s2, s3, s4)
            m = w.dev.mark()
            s3.send(f";C{key},L\r".encode())
            w.dev.expect(rf"^Recalling command for key '{key}': {a}", timeout=2, since=m)
            for l in (s2, s4):
                watch.expect(l, a.encode() + b"\r", timeout=2)
            watch.silent(s3, window=1.5)
        finally:
            w.run(f"?SEQ,CLEAR,{key}")


# ============================================================ devices on ports
@test("input.maestro_query_reply", "A Maestro get-query on W1 S1 takes the device's reply; a reply after the 25 ms timeout is ignored", needs=["wcb1"])
def maestro_query_reply(bench):
    s1 = link(bench, 1, "S1")
    w = usb_wcb(bench)
    probe = s1.probe
    try:
        s1.listen()
        s1.rule(41, "AA011000", bytes.fromhex("702E"))
        w.run("?VAR,CLEAR,m1pos0")
        m = s1.mark()
        w.send(";M1,getPosition,0")
        s1.expect(bytes.fromhex("AA011000"), timeout=2, since=m)
        time.sleep(0.5)
        assert probe.rule_hits(41, m), "the probe's reply rule never fired"
        out = w.run("?VAR,GET,m1pos0")
        assert _has(out, "[VAR] m1pos0 = 11888"), f"expected 11888 (0x2E70) from the reply, got {out}"
        s1.rule(41, "AA011000", bytes.fromhex("1027"), delay_ms=40)
        m = s1.mark()
        w.send(";M1,getPosition,0")
        s1.expect(bytes.fromhex("AA011000"), timeout=2, since=m)
        time.sleep(0.6)
        out = w.run("?VAR,GET,m1pos0")
        assert _has(out, "[VAR] m1pos0 = 11888"), f"a reply 40 ms late changed the value: {out}"
    finally:
        probe.rule_del(41)
        w.run("?VAR,CLEAR,m1pos0")
        w.send(";M2,getErrors")   # a late reply can reach W2's real Maestro as a bare data pair


@test("input.reader_map_w1", "W1 reads S3 as commands, but S1 (Maestro_Remote) is forwarded as Kyber raw, never read as text", needs=["wcb1"])
def reader_map_w1(bench):
    s1, s3, s4 = link(bench, 1, "S1"), link(bench, 1, "S3"), link(bench, 1, "S4")
    require_tokens(bench, 1, "?MAESTRO,REMOTE")
    w = usb_wcb(bench)
    try:
        w.run("?DEBUG,ON")
        before = _raw_attempts(w)
        prime(s3)
        time.sleep(0.3)
        t1, t2 = marker("a"), marker("b")
        watch = Watch(s4)
        m = w.dev.mark()
        s3.send(f";S4{t1}\r".encode())
        watch.expect(s4, t1.encode() + b"\r", timeout=2)
        w.dev.expect(rf"^Processing input from Serial3: ;S4{t1}", timeout=2, since=m)
        time.sleep(0.5)
        watch = Watch(s4)
        m = w.dev.mark()
        s1.send(f";S4{t2}\r".encode())
        watch.silent(s4, window=2.0)
        assert not any(x.startswith("Processing input from Serial1:") for x in w.dev.since(m)), "S1 was read as text"
        after = _raw_attempts(w)
        assert after >= before + 1, f"Kyber raw attempts did not rise ({before} -> {after})"
    finally:
        w.run("?DEBUG,OFF")
        w.send(";M2,getErrors")


@test("input.w2_ports", "W2's own ports: commands run, WLED-port text is input-blocked, a W2S4 broadcast skips W2S4", needs=["wcb1"])
def w2_ports(bench):
    s2, s3, s4, s5 = link(bench, 2, "S2"), link(bench, 2, "S3"), link(bench, 2, "S4"), link(bench, 2, "S5")
    w1 = [bench.links.get(1, p) for p in ("S1", "S2", "S4")]
    require_tokens(bench, 2, "?BCAST,IN,S2,OFF", "?BCAST,OUT,S2,OFF", "?BCAST,IN,S4,ON", "?BCAST,OUT,S3,ON", "?BCAST,OUT,S5,ON")
    with Console(bench, 2) as c2:
        prime(s2, s3, s4)
        time.sleep(0.5)
        a = marker("a")
        watch = Watch(s5)
        s3.send(f";S5{a}\r".encode())
        watch.expect(s5, a.encode() + b"\r", timeout=3)
        time.sleep(1.0)
        b = marker("b")
        watch = Watch(s3, s4, s5, *w1)
        m = c2.mark()
        s2.send(b.encode() + b"\r")
        c2.expect(r"Broadcast blocked from Serial2 \(input blocking enabled\)", timeout=4, since=m)
        watch.silent(s3, s4, s5, *w1, window=1.5)
        c = marker("c")
        watch = Watch(s3, s4, s5, *w1)
        s4.send(c.encode() + b"\r")
        for l in (s3, s5):
            watch.expect(l, c.encode() + b"\r", timeout=3)
        for l in w1[1:]:
            if l:
                watch.expect(l, c.encode() + b"\r", timeout=4)
        watch.silent(s4, w1[0], window=1.0)


@test("input.bcast_maestro_port_excluded", "Maestro ports never get broadcasts, even with output forced on", needs=["wcb1"])
def bcast_maestro_port_excluded(bench):
    s1 = link(bench, 1, "S1")
    tap = bench.links.get(2, "S1")
    w = usb_wcb(bench)
    orig1 = token(bench.config_tokens(1, refresh=True), "?BCAST,OUT,S1,")
    orig2 = token(bench.config_tokens(2, refresh=True), "?BCAST,OUT,S1,")
    with config_guard(bench, 1, 2):
        try:
            w.run("?BCAST,OUT,S1,ON")
            w.run("?DEBUG,ON")
            with Console(bench, 2) as c2:
                c2.send("?BCAST,OUT,S1,ON")
                time.sleep(1.0)
                t = marker()
                watch = Watch(s1, tap)
                m = w.dev.mark()
                w.send(t)
                w.dev.expect(rf"^Broadcasting command: {t}", timeout=2, since=m)
                watch.silent(s1, tap, window=2.0)
                c2.send(orig2 or "?BCAST,OUT,S1,OFF")
                time.sleep(1.0)
        finally:
            w.run("?DEBUG,OFF")
            w.run(orig1 or "?BCAST,OUT,S1,OFF")
            w.send(";M2,getErrors")


def _bcast_written(tokens, me):
    """The ports processBroadcastCommand (WCB.ino) writes a USB-typed broadcast to, from a config chain: output ON, not
    S1 on a Maestro_Remote board, not the Kyber's port, a PWM output or a port a local Maestro / MP3 / DFPlayer / HCR
    owns."""
    up = [t.upper() for t in tokens]
    out = set()
    for p in range(1, 6):
        if f"?BCAST,OUT,S{p},ON" not in up or (p == 1 and "?MAESTRO,REMOTE" in up):
            continue
        owned = (rf"^\?KYBER,LOCAL,S{p}\b", rf"^\?MAP,PWM,OUT,S{p}$", rf"^\?MAP,PWM,S\d(,[^,]+)*,(W{me})?S{p}(,|$)",
                 rf"^\?MAESTRO,M\d:W{me}S{p}:", rf"^\?MP3,S{p}:", rf"^\?DFP,S{p}:", rf"^\?HCR,PORT,S{p}:")
        if any(re.match(rx, t) for rx in owned for t in up):
            continue
        out.add(p)
    return out


@test("input.bcast_debug_lines", "Under ?DEBUG,ON a broadcast typed on USB prints 'Broadcasting command:', one 'Sent to SerialN:' for exactly the ports the chain lets it write, 'Sent to S0/USB:' only with S0 echo on, and 'Broadcasted via ESP-NOW:'; with S5 output forced on, a Maestro, an MP3 Trigger, a DFPlayer and an HCR there each give 'Skipping S5 (<device> port)' instead of a write (W1, WDP off; no reboot)", needs=["wcb1"], links=[])
def bcast_debug_lines(bench):
    """Coverage re-scan 2026-10-12, bcast.debug_lines. processBroadcastCommand (WCB.ino) skips a port silently for the
    Maestro_Remote S1, the Kyber port, a PWM output, the source and an output flag that is off, then names a Maestro /
    MP3 Trigger / DFPlayer / HCR port it skips under debugEnabled, and prints 'Sent to SerialN' for each write. Each
    device sits on W1 S5 for a moment with WDP off (pwm.p_guard_device_ports' pattern), with S5's output forced on so
    the device term is what skips it; each kind's baseline route is re-sent or the kind cleared, Maestro 5 is cleared,
    and S5's baud, flags and label are replayed from the baseline."""
    from suites.s14_pwm import _no_pwm, _require_free_ports
    from suites.s22_maestro_kyber import _m_lines, _wdp_off
    w = usb_wcb(bench)
    me = bench.usb_wcb_number()
    _no_pwm(bench, 1)
    _require_free_ports(bench, 1, "S5")
    hosted = [t for t in bench.config_tokens(1) if t.upper().startswith(("?HCR,", "?MP3,", "?DFP,"))
              and not re.match(r"^\?(HCR|MP3|DFP),REMOTE,W\d+$", t, re.I)]
    if hosted:
        raise Skip(f"W1 already hosts a device: {hosted}")
    problems = []

    def broadcast():
        t = marker()
        m = w.send(t)
        w.dev.expect(rf"^Broadcasted via ESP-NOW: {t}$", timeout=3, since=m)
        time.sleep(0.3)
        return t, [x.rstrip() for x in w.dev.since(m)]

    with config_guard(bench, 1) as before:
        lines = _m_lines(before[1])
        if len(lines) > 8 or any(re.match(r"^\?MAESTRO,M5:", x, re.I) for x in lines):
            raise Skip("W1 needs a free Maestro slot and no Maestro 5")
        s5_tokens = [x for x in before[1] if re.match(r"^\?(BAUD,S5,|BCAST,(IN|OUT),S5,|LABEL,S5,)", x, re.I)]
        want = _bcast_written(before[1], me)
        with _wdp_off(w, before[1]):
            try:
                w.debug(None, True)
                t, out = broadcast()
                sent = {int(x[len("Sent to Serial")]) for x in out if re.match(rf"^Sent to Serial\d: {t}$", x)}
                if f"Broadcasting command: {t}" not in out:
                    problems.append("no 'Broadcasting command:' line")
                if sent != want:
                    problems.append(f"'Sent to SerialN' for S{sorted(sent)}, the chain lets it write S{sorted(want)}")
                if (f"Sent to S0/USB: {t}" in out) != ("?BCAST,OUT,S0,ON" in before[1]):
                    problems.append("the 'Sent to S0/USB' line does not follow the S0 echo flag")
                if _has(out, "Skipping S"):
                    problems.append(f"a plain broadcast printed {[x for x in out if 'Skipping' in x]}")
                for kind, cmd, ok, name in (
                        ("MAESTRO", "?MAESTRO,M5:W1S5:9600", "✓ Maestro 5: Local S5 at 9600 baud (slot", "Maestro"),
                        ("MP3", "?MP3,S5:9600:V64", "[MP3] Configured: S5 at 9600 baud", "MP3 Trigger"),
                        ("DFP", "?DFP,S5:9600:V0", "[DFP] Configured: S5 at 9600 baud", "DFPlayer"),
                        ("HCR", "?HCR,PORT,S5:9600", "[HCR] Configured on S5 at 9600 baud", "HCR")):
                    if kind == "HCR" and not _has(w.run("?HCR,POLL,OFF"), "[HCR] Poll interval = 0s (off)"):
                        raise AssertionError("?HCR,POLL,OFF did not confirm")
                    out = w.run(cmd)
                    if not _has(out, ok):
                        raise AssertionError(f"setup: {cmd} printed {out}")
                    w.run("?BCAST,OUT,S5,ON")
                    t, out = broadcast()
                    if f"Skipping S5 ({name} port)" not in out:
                        problems.append(f"with {kind} on S5: {[x for x in out if x.startswith(('Skipping', 'Sent to Serial5'))]}")
                    if f"Sent to Serial5: {t}" in out:
                        problems.append(f"with {kind} on S5 the broadcast was written to S5")
                    if kind == "MAESTRO":
                        w.run("?MAESTRO,CLEAR,M5:W1S5")
                    else:
                        route = token(before[1], f"?{kind},REMOTE,")
                        w.run(route if route else f"?{kind},CLEAR")
            finally:
                w.debug(None, False)
                w.run("?MAESTRO,CLEAR,M5:W1S5")
                for kind in ("DFP", "MP3", "HCR"):
                    route = token(before[1], f"?{kind},REMOTE,")
                    w.run(route if route else f"?{kind},CLEAR")
                if not token(before[1], "?LABEL,S5,"):
                    w.run("?LABEL,CLEAR,S5")
                for x in s5_tokens:
                    w.run(x)
    assert not problems, "; ".join(problems)


@test("input.bcast_dfp_port_excluded", "A DFPlayer port is excluded from broadcasts and its input is not read as commands", needs=["wcb1"])
def bcast_dfp_port_excluded(bench):
    s2, s3, s4, s5 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")
    w = usb_wcb(bench)
    tokens = bench.config_tokens(1, refresh=True)
    if token(tokens, "?DFP,") or token(tokens, "?WDP,OFF"):
        raise Skip("W1 already has a DFPlayer or WDP off")
    require_tokens(bench, 1, "?BAUD,S5,9600")   # ?DFP,CLEAR resets the freed port to 9600 (WCB_DFP.cpp:138)
    restore = [t for t in tokens if t.upper().startswith(("?BCAST,OUT,S5,", "?BCAST,IN,S5,", "?LABEL,S5,"))]
    with config_guard(bench, 1):
        try:
            # WDP off first: a DFPlayer advert makes peers auto-learn and persist a host route (WCB_DFP.cpp:427-435).
            assert _has(w.run("?WDP,OFF"), "[WDP] disabled")
            assert _has(w.run("?DFP,S5"), "[DFP] Configured: S5")
            w.run("?BCAST,OUT,S5,ON")
            a = marker("a")
            watch = Watch(s2, s3, s4, s5)
            w.send(a)
            for l in (s2, s3, s4):
                watch.expect(l, a.encode() + b"\r", timeout=2)
            time.sleep(1.0)
            assert a.encode() not in watch.got(s5), "the DFPlayer port received a broadcast"
            b = marker("b")
            watch = Watch(s4)
            s5.send(f";S4{b}\r".encode())
            time.sleep(2.0)
            assert b.encode() not in watch.got(s4), "input on the DFPlayer port was run as a command"
        finally:
            w.run("?DFP,CLEAR")
            for t in restore:
                w.run(t)
            if not token(restore, "?LABEL,S5,"):
                w.run("?LABEL,CLEAR,S5")
            w.run("?WDP,ON")


# ============================================================ soft-serial behaviour
@test("input.soft_rx_under_soft_tx", "(should) A soft port's input stays intact while the loop task writes soft ports", needs=["wcb1"])
def soft_rx_under_soft_tx(bench):
    """Guards a soft-RX decoder race: EspSoftwareSerial 8.1.0's rxBits() tests "ISR edge buffer empty" and only
    THEN reads micros() (SoftwareSerial.cpp:483-486). A core-1 task switch between the two leaves the edges that
    arrive meanwhile unseen, so it injects a faux stop bit mid-byte: the byte's tail reads as 1s and the bytes after
    it are framed from mid-byte until an idle gap. The S3 reader, serialCommandTask, shares core 1 with other
    priority-1 tasks (loopTask never blocks), so a 1 ms time slice can land in that window; arm A4h (;S4
    near-continuously) exposed it.
    The firmware closes it by suspending the scheduler around WcbSoftSerial available/read/peek (WCB_SoftSerial.h;
    docs/HIL_FIX_TRACKER.md #63). One corrupted line is a broadcast of garbage under the default config, so the bar
    stays 40/40. Arms C (no load) and B (hardware-port load) are controls."""
    s2, s3, s4 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4")
    w = usb_wcb(bench)
    s3.listen(hw=True)   # inject from a probe hardware UART so the probe's own TX timing is not in question
    arms = [("C", None, 0), ("B", ";S2,x", 0.05), ("A4", ";S4,x", 0.05), ("A3", ";S3,x", 0.05),
            ("A4h", ";S4," + "Z" * 58, 0.07)]
    results = {}
    with config_guard(bench, 1):
        w.run("?BCAST,IN,S3,OFF")
        for arm, load, period in arms:
            prime(s3)
            time.sleep(0.5)
            lines = ["***" + padded(arm, 58) for _ in range(40)]
            stop = threading.Event()

            def loader():
                while not stop.is_set():
                    w.dev.send(load)
                    time.sleep(period)

            th = threading.Thread(target=loader, daemon=True) if load else None
            m = w.dev.mark()
            if th:
                th.start()
            try:
                for i in range(0, 40, 10):
                    s3.send(b"".join(x.encode() + b"\r" for x in lines[i:i + 10]))
            finally:   # a failed send must not leave the loader typing ;S into W1 through every later test
                if th:
                    stop.set()
                    th.join()
            time.sleep(1.5)
            got = {x[len("Ignored chain command: "):] for x in w.dev.since(m) if x.startswith("Ignored chain command: ")}
            results[arm] = sum(1 for x in lines if x in got)
        w.run("?BCAST,IN,S3,ON")
    bench.note(f"soft RX exact lines of 40 per arm: {results}")
    assert results["C"] == 40 and results["B"] == 40, f"the controls failed — suspect the wire, not the firmware: {results}"
    assert all(n == 40 for n in results.values()), f"soft-port input corrupted under soft TX: {results}"


@test("input.soft_rx_baud_sweep", "Soft-port input is exact at 19200 and 38400; 57600 loses at most 2 lines of 20 (115200 recorded only: 0/20 by design)", needs=["wcb1"])
def soft_rx_baud_sweep(bench):
    """The bar follows the level-3 GPIO ISR (2026-09-21) and the level-triggered RX (tracker #78). 19200 and 38400 must
    be 20/20: before that fix 38400 read 11-19 of 20 and never 20, so those two are what catch a regression. 57600 gets
    a floor of 18 instead. In the 19 runs since the level-3 ISR (20260921-143146 to 20260924-190733) it read 20/20 in 16;
    the other three read 19 (20260922-095852), 19 (20260922-151421) and 18 (20260924-190733). That is 4 lines of 380,
    about 1%, or one run in six. Each loss decodes byte for byte as one core-1 GPIO-ISR latency spike of half a bit or
    more: a misframed word whose stop bit reads low is dropped, one that reads high is kept as garbage. 57600 has only
    about 8.7 us of that margin (38400 13 us, 19200 26 us), so the same spike is harmless at the lower rates. A floor
    of 18 would have passed some pre-fix runs too (57600 read 9-18 then), which is why 19200 and 38400 stay exact.
    115200 is recorded only (0/20, rxBitSyncISR), and ?BAUD warns only above 57600 (WCB_Storage.cpp:171-181,
    CLAUDE.md rule 13)."""
    s2, s3 = link(bench, 1, "S2"), link(bench, 1, "S3")
    w = usb_wcb(bench)
    counts = {}
    with config_guard(bench, 1) as before:
        orig = token(before[1], "?BAUD,S3,") or "?BAUD,S3,9600"
        try:
            for baud in (19200, 38400, 57600, 115200):
                assert _has(w.run(f"?BAUD,S3,{baud}"), f"Baud rate for Serial3 updated to {baud}")
                s3.listen(baud)
                prime(s3)
                time.sleep(0.5)
                marks = [marker(f"{baud}x") for _ in range(20)]
                watch = Watch(s2)
                s3.send(b"".join(f";S2{x}\r".encode() for x in marks))
                time.sleep(2.5)
                got = watch.got(s2)
                counts[baud] = sum(1 for x in marks if x.encode() + b"\r" in got)
        finally:
            w.run(orig)
            s3.listen()
    bench.note(f"soft RX exact lines of 20 per baud: {counts}")
    # The counts are lines that arrived EXACT, out of 20. 115200 is recorded only (rxBitSyncISR, 0/20 on a classic ESP32).
    assert counts[19200] == 20 and counts[38400] == 20, f"soft RX exact lines of 20 per baud: {counts} (19200/38400 must be 20/20)"
    # 57600's ~1% loss (docstring): 20260924-190733 read 18 here, and the rerun on the same image 20.
    assert counts[57600] >= 18, f"soft RX at 57600 below its ~1% loss floor of 18/20: {counts}"

@test("input.framing_variants", "8N2 input is accepted on hardware and soft ports; wrong-baud input never executes", needs=["wcb1"])
def framing_variants(bench):
    s2, s3, s4 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4")
    w = usb_wcb(bench)
    with config_guard(bench, 1):
        try:
            w.run("?BCAST,IN,S3,OFF")
            s2.listen(9600, fmt="8N2")
            s3.listen(9600, fmt="8N2")
            prime(s2, s3)
            time.sleep(0.3)
            a1, a2 = marker("a"), marker("b")
            watch = Watch(s4)
            s2.send(f";S4{a1}\r".encode())
            time.sleep(0.5)
            s3.send(f";S4{a2}\r".encode())
            watch.expect(s4, a1.encode() + b"\r", timeout=2)
            watch.expect(s4, a2.encode() + b"\r", timeout=2)
            s3.listen(19200)
            b = marker("c")
            watch = Watch(s4)
            s3.send(f";S4{b}\r".encode())
            time.sleep(1.5)
            s3.listen(9600)
            s3.send(b"\r")
            time.sleep(0.5)
            c = marker("d")
            s3.send(f";S4{c}\r".encode())
            watch.expect(s4, c.encode() + b"\r", timeout=2)
            assert b.encode() not in watch.got(s4), "a line sent at the wrong baud executed"
        finally:
            s2.listen()
            s3.listen()
            w.run("?BCAST,IN,S3,ON")


@test("input.softserial_tx_rmt", "S3-S5 transmit through RMT and receive on the chip's interrupt mode (level-triggered on a classic ESP32, tracker #78): reported at ?BAUD for every soft port, and unchanged by a raw mapping", needs=["wcb1"], links=[])
def softserial_tx_rmt(bench):
    """WcbSoftSerial (WCB_SoftSerial.h) hands S3-S5 TX to an RMT channel; applySoftSerialIntTx() then only reports it.
    A port falling back to bit-banging (no free RMT channel) would print '[SOFTSERIAL] S<n>: no RMT channel' at begin
    and report its old protection state here instead - which is exactly what this test would catch.
    It also reports the receive side (tracker #78): on a classic ESP32 (?HW 1/21/23/24) the vendored EspSoftwareSerial
    receives on a level-emulated interrupt (ESP32 erratum GPIO-3.14), on an ESP32-S3 (?HW 31/32) on the stock edge
    interrupt. Checked for each port ?BAUD re-begins here, at 9600 (below ~74880 baud, where the level path applies)."""
    w = usb_wcb(bench)
    tokens = bench.config_tokens(1, refresh=True)
    if token(tokens, "?MAP,SERIAL,S5"):
        raise Skip("W1 S5 already has a serial mapping")
    # The ?BAUD lines below re-issue 9600, so the ports must already be there (A13): the guard would otherwise fail
    # the test on a bench with another rate, after the check itself passed.
    require_tokens(bench, 1, "?BAUD,S2,9600", "?BAUD,S3,9600", "?BAUD,S4,9600", "?BAUD,S5,9600")
    hw = (token(tokens, "?HW,") or "?HW,?").split(",")[1]
    rx_mode = ("level-triggered" if hw in ("1", "21", "23", "24") else
               "edge-triggered" if hw in ("31", "32") else None)   # None: unknown board, any RX line will do
    rmt = "[SOFTSERIAL] S{} TX: RMT (hardware-timed)"
    problems = []
    with config_guard(bench, 1):
        try:
            w.run("?DEBUG,ON")
            for n in "345":
                out = w.run(f"?BAUD,S{n},9600")
                if not _has(out, rmt.format(n)):
                    problems.append(f"?BAUD,S{n}: {out}")
                rx = f"[SOFTSERIAL] S{n} RX: " + (rx_mode or "")
                if not _has(out, rx):
                    problems.append(f"?BAUD,S{n} on ?HW,{hw}: no '{rx}' line: {out}")
            if any("[SOFTSERIAL]" in x for x in w.run("?BAUD,S2,9600")):
                problems.append("?BAUD,S2 printed a [SOFTSERIAL] line for a hardware port")
            out = w.run("?MAP,SERIAL,S5,R,S4")
            if not _has(out, "Serial mapping set: Serial5 (RAW) -> 1 destination(s)"):
                problems.append(f"?MAP,SERIAL,S5,R,S4: {out}")
            if not _has(w.run("?BAUD,S5,9600"), rmt.format(5)):
                problems.append("a raw-mapped S5 no longer reports RMT TX")
            out = w.run("?MAP,SERIAL,CLEAR,S5")
            if not _has(out, "Serial mapping removed for Serial5"):
                problems.append(f"?MAP,SERIAL,CLEAR,S5: {out}")
        finally:
            w.run("?DEBUG,OFF")
    assert not problems, "; ".join(problems)



@test("input.softserial_idle_high_after_boot", "S3-S5 idle HIGH from the moment a WCB boots, and the first line each sends after it arrives exact (an ESP32-S3's RMT line sat LOW until its first write; 1 reboot per WCB with its own USB)", needs=["wcb1"], links=[])
def softserial_idle_high_after_boot(bench):
    """WcbSoftSerial::primeIdleHigh (WCB_SoftSerial.cpp): an ESP32-S3 RMT TX channel does not drive init_level onto the pin
    until its first transaction ends, so every HW 3.x board's S3-S5 sat LOW from boot and the first line each port sent
    began out of frame - the receiver lost its first 6-7 bytes (run 20261005-221308, link.out on W3 S3 and S4: "HIL5F0ADF"
    arrived as 2A 8A "ADF"). The classic ESP32 was already HIGH. Each WCB with its own USB cable restarts once; before
    anything is written, every soft port with a wire must read HIGH on its probe header, then one line from each arrives
    byte-exact. A board whose soft ports have no wire is passed over."""
    problems, checked = [], []
    for n, name in sorted(bench.usb_wcbs().items()):
        ports = [p for p in ("S3", "S4", "S5") if bench.links.get(n, p)]
        if not ports:
            continue
        w = WCB(bench.dev(name))
        w.reboot()
        for p in ports:                       # before the first write: nothing has made the line move yet
            level = bench.links.get(n, p).line_level()
            if level != 1:
                problems.append(f"W{n} {p} read {level} before its first write after the boot, not idle HIGH")
        for p in ports:
            l = link(bench, n, p)
            l.listen()
            text = marker(f"B{n}{p}")
            m = l.mark()
            w.dev.send(f";{p}{text}")
            try:
                l.expect(text.encode() + b"\r", timeout=3, since=m)
            except AssertionError:
                problems.append(f"W{n} {p}: the first line after the boot arrived as {l.received(m)!r}, not {text!r}")
            l.release()
        checked.append(f"W{n} {','.join(ports)}")
    if not checked:
        raise Skip("no WCB with its own USB cable has a wire on S3-S5")
    bench.note("checked after a reboot: " + "; ".join(checked))
    assert not problems, "; ".join(problems)

# ============================================================ soft-port TX rates, line buffers and live ?BAUD (WCB-WP32)
# Every rate ?BAUD takes for a soft port: updateBaudRate (WCB_Storage.cpp:196-213) has no 4800, refuses 128000 and 256000
# on S3-S5, and warns about INPUT only at 57600 and 115200. The RMT encoder clocks at 1 MHz below 4800 baud and at 10 MHz
# from there (WCB_SoftSerial.cpp:14 resolutionFor), in 8- and 12-byte transactions on a classic ESP32 (:69-71), and
# byteHalves splits a run longer than 32767 ticks into several halves (:91-120).
SOFT_TX_BAUDS = (110, 300, 600, 1200, 2400, 9600, 14400, 19200, 38400, 57600, 115200)
# The longest one-level runs a console line can carry (a NUL never reaches a command, WCB.ino:8437): DEL (0x7F) is 7 high
# data bits in a row, and U+0080 goes out as C2 80, whose 0x80 frame opens with 8 low bits (start bit + data bits 0-6).
# At 110 baud those runs are 63,636 and 72,727 ticks: two and three RMT halves. ;S<n> writes the line's bytes as they
# are, UTF-8 included, plus CR (processSerialMessage WCB.ino:7802-7817, writeSerialString :2341-2344).
LONG_RUNS = "\x7f\x7f\u0080\u0080@@~~"
HEAP_RX = re.compile(r"^Heap: (\d+) free, largest block (\d+), min free since boot (\d+)")   # ?STATS, WCB.ino:2128-2131


def _heap_free(w, reads=3):
    """The highest 'Heap: <free>' of a few ?STATS reads: a WiFi packet buffer in flight lowers any single reading."""
    vals = []
    for _ in range(reads):
        m = next((m for m in map(HEAP_RX.match, w.run("?STATS", timeout=6)) if m), None)
        if m:
            vals.append(int(m.group(1)))
        time.sleep(0.2)
    if not vals:
        raise Skip("?STATS prints no 'Heap:' line (older firmware)")
    return max(vals)


@test("input.softserial_tx_baud_table", "W1 S4 transmits byte-exact at every rate ?BAUD takes for a soft port, 110 to 115200 baud: a ;S4 line holding 7- and 8-bit one-level runs (DEL, and U+0080 as C2 80) arrives whole on a probe UART with no framing error", needs=["wcb1"])
def softserial_tx_baud_table(bench):
    """WCB-WP32 row 1. RMT TX (WcbSoftSerial, CLAUDE.md rule 13) was measured only at 9600 and 38400-57600; below 4800
    the encoder changes clock and transaction size and splits long runs across several 15-bit halves, and nothing ran it
    there. Each rate is set with ?BAUD (a live re-begin: applyLiveBaud, WCB.ino:2453-2487) and read on a probe HARDWARE
    channel, whose own framing is not in question at any rate (BIND takes 50-2000000 baud, probe_main.cpp); a rate the
    probe cannot bind is recorded, not failed. At 110 baud the line takes about 2 s on the wire, and W1's loop task, which
    writes it, waits that out."""
    s4 = link(bench, 1, "S4")
    require_tokens(bench, 1, "?BAUD,S4,9600")      # the restore below writes 9600
    w = usb_wcb(bench)
    results, problems, untested = {}, [], []
    with config_guard(bench, 1):
        try:
            for baud in SOFT_TX_BAUDS:
                out = w.run(f"?BAUD,S4,{baud}")
                if not _has(out, f"Baud rate for Serial4 updated to {baud}"):
                    problems.append(f"?BAUD,S4,{baud} printed {out}")
                    continue
                try:
                    s4.listen(baud, hw=True)
                except AssertionError as e:
                    untested.append(f"{baud} ({str(e).splitlines()[0][:80]})")
                    continue
                time.sleep(0.3)
                text = marker("b") + LONG_RUNS + "Z"
                want = text.encode() + b"\r"
                m = s4.mark()
                w.dev.send(f";S4{text}")
                try:
                    s4.expect(want, timeout=len(want) * 10 / baud + 2.0, since=m)
                except AssertionError:
                    pass
                time.sleep(0.3)
                got, errs = s4.received(m), s4.errors(m)
                results[baud] = ("exact" if got == want and not errs
                                 else f"got {got.hex(' ')}, want {want.hex(' ')}, {len(errs)} RXERR")
        finally:
            w.run("?BAUD,S4,9600")
            s4.listen()
    bench.note(f"W1 S4 RMT TX per baud: {results}" + (f"; not measured: {untested}" if untested else ""))
    bad = [f"{b} baud: {r}" for b, r in results.items() if r != "exact"]
    assert not problems and not bad, "; ".join(problems + bad)
    if not results:
        raise Skip(f"the probe could bind no rate: {untested}")


@test("input.line_buffer_heap", "A line that never ends holds no more than the 4 KB line cap: 12 KB with no CR/LF into W1 S3 leaves 'Heap: free' where it started once the cap drops the line, W1 keeps answering and prints no 'Out of memory', and the next line on S3 runs; a 3 KB USB line gives its buffer back afterwards", needs=["wcb1"])
def line_buffer_heap(bench):
    """WCB-WP32 row 2 (re-scan #23, fixed). processIncomingSerial caps a line at 4096 characters on S1-S5 and at 32 KB on
    USB (serialLineMax, WCB.ino:8389-8391): the byte past the cap releases the buffer and prints one '[SERIAL] S3: line
    longer than 4096 characters - dropped', and the rest is dropped up to the line end (:8472-8484). releaseLineBuffer
    (:8380-8387) frees a buffer over 512 characters after every line, where a String would keep its capacity through
    = "". input.line_cap_drops_whole checks what runs; this reads the byte-addressable heap ?STATS reports (WCB.ino:
    2121-2131, CLAUDE.md rule 14). A buffer kept would show as 3-12 KB less free heap; the margins are well above the
    few hundred bytes a WiFi buffer in flight takes. S3's broadcast input is blocked for the test, so a line a lost byte
    ended early cannot reach the mesh."""
    s3 = link(bench, 1, "S3")
    require_tokens(bench, 1, "?BCAST,IN,S3,ON")
    w = usb_wcb(bench)
    problems = []
    with config_guard(bench, 1):
        try:
            w.run("?BCAST,IN,S3,OFF")
            prime(s3)
            time.sleep(0.5)
            base = _heap_free(w)
            m = w.dev.mark()
            during = []
            for k in range(1, 13):                   # 12 x 1000 bytes: about 12.5 s at 9600 baud
                s3.send(b"X" * 1000)
                if k in (6, 9, 12):
                    during.append(_heap_free(w))
            drops = [x for x in w.dev.since(m) if x.startswith("[SERIAL] S3: line longer than 4096 characters - dropped")]
            s3.send(b"\r")
            time.sleep(0.5)
            t = marker()
            s3.send(f";S0{t}\r".encode())
            try:
                w.dev.expect(rf"^{t}$", timeout=4, since=m)
            except AssertionError:
                problems.append("the ;S0 line after the over-long one did not run")
            after_stream = _heap_free(w)
            u = marker("u")
            w.dev.send(f";S0{u}" + "Y" * 3000)
            try:
                w.dev.expect(rf"^{u}Y", timeout=5, since=m)
            except AssertionError:
                problems.append("the 3 KB USB line did not run")
            time.sleep(1.0)
            after_usb = _heap_free(w)
            lines = [x.rstrip() for x in w.dev.since(m)]
            rebooted = w.rebooted_since(m)
        finally:
            w.run("?BCAST,IN,S3,ON")
    bench.note(f"W1 heap free: {base} before; {during} with 6, 9 and 12 KB of one S3 line; {after_stream} after it; "
               f"{after_usb} after a 3 KB USB line; {len(drops)} drop line(s)")
    assert not rebooted, "W1 rebooted during the over-long line"
    assert not [x for x in lines if "Out of memory" in x], "W1 printed 'Out of memory'"
    assert drops, "no '[SERIAL] S3: line longer than 4096 characters - dropped' line"
    low = [d for d in during if d < base - 1536]
    assert not low, f"free heap fell to {during} (from {base}) while S3's line grew past its cap: the buffer was kept"
    assert after_usb >= after_stream - 1024, f"a 3 KB USB line left free heap at {after_usb}, from {after_stream}: its buffer was kept"
    assert not problems, "; ".join(problems)


@test("input.usb_line_over_heap_dropped_whole", "(should) A USB line longer than W1's heap can hold - over its largest free block, under the 32 KB USB line cap - is dropped whole with a '[SERIAL] S0: ... dropped' line, or runs whole and verified: never its head alone, which has lost the ^?CHK the tail carried", needs=["wcb1"], links=[])
def usb_line_over_heap_dropped_whole(bench):
    """Probable firmware defect, found while writing WCB-WP32 row 2. The USB line cap is 32 KB (serialLineMax, WCB.ino:
    8389-8391, decision D16), but with WiFi in AP mode the largest free block is about 16-17 KB (CLAUDE.md rule 14), so a
    longer line meets a failed allocation before the cap. processIncomingSerial ignores the append's result
    (`serialBuffer += c`, WCB.ino:8474-8475; Arduino String::concat returns false and leaves the String as it was): the
    line stops growing without a word, every later character is lost, and at the line end the head runs as if it were
    the whole line. A chain loses its ^?CHK with the tail, so parseCommandsAndEnqueue runs the head unverified
    (:2703-2768), its last token cut mid-value - what #23's cap drops a line whole to prevent (:8476-8484). Here every
    token is ;S0<2-character tag><4 digits>, so what ran is counted on USB; the line is the largest free block plus
    4 KB. W1's heap is nearly used up for the few seconds the line takes to read and parse. Skipped when a line that
    long would pass the cap, which drops it whole anyway (input.line_cap_drops_whole)."""
    w = usb_wcb(bench)
    mm = next((m for m in map(HEAP_RX.match, w.run("?STATS", timeout=6)) if m), None)
    if not mm:
        raise Skip("?STATS prints no 'Heap:' line (older firmware)")
    largest = int(mm.group(2))
    size = largest + 4096
    if size >= 32768:
        raise Skip(f"W1's largest free block is {largest} bytes: a line past it passes the 32 KB cap, which drops it whole")
    tag = "Q" + nonce()[:1]
    tokens = [f";S0{tag}{k:04d}" for k in range(size // 10)]
    chain = "^".join(tokens)
    line = f"{chain}^?CHK{zlib.crc32(chain.encode()) & 0xFFFFFFFF:08X}"
    m = w.dev.mark()
    w.dev.send_paced(line)
    last, still, end = -1, time.monotonic(), time.monotonic() + 40.0
    while time.monotonic() < end:                     # until W1's console has been quiet for 3 s
        n = len(w.dev.since(m))
        if n != last:
            last, still = n, time.monotonic()
        elif time.monotonic() - still >= 3.0:
            break
        time.sleep(0.2)
    out = [x.rstrip() for x in w.dev.since(m)]
    ran = sum(1 for x in out if re.match(rf"^{tag}\d{{0,4}}$", x))
    dropped = [x for x in out if x.startswith("[SERIAL] S0:") and "dropped" in x]
    verified = any("Command checksum VERIFIED" in x for x in out)
    rebooted = w.rebooted_since(m)
    after = _heap_free(w)
    bench.note(f"a {len(line)}-byte USB line (largest free block {largest}): {ran} of {len(tokens)} tokens ran, "
               f"checksum verified {verified}, drop line {dropped[:1]}; heap free afterwards {after}")
    assert not rebooted, "W1 rebooted while it read a USB line longer than its heap"
    assert (ran == len(tokens) and verified) or (ran == 0 and dropped), \
        (f"{ran} of {len(tokens)} tokens of a {len(line)}-byte checksummed USB line ran (checksum verified: {verified}, "
         f"drop line: {dropped[:1]}): the head ran on its own")


@test("input.usb_line_cap_32k", "With W1's WiFi off, so its largest free block is past 32 KB, a 33 KB checksummed ;S0 chain typed on USB meets the cap: one '[SERIAL] S0: line longer than 32768 characters - dropped' line, no token runs, nothing verifies, and the next line runs (sent up to three times while the heap drops it first); W1's own access point is put back (2 reboots)", needs=["wcb1"], links=[], opt_in="wifi_modes", opt_in_why="turns W1's access point off for one boot and reboots it twice")
def usb_line_cap_32k(bench):
    """Coverage re-scan 2026-10-12, reader.line_cap_usb. processIncomingSerial (WCB.ino) appends a character only while
    the line is shorter than serialLineMax (32768 on USB, 4096 on S1-S5) and drops the whole line past it, so its head
    never runs without the ^?CHK its tail carried. In AP mode the largest free block (~16-17 KB) is below the cap, so a
    long line meets the heap-failure arm first (input.usb_line_over_heap_dropped_whole); with WiFi off the cap arm is
    the one reached. A mode applies only at boot (processWifiCommand, WCB_WiFi.cpp), so W1 boots once with WiFi off and
    once more with its own ?WIFI,AP line replayed (s28 _restore_ap: the line is never printed). Every token is
    ;S0<tag><5 digits>, so what ran is counted on USB."""
    from suites.s28_wifi import _restore_ap, _wifi_token
    w = usb_wcb(bench)
    problems = []
    with config_guard(bench, 1) as before:
        tok, mode, ssid, _ = _wifi_token(before[1])
        if mode != "AP":
            raise Skip("W1 does not host an access point")
        changed = False
        try:
            out = w.run("?WIFI,OFF")
            changed = True
            if not _has(out, "WiFi disabled — reboot to apply."):
                raise AssertionError(f"?WIFI,OFF printed {out}")
            w.reboot()
            mm = next((m for m in map(HEAP_RX.match, w.run("?STATS", timeout=6)) if m), None)
            if not mm:
                raise AssertionError("?STATS printed no 'Heap:' line")
            largest = int(mm.group(2))
            bench.note(f"W1 with WiFi off: largest free block {largest} bytes")
            if largest < 40000:
                raise AssertionError(f"with WiFi off W1's largest free block is {largest} bytes, too little for a "
                                     f"32 KB line to reach the cap")
            # Growing the line buffer past ~30 KB can need the old and the new copy at once (Arduino's String reallocs
            # in 16-byte steps; one allocation landing after the buffer stops it growing in place), so even with a
            # 45 KB block free the heap guard may drop the line before the cap does: 2:29 into full run 20261013-021405
            # ('line too long for the free heap (32208 characters)'), and in 4 of 16 runs to 2026-10-27 (30832
            # characters, 20261027-100142). The line is still dropped whole (checked each time); only the cap arm went
            # unreached, so the line is sent again, up to three times, before that is a skip.
            heap_drops = []
            for attempt in range(3):
                tag = "Q" + nonce()[:1]
                tokens = [f";S0{tag}{k:05d}" for k in range(33500 // 10)]
                chain = "^".join(tokens)
                line = f"{chain}^?CHK{zlib.crc32(chain.encode()) & 0xFFFFFFFF:08X}"
                m = w.dev.mark()
                w.dev.send_paced(line)
                last, still, end = -1, time.monotonic(), time.monotonic() + 40.0
                while time.monotonic() < end:                     # until W1's console has been quiet for 3 s
                    n = len(w.dev.since(m))
                    if n != last:
                        last, still = n, time.monotonic()
                    elif time.monotonic() - still >= 3.0:
                        break
                    time.sleep(0.2)
                out = [x.rstrip() for x in w.dev.since(m)]
                ran = sum(1 for x in out if re.match(rf"^{tag}\d{{0,5}}$", x))
                drops = [x for x in out if x.startswith("[SERIAL] S0:")]
                bench.note(f"attempt {attempt + 1}: a {len(line)}-byte USB line: {ran} token(s) ran, drop lines {drops[:2]}")
                heap_drop = len(drops) == 1 and re.match(r"^\[SERIAL\] S0: line too long for the free heap \(\d+ characters\) - dropped$",
                                                         drops[0])
                if drops != ["[SERIAL] S0: line longer than 32768 characters - dropped"] and not heap_drop:
                    problems.append(f"expected one '[SERIAL] S0: line longer than 32768 characters - dropped', got {drops[:3]}")
                if ran:
                    problems.append(f"{ran} of the over-long line's tokens ran")
                if _has(out, "Command checksum"):
                    problems.append("the over-long line reached the checksum gate")
                if w.rebooted_since(m):
                    problems.append("W1 rebooted while it read the over-long line")
                if problems or not heap_drop:
                    break
                heap_drops.append(drops[0])
                time.sleep(1.0)
            t = marker()
            if not any(x.strip() == t for x in w.run(f";S0{t}")):
                problems.append("the line after the over-long one did not run")
        finally:
            if changed:
                _restore_ap(w, tok, ssid, problems)
    assert not problems, "; ".join(problems)
    if heap_drop:
        raise Skip(f"W1's heap could not grow the line to the cap three times running ({'; '.join(heap_drops)}): "
                   f"dropped whole each time, nothing ran, but the 32 KB cap arm itself was not reached")
    if heap_drops:
        bench.note(f"the cap arm was reached after {len(heap_drops)} heap drop(s): {heap_drops}")


@test("input.live_baud_text_port", "?BAUD on a soft port while text streams into it neither reboots W1 nor wedges its command reader: five same-rate re-begins of S3 under a stream of comment lines, then 19200 and back with the line quiet, after which a ;S0 line typed into S3 runs", needs=["wcb1"])
def live_baud_text_port(bench):
    """WCB-WP32 row 3. applyLiveBaud (WCB.ino:2453-2487) sets serialReconfigPort, gives a reader already in a drain 12 ms,
    and ends and re-begins the SoftwareSerial, which frees and reallocates its RX buffer; processIncomingSerial skips that
    port meanwhile, before it calls available() (:8394-8400, :8421-8423). map.baud_on_raw_mapped_port covers the raw
    forwarding task's skip (:8758-8760); this is the text parser's. The stream is *** comment lines, which only print
    'Ignored chain command:', and S3's broadcast input is blocked for the test, so a line a re-begin garbles cannot reach
    the mesh. The rate change itself runs with the line quiet: input at the wrong rate decodes as random bytes, and a
    random ;M line would move a servo (W1's M1 has a proxy on NaviCore's dome Maestro, hil/servos.py)."""
    s3 = link(bench, 1, "S3")
    require_tokens(bench, 1, "?BAUD,S3,9600", "?BCAST,IN,S3,ON")
    w = usb_wcb(bench)
    problems = []
    stop = threading.Event()

    def streamer():
        while not stop.is_set():
            s3.send(("***" + padded("L", 40)).encode() + b"\r")
            time.sleep(0.02)

    with config_guard(bench, 1):
        try:
            w.run("?BCAST,IN,S3,OFF")
            prime(s3)
            time.sleep(0.3)
            m = w.dev.mark()
            th = threading.Thread(target=streamer, daemon=True)
            th.start()
            outs = []
            try:
                time.sleep(0.6)
                for _ in range(5):
                    outs.append(w.run("?BAUD,S3,9600"))
                    time.sleep(0.3)
            finally:   # a failed ?BAUD must not leave the streamer typing into S3 through every later test
                stop.set()
                th.join()
            time.sleep(0.5)
            outs.append(w.run("?BAUD,S3,19200"))
            time.sleep(0.3)
            outs.append(w.run("?BAUD,S3,9600"))
            time.sleep(0.3)
            read = sum(1 for x in w.dev.since(m) if x.startswith("Ignored chain command: ***HILL"))
            prime(s3)
            time.sleep(0.3)
            t = marker()
            s3.send(f";S0{t}\r".encode())
            try:
                w.dev.expect(rf"^{t}$", timeout=3, since=m)
            except AssertionError:
                problems.append("a ;S0 line typed into S3 after the re-begins did not run")
            rebooted = w.rebooted_since(m)
        finally:
            stop.set()
            w.run("?BCAST,IN,S3,ON")
            w.run("?BAUD,S3,9600")
    bench.note(f"{read} comment lines read from S3 across five live re-begins")
    assert not rebooted, "W1 rebooted while S3 was re-begun under input"
    missing = [o for o in outs if not any(x.startswith("Baud rate for Serial3 updated to ") for x in o)]
    assert not missing, f"a ?BAUD,S3 did not confirm: {missing}"
    assert read > 0, "no comment line from S3 was read while it streamed: the reader stalled"
    assert not problems, "; ".join(problems)


@test("input.baud_flush_before_rate_change", "A 120-character ;S2 line chained ahead of ?BAUD,S2,19200 reaches W1 S2's device whole at the old 9600 baud: the rate change waits for the UART to drain", needs=["wcb1"])
def baud_flush_before_rate_change(bench):
    """WCB-WP32 row 4. ;S<n> never flushes (processSerialMessage, WCB.ino:7818-7822): on S1/S2 the bytes queue in a 1 KB
    TX buffer and drain on their own. applyLiveBaud drains that queue before it reprograms the divisor (WCB.ino:2461-2463),
    so a line queued just before a rate change goes out at the rate it was written for; the 12 ms grace ahead of it (:2459)
    is far shorter than the 126 ms this line takes. The probe stays at 9600 on a hardware channel, where a tail sent at
    19200 arrives as framing errors or wrong bytes."""
    s2 = link(bench, 1, "S2")
    require_tokens(bench, 1, "?BAUD,S2,9600")
    w = usb_wcb(bench)
    text = padded("F", 120)
    with config_guard(bench, 1):
        try:
            s2.listen(9600, hw=True)
            time.sleep(0.3)
            m, wm = s2.mark(), w.dev.mark()
            w.dev.send(f";S2{text}^?BAUD,S2,19200")
            w.dev.expect(r"^Baud rate for Serial2 updated to 19200", timeout=4, since=wm)
            time.sleep(0.5)
            got, errs = s2.received(m), s2.errors(m)
        finally:
            w.run("?BAUD,S2,9600")
            s2.listen()
    assert got == text.encode() + b"\r" and not errs, \
        f"W1 S2 read at 9600 got {got!r} with {len(errs)} RXERR, expected the 121 bytes whole"


# ============================================================ WDP device announce
# Records are kept until forgotten (NVS wdp_da), so a test that creates one forgets it again in a finally, and each
# first forgets any HIL-named leftovers on its ports (_da_scrub): a run killed between the two would otherwise leave
# one behind for good. Test types always start with HIL, and nothing here touches any other record.
def _da_rows(w):
    return w.run("?WDP,DA")


def _da_listed(rows, port):
    """The types a ?WDP,DA printout lists on <port>, in its order (first heard first). Test types have no spaces."""
    return [x.split()[1] for x in rows if re.match(rf"^\s+{port}\s", x)]


def _da_types(w, port):
    return _da_listed(_da_rows(w), port)


# A forget schedules the wdp_da list save 1 s later (wdpDaMarkDirty, WCB_WDP.cpp:844-847), which wdpDaTick writes from
# loop() (:1162). The GPIO ISR service is not IRAM (WCB.ino:9023-9031), so soft-port RX edges wait out that NVS write and
# the bits on an S3-S5 wire during it are lost. The next test's confirming second announce goes out ~0.9 s after this
# cleanup, right on the save: in 20260924-190733 input.wdpda_port_full's lost "HILF0" (a phantom "633C" record) and
# input.wdpda_persists_reboot's lost its fw/hw keys (saved and reloaded empty); in 20260924-092602 port_full's whole line
# was lost. So a helper that forgot something waits the save out here, in the cleanup of the test that caused it.
DA_SAVE_SETTLE_S = 1.5


def _da_forget(w, port, *types):
    forgot = False
    for t in types:
        forgot |= _has(w.run(f"?WDP,DA,FORGET,{port},{t}"), " forgotten")
    if forgot:
        time.sleep(DA_SAVE_SETTLE_S)


def _da_scrub(w, *ports):
    """Forget the HIL-named records an interrupted earlier run left on these W1 ports."""
    rows = _da_rows(w)
    for p in ports:
        _da_forget(w, p, *[t for t in _da_listed(rows, p) if t.startswith("HIL")])


def _da_types_on(c, port):
    """_da_types for the board behind a Console."""
    m = c.send("?WDP,DA")
    time.sleep(0.6)
    return _da_listed(c.lines(m), port)


def _da_forget_on(c, port, *types):
    m = c.mark()
    for t in types:
        c.send(f"?WDP,DA,FORGET,{port},{t}")
        time.sleep(0.3)
    if _has(c.lines(m), " forgotten"):   # W2 S4 is a soft port too: wait out the save, as _da_forget does
        time.sleep(DA_SAVE_SETTLE_S)


def _da_scrub_on(c, port):
    _da_forget_on(c, port, *[t for t in _da_types_on(c, port) if t.startswith("HIL")])


def _da_row(dump, n, port, type_):
    """The [WDPDA:...] line for one device in a ?WDP,DUMP, or None."""
    return next((x.rstrip() for x in dump if x.startswith(f"[WDPDA:N={n},S={port},TYPE={type_},")), None)


@contextmanager
def _port_unlabelled(bench, w, port):
    """W1's <port> with no ?LABEL while the block runs. A user label outranks the first-heard device type as the port's
    WDP label, so the wdpda label checks need the port bare; on this bench W1 S3-S5 carry labels, and the checks skipped.
    The label goes back afterwards, and config_guard proves W1's config ends byte-identical."""
    label = token(bench.config_tokens(1, refresh=True), f"?LABEL,{port},")
    with config_guard(bench, 1):
        if label:
            w.run(f"?LABEL,CLEAR,{port}")
        try:
            yield
        finally:
            if label:
                w.run(label)


@test("input.wdpda_basic", "An @WDP1 announce on a port is recorded and printed once, saved only by its second announce, and never broadcast", needs=["wcb1"])
def wdpda_basic(bench):
    s2, s3, s4 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4")
    w2s3 = bench.links.get(2, "S3")
    w = usb_wcb(bench)
    me = usb_wcb_number(bench)
    _da_scrub(w, "S3")
    name = "HILDA" + marker()[3:7]
    line = f'@WDP1 {{"type":"{name}","fw":"9.8.7"}}\n'.encode()
    try:
        prime(s3)
        time.sleep(0.3)
        watch = Watch(s2, s4, w2s3)
        m = w.dev.mark()
        s3.send(line)
        time.sleep(1.0)
        rows = _da_rows(w)
        assert any(re.match(rf"^\s+S3\s+{name}\s+fw 9\.8\.7\s+\d+s ago, heard once$", x) for x in rows), f"?WDP,DA after one announce: {rows}"
        assert _da_row(w.run("?WDP,DUMP", timeout=8), me, 3, name) is None, "a device heard once is already in the dump"
        s3.send(line)
        w.dev.expect(rf"^\[WDP-DA\] S3: {name} saved$", timeout=3, since=m)
        prints = [x for x in w.dev.since(m) if x.startswith(f"[WDP-DA] S3: {name} fw 9.8.7")]
        assert len(prints) == 1, f"expected one [WDP-DA] line, got {prints}"
        watch.silent(s2, s4, w2s3, window=0.5)
        rows = _da_rows(w)
        assert any(re.match(rf"^\s+S3\s+{name}\s+fw 9\.8\.7\s+\d+s ago$", x) for x in rows), f"?WDP,DA: {rows}"
        row = _da_row(w.run("?WDP,DUMP", timeout=8), me, 3, name)
        assert row and re.match(rf"^\[WDPDA:N={me},S=3,TYPE={name},FW=9\.8\.7,HW=,CAPS=,SEEN=1,AGE=\d+\]$", row), f"dump row: {row}"
    finally:
        _da_forget(w, "S3", name)


@test("input.wdpda_rejects", "Malformed, foreign, cut-short or run-together @WDP lines vanish; lowercase @wdp1 is ordinary text", needs=["wcb1"])
def wdpda_rejects(bench):
    s2, s3, s4, s5 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")
    require_tokens(bench, 1, "?BCAST,IN,S5,ON", "?BCAST,OUT,S2,ON", "?BCAST,OUT,S3,ON", "?BCAST,OUT,S4,ON")
    w = usb_wcb(bench)
    _da_scrub(w, "S5")
    before = _da_types(w, "S5")
    prime(s5)
    time.sleep(0.3)
    watch = Watch(s2, s3, s4)
    m = w.dev.mark()
    bad_lines = (b'@WDP1 {"fw":"1"}\n', b'@WDP1 {"type":""}\n', b"@WDP1 nojson\n", b'@WDP2 {"type":"HILX"}\n', b"@WDPjunk\n",
                 b'@WDP1 {"type":"HILX1"} tail\n',                      # something after the object
                 b'@WDP1 {"type":"HILX2","fw":"1"\n',                   # cut short: no closing brace
                 b'@WDP1 {"type":"HILX3"}@WDP1 {"type":"HILX4"}\n')     # two boards' announces run together
    for bad in bad_lines:
        s5.send(bad)
        time.sleep(0.3)
    watch.silent(s2, s3, s4, window=1.0)
    hits = [x for x in w.dev.since(m) if x.startswith("[WDP-DA] S5: HILX")]
    assert not hits, f"a malformed announce was accepted: {hits}"
    assert _da_types(w, "S5") == before, "S5 was recorded from a malformed announce"
    watch = Watch(s2, s3, s4)
    s5.send(b'@wdp1 {"type":"HILDF"}\n')
    for l in (s2, s3, s4):
        watch.expect(l, b'@wdp1 {"type":"HILDF"}\r', timeout=2)


@test("input.wdpda_fields", "WDP-DA optional hw/caps, 24/27-char truncation, and ',' ']' scrubbing", needs=["wcb1"])
def wdpda_fields(bench):
    s4, s5 = link(bench, 1, "S4"), link(bench, 1, "S5")
    w = usb_wcb(bench)
    _da_scrub(w, "S4", "S5")
    try:
        prime(s4, s5)
        time.sleep(0.3)
        m = w.dev.mark()
        s4.send(b'@WDP1 {"type":"HILDB","fw":"1","hw":"revB","caps":["hil.a","hil.b"]}\n')
        s5.send(b'@WDP1 {"type":"HIL,DC]ABCDEFGHIJKLMNOPQRSTUVW","fw":"F123456789012345678901234567890"}\n')
        w.dev.expect(r"^\[WDP-DA\] S4: HILDB fw 1$", timeout=3, since=m)
        w.dev.expect(r"^\[WDP-DA\] S5: HIL_DC_ABCDEFGHIJKLMNOPQ fw F12345678901234567890123456$", timeout=3, since=m)
        rows = _da_rows(w)
        text = "\n".join(rows)
        assert re.search(r"^\s+hw revB$", text, re.M) and re.search(r"^\s+caps: hil\.a hil\.b$", text, re.M), f"?WDP,DA: {rows}"
    finally:
        _da_forget(w, "S4", "HILDB")
        _da_forget(w, "S5", "HIL_DC_ABCDEFGHIJKLMNOPQ")


@test("input.wdpda_usb_and_blocked_port", "WDP-DA is ignored on USB but honoured on an input-blocked port", needs=["wcb1"])
def wdpda_usb_and_blocked_port(bench):
    s2, s3, s4, s5 = link(bench, 1, "S2"), link(bench, 1, "S3"), link(bench, 1, "S4"), link(bench, 1, "S5")
    w = usb_wcb(bench)
    _da_scrub(w, "S2")
    try:
        with config_guard(bench, 1):
            w.run("?BCAST,IN,S2,OFF")
            watch = Watch(s3, s4, s5)
            m = w.dev.mark()
            w.send('@WDP1 {"type":"HILDU","fw":"1"}')
            watch.silent(s3, s4, s5, window=1.5)
            # A device elsewhere going quiet is not an accept.
            hits = [x for x in w.dev.since(m) if x.startswith("[WDP-DA]") and not x.endswith(" stopped announcing")]
            assert not hits, f"a USB @WDP1 line was accepted: {hits}"
            prime(s2)
            time.sleep(0.3)
            m = w.dev.mark()
            s2.send(b'@WDP1 {"type":"HILDV","fw":"1"}\n')
            w.dev.expect(r"^\[WDP-DA\] S2: HILDV fw 1$", timeout=3, since=m)
            time.sleep(0.5)
            assert not any("Broadcast blocked from Serial2" in x for x in w.dev.since(m)), "the announce was treated as a broadcast"
            w.run("?BCAST,IN,S2,ON")
    finally:
        _da_forget(w, "S2", "HILDV")


@test("input.wdpda_forget", "?WDP,DA,FORGET drops one device (any case) or a whole port, ?WDP,DA,CLEAR drops all, and a device still announcing comes back", needs=["wcb1"])
def wdpda_forget(bench):
    s2, s3 = link(bench, 1, "S2"), link(bench, 1, "S3")
    w = usb_wcb(bench)
    _da_scrub(w, "S2", "S3")
    a, b, c = "HILFA" + marker()[3:7], "HILFB" + marker()[3:7], "HILFC" + marker()[3:7]
    try:
        prime(s2, s3)
        time.sleep(0.3)
        m = w.dev.mark()
        for l, t in ((s2, a), (s2, b), (s3, c)):
            l.send(f'@WDP1 {{"type":"{t}","fw":"1"}}\n'.encode())
            time.sleep(0.2)
        for p, t in (("S2", a), ("S2", b), ("S3", c)):
            w.dev.expect(rf"^\[WDP-DA\] {p}: {t} fw 1$", timeout=3, since=m)
        out = w.run(f"?WDP,DA,FORGET,S2,{a.lower()}")
        assert _has(out, f"[WDP-DA] S2: {a} forgotten"), f"forget by type, in lower case: {out}"
        assert _da_types(w, "S2") == [b], f"?WDP,DA after forgetting {a}: {_da_rows(w)}"
        out = w.run("?WDP,DA,FORGET,S2,HILNOPE")
        assert _has(out, '[WDP-DA] S2: no device "HILNOPE"'), f"forget of an unknown type: {out}"
        out = w.run("?WDP,DA,FORGET,S9")
        assert _has(out, "[WDP] usage: "), f"forget on a port that doesn't exist: {out}"
        out = w.run("?WDP,DA,FORGET,S2")
        assert _has(out, f"[WDP-DA] S2: {b} forgotten") and not _da_types(w, "S2"), f"forget a whole port: {out}"
        m = w.dev.mark()
        s2.send(f'@WDP1 {{"type":"{a}","fw":"1"}}\n'.encode())
        w.dev.expect(rf"^\[WDP-DA\] S2: {a} fw 1$", timeout=3, since=m)   # a new record, not "heard again"
        rows = _da_rows(w)
        everything = [t for p in ("S1", "S2", "S3", "S4", "S5") for t in _da_listed(rows, p)]
        if any(not t.startswith("HIL") for t in everything):
            raise Skip("forget checks passed; ?WDP,DA,CLEAR skipped: W1 has non-test devices it would forget")
        out = w.run("?WDP,DA,CLEAR")
        assert _has(out, f"[WDP-DA] forgot {len(everything)} device"), f"?WDP,DA,CLEAR: {out}"
        rows = _da_rows(w)
        assert not any(_da_listed(rows, p) for p in ("S1", "S2", "S3", "S4", "S5")), f"?WDP,DA,CLEAR left devices: {rows}"
    finally:
        _da_forget(w, "S2", a, b)
        _da_forget(w, "S3", c)


@test("input.wdpda_propagation", "A WDP-DA device on W2's unlabelled S4 reaches W1 whole (label, record, ?WDP,2 detail), and forgetting it on W2 clears it from W1", needs=["wcb1"])
def wdpda_propagation(bench):
    s4 = link(bench, 2, "S4")
    tokens = bench.config_tokens(2, refresh=True)
    if token(tokens, "?LABEL,S4,") or token(tokens, "?WDP,OFF"):
        raise Skip("W2 S4 is labelled or W2 has WDP off")
    w = usb_wcb(bench)
    name = "HILDP" + marker()[3:7]
    with Console(bench, 2) as c2:
        _da_scrub_on(c2, "S4")
        if _da_types_on(c2, "S4"):
            raise Skip("W2 S4 has non-test devices, which would keep naming the port")
        try:
            prime(s4)
            time.sleep(0.3)
            m = c2.mark()
            announce = f'@WDP1 {{"type":"{name}","fw":"1.0","hw":"revP","caps":["hil.p"]}}\n'.encode()
            s4.send(announce)
            c2.expect(rf"\[WDP-DA\] S4: {name} fw 1\.0", timeout=4, since=m)
            s4.send(announce)                         # the second announce saves it: only then is it advertised
            c2.expect(rf"\[WDP-DA\] S4: {name} saved", timeout=4, since=m)
            time.sleep(3)   # the saved device changes W2's advert and its device list; both go out, then once more
            dump = w.run("?WDP,DUMP", timeout=8)
            assert _has(dump, f"[WDPIF:N=2,S=4,DEV={name}]"), "W1's WDP dump does not show W2 S4's announced type"
            row = _da_row(dump, 2, 4, name)
            assert row == f"[WDPDA:N=2,S=4,TYPE={name},FW=1.0,HW=revP,CAPS=hil.p,SEEN=1,AGE=-]", f"W1's record of it: {row}"
            detail = w.run("?WDP,2")
            assert any(x.strip().startswith(name) and "fw 1.0" in x for x in detail), f"?WDP,2 does not list it: {detail}"
            m = c2.mark()
            c2.send(f"?WDP,DA,FORGET,S4,{name}")
            c2.expect(rf"\[WDP-DA\] S4: {name} forgotten", timeout=3, since=m)
            time.sleep(3)
            dump = w.run("?WDP,DUMP", timeout=8)
            assert not any(x.startswith("[WDPIF:N=2,S=4,") for x in dump), "W2 S4 still labelled in W1's dump after the forget"
            assert _da_row(dump, 2, 4, name) is None, "W1 still lists the forgotten device"
        finally:
            _da_forget_on(c2, "S4", name)


@test("input.wdpda_shared_label_mesh", "Two @WDP1 types taking turns on W2's unlabelled S4: W1 lists both in order and keeps the first as the port label, and W2 sends no extra adverts or device lists", needs=["wcb1"])
def wdpda_shared_label_mesh(bench):
    s4 = link(bench, 2, "S4")
    tokens = bench.config_tokens(2, refresh=True)
    if token(tokens, "?LABEL,S4,") or token(tokens, "?WDP,OFF"):
        raise Skip("W2 S4 is labelled or W2 has WDP off")
    w = usb_wcb(bench)
    a, b = "HILMA" + marker()[3:7], "HILMB" + marker()[3:7]
    la = f'@WDP1 {{"type":"{a}","fw":"1"}}\n'.encode()
    lb = f'@WDP1 {{"type":"{b}","fw":"2"}}\n'.encode()
    with Console(bench, 2) as c2:
        _da_scrub_on(c2, "S4")
        if _da_types_on(c2, "S4"):
            raise Skip("W2 S4 has non-test devices, which would name the port")
        try:
            prime(s4)
            time.sleep(0.3)
            m = c2.mark()
            for l, t in ((la, a), (lb, b)):
                s4.send(l)
                time.sleep(0.3)
                s4.send(l)                            # saved on its second announce
                c2.expect(rf"\[WDP-DA\] S4: {t} saved", timeout=4, since=m)
            time.sleep(3)   # A's save changed W2's advert: let it, the device list and their re-sends reach W1
            dump = w.run("?WDP,DUMP", timeout=8)
            assert _has(dump, f"[WDPIF:N=2,S=4,DEV={a}]"), "W1 does not see the first-heard type as W2 S4's label"
            listed = [re.search(r"TYPE=([^,]*)", x).group(1) for x in dump if x.startswith("[WDPDA:N=2,S=4,")]
            assert listed == [a, b], f"W1's list of W2 S4: {listed}"
            # A label that followed the latest announce would move on every one of these, and each move costs W2 an
            # advert plus a re-send (the on-change check in wdpTick). Refreshes change nothing in the device list either.
            c2.expect(r"MGMT debugging enabled", timeout=3, since=c2.send("?DEBUG,MGMT,ON"))
            try:
                m = c2.mark()
                for _ in range(3):
                    s4.send(lb)
                    time.sleep(1.0)
                    s4.send(la)
                    time.sleep(1.0)
                time.sleep(1.0)
                sent = [x for x in c2.lines(m) if x.startswith("[WDP] advert sent")]
                lists = [x for x in c2.lines(m) if x.startswith("[WDP] device list sent")]
            finally:
                c2.send("?DEBUG,MGMT,OFF")
            assert len(sent) <= 2, f"W2 sent {len(sent)} adverts in 7 s while two devices took turns on S4"
            assert len(lists) <= 2, f"W2 sent {len(lists)} device lists in 7 s although nothing in the list changed"
            assert _has(w.run("?WDP,DUMP", timeout=8), f"[WDPIF:N=2,S=4,DEV={a}]"), "W2 S4's label moved in W1's view while the devices took turns"
        finally:
            _da_forget_on(c2, "S4", a, b)


@test("input.wdpda_ttl", "A saved device goes quiet 90 s after its last announce and is kept, and announcing brings it back; one heard only once is dropped (~3 min)", needs=["wcb1"])
def wdpda_ttl(bench):
    s3 = link(bench, 1, "S3")
    w = usb_wcb(bench)
    me = usb_wcb_number(bench)
    _da_scrub(w, "S3")
    name, once = "HILDT" + marker()[3:7], "HILDO" + marker()[3:7]
    line = f'@WDP1 {{"type":"{name}"}}\n'.encode()
    try:
        prime(s3)
        time.sleep(0.3)
        m = w.dev.mark()
        s3.send(line)
        t0 = time.monotonic()
        s3.send(f'@WDP1 {{"type":"{once}"}}\n'.encode())   # never announced again
        time.sleep(60)
        s3.send(line)                                       # the second announce saves it
        w.dev.expect(rf"^\[WDP-DA\] S3: {name} saved$", timeout=3, since=m)
        dropped = w.dev.expect(rf"^\[WDP-DA\] S3: {once} heard only once, dropped$", timeout=40, since=m)
        once_after = time.monotonic() - t0
        assert once not in _da_types(w, "S3"), "the device heard only once is still listed"
        gone = w.dev.expect(rf"^\[WDP-DA\] S3: {name} stopped announcing", timeout=110, since=m)
        elapsed = time.monotonic() - t0
        bench.note(f"WDP-DA heard-once drop {once_after:.1f} s ({dropped.group(0)}); quiet {elapsed:.1f} s after the first announce")
        assert 88 <= once_after <= 96, f"the heard-once device was dropped {once_after:.1f} s after it, expected ~90"
        assert 148 <= elapsed <= 156, f"went quiet {elapsed:.1f} s after the first announce, expected ~150 (60 + 90)"
        assert name in _da_types(w, "S3"), "the quiet device was dropped instead of kept"
        row = _da_row(w.run("?WDP,DUMP", timeout=8), me, 3, name)
        age = re.search(r",SEEN=0,AGE=(\d+)\]$", row or "")
        assert age and int(age.group(1)) >= 90, f"dump row while quiet: {row}"
        m = w.dev.mark()
        s3.send(line)
        w.dev.expect(rf"^\[WDP-DA\] S3: {name} \(heard again\)$", timeout=3, since=m)
        row = _da_row(w.run("?WDP,DUMP", timeout=8), me, 3, name)
        assert row and ",SEEN=1," in row, f"dump row after it announced again: {row}"
    finally:
        _da_forget(w, "S3", name, once)


@test("input.wdpda_shared_port", "Two @WDP1 types on one port each keep a record; the first heard keeps the port label, so taking turns sends no adverts", needs=["wcb1"])
def wdpda_shared_port(bench):
    s3 = link(bench, 1, "S3")
    w = usb_wcb(bench)
    me = usb_wcb_number(bench)
    _da_scrub(w, "S3")
    a, b = "HILSA" + marker()[3:7], "HILSB" + marker()[3:7]
    la = f'@WDP1 {{"type":"{a}","fw":"1.1"}}\n'.encode()
    lb = f'@WDP1 {{"type":"{b}","fw":"2.2","hw":"revC","caps":["hil.x"]}}\n'.encode()
    with _port_unlabelled(bench, w, "S3"):
        try:
            prime(s3)
            time.sleep(0.3)
            m = w.dev.mark()
            s3.send(la)
            w.dev.expect(rf"^\[WDP-DA\] S3: {a} fw 1\.1$", timeout=3, since=m)
            s3.send(lb)
            w.dev.expect(rf"^\[WDP-DA\] S3: {b} fw 2\.2$", timeout=3, since=m)
            s3.send(la)                                   # each one's second announce saves it
            w.dev.expect(rf"^\[WDP-DA\] S3: {a} saved$", timeout=3, since=m)
            s3.send(lb)
            w.dev.expect(rf"^\[WDP-DA\] S3: {b} saved$", timeout=3, since=m)
            m = w.dev.mark()
            s3.send(la)
            time.sleep(0.5)
            s3.send(lb)
            time.sleep(1.0)
            again = [x for x in w.dev.since(m) if x.startswith("[WDP-DA]")]
            assert not again, f"a re-announce printed again: {again}"
            assert _da_types(w, "S3") == [a, b], f"?WDP,DA: {_da_rows(w)}"
            dump = w.run("?WDP,DUMP", timeout=8)
            da = [x.rstrip() for x in dump if x.startswith(f"[WDPDA:N={me},S=3,")]
            assert len(da) == 2, f"expected two WDPDA records on S3: {da}"
            assert re.match(rf"^\[WDPDA:N={me},S=3,TYPE={a},FW=1\.1,HW=,CAPS=,SEEN=1,AGE=\d+\]$", da[0]), da[0]
            assert re.match(rf"^\[WDPDA:N={me},S=3,TYPE={b},FW=2\.2,HW=revC,CAPS=hil\.x,SEEN=1,AGE=\d+\]$", da[1]), da[1]
            assert _has(dump, f"[WDPIF:N={me},S=3,DEV={a}]"), f"S3's label is not the first-heard type: {[x for x in dump if x.startswith('[WDPIF')]}"
            # A label that followed the latest announce would move on every one of these, and each
            # move costs an advert plus a re-send (the on-change check in wdpTick).
            try:
                assert _has(w.run("?DEBUG,MGMT,ON"), "MGMT debugging enabled")
                m = w.dev.mark()
                for _ in range(3):
                    s3.send(lb)
                    time.sleep(1.0)
                    s3.send(la)
                    time.sleep(1.0)
                time.sleep(1.0)
                sent = [x for x in w.dev.since(m) if x.startswith("[WDP] advert sent")]
            finally:
                w.run("?DEBUG,MGMT,OFF")
            assert len(sent) <= 2, f"{len(sent)} adverts in 7 s while two devices took turns announcing"
            assert _has(w.run("?WDP,DUMP", timeout=8), f"[WDPIF:N={me},S=3,DEV={a}]"), "S3's label moved while the devices took turns"
        finally:
            _da_forget(w, "S3", a, b)


@test("input.wdpda_port_full", "On a full port a newcomer replaces a device heard only once but never a saved one: it is refused until one is forgotten; the first heard keeps the label", needs=["wcb1"])
def wdpda_port_full(bench):
    s4 = link(bench, 1, "S4")
    w = usb_wcb(bench)
    me = usb_wcb_number(bench)
    _da_scrub(w, "S4")
    if _da_types(w, "S4"):
        raise Skip("W1 S4 has non-test devices; the port needs to be empty to fill it")
    tag = marker()[3:7]
    names = [f"HILF{i}{tag}" for i in range(5)]
    lines = [f'@WDP1 {{"type":"{n}","fw":"{i}"}}\n'.encode() for i, n in enumerate(names)]
    with _port_unlabelled(bench, w, "S4"):
        try:
            prime(s4)
            time.sleep(0.3)
            m = w.dev.mark()
            for i in range(3):                             # three saved devices...
                s4.send(lines[i])
                time.sleep(0.3)
                s4.send(lines[i])
                w.dev.expect(rf"^\[WDP-DA\] S4: {names[i]} saved$", timeout=3, since=m)
            s4.send(lines[3])                              # ...and one heard once fill the port
            w.dev.expect(rf"^\[WDP-DA\] S4: {names[3]} fw 3$", timeout=3, since=m)
            m = w.dev.mark()
            s4.send(lines[4])                              # a newcomer may only replace the heard-once one
            w.dev.expect(rf"^\[WDP-DA\] S4: {names[3]} dropped, port full \(4 devices\)$", timeout=3, since=m)
            w.dev.expect(rf"^\[WDP-DA\] S4: {names[4]} fw 4$", timeout=3, since=m)
            s4.send(lines[4])
            w.dev.expect(rf"^\[WDP-DA\] S4: {names[4]} saved$", timeout=3, since=m)
            m = w.dev.mark()
            s4.send(lines[3])                              # four saved: refused, and said only once
            w.dev.expect(rf"^\[WDP-DA\] S4: {names[3]} not added: port full", timeout=3, since=m)
            s4.send(lines[3])
            # Each confirm above re-armed the 1 s wdp_da save (WCB_WDP.cpp:846), so the last one's lands in this sleep, with
            # S4 idle. Slow this test down and it can land under an announce and garble it (DA_SAVE_SETTLE_S).
            time.sleep(1.0)
            refusals = [x for x in w.dev.since(m) if x.startswith(f"[WDP-DA] S4: {names[3]} not added")]
            assert len(refusals) == 1, f"the refusal repeated: {refusals}"
            assert _da_types(w, "S4") == [names[0], names[1], names[2], names[4]], f"?WDP,DA: {_da_rows(w)}"
            w.run(f"?WDP,DA,FORGET,S4,{names[1]}")
            m = w.dev.mark()
            s4.send(lines[3])                              # a free slot again
            w.dev.expect(rf"^\[WDP-DA\] S4: {names[3]} fw 3$", timeout=3, since=m)
            assert _da_types(w, "S4") == [names[0], names[2], names[4], names[3]], f"?WDP,DA: {_da_rows(w)}"
            dump = w.run("?WDP,DUMP", timeout=8)
            assert _has(dump, f"[WDPIF:N={me},S=4,DEV={names[0]}]"), f"S4's label is not the first-heard type: {[x for x in dump if x.startswith('[WDPIF')]}"
        finally:
            _da_forget(w, "S4", *names)


@test("input.wdpda_shared_ttl", "Devices on a shared port go quiet one at a time; a quiet one keeps its place and the port's label (~100 s)", needs=["wcb1"])
def wdpda_shared_ttl(bench):
    s5 = link(bench, 1, "S5")
    w = usb_wcb(bench)
    me = usb_wcb_number(bench)
    _da_scrub(w, "S5")
    a, b = "HILTA" + marker()[3:7], "HILTB" + marker()[3:7]
    la = f'@WDP1 {{"type":"{a}"}}\n'.encode()
    lb = f'@WDP1 {{"type":"{b}"}}\n'.encode()
    with _port_unlabelled(bench, w, "S5"):
        try:
            prime(s5)
            time.sleep(0.3)
            m = w.dev.mark()
            s5.send(la)
            w.dev.expect(rf"^\[WDP-DA\] S5: {a}$", timeout=3, since=m)
            s5.send(la)                                   # saved; A's last announce
            t0 = time.monotonic()
            w.dev.expect(rf"^\[WDP-DA\] S5: {a} saved$", timeout=3, since=m)
            time.sleep(30)
            s5.send(lb)
            w.dev.expect(rf"^\[WDP-DA\] S5: {b}$", timeout=3, since=m)
            s5.send(lb)
            w.dev.expect(rf"^\[WDP-DA\] S5: {b} saved$", timeout=3, since=m)
            next_b, gone = time.monotonic() + 20, None
            while gone is None and time.monotonic() - t0 < 110:
                if time.monotonic() >= next_b:
                    s5.send(lb)   # only the first device goes quiet
                    next_b += 20
                gone = next((x for x in w.dev.since(m) if x.startswith(f"[WDP-DA] S5: {a} stopped announcing")), None)
                time.sleep(0.25)
            elapsed = time.monotonic() - t0
            assert gone, f"{a} did not go quiet within 110 s"
            bench.note(f"first device on a shared port went quiet {elapsed:.1f} s after its only announce")
            assert 88 <= elapsed <= 96, f"{a} went quiet {elapsed:.1f} s after its only announce, expected ~90"
            assert not any(x.startswith(f"[WDP-DA] S5: {b} stopped") for x in w.dev.since(m)), f"{b} went quiet while it kept announcing"
            assert _da_types(w, "S5") == [a, b], f"the quiet device lost its place: {_da_rows(w)}"
            dump = w.run("?WDP,DUMP", timeout=8)
            ra, rb = _da_row(dump, me, 5, a), _da_row(dump, me, 5, b)
            assert ra and ",SEEN=0," in ra and rb and ",SEEN=1," in rb, f"SEEN flags: {ra} / {rb}"
            assert _has(dump, f"[WDPIF:N={me},S=5,DEV={a}]"), "the quiet first-heard device no longer names S5"
        finally:
            _da_forget(w, "S5", a, b)


@test("input.wdpda_persists_reboot", "Saved devices survive a reboot and reload as not heard, in order with every field; announcing brings one back, and a forget survives a reboot too", needs=["wcb1"])
def wdpda_persists_reboot(bench):
    s3 = link(bench, 1, "S3")
    w = usb_wcb(bench)
    me = usb_wcb_number(bench)
    _da_scrub(w, "S3")
    if _da_types(w, "S3"):
        raise Skip("W1 S3 has non-test devices; the order checks need the port to itself")
    a, b = "HILRA" + marker()[3:7], "HILRB" + marker()[3:7]
    la = f'@WDP1 {{"type":"{a}","fw":"3.1","hw":"revR","caps":["hil.r"]}}\n'.encode()
    lb = f'@WDP1 {{"type":"{b}","fw":"3.2"}}\n'.encode()
    try:
        prime(s3)
        time.sleep(0.3)
        m = w.dev.mark()
        for l, t in ((la, a), (lb, b)):
            s3.send(l)
            time.sleep(0.2)
            s3.send(l)                                    # saved on its second announce
            w.dev.expect(rf"^\[WDP-DA\] S3: {t} saved$", timeout=3, since=m)
        time.sleep(2.0)                                   # NVS is written ~1 s after the list changes
        m = w.reboot()
        assert any(re.match(r"^\[WDP-DA\] \d+ serial-attached devices? remembered", x) for x in w.dev.since(m)), \
            "no 'remembered' line at boot"
        rows = _da_rows(w)
        assert _da_listed(rows, "S3") == [a, b], f"?WDP,DA after the reboot: {rows}"
        assert all("not heard since boot" in x for x in rows if re.match(r"^\s+S3\s+HILR", x)), f"?WDP,DA after the reboot: {rows}"
        dump = w.run("?WDP,DUMP", timeout=8)
        row = _da_row(dump, me, 3, a)
        assert row == f"[WDPDA:N={me},S=3,TYPE={a},FW=3.1,HW=revR,CAPS=hil.r,SEEN=0,AGE=-]", f"reloaded record: {row}"
        m = w.dev.mark()
        s3.send(la)
        w.dev.expect(rf"^\[WDP-DA\] S3: {a} fw 3\.1 \(heard again\)$", timeout=3, since=m)
        row = _da_row(w.run("?WDP,DUMP", timeout=8), me, 3, a)
        assert row and ",SEEN=1," in row, f"not live after announcing again: {row}"
        out = w.run(f"?WDP,DA,FORGET,S3,{b}")
        assert _has(out, f"[WDP-DA] S3: {b} forgotten"), out
        time.sleep(2.0)
        w.reboot()
        assert _da_types(w, "S3") == [a], f"the forget did not survive a reboot: {_da_rows(w)}"
    finally:
        _da_forget(w, "S3", a, b)
        # A rebooted W1 relearns each neighbor only from its next advert (up to 60 s): ask the mesh to
        # advertise now, so the next test finds W1's WDP table as full as it was (NaviCore included).
        w.run("?WDP,POLL")
        time.sleep(2.0)


# ------------------------------------------------------------ WDP-DA edge cases (WCB-WP49)
def _da_print_on(c):
    """The ?WDP,DA printout of the board behind a Console."""
    m = c.send("?WDP,DA")
    time.sleep(0.6)
    return [x.rstrip() for x in c.lines(m)]


def _da_entry(rows, port, type_):
    """One device's ?WDP,DA line followed by its 'hw ...' / 'caps: ...' lines, stripped (wdpDaPrint,
    WCB_WDP.cpp:1171-1198), or [] when the port does not list it."""
    for i, x in enumerate(rows):
        if re.match(rf"^\s+{port}\s+{re.escape(type_)}\s", x):
            out = [x]
            for y in rows[i + 1:]:
                if not re.match(r"^\s+(hw |caps: )", y):
                    break
                out.append(y.strip())
            return out
    return []


def _dump_on(c):
    """?WDP,DUMP on the board behind a Console, through its [WDP:END] line."""
    m = c.send("?WDP,DUMP")
    c.expect(r"\[WDP:END,count=\d+\]", timeout=8, since=m)
    return [x.rstrip() for x in c.lines(m)]


def _wdp_label(text):
    """A port label as ?WDP,DUMP prints it: at most 24 characters, with ',' ']' and control characters as '_'
    (wdpScrub WCB_WDP.cpp:421-424; the advert's 24-character cut :318)."""
    return "".join("_" if c in ",]" or ord(c) < 0x20 else c for c in text[:24])


def _port_names(dump, n, port):
    """The [WDPIF] rows a ?WDP,DUMP gives board n's port (1-5)."""
    return [x for x in dump if x.startswith(f"[WDPIF:N={n},S={port},")]


def _learned_peers(w, floor):
    """The ids above the WCBQ floor that W1 will unicast to: its learned peers. Nothing lists them by id, so each
    candidate is asked - a ;W<n> to a non-member prints the refusal instead of sending, and a member gets one read-only
    ?PEERSLIVE (as wdp.clear_learned_relearn in s27 does). The controller id, 20, is never a learned peer."""
    return [n for n in range(floor + 1, 20)
            if not _has(w.run(f";W{n},?PEERSLIVE"), f"WCB {n} is not a reachable target")]


@test("input.wdpda_changed_facts_resave", "A saved WDP-DA device announcing again with a new fw, hw and caps (a reflash) keeps its record and its place with the new facts: W2's ?WDP,DA and W1's view of W2 show them within seconds, and W2 reloads them after a reboot (1 W2 reboot)", needs=["wcb1", "wcb2"])
def wdpda_changed_facts_resave(bench):
    """WCB-WP49 row 1. wdpDaHandleLine refreshes a known type in place and marks the list dirty when its fw, hw or caps
    changed (WCB_WDP.cpp:1016-1024); wdpDaTick saves it 1 s later (wdpDaMarkDirty :844-847, :1162), and wdpDaCheckChanged
    sends the changed list with one re-send (:1368-1378). A change of facts prints nothing - only a new, a re-heard or a
    newly saved device prints (:1048-1054) - so W2's console is recorded, not asserted. W2 reboots on its own USB, and W1
    sees its boot announce before the test ends."""
    s4 = link(bench, 2, "S4")
    if token(bench.config_tokens(2, refresh=True), "?WDP,OFF"):
        raise Skip("W2 has WDP off")
    w, w2 = usb_wcb(bench), WCB(bench.dev("wcb2"))
    name = "HILDC" + marker()[3:7]
    ann = '@WDP1 {{"type":"{}","fw":"{}","hw":"{}","caps":["{}"]}}\n'
    old, new = ("1.0", "revA", "hil.a"), ("2.0", "revB", "hil.b")
    row = "[WDPDA:N=2,S=4,TYPE={},FW={},HW={},CAPS={},SEEN=1,AGE=-]"
    problems = []
    with Console(bench, 2) as c2:
        _da_scrub_on(c2, "S4")
        if len(_da_types_on(c2, "S4")) >= 4:
            raise Skip("W2 S4 already holds four non-test devices")
        try:
            prime(s4)
            time.sleep(0.3)
            m = c2.mark()
            line = ann.format(name, *old).encode()
            s4.send(line)
            time.sleep(0.3)
            s4.send(line)                                     # saved on its second announce
            c2.expect(rf"\[WDP-DA\] S4: {name} saved", timeout=4, since=m)
            time.sleep(3.0)
            first = _da_row(w.run("?WDP,DUMP", timeout=8), 2, 4, name)
            if first != row.format(name, *old):
                raise AssertionError(f"setup: W1's record of the saved device is {first}")
            m = c2.mark()
            s4.send(ann.format(name, *new).encode())
            time.sleep(1.0)
            printed = [x for x in c2.lines(m) if x.startswith("[WDP-DA]") and name in x]
            entry = _da_entry(_da_print_on(c2), "S4", name)
            if not (entry and re.search(r"\sfw 2\.0\s+\d+s ago$", entry[0]) and entry[1:] == ["hw revB", "caps: hil.b"]):
                problems.append(f"W2's ?WDP,DA after the new announce: {entry}")
            time.sleep(3.0)
            now = _da_row(w.run("?WDP,DUMP", timeout=8), 2, 4, name)
            if now != row.format(name, *new):
                problems.append(f"W1's record of it 4 s after the new announce: {now}")
            time.sleep(DA_SAVE_SETTLE_S)                      # the save lands 1 s after the change
            if any(x.startswith("[WDP-DA] could not save the device list") for x in c2.lines(m)):
                raise Skip("W2's NVS refused the device list (wdpDaSave, WCB_WDP.cpp:1085-1091), so a reboot cannot reload it")
            wm = w.dev.mark()
            m = w2.reboot()
            if not any(re.match(r"^\[WDP-DA\] \d+ serial-attached devices? remembered", x) for x in w2.dev.since(m)):
                problems.append("W2's boot log has no '[WDP-DA] ... remembered' line")
            entry = _da_entry(_da_print_on(c2), "S4", name)
            if not (entry and re.search(r"\sfw 2\.0\s+not heard since boot$", entry[0])
                    and entry[1:] == ["hw revB", "caps: hil.b"]):
                problems.append(f"after its reboot W2 lists {entry}")
            try:
                w.dev.expect(r"\[ETM\] WCB2 came ONLINE", timeout=25, since=wm)
            except AssertionError:
                problems.append("W1 did not see W2 come back online within 25 s of its reboot")
            time.sleep(2.0)
        finally:
            _da_forget_on(c2, "S4", name)
    bench.note(f"W2's console when the reflashed device announced: {printed or 'nothing'}")
    assert not problems, "; ".join(problems)


def _check_port_name(w, c2, me, n, dev, name, when, problems, advert):
    """Check that W1's port n is named DEV=dev, with the saved device `name` still listed under it: in W1's own ?WDP,DUMP
    and, unless advert is False, in W2's view of W1 (which follows W1's next advert). Returns whether W2's view carried
    the port's name: advert=None asks, and a port with no row there means W1's 200-byte advert had no room for it."""
    want = [f"[WDPIF:N={me},S={n},DEV={dev}]"]
    dump = [x.rstrip() for x in w.run("?WDP,DUMP", timeout=8)]
    if _port_names(dump, me, n) != want:
        problems.append(f"{when}: W1's dump names S{n} {_port_names(dump, me, n)}, expected {want}")
    if _da_row(dump, me, n, name) is None:
        problems.append(f"{when}: W1's dump no longer lists {name} on S{n}")
    if advert is False:
        return False
    deadline = time.monotonic() + 6.0
    while True:
        seen_dump = _dump_on(c2)
        seen = _port_names(seen_dump, me, n)
        if seen == want or time.monotonic() > deadline:
            break
        time.sleep(1.0)
    if advert is None and not seen:
        return False
    if seen != want:
        problems.append(f"{when}: W2's view of W1 S{n} is {seen}, expected {want}")
    if _da_row(seen_dump, me, n, name) is None:
        problems.append(f"{when}: W2's view of W1 no longer lists {name} on S{n}")
    return True


@test("input.wdpda_manual_label_wins", "A manual ?LABEL keeps naming its port - in W1's ?WDP,DUMP and, through W1's advert, in W2's - while a saved WDP-DA device is listed under it; with the label cleared the device's type names the port, and the label put back names it again", needs=["wcb1"], links=["W1S2|W1S3|W1S4|W1S5"])
def wdpda_manual_label_wins(bench):
    """WCB-WP49 row 2. The advert (WCB_WDP.cpp:312-316) and the dump's self row (:1777-1779) name a port by its ?LABEL and
    fall back to the WDP-DA label - the port's first-heard saved device (wdpDaLabel :956-966) - only when it has none;
    the device list is separate and lists the device either way (:1205-1219). The other s12 DA tests skip their label
    checks on a labelled port, so this one takes a labelled W1 port when there is one (S3 and S5 are, on the bench) and
    otherwise labels a free one for the test. W2 learns a label from W1's next advert, sent within about 0.5 s of a change
    (the on-change check, :392-402); a label with no room in the 200-byte advert is left out of it (:309-311), and then
    only W1's own view is checked. The device type is no longer than the label, so it fits where the label did."""
    w = usb_wcb(bench)
    me = usb_wcb_number(bench)
    tokens = bench.config_tokens(1, refresh=True)
    if token(tokens, "?WDP,OFF"):
        raise Skip("W1 has WDP off")
    wired = [p for p in ("S3", "S5", "S2", "S4") if bench.links.usable(1, p, send=True)]
    if not wired:
        raise Skip("no wired W1 port S2-S5 free of devices")
    port = next((p for p in wired if token(tokens, f"?LABEL,{p},")), wired[0])
    orig = token(tokens, f"?LABEL,{port},")
    label = orig[len(f"?LABEL,{port},"):] if orig else "HILLBL" + nonce()[:4]
    if "^" in label or label.endswith("?"):
        raise Skip(f"W1 {port}'s label cannot be typed back on one console line")
    l, n = bench.links.usable(1, port, send=True), int(port[1])
    shown = _wdp_label(label)
    name = ("HIL" + nonce())[:max(4, min(9, len(shown)))]
    line = f'@WDP1 {{"type":"{name}","fw":"1"}}\n'.encode()
    problems = []
    advert = None
    with config_guard(bench, 1):
        _da_scrub(w, port)
        if _da_types(w, port):
            raise Skip(f"W1 {port} has non-test devices; one of them would name the port once its label is cleared")
        try:
            if not orig:
                w.run(f"?LABEL,{port},{label}")
            prime(l)
            time.sleep(0.3)
            m = w.dev.mark()
            l.send(line)
            time.sleep(0.3)
            l.send(line)                                      # saved on its second announce
            w.dev.expect(rf"^\[WDP-DA\] {port}: {name} saved$", timeout=3, since=m)
            time.sleep(DA_SAVE_SETTLE_S)
            with Console(bench, 2) as c2:
                advert = _check_port_name(w, c2, me, n, shown, name, "while labelled", problems, None)
                w.run(f"?LABEL,CLEAR,{port}")
                _check_port_name(w, c2, me, n, name, name, "with the label cleared", problems, advert)
                w.run(orig or f"?LABEL,{port},{label}")
                _check_port_name(w, c2, me, n, shown, name, "with the label put back", problems, advert)
        finally:
            w.run(orig or f"?LABEL,CLEAR,{port}")
            _da_forget(w, port, name)
    if not advert:
        bench.note(f"W2 never showed W1 {port}'s label (no room in W1's advert?): only W1's own dump was checked")
    assert not problems, "; ".join(problems)


@test("input.wdpda_multiframe_mesh", "Four WDP-DA devices with every field at full length on W2's S4 (120-byte records, one frame each) reach W1 whole and in order, W2 reports a 4-frame list, and ?WDP,2 lists them; forgetting the second on W2 leaves W1 three, in order", needs=["wcb1"])
def wdpda_multiframe_mesh(bench):
    """WCB-WP49 row 3. A device list longer than one 200-byte frame goes out a frame every 25 ms (wdpDaBuildFrame and
    wdpDaSendStep, WCB_WDP.cpp:1290-1363), and a receiver shows a list only once it holds every frame of one hash, then
    in list order (:1440-1500, :1503-1525). Every bench propagation test sends one or two short records, which fit one
    frame. Here each record is 6 + 24 + 27 + 15 + 48 = 120 bytes, the most a record holds (WDP_DA_REC_MAX :830; hw is
    capped at 15, WdpDaDevice WCB_WDP.h), so four make four frames. The four first announces go in first - heard once, in
    RAM only - and then the four that save them, 0.3-0.5 s apart, so the NVS save (1 s after the last) never lands under
    an announce on W2's soft port (docs/HIL_TESTING.md §6). Overflowing W1's 32-record pool needs more neighbours than
    the bench has."""
    s4 = link(bench, 2, "S4")
    if token(bench.config_tokens(2, refresh=True), "?WDP,OFF"):
        raise Skip("W2 has WDP off")
    w = usb_wcb(bench)
    tag = marker()[3:7]
    devs = [((f"HILMF{i}{tag}" + "ABCDEFGHIJKLMNOPQRSTUVWXYZ")[:24], (f"{i}.{tag}." + "0123456789" * 3)[:27],
             (f"rev{i}" + "ABCDEFGHIJKLMNOP")[:15], (f"hil{i}." + "abcdefghijklmnopqrstuvwxyz0123456789" * 2)[:48])
            for i in range(4)]
    lines = [f'@WDP1 {{"type":"{t}","fw":"{f}","hw":"{h}","caps":["{c}"]}}\n'.encode() for t, f, h, c in devs]
    want = [f"[WDPDA:N=2,S=4,TYPE={t},FW={f},HW={h},CAPS={c},SEEN=1,AGE=-]" for t, f, h, c in devs]
    problems = []
    with Console(bench, 2) as c2:
        _da_scrub_on(c2, "S4")
        if _da_types_on(c2, "S4"):
            raise Skip("W2 S4 has non-test devices; four more would not fit its four places")
        c2.expect(r"MGMT debugging enabled", timeout=3, since=c2.send("?DEBUG,MGMT,ON"))
        try:
            prime(s4)
            time.sleep(0.3)
            m = c2.mark()
            for x in lines:                                   # heard once: RAM only, nothing saved yet
                s4.send(x)
                time.sleep(0.35)
            for (t, *_), x in zip(devs, lines):               # each second announce saves one
                s4.send(x)
                c2.expect(rf"\[WDP-DA\] S4: {t} saved", timeout=4, since=m)
            time.sleep(4.0)
            # W2 may list devices on its other ports too, so its whole list is 4 devices and 4 frames or more.
            sends = [tuple(int(g) for g in mm.groups()) for mm in
                     (re.match(r"^\[WDP\] device list sent \((\d+) devices?, (\d+) frames?\)", x) for x in c2.lines(m)) if mm]
            if not any(d >= 4 and f >= 4 for d, f in sends):
                problems.append(f"W2 never sent its list of these four as 4 or more frames: (devices, frames) {sends}")
            got = [x.rstrip() for x in w.run("?WDP,DUMP", timeout=8) if x.startswith("[WDPDA:N=2,S=4,")]
            if got != want:
                problems.append(f"W1's records of W2 S4: {got}, expected {want}")
            detail = [x.strip() for x in w.run("?WDP,2")]
            at = [next((k for k, x in enumerate(detail) if x.startswith(t) and f"fw {f[:14]}" in x), None) for t, f, _, _ in devs]
            if None in at or at != sorted(at):
                problems.append(f"?WDP,2 lists the four at {at}: {detail}")
            m = c2.mark()
            c2.send(f"?WDP,DA,FORGET,S4,{devs[1][0]}")
            c2.expect(rf"\[WDP-DA\] S4: {devs[1][0]} forgotten", timeout=3, since=m)
            time.sleep(DA_SAVE_SETTLE_S + 2.5)
            got = [x.rstrip() for x in w.run("?WDP,DUMP", timeout=8) if x.startswith("[WDPDA:N=2,S=4,")]
            if got != [want[0], want[2], want[3]]:
                problems.append(f"after forgetting {devs[1][0]} W1 lists {got}")
        finally:
            c2.send("?DEBUG,MGMT,OFF")
            time.sleep(0.3)
            _da_forget_on(c2, "S4", *[d[0] for d in devs])
    assert not problems, "; ".join(problems)


@test("input.wdpda_wdp_clear_remote_lists", "?WDP,CLEAR on W1 drops the device lists its neighbours sent but keeps its own: a saved device on W2 S4 leaves W1's dump while W1's own saved device stays, and after ?WDP,POLL W2's unchanged list is taken again (auto-join off meanwhile; learned peers put back)", needs=["wcb1"], links=["W1S2|W1S3|W1S4|W1S5", "W2S4"])
def wdpda_wdp_clear_remote_lists(bench):
    """WCB-WP49 row 4. ?WDP,CLEAR wipes the neighbour table and, with it, the device lists received from neighbours and
    their assembly state, while this board's own records stay (WCB_WDP.cpp:1919-1926). A frame is ignored while the list
    it belongs to is the one already shown (:1451); the clear resets that, so W2's next send of the SAME list - the one
    that follows its solicited advert (:338-346, :366-372) - is taken again. The clear also drops W1's learned peers:
    they are listed first and put back with ?WDP,ADD, auto-join staying off until then, as in wdp.clear_learned_relearn
    (s27). Learned peers are not in the config chain, so that restore is checked here."""
    s24 = link(bench, 2, "S4")
    w = usb_wcb(bench)
    me = usb_wcb_number(bench)
    wired = [p for p in ("S2", "S3", "S4", "S5") if bench.links.usable(1, p, send=True)]
    if not wired:
        raise Skip("no wired W1 port S2-S5 free of devices")
    port = wired[0]
    l1, n1 = bench.links.usable(1, port, send=True), int(port[1])
    if token(bench.config_tokens(2, refresh=True), "?WDP,OFF"):
        raise Skip("W2 has WDP off")
    tag = marker()[3:7]
    own, far = "HILWO" + tag, "HILWR" + tag
    problems = []
    with config_guard(bench, 1) as before:
        if "?WDP,OFF" in before[1] or "?WDP,AUTOJOIN,OFF" in before[1]:
            raise Skip("W1 has WDP or auto-join off")
        floor = int(token(before[1], "?WCBQ,").split(",")[1])
        learned = _learned_peers(w, floor)
        _da_scrub(w, port)
        with Console(bench, 2) as c2:
            _da_scrub_on(c2, "S4")
            if len(_da_types_on(c2, "S4")) >= 4 or len(_da_types(w, port)) >= 4:
                raise Skip(f"W2 S4 or W1 {port} already holds four devices")
            try:
                prime(l1, s24)
                time.sleep(0.3)
                m, cm = w.dev.mark(), c2.mark()
                for wire, t in ((l1, own), (s24, far)):
                    x = f'@WDP1 {{"type":"{t}","fw":"4.2"}}\n'.encode()
                    wire.send(x)
                    time.sleep(0.3)
                    wire.send(x)                              # saved on its second announce
                w.dev.expect(rf"^\[WDP-DA\] {port}: {own} saved$", timeout=3, since=m)
                c2.expect(rf"\[WDP-DA\] S4: {far} saved", timeout=4, since=cm)
                time.sleep(3.0)
                dump = w.run("?WDP,DUMP", timeout=8)
                far_row, own_row = _da_row(dump, 2, 4, far), _da_row(dump, me, n1, own)
                if not far_row or not own_row:
                    raise AssertionError(f"setup: W1's dump shows W2's device as {far_row} and its own as {own_row}")
                own_before = _da_types(w, port)
                if not _has(w.run("?WDP,AUTOJOIN,OFF"), "[WDP] auto-join disabled"):
                    raise AssertionError("?WDP,AUTOJOIN,OFF did not confirm")
                out = w.run("?WDP,CLEAR")
                if not _has(out, "[WDP] neighbor table + learned peers cleared"):
                    problems.append(f"?WDP,CLEAR printed {out}")
                dump = w.run("?WDP,DUMP", timeout=8)
                left = [x.rstrip() for x in dump if x.startswith("[WDPDA:N=2,")]
                if left:
                    problems.append(f"W2's device list survived ?WDP,CLEAR: {left}")
                if _da_row(dump, me, n1, own) is None:
                    problems.append(f"?WDP,CLEAR took W1's own device {own} off its dump")
                if _da_types(w, port) != own_before:
                    problems.append(f"?WDP,CLEAR changed W1's own ?WDP,DA on {port}: {_da_types(w, port)}, was {own_before}")
                if not _has(w.run("?WDP,POLL"), "[WDP] polled"):
                    problems.append("?WDP,POLL did not confirm")
                time.sleep(4.0)
                back = _da_row(w.run("?WDP,DUMP", timeout=8), 2, 4, far)
                if back != far_row:
                    problems.append(f"after ?WDP,POLL W1 shows W2's device as {back}; before the clear, {far_row}")
            finally:
                w.run("?WDP,AUTOJOIN,ON")
                for k in learned:
                    w.run(f"?WDP,ADD,{k}")
                w.run("?WDP,POLL")
                time.sleep(6.0)                               # the learned-peer NVS flush comes 5 s after a change
                _da_forget_on(c2, "S4", far)
                _da_forget(w, port, own)
        final = _learned_peers(w, floor)
        if final != learned:
            problems.append(f"learned peers after the restore: {final}, before: {learned}")
    assert not problems, "; ".join(problems)


# ============================================================ probable bugs, asserted as intended
@test("input.bcast_reset_persists", "(should) ?BCAST,RESET's cleared input blocking stays cleared after ?config", needs=["wcb1"], links=[])
def bcast_reset_persists(bench):
    """Probable firmware bug: resetBroadcastSettingsNamespace clears input blocking in RAM only and never rewrites
    NVS bcast_block (WCB_Storage.cpp:352-382); ?config reloads bcast_block (WCB.ino:2408-2409) and brings it back."""
    w = usb_wcb(bench)
    tokens = bench.config_tokens(1, refresh=True)
    if not token(tokens, "?BCAST,IN,S1,OFF"):
        raise Skip("W1 S1 input is not blocked, nothing to observe")
    recorded = [t for t in tokens if t.upper().startswith("?BCAST,")]
    with config_guard(bench, 1):
        try:
            out = w.run("?BCAST,RESET")
            assert _has(out, "input blocking cleared"), f"?BCAST,RESET said {out}"
            cfg = w.run("?config")
            row = next((x for x in cfg if x.strip().startswith("Serial1 Baud:")), "")
            assert "Broadcast Input: Enabled" in row, f"after ?BCAST,RESET and ?config: {row.strip()}"
        finally:
            for t in recorded:
                w.run(t)


@test("input.checksum_c_chain", "(should) A checksummed chain starting with ?C runs every command", needs=["wcb1"], links=[])
def checksum_c_chain(bench):
    """Probable firmware bug: the ?C checksum branch (WCB.ino:7087-7153) enqueues the whole verified chain with
    enqueueCommand instead of parseCommandsAndEnqueue, so only a mangled first command runs."""
    w = usb_wcb(bench)
    chain = "?CONFIG^?VERSION"
    crc = "%08X" % (zlib.crc32(chain.encode()) & 0xFFFFFFFF)
    control = "?VERSION^?VERSION"
    crc2 = "%08X" % (zlib.crc32(control.encode()) & 0xFFFFFFFF)
    out2 = w.run(f"{control}^?CHK{crc2}", timeout=8)
    assert sum(1 for x in out2 if x.startswith("End of Version")) == 2, f"control chain did not run both: {out2}"
    out = w.run(f"{chain}^?CHK{crc}", timeout=8)
    ran_config = _has(out, "Configuration: Wireless Communication Board")
    ran_version = _has(out, "End of Version")
    assert ran_config and ran_version, (f"only part of a ?C-first checksummed chain ran (config={ran_config}, "
                                        f"version={ran_version}): {[x for x in out if 'Unknown' in x or 'VERIFIED' in x]}")


# ============================================================ coverage re-scan 2026-10-12 (low-risk rows)
@test("input.wdpda_empty_list", "?WDP,DA on a board with no saved serial-attached device (W3) prints the header and '(none — a wired device self-identifies by sending @WDP1)' with no forget hint, and its ?WDP,DUMP carries no [WDPDA:N=3] record", needs=["wcb1"], links=[])
def wdpda_empty_list(bench):
    """Coverage re-scan 2026-10-12, wdpda.print_and_dump. wdpDaPrint (WCB_WDP.cpp) prints the '(none ...)' line when no
    port holds a record, heard or not, and the FORGET/CLEAR hint only when it listed one; wdpDaDump writes a [WDPDA]
    record per saved device. W1 and W2 always hold test devices (the input.wdpda_* tests), so W3 is read on its own USB.
    It is never cleared here: a saved device is not in the config chain and could not be put back."""
    own3 = bench.usb_wcbs().get(3)
    if not own3:
        raise Skip("W3 has no USB console here")
    w3 = WCB(bench.dev(own3))
    rows = [x.rstrip() for x in _da_rows(w3)]
    listed = [x for x in rows if re.match(r"^\s+S\d\s", x)]
    if listed:
        raise Skip(f"W3 holds {len(listed)} serial-attached device(s); clearing them could not be undone")
    bad = []
    if "Serial-attached devices (WDP-DA announces):" not in rows:
        bad.append(f"?WDP,DA printed no header: {rows[:4]}")
    if "  (none — a wired device self-identifies by sending @WDP1)" not in rows:
        bad.append(f"?WDP,DA on an empty list printed {rows[:6]}")
    if _has(rows, "Saved on a device's second announce") or _has(rows, "WDP,DA,CLEAR"):
        bad.append("an empty list still printed the forget hint")
    dump = [x.rstrip() for x in w3.run("?WDP,DUMP", timeout=8)]
    own_rows = [x for x in dump if x.startswith("[WDPDA:N=3,")]
    if own_rows:
        bad.append(f"W3's dump has {len(own_rows)} WDPDA record(s) of its own")
    if not any(x.startswith("[WDP:END,") for x in dump):
        bad.append("W3's ?WDP,DUMP did not finish")
    assert not bad, "; ".join(bad)
