# WCB OTA — Technical Reference

**Purpose:** how firmware OTA works on the WCB, at implementation detail, so it can be reproduced on **NaviCore** (ESP32‑S3, native USB‑Serial/JTAG, runs custom firmware + WCB_Client).
**Source of truth:** `Code/WCB/WCB_OTA.{h,cpp}`, the ESP‑NOW router/loop in `Code/WCB/WCB.ino`, and the host driver in `Wizard/{app.js,flasher.js}`.
**Scope:** the *target* side (a device receiving + applying an image) and the two transports (USB serial, ESP‑NOW relay). Brick‑safe by construction.

---

## 0. The one‑paragraph summary

A device updates itself by writing the **inactive** OTA app slot through the ESP‑IDF `esp_ota_ops` API, verifying the image (magic + SHA‑256) **before** flipping the boot pointer, and rebooting. Any failure or interruption leaves the currently‑running app untouched — it cannot brick. The image bytes get to the device over either **USB serial** (`?OTALOCAL,*`, base64, ACK‑paced) or **ESP‑NOW from a relay board** (`?OTA,*`, two packet types, ACK‑paced). Both transports drive the **same** `otaBegin/otaWrite/otaEnd` core. The single hard rule that makes the wireless path reliable: **never run the blocking flash calls inside the radio receive callback — defer them to the main loop.**

---

## 1. Prerequisite: a 2‑slot OTA partition table

`esp_ota_ops` needs a partition table with **two app (OTA) slots + an otadata sector**. The WCB uses `PartitionScheme=min_spiffs`:

| Partition | Offset | Size | Purpose |
|---|---|---|---|
| nvs | `0x9000` | `0x5000` (20 KB) | saved config |
| otadata | `0xE000` | `0x2000` (8 KB, two 4 KB sectors) | **boot selector** (which app slot boots) |
| ota_0 (app0) | `0x10000` | `0x1E0000` (~1.9 MB) | app slot A |
| ota_1 (app1) | `0x1F0000` | ~1.9 MB | app slot B |

