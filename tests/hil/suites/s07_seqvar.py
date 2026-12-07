"""Stored sequences (;C recall, local and mesh-wide) and variables with IF gating."""
import time

from hil.runner import Skip, test
from suites.common import config_guard, marker, usb_wcb, wire


@test("seq.local", "?SEQ,SAVE then ;C<key>,L replays the chain locally", needs=["wcb1", "probe1"])
def seq_local(bench):
    w = usb_wcb(bench)
    probe, ch = wire(bench, 1, "S1")
    with config_guard(bench, 1):
        a, b = marker("a"), marker("b")
        try:
            lines = w.run(f"?SEQ,SAVE,HILSEQ,;S1{a}^;S1{b}")
            assert any("Stored: Key='HILSEQ'" in x for x in lines), f"got {lines}"
            m = probe.dev.mark()
            w.send(";CHILSEQ,L")
            probe.expect_bytes(ch, f"{a}\r{b}\r".encode(), timeout=3, since=m)
        finally:
            w.run("?SEQ,CLEAR,HILSEQ")


@test("seq.timer", "A stored sequence keeps its ;T delay when recalled", needs=["wcb1", "probe1"])
def seq_timer(bench):
    w = usb_wcb(bench)
    probe, ch = wire(bench, 1, "S1")
    with config_guard(bench, 1):
        a, b = marker("a"), marker("b")
        try:
            w.run(f"?SEQ,SAVE,HILSEQT,;S1{a}^;T800^;S1{b}")
            m = probe.dev.mark()
            w.send(";CHILSEQT,L")
            probe.expect_bytes(ch, b.encode(), timeout=4, since=m)
            gap = probe.time_of(ch, b.encode(), m) - probe.time_of(ch, a.encode(), m)
            bench.note(f"recalled timer gap {gap} ms")
        finally:
            w.run("?SEQ,CLEAR,HILSEQT")
        assert 700 <= gap <= 1100, f"gap {gap} ms, expected ~800"


@test("seq.mesh", "A top-level ;C<key> recalls the sequence on every board that has it",
      needs=["wcb1", "probe2"])
def seq_mesh(bench):
    w = usb_wcb(bench)
    probe, ch = wire(bench, 2, "S2")
    with config_guard(bench, 1, 2):
        t = marker()
        w.send(f";W2,?SEQ,SAVE,HILMS,;S2{t}")
        time.sleep(1.5)
        m = probe.dev.mark()
        w.send(";CHILMS")
        try:
            probe.expect_bytes(ch, t.encode() + b"\r", timeout=4, since=m)
        finally:
            w.send(";W2,?SEQ,CLEAR,HILMS")
            time.sleep(1.5)


@test("var.if", "IF,<var>=<n> gates the next command; INC updates the variable", needs=["wcb1", "probe1"])
def var_if(bench):
    w = usb_wcb(bench)
    probe, ch = wire(bench, 1, "S1")
    yes, no = marker("y"), marker("n")
    try:
        w.run(";V,hilv,5")
        m = probe.dev.mark()
        wm = w.send(f"IF,hilv=5^;S1{yes}")
        probe.expect_bytes(ch, yes.encode(), timeout=2, since=m)
        w.dev.expect(r"^\[IF\] .*-> true", timeout=2, since=wm)
        wm = w.send(f"IF,hilv=4^;S1{no}")
        w.dev.expect(r"^\[IF\] .*-> false", timeout=2, since=wm)
        time.sleep(1.0)
        assert no.encode() not in probe.received(ch, m), "gated command ran anyway"
        w.run(";V,hilv,INC,2")
        lines = w.run("?VAR,GET,hilv")
        assert any(x.startswith("[VAR] hilv = 7") for x in lines), f"got {lines}"
    finally:
        w.run("?VAR,CLEAR,hilv")


# ============================================================ ;R: repeat a stored sequence (WCB_SeqRepeat.h)
# Each pass of HILRP adds 1 to the volatile hilrc, so the count says how many passes ran. Volatile variables are not in
# the config, and config_guard puts W1's sequences back.
REP_KEY, REP_VAR = "HILRP", "hilrc"


