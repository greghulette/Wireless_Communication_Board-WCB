# WDP — Wireless Discovery Protocol (WCB Mesh)

**Status:** Implemented and shipping — this document describes the protocol **as built**.
**Scope:** ESP32/ESP32‑S3 WCB firmware (`Code/WCB`), the Wizard/Config Tool (`Wizard/`), and the
`WCB_Client` Arduino library (v1.7.0+). Serial‑attached devices announce via the companion spec
[`WDP_DEVICE_ANNOUNCE.md`](WDP_DEVICE_ANNOUNCE.md).

---

## 1. What WDP is (and isn't)

WDP is a lightweight discovery/advertisement layer for the WCB ESP‑NOW mesh — conceptually
**"Cisco CDP/LLDP, but for WCBs."** Each board periodically announces *its own* identity and
capabilities; every board listens and builds a **neighbor table**. From that one mechanism the
mesh gets friendly aliases, a live "what's on my mesh" view in the Wizard, controller
auto‑configuration, and — with auto‑join — a peer table that builds itself.

**Goals (all met by the shipped implementation)**
- **Zero‑config awareness** — boards learn the mesh without hand‑entering cross‑board maps.
- **Extensible** — TLV encoding; new advertised facts never break older firmware.
- **Cheap** — a couple of 252‑byte broadcasts per minute per board (an advert, plus one WDP‑DA
  device‑list frame for a board with a few serial‑attached devices).
- **Backward compatible** — no wire‑size change; pre‑WDP firmware ignores the packets harmlessly.
- **Authoritative‑by‑owner** — a board only ever advertises *its own* facts.

**Non‑goals**
- **Not config replication/sync.** WDP is *discovery*. A board's own saved config remains the
  source of truth for itself.
- **Not a reliability layer.** Adverts are best‑effort broadcasts; the model is eventual
  consistency.
- **Not a new security boundary.** It sits *behind* the existing ESP‑NOW gates (§8).

**Relationship to ETM:** ETM answers *"is WCB 3 alive?"* (heartbeats → `boardTable[]`);
WDP answers *"who is WCB 3 and what can it do?"* (adverts → `wdpNeighbors[]`). Same carrier,
same auth, parallel tables.

---

## 2. Transport

WDP rides the existing 252‑byte ETM struct (`espnow_struct_message_etm`) as packet type
`PACKET_TYPE_WDP = 12`, reusing the `structCommand[200]` field that is empty on non‑command
packets. No wire‑size change, so the size‑based receive router is untouched; old firmware sees an
unknown packet type in the ETM branch and drops it.

A board's serial‑attached (WDP‑DA) device list rides the same struct as **`PACKET_TYPE_WDP_DA =
17`** (§3). It has its own packet type for the same reason WDP could be added at all: released
firmware and `WCB_Client` drop an ETM packet type they don't know (the fall‑through `return` at the
end of the ETM receive path; `WCB_Client`'s packet switch has no `default`). Sent on type 12, an older
board's advert decoder would take it for an **empty advert** and blank the sender (the SOLICIT trap, §3).

Decode is **deferred to `loop()`** (`enqueueWdpPacket` → `drainWdpPackets`, which dispatches on the
packet type) — the ESP‑NOW receive callback runs on the WiFi task and must not do heavy work.

### Cadence

| Trigger | Count | Notes |
|---|---|---|
| Boot burst | 3× starting ~1.6 s after boot | fast initial population, follows the ETM boot announce. With channel sync on, the first is followed by one SOLICIT, so the neighbors' CHAN facts (`0x14`) arrive within seconds rather than at their next backstop ([`CHANNEL_SYNC.md`](CHANNEL_SYNC.md) §4); the two boot adverts after it repair the record of a `WCB_Client` older than 1.15.1, which takes a SOLICIT for an empty advert |
| Periodic backstop | every 60 s | staggered per board (`WCB_Number`‑based phase) so co‑booted boards don't collide |
| Solicited | 1× on hearing a SOLICIT (or local `?WDP,POLL`) | jittered 0–600 ms by board number so a fleet doesn't reply in lockstep; lets an operator refresh the whole mesh on demand |
| Advert change | 1× + 1 re‑send 800 ms later | the payload is hashed every 500 ms; any change (a label, a capability, a device) goes out now |

Every advert is followed by the board's **WDP‑DA device list** (§3), one frame per 25 ms. The list is
also sent on its own, plus one re‑send, whenever it changes (a device is saved, goes quiet or is
forgotten).

Facts go **stale** after `WDP_TTL_MS` = 180 s (~3 missed adverts). Staleness is display state —
the record stays in RAM until overwritten or `?WDP,CLEAR`.

---

## 3. Wire format

```
structCommand[200]:
+----------------------+
| 'W'  (0x57)          |  magic
| version (0x01)       |  WDP protocol version
+----------------------+
| TLV | TLV | TLV | ...|  until 0x00 terminator or end of field
+----------------------+

