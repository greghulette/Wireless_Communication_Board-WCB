"""The commands and behaviours the 2026-09-24 coverage scan found untested (docs/HIL_TEST_AUDIT.md §7, WP10):
the current ?TRACK command, four old spellings (?MAESTROM..., ?M3xx and the short ?M2/?M3 forms, ?ETMCHAR, ?HELP),
the ;T timer's 30-minute cap and a ;T chain received over the mesh, the ?MGMT and ?RTERM error replies, and the boot
banner on both boards, checked line by line against each board's own config chain.

Restore if aborted: ?DEBUG,OFF / ?DEBUG,MGMT,OFF / ?STOP / ?TRACK,ON on W1's USB console; ?MAESTRO,CLEAR,M8:W11S1 if a
chain shows ?MAESTRO,M8:W11S1:57600; ?WDP,ON if the chain shows ?WDP,OFF; ?WCB,2 and ?reboot on W2's USB console if
W2 answers to another number (mesh.relay_renumber_reboot), then ?WDP,FORGET,<n> on W1 and W3 and, for each Maestro
W2 hosts, ?MAESTRO,CLEAR,M<id>:W<n>S1 on both (WDP auto-adds a proxy to the new number). Nothing here moves a servo.
"""
import re
import time

from hil.runner import Skip, test
from hil.wcb import WCB
from suites.common import (Console, absent_wcbs, config_guard, fault, fault_off, marker, remote_wcbs, require_tokens,
                           snapshot, token, usb_wcb, wifi_mode_token, wire, ws_token)
from suites.s22_maestro_kyber import _wdp_off
from suites.s18_etm_config_wdp import _forget_everywhere


def _has(lines, text):
    return any(text in x for x in lines)


def _in_order(lines, wanted, label):
    i = 0
    for n in wanted:
        while i < len(lines) and n not in lines[i]:
            i += 1
        if i == len(lines):
            return [f"{label}: missing '{n}' (in order)"]
        i += 1
    return []


def _crun(console, cmd, wait=0.8):
    m = console.send(cmd)
    time.sleep(wait)
    return [x.rstrip() for x in console.lines(m)]


# ============================================================ ?TRACK, removed (F5)
@test("misc.track_removed", "?TRACK and its old spellings ?TRACK_ALL_ON / _OFF / ?TRACK_STATUS are gone: each is reported as an unknown command, not silently swallowed", needs=["wcb1"], links=[])
def track_removed(bench):
    """?TRACK set a flag nothing read and no help page listed; it was removed with its legacy spellings on 2026-09-24
    (docs/HIL_TEST_AUDIT.md F5). The legacy dispatcher's last branch names what it did not recognise (WCB.ino)."""
    w = usb_wcb(bench)
    bad = []
    for cmd in ("?TRACK,ON", "?TRACK,OFF", "?TRACK,STATUS", "?TRACK_ALL_ON", "?TRACK_ALL_OFF", "?TRACK_STATUS"):
        out = [x.rstrip() for x in w.run(cmd)]
        if f"Unknown command: {cmd[1:]}" not in out:
            bad.append(f"{cmd} printed {out}")
        if _has(out, "Delivery tracking") or _has(out, "Command delivery tracking"):
            bad.append(f"{cmd} still reached the removed handler")
    assert not bad, "; ".join(bad)


# ============================================================ old spellings
@test("maestro.legacy_no_comma", "Legacy ?MAESTROM<id>:W<wcb>S<port>:<baud> (no comma) adds a Maestro slot like ?MAESTRO,M..., held in the chain in the canonical form; a legacy line not starting with M is refused; cleared after (WDP off)", needs=["wcb1"], links=[])
def maestro_legacy_no_comma(bench):
    """WCB.ino's legacy block hands message.substring(7) to configureMaestro (WCB_Maestro.cpp). The slot is a remote
    placeholder on WCB11, which does not exist, so nothing is ever sent to a real Maestro."""
    w = usb_wcb(bench)
    toks = bench.config_tokens(1, refresh=True)
    if len([t for t in toks if re.match(r"^\?MAESTRO,M\d:", t, re.I)]) >= 9:
        raise Skip("W1's Maestro table is full")
    if any(re.match(r"^\?MAESTRO,M8:W11S", t, re.I) for t in toks):
        raise Skip("W1 already has a Maestro 8 on WCB11")
    problems = []
    with config_guard(bench, 1) as before:
        with _wdp_off(w, before[1]):
            added = False
            try:
                out = w.run("?MAESTROM8:W11S1:57600")
                added = _has(out, "✓ Maestro 8: Remote on WCB11 (unicast, slot ")
                if not added:
                    problems.append(f"?MAESTROM8:W11S1:57600 printed {out}")
                if "?MAESTRO,M8:W11S1:57600" not in snapshot(bench, 1):
                    problems.append("the chain lacks ?MAESTRO,M8:W11S1:57600")
                out = w.run("?MAESTROX8:W11S1:57600")
                if not (_has(out, "Invalid format. Use: ?MAESTRO,M<maestroID>:W<wcb>S<port>:<baud>")
                        and _has(out, "Example: ?MAESTRO,M2:W2S1:57600")):
                    problems.append(f"?MAESTROX8:... printed {out}")
            finally:
                out = w.run("?MAESTRO,CLEAR,M8:W11S1")
                if added and not _has(out, "Cleared Maestro M8:W11S1 (freed slot "):
                    problems.append(f"clearing the placeholder printed {out}")
    assert not problems, "; ".join(problems)


@test("ident.legacy_mac_short", "Legacy ?M3xx rewrites MAC octet 3 (with its own value, so nothing changes); a non-hex ?M3ZZ and the short ?M2 / ?M3 forms are refused", needs=["wcb1"], links=[])
def legacy_mac_short(bench):
    """update2ndMACOctet / update3rdMACOctet (WCB.ino). ?M2xx with a value is ident.mac_octet2_live; writing octet 3's
    own value back touches NVS but changes nothing, and config_guard proves the chain is unchanged."""
    w = usb_wcb(bench)
    problems = []
    with config_guard(bench, 1) as before:
        cur = token(before[1], "?MAC,3,")
        if cur is None:
            raise Skip("W1's chain lacks ?MAC,3")
        orig = cur[len("?MAC,3,"):].upper()
        for cmd, want in ((f"?M3{orig}", f"Updated the 3rd Octet to 0x{orig}"),
                          ("?M3ZZ", "Invalid hex value for 3rd MAC octet. Use two hex digits (00-FF)."),
                          ("?M3", "Invalid command. Use ?M3xx where xx is two hex digits."),
                          ("?M2", "Invalid command. Use ?M2xx where xx is two hex digits.")):
            out = [x.rstrip() for x in w.run(cmd)]
            if want not in out:
                problems.append(f"{cmd} printed {out}, expected {want!r}")
    assert not problems, "; ".join(problems)


@test("etm.char_legacy", "Legacy ?ETMCHAR runs the same ETM characterisation as ?ETM,CHAR: all three phases report per-board rows and it ends with a recommended timeout (loads the mesh for a few seconds)", needs=["wcb1"], links=[])
def etm_char_legacy(bench):
    """startETMChar (WCB.ino). The loss thresholds are etm.char_unicast / etm.char_loaded (s99); this checks that the old
    spelling reaches the same run and that it completes."""
    w = usb_wcb(bench)
    with config_guard(bench, 1):
        m = w.send("?ETMCHAR")
        # The refusals end the run at once (WCB.ino startETMChar): waiting 180 s for a recommendation after one hid the
        # reason (run 20261221-084901: W1's largest free block was 2164 bytes, after a stalled WebSocket session).
        rec = w.dev.expect(r"Recommended ETM timeout: (\d+)ms|\[ETM CHAR\] (Not enough memory to run: .*)|"
                           r"\[ETM\] Characterization aborted: (.*)", timeout=180, since=m)
        if rec.group(1) is None:
            raise AssertionError(f"?ETMCHAR did not run: {rec.group(0).strip()}")
        time.sleep(1)
        lines = w.dev.since(m)
    phases, rows, phase = set(), 0, None
    for t in lines:
        p = re.match(r"^ Phase (\d) - ", t)
        if p:
            phase = int(p.group(1))
            phases.add(phase)
        if phase and re.search(r"WCB\d+: Min: \d+ms, Max: \d+ms, Avg: \d+ms, Missed: \d+%", t):
            rows += 1
    bench.note(f"?ETMCHAR recommended {rec.group(1)} ms; phases {sorted(phases)}, {rows} result rows")
    assert phases == {1, 2, 3}, f"?ETMCHAR reported phases {sorted(phases)}"
    assert rows >= 3, f"?ETMCHAR printed only {rows} per-board result rows"


@test("wcb.help_forms", "?HELP, ?help and a bare ? all print the top-level command reference", needs=["wcb1"], links=[])
def help_forms(bench):
    """processLocalCommand (WCB.ino): an empty message, '?', 'HELP' or 'help' is printCommandHelp(""). The ?<verb>? form
    is wcb.help_trap."""
    w = usb_wcb(bench)
    head = "Wireless Communication Board (WCB) - Command Reference"
    bad = [cmd for cmd in ("?HELP", "?help", "?") if not _has(w.run(cmd), head)]
    assert not bad, f"no command reference for {bad}"