- A board the Wizard flashed with the **8 MB table** (`Code/bin/partitions_8MB.csv`, on a chip of 8 MB or more) has these same rows byte for byte, plus `spiffs` and `coredump` as min_spiffs has them and `wcbfs` (4 MB at `0x400000`, the large sequence store; [SEQUENCE_INVENTORY.md](SEQUENCE_INVENTORY.md) §3d). The slots are identical, so OTA works the same on either table, and an OTA leaves the table as it is.
- `esp_ota_get_next_update_partition()` returns the **inactive** slot; if the table has no spare OTA slot it returns `NULL` → OTA is impossible. **NaviCore must be on a 2‑OTA‑slot table** (one‑time full flash if it currently uses a single‑app/huge‑app scheme).
- App image ceiling ≈ each slot's size (~1.9 MB here).
- `nvs`/`otadata` offsets here are identical to the stock Arduino `default` scheme, so config survives switching schemes (as long as NVS isn't erased).
- **Only a USB flash writes the partition table; OTA never does.** A board keeps the table its last USB flash wrote, whatever version it reports now. Releases before 6.1.0, and an Arduino IDE upload on the `Default` scheme, write the default table, whose app slots are `0x140000` (1,310,720 B). Such a board OTAs up to 6.2.1 (1,299,424 B, inside by 11 KB) and refuses 7.x at `BEGIN` (7.0.1's ESP32 app is 1,455,168 B). One USB **Update FW** fixes it: the flasher's migration check rewrites boot + table + app and keeps NVS (`Wizard/flasher.js`). The Wizard says so when a `BEGIN` is refused for size: over USB from the board's `exceeds partition` line (`boardOtaSerial`), over a relay, whose ACK carries a status but no reason, whenever the image is past the legacy slot (`boardOtaRelay`).

---

## 2. The brick‑safe core (transport‑agnostic)

One in‑flight session at a time (one `esp_ota_handle_t`). State struct:

```c
static struct {
  bool                   active;
  uint16_t               sessionId;
  uint32_t               imageSize;
  uint32_t               written;        // bytes committed == next expected offset
  uint8_t                chipFamily;
  esp_ota_handle_t       handle;
  const esp_partition_t *part;
  unsigned long          lastActivityMs;
  uint32_t               lastProgressPrint;
} ota = {0};
```

### Lifecycle — three calls + abort

```c
bool otaBegin(uint16_t sessionId, uint32_t imageSize, uint8_t chipFamily);
bool otaWrite(uint16_t sessionId, uint32_t offset, const uint8_t *data, uint16_t len);
bool otaEnd  (uint16_t sessionId);   // returns true → caller reboots
void otaAbortSession(const char *reason);
```

**`otaBegin`**
1. Tear down any stale session first (supersede).
2. **Chip‑family guard** (brick protection): `chipFamily` must equal this board's family (`0`=ESP32, `1`=ESP32‑S3, `0xFF`=unsupported). Reject mismatched images — flashing an S3 image to a classic ESP32 (or vice‑versa) would brick.
3. `part = esp_ota_get_next_update_partition(NULL)` → the inactive slot. Reject if `NULL`.
4. Size check: `0 < imageSize <= part->size`.
5. `esp_ota_begin(part, imageSize, &handle)` — **this erases the destination region (~1.2 MB); it BLOCKS for hundreds of ms to seconds.** (See §5.)
6. Latch session state, `written = 0`.

**`otaWrite`** — strictly in‑order streaming:
- Reject if no active session or `sessionId` mismatch.
- **`offset` MUST equal `ota.written`** (the running cursor). Out‑of‑order or duplicate → return `false` *without* advancing, so the sender rewinds to `written`. This is the whole flow‑control contract.
- Overrun guard: `written + len <= imageSize`.
- `esp_ota_write(handle, data, len)` (blocking flash write), then `written += len`, refresh `lastActivityMs`.

**`otaEnd`**
- Require the **full** image: `written == imageSize`.
- `esp_ota_end(handle)` — **validates image magic byte + SHA‑256.** Fail → image rejected, handle consumed, **current app still active**.
- `esp_ota_set_boot_partition(part)` — flips otadata to the new slot.
- Return `true` → caller reboots into the new image.

**`otaAbortSession` / teardown** — `esp_ota_abort(handle)` (safe on an in‑progress handle), clear state. **Never** switches the boot partition. Used on failure, explicit abort, and timeout.

### Brick‑safety invariants
1. All writes target the **inactive** slot — the running app is never overwritten.
2. The image is **verified (SHA) before** `set_boot_partition` — a corrupt/partial image never becomes bootable.
3. **Any** failure/timeout/interruption → `esp_ota_abort`, boot pointer unchanged → next boot = current app.
4. Power loss mid‑write corrupts only the inactive slot; the device still boots the current app.

### Timeout reaper
A periodic call (`checkOtaTimeout()`, from loop) aborts a session idle longer than `OTA_TIMEOUT_MS = 30000`. `lastActivityMs` is refreshed inside `otaBegin`/`otaWrite` (i.e. at *processing* time), so queued‑but‑not‑yet‑written packets still count as activity once drained (see §5).

---

## 3. Transport A — USB serial (`?OTALOCAL,*`)

A line‑oriented command driver over any `Serial` stream (UART bridge *or* native USB CDC — works the same). `processOtaLocalCommand(args)` where `args` is the text after `OTALOCAL,`:

| Command | Action |
|---|---|
| `?OTALOCAL,STATUS` | print partitions / running version / session |
| `?OTALOCAL,BAUD,<baud>` | raise/restore the USB serial rate for the transfer (see below) |
| `?OTALOCAL,BEGIN,<imageSize>,<family>` | `otaBegin` (family 0=ESP32, 1=S3) |
| `?OTALOCAL,DATA,<offset>,<base64>` | base64‑decode → `otaWrite` (one in‑order chunk) |
| `?OTALOCAL,END` | `otaEnd` → on success, reboot |
| `?OTALOCAL,ABORT` | teardown, no boot switch |

- **Transfer‑baud bump (throughput):** the 115200 terminal rate is the bottleneck — a
  base64‑inflated app image over 115200 takes minutes. After `BEGIN`, the host may send
  `?OTALOCAL,BAUD,<baud>` (allowed: 230400/460800/**921600**/1000000, or 115200 to restore).
  Handshake: the board prints `[OTA:BAUD,OK,<baud>]` **at the current baud**, `Serial.flush()`es,
  then `Serial.updateBaudRate()`s; the host switches its side after reading the ACK. `BAUD` is
  refused with no session in flight, so the host bumps **only after `BEGIN,OK`**. Every way a
  session ends returns the board to 115200:
  - a **reboot** (`END` OK);
  - `otaAbortSession` (**ABORT**, the 30 s idle timeout, a remote abort);
  - a write failure that ends the session (overrun, `esp_ota_write` error), or an incomplete `END`;
  - a local `[OTA:END,ERR]`;
  - a **rejected `BEGIN`**. `otaBegin` supersedes a live session *before* its guards run, so a
    refused re‑`BEGIN` leaves no session, and without this nothing would ever restore the rate.

  On a failure the `ERR` marker goes out at the raised rate, then the board flushes and switches,
  and the host drops to 115200 itself. A `BEGIN` sent at 115200 never changes the rate. A
  re‑`BEGIN` that succeeds keeps the raised rate for the new session.
  A too‑fast bridge just corrupts bytes → `END` SHA verify fails → retry (never bricks). Host
  side uses `SerialPort.reconfigure()` (no DTR toggle, so no reset mid‑OTA); it stays at 115200
  if the browser lacks `reconfigure()`. At 921600 the transfer drops from minutes to ~30 s.

- **Chunking:** base64 text per `DATA` line; decoded chunk ≤ `OTA_LOCAL_MAX_CHUNK = 1024` B into a static scratch buffer via `mbedtls_base64_decode` (no per‑call malloc). The host picks a chunk size ≤ 1024.
- **Machine‑readable markers** (the host parses these, not the human log):
  - `[OTA:BEGIN,OK|ERR,<cursor>]` — an `ERR` at a raised rate is followed by the board returning to 115200
  - `[OTA:ACK,<cursor>]` — emitted after every accepted `DATA`
  - `[OTA:NAK,<cursor>]` — `DATA` rejected (gap/dup); host resends from `<cursor>`
  - `[OTA:END,OK|ERR]`
- **ACK‑paced flow control:** the host waits for `[OTA:ACK,<cursor>]` before sending the next `DATA`. USB serial has no application‑level backpressure, so without this the device's RX buffer overflows while a flash write is in progress. The ACK *is* the credit.
- **`END`:** prints `[OTA:END,OK]`, `delay(2000)`, `ESP.restart()`.

> **NaviCore note:** this path is the simplest port — it runs verbatim over NaviCore's USB CDC. A directly‑connected NaviCore needs nothing but this driver + the core + the partition table.

---

## 4. Transport B — ESP‑NOW relay (`?OTA,*`)

```
Browser ──USB──> Relay WCB ──ESP-NOW(BEGIN/DATA/END/ABORT)──> Target
Browser <──USB── Relay WCB <──ESP-NOW(ACK)──────────────────  Target
```

The **browser drives flow control end‑to‑end**; the relay is a stateless translator (USB line ⇄ ESP‑NOW unicast). The target runs the same core as the serial path.

### Wire format — two packed structs, sizes locked

Packet type constants (`packetType` byte): `OTA_BEGIN=20, OTA_DATA=21, OTA_ACK=22, OTA_END=23, OTA_ABORT=24`. Status: `OTA_ST_OK=0, OTA_ST_ERR=1`. Payload: `OTA_ESPNOW_PAYLOAD=192` firmware bytes per DATA packet.

```c
// 55 bytes — BEGIN / END / ABORT / ACK
typedef struct __attribute__((packed)) {
  char     structPassword[40];   // shared-secret gate
  uint8_t  packetType;
  uint8_t  targetWCB;            // addressee
  uint8_t  sourceWCB;            // sender (relay for cmds; target for ACK)
  uint8_t  chipFamily;           // BEGIN
  uint8_t  status;               // ACK/END result
  uint16_t sessionId;
  uint32_t imageSize;            // BEGIN
  uint32_t ackedOffset;          // ACK: highest contiguous byte written
} espnow_struct_ota_ctrl;

// 243 bytes — one firmware fragment
typedef struct __attribute__((packed)) {
  char     structPassword[40];
  uint8_t  packetType;           // OTA_DATA
  uint8_t  targetWCB;
  uint8_t  sourceWCB;            // relay (where the ACK goes back)
  uint16_t sessionId;
  uint16_t dataLen;              // valid bytes in data[]
  uint32_t fragOffset;           // ABSOLUTE offset into the image
  uint8_t  data[192];
} espnow_struct_ota_data;
```

### Size‑based dispatch (important architectural quirk)
The WCB's ESP‑NOW receive callback routes packets **by total `len`**, not by reading a type field at a fixed offset — different message families are different `sizeof`. So the OTA struct sizes (`55`, `243`) must stay **unique** against every other packet on the mesh (`{43,204,226,230,249,252}`). Two `static_assert`s lock them. If you change a struct, re‑check uniqueness. (NaviCore, on the same mesh, must dispatch the same way.)

### Target‑side handlers
Each: `memcpy` the struct, null‑terminate the password, gate, act, ACK.
- Gate `otaPktAuth(pw, targetWCB)` = `password == espnowPassword && targetWCB == myWCB`. (The mesh‑wide MAC‑group gate runs earlier in the callback.)
- `handleOtaBeginPacket` → `otaBegin` → ACK (OK/ERR, cursor).
- `handleOtaDataPacket` → `otaWrite(sessionId, fragOffset, data, dataLen)` (no‑op on gap/dup) → ACK the *current* cursor. The status is read **after** the write: `OTA_ST_OK` while the session is live, `OTA_ST_ERR` once a failed write has torn it down, including the frame whose own write tore it down. So a collapsed `offset=0` reads as a real error, not a rewind.
- `handleOtaEndPacket` → `otaEnd` → ACK → on success `delay(300)` (let the ACK transmit before the radio drops) → `ESP.restart()`.
- `handleOtaAbortPacket` → abort → ACK.

### Reliability model (no retransmit timers needed)
The target **always ACKs its current contiguous write cursor**, even on a duplicate or gap:
- **Lost DATA** → cursor doesn't advance → browser sees a stale cursor → resends from there.
- **Lost ACK** → re‑sent on the next (resent) DATA.
- esp_ota verifies the whole image (magic + SHA‑256) before switching, so a wrong byte can never
  *ship*. It can still cost you the entire transfer: verification happens **once, at 100%**, so a
  single corrupted byte is invisible for the whole multi‑minute stream and then fails everything.

**Loss is handled by the cursor. Silent CORRUPTION was not** — and the two are not the same thing.
The corrupting path is the USB→relay **serial** hop, not the radio (802.11 CRCs every ESP‑NOW frame
in hardware and drops bad ones). A UART RX‑ring overflow drops a contiguous run of bytes from the
**middle** of an arriving line; if that run falls inside the base64 field and the newline survives,
what remains is *still valid base64* and *still decodes with `rc == 0`* — to a shorter, re‑phased
byte string. The relay forwards it as a normal fragment at the offset the sender named, the target
writes it at a legitimate offset and advances its cursor, and nothing anywhere notices until the
SHA‑256 at 100%. Two changes close it:

- **`Serial.setRxBufferSize(8192)`** (was 2048). The browser sends a window of 8 DATA lines of
  ~284 B = **2272 B**, which could not fit a 2 KB ring even if `loop()` drained nothing — and during
  `BEGIN` the target is erasing ~1.2 MB, so it is not draining promptly. `serialRxOverflows`
  (WCB.ino) now counts overflows instead of losing them silently.
- **An optional CRC‑32 on the DATA line**, carried as a suffix on the *offset* field —
  `?OTA,DATA,<t>,<s>,<offset>:<crc32>,<b64>` — covering `"<offset>,<b64>"` as transmitted. It rides
  on the offset because `String::toInt()` stops at the `:`, so firmware predating the check reads
  the offset exactly as before and a sender predating it simply omits the suffix; appending a
  trailing field instead would have been swept into the base64 and failed **every** packet on old
  firmware. A mismatch **drops the line**, which converts silent corruption into ordinary loss —
  the cursor stalls and the existing rewind/resend recovers it.

- **Write error / idle abort** → the session is torn down, and the ACK carries `OTA_ST_ERR` instead of a false `OTA_ST_OK`+`offset=0` (which a host cannot tell from a stale duplicate — it would resend from 0 indefinitely, a hang that looks like success). The Wizard's relay‑OTA loop fast‑fails on `status != 0`. Matches `navicore_ota.h`.

### Relay side
- `processOtaRelayCommand("?OTA,<SUB>,<target>,<session>,…")` builds the matching struct and `esp_now_send`s it to `WCBMacAddresses[target-1]`.
- `handleOtaAckRelay` receives the target's ACK and prints `[OTA:ACK,<src>,<session>,<offset>,<status>]` to USB for the browser.

### Host side — a window of frames in flight (the Wizard)
The target never needed one frame per round trip: it writes only the frame at its cursor and answers every frame with
the cursor. So the Wizard keeps a **window** of DATA lines in flight and lets the cursor ACKs pull it along (Go-Back-N),
as NaviCore's config tool does (`otaUpdateOverWcb`). Stop-and-wait cost one round trip per 192-byte frame — ~79 ms
through a WiFi relay, about ten minutes for a 1.46 MB image. The core is `otaRelayStream` / `otaRelayFinish` in
`Wizard/parser.js` (unit-tested against a simulated relay and target, `tests/wizard/unit/ota_relay_window.test.js`);
`boardOtaRelay` in `Wizard/app.js` drives it. Sender-only: firmware in the field takes it unchanged.

**Window and pace come from the link to the relay** — its input queue is what overflows (`OTA_RELAY_LINKS`, parser.js):

| Link | Window | Pace | Bound by |
|---|---|---|---|
| USB serial (Web Serial, a shared-hub tab, or Intellex holding a COM port) | 8 lines | 25 ms | the relay's 8 KB serial RX ring (`Serial.setRxBufferSize(8192)` on a WCB, a MgmtRelay and NaviCore) holds ~28 lines; a ~290 B line takes 25.2 ms at 115200 8N1, so 25 ms is the wire's own rate |
| WebSocket (Intellex bridged to the relay's own WebSocket) | 4 lines | 10 ms | a WCB queues 6 WebSocket lines (`WS_QUEUE_DEPTH`, `WCB_WS.cpp`; a MgmtRelay and NaviCore 8), drained one per `loop()` pass; 4 leaves room for a line still queued after a rewind and for an ABORT |

Below the relay both stay under the target's 12-frame OTA queue (§5) and the relay's 12-frames-in-flight ESP-NOW limit
(`wcbEspNowSend`). The Wizard tells the links apart by asking Intellex: under Intellex the page's port is a WebSocket
to the host (`window.__intellexShimInstalled`), and `/_api/status` says whether the host holds a COM port
(`kind: "serial"`) or a WebSocket (`"ws"`). Without an answer it takes the WebSocket's smaller window.

**Expected time for a 1.46 MB image** (7.0.1's ESP32 app, 7,580 frames), from the unit test's simulator with a
quiet mesh: over USB the wire is the limit, 25.2 ms a line, so about **3 min 10 s** (stop-and-wait: ~4.5 min). Over a
WebSocket the window is: 4 frames per ~80 ms round trip, about **2.5 min** (stop-and-wait: ~10 min, which the same
simulator reproduces). Each lost frame costs one window resent; a timeout costs 2 s plus the probe.

**Losses.** An ACK that does not move the cursor is a gap (a frame was lost) or a duplicate; they look the same.
- After a lost frame every frame behind it answers with the same cursor. The Wizard rewinds once all of them have
  answered — the frames in flight minus the lost one — never on the first (NaviCore's tool simulated 440x the sends from
  rewinding on each), so nothing of the old window is still in flight when the new one goes out.
- An ACK timeout (2 s) resends **only the frame at the cursor**, as a probe, not the window. A target busy past the
  timeout is late, not deaf: resending its window would put duplicates behind the late originals, and their answers,
  arriving while the next window is in flight, would read as gaps and rewind it — for the rest of the image. Late
  originals move the cursor past the probe and sending carries on; a cursor that moves by exactly the probe is
  confirmed with one short wait (500 ms), and without a second move the window is resent from the cursor.
- The fast-fails stay: a cursor that collapses to 0 after progress (the target lost the session), then any ACK with
  `status != 0`. Ten timeouts in a row (~20 s, inside the target's 30 s reaper) or 40 rewinds without progress stop it.

**END.** A DATA cursor ACK still in flight has the same target, session and status 0 as an END verdict. The target
answers END with `otaWrittenOffset()` after `otaEnd()` has ended the session, so the verdict is `status != 0`, or
status 0 with **offset 0**; the Wizard skips status-0 ACKs with an offset. END is sent once: a resent END after a good
one finds the target rebooting with no session and would be answered ERR.

---

## 5. THE critical rule: defer flash writes out of the receive callback

`esp_ota_begin` (erases ~1.2 MB), `esp_ota_write`, and `esp_ota_end` all **block**. The ESP‑NOW receive callback runs in the **WiFi task**. Running the flash calls there **stalls the WiFi task**, ESP‑NOW stops servicing, and the OTA session times out mid‑stream. (This was a real bug — the wireless stream stalled at offset 1728 under mesh load.)

**Pattern (mirrors how received commands are deferred to `loop()`):**
- The receive callback **enqueues** the raw OTA packet into a FreeRTOS queue and returns immediately.
- `drainOtaPackets()` runs in `loop()` and dispatches queued packets to the handlers — in safe loop context.
- Only the **target‑side** packets (BEGIN/DATA/END/ABORT) are deferred. The **relay‑side** ACK (`handleOtaAckRelay`) is lightweight (just a `Serial.printf`) and stays inline.

```c
typedef struct { uint8_t buf[244]; uint16_t len; } OtaPktSlot;   // 244 ≥ 243 (ota_data)
static QueueHandle_t otaPktQueue;          // xQueueCreate(12, sizeof(OtaPktSlot))

void enqueueOtaPacket(const uint8_t *raw, uint16_t len) {        // called from the WiFi callback
  if (len == 0 || len > 244) return;
  if (!otaPktQueue) otaPktQueue = xQueueCreate(12, sizeof(OtaPktSlot));
  OtaPktSlot s; memcpy(s.buf, raw, len); s.len = len;
  xQueueSend(otaPktQueue, &s, 0);          // drop if full → browser resends from cursor
}

void drainOtaPackets() {                    // called every loop(), before checkOtaTimeout()
  OtaPktSlot s;
  while (otaPktQueue && xQueueReceive(otaPktQueue, &s, 0) == pdTRUE) {
    if (s.len == sizeof(espnow_struct_ota_data))      handleOtaDataPacket(s.buf);
    else if (s.len == sizeof(espnow_struct_ota_ctrl)) { /* dispatch by packetType */ }
  }
}
```

Receive‑callback dispatch (in the size router):
```c
if (len == sizeof(espnow_struct_ota_ctrl)) {
  uint8_t pt = ((espnow_struct_ota_ctrl*)data)->packetType;
  if (pt == PACKET_TYPE_OTA_ACK) handleOtaAckRelay(data);   // relay side, inline
  else                           enqueueOtaPacket(data, len); // target side, deferred
  return;
}
if (len == sizeof(espnow_struct_ota_data)) { enqueueOtaPacket(data, len); return; }
```

> **NaviCore note:** WCB_Client owns the ESP‑NOW receive callback on NaviCore. Whatever hooks the OTA packet sizes there **must enqueue and defer** exactly like this — do not call `esp_ota_*` from the callback. ACK‑pacing alone is not enough; the WiFi task must stay free to keep ESP‑NOW flowing while the flash erase/write runs in loop context.

---

## 6. The boot selector (otadata) — making OTA coexist with esptool/IDE flashing

`set_boot_partition` flips otadata to the new slot. That means **after an OTA, otadata points at app1 (or whichever slot was inactive).** This interacts with conventional flashing:

- **Arduino IDE upload** writes `boot_app0.bin` to `0xE000` every time → otadata reset to **ota_0** → always boots the freshly‑uploaded app. ✅ no conflict.
- **GUI esptool flash that writes app‑only (to ota_0)** but *doesn't* touch `0xE000` → otadata still says "boot app1" → the board **keeps booting the old app** (or reboot‑loops if app1 is empty). ✗ — fix by erasing otadata (write `0xFF` to `0xE000`) on every esptool flash, decoupled from any NVS wipe. (This is what the WCB Wizard now does.)
- **OTA paths** set the boot slot honestly via `set_boot_partition`. ✅

**Rule for any device with multiple load paths: every path must set the boot selector to the slot it just wrote.** IDE does it; OTA does it; a custom esptool flasher must erase `0xE000`.

**Rollback:** the WCB build does **not** enable the IDF app‑rollback feature (Arduino default), so the new app does **not** need to call `esp_ota_mark_app_valid_cancel_rollback_reboot()`. **If NaviCore's sdkconfig enables `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`, the new image MUST call `esp_ota_mark_app_valid_cancel_rollback_reboot()` early in boot or the bootloader rolls it back on the next reset.** Decide this deliberately.

---

## 7. Host (browser) orchestration — reference

- **Image source:** fetch the app `.bin` (the ota_0 image, i.e. the file flashed at `0x10000`), pick `chipFamily` from the target's known hardware.
- **Serial path:** send `?OTALOCAL,BEGIN,<size>,<family>`, then `DATA` chunks (≤1024 B decoded) each gated on the `[OTA:ACK,<cursor>]` marker, then `END`.
- **Relay path:** send `?OTA,BEGIN,<t>,<s>,<size>,<family>`, then 192‑B `DATA` chunks with the CRC‑32 suffix (`<offset>:<crc32>`), a **window** of them in flight sized to the link to the relay, the relay's `[OTA:ACK,<src>,<session>,<offset>,<status>]` lines pulling the window along and rewinding it past a loss (§4, Host side); **fast‑fail** if the cursor collapses to 0 after real progress (target lost the session) or an ACK carries `status != 0`; then `END`, skipping cursor ACKs until the verdict (offset 0, or `status != 0`). On any error, send `ABORT`.
- After `END`, the target reboots; re‑establish the management/terminal session after the reboot window (the WCB Wizard does a proactive re‑pull + RTERM re‑arm, plus a firmware boot‑announce so the relay re‑detects it).

---

## 8. Failure modes (all non‑bricking)

| Condition | Result |
|---|---|
| Chip‑family mismatch | `BEGIN` rejected (brick guard) — current app intact |
| No inactive OTA slot | `BEGIN` rejected — wrong partition table |
| Image larger than the inactive slot | `BEGIN` rejected (`exceeds partition`) — usually the legacy default table (§1); current app intact |
| Out‑of‑order / dup chunk | `otaWrite` no‑op; ACK stale cursor → sender resends |
| Image overrun / `esp_ota_write` error mid-stream | session torn down; ACK `OTA_ST_ERR` → host fails fast; current app intact |
| SHA/magic verify fail at `END` | image rejected; current app intact |
| 30 s idle | session aborted; current app intact |
| Power loss mid‑write | inactive slot corrupt; device still boots current app |
| Flash‑in‑callback (the mistake) | WiFi task stalls → mid‑stream timeout (why §5 exists) |

---

## 9. NaviCore porting checklist

1. **Partition table:** switch to a 2‑OTA‑slot scheme (min_spiffs or a custom table with `otadata` + `ota_0`/`ota_1`). Verify `esp_ota_get_next_update_partition()` returns non‑NULL.
2. **Core:** copy `otaBegin/otaWrite/otaEnd/otaAbortSession` (+ the session struct, `checkOtaTimeout`). It's pure IDF `esp_ota_ops` — portable as‑is. Set the chip‑family constant (S3 = 1).
3. **Transport:**
   - *Easiest:* the `?OTALOCAL,*` serial driver over NaviCore's USB CDC (directly‑connected updates). Reuse the markers + ACK‑pacing verbatim.
   - *Wireless:* implement the target‑side handlers + the size‑based dispatch in the (WCB_Client) receive callback, **with the enqueue/drain deferral (§5).**
4. **otadata coexistence (§6):** ensure every flash path NaviCore supports (IDE / GUI esptool / OTA) sets the boot slot to what it wrote.
5. **Rollback (§6):** if app‑rollback is enabled in sdkconfig, call `esp_ota_mark_app_valid_cancel_rollback_reboot()` on boot.
6. **Reboot timing:** `delay(2000)` (serial) / `delay(300)` after the ACK (wireless) before `ESP.restart()`, so the final marker/ACK actually leaves the device.
7. **Bootstrap floor:** a blank/bricked NaviCore still needs a conventional full flash first (OTA needs working firmware to run). OTA is for *updates*, not first‑flash.

---

*Companion: `WDP_DESIGN.md` (mesh discovery — how a board advertises capabilities) and the WCB Wizard (`Wizard/app.js` `boardOtaSerial`/`boardOtaRelay`, `Wizard/flasher.js`).*

---

## Revision log

Newest first. One row per change that altered what this document describes.

| Date | Commit | Change | Why |
|---|---|---|---|
| 2026-12-06 | branch `storage-8mb` | §1: the 8 MB table beside min_spiffs - the same rows, plus `wcbfs`. OTA is unchanged on it. | The large sequence store (SEQUENCE_INVENTORY.md §3d); an OTA never writes a table, so only a USB flash moves a board onto it. |
| 2026-10-21 | — | §4 Host side, §7: the Wizard's relay OTA keeps a window of DATA lines in flight (Go-Back-N over the cursor, as NaviCore's tool does) and sends the CRC‑32 suffix. Window and pace per link to the relay: USB serial 8 lines / 25 ms, a WebSocket through Intellex 4 / 10 ms. An ACK timeout resends one probe frame, not the window; END skips cursor ACKs until the verdict. | Greg: a relay OTA took ~10 min a board, one 192‑B frame per ~79 ms round trip. Trap: rewinding the whole window on a timeout puts duplicates behind late originals, whose answers then read as gaps and rewind every window after (the unit test's simulator showed 11 spurious rewinds on the WebSocket window); a WCB queues only 6 WebSocket lines. |
| 2026-10-19 | — | §1: only a USB flash writes the partition table, and 7.x no longer fits the legacy default table's 1.25 MB slots; §8: the size rejection. The Wizard names the one‑time USB update when `BEGIN` is refused for size. | A user's three V2.4s on 6.2.1: one took 7.0.1 by OTA, two were refused (`app0` 1,310,720 B). They had reached 6.2.1 by OTA from a table an older USB flash wrote, so the version they reported said nothing about the layout. Trap: a board's firmware version does not tell you its partition table. |
| 2026-09-22 | — | Relay `DATA`: the ACK status is read after `otaWrite`, so the frame whose own write tears the session down (image overrun, `esp_ota_write` error) is ACKed `OTA_ST_ERR`+`0`, not `OTA_ST_OK`+`0`. Same change in `navicore_ota.h`. | HIL `ota.relay_teardown_frame_err` (tracker #70). The 2026-08-06 change captured the in-session flag before the write and reused it for the status, so only the frames after the teardown got `ERR`. Hosts recovered one round trip late: the Wizard by resending, NaviCore's tool by treating `OK`+`0` as stale. Trap: a status that the call itself can change must be read after the call. |
| 2026-09-22 | — | A rejected local `BEGIN` restores the USB rate to 115200 after its `[OTA:BEGIN,ERR]` marker (`processOtaLocalCommand`), and the transfer‑baud bullet lists every restore path. | HIL `ota.local_baud_rejected_rebegin_restores` (tracker #61): `otaBegin` tears a live session down before its guards run, so a refused re‑`BEGIN` at 921600 left no session. The idle reaper and `BAUD` both need one, so W1 stayed at 921600 until reset. The earlier claim that "the 30 s idle timeout owns the restore" was false on that path. |
| 2026-08-27 | — | Relay `DATA` accepts an optional CRC‑32 suffix on the offset field (`<offset>:<crc32>` over `"<offset>,<b64>"`) and DROPS a line that fails it; `Serial.setRxBufferSize` 2048 → 8192; new `serialRxOverflows` counter fed by `Serial.onReceiveError`. Backward compatible both directions (`String::toInt()` stops at the `:`). | A UART RX overflow drops a run of bytes from the MIDDLE of a line. Inside the base64 field, with the newline intact, the remainder is still valid base64 and still decodes `rc == 0` — to re‑phased garbage written at a valid offset. The cursor advances and the only symptom is SHA‑256 failing at 100%, after minutes of apparently healthy progress. The 8‑line send window (2272 B) could not fit the old 2 KB ring at all. |
| 2026-08-06 | — | Target DATA ACK reports the session's real state: `OTA_ST_ERR` once a failed write (image overrun / `esp_ota_write` error / idle abort) has torn the session down, instead of `OTA_ST_OK`+`offset=0`. The Wizard's relay‑OTA loop fast‑fails on `status != 0`. | A false `OK`+`0` is indistinguishable from a stale duplicate to the host — it rewinds, resends from 0, is re‑answered `OK`+`0`, and stalls (looks like success, frozen bar). Parity with `navicore_ota.h`, which already carried the guard. |