each TLV:  [ type : 1 ][ len : 1 ][ value : len bytes ]
```

Unknown TLV types are skipped via the length prefix, so an added TLV never breaks an older
peer’s parse.

**That is not the whole compatibility story, though.** A TLV whose meaning is *structural* —
one that changes what the packet **is**, rather than adding a fact to it — must be understood
by every receiver, because skipping it yields a wrong answer rather than a partial one.
`0x11` **SOLICIT** is the case in point: a solicit is byte-identical to an advert at the packet
layer (same magic, same proto, same WDP packet type) and carries no TLVs of its own. A receiver
that skips the unknown `0x11` decodes it as an *empty advert* and, because a board is the sole
authority for its own facts, replaces that board’s neighbor record with a blank one. Check for
SOLICIT **before** decoding, and return without touching the table
(`WCB_WDP.cpp` `wdpOnAdvertReceived`, `WCB_Client.cpp` `_handleWdpAdvert`).

### TLV registry (as shipped)

| Type | Name | Value | Sent by |
|---|---|---|---|
| `0x00` | END | terminator | — |
| `0x01` | ALIAS | board alias, ≤24 chars | WCB |
| `0x03` | FWVER | firmware version string, ≤27 | WCB + client |
| `0x04` | HWVER | numeric hw id (1, 21, 23, 24, 31, 32) | WCB |
| `0x05` | CAPFLAGS | uint16 LE capability bitmap (below) | WCB |
| `0x06` | MAESTRO | list of locally attached Maestro device IDs | WCB |
| `0x09` | PORTLABEL | `[port 1‑5][label bytes]`, one TLV per labeled serial port; unlabeled ports fall back to the type of the port's first‑heard saved WDP‑DA device | WCB |
| `0x0A` | CTRLID | controller (special‑peer) id this board links to | WCB, only when linked |
| `0x0B` | DEVTYPE | device type name — marks the sender as a **client device**; doubles as its display name | client |
| `0x0C` | HWREV | hardware revision string, ≤15 | client |
| `0x0D` | CAPTAGS | space‑separated capability tags, ≤48. A WCB sends its own (below) | client + WCB |
| `0x0E` | MAESTRO_CFG | `[id][baudCode]` pairs — Maestro id+baud, for remote-proxy auto-config | WCB |
| `0x0F` | WLED_CFG | `[id][baudCode]` pairs — WLED id+baud, for remote-proxy auto-config | WCB |
| `0x10` | PWMTARGET | `[targetWCB][port]` pairs — this board's REMOTE PWM outputs; each named board self-configures that output port | WCB |
| `0x11` | SOLICIT | len 0 — a bare "advertise now" request (`?WDP,POLL`); carries no facts, receivers reply with a jittered advert and never record it | WCB |
| `0x12` | FLAGS | `[flags:1]` advert-flags bitmap. Bit `0x01` **TEMPORARY** = "adopt me as a **temporary** peer" — live so the mesh can reach it, but never persisted, evicted on silence, gone on reboot. For occasional devices (e.g. a management relay) | client (or WCB) |
| `0x13` | SEQHASH | `[hash:4 LE]` FNV‑1a over the board's stored‑sequence `key_list` **and every stored value** — a fingerprint of what sequences the board has, contents included, so an in‑place edit moves it too. A consumer caches what it pulled and re‑pulls only when this changes. Absent (`0`) means the firmware predates the TLV; an **empty** inventory is `0x811C9DC5`, not `0`. See [`SEQUENCE_INVENTORY.md`](SEQUENCE_INVENTORY.md) | WCB |
| `0x14` | CHAN | `[channel][rank][flags][cc0][cc1]` — channel sync's facts: the channel the device is on, its leader rank, flags `0x01` PINNED (associated with an access point) / `0x02` SYNC (takes part), and the region it applied. In every advert, before PORTLABEL; a longer value is accepted (appended fields), a shorter one ignored. Absent = firmware without channel sync, whose key is derived. Encoded and decoded by `WCB_ChanSyncWire.h` (`putChanTlv` / `parseChanTlv`). See [`CHANNEL_SYNC.md`](CHANNEL_SYNC.md) §2 | WCB + client |
| `0x40–0xFE` | *reserved* | vendor / future | — |

*(Draft types `0x02 ROLE`, `0x07 CONTROLLER`, `0x08 HEALTH` were never shipped — see §10.)*

**CAPFLAGS bits:** `0x0001` HCR · `0x0002` MP3 · `0x0004` WLED · `0x0008` Kyber‑local ·
`0x0010` Maestro‑remote · `0x0020` PWM · `0x0040` Controller‑link · `0x0080` Maestro‑host ·
`0x0100` DFPlayer.

**A WCB's own CAPTAGS** say what its firmware takes, where a build date would only guess. Today they describe the
`?MGMT,FRAG` push sessions ([`MGMT_RELAY.md`](MGMT_RELAY.md) §10), built from the firmware's limits
(`wcbOwnCapTags`, `WCB.ino`, next to `MGMT_FWD_MAX_CHUNKS` / `MGMT_RX_MAX_CHUNKS`):

| Tag | Means | Sent by |
|---|---|---|
| `mgmt.fwd<N>` | as a relay it forwards a push session of up to N chunks | none now; the classic ESP32 build of 2026-10-23 sent `mgmt.fwd24` (it forwarded 24 and took 16) |
| `mgmt.rx<N>` | as a target it reassembles a push session of up to N chunks - and, since a board forwards at least what it takes (`MGMT_RX_MAX_CHUNKS <= MGMT_FWD_MAX_CHUNKS`), forwards N as a relay too | both builds since 2026-10-24: `mgmt.rx24` |

A tag is sent only past the 16 chunks every released relay and target take, and `mgmt.fwd` only where it says more than
`mgmt.rx`, so both chips advertise `mgmt.rx24` alone (an 11‑byte TLV); firmware from before 2026-10-23 sends no
CAPTAGS.
The same string is in the board's own `?WDP,DUMP` row (`PEER=3`), and `?WDP,<n>` shows a WCB neighbour's as
`Tags`. The Wizard reads them from the dump rows - the target's from the relay's dump (or any board's), the relay's
from its own row - and sends one command longer than a session as one long session only when the target's `mgmt.rx`
and the relay's `mgmt.fwd` or `mgmt.rx` both cover it (`WCBParser.relayLongChunks`); tags it has not seen count as
none.

The TLV goes after CHAN and before the port labels, so it always fits: with every field at its largest (24‑character
alias, 27‑character firmware string, 9 Maestros, 9 WLEDs, 10 PWM targets) the payload before the labels is 153 bytes
without tags, 165 with the classic tag and 164 with the S3's, of 200. The labels get what is left: a usual board (an
alias, one Maestro) keeps five labels of up to 23 characters, 24 before; a longer label set loses its last label, never
an identity field (`tests/wdp_wire_test.cpp` `test_own_captags`).

Every receiver already takes it: a WCB (`wdpOnAdvertReceived`) and `WCB_Client` (`_handleWdpAdvert`, 1.8.0 on) copy
CAPTAGS into the neighbour's `capTags` whatever the sender is - only DEVTYPE makes it a client - and a WcbMgmt dump
(NaviCore, MgmtRelay) prints it in the WCB's row; older code skips it by its length. Nothing reads a WCB's tags but the
Wizard: its mesh view shows tags for clients only, and its `rc` match (the RC launcher) is anchored, so `mgmt.*` never
matches it. Intellex reads the dump by key. Tags are lowercase `domain.function`; the `mgmt.` domain is the WCB's.

Wire strings are scrubbed on receive (`,`/`]`/control chars → `_`) so they can't corrupt the
machine‑readable dump lines (§7).

### WDP‑DA device‑list frames (`PACKET_TYPE_WDP_DA = 17`)

A board's saved serial‑attached devices (§5), in `structCommand[200]` of the same ETM struct:

```
[0] 'D' (0x44)  magic        [1] 0x01  frame version
[2..5] listHash (uint32 LE)  [6] frameIdx   [7] frameCount   [8] recordCount
then records until a 0 byte (port 0 = end) or the end of the 200 B:
  [port 1-5][flags][tLen][type ≤24][fLen][fw ≤27][hLen][hwRev ≤15][cLen][capTags ≤48]