# ============================================================ ?BAUD and ?LABEL validation
@test("help.corrected_pages", "The help pages the re-scan found contradicting the parser now say what it does: DEBUG's one Maestro/Kyber flag, the ?MAESTRO form on the BAUD page, ?SLCS1, 187 characters under CHKSM, ?MAC's receive filter changing at once, WCB numbers 1-20, the legacy ?MAESTRO_CLEAR, a real command in the IF example (re-scan #29)", needs=["wcb1"], links=[])
def help_corrected_pages(bench):
    """WCB coverage re-scan #29 (docs/hil_plan/WCB.md WCB-WP34 row 5). Each line is the corrected text, read from the
    topic page that carries it. ?MAC's page keeps saying a reboot is needed: only the receive filter changes live, the
    board's own address and its peers' are set at boot (setup(), esp_wifi_set_mac)."""
    w = usb_wcb(bench)
    checks = (("?DEBUG?", ["  MAESTRO,ON        Enable Maestro and Kyber frame debug",
                           "  ?DMON / ?DMOFF         - Maestro/Kyber debug (also ?DKON / ?DKOFF)",
                           # the verbs the parser takes and the page left out (coverage re-scan 2026-10-12)
                           "  HCR,ON            Enable HCR debug: the status polls sent and every",
                           "  MGMT,ON           Enable mesh management debug: config pulls,",
                           "  RAW,ON            Enable raw serial forwarding debug"]),
              ("?BAUD?", ["  - Configure a Maestro with ?MAESTRO,M<id>:W<wcb>S<port>:<baud> (see ?MAESTRO)"]),
              ("?LABEL?", ["  ?SLCSx        - Clear label (e.g. ?SLCS1)"]),
              ("?ETM?", ["  - CHKSM adds 12 bytes overhead, reducing max command to 187 chars"]),
              ("?MAC?", ["  - The receive filter changes at once, so this board stops hearing the old group;"]),
              ("?WCB?", ["  number        1-20, must be unique in the system"]),
              ("?MAESTRO?", ["  ?MAESTRO_LIST / ?MAESTRO_CLEAR (every slot) / ?MAESTRO_DEFAULT"]),
              ("?VAR?", ["  IF,mode>2,AND,armed=1^;M13     - compound condition"]),
              ("?", ["    ?WCB,x          Set this board's number (1-20)"]))
    problems = []
    for cmd, wants in checks:
        out = [x.rstrip() for x in w.run(cmd, timeout=8)]
        problems += [f"{cmd} lacks {want.strip()!r}" for want in wants if want not in out]
    assert not problems, "; ".join(problems)


HELP_HEAD = "Wireless Communication Board (WCB) - Command Reference"


@test("help.data_bearing_exempt", "The trailing-'?' help shortcut spares the data-bearing verbs: ?SEQ,SAVE and ?Seq,Save with a value ending in '?' store it, '?' included, and ?SEQ,GET reads it back; ?CMDCHAR,? and ?Cmdchar,? reach the setter and are refused as the function identifier; ?FuncChar,? reaches its setter; while ?DELIM?, ?Delim? and ?SEQ? still print their help pages and change nothing", needs=["wcb1"], links=[])
def help_data_bearing_exempt(bench):
    """Coverage re-scan 2026-10-12, help.data_bearing_exempt. processLocalCommand (WCB.ino) turns any '?' command that
    ends in '?' into printCommandHelp, except when the verb head, upper-cased, starts MGMT, / SEQ, / FUNCCHAR, /
    CMDCHAR, / DELIM, / WIFI, (tracker #95: any letter case). The MGMT and WIFI arms are mesh.frag_trailing_q(_mixed_case)
    and wifi.passphrase_trailing_q, ?DELIM,? is chars.delim_collision_refused; this covers SEQ in both cases, CMDCHAR
    reaching prefixCharOk, a mixed-case FUNCCHAR, and the bare '?DELIM?' / '?SEQ?' forms, which have no comma and so
    are still help. ?CMDCHAR,? is sent with dev.send: if the refusal ever regressed the command character would be '?',
    which ?CMDCHAR,; undoes (the function identifier is tested first, handleSingleCommand). ?FuncChar,? sets the
    identifier it already has."""
    w = usb_wcb(bench)
    me = bench.usb_wcb_number()
    problems = []
    refusal = ("'?' is already the function identifier — the entire '?' command family would stop working. "
               "Pick a different command character.")
    with config_guard(bench, 1) as before:
        if token(before[1], "?CMDCHAR,") != "?CMDCHAR,;" or any(t.upper().startswith(("?DELIM,", "?FUNCCHAR,"))
                                                               for t in before[1]):
            raise Skip("W1's prefix characters are not the defaults ^ ? ;")
        keys = []
        try:
            for verb in ("?SEQ,SAVE", "?Seq,Save"):
                key, value = marker("Q"), marker("v") + "?"
                keys.append(key)
                out = [x.rstrip() for x in w.run(f"{verb},{key},{value}")]
                if f"Stored: Key='{key}', Value='{value}'" not in out:
                    problems.append(f"{verb},<key>,<value ending in '?'> printed {out[:4]}"
                                    + (" (the help page)" if _has(out, HELP_HEAD) else ""))
                got = [x.rstrip() for x in w.run(f"?SEQ,GET,{key}")]
                if f"[MGMT:SEQVAL,{me}]{key},OK,{value}" not in got:
                    problems.append(f"after {verb} ?SEQ,GET read back {got}, not the value with its '?'")
            for line in ("?CMDCHAR,?", "?Cmdchar,?"):
                m = w.dev.mark()
                w.dev.send(line)
                time.sleep(0.6)
                out = [x.rstrip() for x in w.dev.since(m)]
                if refusal not in out:
                    problems.append(f"{line} printed {out[:4]}" + (" (the help page)" if _has(out, HELP_HEAD) else ""))
                if _has(out, "Command character updated to"):
                    problems.append(f"{line} changed the command character")
                    w.dev.send("?CMDCHAR,;")
                    time.sleep(0.5)
            out = [x.rstrip() for x in w.run("?FuncChar,?")]
            if "Local function identifier updated to '?'" not in out:
                problems.append(f"?FuncChar,? printed {out[:4]}" + (" (the help page)" if _has(out, HELP_HEAD) else ""))
            for line, want in (("?DELIM?", "  Sets the command delimiter character used to chain multiple"),
                               ("?Delim?", "  Sets the command delimiter character used to chain multiple"),
                               ("?SEQ?", "Usage: ?SEQ,<command>[,key[,value]]")):
                out = [x.rstrip() for x in w.run(line, timeout=8)]
                if want not in out:
                    problems.append(f"{line} did not print its help page: {out[:4]}")
                if _has(out, "Delimiter updated") or _has(out, "Invalid format"):
                    problems.append(f"{line} reached the setter: {out[:4]}")
        finally:
            for k in keys:
                w.run(f"?SEQ,CLEAR,{k}")
    assert not problems, "; ".join(problems)


@test("help.top_level_spellings", "'??', '? ?' and the mixed-case ?Help print the top-level command reference, as ?, ?HELP and ?help do", needs=["wcb1"], links=[])
def help_top_level_spellings(bench):
    """Coverage re-scan 2026-10-12, help.top_level_forms. processLocalCommand (WCB.ino) gives the reference for an empty
    message, '?', or HELP in any letter case (Greg's call 2026-10-13: ?Help answered 'Unknown command' while every
    other verb took any case) - so '??' (the message '?') is one, and '? ?' is the trailing-'?' shortcut on '? '
    (trimmed to '?', no topic, so the reference). wcb.help_forms covers ?, ?HELP and ?help."""
    w = usb_wcb(bench)
    bad = [cmd for cmd in ("??", "? ?", "?Help", "?hElP") if not _has(w.run(cmd, timeout=8), HELP_HEAD)]
    assert not bad, f"no command reference for {bad}"


HELP_TOPICS = (('DEBUG', 'Usage: ?DEBUG,<command>[,value]'),
              ('MAP', 'Usage: ?MAP,<type>,<options>'),
              ('BAUD', 'Usage: ?BAUD,Sx,<rate>'),
              ('LABEL', 'Usage: ?LABEL,Sx,<text>  /  ?LABEL,CLEAR,Sx  /  ?LABEL,CLEAR,ALL'),
              ('BCAST', 'Usage: ?BCAST,<IN/OUT>,Sx,<ON/OFF>  /  ?BCAST,RESET'),
              ('KYBER', 'Usage: ?KYBER,<command>'),
              ('ETM', 'Usage: ?ETM,<command>[,value]'),
              ('MAC', 'Usage: ?MAC,<octet>,<hex_value>'),
              ('EPASS', 'Usage: ?EPASS,<password>'),
              ('WCB', 'Usage: ?WCB,<number>'),
              ('WCBQ', 'Usage: ?WCBQ,<quantity>'),
              ('MAESTRO', 'Usage: ?MAESTRO,<command>[,options]'),
              ('MP3', 'Usage: ?MP3,<command>[,options]'),
              ('DFP', 'Usage: ?DFP,<command>[,options]   (config/query)'),
              ('DFPLAYER', 'Usage: ?DFP,<command>[,options]   (config/query)'),
              ('HCR', 'Usage: ?HCR,<command>[,options]   (config/query)'),
              ('WLED', 'Usage: ?WLED,<command>[,options]   (config/query)'),
              ('MGMT', 'Usage: ?MGMT,<verb>,<target WCB>[,...]'),
              ('OTA', 'Firmware Update (OTA)'),
              ('OTALOCAL', 'Firmware Update (OTA)'),
              ('VAR', 'User Variables + Conditional Execution'),
              ('SEQ', 'Usage: ?SEQ,<command>[,key[,value]]'),
              ('STATS', 'Usage: ?STATS  /  ?STATS,RESET  /  ?STATS,RPT,...'),
              ('WIFI', 'Usage: ?WIFI[,<mode>[,<ssid>,<password>]]'),
              ('WDP', 'Usage: ?WDP[,<subcommand>]'),
              ('DELIM', '  Sets the command delimiter character used to chain multiple'),
              ('FUNCCHAR', 'Usage: ?FUNCCHAR,<character>'),
              ('CMDCHAR', 'Usage: ?CMDCHAR,<character>'),
              ('NVS', 'Usage: ?NVS'),
              ('ERASE', 'Usage: ?ERASE,NVS'),
              ('LED', 'Usage: ?LED,PIN,<gpio_number>'),
              ('HW', 'Usage: ?HW,<version>'))


