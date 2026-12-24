# WCB — Working Notes

The Wireless Communication Board: ESP32 / ESP32-S3 firmware that meshes droid boards over
ESP-NOW and bridges each one to its locally-attached serial devices (Maestro, MP3 Trigger,
WLED, HCR). Ships with the **Wizard**, a browser configuration tool, and the KiCad hardware.

**Engineering documentation is in [`docs/`](docs/). Read the page for the area you are
changing before editing.**

| Working on | Read |
|---|---|
| WDP — discovery, device announce, election | [docs/WDP_DESIGN.md](docs/WDP_DESIGN.md), [docs/WDP_DEVICE_ANNOUNCE.md](docs/WDP_DEVICE_ANNOUNCE.md) |
| Stored variables | [docs/VARIABLES_DESIGN.md](docs/VARIABLES_DESIGN.md) |
| Stored sequences — where they are stored (`WCB_SeqStore`), nested recall and the cycle guard, repeats (`;R`, `WCB_SeqRepeat`), `?SEQ,NAMES`, `?MGMT,SEQ` and its pages (`WCB_SeqNamesWire.h`, packet types 28/29, shared byte-identical with `WCB_Client`) | [docs/SEQUENCE_INVENTORY.md](docs/SEQUENCE_INVENTORY.md) |
| The Wizard's sequence builder — timeline ↔ `;T` chain, its warnings, routing, the vendored command library (`Wizard/cmdlib/`) | [docs/SEQUENCE_BUILDER.md](docs/SEQUENCE_BUILDER.md) |
| OTA | [docs/WCB_OTA_TECHNICAL.md](docs/WCB_OTA_TECHNICAL.md) |
| WiFi — `?WIFI`, hosting/joining an AP (branch `WIFI`) | [docs/WIFI_DESIGN.md](docs/WIFI_DESIGN.md) |
| Channel sync — `?CHSYNC`, `?REGION`, MOVE/PROBE/REPLY (ETM types 25-27), WDP TLV `0x14`, JOIN following its network | [docs/CHANNEL_SYNC.md](docs/CHANNEL_SYNC.md) |
| WLED | [docs/WLED_INTEGRATION.md](docs/WLED_INTEGRATION.md) |
| Kyber passthrough | [docs/WCB_KYBER_PASSTHROUGH_PARAMS.md](docs/WCB_KYBER_PASSTHROUGH_PARAMS.md) |
| Remote config pull — `?MGMT,PULL[,P]`, parts, `[MGMT:CFGERR`, relay reassembly; everything else the relay carries — `?MGMT,STATS` / `ETM,CHAR` / `SEQGET` results in parts (`WCB_ResultWire.h`, packet types 30-34, shared byte-identical with `WCB_Client`), the Wizard's push in sessions (§10) | [docs/MGMT_RELAY.md](docs/MGMT_RELAY.md) |
| Device command translation | it's in [`WcbCmd`](https://github.com/greghulette/WcbCmd), not here |
| Hardware-in-the-loop tests — `tests/hil`, the `wcb_probe` firmware | [docs/HIL_TESTING.md](docs/HIL_TESTING.md) |

---

## Rules that are easy to break

1. **`;`-command translation lives in `WcbCmd`, not in this firmware.** `WcbCmd` is compiled
   by this firmware *and* by NaviCore, deliberately, so the same command produces the same
   device bytes on both paths. Fixing a device byte sequence here instead of there splits
   them. Push `WcbCmd` first, then rebuild.
2. **Under ETM, a broadcast is acknowledged — per board, not once.** Ensured Transmission Mode
   ACKs *every unicast and broadcast* command and retries up to 3 times before marking it
   failed. One broadcast send fans out into one pending ACK **per known board**
   (`WCB.ino:1484` "send to broadcast but track per-board via ACKs"), so a single unreachable
   board leaves the broadcast pending until it times out or is removed
   (`WCB.ino:6497`, `:6521`). Sizing timeouts or reading "why is this slow" without knowing
   this leads you to the wrong place. **An ACK means the command was queued:** a board whose command queue cannot
   take a received command's tokens refuses it unacknowledged (`commandQueueCanTake`, counted in `?STATS`), so the
   sender's retries decide - ACKing first let a full queue discard commands their senders took as delivered (#108).