flags bit 0x01 = LIVE (heard within the last 90 s)
```

A record is at most 120 B, so any record fits one frame; records pack greedily in list order (port by
port, first‑heard first) and a long list spans frames (at most 20). `listHash` is FNV‑1a over every
record's bytes, LIVE flag included, then the record count — so a device going quiet changes it too. An
empty list is one header‑only frame, which is how a receiver learns every device was forgotten.

A receiver assembles all `frameCount` frames of one `listHash` before it shows the list, replacing the
sender's previous one; a lost frame leaves the previous list in place, never half of a new one, and the
next send completes it. A `listHash` it already shows is ignored, so the per‑advert re‑sends cost only
the decode. Receivers keep neighbors' lists in a shared 32‑record RAM pool (`WDP_DA_POOL`) — not
persisted; the owning board has them saved and re‑sends them in its boot burst. A list that doesn't
fit the pool is dropped (logged once) and the one already shown stays. The same record encoding is the
NVS blob (`wdp_da`/`list`: `['D'][0x01][count]` + records, LIVE flag unused).

---

## 4. Neighbor table

`wdpNeighbors[MAX_WCB_COUNT]` (RAM‑only, indexed by `wcbNumber‑1`): alias/devtype, fw, hw
version/revision, capFlags/capTags, controller link, Maestro IDs, port labels, `isClient`,
last‑advert age, confirmed/stale.

Processing rule: an advert **replaces the sender's record wholesale** — the board is the sole
authority for its own facts, so removals happen naturally on the next advert. The *descriptive*
table is deliberately **not persisted** (it re‑learns within one advert cycle); what persists is
peer **membership** (§6).

---

## 5. The three announcer types

1. **WCBs** — advertise automatically when WDP is on (default).
2. **WCB_Client devices** (NaviCore, Sabé, MaestroSim, …) — call `setIdentity(type, fw, hwRev,
   caps)` (library ≥1.7.0) and the same advert goes out over the mesh; consumers see
   `isClient=true` with DEVTYPE/HWREV/CAPTAGS. Since 1.8.0 clients also **decode** adverts
   (`onNeighbor`/`getNeighbor`/`neighborCount`), and since 1.9.0 they **auto‑join** boards they
   hear (§6) — the client twin of everything in this document.
3. **Serial‑attached devices** — anything wired to a WCB serial port announces with a one‑line
   `@WDP1 {json}` every 25–30 s (see `WDP_DEVICE_ANNOUNCE.md`). The WCB keeps one record per
   port **and type** — up to `WDP_DA_PER_PORT` (4) per port, so boards chained on one port are each
   tracked (`?WDP,DA` to inspect).
   - **Confirmed by a second announce.** A device heard once is RAM‑only and dropped if not heard
     again within 90 s — the same idea as auto‑join's two‑advert vetting (§6): chained boards can
     garble each other into a line that still parses, and a record that is kept for good must not
     come from one such line.
   - **Persistent.** A confirmed record is saved to NVS (`wdp_da`) and kept when its device goes
     quiet (90 s without an announce: shown as not heard, still listed), and across reboots —
     reloaded as "not heard since boot". Only `?WDP,DA,FORGET` / `?WDP,DA,CLEAR` removes one; a
     newcomer on a full port may replace a device heard only once, but never a saved one, and is
     refused (logged once) until one is forgotten.
   - **Advertised to every neighbor**, in the board's device‑list frames (§3), so `?WDP,<n>` and
     `?WDP,DUMP` on any board list every board's devices, and the Wizard mesh view shows them.
   - The type of the port's **first‑heard** confirmed record — heard or quiet — fills its PORTLABEL,
     so the label holds still while several devices take turns announcing, and a Maestro plugged
     into WCB 4 shows up mesh‑wide by name with zero config. A `?LABEL` replaces only that name.

---

## 6. Dynamic peer membership + auto‑join

Historically the peer set was the contiguous range `1..WCBQ` and adding a board meant touching
every board's quantity. As built, each board maintains an explicit **membership set**:

```
active peers = {1..WCBQ}  ∪  {learned peers}  ∪  {temporary peers}  ∪  {controller/special peer}
               (the floor)    (WDP auto-join)     (WDP TEMPORARY)       (tracked separately)