def _rep_setup(w, *extra):
    """HILRP (and any extra (key, value) sequences) stored, hilrc at 0, no repeat running. Skips on firmware before ;R,
    which answers it 'Invalid Serial Command'."""
    if any("Invalid Serial Command" in x for x in w.run(";R,STOP")):
        raise Skip("this firmware has no ;R (WCB_SeqRepeat, branch storage-8mb)")
    for key, value in ((REP_KEY, f";V,{REP_VAR},INC"),) + extra:
        out = w.run(f"?SEQ,SAVE,{key},{value}")
        assert any(f"Stored: Key='{key}'" in x for x in out), f"setup: {key} not stored: {out}"
    w.run(f";V,{REP_VAR},0")


def _rep_count(w):
    for x in w.run(f"?VAR,GET,{REP_VAR}"):
        if x.startswith(f"[VAR] {REP_VAR} = "):
            return int(x.split("=")[1])
    return 0


def _rep_cleanup(w, *keys):
    w.run(";R,STOP")
    for key in (REP_KEY,) + keys:
        w.run(f"?SEQ,CLEAR,{key}")
    w.run(f"?VAR,CLEAR,{REP_VAR}")


@test("seq.repeat_runs", ";R<key>,<ms>,<max> runs the sequence at once and then every <ms>, <max> times: '[REPEAT] ... started', each pass a fresh ;C<key>,L run (hilrc counts them), then '[REPEAT] 'HILRP' ended after 5 pass(es): its most passes.' about 4 intervals after the start", needs=["wcb1"])
def repeat_runs(bench):
    """WCB_SeqRepeat.cpp seqRepeatService: the first pass at once, then one every <ms>, a late one not made up."""
    w = usb_wcb(bench)
    with config_guard(bench, 1):
        try:
            _rep_setup(w)
            m = w.dev.mark()
            w.send(f";R{REP_KEY},300,5")
            w.dev.expect(rf"^\[REPEAT\] '{REP_KEY}' started: every 300 ms, at most 5 passes\.", timeout=3, since=m)
            t0 = time.monotonic()
            w.dev.expect(rf"^\[REPEAT\] '{REP_KEY}' ended after 5 pass\(es\): its most passes\.", timeout=6, since=m)
            took = time.monotonic() - t0
            bench.note(f"5 passes 300 ms apart ended {took:.2f} s after the start line")
            assert _rep_count(w) == 5, f"hilrc is {_rep_count(w)}, not 5"
            assert 0.9 <= took <= 2.5, f"5 passes 300 ms apart took {took:.2f} s, not about 1.2"
        finally:
            _rep_cleanup(w)


@test("seq.repeat_until_stop", "UNTIL ends a repeat once it holds, checked before each pass ('ended after 3 pass(es): UNTIL hilrc>=3 holds.'); ;R<key>,STOP ends one mid-way; starting a running key restarts it ('restarted'); ;R lists what runs and 'No repeats running.' when nothing does", needs=["wcb1"])
def repeat_until_stop(bench):
    w = usb_wcb(bench)
    with config_guard(bench, 1):
        try:
            _rep_setup(w)
            m = w.dev.mark()
            w.send(f";R{REP_KEY},200,50,UNTIL,{REP_VAR}>=3")
            w.dev.expect(rf"^\[REPEAT\] '{REP_KEY}' ended after 3 pass\(es\): UNTIL {REP_VAR}>=3 holds\.", timeout=5,
                         since=m)
            assert _rep_count(w) == 3, f"UNTIL {REP_VAR}>=3 left hilrc at {_rep_count(w)}"
            # A long repeat, listed, restarted, stopped.
            w.run(f";V,{REP_VAR},0")
            w.run(f";R{REP_KEY},2000,50")
            listed = [x for x in w.run(";R") if x.startswith("[REPEAT] ")]
            assert len(listed) == 1 and listed[0].startswith(f"[REPEAT] '{REP_KEY}': every 2000 ms,"), f"listed {listed}"
            out = w.run(f";R{REP_KEY},2000,50")
            assert any(f"[REPEAT] '{REP_KEY}' restarted: every 2000 ms" in x for x in out), f"restart printed {out}"
            out = w.run(f";R{REP_KEY},STOP")
            assert any(f"[REPEAT] '{REP_KEY}' ended after 1 pass(es): stopped." in x for x in out), f"stop printed {out}"
            assert "[REPEAT] No repeats running." in [x.rstrip() for x in w.run(";R")]
            assert _rep_count(w) == 2, f"two starts, one pass each, left hilrc at {_rep_count(w)}"
        finally:
            _rep_cleanup(w)