@test("help.topic_pages", "Every one of the 32 topic spellings (?DEBUG? ... ?HW?, DFPLAYER and OTALOCAL included) prints its own page - its Usage line or, for OTA, VAR and DELIM, its heading - and never the top-level reference", needs=["wcb1"], links=[])
def help_topic_pages(bench):
    """Coverage re-scan 2026-10-12, help.topic_pages. printCommandHelp (WCB_Help.cpp) upper-cases the topic and prints
    one page per branch; an unknown topic falls through to the reference. help.corrected_pages reads single corrected
    lines from nine pages; this asks for every page once. '?<TOPIC>?' has no comma, so even the data-bearing verbs
    (SEQ, MGMT, WIFI, DELIM ...) take the help shortcut. Read-only."""
    w = usb_wcb(bench)
    bad = []
    for topic, line in HELP_TOPICS:
        out = [x.rstrip() for x in w.run(f"?{topic}?", timeout=8)]
        if line not in out:
            bad.append(f"?{topic}? lacks {line.strip()!r}")
        if _has(out, HELP_HEAD):
            bad.append(f"?{topic}? printed the top-level reference")
    assert not bad, "; ".join(bad)


@test("misc.legacy_verbs_any_case", "?Version, ?Config and ?Backup answer as their upper- and lower-case spellings do, and a mixed-case ?Reboot restarts W1 (1 reboot)", needs=["wcb1"], links=[])
def legacy_verbs_any_case(bench):
    """Coverage re-scan 2026-10-12, reboot.deferred. The legacy table (processLocalCommand, WCB.ino) matched reboot,
    config, backup and version only as all-lower or all-upper, so ?Reboot answered 'Unknown command: Reboot' while the
    verbs matched through rootUpper took any case. Greg's call 2026-10-13: any case. etm.reboot_* cover the deferred
    restart itself."""
    w = usb_wcb(bench)
    problems = []
    if not _has(w.run("?Version"), "Software Version:"):
        problems.append("?Version printed no 'Software Version:' line")
    if _has(w.run("?Config", timeout=8), "Unknown command"):
        problems.append("?Config answered 'Unknown command'")
    if not _has(w.run("?Backup", timeout=15), "*** WCB Configuration Backup"):
        problems.append("?Backup printed no backup header")
    m = w.send("?Reboot")
    try:
        w.wait_boot(m, timeout=40)
    except Exception as e:  # noqa: BLE001
        problems.append(f"?Reboot did not restart W1: {e}")
    assert not problems, "; ".join(problems)


@test("persist.baud_label_validation", "?BAUD and ?LABEL refusals: no rate, an unknown rate, a port outside 1-5, a soft port above 115200; the soft-port warning above 57600, where the rate still applies (put back at once); ?LABEL without text, an unknown form, a bad CLEAR target, and a port outside 1-5, which ?LABEL and the old ?SLCS spelling now name (F7); ?LABEL,CLEAR,ALL clears all five, put back from the baseline", needs=["wcb1"], links=[])
def baud_label_validation(bench):
    """The ?BAUD and ?LABEL handlers (WCB.ino), updateBaudRate and saveSerialLabelToPreferences (WCB_Storage.cpp).
    A port outside 1-5 was ignored with no reply until 2026-09-24 (docs/HIL_TEST_AUDIT.md F7); ?LABEL now answers as
    ?BAUD does, and the old ?SLCSx spelling as ?SLSx does."""
    w = usb_wcb(bench)
    require_tokens(bench, 1, "?BAUD,S5,9600")
    problems = []
    with config_guard(bench, 1) as before:
        labels = [t for t in before[1] if t.upper().startswith("?LABEL,")]
        fmt_baud = "Invalid format. Use: ?BAUD,Sx,rate"
        fmt_clear = "Invalid format. Use: ?LABEL,CLEAR,Sx or ?LABEL,CLEAR,ALL"
        for cmd, want in (("?BAUD", fmt_baud), ("?BAUD,S3", fmt_baud),
                          ("?BAUD,S3,12345", "Invalid baud rate"),
                          ("?BAUD,S6,9600", "Invalid serial port 6 (must be 1-5)"),
                          ("?BAUD,SX,9600", "Invalid serial port 0 (must be 1-5)"),
                          ("?BAUD,S3,128000", "S3 is a software UART - 128000 baud is above the 115200 it supports. Use S1 or S2 for this device."),
                          ("?LABEL,S3", "Invalid format. Use: ?LABEL,Sx,text"),
                          ("?LABEL,FOO", "Invalid LABEL command. Use: ?LABEL ?"),
                          ("?LABEL,CLEAR,X", fmt_clear), ("?LABEL,CLEAR", fmt_clear)):
            out = [x.rstrip() for x in w.run(cmd)]
            if want not in out:
                problems.append(f"{cmd} printed {out}, expected {want!r}")
            if _has(out, "Baud rate for Serial") or _has(out, "label set to"):
                problems.append(f"{cmd} changed a setting")
        for cmd, want in (("?LABEL,S9,HILX", "Invalid serial port 9 (must be 1-5)"),
                          ("?LABEL,CLEAR,S9", "Invalid serial port 9 (must be 1-5)"),
                          ("?LABEL,SX,HILX", "Invalid serial port 0 (must be 1-5)"),
                          ("?SLCS9", "Invalid port. Must be 1-5")):
            out = [x.rstrip() for x in w.run(cmd)]
            if want not in out:
                problems.append(f"{cmd} printed {out}, expected {want!r}")
            if _has(out, "label set to") or _has(out, "label cleared"):
                problems.append(f"{cmd} changed a label")
        warned = False
        try:
            out = [x.rstrip() for x in w.run("?BAUD,S5,115200")]
            warned = True
            if ("Warning: S5 is a software UART - input at 115200 baud is not received reliably (measured exact through "
                    "57600, none at 115200). Output is fine.") not in out:
                problems.append(f"?BAUD,S5,115200 printed no soft-port warning: {out}")
            if "Baud rate for Serial5 updated to 115200" not in out:
                problems.append("?BAUD,S5,115200 did not apply the rate after its warning")
        finally:
            if warned:
                w.run("?BAUD,S5,9600")
        cleared = False
        try:
            out = [x.rstrip() for x in w.run("?LABEL,CLEAR,ALL")]
            cleared = True
            problems += _in_order(out, [f"Serial{k} label cleared" for k in range(1, 6)] + ["All serial labels cleared"], "?LABEL,CLEAR,ALL")
            left = [t for t in snapshot(bench, 1) if t.upper().startswith("?LABEL,")]
            if left:
                problems.append(f"labels left after ?LABEL,CLEAR,ALL: {left}")
        finally:
            if cleared:
                for t in labels:
                    w.run(t)
    assert not problems, "; ".join(problems)


@test("wcb.cmd.legacy_prefix_typos", "Near-miss typos no longer reach a legacy setter: ?CCLEAR,ALL leaves the command character ';', ?DA does not make 'A' the delimiter, and ?STAT, ?SBAUDS1,9600 and ?S69600 answer 'Unknown command' instead of silence (re-scan #8)", needs=["wcb1"], links=[])
def legacy_prefix_typos(bench):
    """WCB coverage re-scan #8 (docs/hil_plan/WCB.md WCB-WP34 row 1). The legacy chain in processLocalCommand matched
    prefixes: ?CCLEAR,ALL (a plausible ?SEQ,CLEAR,ALL) reached ?CC<c> and saved 'L' as the command character, so every
    ';' command became broadcast text; any two-character ?D<x> set the delimiter; and any other ?S... fell into the
    legacy baud form and was dropped with no reply. ?CC and ?LF take one character now, a letter or digit is refused as
    the delimiter, and only ?S<1-5><digits> reaches the baud form. Should one regress, the raw restore runs at once:
    ?CMDCHAR,; for the command character, ?DELIM,^ for the delimiter (neither holds the character they would undo)."""
    w = usb_wcb(bench)
    problems = []
    with config_guard(bench, 1):
        m = w.dev.mark()
        w.dev.send("?CCLEAR,ALL")
        time.sleep(0.6)
        out = [x.rstrip() for x in w.dev.since(m)]
        if _has(out, "CommandCharacter updated to"):
            problems.append(f"?CCLEAR,ALL set the command character: {out}")
            w.dev.send("?CMDCHAR,;")
            time.sleep(0.5)
        elif "Unknown command: CCLEAR,ALL" not in out:
            problems.append(f"?CCLEAR,ALL printed {out}")
        m = w.dev.mark()
        w.dev.send("?DA")
        time.sleep(0.6)
        out = [x.rstrip() for x in w.dev.since(m)]
        if _has(out, "Command delimiter updated to"):
            problems.append("?DA made 'A' the delimiter")
            w.dev.send("?DELIM,^")
            time.sleep(0.5)
        elif "'A' would split ordinary words. Pick a punctuation character for the delimiter." not in out:
            problems.append(f"?DA printed {out}")
        for cmd in ("?STAT", "?SBAUDS1,9600", "?S69600"):
            out = [x.rstrip() for x in w.run(cmd)]
            if f"Unknown command: {cmd[1:]}" not in out:
                problems.append(f"{cmd} printed {out}")
    assert not problems, "; ".join(problems)