3. **But several broadcast paths deliberately bypass ETM and are never ACKed:** PWM
   passthrough and raw Kyber data (latency), boot announce (`WCB.ino:966` — sent redundantly
   *because* it is unacknowledged), RC JSON telemetry `rc_hb`/`rc_ch` (`WCB.ino:2170`), the
   `emit*` helpers which broadcast over WCBClient without ETM wrapping (`WCB.ino:3276`), and
   any explicit `sendESPNowMessage(0, …, false)` (`WCB.ino:1549`). "Broadcast is
   unacknowledged" and "every broadcast is acknowledged" are both true here, of different
   paths — check which one you're on before assuming delivery.
   **Loop prevention gates every broadcast on one global.** `sendESPNowMessage()` drops a
   broadcast outright when `lastReceivedViaESPNOW` is set, and a queued command carries its origin
   in the queue item, which `loop()` restores into the global just before running it. **Only the
   loop task writes the global** (and `inSequenceBody`): both receive paths and the FRAG
   reassembly enqueue with the origin stated (`parseCommandsAndEnqueue(..., origin)`,
   `enqueuePendingTimerChain(..., origin)`), and the serial reader (`serialCommandTask`) states it
   to the enqueue and to `parseCommandGroups(..., origin)` without touching the globals. Written from the receive callback, a command arriving while
   `processBroadcastCommand` wrote a typed broadcast to the soft ports (a write blocks until the
   bytes are on the wire) dropped its mesh copy - the local ports still printed it. So
   `processBroadcastCommand` also decides the mesh send once, from the origin at its entry.
   A broadcast the board **originates from `loop()`** (no command around it) reads whatever the
   last received command left, so it must clear the flag for its own send — `sendOwnBroadcast()`
   in `WCB.ino`. `?ETM,CHAR` phase 3 lost its whole broadcast third to this.
4. **ETM is all-or-nothing across the fleet.** Every board must have ETM set the same way or
   messages are **silently ignored** — same for `?ETM,CHKSM`, where a mismatch rejects all
   packets. **WDP requires ETM enabled**: it rides the 252-byte ETM struct and gate
   (`WCB_WDP.h:20`), so turning ETM off also kills discovery. ETM packets are 252 bytes vs 249
   normal; CHKSM adds 12 bytes and drops the max command to 187 chars (`ETM_MAX_CMD_WITH_CRC`,
   `WCB.ino:225`).
5. **The same Maestro ID can legitimately exist more than once in the mesh** — on one WCB
   (different serial ports) or across several WCBs. **Slot identity is
   `(maestroID, serialPort, remoteWCB)`, not the ID alone** (`WCB_Maestro.h`), so the same ID
   on a different port or a different board gets its *own* slot rather than replacing the
   existing one. Consequences:
   - **Lookups fan out — never `break` on the first match.** A command addressed to an ID
     walks every slot and fires all of them (`WCB_Maestro.cpp:108`, `:304`, `:414`). Code that
     stops at the first hit silently drops the duplicates.
   - **Dedup is by destination, not by ID** (`WCB_Maestro.cpp:100–107`): one write per physical
     port, one unicast per target WCB — because the same ID on the same board *is* the same
     device. Distinct ports and distinct boards each still fire.
   - **The id-0 broadcast path is deliberately exempt from that dedup**, since each write there
     carries a different device id and Maestros can be daisy-chained on one serial line.
   - **IDs 1–8 are devices; id 9 (all local) and id 0 (all Maestros) are reserved routing
     targets**, never stored as a slot. `MAX_MAESTROS_PER_WCB` is 9 — slot capacity, not an ID.
   - **Auto-add is per-host, not first-host-wins:** `maestroAutoAddRemote()` (remote proxies
     learned from WDP adverts) gives *each* advertising host its own `(id, host)` slot, and will
     add a remote proxy even when the same ID is hosted locally — so `;M<id>` fans out to the
     local Maestro *and* every remote host (multicast). Exact `(id, host)` duplicates are
     idempotent (baud-refresh only). **Caveats:** proxies are never auto-evicted — one to a host
     that goes offline or whose Maestro physically moves stays until cleared (`?MAESTRO,CLEAR` /
     clear-by-id); and the 9-slot cap is shared, so many duplicates can exhaust it (logged, then
     new adverts are skipped). WLED, by contrast, stays strictly one-slot-per-ID.
6. **CI clones `WcbCmd` from GitHub** — not `arduino-cli lib install` — so builds pick up the
   latest push with no Library Manager indexing lag. Nothing here pins a `WcbCmd` version.
7. **`HumanCyborgRelationsAPI` and `EspSoftwareSerial` are vendored, not installed.** WCB-patched
   copies sit at `Code/WCB/src/HumanCyborgRelationsAPI` (serial-only) and
   `Code/WCB/src/EspSoftwareSerial` (8.1.0, level-triggered RX on the classic ESP32, rule 13), and
   are pulled in by relative `#include` precisely so no differently-patched copy on a build machine
   can shadow them. Each has a README listing its patches. Don't "fix" this by adding either as a
   library dependency. CI installs neither, so a stray angle-bracket `SoftwareSerial.h` include
   fails the build there; locally it would compile the sketchbook's stock copy beside the patched
   one. This must print nothing (sources only: the READMEs name the include):
   `grep -rn --include="*.h" --include="*.cpp" --include="*.ino" "<SoftwareSerial.h>" Code/WCB`.
   The probe firmware bundles a byte-identical copy (`tests/hil/wcb_probe/src/EspSoftwareSerial`;
   `tests/hil/selftest.py` fails if they differ) - change both together. The Arduino-Code sketchbook
   keeps the stock library.