@test("seq.repeat_qstop", "?STOP ends every repeat: typed on USB it ends two at once ('ended after 1 pass(es): stopped (?STOP).' each, then 'No repeats running.'), and inside a sequence run with ;C<key>,L it ends a third; a ?STOP inside a repeated sequence's own pass stops only the delays, so that repeat runs on to its most passes (hilrc counts 3)", needs=["wcb1"])
def repeat_qstop(bench):
    """WCB_SeqRepeat.cpp seqRepeatOnStop, from two of ?STOP's three paths: a typed line (read on serialCommandTask, so
    the next seqRepeatService ends the repeats) and the dispatcher (a stored sequence's ?STOP token, its lineage read).
    HILRX's ?STOP is on a pass's lineage when it repeats, which exempts it: clearing the previous pass's chain is why a
    repeated sequence holds one."""
    w = usb_wcb(bench)
    extra = (("HILRX", f"?STOP^;V,{REP_VAR},INC"), ("HILR1", ";S0r1"))
    problems = []
    with config_guard(bench, 1):
        try:
            _rep_setup(w, *extra)
            w.run(f";R{REP_KEY},5000,50")
            w.run(";RHILR1,5000,50")
            m = w.dev.mark()
            w.send("?STOP")
            for k in (REP_KEY, "HILR1"):
                try:
                    w.dev.expect(rf"^\[REPEAT\] '{k}' ended after 1 pass\(es\): stopped \(\?STOP\)\.", timeout=3, since=m)
                except AssertionError:
                    problems.append(f"a typed ?STOP did not end {k}: {[x.rstrip() for x in w.dev.since(m)][:6]}")
            if "[REPEAT] No repeats running." not in [x.rstrip() for x in w.run(";R")]:
                problems.append("a repeat still runs after ?STOP")
            w.run(";RHILR1,5000,50")
            m = w.dev.mark()
            w.send(";CHILRX,L")
            try:
                w.dev.expect(r"^\[REPEAT\] 'HILR1' ended after 1 pass\(es\): stopped \(\?STOP\)\.", timeout=3, since=m)
            except AssertionError:
                problems.append(f"HILRX's ?STOP, run with ;C, did not end HILR1: {[x.rstrip() for x in w.dev.since(m)][:6]}")
            w.run(f";V,{REP_VAR},0")
            m = w.dev.mark()
            w.send(";RHILRX,300,3")
            try:
                w.dev.expect(r"^\[REPEAT\] 'HILRX' ended after 3 pass\(es\): its most passes\.", timeout=5, since=m)
            except AssertionError:
                problems.append(f"HILRX's own ?STOP ended its repeat: {[x.rstrip() for x in w.dev.since(m)][:6]}")
            if _rep_count(w) != 3:
                problems.append(f"3 passes of HILRX left hilrc at {_rep_count(w)}")
        finally:
            _rep_cleanup(w, *(k for k, _ in extra))
    assert not problems, "; ".join(problems)