@test("wcb.cmd.legacy_s_baud_messages", "The legacy ?S<port><baud> says 'stored in NVS' only when the rate was taken - not after ?S54800's 'Invalid baud rate' - and ?BAUDS5 with no rate prints its usage instead of nothing (re-scan #28)", needs=["wcb1"], links=[])
def legacy_s_baud_messages(bench):
    """WCB coverage re-scan #28 (WCB-WP34 row 3). updateSerialSettings printed 'Updated Serial<n> baud rate to <b> and
    stored in NVS' after updateBaudRate had refused the rate (4800 is not in the table), and the legacy ?BAUDS<n>
    without a comma printed nothing. The rate re-applied here is S5's own."""
    w = usb_wcb(bench)
    require_tokens(bench, 1, "?BAUD,S5,9600")
    problems = []
    with config_guard(bench, 1):
        out = [x.rstrip() for x in w.run("?S59600")]
        for want in ("Baud rate for Serial5 updated to 9600", "Updated Serial5 baud rate to 9600 and stored in NVS"):
            if want not in out:
                problems.append(f"?S59600 lacks {want!r}: {out}")
        out = [x.rstrip() for x in w.run("?S54800")]
        if "Invalid baud rate" not in out:
            problems.append(f"?S54800 printed {out}")
        if _has(out, "stored in NVS"):
            problems.append("?S54800 said 'stored in NVS' after 'Invalid baud rate'")
        out = [x.rstrip() for x in w.run("?BAUDS5")]
        if "Invalid format. Use ?BAUDSx,yyyyy (e.g., ?BAUDS1,57600)" not in out:
            problems.append(f"?BAUDS5 printed {out}")
        if "?BAUD,S5,9600" not in snapshot(bench, 1):
            problems.append("S5's rate changed")
    assert not problems, "; ".join(problems)


@test("wcb.cmd.legacy_wcb_wcbq_spellings", "The legacy no-comma ?WCBQ<n> and ?WCB<n> reach the same setters as the comma forms: ?WCBQ at the current quantity is saved and reconciled live, ?WCB at W1's own number is saved, and 0 or 21 is refused by both - with W1's config unchanged", needs=["wcb1"])
def legacy_wcb_wcbq_spellings(bench):
    """WCB-WP34 row 2 (wcb.cmd.legacy_wcb_wcbq_spellings, help.legacy_wcb_wcbq). processLocalCommand's legacy chain
    (WCB.ino) sends a message starting WCBQ to updateWCBQuantity (saveWCBQuantityPreferences, WCB_Storage.cpp: 1-20,
    'Saved WCB quantity: <n>. Peer registrations reconciled live', then rebuildActivePeers and
    syncActivePeerRegistrations) and one starting WCB to updateWCBNumber (1-20, saveWCBNumberToPreferences: 'Changed WCB
    Number to: <n>'). Only values that change nothing are sent: the current quantity and W1's own number, which re-save
    what is already stored, and refused ones. config_guard fails the test if W1's chain moved."""
    w = usb_wcb(bench)
    problems = []
    with config_guard(bench, 1) as before:
        q = token(before[1], "?WCBQ,")
        n = token(before[1], "?WCB,")
        if not q or not n:
            raise Skip(f"W1's chain names no ?WCBQ or ?WCB token ({q!r}, {n!r})")
        qty, own = int(q.split(",")[1]), int(n.split(",")[1])
        for cmd, want in ((f"?WCBQ{qty}", f"Saved WCB quantity: {qty}. Peer registrations reconciled live"),
                          ("?WCBQ21", "Invalid WCB quantity 21. Valid range: 1-20."),
                          ("?WCBQ0", "Invalid WCB quantity 0. Valid range: 1-20."),
                          (f"?WCB{own}", f"Changed WCB Number to: {own}"),
                          ("?WCB21", "Invalid WCB number 21. Valid range: 1-20."),
                          ("?WCB0", "Invalid WCB number 0. Valid range: 1-20.")):
            out = w.run(cmd)
            if not any(want in x for x in out):
                problems.append(f"{cmd} printed {[x for x in out if x.strip()][:3]}, not '{want}'")
    assert not problems, "; ".join(problems)


@test("persist.label_max_30", "?LABEL,Sx refuses a label over 30 characters ('Label too long. Maximum 30 characters.', as the legacy ?SLS and the help say) and keeps the old one; exactly 30 is stored (re-scan #27)", needs=["wcb1"], links=[])
def label_max_30(bench):
    """WCB coverage re-scan #27 (WCB-WP34 row 4). The help, the legacy ?SLS and the Wizard all cap a label at 30, and
    the canonical ?LABEL stored any length. S5's own label, or none, is put back."""
    w = usb_wcb(bench)
    problems = []
    with config_guard(bench, 1) as before:
        old = token(before[1], "?LABEL,S5,")
        try:
            for cmd in ("?LABEL,S5," + "L" * 31, "?SLS5," + "L" * 31):
                out = [x.rstrip() for x in w.run(cmd)]
                if "Label too long. Maximum 30 characters." not in out:
                    problems.append(f"{cmd[:6]}... (31 characters) printed {out}")
                if token(snapshot(bench, 1), "?LABEL,S5,") != old:
                    problems.append(f"{cmd[:6]}... (31 characters) changed S5's label")
            w.run("?LABEL,S5," + "H" * 30)
            if token(snapshot(bench, 1), "?LABEL,S5,") != "?LABEL,S5," + "H" * 30:
                problems.append("a 30-character label was not stored")
        finally:
            w.run(old if old else "?LABEL,CLEAR,S5")
    assert not problems, "; ".join(problems)


# ============================================================ timers
@test("serial.timer_cap_negative", "A ;T delay above 30 minutes is capped at 1800000 ms and says so, with ?DEBUG on or off (the Warning line only with it); exactly 1800000 is not capped; a negative delay refuses the whole chain, so nothing in it runs, in either ;T spelling (F6); each capped sequence is stopped before its second command", needs=["wcb1"], links=[])
def timer_cap_negative(bench):
    """parseCommandGroups (command_timer.cpp). Until 2026-09-24 the delay was String::toInt() stored in an unsigned
    long, so -1 wrapped to 4294967295 and was capped to 30 minutes instead of refused, and the cap was reported only
    under ?DEBUG (docs/HIL_TEST_AUDIT.md F6). The first group (;S0 to USB) shows whether a chain started."""
    w = usb_wcb(bench)
    problems = []
    cap = "Delay capped to 1800000 ms : originally requested {} ms"
    warn = "Delay exceeds configured limits of 1800000. Input: {} ms"

    def chain(delay, debug):
        a, b = marker("a"), marker("b")
        m = w.send(f";S0{a}^;T{delay}^;S0{b}")
        time.sleep(1.5)
        out = [x.rstrip() for x in w.dev.since(m)]
        w.run("?STOP")
        return a, b, out

    with config_guard(bench, 1):
        try:
            for debug in (False, True):
                w.run("?DEBUG,ON" if debug else "?DEBUG,OFF")
                tag = "debug on" if debug else "debug off"
                a, b, out = chain("1800001", debug)
                if a not in out:
                    problems.append(f";T1800001 ({tag}): the first group did not run")
                if not _has(out, cap.format("1800001")):
                    problems.append(f";T1800001 ({tag}): no cap line")
                if _has(out, warn.format("1800001")) != debug:
                    problems.append(f";T1800001 ({tag}): the Warning line {'missing' if debug else 'printed without debug'}")
                if b in out:
                    problems.append(f";T1800001 ({tag}): the second command ran")
                a, b, out = chain("1800000", debug)
                if a not in out or _has(out, "Delay capped") or _has(out, "Delay exceeds"):
                    problems.append(f";T1800000 ({tag}): the first group did not run, or the delay was reported capped")
            w.run("?DEBUG,OFF")
            for spell in ("-1", "-500"):
                a, b, out = chain(spell, False)
                if not _has(out, f"Timer refused: ';T{spell}' is a negative delay. Nothing in this chain was run."):
                    problems.append(f";T{spell}: no refusal line in {out[-4:]}")
                if a in out or b in out:
                    problems.append(f";T{spell}: part of the refused chain ran")
            c = marker("c")
            m = w.send(f";t-500,;S0{c}")                  # the comma spelling carries its command in the same token
            time.sleep(1.5)
            out = [x.rstrip() for x in w.dev.since(m)]
            if not _has(out, "Timer refused: ';t-500,;S0") or c in out:
                problems.append(f";t-500,<cmd>: not refused cleanly: {out[-4:]}")
        finally:
            w.run("?STOP")
            w.run("?DEBUG,OFF")
    assert not problems, "; ".join(problems)