8. **A push to `main` touching `Code/**` publishes a release.** It auto-bumps the patch,
   stamps `String SoftwareVersion` in `WCB.ino` with a DTG (`6.1.1_241530RJUN2026`, US
   Eastern), compiles both targets, commits binaries, tags, and publishes a GitHub Release
   marked *Latest*. **Users flash from there.** Confirm before pushing to main.
   To start a new minor line, edit the semver in `WCB.ino` to e.g. `6.2.0` — the next release
   publishes `6.2.1`.
9. **Wizard-only and docs-only pushes must not rebuild firmware.** The ESP32 build stamps a
   fresh timestamp into the image every compile, so the binaries always differ and the
   auto-commit step would push new bins on every unrelated change. That's why `build.yml` is
   path-filtered to `Code/**` and Wizard deploys go through `pages-deploy.yml`. Preserve those
   filters.
10. **WDP is a wire format shared with `WCB_Client`.** New TLVs need both sides, and must not
    break an older peer's parse. See also rule 4 — WDP does not work with ETM off.
11. **Never restart the board from inside a command handler, and never block the UART from
    the ESP-NOW receive callback.** Both look local and are not. A config push is a *stream*
    of commands, so `ESP.restart()` inside one destroys every command still queued behind it —
    and the pusher cannot tell, because the boot banner satisfies its "did the board answer"
    test, so nothing retries and the push is scored as fully ACKed. Set a deferred flag and let
    `loop()` restart once the queue is empty **and quiet** (`PWM_REBOOT_QUIET_MS`) — quiet
    matters, because an ACK-paced push empties the queue between every pair of commands. A command
    that changes nothing is not activity (`quietWindowExempt`: a store-only `?STATS,RPT`, a re-arm
    of the running `?RTERM` session), and `RESTART_MAX_DEFER_MS` (20 s) restarts anyway once the
    request is that old — a client re-arming a terminal once a second held a `?reboot` off for
    good (tracker #93). The cap is sized to outlast the longest push tail the window protects (the
    commands that ask for a restart come last in a push); re-derive that before shrinking it. Once the
    restart is imminent (`restartImminent`) the ETM path neither ACKs nor queues a command, so nothing is
    ACKed and then lost in the last ~150 ms. Two flags
    feed that one restart point: `pwmRebootPending` (`WCB_PWM.cpp`) and the general `rebootPending`
    (`WCB.ino`), which `reboot()` and `eraseNVSFlash()` set. **Every restart reached from a command
    handler uses one of them** — `?reboot`, `?ERASE,NVS`, `?MAP,PWM,CLEAR,OUT` and `?PX` each took
    it inline until 2026-09-20, and an ETM-received one is ACKed on the WiFi task before `loop()`
    ever dequeues it, so a whole delay window of commands was ACKed and then thrown away. The OTA
    post-flash restarts (`WCB_OTA.cpp`) and the boot guard are not command handlers and stay inline.
    Both flags also wait for a running config-pull reply (`!configPullJobActive()`), which a restart
    would cut in half (docs/MGMT_RELAY.md). Likewise `espNowReceiveCallback` runs on the WiFi
    task: UART0 has no TX buffer, so a multi-KB `Serial.printf` there blocks for ~235 ms and,
    with HAL locks on, holds the UART0 mutex against `loop()` too. That is what fired the WiFi
    watchdog before (`WCB_RemoteTerm.cpp:14`). Queue the line and print it in `loop()`
    (`mgmtQueueOut` / `drainMgmtOut`; a short status line such as `[ETM] WCBn came ONLINE`: `statusQueueOut` /
    `drainStatusOut`). Even a short print there lands between the two writes of a `Serial.println` in `loop()` - a
    `?backup` header and its chain - and inside a line on the WebSocket and RTERM tees (audit F18).

12. **Every new `WCB_<area>.cpp` must `#include "WCB_RemoteTerm.h"` FIRST, or its output
    vanishes silently.** That header ends with `#define Serial WCBDebugSerial`, and
    `setup()` only ever calls `begin()` on the wrapper — the core's raw `Serial` object is
    never opened. A subsystem file that omits the include still compiles, still runs, and
    prints every line into an unopened port. The failure looks like a **dead command**: the
    dispatcher matches, the handler executes, state changes, and the operator sees nothing
    at all — not even "Unknown command", because the command *was* known. Cost a debugging
    session on `?WIFI`. Every existing subsystem file has the include on line 1; the only
    exemptions are `WCB_RemoteTerm.cpp` (it *is* the wrapper) and `wcb_pin_map.cpp` (all its
    prints are commented out). Check with:
    `for f in Code/WCB/*.cpp; do head -3 "$f" | grep -q WCB_RemoteTerm.h || echo "$f"; done`