@test("seq.repeat_refused", "A repeat the board cannot run is refused with one line and starts nothing: no such sequence, an interval under 100 ms, 0 passes, an UNTIL that is not a condition (after IF's own line) - 'hilrc==1' among them, whose '=1' is not a number - an UNTIL that already holds ('hilrc<true' reads true as 1), a sequence repeating itself from its own body, a repeated sequence starting a repeat - in its last pass too, after the repeat's slot is free - and a fifth repeat while 4 run; ;R,STOP stops all 4", needs=["wcb1"])
def repeat_refused(bench):
    """WCB_SeqRepeat.cpp seqRepeatCommand's refusals, each checked by its line and by hilrc staying 0. The two lineage
    rules stop repeats that re-arm each other: HILRS repeats itself from its own body; HILRQ, repeated, starts HILRP.
    With at most 1 pass, HILRQ's repeat has ended by the time its pass runs (the slot is freed as the pass is queued):
    the pass's lineage still marks it as one (SeqPath::fromRepeat), so HILRP is still refused - before 2026-12-06 it
    started, and two such sequences restarted each other for good (Travis's review of the branch)."""
    w = usb_wcb(bench)
    extra = (("HILRS", ";RHILRS,200,5"), ("HILRQ", f";R{REP_KEY},200,3"),
             ("HILR1", ";S0r1"), ("HILR2", ";S0r2"), ("HILR3", ";S0r3"), ("HILR4", ";S0r4"))
    problems = []
    with config_guard(bench, 1):
        try:
            _rep_setup(w, *extra)

            def refused(cmd, want, timeout=3):
                m = w.dev.mark()
                w.send(cmd)
                try:
                    w.dev.expect(want, timeout=timeout, since=m)
                except AssertionError:
                    problems.append(f"{cmd}: no line matching {want!r}: {[x.rstrip() for x in w.dev.since(m)][:4]}")

            refused(";RHILNOPE,200,5", r"^No command stored under key: 'HILNOPE'")
            refused(f";R{REP_KEY},50,5", r"^\[REPEAT\] The interval is 100 to 1800000 ms, not '50' - 'HILRP' not started\.")
            refused(f";R{REP_KEY},200,0", r"^\[REPEAT\] The most passes is 1 to 10000, not '0' - 'HILRP' not started\.")
            refused(f";R{REP_KEY},200,5,UNTIL,{REP_VAR}",
                    rf"^\[REPEAT\] UNTIL {REP_VAR} is not a condition - 'HILRP' not started\.")
            refused(f";R{REP_KEY},200,5,UNTIL,{REP_VAR}==1",
                    rf"^\[REPEAT\] UNTIL {REP_VAR}==1 is not a condition - 'HILRP' not started\.")
            refused(f";R{REP_KEY},200,5,UNTIL,{REP_VAR}=0", rf"^\[REPEAT\] 'HILRP': UNTIL {REP_VAR}=0 already holds - no passes\.")
            refused(f";R{REP_KEY},200,5,UNTIL,{REP_VAR}<true",
                    rf"^\[REPEAT\] 'HILRP': UNTIL {REP_VAR}<true already holds - no passes\.")
            refused(";CHILRS,L", r"^\[REPEAT\] 'HILRS' cannot repeat itself from inside its own run - not started\.")
            refused(";RHILRQ,1000,2",
                    r"^\[REPEAT\] 'HILRQ' is repeating, and a repeated sequence cannot start a repeat - 'HILRP' not started\.")
            w.run(";R,STOP")
            refused(";RHILRQ,1000,1",
                    r"^\[REPEAT\] This ;R comes from a repeat's pass, and a repeated sequence cannot start a repeat - "
                    r"'HILRP' not started\.")
            w.run(";R,STOP")
            if _rep_count(w) != 0:
                problems.append(f"a refused repeat ran HILRP: hilrc is {_rep_count(w)}")
            for k in ("HILR1", "HILR2", "HILR3", "HILR4"):
                w.run(f";R{k},5000,50")
            refused(f";R{REP_KEY},5000,50", r"^\[REPEAT\] 4 repeats are running already; stop one first")
            out = [x for x in w.run(";R,STOP") if "stopped (;R,STOP)" in x]
            if len(out) != 4:
                problems.append(f";R,STOP stopped {len(out)} repeats, not 4: {out}")
        finally:
            _rep_cleanup(w, *(k for k, _ in extra))
    assert not problems, "; ".join(problems)