@test("mesh.timer_chain", "A ;T chain delivered to W2 by ?MGMT,FRAG keeps its delay on W2: the second command reaches W2 S2 about 800 ms after the first", needs=["wcb1"], links=["W2S2"])
def mesh_timer_chain(bench):
    """A plain ;W2,a^b line sends only 'a' (the sender splits the chain), so a remote chain rides ?MGMT,FRAG
    (mesh.frag_chain); this adds a timer to it. W2 parses the groups itself, so the gap is timed on W2's own port."""
    probe, ch = wire(bench, 2, "S2")
    a, b = marker("a"), marker("b")
    m = probe.dev.mark()
    usb_wcb(bench).send(f"?MGMT,FRAG,2,{marker()[3:7]},0,1,;S2{a}^;T800^;S2{b}")
    probe.expect_bytes(ch, b.encode(), timeout=5, since=m)
    gap = probe.time_of(ch, b.encode(), m) - probe.time_of(ch, a.encode(), m)
    bench.note(f"timer gap on W2: {gap} ms")
    assert 700 <= gap <= 1100, f"gap {gap} ms, expected ~800"


@test("mesh.timer_chain_two_chunks", "A ;T chain split over a two-chunk ?MGMT,FRAG keeps its delay on W2: the reassembled chain goes through the timer gate (re-scan #10)", needs=["wcb1"], links=["W2S2"])
def mesh_timer_chain_two_chunks(bench):
    """WCB coverage re-scan #10 (WCB-WP29 row 1, arm 2). A multi-chunk FRAG - and a WCB_Client fragmented unicast - is
    reassembled in handleMgmtPacket, which handed the chain straight to the plain splitter: the ;T printed 'Invalid
    Serial Command' on W2 and both writes arrived together. mesh.timer_chain covers the single-chunk path."""
    probe, ch = wire(bench, 2, "S2")
    a, b = marker("a"), marker("b")
    chain = f";S2{a}^;T800^;S2{b}"
    half = len(chain) // 2
    sid = marker()[3:7]
    w = usb_wcb(bench)
    m = probe.dev.mark()
    w.send(f"?MGMT,FRAG,2,{sid},0,2,{chain[:half]}")
    time.sleep(0.2)
    w.send(f"?MGMT,FRAG,2,{sid},1,2,{chain[half:]}")
    probe.expect_bytes(ch, b.encode(), timeout=5, since=m)
    gap = probe.time_of(ch, b.encode(), m) - probe.time_of(ch, a.encode(), m)
    bench.note(f"timer gap on W2 (two chunks): {gap} ms")
    assert 700 <= gap <= 1100, f"gap {gap} ms, expected ~800"


@test("mesh.timer_chain_long", "A received ;T chain longer than the 219-character timer-queue slot runs whole and keeps its delay: a two-chunk FRAG of about 260 characters to W2 (re-scan #22)", needs=["wcb1"], links=["W2S2"])
def mesh_timer_chain_long(bench):
    """WCB coverage re-scan #22 (WCB-WP14 row 3). The receive paths hand a timer chain to loop() through an 8-slot
    queue of 220-byte slots, and a longer chain was cut to the slot mid-token and run - the half after the cut never
    ran. A long chain rides a heap buffer now; only a failed allocation or a full queue refuses one, and loop() says
    so ('[TIMER] ... not run'). The first write carries 200 characters so the chain cannot fit a slot."""
    probe, ch = wire(bench, 2, "S2")
    a, b = marker("a"), marker("b")
    chain = f";S2{a}{'P' * 200}^;T600^;S2{b}"
    assert len(chain) > 219
    cut = len(chain) // 2
    sid = marker()[3:7]
    w = usb_wcb(bench)
    # W2's console is read so a miss names its cause: a refused chain prints '[TIMER] ... not run' there, while a lost
    # broadcast part prints nothing anywhere (run 20260928-220200 missed with no W2 console to tell which).
    with Console(bench, 2) as c2:
        m, cm = probe.dev.mark(), c2.mark()
        w.send(f"?MGMT,FRAG,2,{sid},0,2,{chain[:cut]}")
        time.sleep(0.2)
        w.send(f"?MGMT,FRAG,2,{sid},1,2,{chain[cut:]}")
        try:
            probe.expect_bytes(ch, b.encode(), timeout=6, since=m)
        except AssertionError as e:
            said = [x[:120] for x in c2.lines(cm) if re.search(r"\[TIMER\]|\[MGMT\]|FRAG|[Hh]eap|memory", x)]
            raise AssertionError(f"{e}; W2 said {said[:4] or 'nothing about it (a lost broadcast part prints nothing)'}"
                                 ) from None
    got = probe.received(ch, m)
    gap = probe.time_of(ch, b.encode(), m) - probe.time_of(ch, a.encode(), m)
    bench.note(f"long chain ({len(chain)} characters) on W2: gap {gap} ms")
    assert (a + "P" * 200).encode() in got, "the long first write did not arrive whole"
    assert 500 <= gap <= 1000, f"gap {gap} ms, expected ~600 (the delay, with the 200-byte write inside it)"


@test("mesh.timer_chain_no_memory", "A received ;T chain too long for a timer-queue slot whose heap copy fails (?DEBUG,FAULT,TIMERMEM on W2) is not run and W2 says so: '[TIMER] 1 received timer chain(s) not run: no memory for the chain', and none of it reaches W2 S2; the same chain sent again, the knob spent, runs whole with its delay", needs=["wcb1", "wcb2"], links=["W2S2"])
def mesh_timer_chain_no_memory(bench):
    """Coverage re-scan 2026-10-12, timer.queue_refusals_reported and rx.timer_chain_deferred (the 'no memory' arm).
    enqueuePendingTimerChain (WCB.ino) copies a chain of TIMER_CHAIN_MAX_LEN characters or more into a heap buffer for
    the 8-slot pendingTimerChainQueue; a failed malloc counts timerChainsNoMemory on the WiFi task and returns, and
    drainPendingTimerChains prints the count from loop(). No bench heap fails that copy, so the TIMERMEM knob
    (WCB_Fault.h) fails exactly that malloc, once. The chain is mesh.timer_chain_long's two-chunk FRAG."""
    probe, ch = wire(bench, 2, "S2")
    w, w2 = usb_wcb(bench), WCB(bench.dev("wcb2"))
    a1, b1, a2, b2 = (marker(x) for x in ("a", "b", "c", "d"))
    problems = []

    def send(a, b):
        chain = f";S2{a}{'P' * 200}^;T600^;S2{b}"
        assert len(chain) > 219
        cut, sid = len(chain) // 2, marker()[3:7]
        w.send(f"?MGMT,FRAG,2,{sid},0,2,{chain[:cut]}")
        time.sleep(0.2)
        w.send(f"?MGMT,FRAG,2,{sid},1,2,{chain[cut:]}")

    try:
        fault(w2, "TIMERMEM")
        m, wm = probe.dev.mark(), w2.dev.mark()
        send(a1, b1)
        try:
            w2.dev.expect(r"^\[TIMER\] 1 received timer chain\(s\) not run: no memory for the chain", timeout=6,
                          since=wm)
        except AssertionError:
            said = [x[:100] for x in w2.dev.since(wm) if re.search(r"\[TIMER\]|\[MGMT\]|FRAG", x)]
            problems.append(f"W2 printed no 'not run: no memory for the chain' line (it said {said[:4]})")
        time.sleep(1.5)
        got = probe.received(ch, m)
        if a1.encode() in got or b1.encode() in got:
            problems.append("part of the chain whose copy failed still reached W2 S2")
        m = probe.dev.mark()
        send(a2, b2)
        try:
            probe.expect_bytes(ch, b2.encode(), timeout=6, since=m)
            gap = probe.time_of(ch, b2.encode(), m) - probe.time_of(ch, a2.encode(), m)
            if not 500 <= gap <= 1000:
                problems.append(f"the chain sent after the knob was spent ran with a {gap} ms gap, not ~600")
        except AssertionError:
            problems.append("the same chain sent again (the knob spent) did not run")
    finally:
        fault_off(w2)
    assert not problems, "; ".join(problems)