13. **S3-S5 have no UART: RX is EspSoftwareSerial (vendored, rule 7), TX is an RMT channel** (`WcbSoftSerial`,
    `WCB_SoftSerial.{h,cpp}`). Don't put TX back on the library. Bit-banged TX was the root of a
    whole family of bugs: an interrupt mid-byte compressed the remaining bits (a user measured 45 %
    of H-CR commands on S5 arriving *cut short* under mesh load). The fix for that,
    `enableIntTx(false)`, masked core 1's interrupts for ~90 % of every byte, which blinded
    soft-serial RX on **all three** ports while any of them transmitted (tracker #16), starved the
    UART0 ISR into reading stale FIFO slots (#57), and needed a core-affinity rule for every writer.
    RMT clocks the bits out in hardware, so none of that applies. Measured: every TX arm 200/200 exact
    under mesh load, including the port that used to be "unprotected" (60-73/200), and soft RX
    while soft TX runs, 40/40.
    - `write()` blocks until the bytes are on the wire, but it sleeps on the driver instead of
      busy-waiting. It sends in chunks sized to fit the channel memory, so a transmission never
      waits on the RMT refill ISR. That ISR isn't IRAM-safe and is held off during every NVS
      write; a starved channel would put stale symbols on the wire.
    - **Idle HIGH from `begin()`:** on the ESP32-S3 a new TX channel doesn't drive `init_level` onto
      the pin until its first transaction ends. The line sat LOW from boot, so every port's first
      line after a reboot lost its first 6-7 bytes (HIL, WCB3 HW 3.2). `startRmt()` ends with
      `primeIdleHigh()`, one all-high symbol with no start bit. Keep it; HIL
      `input.softserial_idle_high_after_boot` checks the line level and the first line after a reboot.
    - **Channel budget:** ESP32 has 8 TX-capable RMT channels, ESP32-S3 has 4. The status LED
      (NeoPixel) takes one and S3-S5 one each, which **fills the S3 exactly**. Anything else that
      wants RMT on the S3 makes a soft port fall back to bit-banged TX. It prints
      `[SOFTSERIAL] S<n>: no RMT channel` at boot, and the old `applySoftSerialIntTx()` rules then
      govern that port again. PWM output pulses (`pwmPulse()`, `WCB_PWM.cpp`) take one channel per
      port at that port's first pulse, so preemption cannot stretch them (tracker #94: a bit-banged
      1000 us came out as 1830 us). On the S3 a pulse channel exists only when the port's soft serial
      never began (a declared PWM output port); otherwise that port's pulses stay bit-banged and it
      prints `[PWM] S<n>: no RMT channel` once.
    - `;P` routes a soft TX pin to the port's pulse channel; `noteTxPinBorrowed()` makes the next
      serial write route it back to the serial channel. A declared PWM-output port drops serial writes.
    - **Receive is a GPIO ISR**, which decodes from the time each edge's interrupt
      starts. So the GPIO ISR service is installed at **level 3** in `setup()`, ahead of any
      `attachInterrupt`, to pre-empt the level-1 UART/RMT interrupts. That took 19200 and 38400 from
      15-19/20 lines exact to 20/20. 57600 loses about 1% of lines in back-to-back bursts: it has only
      about 8.7 µs of ISR-latency margin. 115200 is still 0/20 (`?BAUD` warns). Keep it first. **Never
      add `ESP_INTR_FLAG_IRAM`** to it. Every handler is reached through Arduino's `__onPinInterrupt`,
      which is in flash (and so is the `micros()` the ISRs call), so an IRAM service runs flash code
      with the cache off during any NVS write and panics. A PWM input pulses every 20 ms, so that
      board would crash on its next save.
    - **On the classic ESP32, S3-S5 RX and PWM inputs are level-triggered** (tracker #78). ESP32
      erratum GPIO-3.14 (every revision, no fix) loses an *edge* interrupt on GPIO0-31 when the GPIO
      ISR's STATUS/W1TC handling of another pin lands on it. Measured on W1 with the edge ISR: 227 of
      10125 lines lost when two or three soft ports took edges ~1.5-3 µs apart, every single-port line
      exact. So the vendored library's `rxBitISR` and `pwmEdge()` (`WCB_PWM.cpp`) run on
      `ONLOW`/`ONHIGH` armed for the level the line is *not* at. They re-arm the opposite level first,
      record a transition only when the level changed, and re-read the pad before returning. **Never
      attach a `CHANGE`/`RISING`/`FALLING` interrupt on GPIO0-31 on the classic ESP32**: it is lost
      the same way and can steal the others' edges. The ESP32-S3 keeps edges, and has no such erratum.
      A soft port above ~74880 baud (115200) runs `rxBitSyncISR` on its FALLING edge on both chips.
      It busy-waits a frame, so a level trigger there would re-fire forever on a line held low. It
      stays exposed. `?DEBUG` prints each soft port's mode at begin (`[SOFTSERIAL] S<n> RX: ...`).
    - **A level arm survives `ESP.restart()` and a panic** (CPU-only resets), and armed with no handler it
      interrupt-WDT boot-loops the board, so `clearStaleGpioInterrupts()` disarms every pin *before*
      `gpio_install_isr_service` in `setup()` - keep it first (tracker #78; it looped wcb_probe 6).
    - **Reconfigure S3-S5 RX and PWM-input pins only from core 1** (`setup()`, `loop()`, the
      command handlers, `applyLiveBaud()`). The level ISR rewrites `GPIO_PINn_REG`'s `int_type`
      without the IDF spinlock, a read-modify-write that a core-0 `attachInterrupt`/`detachInterrupt`
      /`pinMode`/`gpio_config` on the same pin could interleave with. Never from `PWMTask`, the ESP-NOW
      callback or any other core-0 task.
    - **Soft-port reads suspend the scheduler** (`WcbSoftSerial::available/read/peek`).
      EspSoftwareSerial's `rxBits()` checks that its edge buffer is empty, and only then reads `micros()`.
      A core-1 time slice landing between the two injects a faux stop bit mid-byte: the byte's tail reads
      as 1s, and the bytes after it are framed from mid-byte. That lost 3 of 40 lines while S4 transmitted
      (tracker #63). Call these from task context only, and don't read S3-S5 with `readBytes()`, which
      isn't wrapped.
    - **Keep the UART0 (USB) interrupt on core 0** (`beginUsbSerialOnCore0()`). That was #57's fix,
      and it stays correct for the fallback path.
    - Some older mitigations still stand and are now merely harmless: `meshSerialWrite()` queueing
      S3-S5 chunks to core 1, and the HCR poll as one container frame (`HCR_POLL_FRAME`). Keep the
      poll as one frame anyway: status readers must never transmit, because a reply that overlaps a
      query is still lost on the device side.

14. **The heap is small, and a failed `String` allocation is silent.** With WiFi in AP mode a
    classic-ESP32 WCB has about 28 KB of byte-addressable heap idle, largest block ~27 KB (`?STATS`
    prints it; `ESP.getMaxAllocHeap()` measures the wrong heap, #58), and a PC on the access point
    takes it down by up to 15 KB in WiFi-driver spikes (docs/WIFI_DESIGN.md §9). Before 2026-12-24
    it was ~19 KB: the WebSocket queue preallocated 9.7 KB - size a buffer that is usually empty
    to what it holds. An Arduino `String` whose
    allocation fails comes back empty, and a failed append leaves it unchanged, so building or
    copying anything config-sized loses output with no error: `?backup` printed its restore
    chains as a bare `^?CHK<crc>` from about 2.5 KB (#90), and a long `?SEQ,SAVE` read as empty
    (#58). Stream big output in pieces (`printBackupConfig`), or walk the config once per piece
    and check each walk (the config pull's `configPullWalk`, which also counts a token whose
    String failed and reports it as out of memory instead of shipping the config without it).
    `collectConfigCommands` emits a line it could not build as an EMPTY token, never a truncated one: check every
    append (`concat` returns a bool) and treat a read that returns an invalidated String (`c_str()` nullptr) as lost.
    Both callers count empty tokens - the pull answers NOMEM, `?backup` prints a WARNING (audit F19).

15. **`[MGMT:CONFIG,<n>]` (packet type 6) carries a board's whole config or nothing.** Every Wizard
    from before 2026-09-24, including the copies frozen inside Intellex installs, stores ANY non-empty
    body under that tag as the board's config and baseline, without checking its `^?CHK`, and the next
    push writes it back. Parts and errors are packet type 18, printed as `[MGMT:CFGPART,` and
    `[MGMT:CFGERR,` (they differ before the comma, so old Wizards ignore them), and parts go only to a
    request that asked for them (`?MGMT,PULL,<n>,P`, type 19). Nothing else may ever travel as type 6
    or under that tag. See [docs/MGMT_RELAY.md](docs/MGMT_RELAY.md).

16. **Every ESP-NOW send goes through `wcbEspNowSend()` (`WCB_EspNow.{h,cpp}`), never `esp_now_send()`.** Each frame
    the driver accepts holds a WiFi buffer from the heap until the radio has sent it, and nothing used to wait for that.
    A console flood of JSON broadcasts filled the driver's queue until the ~18 KB AP-mode heap was gone and the driver's
    next allocation aborted the board (tracker #102). An `?RTERM` mirror lost ten short `?backup` lines in a row, each
    `ESP_ERR_ESPNOW_NO_MEM` unnoticed (#107). The wrapper counts frames in flight through the send callback:
    - A task waits in 1 ms sleeps while 12 are in flight, for up to 300 ms, then gives the frame up and returns
      `ESP_ERR_ESPNOW_NO_MEM`. Not shorter: a slow radio is not a stuck one (a unicast to a silent peer spends tens of
      ms in MAC retries), and a 50 ms wait lost a Kyber bridge frame the unpaced send would have delivered.
    - The WiFi task never waits (rule 11: the send callbacks that free a slot run on it). It sends up to 20 in flight,
      then drops.
    - A frame given up is counted in `?STATS` and reported by `loop()` once a second as `[MESH] ... not sent`.
    So a send from the receive callback is fine. A send while holding a spinlock, or with the scheduler suspended, is
    not, because the task's wait sleeps. `selftest.py` (`t_rule16_espnow_send_wrapped`) fails on any other call.
    **The WiFi driver can wedge under load** (tracker #112; espressif/esp-idf #18682, #19269): it loses frames it
    accepted - no send callback, the TX buffer never given back - until every `esp_now_send` returns
    `ESP_ERR_ESPNOW_NO_MEM`, heartbeats included, while the board still receives. `wcbEspNowService()` (loop) calls it
    a wedge after 10 s of frames with no completion and puts the radio back without a reboot: ESP-NOW restarted, then
    the WiFi driver too on a board that booted with WiFi OFF (`espNowRestartForWedge`, `WCB.ino`); an AP or JOIN board
    is never torn down; out of remedies, the board restarts itself, at most twice in a row (RTC count, ended by
    10 min clear or any other restart), then says only a reboot by hand clears it. Every line starts
    `[MESH] ESP-NOW transmit wedge`. So judge
    the radio by completions, never by what `esp_now_send` accepted; a path that calls `esp_now_add_peer` off the loop
    task checks `wcbEspNowRestarting()` first; a new kind of standing peer is registered again in
    `espNowRegisterPeersAgain`. `?DEBUG,FAULT,TXWEDGE[,1-3]` simulates it (HIL `etm.tx_wedge_*`).

17. **Stored sequences are not in NVS.** They are the lines of one file, `/seqs` (`<key>,<value>` in save order), in a
    LittleFS behind `WCB_SeqStore.{h,cpp}`. Go through its calls
    (`seqStoreGet/Put/Remove/Clear/ForEach/KeyList/Hash`); `preferences` on `stored_cmds` for a sequence reads the old
    layout, which only the NVS fallback uses. See docs/SEQUENCE_INVENTORY.md §3d.
    - **Two partitions, picked at boot.** The small store is min_spiffs's 128 KB `spiffs`, on every board. The large
      one is `wcbfs`, 4 MB at 0x400000, on a board the Wizard flashed with the 8 MB table (`Code/bin/partitions_8MB.csv`,
      rows 0-5 byte-identical to min_spiffs - `make_8mb_artifacts.py` refuses to publish otherwise). Every build still
      compiles with min_spiffs and `_part.bin` stays min_spiffs; the 8 MB set is separate `_part_8MB` / `_ESP32_boot_8MB`
      artifacts that only the Wizard's flasher writes, after it measures the chip at 8 MB or more. **That table always
      goes with a bootloader declaring 8 MB or more**: the bootloader refuses the whole table at the first row past the
      flash its own header declares, so with a 4 MB one the board reset-loops before the app runs (nothing to fall back
      from; the Wizard's Step 3b-2 writes the matching bootloader on a board found like that), and a 4 MB chip given an
      8 MB bootloader does not boot. The first boot on `wcbfs` moves the small store in; a small-store file found later
      is newer and wins every key both hold (`moveSmallStoreIn`).
    - **Mounted for each call and unmounted as it returns**, 1.7 KB of heap, refused below 6 KB free (rule 14): a
      store call can fail for want of heap, so every caller handles `SEQ_E_*`. Don't keep it mounted between calls:
      held for 3 s, it cost a 250-token restore four tokens to out-of-memory. Loop task only, never the ESP-NOW
      receive callback (rule 11): a replace rewrites the whole file.
    - **The store's caps and the config pull's `CFGP_MAX_PARTS` (64) are sized together**: a full store's config must
      still pull, inside 64 parts of 2880 (184,320; `WCB_ConfigParts.h`). Its sequences ride the pull as `^?SEQ,SAVE,`
      tokens, each its line + 10, beside 100 variables (3,700) and every other setting (under 40,000). The small store's
      `SEQ_FILE_MAX` (32 KB) at its most short sequences (6,572) makes 98,488 characters. The large store is capped on
      bytes AND count (`SEQ_FILE_MAX_LARGE` 120 KB, `SEQ_COUNT_MAX_LARGE` 1000), 132,880, because a byte cap alone
      cannot bound the pull: the shortest lines cost three times their bytes in it. The 4 MB partition is not the
      limit; the pull is. Raise one and you must re-derive the other (docs/MGMT_RELAY.md §10). A replace rewrites
      the whole file, so on a full large store it takes about four times as long; the Wizard's relay push paces for that.
    - **NVS still decides when sequences are erased.** The Wizard's factory reset blanks only the NVS partition; a boot
      that finds the file without `stored_cmds/seq_mig_done` clears it - both stores' files on a large-store board,
      or the small one's would move back in. Keep that marker in NVS and keep it written at every boot that lacks it
      (`migrateOldStoredCommands`), or a factory reset stops clearing sequences. A clear made where `wcbfs` cannot be
      seen (the min_spiffs table, or 7.1.2 after an OTA) re-stamps that marker, so the large store keeps a stamp of its
      own, `stored_cmds/seq_big_gen` beside `/seqstamp` on `wcbfs` (`checkLargeStoreStamp`): every clear of that
      namespace takes the NVS copy, and a boot on `wcbfs` whose file stamp NVS lacks clears the large file. A stamp
      write NVS refuses removes the file's, so a missing NVS copy is never misread as a clear; the board's own
      `?SEQ,CLEAR,ALL` writes it back. A single delete made without `wcbfs` still does not reach it.
    - **A boot that crashed mid-mount runs on the NVS fallback** (an RTC word; the core builds LittleFS with asserts
      on, so a damaged file system can `abort()` in the mount and would boot-loop). So does one after `?DEBUG,SEQNVS`,
      which the full-NVS HIL tests use to fill NVS with sequences. Every boot that mounts moves what NVS lists into
      the file, NVS winning a key both hold.

18. **The mesh channel moves at runtime** (channel sync, `WCB_ChanSync.{h,cpp}`, docs/CHANNEL_SYNC.md). A MOVE changes
    `meshChannel` live, or saves it and restarts a board with an interface up; a search, and a JOIN board's full-band
    scan, take the radio to other channels for ~1.5 s, reported by `chanSyncRadioAway()`. While that is true the
    receive path drops everything but channel-sync frames (a heartbeat heard there would mark a missing board online and
    cancel the search), and `loop()` holds the heartbeat, the WDP advert, ETM retries AND every command source - the
    timed groups, `;R` repeats, the command queue, WebSocket lines, config-pull replies - so a command typed mid-search runs ~1.5 s
    late instead of sending on the visited channel (a relayed `?OTA,BEGIN` was lost that way). A new sender or command
    path in `loop()` must hold too, or it transmits to nobody. A scan wider than the mesh channel puts the radio back on the home
    channel itself when it ends (`csFullScanDone`), rather than trusting the driver to return an unassociated station
    there - and is finished on EVERY path of `wcbWifiService`, first thing: one left running after a `?WIFI` mode change
    kept `chanSyncRadioAway()` true for good. Anything that takes the radio off the channel asks
    `chanSyncMayLeaveChannel` first (the 40 s boot grace, an OTA, a config pull, ETM ACKs outstanding, RC passthrough
    in use), and what it asks of WiFi is the running interface (`wcbWifiApUp`, the driver), never `wcbWifiMode`, which
    `?WIFI` changes at once. Channel-sync frames never refresh presence. And a board stranded by hand (`?WCBCH` +
    reboot) is searched for and brought back about a minute later, so a HIL test that strands one on purpose restores it
    sooner or turns `?CHSYNC,OFF` for its length.

## Verifying

```bash
# Both targets, same as CI
Code/bin/build.sh
#   ESP32     : esp32:esp32:esp32:PartitionScheme=min_spiffs
#   ESP32-S3  : esp32:esp32:esp32s3:PartitionScheme=min_spiffs
#   core pinned to esp32:esp32@3.3.4

# Host tests — WDP wire format + election; config-pull parts (split, framing, UTF-8, error texts)
g++ -std=c++11 -Wall -Wextra -O2 tests/wdp_wire_test.cpp -o wdp_wire_test && ./wdp_wire_test
g++ -std=c++11 -Wall -Wextra -O2 tests/config_parts_test.cpp -o config_parts_test && ./config_parts_test
# sequence names in pages (split, header, join; WCB_SeqNamesWire.h, shared with WCB_Client)
g++ -std=c++11 -Wall -Wextra -O2 tests/seqnames_page_test.cpp -o seqnames_page_test && ./seqnames_page_test
# STATS / ETM / SEQGET results in parts (split, header, join, the requester's clock; WCB_ResultWire.h, shared too)
g++ -std=c++11 -Wall -Wextra -O2 tests/result_parts_test.cpp -o result_parts_test && ./result_parts_test
# which HCR replies go on to the mesh (the <QL,...> WAV list) and as what bytes; ;H,WAVLIST / ?HCR,GET,WAV (WCB_HcrForward.h)
g++ -std=c++11 -Wall -Wextra -O2 tests/hcr_forward_test.cpp -o hcr_forward_test && ./hcr_forward_test

# Hardware-in-the-loop — real boards on Greg's bench, pyserial only (docs/HIL_TESTING.md)
python tests/hil/gui.py                  # the GUI Greg uses: devices, wiring, tests, log
python tests/hil/run.py                  # everything; or globs: "maestro.*" "wled.*"
python tests/hil/run.py --discover       # re-detect which probe header is wired to which WCB port
python tests/hil/run.py --list | --plan
python tests/hil/run.py "wizard.*"       # the Wizard in Chrome over real Web Serial (tests/wizard, Playwright)
python tests/hil/run.py --resume          # continue the last paused run (Ctrl+C once pauses)
python tests/hil/selftest.py             # harness self-test, no hardware

# Wizard parser — no browser, no board; also run in CI by .github/workflows/wizard-tests.yml
cd tests/wizard && npm run unit
```

The host tests are independent of the firmware build so they can never block a push. The HIL
suite needs the physical bench (`tests/hil/bench.json`), so no CI runs it — it changes saved
config, moves servos and reboots boards, and fails any test that leaves a board's config
different from how it found it. Close the Arduino IDE monitor and Wizard tabs first: a COM
port has one owner. What neither covers is left to the compiler and `TestConfigs/` (a manual
bench plan — `TestPlan.md`, `steps.md`, and per-board config fixtures).

The Wizard has no build step, so a syntax slip silently breaks all event wiring. All its JS
loads through `src=`, so `jscheck.js Wizard/index.html` finds no inline block and checks nothing;
check the files themselves, then run the no-board browser specs CI runs:

```bash
node --check Wizard/app.js && node --check Wizard/parser.js
cd tests/wizard && WIZ_HEADLESS=1 WIZ_NO_AUTHORIZE=1 npx playwright test specs/smoke.spec.js specs/kyber.spec.js specs/remote_pull_fake.spec.js
```

A static Wizard server is configured as launch config `wizard-static` (port 8777). It runs
`python -m http.server` (Python 3.14 with pyserial is on PATH via PyManager).

## Layout

| Path | What |
|---|---|
| `Code/WCB/` | the firmware sketch — one `WCB_<area>.{h,cpp}` pair per subsystem |
| `Code/WCB/src/` | vendored libraries (see rule 3) |
| `Code/bin/` | `build.sh` + committed release binaries |
| `Wizard/` | browser config tool — `app.js`, `parser.js`, `flasher.js`, `device-labels.js` |
| `PCB/` | KiCad hardware, V2.4 / V3.1 / V3.2 |
| `TestConfigs/` | bench test plan and fixtures |
| `tests/` | `wdp_wire_test.cpp` (host) · `hil/` hardware-in-the-loop harness, `hil/gui.py`, and `hil/wcb_probe/` instrument firmware · `wizard/` Playwright specs the harness runs (docs/HIL_TESTING.md §8) |

`wcb_pin_map.{h,cpp}` maps hardware revisions to pins — hardware differences belong there,
not in `#ifdef`s scattered through the subsystems.

## Conventions

- **The code is the source of truth.** Read `docs/` to orient, then confirm against the
  source before you act. Never assert a constant, TLV, field name, or pin from a doc alone —
  open the file and cite `file:line`. If a doc and the code disagree, the code is right and
  the doc is a bug.
- **The CI workflows are documentation.** They carry long comments explaining why each step
  is shaped the way it is (retry logic, path filters, rebase-and-retry on push). Read them
  before changing build behaviour, and keep the comments current. Comments in the source
  outrank the docs too — treat them as constraints.
- **Keep `docs/` current — same commit as the code.** A change to a **WDP TLV, an OTA step, a
  stored-variable shape, a passthrough parameter, a new `;`-verb, or the mesh/election
  behaviour** updates its page in the same commit, with a dated row in that page's **Revision
  log**. Doc bodies stay present-tense. A bug fix that restores documented behaviour needs
  nothing — but a fix whose *cause* is a trap (a race, a buffer limit, a core-affinity rule)
  earns a line recording the constraint. Full test in
  `~/.claude/docs/CONVENTIONS.md` § What earns a doc update.
  *The six existing `docs/` pages predate this rule and have no Revision log yet — add one to
  a page the first time you change it.*
- **A user-visible change likely needs a wiki edit** — `Wireless_Communication_Board-WCB.wiki`
  is a separate repo on branch `master`. **The wiki carries no changelog** — present tense,
  current state only.