```

- **Auto‑join** (default **ON**, `?WDP,AUTOJOIN,ON|OFF`, persisted): when a board hears a device
  advertise **twice**, it registers it as an ESP‑NOW peer **live** and adds it to membership.
  Regular WCBs **and** client devices both auto‑join (both force the derived MAC, so the peer is
  reachable from its id alone); the controller id is never auto‑joined (handled by the controller
  path, §9). A device that advertises the TEMPORARY flag (§3) joins as a *temporary* peer instead
  (below).
- **Learned peers are permanent.** Membership is persisted to NVS (`learned_peers`: schema
  version + MAC‑octet fingerprint + 20‑bit mask) and restored on every boot. Heartbeats drive
  online/offline as always, but membership never self‑evicts — a powered‑down board stays a
  member and simply shows offline until it returns. Cleanup is deliberately the operator's call:
  `?WDP,FORGET,<id>` (one) or `?WDP,CLEAR` (all learned, and a table kept from another group).
  A boot under other mesh MAC octets does not load the saved membership (the fingerprint no
  longer matches) but keeps it: `[PEER] learned-peer table saved under other MAC octets (o2:o3) —
  kept, not loaded`, and the next boot back on those octets restores it. An empty membership is
  not saved over another group's table; a peer learned on the new group is, and replaces it.
  Until 2027-01-01 the table was discarded, and a round trip lost every peer not heard again
  (W1 re-learned WCB3 in 57 s, the Uppity Spinner not in 130 s). WCB_Client 1.20.1 does the same.
- **Temporary peers.** A device can advertise the `FLAGS`/TEMPORARY bit (§3) to say
  *"adopt me, but don't keep me."* It registers live like a learned peer (so the mesh can reach
  it) but is **never persisted** to `learned_peers`, is **gone on reboot**, and is **evicted after
  ~50 s of silence** (`del_peer` — keeps the 20‑slot ESP‑NOW table lean; matches the `WCB_Client`
  temporary‑neighbor TTL so it clears the WCB roster as promptly as a NaviCore's). A device that was a
  permanent learned peer and then starts advertising the flag is **downgraded** to temporary. Use
  it for occasional devices — e.g. a management relay you connect now and then — that shouldn't
  become a permanent fixture; `?WDP,FORGET` / `?WDP,CLEAR` drop them like any peer. They show
  `PEER=4` ("temporary") in `?WDP,DUMP` and the Wizard mesh panel.
- **WCBQ is the floor, not the ceiling.** It still pre‑registers `1..WCBQ` at boot (useful so a
  fresh board isn't peerless before the first advert), and a live `?WCBQ` change reconciles
  registrations without a reboot. Run WCBQ=1 for a purely learned mesh.
- All ETM machinery (offline sweep, broadcast expected‑ACK set, retries, stats, load test) runs
  off the membership set. In‑flight messages evaluate against their own send‑time ACK snapshot,
  so membership changes can't race a pending broadcast. A learned peer is not counted against
  broadcast completion until it has ACKed at least once (protects mixed fleets with pre‑WDP
  firmware). Any ACK counts, including one that arrives after the configured boards' ACKs
  already resolved the broadcast: that is the usual order for an unproven peer, which the
  broadcast does not wait for (`etmProcessAck`, tracker #96).

This all works because WCB MAC addresses are **derived, not learned**: every board and client
forces its radio MAC to `02:<oct2>:<oct3>:00:00:<id>`. Knowing a board's number is knowing its
address, so "add a peer" is a pure local `esp_now_add_peer` — no handshake needed.

---

## 7. Commands + Wizard integration

| Command | Effect |
|---|---|
| `?WDP` / `?WDP,LIST` | human‑readable neighbor list |
| `?WDP,<n>` / `?WDP,DETAIL,<n>` | one neighbor in detail |
| `?WDP,STATUS` | `[WDP:en,autojoin,proto,neighbors,peers]` one‑liner |
| `?WDP,DUMP` | machine‑readable dump for the Wizard (below) |
| `?WDP,DA` | this board's serial‑attached (WDP‑DA) devices per port, incl. ones heard once |
| `?WDP,DA,FORGET,S<n>[,<type>]` | forget one device on a port (type as listed, any case), or all of the port's (RAM + NVS; neighbors drop it on the list's re‑send) |
| `?WDP,DA,CLEAR` | forget every serial‑attached device on this board |
| `?WDP,POLL` | advertise now + broadcast a SOLICIT so every board re‑advertises (fast convergence; skips the 60 s wait) |
| `?WDP,ON` / `?WDP,OFF` | enable/disable WDP (persisted; default ON) |
| `?WDP,AUTOJOIN[,ON\|,OFF]` | auto‑join learned peers (persisted; default ON) |
| `?WDP,ADD,<id>` | manually add a learned peer (same as hearing it) |
| `?WDP,FORGET,<id>` | drop one learned peer (RAM + ESP‑NOW + NVS) |
| `?WDP,CLEAR` | drop all learned peers + wipe the neighbor table |
| `?PEERSLIVE` | read‑only: live membership count (also emitted in config pulls) |

**DUMP format** (one line per neighbor, `PEER`: 0 = not a member, 1 = WCBQ floor, 2 = learned,
3 = self, 4 = temporary):

```
[WDP:N=..,CLIENT=..,ALIAS=..,HW=..,HWREV=..,FW=..,CAP=....,CTRL=..,CAPTAGS=..,MAESTRO=..,AGE=..,SEEN=..,PEER=..]
[WDPIF:N=..,S=<port>,DEV=<label>]          ← one per labeled/detected port
[WDPDA:N=..,S=<port>,TYPE=..,FW=..,HW=..,CAPS=<tags>,SEEN=<0|1>,AGE=<s|->]
                                           ← one per saved WDP-DA device on board N's port, any board,
                                             first-heard order; SEEN=1 = heard in the last 90 s; AGE =
                                             s since heard (this board only, "-" = not since boot or
                                             a neighbor's); "" = not sent, CAPS space-separated
[WDPX:N=..,MB=<id@baud.…>,WL=<id@baud.…>]  ← per board hosting Maestro/WLED: the per-device baud the
                                             main line omits, plus the full WLED list (`-` = none)
[WDPSEQ:N=..,HASH=<8 hex>]                 ← stored-sequence fingerprint (see SEQUENCE_INVENTORY.md)
[WDPCH:N=..,CH=..,RANK=..,PIN=<0|1>,SYNC=<0|1>,CC=..]
                                           ← channel sync (TLV 0x14), self and every device that sent it
                                             (see CHANNEL_SYNC.md §2)
[WDPPWM:N=<src>,DST=<dst>,S=<port>]         ← a remote-PWM drive edge: board <src> drives WCB <dst>'s S<port>
[WDPCFG:EN=..,AUTOJOIN=..,PEERS=..]
[WDP:END,count=..]
```

The self row is emitted first, flagged `PEER=3`; its `CAPTAGS` are the board's own (§3). `WDPDA`/`WDPX`/`WDPSEQ`/`WDPCH`/`WDPPWM` are separate
lines (not new fields on `[WDP:...]`) so older Wizards ignore them instead of failing to parse the record; only
edges *touching the queried board* are reconstructable from one dump (a board keeps just the
`PWMTARGET` entries that name itself), so the full graph is assembled across per‑board pulls.

**Wizard:** the *WDP Mesh* panel renders the dump — every neighbor with kind/platform/fw/caps/
Maestros (with baud)/remote WLED/remote‑PWM wiring/port devices/membership, plus an auto‑join
toggle, per‑row Forget for learned peers, and Clear‑learned. Under each port it lists the
serial‑attached devices from `[WDPDA:…]` (dimmed when not heard), each with a ✕ that forgets it on
its own board — directly, or relayed through `MGMT,FRAG` for another board. The General section shows a
read‑only "mesh: N live peers" badge next to WCB Quantity (from `PEERSLIVE` in the config pull).

---

## 8. Security

Everything WDP does sits behind the inbound gates, in order:

1. **MAC‑group check** — source octets 2/3 must match this installation (all packet types).
2. **Password** — the ETM struct password must match.
3. **Sender validity** — id in range, not self.
4. **Sender‑MAC binding** — the claimed sender id must equal the source MAC's last octet
   (possible because all MACs are derived). A rogue in‑group node can no longer claim another
   board's id to fake an ACK, flip online state, spoof a controller advert, or trigger auto‑join.
   The `WCB_Client` library (≥1.9.0) enforces the same rule.

Auto‑join additionally requires **two** adverts before acting, so a single stray packet can't
inject a peer, and a learned peer only carries *membership* — an advert can never supply a MAC or
redirect traffic (addresses are always derived locally).

Like CDP, adverts are cleartext identity/capability broadcasts — acceptable for a hobby mesh,
noted here for completeness.

---

## 9. Auto‑configuration (shipped behaviors)

On **first learn** of a client device whose DEVTYPE is a controller (`NaviCore`, `Sabé`/`Sabe`):

1. If no controller peer is configured (`specialPeerEnabled` false), enable it pointed at the
   sender — same effect as `?CONTROLLER,ON,<id>`, registered live, no reboot. A manually pinned
   controller is never overridden.
2. If this board has a physically attached Maestro (and isn't the Kyber‑local host), flip
   Maestro‑remote on so the controller can drive it over the mesh.

On **every advert** from a confirmed peer whose `PWMTARGET` TLV (§3) names this board as a
remote **PWM output** target: if that port isn't already a PWM output and isn't reserved
(`canUsePWMOnPort`: a local Kyber's own port, a Maestro‑remote board's S1, or a device or
local‑Maestro port), reserve/configure it live — pin set + persisted to NVS, no reboot. Receiver-side
(the target owns its own config), so a board that was powered off when the mapping was created
still self-configures the instant it hears the advert. Idempotent and **self-healing**: the
auto-configured port is tagged (persisted) with its driving board, and when that board's *fresh*
advert stops naming the port (the mapping was deleted) the receiver clears its stale output
config itself — dropping the port from the list + NVS and re-enabling that port's broadcasts — so
a deletion made while the receiver was offline no longer strands the port forever waiting on a
`;MAP,PWM,CLEAR,OUT` push it may have missed. As with the manual clear (which reboots), the pin is
fully returned to plain serial on the next reboot; the self-heal deliberately does **not** force
one — a board shouldn't reboot itself because a *peer* dropped a mapping. Only WDP-tagged ports
self-heal; a manually configured PWM output is never auto-removed. The other hardware port of a
Kyber‑local board is not reserved, so an advert configures it like any port. A refused port is
skipped silently and retried on every advert, so a peer mapping that still names a port the Kyber
has just moved off re-claims it at that peer's next advert (the ~60 s backstop at the latest).

On **every** `;H` / `;A` / `;D` trigger, **single‑owner capability routing** (`routeStoredOrCap` →
`wdpCapOwner`) resolves the command to exactly one host: a persisted/pinned host if it is set and
online, otherwise the lowest‑numbered **online** board advertising the capability (HCR / MP3 /
DFPlayer), so
a broadcast can't fire the trigger N times. A pinned host that is *offline* fails over to live
election instead of black‑holing. WLED and Maestro are **id‑addressed** (`;L<id>` / `;M<id>` route
per‑id to the board that advertised that id), so they need no single‑owner election.

On **first learn** of a peer‑hosted Maestro or WLED, its `id → board @ baud` is auto‑added as a
remote proxy (`maestroAutoAddRemote` / `wledAutoAddRemote`) from the `MAESTRO_CFG` / `WLED_CFG`
TLVs — first‑host‑wins, persisted. No port field is needed in the TLV: remote Kyber bytes are
broadcast and the target board owns its own port. A **Kyber‑local** host additionally folds a
newly‑learned remote Maestro into its live `kyberTargets` (add‑only), so it forwards to the
just‑discovered board with no manual `?KYBER,LOCAL` re‑issue.

Plus the membership auto‑join of §6.

---

## 10. Future work (designed, not built)

*(Single‑owner capability routing (HCR/MP3), Maestro/WLED `id → board` auto‑config, and
temporary peers — once listed here — have shipped; see §9 / §6. The temporary idea
generalized the old "management‑peer 19" sketch into a per‑device `FLAGS`/TEMPORARY advert bit,
so any device can opt in regardless of id.)*

- **Generic capability addressing** — a syntax to address any command to a *capability*
  (`"whoever has X"`). Today only the ID‑less HCR/MP3 triggers auto‑resolve to a single owner;
  there is no general `;@<cap>` addressing form, and the Wizard has no surface to view or pin
  which board currently owns a capability.
- Draft TLVs / ideas not shipped: ROLE (`0x02`) and HEALTH (`0x08`) TLVs, and descriptive‑table
  persistence (deliberately a non‑goal — §4).

---

## 11. Pointers into the code

- Firmware: `Code/WCB/WCB_WDP.cpp` / `.h` (advertise, decode, neighbor table, WDP‑DA, commands),
  `Code/WCB/WCB.ino` (carrier structs, receive gates + queue, membership arrays,
  `addActivePeer`/`removeActivePeer`, `learned_peers` NVS, `?PEERSLIVE`). WDP‑DA:
  `wdpDaHandleLine` (announce → record), `wdpDaTick` (quiet / heard‑once drop, NVS save),
  `wdpDaBuildFrame` / `wdpDaOnFrameReceived` (the device‑list frames), `wdpDaCommand` (forget).
  The serial task and `loop()` share the table under `wdpDaLock()` — a scheduler suspend, because
  both run on core 1 and a critical section would hold off the soft‑serial RX ISR.
- Client library: `WCBClient` repo, `src/WCB_Client.{h,cpp}` — `setIdentity`, `onNeighbor`,
  `getNeighbor`, `neighborCount`, `setAutoJoin`, `forgetPeer`, `clearLearnedPeers`;
  `examples/NeighborDiscovery`.
- Wizard: `Wizard/app.js` (`parseWdpDump`, `renderWdpMesh`, mesh actions), `Wizard/parser.js`
  (`PEERSLIVE`).
- Serial device announce: [`WDP_DEVICE_ANNOUNCE.md`](WDP_DEVICE_ANNOUNCE.md).
- Stored-sequence inventory (the `SEQHASH` TLV and the pull it triggers):
  [`SEQUENCE_INVENTORY.md`](SEQUENCE_INVENTORY.md).
- Channel sync (the `CHAN` TLV, and MOVE / PROBE / PROBE_REPLY on ETM types 25-27): [`CHANNEL_SYNC.md`](CHANNEL_SYNC.md).

---

## 12. Revision log

| Date | Change | Commit |
|---|---|---|
| 2026-10-23 | **The ESP32-S3 sends `mgmt.rx24` alone** (11 bytes, not 22): `mgmt.rx<N>` now also means the board forwards N as a relay, as every build does what it takes, so `mgmt.fwd` is sent only where it would say more. The Wizard reads a relay's forwarding from either tag. 164 of 200 bytes at most before the labels on the S3. | — |
| 2026-10-23 | **A WCB advertises its own CAPTAGS (`0x0D`)**, which until now only clients sent: `mgmt.fwd24` (it forwards a 24-chunk push session as a relay; every build) and, on the ESP32-S3, `mgmt.rx24` (it reassembles one as a target), from the firmware's `MGMT_FWD_MAX_CHUNKS` / `MGMT_RX_MAX_CHUNKS` (`wcbOwnCapTags`, a literal: no RAM). After CHAN, before the labels: 12 / 22 bytes, 175 of 200 at most before the labels. Also in the board's own `?WDP,DUMP` row and, for a WCB neighbour, `?WDP,<n>`'s `Tags` line. The Wizard reads them in place of a firmware build date to decide whether one long `?SEQ,SAVE` may go as one long relay session (Greg: a capability flag, not a date; [`MGMT_RELAY.md`](MGMT_RELAY.md) §10). No receiver changes: WCBs and `WCB_Client` 1.8.0+ already decode CAPTAGS from any sender (only DEVTYPE marks a client), WcbMgmt dumps print it, older code skips it by length. Host test: `tests/wdp_wire_test.cpp` `test_own_captags`. | — |
| 2026-10-24 | **A classic ESP32 says `mgmt.rx24` too**: it takes a 24-chunk push session as a target since a `?SEQ,SAVE` stopped costing ~7× its length in heap ([SEQUENCE_INVENTORY.md](SEQUENCE_INVENTORY.md) §3b), so both chips send the same tag. | — |
| 2026-10-21 | **A boot SOLICIT with channel sync on**, after the first boot advert: every neighbor re-advertises (jittered), so channel sync has their CHAN facts long before its 40 s boot grace ends - without them every key is derived, SYNC off, and each board took itself for its group's leader. | — |
| 2026-10-21 | Added TLV `0x14` **CHAN** — channel sync's channel, rank, PINNED/SYNC flags and region, in every advert ahead of the port labels, so in the change hash: associating, moving or `?CHSYNC,OFF` re-advertises within 500 ms. Decoded into `WdpNeighbor::hasChan` / `::chan` (`wdpNeighborGet` for channel sync); new `[WDPCH:...]` dump record, self first; `?WDP,<n>` shows it. Older peers skip it by length. Host test: `tests/wdp_wire_test.cpp` `test_chan`. See [`CHANNEL_SYNC.md`](CHANNEL_SYNC.md). | — |
| 2026-09-28 | **A learned peer's late ACK promotes it.** `etmProcessAck` promoted a learned peer only for an ACK that matched a still-pending entry, so one that was only ever broadcast to, whose ACK usually lands after the configured boards resolved the entry, was never counted or retried (tracker #96). | `cc231ba` |
| 2026-09-27 | **The advert stagger uses the board's own number.** `setup()` loaded `WCB_Number` after `wdpBegin()`, so the backstop phase was computed from the default 1 and every board advertised in WCB1's slot, in lockstep when powered together. `WCB_Number` now loads first; the same move fixes saved PWM outputs to W1 reloading as local ports (WCB coverage re-scan #1, #16). | `cc2a8a9` |
| 2026-09-23 | **PWMTARGET auto-config can claim the free hardware port of a Kyber‑local board.** `canUsePWMOnPort` now reserves only the port a Kyber mode owns (the Kyber's own port; S1 under Maestro REMOTE — `kyberModeReservesPort`, WCB_Storage.cpp), so the other hardware port takes an auto-configured PWM output like any port; before, it was refused along with the Kyber port (tracker #73 D4, HIL `kyber.local_free_port_takes_pwm`). Nothing changes on the wire. | `95dd811` |
| 2026-09-23 | **WDP‑DA devices are persistent, advertised to every neighbor, and forgettable** (issue #19 follow‑up). A device is confirmed by its second announce (heard once = RAM only, dropped after 90 s: a record kept for good must not come from one collision‑garbled line); a confirmed one is saved to NVS `wdp_da`, reloaded at boot as "not heard since boot", and kept when it goes quiet — still listed (`SEEN=0`) and still naming its port. It leaves only through the new `?WDP,DA,FORGET,S<n>[,<type>]` / `?WDP,DA,CLEAR` (and a Wizard ✕); a full port no longer evicts a saved device, it refuses the newcomer. The whole list goes to every neighbor as **`PACKET_TYPE_WDP_DA` (17)** device‑list frames — a new type because old firmware and `WCB_Client` drop unknown ETM types, while on type 12 an old board would read it as an empty advert — assembled all‑or‑nothing per list hash into a 32‑record pool; `?WDP,<n>` and every board's `?WDP,DUMP` now list every board's devices. `[WDPDA:…]` gained `SEEN=` and `AGE=-`. Host test covers the frame codec and assembly. | `ef4381d` |
| 2026-09-22 | **WDP‑DA keeps one record per port *and type*, up to 4 per port** (issue #19). One record per port meant boards chained on one port overwrote each other: `?WDP,DA` showed whoever announced last, and an unlabeled port's PORTLABEL flipped on every announce (~every 14 s for two boards), each flip costing an advert plus a re‑send. The label now comes from the port's first‑heard live record, so it holds still; a full port replaces the record heard from least recently. New self‑only `[WDPDA:…]` dump record with each device's type/fw/hw/caps/age. Announces must now be one whole line (end in `}`, no second `@WDP`) so a collision‑garbled line can't leave a phantom record. Also fixed in passing: TTL expiry compared ages unsigned, so a refresh landing just after `wdpDaTick` read `millis()` expired a device that had just announced. Nothing changes on the wire. The DUMP block above also gained the missing `WDPSEQ` line and `WDPCFG`'s `EN=`. | `95dd811` |
| 2026-08-19 | **A structural TLV is not forward-compatible by skipping.** `WCB_Client` predated `0x11` SOLICIT and decoded one as an empty advert, so every `?WDP,POLL` / "Poll mesh" blanked the sending board’s alias, port labels, capability flags, Maestro ids and seqHash in the client’s roster until that board’s next real advert (up to 60 s). Added the same solicit-first guard the firmware has, plus the missing other half — the client now **answers** a solicit, arming a jittered advert from `_wdpTick()` rather than sending inline (`_handleWdpAdvert` runs on the WiFi-task receive callback). `WCB_Client` 1.15.1. | `8455484` |
| 2026-08-17 | **SEQHASH now covers stored VALUES, not just `key_list`.** A keys-only hash never moved when a sequence was edited in place, so every peer kept a stale copy while believing it current — the exact failure the fingerprint exists to prevent. Cached in RAM and invalidated at each write path, because the WDP dirty-check rebuilds the advert twice a second and hashing values uncached would mean N NVS reads at 2 Hz. Mixed fleets are fine: the contract is only "if it changes, re-pull", so an older board simply doesn't signal value edits. | `80f44d9` |
| 2026-08-17 | Added TLV `0x13` **SEQHASH** — 4-byte stored-sequence inventory fingerprint, advertised before PORTLABEL so it survives a full payload. Names themselves are **not** advertised (~16 B each would evict the port labels from the fixed 200 B payload); they are pulled on demand — see [`SEQUENCE_INVENTORY.md`](SEQUENCE_INVENTORY.md). Decoder + `WdpNeighbor::seqHash` in firmware and `WCB_Client`; new `[WDPSEQ:N=,HASH=]` record in `?WDP,DUMP`; round-trip and absence-semantics coverage in `tests/wdp_wire_test.cpp`. | `bbd6bdf` |