# ============================================================ ?MGMT and ?RTERM error replies
@test("mesh.mgmt_errors", "?MGMT error replies: the oversize-fragment refusal prints with debug off; with ?DEBUG,MGMT on, a bare ?MGMT, an unknown sub-command, the ETM forms, a malformed or out-of-range FRAG and an out-of-range PULL each say why; STATS and ETM,CHAR to WCB 0 are dropped silently", needs=["wcb1"], links=[])
def mgmt_errors(bench):
    """handleMgmtForward and the request handlers (WCB.ino). Every reply but the oversize one is behind debugMGMT, so
    without MGMT debug a relay that gets a bad line says nothing at all. The SEQ / SEQGET errors are inv.*. No line here
    reaches another board: each one is refused before anything is sent."""
    w = usb_wcb(bench)
    sid = marker()[3:7]
    problems = []
    with config_guard(bench, 1):
        out = w.run(f"?MGMT,FRAG,2,{sid},0,2,{'x' * 180}")
        if not _has(out, "[MGMT] FRAG payload 180 > 179 chars — REJECTED (sender must fragment at 179)"):
            problems.append(f"the 180-char fragment printed {out}")
        if [x for x in w.run("?MGMT,BOGUS,1") if x.startswith("[MGMT]")]:
            problems.append("an unknown sub-command printed a reply with MGMT debug off")
        try:
            if not _has(w.run("?DEBUG,MGMT,ON"), "MGMT debugging enabled"):
                problems.append("?DEBUG,MGMT,ON did not confirm")
            checks = [
                ("?MGMT", "[MGMT] Invalid format"),
                ("?MGMT,BOGUS,1", "[MGMT] Unknown MGMT subcommand"),
                ("?MGMT,ETM,CHAR", "[MGMT] ETM: expected ?MGMT,ETM,CHAR,<target>"),
                ("?MGMT,ETM,FOO,2", "[MGMT] ETM: unknown subcommand 'FOO'"),
                (f"?MGMT,FRAG,2,{sid}", "[MGMT] Malformed FRAG — expected FRAG,target,sessionId,chunkIdx,total,payload"),
                (f"?MGMT,FRAG,21,{sid},0,1,x", "[MGMT] Invalid parameters"),
                (f"?MGMT,FRAG,0,{sid},0,1,x", "[MGMT] Invalid parameters"),
                (f"?MGMT,FRAG,2,{sid},0,0,x", "[MGMT] Invalid parameters"),
                (f"?MGMT,FRAG,2,{sid},0,25,x", "[MGMT] Invalid parameters"),   # a relay forwards up to 24 chunks (MGMT_FWD_MAX_CHUNKS)
                ("?MGMT,PULL,0", "[MGMT] PULL: invalid targetWCB"),
                ("?MGMT,PULL,21", "[MGMT] PULL: invalid targetWCB"),
            ]
            for cmd, want in checks:
                out = w.run(cmd)
                if not _has(out, want):
                    problems.append(f"{cmd} printed {out}, expected {want!r}")
            for cmd, sent in (("?MGMT,STATS,0", "[MGMT] Stats request sent"), ("?MGMT,ETM,CHAR,0", "[MGMT] ETM char request sent")):
                out = w.run(cmd)
                if [x for x in out if x.startswith("[MGMT]")]:
                    problems.append(f"{cmd} printed {out}, expected nothing")
        finally:
            w.run("?DEBUG,MGMT,OFF")
    assert not problems, "; ".join(problems)


@test("mesh.relay_renumber_reboot", "A board renumbered through a relay in two steps, as the Wizard does it (planRelayPush, "
      "docs/MGMT_RELAY.md §10): W1 relays ?WCB,<n>^?reboot to W2 (one chunk, ETM, to 2); W2 restarts as <n>, and W1's "
      "?WDP,DUMP shows a WCB row for <n> heard since then within 45 s; a two-chunk session to <n> then runs on W2; a "
      "two-chunk ?WCB,2^?reboot to <n> puts it back, and W1 hears it as 2 again (<n> forgotten everywhere and the Maestro "
      "proxies the other WCBs learned for it cleared; 2 W2 reboots)",
      needs=["wcb1", "wcb2"], links=[])
def relay_renumber_reboot(bench):
    """What the Wizard's two-step renumber relies on. saveWCBNumberToPreferences (WCB_Storage.cpp) sets WCB_Number at
    once, but the radio address follows it only at the next boot (esp_wifi_set_mac in setup()), so step 1 carries the
    restart; the Wizard sends step 2 once the relay's ?WDP,DUMP has a fresh row for the new number (_awaitBoardAs).
    Step 2's sessions go as two chunks at least: a relay sends a one-chunk session as an ETM unicast, which needs the new
    number in its ESP-NOW peer table (only once WDP auto-join has learned it), while two go as broadcasts the board
    picks by the number in them (handleMgmtForward / handleMgmtPacket). Whether W1 already takes a one-chunk session to
    <n> is noted, not judged. W2's ?WDP,STATUS line on its own USB console shows which sessions ran. W2 is put back over
    the mesh and, failing that, over its USB; <n> is forgotten on every WCB and NaviCore, which learn it from its adverts
    (_forget_everywhere). Every other WCB also auto-adds a remote proxy for each Maestro W2 advertises as <n>
    (maestroAutoAddRemote, WCB_Maestro.cpp), which by design stays until cleared, so those are cleared too; config_guard
    on every WCB proves the bench is as it was."""
    own2 = bench.usb_wcbs().get(2)
    if not own2:
        raise Skip("W2 has no USB console here")
    w, w2 = usb_wcb(bench), WCB(bench.dev(own2))
    new = absent_wcbs(bench)[0]
    problems, notes = [], []

    def session(target, chunks, wait=2.0):
        sid = marker()[3:7]
        m = w2.dev.mark()
        for i, c in enumerate(chunks):
            w.send(f"?MGMT,FRAG,{target},{sid},{i},{len(chunks)},{c}")
            time.sleep(0.03)
        time.sleep(wait)
        return m

    def heard_as(num, since_t, timeout=45.0):
        """W1's ?WDP,DUMP has a WCB row for num heard after since_t -> (seconds it took, its PEER), or None."""
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            for x in w.run("?WDP,DUMP", timeout=8):
                m = re.match(rf"^\[WDP:N={num},CLIENT=0,.*,AGE=(\d+),SEEN=1(?:,PEER=(\d))?", x.rstrip())
                if m and int(m.group(1)) <= time.monotonic() - since_t:
                    return round(time.monotonic() - since_t, 1), m.group(2)
            time.sleep(2.0)
        return None

    ran = lambda m: _has([x.rstrip() for x in w2.dev.since(m)], "[WDP:en=")   # ?WDP,STATUS's one line
    back = False
    with config_guard(bench, *bench.wcb_numbers()) as before:
        hosted = sorted({int(m.group(1)) for t in before[2] for m in [re.match(r"^\?MAESTRO,M(\d):W2S\d", t)] if m})
        try:
            t0 = time.monotonic()
            m = session(2, [f"?WCB,{new}^?reboot"], wait=0.5)
            w2.wait_boot(m, timeout=45)
            if not _has([x.rstrip() for x in w2.dev.since(m)], f"Changed WCB Number to: {new}"):
                back = True                          # it never left 2
                raise AssertionError(f"W2 did not take ?WCB,{new} relayed to WCB 2")
            heard = heard_as(new, t0)
            if heard is None:
                problems.append(f"W1's ?WDP,DUMP showed no fresh row for WCB {new} within 45 s of step 1: the Wizard "
                                f"would stop there")
            else:
                notes.append(f"W1 heard WCB {new} {heard[0]} s after step 1 (PEER={heard[1]})")
                if not ran(session(new, ["?WDP,", "STATUS"])):
                    problems.append(f"a two-chunk session to {new} did not run on W2 after its restart")
                one = ran(session(new, ["?WDP,STATUS"]))
                notes.append(f"a one-chunk session to {new} {'ran' if one else 'did not run'}")
            t1 = time.monotonic()
            m = session(new, ["?WCB,", "2^?reboot"], wait=0.5)
            try:
                w2.wait_boot(m, timeout=45)
            except AssertionError:
                pass
            back = _has([x.rstrip() for x in w2.dev.since(m)], "Changed WCB Number to: 2")
            if not back:
                problems.append(f"a two-chunk ?WCB,2^?reboot to {new} did not put W2 back")
            elif heard_as(2, t1) is None:
                problems.append("W1 did not hear W2 as WCB 2 again within 45 s")
        finally:
            if not back:
                w2.run("?WCB,2")                     # over its own USB: never leave W2 on another number
                w2.reboot()
            _forget_everywhere(bench, new, navicore=True)
            for mid in hosted:                       # the proxies W1 and W3 learned from W2's adverts as <n>
                w.run(f"?MAESTRO,CLEAR,M{mid}:W{new}S1")
                for k in remote_wcbs(bench):
                    if k != 2:
                        w.send(f";W{k},?MAESTRO,CLEAR,M{mid}:W{new}S1")
                        time.sleep(0.4)
    bench.note("mesh.relay_renumber_reboot: " + "; ".join(notes))
    assert not problems, "; ".join(problems)


@test("mesh.rterm_errors", "?RTERM error replies: START with a relay outside 1-20 or not a number, an unknown or missing sub-command, and STOP with no session (which still confirms)", needs=["wcb1"], links=[])
def rterm_errors(bench):
    """The ?RTERM handler (WCB.ino) and WCBSerial::stopSession (WCB_RemoteTerm.cpp). A valid START is mesh.rterm and
    every Console session; nothing here starts one."""
    w = usb_wcb(bench)
    relay = "[RTERM] Invalid relay WCB. Use ?RTERM,START,1..20"
    unknown = "[RTERM] Unknown sub-command. Use: ?RTERM,START,<n> or ?RTERM,STOP"
    problems = []
    for cmd, want in (("?RTERM,START,0", relay), ("?RTERM,START,21", relay), ("?RTERM,START,X", relay),
                      ("?RTERM,FOO", unknown), ("?RTERM", unknown), ("?RTERM,START", unknown),
                      ("?RTERM,STOP", "[RTERM] Session stopped")):
        out = [x.rstrip() for x in w.run(cmd)]
        if want not in out:
            problems.append(f"{cmd} printed {out}, expected {want!r}")
        if _has(out, "[RTERM] Session started"):
            problems.append(f"{cmd} started a session")
    assert not problems, "; ".join(problems)


# ============================================================ boot banner
HW_NAMES = {1: "1.0", 21: "2.1", 23: "2.3", 24: "2.4", 31: "3.1", 32: "3.2"}


def _live_peers(lines):
    for x in lines:
        m = re.match(r"^Live peers: (\d+) \(WCBQ floor (\d+)", x)
        if m:
            return int(m.group(1))
    return None


def _banner_problems(banner, toks, version, live):
    """Every banner line that follows from the config chain `toks` (setup() in WCB.ino, the load* functions in
    WCB_Storage.cpp and the subsystem files). Credentials in the chain are never read: the ?WIFI token is used for its
    mode and SSID only, and ?EPASS not at all."""
    p = []

    def num(prefix):
        t = token(toks, prefix)
        return int(t[len(prefix):].split(",")[0]) if t else None

    n, q, hw = num("?WCB,"), num("?WCBQ,"), num("?HW,")
    ch = num("?WCBCH,")
    o2 = (token(toks, "?MAC,2,") or "?MAC,2,??")[len("?MAC,2,"):].upper()
    o3 = (token(toks, "?MAC,3,") or "?MAC,3,??")[len("?MAC,3,"):].upper()
    if None in (n, q, ch):
        return ["the chain lacks ?WCB, ?WCBQ or ?WCBCH"]
    exact = ["ETM struct size: 252", "Normal struct size: 249",           # CLAUDE.md rule 4
             f"Booting up the Wireless Communication Board {n} (W{n})",
             f"Software Version: {version}", f"Number of WCBs in the system: {q}",
             f"ESP-NOW MAC Address: 02:{o2}:{o3}:00:00:{n:02X}",
             f"Added ESP-NOW broadcast peer: FF:{o2}:{o3}:FF:FF:FF",
             "Reset reason: 3 - Software Reset",                         # a ?reboot is a software reset
             "Raw Serial Forwarding Task Created"]
    if hw in HW_NAMES:
        exact.append(f"HW Version: {HW_NAMES[hw]}")
    exact += [f"Added ESP-NOW peer: 02:{o2}:{o3}:00:00:{k:02X}" for k in range(1, q + 1) if k != n]
    c = token(toks, "?CONTROLLER,ON,")
    if c:
        cid = int(c.split(",")[2])
        exact.append(f"Added ESP-NOW special peer WCB{cid}: 02:{o2}:{o3}:00:00:{cid:02X}")
    d = token(toks, "?DELIM,")
    f = token(toks, "?FUNCCHAR,")
    cc = token(toks, "?CMDCHAR,")
    exact += [f"Delimeter Character: {d[-1] if d else '^'}",           # (sic) the firmware's spelling
              f"Local Function Identifier: {f[-1] if f else '?'}",
              f"Command Character: {cc[-1] if cc else ';'}"]
    if "?ETM,ON" in toks:
        exact.append("ETM: ENABLED")
    wdp_on = "?WDP,OFF" not in toks
    if wdp_on:
        exact.append("[WDP] discovery enabled")
    elif _has(banner, "[WDP] discovery enabled"):
        p.append("WDP is off in the chain, yet the banner says discovery enabled")
    a = token(toks, "?ALIAS,")
    if a:
        exact.append(f"Loaded WCB alias: {a[len('?ALIAS,'):]}")
    r = token(toks, "?HCR,REMOTE,W")
    if r:
        exact.append(f"[HCR] Loaded: routes ;H to WCB{int(r[len('?HCR,REMOTE,W'):])}")
    hp = token(toks, "?HCR,PORT,S")
    if hp:
        mm = re.match(r"^\?HCR,PORT,S(\d):(\d+)$", hp)
        poll = num("?HCR,POLL,")
        if mm and poll is not None:
            exact.append(f"[HCR] Loaded: S{mm.group(1)} at {mm.group(2)} baud, poll={poll}s")
    starts = []
    for kind in ("MP3", "DFP"):
        t = next((x for x in toks if re.match(rf"^\?{kind},S\d:\d+:V\d+$", x, re.I)), None)
        if t:
            mm = re.match(rf"^\?{kind},S(\d):(\d+):V(\d+)$", t, re.I)
            starts.append(f"[{kind}] Loaded: S{mm.group(1)} at {mm.group(2)} baud  default vol={mm.group(3)}")
    for t in toks:
        mm = re.match(r"^\?WLED,(\d+):W(\d+)S(\d):(\d+)$", t, re.I)
        if mm:
            wid, host, port, baud = (int(v) for v in mm.groups())
            exact.append(f"[WLED] Loaded: WLED {wid} -> local S{port} @ {baud} baud" if host == n
                         else f"[WLED] Loaded: WLED {wid} -> remote WCB{host} @ {baud} baud")
    nvar = len([t for t in toks if t.upper().startswith("?VAR,SET,")])
    if nvar:
        exact.append(f"[VAR] Loaded {nvar} variable(s)")
    # seqStoreBegin's count line (WCB_SeqStore.cpp; coverage re-scan 2026-10-12, seq.store_begin_boot): one per stored
    # sequence, and the file holds one '<key>,<value>\n' line each, so its size follows from the chain's ?SEQ,SAVE tokens
    seqs = [t for t in toks if t.upper().startswith("?SEQ,SAVE,")]
    size = sum(len(t) - len("?SEQ,SAVE,") + 1 for t in seqs)
    # printBootloaderInfo and the status-LED init (WCB.ino; coverage re-scan 2026-10-12, boot.bootloader_info and
    # boot.neopixel_init): a classic ESP32 runs the stock bootloader; HW 2.x/3.x initialise the NeoPixel (the retry
    # loop's success line follows), HW 1.0 drives a plain LED pin and prints neither
    if hw in (1, 21, 23, 24) and not any(x.startswith("Bootloader: stock (IDF ") for x in banner):
        p.append(f"no 'Bootloader: stock (IDF ...' line on a classic board: {[x for x in banner if x.startswith('Bootloader')]}")
    neo = ["Initializing NeoPixel LED...", "✅ NeoPixel initialized successfully"]
    if hw in (21, 23, 24, 31, 32):
        p += _in_order(banner, neo, "NeoPixel init")
    elif hw == 1 and any(x in neo for x in banner):
        p.append("HW 1.0 has no NeoPixel, yet the banner initialised one")
    seq_line = next((x for x in banner if x.startswith("[SEQ] ") and " stored sequence(s) in the sequence store (" in x),
                    None)
    if seq_line is None:
        p.append("no '[SEQ] N stored sequence(s) in the sequence store' line")
    elif seq_line not in (f"[SEQ] {len(seqs)} stored sequence(s) in the sequence store ({size} of 32768 bytes)",
                          f"[SEQ] {len(seqs)} stored sequence(s) in the sequence store ({size} of 122880 bytes, at most "
                          f"1000 sequences, on wcbfs)"):   # the small store, or the large one (the 8 MB table)
        p.append(f"{seq_line!r}: the chain holds {len(seqs)} sequence(s) making a {size}-byte file")
    if not any(t.upper().startswith("?MAP,SERIAL,") for t in toks):
        exact.append("  No serial mappings configured")
    if not any(t.upper().startswith("?MAP,PWM") for t in toks):
        exact.append("No input mappings configured")
    maestros = [tuple(int(v) for v in mm.groups()) for t in toks
                for mm in [re.match(r"^\?MAESTRO,M(\d):W(\d+)S(\d):(\d+)$", t, re.I)] if mm]
    remote = "?MAESTRO,REMOTE" in toks or "?KYBER,REMOTE" in toks
    local_kyber = any(t.upper().startswith("?KYBER,LOCAL") for t in toks)
    exact.append(f"Kyber is {'Remote' if remote else 'Local' if local_kyber else 'Not used'}")
    if remote:
        ports = sorted({port for mid, host, port, _ in maestros if host == n})
        exact += [f"Maestro data from the mesh goes to: "
                  + (", ".join(f"S{x}" for x in ports) if ports else "S1 (no local Maestro configured - legacy default)"),
                  "Maestro_Remote Task Created"]
    wifi = wifi_mode_token(toks)
    mode = wifi.split(",")[1].upper() if wifi else "OFF"
    ssid = wifi.split(",")[2] if wifi and len(wifi.split(",")) > 2 else ""
    if mode == "AP":
        starts.append(f'[WIFI] SoftAP "{ssid}" up on channel {ch} — ws://' if ssid else "[WIFI] SoftAP ")
        exact.append("[WIFI] ESP-NOW shares this channel (WIFI_AP_STA).")
    elif mode == "JOIN" and ws_token(toks) is None:     # no token, no JOIN (docs/WIFI_DESIGN.md §7)
        exact.append("[WIFI] JOIN REFUSED: no WebSocket token is set, so WiFi stays OFF.")
    elif mode == "JOIN":
        starts.append(f'[WIFI] will join "{ssid}" on channel {ch}')
    elif _has(banner, "[WIFI] SoftAP"):
        p.append("WiFi is off in the chain, yet the banner brought a SoftAP up")

    p += [f"no banner line {x!r}" for x in exact if x not in banner]
    p += [f"no banner line starting {x!r}" for x in starts if not any(y.startswith(x) for y in banner)]
    if not any(re.match(r"^WcbCmd Library: \d+\.\d+\.\d+$", x) for x in banner):
        p.append("no 'WcbCmd Library: x.y.z' line")
    # the serial ports: baud, broadcast flags, and the user label in brackets
    for port in range(1, 6):
        b = num(f"?BAUD,S{port},")
        fin = token(toks, f"?BCAST,IN,S{port},")
        fout = token(toks, f"?BCAST,OUT,S{port},")
        if b is None or fin is None or fout is None:
            continue
        head = (f"  Serial{port} Baud: {b}, Broadcast Input: {'Enabled' if fin.upper().endswith(',ON') else 'Disabled'}, "
                f"Broadcast Output: {'Enabled' if fout.upper().endswith(',ON') else 'Disabled'}  Pins: Tx:")
        row = next((x for x in banner if x.startswith(f"  Serial{port} Baud: ")), None)
        lab = token(toks, f"?LABEL,S{port},")
        if row is None or not row.startswith(head):
            p.append(f"S{port} row {row!r}, expected it to start {head!r}")
        elif lab and not row.endswith(f" ({lab.split(',', 2)[2]})"):
            p.append(f"S{port} row {row!r} does not end with its label")
    # the Maestro table, in slot (= backup) order
    rows = [x for x in banner if x.startswith("  Maestro ") and " → " in x]
    want = [(f"  Maestro {mid} → Local S{port}" if host == n else f"  Maestro {mid} → WCB{host}")
            for mid, host, port, _ in maestros]
    if len(rows) != len(want) or any(not (r == w_ or r.startswith(w_ + " S")) for r, w_ in zip(rows, want)):
        p.append(f"Maestro rows {rows}, expected {want}")
    # learned peers: one registration line each, a matching restore count, and the live peer count agrees
    learned = [x for x in banner if re.match(r"^\[PEER\] WCB\d+ registered \(live, learned\)\.$", x)]
    if learned and f"[PEER] restored {len(learned)} learned peer(s) from NVS" not in banner:
        p.append(f"{len(learned)} learned registrations but no matching restore line")
    if live is not None and live != q - 1 + len(learned):
        p.append(f"?PEERSLIVE says {live} after boot; the floor ({q}, minus self) and {len(learned)} learned peers make {q - 1 + len(learned)}")
    p += _in_order(banner, [f"Booting up the Wireless Communication Board {n}", "HW Version: ", "Software Version: ",
                            "WcbCmd Library: ", "Number of WCBs in the system: "], "identity block")
    p += _in_order(banner, [f"  Serial{k} Baud: " for k in range(1, 6)], "port rows")
    p += _in_order(banner, ["ESP-NOW MAC Address: ", "Added ESP-NOW broadcast peer: "], "ESP-NOW block")
    p += _in_order(banner, ["--------Kyber Settings", "------- Maestro Settings"], "Kyber / Maestro block")
    if banner and banner[-1] != "Raw Serial Forwarding Task Created":
        p.append(f"the banner does not end with the forwarding task line: {banner[-1]!r}")
    return p


def _cut(lines):
    """The boot output alone: from the ROM's first line to the forwarding-task line. A line naming a password is
    dropped here, so no check and no failure message can ever carry it."""
    lines = [x.rstrip() for x in lines if "password" not in x.lower()]
    s = next((i for i, x in enumerate(lines) if x.startswith("ets ") or x.startswith("rst:")), 0)
    e = next((i for i, x in enumerate(lines) if x == "Raw Serial Forwarding Task Created" and i >= s), len(lines) - 1)
    return lines[s:e + 1]


@test("config.print_sections", "?config with S5's input blocked lists '    Serial5 input blocked' (with S5's label) under 'Broadcast Blocking:'; it shows 'Controller Peer:          ENABLED (ID n)' and a 'WCBn (controller)' peer row exactly when the chain enables the controller; and while W2 is up its peer row reads 'WCB2: 02:<oct2>:<oct3>:00:00:02  Online (last seen Ns ago)' (read-only but for the S5 flag)", needs=["wcb1"], links=[])
def config_print_sections(bench):
    """Coverage re-scan 2026-10-12, config.print. printConfigInfo (WCB.ino) prints the RAM tables: the Broadcast Blocking
    block lists each port whose input is blocked with its label in brackets (or 'None'), the Peers block a row per
    member with Online (last seen) while ETM sees it, the controller row and the Command Settings' Controller Peer line
    only while specialPeerEnabled. ?config prints the mesh password: every line naming a password is dropped before
    anything is checked or quoted. The Mirror lines are dead code (known: WCB-WP59)."""
    from suites.s99_etm import _peers_online
    w = usb_wcb(bench)
    problems = []
    with config_guard(bench, 1) as before:
        lab = token(before[1], "?LABEL,S5,")
        flag = token(before[1], "?BCAST,IN,S5,") or "?BCAST,IN,S5,ON"
        o2 = (token(before[1], "?MAC,2,") or "?MAC,2,??")[len("?MAC,2,"):].upper()
        o3 = (token(before[1], "?MAC,3,") or "?MAC,3,??")[len("?MAC,3,"):].upper()
        _peers_online(bench, w, strict=False)
        try:
            w.run("?BCAST,IN,S5,OFF")
            cfg = [x.rstrip() for x in w.run("?config", timeout=8) if "password" not in x.lower()]
        finally:
            w.run(flag)
    if "  Broadcast Blocking:" not in cfg or "  Serial Monitoring:" not in cfg:
        problems.append("?config has no Broadcast Blocking / Serial Monitoring blocks")
    else:
        block = cfg[cfg.index("  Broadcast Blocking:") + 1:cfg.index("  Serial Monitoring:")]
        want = "    Serial5 input blocked" + (f" ({lab.split(',', 2)[2]})" if lab else "")
        if want not in block:
            problems.append(f"Broadcast Blocking lists {block}, not {want.strip()!r}")
    c = token(before[1], "?CONTROLLER,ON,")
    on = c is not None and "?CONTROLLER,OFF" not in before[1]
    ctl = [x for x in cfg if x.startswith("Controller Peer:")]
    rows = [x for x in cfg if re.match(r"^  WCB\d+ \(controller\): ", x)]
    if on:
        cid = int(c.split(",")[2])
        if ctl != [f"Controller Peer:          ENABLED (ID {cid})"]:
            problems.append(f"the chain enables controller {cid}; ?config says {ctl}")
        if not any(x.startswith(f"  WCB{cid} (controller): 02:{o2}:{o3}:00:00:{cid:02X}  ") for x in rows):
            problems.append(f"no peer row for controller WCB{cid}: {rows}")
    elif ctl or rows:
        problems.append(f"no controller in the chain, yet ?config shows {ctl + rows}")
    if "?ETM,ON" in before[1]:
        rx = rf"^  WCB2: 02:{o2}:{o3}:00:00:02  Online \(last seen \d+s ago\)$"
        if not any(re.match(rx, x) for x in cfg):
            problems.append(f"W2's peer row is {[x for x in cfg if x.startswith('  WCB2:')]}")
    assert not problems, "; ".join(problems)


@test("boot.banner_w1", "After a reboot, W1's boot banner matches its config chain line by line: identity block, port rows with baud, flags and labels, MAC and peers, controller, WiFi, general settings, loaded devices and routes, Kyber mode, the Maestro table in slot order, learned peers against ?PEERSLIVE, the sequence store's count and size line, the stock bootloader line and, on HW 2.x/3.x, the NeoPixel init lines (1 reboot)", needs=["wcb1"], links=[])
def banner_w1(bench):
    w = usb_wcb(bench)
    toks = snapshot(bench, 1)
    m = w.reboot()
    banner = _cut(w.dev.since(m))
    version = w.version()
    live = _live_peers(w.run("?PEERSLIVE"))
    problems = _banner_problems(banner, toks, version, live)
    assert not problems, "; ".join(problems)


@test("boot.banner_w2", "After a reboot, W2's boot banner matches its config chain line by line (its own USB console; same checks as boot.banner_w1, here with a local Maestro, a local WLED and stored variables) (1 W2 reboot)", needs=["wcb1"], links=[])
def banner_w2(bench):
    w = usb_wcb(bench)
    toks = snapshot(bench, 2)
    with Console(bench, 2) as c2:
        if c2.remote:
            raise Skip("W2 has no USB console here: its boot lines cannot be read")
        bm, wm = c2.mark(), w.dev.mark()
        w.send(";W2,?reboot")
        c2.expect(r"Raw Serial Forwarding Task Created", timeout=40, since=bm)
        banner = _cut(c2.lines(bm))
        time.sleep(2.0)                                   # the USB reader's start delay
        ver = next((x.split(": ", 1)[1] for x in _crun(c2, "?VERSION", 1.0) if x.startswith("Software Version: ")), "?")
        live = _live_peers(_crun(c2, "?PEERSLIVE", 1.0))
    problems = _banner_problems(banner, toks, ver, live)
    try:
        w.dev.expect(r"^\[ETM\] WCB2 came ONLINE", timeout=20, since=wm)     # W1 sees it back before the next test
    except AssertionError:
        problems.append("W1 did not see W2 come back online within 20 s of its reboot")
    assert not problems, "; ".join(problems)
