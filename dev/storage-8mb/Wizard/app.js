// ════════════════════════════════════════════════════════════════
//  WCB Config Tool — app.js
//  WebSerial logic, BoardConnection class, UI handlers,
//  file import/export, command builder integration
// ════════════════════════════════════════════════════════════════
 
const BAUD_RATES = [110,300,600,1200,2400,9600,14400,19200,38400,57600,115200,128000,256000];

// Detect host OS — used to apply Windows-specific Web Serial workarounds.
// userAgentData.platform is preferred (returns "Windows", "macOS", "Linux");
// fall back to the legacy userAgent string which is always available.
const _isWindows = (() => {
  try {
    const p = navigator.userAgentData?.platform ?? '';
    if (p) return p.toLowerCase().includes('win');
  } catch (_) {}
  return /windows/i.test(navigator.userAgent ?? '');
})();

// Detect macOS — HW 3.2 (ESP32-S3) flashing guidance differs on a Mac because
// the CP2102 UART port's DTR/RTS auto-reset is unreliable there (must flash via
// the native USB-Serial/JTAG port instead). iPadOS/iOS report "Mac" too, but
// they have no Web Serial so the distinction is moot.
const _isMac = (() => {
  try {
    const p = navigator.userAgentData?.platform ?? '';
    if (p) return p.toLowerCase().includes('mac');
  } catch (_) {}
  return /mac/i.test(navigator.userAgent ?? '');
})();

// HW_VERSION_MAP is defined in parser.js — use WCBParser.HW_VERSION_MAP

// Monotonically increasing counter for generating unique DOM row IDs.
// Date.now() is NOT safe here — rows created in the same millisecond get
// identical IDs, causing document.getElementById() to target the wrong element.
let _rowIdCounter = 0;

// ─── App State ────────────────────────────────────────────────────
let appMode        = 'simple';  // 'simple' | 'advanced'
let systemConfig   = null;
let boardConnections = {};      // { boardIndex: BoardConnection }
let boardConfigs     = {};      // { boardIndex: BoardConfig } — current UI state
let boardBaselines   = {};      // { boardIndex: BoardConfig } — last pulled from board
let boardBootChars   = {};      // { boardIndex: {funcChar,delimiter,cmdChar,over} } — the characters a board was
                                //   seen to switch to outside a pull: its boot banner, or a push's character switch
                                //   (boardGo); `over` is the baseline then held. Read through _liveChar.
let boardSeqStore    = {};      // { boardIndex: {bytes,count} } — the sequence store a board said it runs (?version's
                                //   "Sequence store:", its boot [SEQ] line, ?NVS); bytes 0 on its NVS fallback, count 0
                                //   for no count cap. Read by seqStoreLimit. A board behind a relay never says.
let boardFlashMode          = {};   // { boardIndex: 'configure'|'update'|'flash'|'factory' }
const _boardFlashing        = {};   // { boardIndex: true } — set while esptool flash is in progress
let boardAutoPushAfterFlash = {};   // always true — kept for compatibility, always auto-push after flash/erase
let postFlashGeneralSnapshot = {};  // { boardIndex: generalSnapshot } — saved before flash, restored on next push

// ─── Connect Modal State ───────────────────────────────────────────
let _connectModalSlot    = null;  // which board slot the modal is open for
let _detectingInModal    = null;  // board slot currently running auto-detect inside the modal
const _detecting = {};            // { [n]: true/false } — auto-detect active per slot

// ─── Remote Management State ───────────────────────────────────────
let remoteRelayForBoard = {};     // { boardSlot: relaySlot } — set when board is reached via relay
const _etmCallbacks = {};         // { relaySlot: callback } — one ETM listener per relay board
const _pullingBoards = new Set(); // boards with an active remoteBoardPull in flight — dedup guard
// boardConfigs / boardConnections / boardBaselines are keyed by UI SLOT, which is NOT the same as
// a board WCB NUMBER — first-time auto-connect assigns slots by USB enumeration order, so a board
// numbered 2 can land in slot 1. Indexing a slot map with a WCB number therefore reads (or writes)
// a DIFFERENT board. Resolve properly; falls back to the number only when no slot claims it.
function _slotForWcbNumber(wcbNum) {
  if (!wcbNum) return null;
  const hit = Object.keys(boardConfigs).find(k => boardConfigs[k]?.wcbNumber === wcbNum);
  return hit !== undefined ? Number(hit) : (boardConfigs[wcbNum] ? Number(wcbNum) : null);
}
// Last push outcome per SLOT, written by boardGo on every exit path. boardGo cannot report
// failure through its return value — that slot is taken by _needsReboot, which boardGoAll's
// relay-reboot staging consumes — and it never throws (its own catch swallows). Without this
// map the wizard could not tell "pushed and ACKed" from "aborted before sending a byte", and
// reported a green "Done" for both. { ok, aborted, reason }.
const boardPushOutcome = {};
// The character board n speaks NOW, for a command sent to it at once rather than in a push: an editor's save or
// remove, a toggle, Identify, the mesh poll, a relay hop, a relay's reboot. Never boardConfigs[n]:
// onGeneralCmdCharChange is wired oninput and rewrites the characters in EVERY boardConfigs entry the instant the
// user types one, before any push, while each board still speaks the old ones (W-13). A line the board does not
// recognise is broadcast as text to its serial ports and over the mesh (WCB.ino handleSingleCommand, step 3) - a
// relay that does not recognise `?MGMT,` sprays the config it was asked to forward.
// A push needs none of this: boardGo switches the board's characters first (_pushCharPlan), behind its live ones.
// The source is what the board was last seen to speak: a switch seen since its baseline was stored (boardBootChars,
// recorded with the baseline it was seen over: a boot banner, or a push's character switch, which the verify pull
// replaces only after a reboot and a reconnect), else its baseline (what it last reported), else its boot banner,
// else the factory default.
function _liveChar(n, field, dflt) {
  const seen = boardBootChars[n];
  if (seen?.[field] && seen.over === boardBaselines[n]) return seen[field];
  return boardBaselines[n]?.[field] || seen?.[field] || dflt;
}
function _liveFuncChar(n) { return _liveChar(n, 'funcChar', '?'); }
function _liveCmdChar(n)  { return _liveChar(n, 'cmdChar', ';'); }
// The relay hops' name for it: a relay is a board like any other.
function _relayFuncChar(relayN) { return _liveFuncChar(relayN); }
const _pushingBoards = new Set(); // boards with an active boardGo push in flight. The mesh
                                  // discovery poll must not inject ?WDP,DUMP into that stream:
                                  // a dump line can satisfy a pending read and fake an ACK for
                                  // a config command that was actually dropped.
const _otaInProgress = new Set(); // boards (slots) with an OTA in flight (wireless relay OR direct
                                  // USB) — so the ETM listener + mesh-discovery tick don't fire
                                  // pulls that fight the OTA stream
const _suppressedEtmEdges = new Set(); // remote boards whose ETM online/offline edge was swallowed
                                       // during an OTA — replayed once the last OTA finishes so a
                                       // board that rebooted mid-transfer still gets reconciled
// 179, NOT 180. The relay copies a FRAG payload with strncpy(pkt.payload, …, sizeof-1) into
// char payload[180] — see Code/WCB/WCB.ino:2617 — so only 179 data chars survive the hop. At 180
// the last character of every full chunk was silently dropped, corrupting whichever command
// straddled the boundary while the push still reported success. WCBClient has always had this
// right: WCB_MGMT_CHUNK_LEN 179, "payload[180] minus NUL (firmware strncpy)".
// Do NOT "fix" this by widening payload[180] — the 226-byte espnow_struct_mgmt size is
// load-bearing for the firmware's size-first receive router (WCB.ino:804-808).
const MGMT_CHUNK_SIZE  = 179;   // max payload chars per ESP-NOW packet (firmware carries 179)
const MGMT_MAX_CHUNKS  = 16;    // must match MGMT_MAX_CHUNKS in Code/WCB/WCB.ino:837 — the target
                                // reassembles into chunks[16][181] and tracks arrival in a
                                // uint16_t bitmask, so a 17th chunk has nowhere to land
const MGMT_CHUNK_DELAY = 250;   // ms between chunks — gives relay time to forward
// The longest command the relay takes as ONE chunk, in bytes, for its ETM shortcut (WCB.ino handleMgmtForward): 198
// characters, but 186 when the relay runs ?ETM,CHKSM (ETM_MAX_CMD_WITH_CRC - 1), which the Wizard cannot see. Over
// 186 a single command goes as a session of 179-byte chunks, which any relay takes.
const MGMT_SINGLE_MAX  = 186;

// ─── General Settings Baseline ────────────────────────────────────
let generalBaseline = null;     // { sourceBoard: n|'file', fields: {...} } — source of truth
let generalSettingsDirty = false; // true when general settings have been changed but not yet pushed

// ─── UI Version ───────────────────────────────────────────────────
// Auto-updated by the pre-commit git hook whenever any Wizard/ file is committed.
// Format: DD.HH:MM.R.MON.YYYY (Eastern time) — compare footer on local vs hosted to spot stale copies.
const UI_VERSION = '30.13:44.R.DEC.2026';

// ─── Wizard / Firmware Version ────────────────────────────────────
let _wizardOpen      = false;        // suppress mismatch modals while wizard is open
let _wizardSessionId = 0;            // incremented on each openWizard(); guards stale close timers
let _wizAdvanceTimer = null;         // pending auto-advance timer (cancelable; one at a time)

// Cancel any pending card auto-advance (called by manual nav so a stale timer
// can't fire wizardNext() against the wrong step).
function wizardCancelAutoAdvance() {
  if (_wizAdvanceTimer) { clearTimeout(_wizAdvanceTimer); _wizAdvanceTimer = null; }
}
let latestFirmwareVersion = null;    // e.g. 'v6.0' — fetched from GitHub on load

// ─── Init ─────────────────────────────────────────────────────────
function runWizardInit() {
  // Each step runs in isolation: a throw in one init step (e.g. a browser-compat
  // or layout read that fails in some environment) must NOT abort the rest. The
  // chain used to run bare, so one early throw silently skipped everything after
  // it — including initTerminalResize(), which left the terminal un-resizable.
  const safe = (fn, name) => { try { fn(); } catch (e) { console.error(`[init] ${name} failed:`, e); } };
  safe(checkBrowserCompat,         'checkBrowserCompat');
  safe(loadThemePreference,        'loadThemePreference');
  safe(initSystemConfig,           'initSystemConfig');
  safe(initChanSyncFields,         'initChanSyncFields');
  safe(loadModePreference,         'loadModePreference');
  safe(initDeviceCombobox,         'initDeviceCombobox');
  safe(initTerminalResize,         'initTerminalResize');
  safe(showSplash,                 'showSplash');
  safe(fetchLatestFirmwareVersion, 'fetchLatestFirmwareVersion');  // silent, best-effort
  const footerVer = document.getElementById('footer-ui-version');
  if (footerVer) footerVer.textContent = UI_VERSION;
}
// Run now if the DOM is already parsed (script is at end of body), else wait.
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', runWizardInit);
} else {
  runWizardInit();
}

// ─── Firmware Version (fetched from GitHub) ───────────────────────
// Why the last check could not reach GitHub's listing (an error ghExplain() in
// flasher.js can read), or null. The check at load stays silent; the manual
// "check for updates" button explains it.
let _fwCheckFailure = null;
async function fetchLatestFirmwareVersion() {
  _fwCheckFailure = null;
  try {
    // Read the latest published bin from the SAME branch the flasher pulls from
    // (getFirmwareBranch from flasher.js — derived from the URL: a
    // /dev/<branch>/Wizard preview tracks that branch, prod/localhost track
    // 'main'). This keeps the "update available" indicator honest — it compares
    // each board against the firmware this Wizard would actually flash.
    const branch = (typeof getFirmwareBranch === 'function') ? getFirmwareBranch() : 'main';
    const owner  = (typeof GITHUB_OWNER    === 'string') ? GITHUB_OWNER    : 'greghulette';
    const repo   = (typeof GITHUB_REPO     === 'string') ? GITHUB_REPO     : 'Wireless_Communication_Board-WCB';
    const path   = (typeof GITHUB_BIN_PATH === 'string') ? GITHUB_BIN_PATH : 'Code/bin';
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${branch}`;
    let r;
    try {
      r = (typeof ghFetch === 'function') ? await ghFetch(url, 'the firmware list') : await fetch(url);
    } catch (e) { _fwCheckFailure = e; return false; }
    if (!r.ok) {
      _fwCheckFailure = (typeof ghHttpError === 'function')
        ? await ghHttpError(r, `GitHub API: HTTP ${r.status}`) : new Error(`GitHub API: HTTP ${r.status}`);
      return false;
    }
    const files = await r.json();
    const appFile = files.find(f => f.type === 'file' && f.name.endsWith('_ESP32.bin'));
    if (!appFile) return;
    const m = appFile.name.match(/WCB_([\d.]+_\d{6}R[A-Z]{3}\d{4})_/);
    if (!m) return;
    latestFirmwareVersion = `v${m[1]}`;
    // Re-evaluate version display for any boards that already have a version from the board
    for (let n = 1; n <= WCB_MAX; n++) {
      if (boardConfigs[n]?.fwVersion) updateBoardSwVersionDisplay(n);
    }
    return true;   // reached GitHub + parsed a version
  } catch (_) { /* offline or rate-limited — ignore */ }
  return false;
}

// ─── Manual "check for updates" (firmware) ────────────────────────
// Re-runs the GitHub firmware-version fetch on demand (no page reload); the per-board
// version boxes then re-render (✓ up to date / ↑ update available / dev). THROTTLED so
// rapid clicks can't hammer GitHub's unauthenticated API rate limit — one real check per
// FW_CHECK_THROTTLE_MS, and EVERY check button is disabled during that cooldown so it
// doesn't matter which board's icon is pressed.
let _fwCheckLastMs = 0;
const FW_CHECK_THROTTLE_MS = 5000;   // min gap between GitHub checks (~a few seconds)

async function boardCheckFwUpdate(n) {
  const remaining = FW_CHECK_THROTTLE_MS - (Date.now() - _fwCheckLastMs);
  if (remaining > 0) {
    showToast(`Please wait ${Math.ceil(remaining / 1000)}s between update checks`, 'info', 2000);
    return;
  }
  _fwCheckLastMs = Date.now();

  const allBtns = Array.from(document.querySelectorAll('[id$="-btn-check-fw"]'));
  const btn     = document.getElementById(`b${n}-btn-check-fw`);
  allBtns.forEach(b => { b.disabled = true; });
  if (btn) btn.textContent = '…';

  try {
    const ok = await fetchLatestFirmwareVersion();
    if (ok && latestFirmwareVersion) showToast(`Latest firmware on GitHub: ${latestFirmwareVersion}`, 'success', 3500);
    else {
      // Say WHY when it is GitHub's doing (down, throttled, out of reach) — see
      // ghExplain in flasher.js; the technical detail goes to the terminal.
      const fail = _fwCheckFailure;
      const why = (fail && typeof ghExplain === 'function') ? await ghExplain(fail) : null;
      if (fail) termLog(n, `Firmware check failed: ${fail.message}`, 'sys');
      if (why) showToast(why, 'warning', 15000);
      else showToast('Could not reach GitHub (offline or rate-limited) — try again shortly', 'warning', 3500);
    }
  } finally {
    if (btn) btn.textContent = '↻';
    // Keep the buttons disabled for the full cooldown (belt-and-suspenders with the
    // _fwCheckLastMs guard) so the rate limit is respected even on rapid clicks.
    setTimeout(() => allBtns.forEach(b => { b.disabled = false; }), FW_CHECK_THROTTLE_MS);
  }
}

// Parse the build timestamp embedded in a WCB version string.
// Format: "6.0_DDHHMM R MMMYYYY"  e.g. "6.0_031250RMAR2026" → March 3 2026 12:50
// Returns a Date for comparison, or null if the format is unrecognised.
function parseWCBVersion(ver) {
  const s = ver.startsWith('v') ? ver.slice(1) : ver;
  const m = s.match(/^[\d.]+_(\d{2})(\d{2})(\d{2})R([A-Z]{3})(\d{4})$/);
  if (!m) return null;
  const [, dd, hh, mm, mon, yyyy] = m;
  const MONTHS = { JAN:0, FEB:1, MAR:2, APR:3, MAY:4, JUN:5, JUL:6, AUG:7, SEP:8, OCT:9, NOV:10, DEC:11 };
  const month = MONTHS[mon];
  if (month === undefined) return null;
  return new Date(parseInt(yyyy), month, parseInt(dd), parseInt(hh), parseInt(mm));
}

// Shows the board's installed version and compares it against the latest GitHub version.
// Green  ✓      = up to date (or GitHub unavailable)
// Cyan   (dev)  = board is AHEAD of GitHub (local dev build)
// Yellow ↑      = board is BEHIND GitHub (update available) — also shows Update FW button
function updateBoardSwVersionDisplay(n) {
  updateSeqBytes(n);   // the store's cap depends on the firmware (seqStoreLimit)
  const el        = document.getElementById(`b${n}-sw-version`);
  const updateBtn = document.getElementById(`b${n}-btn-update-fw`);
  if (!el) return;

  const _setUpdateBtn = (show) => { if (updateBtn) updateBtn.style.display = show ? '' : 'none'; };

  const boardVer = boardConfigs[n]?.fwVersion;
  if (!boardVer) {
    el.textContent = '—';
    el.style.color = 'var(--text3)';
    el.title = '';
    _setUpdateBtn(false);
    return;
  }
  const display = boardVer.startsWith('v') ? boardVer : `v${boardVer}`;
  const latest  = latestFirmwareVersion;   // e.g. 'v6.0_031250RMAR2026', or null if offline

  if (!latest || display === latest) {
    el.textContent = `${display} ✓`;
    el.style.color  = 'var(--green)';
    el.title = latest ? 'Up to date' : 'Installed on board (GitHub version unavailable)';
    _setUpdateBtn(false);
    return;
  }

  // Versions differ — parse timestamps to determine direction
  const boardDate  = parseWCBVersion(display);
  const latestDate = parseWCBVersion(latest);

  if (boardDate && latestDate) {
    if (boardDate > latestDate) {
      // Board is ahead of GitHub — local dev build
      el.textContent = `${display} (dev)`;
      el.style.color  = 'var(--accent)';
      el.title = `Dev build — ahead of GitHub (GitHub: ${latest})`;
      _setUpdateBtn(false);
    } else {
      // Board is behind GitHub — update available
      el.textContent = `${display} ↑`;
      el.style.color  = 'var(--yellow)';
      el.title = `Update available: ${latest}`;
      _setUpdateBtn(true);
    }
  } else {
    // Timestamps unrecognisable — flag the mismatch without assuming direction
    el.textContent = `${display} ≠`;
    el.style.color  = 'var(--yellow)';
    el.title = `Version differs from GitHub (${latest})`;
    _setUpdateBtn(true);
  }
}

function setBoardSwVersion(n, ver, installed = false) {
  const el = document.getElementById(`b${n}-sw-version`);
  if (!el) return;
  el.textContent = installed ? `${ver} ✓` : ver;
  el.style.color = installed ? 'var(--green)' : 'var(--text3)';
}

function checkBrowserCompat() {
  if (!('serial' in navigator)) {
    document.getElementById('browser-warning').classList.remove('hidden');
  }
}

// ─── Splash ───────────────────────────────────────────────────────
function showSplash() {
  document.getElementById('splash-overlay').classList.add('open');
}

function splashGoWizard() {
  document.getElementById('splash-overlay').classList.remove('open');
  openWizard();
}

function splashGoConfig() {
  document.getElementById('splash-overlay').classList.remove('open');
}

function loadModePreference() {
  const saved = localStorage.getItem('wcb-mode') || 'simple';
  setMode(saved, true);
  warnStaleFwBranchOverride();
}

// The firmware branch is normally derived from the URL (see flasher.js
// getFirmwareBranch). A localStorage 'wcb_fw_branch' override still wins on
// non-preview URLs — deliberately, as a console-only escape hatch — but the OLD
// Firmware Source selector UI also wrote this key, and its warning banner is
// gone. Without this check, a leftover selection from that UI would silently
// keep redirecting production flashes to a dev branch forever.
//
// Delegate to the flasher's OWN resolution so the warning can never disagree
// with what the flasher will actually pull: on a real preview URL the flasher
// honors the path branch (key ignored) → stay silent; otherwise ask it directly,
// and anything non-'main' can only be a valid stale override. Persistent + above
// the splash/wizard overlays (showToast z-index/duration) so it survives the
// splash → wizard → flash flow, which is exactly when it matters.
function warnStaleFwBranchOverride() {
  try {
    const m = location.pathname.match(/\/dev\/(.+)\/Wizard(?:\/|$)/);
    if (m && typeof isValidFwBranch === 'function' && isValidFwBranch(m[1])) return; // honored preview branch
    const b = (typeof getFirmwareBranch === 'function') ? getFirmwareBranch() : 'main';
    if (b === 'main') return;
    showToast(
      `⚠ Firmware source is overridden to branch '${b}' — NOT released firmware. ` +
      `To flash released firmware, run localStorage.removeItem('wcb_fw_branch') in the console and reload.`,
      'warning', 0);   // 0 = persistent (dismiss-only) — must not vanish before the user flashes
  } catch (_) { /* flasher helpers or localStorage unavailable — nothing to warn about */ }
}

function initSystemConfig() {
  systemConfig = WCBParser.createDefaultSystemConfig();
  renderBoards(1);
  refreshControllerUI();   // select the default "None" controller chip
}

// ─── Theme ────────────────────────────────────────────────────────
function toggleTheme() {
  const isLight = document.documentElement.classList.toggle('light');
  localStorage.setItem('wcb-theme', isLight ? 'light' : 'dark');
  document.getElementById('theme-toggle').textContent = isLight ? '☀️' : '🌙';
}

function loadThemePreference() {
  const saved = localStorage.getItem('wcb-theme');
  if (saved === 'light') {
    document.documentElement.classList.add('light');
    document.getElementById('theme-toggle').textContent = '☀️';
  }
}

// ─── Mode Toggle ──────────────────────────────────────────────────
function setMode(mode, silent = false) {
  appMode = mode;
  localStorage.setItem('wcb-mode', mode);
  document.getElementById('btn-simple').classList.toggle('active', mode === 'simple');
  document.getElementById('btn-advanced').classList.toggle('active', mode === 'advanced');

  // Show/hide all advanced-only elements
  document.querySelectorAll('.advanced-only').forEach(el => {
    if (mode === 'advanced') el.classList.remove('hidden');
    else el.classList.add('hidden');
  });

  // ETM detail: only show when advanced AND ETM checkbox is checked
  const etmEnabled = document.getElementById('g-etm-enabled')?.checked ?? false;
  const etmDetail  = document.getElementById('etm-detail');
  if (etmDetail) {
    if (mode === 'advanced' && etmEnabled) etmDetail.classList.add('visible');
    else etmDetail.classList.remove('visible');
  }
}

// ─── Section Toggle ───────────────────────────────────────────────
function toggleSection(id) {
  document.getElementById(id).classList.toggle('open');
}

// ─── WCB Jump Nav ─────────────────────────────────────────────────
const BOARD_COLORS = ['#00d4ff','#a78bfa','#f87171','#fb923c','#f472b6','#facc15','#818cf8','#60a5fa'];
let _navBoardNumbers = [];   // board numbers currently shown in the jump-nav (sparse)
let _navScrollRaf  = null;
let _meshBoards = new Set(); // WCB numbers discovered on the mesh beyond the floor
let _boardFloor = 0;         // WCBQ floor: sections 1.._boardFloor always render
let _relaySlots = new Set(); // USB slots that are MgmtRelays — kept OUT of the numbered grid
let _relayNodes = {};        // relaySlot → last WDP node array it advertised (feeds the relay card)
const _relayRouteAllBusy = new Set(); // relaySlots with a "Manage all" sequential pull in flight (double-click guard)
const _meshClients = new Map(); // WCB_Client devices discovered on the mesh: id → last WDP node (status/caps)

// Accepts either a count (legacy: renders 1..count) or an explicit array of
// board numbers (sparse: WCBQ floor ∪ discovered peers).
function updateWCBNav(arg) {
  const numbers = Array.isArray(arg)
    ? arg.slice()
    : Array.from({ length: Math.max(0, arg | 0) }, (_, i) => i + 1);
  const nav = document.getElementById('wcb-nav');
  if (!nav) return;
  _navBoardNumbers = numbers;
  nav.innerHTML = '';
  nav.style.display = numbers.length > 0 ? 'flex' : 'none';
  for (const n of numbers) {
    const color = BOARD_COLORS[(n - 1) % 8];
    const btn   = document.createElement('button');
    btn.className   = 'wcb-nav-btn';
    btn.id          = `wcb-nav-btn-${n}`;
    btn.textContent = `WCB ${n}`;
    btn.style.setProperty('--bc', color);
    btn.onclick = () => {
      const navHeight = nav.offsetHeight + 60; // header + nav
      const section   = document.getElementById(`section-board-${n}`);
      if (!section) return;
      const top = section.getBoundingClientRect().top + window.scrollY - navHeight - 8;
      window.scrollTo({ top, behavior: 'smooth' });
    };
    nav.appendChild(btn);
    // Re-apply this board's alias label. The button is (re)created with a bare
    // "WCB n" caption, so without this a nav rebuild (e.g. a second board
    // connecting → renderBoards) would silently drop every already-labeled
    // board's alias until it happened to be refreshed by some other path.
    updateBoardAliasUI(n);
  }
}

function _updateActiveNavBtn() {
  if (_navBoardNumbers.length === 0) return;
  const navEl       = document.getElementById('wcb-nav');
  const offsetTop   = (navEl?.offsetHeight || 0) + 60;
  const viewH       = window.innerHeight;
  let bestN = null, bestPx = 0;
  for (const n of _navBoardNumbers) {
    const sec = document.getElementById(`section-board-${n}`);
    if (!sec) continue;
    const r   = sec.getBoundingClientRect();
    const vis = Math.min(r.bottom, viewH) - Math.max(r.top, offsetTop);
    if (vis > bestPx) { bestPx = vis; bestN = n; }
  }
  document.querySelectorAll('.wcb-nav-btn').forEach(b => b.classList.remove('active'));
  if (bestN && bestPx > 20) {
    document.getElementById(`wcb-nav-btn-${bestN}`)?.classList.add('active');
  }
}

window.addEventListener('scroll', () => {
  if (_navScrollRaf) return;
  _navScrollRaf = requestAnimationFrame(() => { _updateActiveNavBtn(); _navScrollRaf = null; });
}, { passive: true });

// ─── Render Boards ────────────────────────────────────────────────
// The set of board numbers the grid should render: the WCBQ floor (1.._boardFloor)
// ∪ WDP-discovered peers ∪ any board with a live connection. Sorted, 1..WCB_MAX.
function desiredBoardNumbers() {
  const s = new Set();
  for (let i = 1; i <= _boardFloor; i++) s.add(i);
  for (const n of _meshBoards) s.add(n);
  for (const k in boardConnections) if (boardConnections[k]?.isConnected?.()) s.add(+k);
  // MgmtRelay slots render as a dedicated card, never a numbered grid section.
  return [...s].filter(n => n >= 1 && n <= WCB_MAX && !_relaySlots.has(n)).sort((a, b) => a - b);
}

// Reconcile the rendered sections against desiredBoardNumbers(). Sparse-aware
// (sections are keyed by number, so gaps like {1,2,20} are fine); never removes
// a board that currently has a live connection.
function reconcileBoardGrid() {
  const container = document.getElementById('boards-container');
  if (!container) return;
  const want    = desiredBoardNumbers();
  const wantSet = new Set(want);
  const have    = new Map();
  container.querySelectorAll('[id^="section-board-"]').forEach(el => {
    have.set(+el.id.replace('section-board-', ''), el);
  });
  for (const [n, el] of have) {
    if (wantSet.has(n)) continue;
    if (boardConnections[n]?.isConnected?.()) continue;   // never yank a live board
    // ...and never yank one that is mid-flash. boardGo hands the port to esptool, so
    // isConnected() is false for the whole 30-60 s window; evicting the slot there deletes
    // boardConnections/boardConfigs and the post-flash config restore then dead-ends on
    // 'Board not connected', leaving a freshly-flashed board with factory-default NVS.
    // updateConnectionUI already guards on this same flag.
    if (_boardFlashing[n]) continue;
    el.remove();
    delete boardConnections[n];
    delete boardConfigs[n];
  }
  for (const n of want) if (!have.has(n)) addBoardSection(n);
  // Keep DOM order ascending by board number so out-of-order adds sit right.
  [...container.querySelectorAll('[id^="section-board-"]')]
    .sort((a, b) => (+a.id.replace('section-board-', '')) - (+b.id.replace('section-board-', '')))
    .forEach(el => container.appendChild(el));
  updateWCBNav(want);
}

// Back-compat entry point: `count` sets the contiguous WCBQ floor (1..count).
function renderBoards(count) {
  _boardFloor = Math.max(0, count | 0);
  reconcileBoardGrid();
}

// ── Management-relay card (a MgmtRelay: USB conduit into the mesh, not a board) ──────────
// A relay reports ?RELAY,1 → kept out of the numbered grid (desiredBoardNumbers filter) and
// shown as a compact card in #relay-cards. The mesh WCBs it hears (via its WDP dump) are
// managed THROUGH it: "Manage via relay" arms remoteRelayForBoard so push/test/identify/
// terminal/pull route to the relay (handleMgmtFrag + the config-req path).

function applyRelayRole(n) {
  document.getElementById(`section-board-${n}`)?.remove();   // drop any numbered section
  _meshBoards.delete(n);
  reconcileBoardGrid();          // filter keeps slot n out of the grid + nav; live conn untouched
  renderRelayCard(n);
}

// Route one heard board through the relay so it's manageable. `pull` = also fetch its config
// now (single-board action); relayRouteAll arms with pull=false then pulls SEQUENTIALLY itself
// (the relay reassembles ONE config reply at a time).
function relayManageOne(relaySlot, targetN, pull = true) {
  if (!(targetN >= 1 && targetN <= WCB_MAX)) return;
  if (boardConnections[targetN]?.isConnected?.()) return;    // don't override a direct-USB board
  addDiscoveredBoards([targetN]);        // ensure section-board-targetN exists
  setRemoteConnected(targetN, relaySlot);
  if (pull) remoteBoardPull(relaySlot, targetN);   // Phase-2b answers ?MGMT,PULL
  renderRelayCard(relaySlot);
}

// Arm every heard board for management through the relay, then pull each config
// SEQUENTIALLY. The relay reassembles one config reply at a time. remoteBoardPull
// queues its attempts per relay and takes only the target's own reply, so an overlap
// is safe, but awaiting each to fully settle (config parsed, or all retries exhausted)
// before the next keeps one board's retries from waiting behind every other board's.
async function relayRouteAll(relaySlot) {
  if (_relayRouteAllBusy.has(relaySlot)) return;   // ignore a double-click while a run is active
  _relayRouteAllBusy.add(relaySlot);
  try {
    const relayWcb = boardConfigs[relaySlot]?.wcbNumber;
    const targets = [];
    for (const nd of (_relayNodes[relaySlot] || [])) {
      if (nd.client || nd.n === relayWcb) continue;          // skip clients + the relay itself
      if (boardConnections[nd.n]?.isConnected?.()) continue; // skip direct-USB boards
      targets.push(nd.n);
    }
    // Arm all up front so every board shows "managed" immediately. A board that is
    // ALREADY managed (e.g. after the relay reconnected) keeps its UI state, but its
    // remote-terminal session (RTERM) on the target is now stale — the relay stopped
    // mirroring its serial, so it can send commands but gets no output back. Re-issue
    // RTERM,START for those too (it's idempotent) so a reconnect never leaves a
    // "managed" board deaf. New boards get RTERM,START via relayManageOne→setRemoteConnected.
    for (const n of targets) {
      if (remoteRelayForBoard[n] !== relaySlot) relayManageOne(relaySlot, n, false);
      else startRemoteTermSession(relaySlot, n);   // already managed → re-arm its (stale) RTERM session
    }
    // …then pull the configs one at a time. Skip boards already pulled
    // (boardBaselines set) or mid-pull from an ETM-online auto-trigger, so a
    // repeat click only fills the gaps.
    const toPull = targets.filter(n => !boardBaselines[n] && !_pullingBoards.has(n));
    if (!toPull.length) return;
    showToast(`Pulling ${toPull.length} config(s) via WCB${relaySlot}…`, 'info');
    let ok = 0;
    for (const n of toPull) {
      const success = await new Promise(res => {
        remoteBoardPull(relaySlot, n, 1, MAX_PULL_ATTEMPTS, res).catch(() => res(false));
      });
      if (success) ok++;
      await sleep(MGMT_CHUNK_DELAY);   // courtesy gap so the relay's reassembly buffer clears
    }
    showToast(`Manage all: ${ok}/${toPull.length} config(s) pulled via WCB${relaySlot}`,
              ok === toPull.length ? 'success' : 'error');
  } finally {
    _relayRouteAllBusy.delete(relaySlot);
  }
}

function renderRelayCard(n) {
  const host = document.getElementById('relay-cards');
  if (!host) return;
  const cfg      = boardConfigs[n] || {};
  const online   = !!boardConnections[n]?.isConnected?.();
  const relayWcb = cfg.wcbNumber;
  const relayed  = (_relayNodes[n] || []).filter(nd => !nd.client && nd.n !== relayWcb);
  const name     = escHtml(cfg.clientAlias || cfg.alias || `WCB ${relayWcb ?? n}`);

  let card = document.getElementById(`relay-card-${n}`);
  if (!card) { card = document.createElement('div'); card.id = `relay-card-${n}`; card.className = 'rc-devices-section'; host.appendChild(card); }

  const boardsHtml = relayed.length
    ? relayed.map(nd => {
        const bound = remoteRelayForBoard[nd.n] === n;
        const label = `WCB ${nd.n}${nd.alias ? ` (${escHtml(nd.alias)})` : ''}`;
        const right = bound
          ? '<span class="cs-cap">managed</span>'
          : `<button class="btn btn-ghost btn-sm" onclick="relayManageOne(${n},${nd.n})">Manage via relay</button>`;
        return `<div class="cs-row"><span class="cs-k">${label}</span><span class="cs-v">${right}</span></div>`;
      }).join('')
    : '<div class="cs-sub">No mesh WCBs heard yet.</div>';

  card.innerHTML =
    `<h2 class="section-title">📡 Management Relay — ${name}` +
      `<button type="button" class="btn btn-ghost btn-sm" style="float:right" ` +
        `onclick="document.getElementById('wdp-mesh-section')?.scrollIntoView({behavior:'smooth'})">🕸️ Mesh</button></h2>` +
    `<div class="client-status">` +
      `<div class="cs-row"><span class="cs-k">Status</span><span class="cs-v"><span class="cs-dot ${online ? 'on' : 'off'}"></span>${online ? 'Connected (USB)' : 'Offline'}</span></div>` +
      `<div class="cs-row"><span class="cs-k">Identity</span><span class="cs-v">WCB ${relayWcb ?? '—'} · HW ${cfg.hwVersion ?? '—'} · FW ${escHtml(cfg.fwVersion || '—')}</span></div>` +
      `<div class="cs-row"><span class="cs-k">Relaying</span><span class="cs-v">${relayed.length} board(s)</span></div>` +
      boardsHtml +
      `<div class="cs-row"><span class="cs-v">` +
        `<button class="btn btn-ghost btn-sm" onclick="ensureTerminalPane(${n})">Terminal</button> ` +
        `<button class="btn btn-primary btn-sm" onclick="relayRouteAll(${n})">Manage all via relay</button> ` +
        `<button class="btn btn-danger btn-sm" onclick="boardDisconnect(${n})">Disconnect</button>` +
      `</span></div>` +
    `</div>`;
}

// Add WDP-discovered WCB numbers to the grid. Returns true if anything new was
// added. Clients are handled separately (not full board sections).
function addDiscoveredBoards(numbers) {
  let added = false;
  for (const n of numbers) {
    if (n >= 1 && n <= WCB_MAX && !_meshBoards.has(n)) { _meshBoards.add(n); added = true; }
  }
  if (added) { reconcileBoardGrid(); _refreshRouteHostDropdowns(); }
  return added;
}

// Rebuild every Remote host list on the page (HCR/MP3/DFPlayer, once built), keeping each one's pick: a board the mesh
// reports later is offered at once, as a mapping destination added then offers it (_populateRouteHostDropdown).
function _refreshRouteHostDropdowns() {
  for (const n of Object.keys(boardConfigs)) {
    for (const dev of ['mp3', 'hcr', 'dfp']) {
      const sel = document.getElementById(`b${n}-${dev}-remote-wcb`);
      if (sel?.options.length) _populateRouteHostDropdown(+n, sel, parseInt(sel.value) || 0);
    }
  }
}

function addBoardSection(n) {
  const template = document.getElementById('board-template');
  const html     = template.innerHTML.replace(/\{N\}/g, n);
  const temp     = document.createElement('div');
  temp.innerHTML = html;
  const section  = temp.firstElementChild;
  section.classList.add(`board-color-${((n - 1) % 8) + 1}`);
  section.classList.add('status-disconnected'); // red right bar until board connects
  document.getElementById('boards-container').appendChild(section);

  // Apply current app mode to any remaining advanced-only elements in the new section
  if (appMode === 'advanced') {
    section.querySelectorAll('.advanced-only').forEach(el => el.classList.remove('hidden'));
  }

  renderSerialTable(n);
  // Preserve a config that already exists for this slot. A board can migrate or
  // connect into a slot BEFORE its section is built (auto-migration into a
  // not-yet-rendered slot, then WDP neighbor discovery finally creates the card).
  // Clobbering it with a blank default would drop the pulled config.
  if (!boardConfigs[n]) {
    boardConfigs[n] = WCBParser.createDefaultBoardConfig();
    boardConfigs[n].wcbNumber = n;
  }
  const wcbNumSel = document.getElementById(`b${n}-wcb-number`);
  const qty = systemConfig?.general?.wcbQuantity || n;
  if (wcbNumSel) populateWCBDropdown(wcbNumSel, qty, n, true);
  // If a connection was already established for this slot before its section
  // existed, reflect that now that the DOM is present — otherwise the freshly
  // built card shows "Not Connected" for a board that is actually connected
  // (the exact symptom when a USB board auto-migrates into a slot that WDP
  // discovery later renders).
  // Render whatever config this slot already holds, connected or not. Gating this on
  // isConnected() meant a slot with a real pulled config but no live connection — a board that
  // dropped, or one loaded from a system file — got a section full of FACTORY DEFAULTS while
  // boardConfigs[n] held the real values. The next sync*ToConfig then read that defaulted DOM
  // straight back over the good config.
  if (boardConfigs[n]) populateUIFromConfig(n, boardConfigs[n]);
  if (boardConnections[n]?.isConnected?.()) updateConnectionUI(n, true);
}

// ─── Device-label combobox (per-port label fields) ────────────────
// One shared, type-to-filter dropdown reused across every serial-port label
// input, so a droid device can be named from the standard vocabulary
// (device-labels.js → WCB_DEVICE_LABELS) while free text stays fully allowed.
// The input stays an ordinary text field — this only augments it, and a pick
// fires the same 'change' path a manual edit does (→ onSerialFieldChange).
// A single body-level popup (not a per-input one) avoids serial-table clipping
// and works for boards/ports added later via event delegation.
let _devPop = null, _devInput = null, _devOpts = [], _devActive = -1, _devAt = { left: 0, top: 0 };

function _devLabels() {
  return (typeof WCB_DEVICE_LABELS !== 'undefined' && Array.isArray(WCB_DEVICE_LABELS)) ? WCB_DEVICE_LABELS : [];
}

function initDeviceCombobox() {
  if (_devPop || !_devLabels().length) return;
  const pop = document.createElement('div');
  pop.id = 'dev-combo-pop';
  pop.setAttribute('role', 'listbox');
  pop.style.cssText =
    'position:fixed; z-index:2000; display:none; max-height:240px; overflow-y:auto;' +
    'background:var(--bg3); border:1px solid var(--border2); border-radius:var(--radius);' +
    'box-shadow:0 6px 22px rgba(0,0,0,0.45); font-size:13px; padding:4px;';
  document.body.appendChild(pop);
  _devPop = pop;

  // Open on focus / typing of any port-label input (delegated, so later-rendered
  // boards are covered). Skip disabled inputs — a claimed port's label is locked.
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t && t.classList && t.classList.contains('port-label-input') && !t.disabled) {
      _devInput = t;
      _devRender();
    }
  });
  document.addEventListener('input', (e) => { if (e.target === _devInput) _devRender(); });
  document.addEventListener('keydown', (e) => {
    if (e.target !== _devInput || !_devPop || _devPop.style.display === 'none') return;
    if (e.key === 'ArrowDown')    { e.preventDefault(); _devSetActive(Math.min(_devActive + 1, _devOpts.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); _devSetActive(Math.max(_devActive - 1, 0)); }
    else if (e.key === 'Enter')   { if (_devActive >= 0) { e.preventDefault(); _devCommit(_devOpts[_devActive].textContent); } else _devHide(); }
    else if (e.key === 'Escape')  { _devHide(); }
  });
  // Hide a beat after the input loses focus - unless another label input has taken the popup meanwhile: moving straight
  // from one label to the next opened the next one's list, and this timer, left from the first, then closed it.
  document.addEventListener('focusout', (e) => {
    if (e.target !== _devInput) return;
    const left = _devInput;
    setTimeout(() => { if (_devInput === left) _devHide(); }, 150);
  });
  // A fixed popup can't track the input while the page (or a pane the input sits in) scrolls, so close it then - but
  // only when the input has moved since the list was placed. The capture phase sees every scroll on the page: the
  // list's own, an unrelated pane's (the terminal following its output) and a page scroll event that lands after the
  // list was placed (Playwright's click scrolls the field into view first; on a slow CI runner that event came after
  // the typing and closed the list) leave the field where it was, so the list stays.
  window.addEventListener('scroll', () => {
    if (!_devPop || _devPop.style.display === 'none' || !_devInput) return;
    const r = _devInput.getBoundingClientRect();
    if (Math.round(r.left) !== _devAt.left || Math.round(r.bottom + 2) !== _devAt.top) _devHide();
  }, true);
  window.addEventListener('resize', _devHide);
}

function _devRender() {
  const input = _devInput;
  if (!input || !_devPop) return;
  const q = (input.value || '').trim().toLowerCase();
  const matches = _devLabels().filter(t => t.toLowerCase().includes(q));
  _devPop.innerHTML = ''; _devOpts = []; _devActive = -1;
  if (!matches.length) { _devHide(); return; }
  for (const t of matches) {
    const el = document.createElement('div');
    el.setAttribute('role', 'option');
    el.textContent = t;
    el.style.cssText = 'padding:6px 10px; cursor:pointer; border-radius:4px; color:var(--text); white-space:nowrap;';
    // mousedown (not click) + preventDefault so the input never blurs mid-pick.
    el.addEventListener('mousedown', (ev) => { ev.preventDefault(); _devCommit(t); });
    el.addEventListener('mouseenter', () => _devSetActive(_devOpts.indexOf(el)));
    _devPop.appendChild(el);
    _devOpts.push(el);
  }
  const r = input.getBoundingClientRect();
  _devAt = { left: Math.round(r.left), top: Math.round(r.bottom + 2) };   // where the field was: the scroll check
  _devPop.style.left     = _devAt.left + 'px';
  _devPop.style.top      = _devAt.top + 'px';
  _devPop.style.minWidth = Math.max(160, Math.round(r.width)) + 'px';
  _devPop.style.display  = 'block';
}

function _devSetActive(i) {
  _devOpts.forEach((el, ix) => { el.style.background = (ix === i) ? 'var(--bg4)' : 'transparent'; });
  _devActive = i;
  if (i >= 0) _devOpts[i].scrollIntoView({ block: 'nearest' });
}

function _devCommit(val) {
  const input = _devInput;
  if (!input) return;
  const max = input.maxLength > 0 ? input.maxLength : 30;
  input.value = (val || '').slice(0, max);
  _devHide();
  input.dispatchEvent(new Event('change', { bubbles: true }));  // same path as a manual edit
}

function _devHide() { if (_devPop) _devPop.style.display = 'none'; _devActive = -1; }

// ─── Serial Table ─────────────────────────────────────────────────
// A serial port's baud options. Software serial (S3-S5) is unreliable above 57600, so the picker discourages it — but
// the FIRMWARE accepts the whole table on any port (WCB_Storage.cpp:155). Always include the value this port is
// actually configured for, marked (!), otherwise the select matches no option and renders blank (syncSerialUIToConfig
// then falls back to the config's value, but the card showed nothing). renderSerialTable builds the table with the
// config the slot held then, and populateUIFromConfig rebuilds a port's options for a pulled or loaded baud.
function _serialBaudOptions(p, curBaud) {
  const maxBaud = p >= 3 ? 57600 : Infinity;
  return BAUD_RATES.filter(b => b <= maxBaud || b === curBaud).map(b =>
    `<option value="${b}" ${b === (curBaud || 9600) ? 'selected' : ''}>${b.toLocaleString()}${b > maxBaud ? ' (!)' : ''}</option>`
  ).join('');
}

function renderSerialTable(n) {
  const tbody = document.getElementById(`b${n}-serial-tbody`);
  if (!tbody) return;
  tbody.innerHTML = '';

  for (let p = 1; p <= 5; p++) {
    const baudOptions = _serialBaudOptions(p, boardConfigs[n]?.serialPorts?.[p - 1]?.baud);

    const row = document.createElement('tr');
    row.id = `b${n}-serial-row-${p}`;
    row.innerHTML = `
      <td>S${p}</td>
      <td><select id="b${n}-s${p}-baud" onchange="onSerialFieldChange(${n})">${baudOptions}</select></td>
      <td><label class="toggle" style="justify-content:center">
        <input type="checkbox" id="b${n}-s${p}-bcin" checked onchange="onSerialFieldChange(${n})">
        <span class="toggle-track"></span>
      </label></td>
      <td><label class="toggle" style="justify-content:center">
        <input type="checkbox" id="b${n}-s${p}-bcout" checked onchange="onSerialFieldChange(${n})">
        <span class="toggle-track"></span>
      </label></td>
      <td><input type="text" id="b${n}-s${p}-label" class="port-label-input" placeholder="Label…" maxlength="30"
        onchange="onSerialFieldChange(${n})" spellcheck="false" autocomplete="off"></td>
      <td><span class="claimed-note" id="b${n}-s${p}-claim"></span></td>
    `;
    tbody.appendChild(row);
  }
  updateKyberPortDropdown(n);
}

function updatePortClaimUI(n) {
  const config = boardConfigs[n];
  if (!config) return;

  for (let p = 1; p <= 5; p++) {
    const claim   = config.serialPorts[p - 1].claimedBy;
    const row     = document.getElementById(`b${n}-serial-row-${p}`);
    if (!row) continue;

    row.classList.toggle('claimed', claim !== null);

    const claimNote = document.getElementById(`b${n}-s${p}-claim`);
    const baudSel   = document.getElementById(`b${n}-s${p}-baud`);
    const bcin      = document.getElementById(`b${n}-s${p}-bcin`);
    const bcout     = document.getElementById(`b${n}-s${p}-bcout`);
    const label     = document.getElementById(`b${n}-s${p}-label`);

    if (!claim) {
      claimNote.textContent = '';
      baudSel.disabled = false; label.disabled = false;
      bcin.disabled  = false;  bcin.checked  = config.serialPorts[p - 1].broadcastIn  ?? true;
      bcout.disabled = false;  bcout.checked = config.serialPorts[p - 1].broadcastOut ?? true;
    } else if (claim.type === 'kyber') {
      claimNote.textContent = 'Managed by Kyber (Maestro port)';
      baudSel.disabled = true;
      bcin.disabled  = true;  bcin.checked  = false;
      bcout.disabled = true;  bcout.checked = false;
      label.disabled = true;
      label.value = config.serialPorts[p - 1]?.label ?? '';
    } else if (claim.type === 'kyber-marc') {
      claimNote.textContent = 'Kyber Marcduino port — baud locked at 9,600';
      baudSel.disabled = true; bcin.disabled = false; bcout.disabled = false; label.disabled = true;
    } else if (claim.type === 'maestro') {
      claimNote.textContent = `Managed by Maestro ID ${claim.id}`;
      baudSel.disabled = true;
      bcin.disabled  = true;  bcin.checked  = false;
      bcout.disabled = true;  bcout.checked = false;
      label.disabled = true;
      label.value = config.serialPorts[p - 1]?.label ?? '';
    } else if (claim.type === 'pwm') {
      claimNote.textContent = 'Managed by PWM';
      baudSel.disabled = true;
      bcin.disabled  = true;  bcin.checked  = false;
      bcout.disabled = true;  bcout.checked = false;
      label.disabled = false; // PWM: label still editable
    } else if (claim.type === 'mp3') {
      claimNote.textContent = 'Managed by MP3 Trigger';
      baudSel.disabled = true;
      bcin.disabled  = true;  bcin.checked  = false;
      bcout.disabled = true;  bcout.checked = false;
      label.disabled = true;
    } else if (claim.type === 'hcr') {
      claimNote.textContent = 'Managed by HCR Vocalizer';
      baudSel.disabled = true;
      bcin.disabled  = true;  bcin.checked  = false;
      bcout.disabled = true;  bcout.checked = false;
      label.disabled = true;
    } else if (claim.type === 'dfp') {
      claimNote.textContent = 'Managed by DFPlayer';
      baudSel.disabled = true;
      bcin.disabled  = true;  bcin.checked  = false;
      bcout.disabled = true;  bcout.checked = false;
      label.disabled = true;
    } else if (claim.type === 'wled') {
      claimNote.textContent = 'Managed by WLED';
      baudSel.disabled = true;
      bcin.disabled  = true;  bcin.checked  = false;
      bcout.disabled = true;  bcout.checked = false;
      label.disabled = true;
    } else if (claim.type === 'kyber-reserved') {
      // Maestro REMOTE's reservation of S1 (parser.js evaluatePortClaims; a local Kyber
      // reserves only its own port, the 'kyber' claim - tracker #73 D4): the firmware
      // refuses HCR/MP3/DFP/WLED and PWM there (kyberModeReservesPort), so it's hidden
      // from those dropdowns. It is where REMOTE's Maestro goes (the parser never reads S1 and
      // broadcasts skip it on a REMOTE board, WCB.ino), so its baud and label stay live (soft claim).
      claimNote.textContent = 'Maestro remote — S1 kept for the Maestro (no HCR/MP3/DFP/WLED/PWM)';
      baudSel.disabled = false; label.disabled = false;
      bcin.disabled  = false;  bcin.checked  = config.serialPorts[p - 1].broadcastIn  ?? true;
      bcout.disabled = false;  bcout.checked = config.serialPorts[p - 1].broadcastOut ?? true;
    } else if (claim.type === 'serial-map') {
      const destStr = (claim.destinations || [])
        .map(d => d.wcbNumber > 0 ? `W${d.wcbNumber} S${d.port}` : `S${d.port}`)
        .join(', ');
      const modeStr = claim.rawMode ? 'Raw serial map' : 'Serial map';
      claimNote.textContent = destStr ? `${modeStr} → ${destStr}` : modeStr;
      // Soft claim — leave all controls fully editable, restore actual config values
      baudSel.disabled = false; label.disabled = false;
      bcin.disabled  = false;  bcin.checked  = config.serialPorts[p - 1].broadcastIn  ?? true;
      bcout.disabled = false;  bcout.checked = config.serialPorts[p - 1].broadcastOut ?? true;
    }
  }
  // A claim change here may have freed or taken a port — re-filter the Maestro
  // and WLED dropdowns too so they stay consistent with HCR/MP3/Kyber/PWM.
  refreshAllMaestroPortDropdowns(n);
  refreshAllWLEDPortDropdowns(n);
}

// ─── Kyber ────────────────────────────────────────────────────────
// ─── WiFi (per board) ──────────────────────────────────────────────
// Shows/hides the credential fields for the selected mode and writes the
// standing advice into the note line. The channel is deliberately absent from
// this UI: the ESP32 has one radio, so WiFi always runs on the mesh channel and
// offering it here would be offering a way to take the board off the mesh with
// no visible symptom.
function updateWifiVisibility(n, mode) {
  const ap   = document.getElementById(`b${n}-wifi-ap`);
  const join = document.getElementById(`b${n}-wifi-join`);
  const note = document.getElementById(`b${n}-wifi-note`);
  if (ap)   ap.style.display   = mode === 'ap'   ? '' : 'none';
  if (join) join.style.display = mode === 'join' ? '' : 'none';
  if (!note) return;
  const ch = systemConfig?.general?.meshChannel ?? 1;
  if (mode === 'ap') {
    note.style.display = '';
    note.innerHTML = `Runs on <b>channel ${ch}</b> — the mesh channel. One radio means WiFi and ` +
      `ESP&#8209;NOW share it, so it follows the mesh and cannot be set separately. ` +
      `Takes effect after a reboot.`;
  } else if (mode === 'join') {
    note.style.display = '';
    // Channel sync (docs/CHANNEL_SYNC.md §5): a JOIN board that finds its network on another channel takes the mesh
    // there. Without it - sync off, or firmware before channel sync - the old rule stands.
    const sync = systemConfig?.general?.chanSync !== false;
    note.innerHTML = (sync
      ? `If that network is not on <b>channel ${ch}</b> (the mesh channel), channel sync moves the whole mesh to ` +
        `its channel when the board finds it; boards on firmware from before channel sync stay behind. With ` +
        `channel sync off, that network must be on channel ${ch}: the board disconnects on purpose rather than ` +
        `go deaf, and says so.`
      : `That network <b>must be on channel ${ch}</b> — the mesh channel. A NaviCore ` +
        `hosts its AP on its own mesh channel, so it matches by construction. If the board lands ` +
        `elsewhere it disconnects on purpose rather than go deaf, and says so.`) +
      ` Takes effect after a reboot.` +
      // The firmware refuses to start WiFi in Join mode with no token (docs/WIFI_DESIGN.md §7).
      (boardConfigs[n]?.wifiToken ? '' : ` <b>Needs an access token</b> (below): without one the board refuses to ` +
        `start WiFi in Join mode.`);
  } else {
    note.style.display = 'none';
    note.innerHTML = '';
  }
}

function onWifiModeChange(n) {
  const mode = document.querySelector(`input[name="b${n}-wifi"]:checked`)?.value ?? 'off';
  updateWifiVisibility(n, mode);
  const config = boardConfigs[n];
  if (!config) return;
  if (!config.wifi) config.wifi = { mode: 'off', apSsid: '', apPass: '', joinSsid: '', joinPass: '' };
  config.wifi.mode = mode;
  onBoardFieldChange(n);   // mark the board unsaved (WiFi needs a reboot to apply)
}

function onWifiFieldChange(n) {
  const config = boardConfigs[n];
  if (!config) return;
  if (!config.wifi) config.wifi = { mode: 'off', apSsid: '', apPass: '', joinSsid: '', joinPass: '' };
  const val = id => document.getElementById(`b${n}-wifi-${id}`)?.value ?? '';
  config.wifi.apSsid   = val('ap-ssid');
  config.wifi.apPass   = val('ap-pass');
  config.wifi.joinSsid = val('join-ssid');
  config.wifi.joinPass = val('join-pass');
  onBoardFieldChange(n);   // mark the board unsaved (WiFi needs a reboot to apply)
}

// The WebSocket access token (?WIFI,TOKEN). Checked as typed against the firmware's rule (WCBParser.wifiTokenProblem):
// the field turns red and says why, and a push refuses it (_pushRowProblem). Blank is no token.
function onWifiTokenChange(n) {
  const config = boardConfigs[n];
  if (!config) return;
  config.wifiToken = document.getElementById(`b${n}-wifi-token`)?.value ?? '';
  _showWifiTokenProblem(n);
  const mode = document.querySelector(`input[name="b${n}-wifi"]:checked`)?.value;
  if (mode) updateWifiVisibility(n, mode);   // the Join note says whether a token is still needed
  onBoardFieldChange(n);
}

function _showWifiTokenProblem(n) {
  const input = document.getElementById(`b${n}-wifi-token`);
  const err   = document.getElementById(`b${n}-wifi-token-err`);
  const tok   = input?.value ?? '';
  const why   = tok ? WCBParser.wifiTokenProblem(tok) : null;
  if (input) input.style.borderColor = why ? 'var(--red)' : '';
  if (err) { err.textContent = why ? `${why[0].toUpperCase()}${why.slice(1)}.` : ''; err.style.display = why ? '' : 'none'; }
}

// Masked by default, like the WiFi passwords; Show reveals it for checking what was typed.
function toggleWifiTokenReveal(n) {
  const input = document.getElementById(`b${n}-wifi-token`);
  const btn   = document.getElementById(`b${n}-wifi-token-reveal`);
  if (!input) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  if (btn) { btn.textContent = show ? 'Hide' : 'Show'; btn.title = show ? 'Hide the token' : 'Show the token'; }
}

function onKyberChange(n) {
  const mode        = document.querySelector(`input[name="b${n}-kyber"]:checked`)?.value ?? 'none';
  const portWrap    = document.getElementById(`b${n}-kyber-port-wrap`);
  const baudWrap    = document.getElementById(`b${n}-kyber-baud-wrap`);
  const marcWrap    = document.getElementById(`b${n}-kyber-marc-port-wrap`);
  const targetsWrap = document.getElementById(`b${n}-kyber-targets-wrap`);
  portWrap.style.display = mode === 'local' ? '' : 'none';
  if (baudWrap)    baudWrap.style.display    = mode === 'local' ? '' : 'none';
  if (marcWrap)    marcWrap.style.display    = mode === 'local' ? '' : 'none';
  if (targetsWrap) targetsWrap.style.display = mode === 'local' ? '' : 'none';

  const config = boardConfigs[n];
  if (!config) return;

  // Clear kyber/kyber-marc claims and their auto-set labels
  for (let i = 0; i < config.serialPorts.length; i++) {
    const sp = config.serialPorts[i];
    if (sp.claimedBy?.type === 'kyber' || sp.claimedBy?.type === 'kyber-marc') {
      sp.claimedBy = null;
      if (sp.label === 'Kyber Maestro' || sp.label === 'Kyber Marcuino') {
        sp.label = '';
        const labelEl = document.getElementById(`b${n}-s${i + 1}-label`);
        if (labelEl) labelEl.value = '';
      }
    }
  }

  config.kyber.mode = mode;
  if (mode !== 'local') {
    config.kyber.port = null;
    config.kyber.marcduinoPort = null;
  }

  updateKyberPortDropdown(n);
  updateKyberMarcPortDropdown(n);

  if (mode === 'local') {
    const portVal = parseInt(document.getElementById(`b${n}-kyber-port`)?.value);
    if (portVal >= 1 && portVal <= 5) {
      config.kyber.port = portVal;
      config.serialPorts[portVal - 1].claimedBy = { type: 'kyber' };
      // Set the label so the serial-port row shows what has claimed it
      config.serialPorts[portVal - 1].label = 'Kyber Maestro';
      const labelEl = document.getElementById(`b${n}-s${portVal}-label`);
      if (labelEl) labelEl.value = 'Kyber Maestro';
      // Default kyber baud to 115200; preserve any previously configured value
      const kyberBaud = config.kyber.baud ?? 115200;
      const baudSel = document.getElementById(`b${n}-kyber-baud`);
      if (baudSel) baudSel.value = kyberBaud;
    }
    const marcVal = parseInt(document.getElementById(`b${n}-kyber-marc-port`)?.value) || 0;
    if (marcVal >= 1 && marcVal <= 5) {
      config.kyber.marcduinoPort = marcVal;
      config.serialPorts[marcVal - 1].claimedBy  = { type: 'kyber-marc' };
      config.serialPorts[marcVal - 1].baud        = 9600;
      config.serialPorts[marcVal - 1].broadcastIn  = true;
      config.serialPorts[marcVal - 1].broadcastOut = true;
    }
  }

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);
  updateKyberPortDropdown(n);
  updateKyberMarcPortDropdown(n);
  updateRemoteSectionsUI(n);
  onBoardFieldChange(n);   // any Kyber/NaviCore mode change marks the board unsaved
}

function onKyberPortChange(n) {
  const config = boardConfigs[n];
  if (!config) return;

  // Clear old kyber claim and its auto-set label
  for (let i = 0; i < config.serialPorts.length; i++) {
    if (config.serialPorts[i].claimedBy?.type === 'kyber') {
      config.serialPorts[i].claimedBy = null;
      if (config.serialPorts[i].label === 'Kyber Maestro') {
        config.serialPorts[i].label = '';
        const labelEl = document.getElementById(`b${n}-s${i + 1}-label`);
        if (labelEl) labelEl.value = '';
      }
    }
  }

  const portVal = parseInt(document.getElementById(`b${n}-kyber-port`)?.value);
  if (portVal >= 1 && portVal <= 5) {
    config.kyber.port = portVal;
    config.serialPorts[portVal - 1].claimedBy = { type: 'kyber' };
    // Set the label so the serial-port row shows what has claimed it
    config.serialPorts[portVal - 1].label = 'Kyber Maestro';
    const labelEl = document.getElementById(`b${n}-s${portVal}-label`);
    if (labelEl) labelEl.value = 'Kyber Maestro';
    // Default kyber baud to 115200; preserve any previously configured value
    const kyberBaud = config.kyber.baud ?? 115200;
    const baudSel = document.getElementById(`b${n}-kyber-baud`);
    if (baudSel) baudSel.value = kyberBaud;
  }

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);
  updateKyberPortDropdown(n);
  updateKyberMarcPortDropdown(n);  // maestro port changed — re-filter marc dropdown
  // Freeing/claiming a port changes what the OTHER device pickers may offer, so refresh them.
  // Without this a port released by Kyber stayed greyed out in the MP3/DFP/HCR/WLED/Maestro
  // dropdowns until something else happened to rebuild them.
  updateMP3PortDropdown?.(n);
  updateDFPPortDropdown?.(n);
  updateHCRPortDropdown?.(n);
  refreshAllWLEDPortDropdowns?.(n);
  refreshAllMaestroPortDropdowns?.(n);
  // This is the only device-port handler that never marked the board unsaved.
  onBoardFieldChange(n);
}

function onKyberBaudChange(n) {
  const config  = boardConfigs[n];
  if (!config) return;
  const baud    = parseInt(document.getElementById(`b${n}-kyber-baud`)?.value) || 115200;
  const portVal = config.kyber.port;
  config.kyber.baud = baud;
  if (portVal >= 1 && portVal <= 5) {
    // Mirror the baud into the serial port so ?BAUD,S<port>,<baud> is generated correctly
    config.serialPorts[portVal - 1].baud = baud;
    const serialBaudEl = document.getElementById(`b${n}-s${portVal}-baud`);
    if (serialBaudEl) serialBaudEl.value = baud;
  }
  onBoardFieldChange(n);
}

function updateKyberPortDropdown(n) {
  const portSel = document.getElementById(`b${n}-kyber-port`);
  if (!portSel) return;

  const config      = boardConfigs[n];
  const currentPort = config?.kyber?.port;

  // Hardware ports only: the Kyber runs at 115200 and S3-S5 receive in software, so the firmware
  // refuses ?KYBER,LOCAL there (kyberLocalPortRefused, WCB_Storage.cpp). 'kyber-reserved' is Maestro
  // REMOTE's reservation of S1, not a claim against the Kyber: onKyberChange re-renders this select
  // before evaluatePortClaims, so for one render after switching remote -> local S1 still carries it,
  // and excluding it would hide S1 from the Kyber. Any other claim (a local Maestro, which the
  // firmware also refuses, HCR/MP3/DFP/WLED, PWM, the Marcduino port, a serial map) filters the port
  // out, except the port the Kyber is on now: this select is read back on push (syncKyberToConfig),
  // so hiding the current port would silently move the Kyber. With nothing chosen yet, S2 is the
  // default, like the bare ?KYBER,LOCAL on a board that is not Kyber local yet and the push's `|| 2`
  // fallback (parser.js).
  portSel.innerHTML = '';
  for (let p = 1; p <= 2; p++) {
    const claim = config?.serialPorts?.[p - 1]?.claimedBy;
    if (p !== currentPort && claim && claim.type !== 'kyber' && claim.type !== 'kyber-reserved') continue;
    const opt = document.createElement('option');
    opt.value = p;
    opt.textContent = `Serial ${p}`;
    if (p === currentPort || (!currentPort && p === 2)) opt.selected = true;
    portSel.appendChild(opt);
  }
  if (currentPort >= 3 && currentPort <= 5) {
    // A board set up before the refusal can still hold its Kyber on S3-S5 (boot reads NVS, it never
    // replays the command). Show it, for the same read-back reason, but it can't be chosen again.
    const opt = document.createElement('option');
    opt.value = currentPort;
    opt.textContent = `Serial ${currentPort} — software serial, move to S1/S2`;
    opt.disabled = true;
    opt.selected = true;
    portSel.appendChild(opt);
  }
  if (!portSel.options.length) {
    // Both hardware ports are taken. An empty select reads back as "no port"; say why instead.
    portSel.innerHTML = '<option value="" disabled selected>— S1 and S2 both in use —</option>';
  }
}

function updateKyberMarcPortDropdown(n) {
  const marcSel = document.getElementById(`b${n}-kyber-marc-port`);
  if (!marcSel) return;

  const config      = boardConfigs[n];
  const currentPort = config?.kyber?.marcduinoPort;
  const kyberPort   = config?.kyber?.port;  // the only port the marc port cannot share

  marcSel.innerHTML = '<option value="0">— None —</option>';
  for (let p = 1; p <= 5; p++) {
    // Only exclude the Kyber Maestro port — any other port is fair game
    if (p === kyberPort) continue;
    const opt = document.createElement('option');
    opt.value = p;
    opt.textContent = `Serial ${p}`;
    if (p === currentPort) opt.selected = true;
    marcSel.appendChild(opt);
  }
}

function onKyberMarcPortChange(n) {
  const config = boardConfigs[n];
  if (!config) return;

  // Clear any existing Kyber Marcuino claim and its label
  for (let i = 0; i < config.serialPorts.length; i++) {
    if (config.serialPorts[i].claimedBy?.type === 'kyber-marc') {
      config.serialPorts[i].claimedBy = null;
      if (config.serialPorts[i].label === 'Kyber Marcuino') {
        config.serialPorts[i].label = '';
        const labelEl = document.getElementById(`b${n}-s${i + 1}-label`);
        if (labelEl) labelEl.value = '';
      }
    }
  }

  const marcVal = parseInt(document.getElementById(`b${n}-kyber-marc-port`)?.value) || 0;
  config.kyber.marcduinoPort = marcVal >= 1 && marcVal <= 5 ? marcVal : null;

  if (config.kyber.marcduinoPort) {
    const idx = config.kyber.marcduinoPort - 1;
    const p   = config.kyber.marcduinoPort;
    config.serialPorts[idx].claimedBy    = { type: 'kyber-marc' };
    config.serialPorts[idx].baud         = 9600;
    config.serialPorts[idx].broadcastIn  = true;
    config.serialPorts[idx].broadcastOut = true;
    config.serialPorts[idx].label        = 'Kyber Marcuino';   // used to recover marcduinoPort after boardPull
    // Reflect into the serial port UI fields so the display matches
    const baudEl  = document.getElementById(`b${n}-s${p}-baud`);
    const bcinEl  = document.getElementById(`b${n}-s${p}-bcin`);
    const bcoutEl = document.getElementById(`b${n}-s${p}-bcout`);
    const labelEl = document.getElementById(`b${n}-s${p}-label`);
    if (baudEl)  baudEl.value    = 9600;
    if (bcinEl)  bcinEl.checked  = true;
    if (bcoutEl) bcoutEl.checked = true;
    if (labelEl) labelEl.value   = 'Kyber Marcuino';
  }

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);
  updateKyberPortDropdown(n);
  updateKyberMarcPortDropdown(n);
  onBoardFieldChange(n);
}

// ─── Change Reminder Toasts ────────────────────────────────────────
// Fire on every completed change (text fields use onchange so keystrokes
// don't trigger this — only blur/Enter does).
function _notifyBoardChanged(n) {
  const wcbNum = boardConfigs[n]?.wcbNumber || n;
  showToast(`Changes pending — push to WCB ${wcbNum} to apply`, 'info', 3000);
}

// A first pull and a file load show values a board already holds, through the same General handlers a user's edit runs
// (syncGeneralFromConfig). Nothing is pending then: run them with the change notice held, so no "push to all boards"
// toast and no amber Push All after every first connect (W-19). The handlers still copy the values into systemConfig,
// every boardConfigs entry and the General baseline.
let _mirroringGeneral = false;
function _notifyGeneralChanged() {
  if (_mirroringGeneral) return;
  generalSettingsDirty = true;
  updatePushAllButton();
  showToast('Changes pending — push to all boards to apply', 'info', 3000);
}
function _mirrorGeneral(fn) {
  _mirroringGeneral = true;
  try { fn(); } finally { _mirroringGeneral = false; }
}

// ─── WCB Dropdown Helpers ──────────────────────────────────────────
const WCB_SHOW_COLLAPSED = 6;   // options visible before "More…"
const WCB_MAX            = 20;  // absolute hardware ceiling

// Populate a <select> with WCB numbers 1..max.
// If max > WCB_SHOW_COLLAPSED the list starts collapsed (1-6 + "More…")
// unless forceExpand is true.  selectedVal is preserved when re-populating.
function populateWCBDropdown(sel, max, selectedVal, forceExpand) {
  if (!sel) return;
  const expanded = forceExpand || max <= WCB_SHOW_COLLAPSED;
  const limit    = expanded ? max : WCB_SHOW_COLLAPSED;
  let html = '';
  for (let v = 1; v <= limit; v++) {
    html += `<option value="${v}" ${v === selectedVal ? 'selected' : ''}>${v}</option>`;
  }
  if (!expanded) {
    html += `<option value="_more">More…</option>`;
  }
  sel.innerHTML = html;
  // Restore selection — if selectedVal is in the collapsed range it stays,
  // otherwise the "More…" hint shows.
  if (selectedVal && selectedVal <= limit) sel.value = selectedVal;
}

// Expand a quantity or WCB-number dropdown from collapsed to full range.
// Called when user picks "More…".  Returns the value to use (the previous
// selection is passed in so we don't lose it).
function expandWCBDropdown(sel, max, previousVal) {
  populateWCBDropdown(sel, max, previousVal, true);
  sel.value = previousVal || 1;
  // Re-open the dropdown immediately so the user doesn't have to click again
  setTimeout(() => {
    try { sel.showPicker(); } catch(e) { sel.focus(); }
  }, 0);
}

// ─── General Field Handlers ────────────────────────────────────────
function onWCBQuantityChange() {
  const sel = document.getElementById('g-wcbq');
  if (sel.value === '_more') {
    const prev = systemConfig.general.wcbQuantity || 1;
    expandWCBDropdown(sel, WCB_MAX, prev);
    return; // wait for the user to pick a real value
  }
  const qty = parseInt(sel.value) || 1;
  systemConfig.general.wcbQuantity = qty;
  updateGeneralBaseline();   // as every General handler does: the next pull compares the quantity too (W-16)
  renderBoards(qty);
  // Update all existing board WCB-number dropdowns to reflect new range - never below a board's own number, which can
  // sit above the quantity (WDP joins boards there): clamped, the dropdown showed a number the config did not hold (W-18).
  for (let n = 1; n <= qty; n++) {
    const numSel = document.getElementById(`b${n}-wcb-number`);
    if (numSel) {
      const cur = boardConfigs[n]?.wcbNumber || parseInt(numSel.value) || n;
      populateWCBDropdown(numSel, Math.max(qty, cur), cur, true);
    }
  }
  // Every board's next push carries the quantity (boardGo reads g-wcbq), so it is pending like any other General edit:
  // without this a quantity change left Push All green.
  _notifyGeneralChanged();
}

function onGeneralPasswordChange() {
  const val = document.getElementById('g-password').value;
  systemConfig.general.espnowPassword = val;
  for (const n in boardConfigs) boardConfigs[n].espnowPassword = val;
  updateGeneralBaseline();
  _notifyGeneralChanged();
}

function onGeneralMacChange() {
  const m2 = document.getElementById('g-mac2').value.toUpperCase();
  const m3 = document.getElementById('g-mac3').value.toUpperCase();
  systemConfig.general.macOctet2 = m2;
  systemConfig.general.macOctet3 = m3;
  for (const n in boardConfigs) { boardConfigs[n].macOctet2 = m2; boardConfigs[n].macOctet3 = m3; }
  updateGeneralBaseline();
  _notifyGeneralChanged();
}

function onMeshChannelChange() {
  const ch = parseInt(document.getElementById('g-meshch').value) || 1;
  systemConfig.general.meshChannel = ch;
  for (const n in boardConfigs) boardConfigs[n].meshChannel = ch;
  // An open WiFi note names the mesh channel: re-render it, or it kept the old number until the mode changed.
  for (const n in boardConfigs) {
    const mode = document.querySelector(`input[name="b${n}-wifi"]:checked`)?.value;
    if (mode) updateWifiVisibility(n, mode);
  }
  _refreshChannelOptions();
  updateGeneralBaseline();
  _notifyGeneralChanged();
}

// ─── Channel sync: region and on/off (docs/CHANNEL_SYNC.md §6-7) ────
// Network-wide like the mesh channel. The region's options are built from WCBParser.CHSYNC_REGIONS, the one list.
// Channels 12-13 are offered only in a region that allows them (WCBParser.regionMaxChannel - its comment says which
// regions that is, and that the board's own check is the authority).
function _regionOptionLabel(cc) {
  return cc === '01' ? '01 — world-safe (1–11)' : `${cc} (1–${WCBParser.regionMaxChannel(cc)})`;
}

function initChanSyncFields() {
  const sel = document.getElementById('g-region');
  if (!sel) return;
  sel.innerHTML = WCBParser.CHSYNC_REGIONS.map(cc => `<option value="${cc}">${_regionOptionLabel(cc)}</option>`).join('');
  sel.value = systemConfig?.general?.region ?? '01';
  _refreshChannelOptions();
}

// Enable 12-13 in the mesh channel dropdown only when the region allows them. A selected channel above the region's
// top stays selected (it is what the boards hold), marked, and the push refuses it (_pushRowProblem) rather than this
// moving the fleet to another channel unasked.
function _refreshChannelOptions() {
  const max = WCBParser.regionMaxChannel(document.getElementById('g-region')?.value ?? '01');
  const sel = document.getElementById('g-meshch');
  if (!sel) return;
  for (const o of sel.options) o.disabled = parseInt(o.value, 10) > max && o.value !== sel.value;
  const over = (parseInt(sel.value, 10) || 1) > max;
  sel.style.borderColor = over ? 'var(--red)' : '';
  sel.title = over ? `Channel ${sel.value} is outside this region (1–${max}): pick another channel or region` : '';
}

function onRegionChange() {
  const cc = document.getElementById('g-region')?.value || '01';
  systemConfig.general.region = cc;
  for (const n in boardConfigs) boardConfigs[n].region = cc;
  _refreshChannelOptions();
  const ch = parseInt(document.getElementById('g-meshch')?.value, 10) || 1;
  if (ch > WCBParser.regionMaxChannel(cc) && !_mirroringGeneral)
    showToast(`Region ${cc} allows channels 1–${WCBParser.regionMaxChannel(cc)}: the mesh is on ${ch}. Pick another channel before pushing.`, 'warning', 8000);
  updateGeneralBaseline();
  _notifyGeneralChanged();
}

function onChanSyncChange() {
  const on = (document.getElementById('g-chsync')?.value ?? 'on') !== 'off';
  systemConfig.general.chanSync = on;
  for (const n in boardConfigs) boardConfigs[n].chanSync = on;
  for (const n in boardConfigs) {   // a Join note says what happens when its network is on another channel
    const mode = document.querySelector(`input[name="b${n}-wifi"]:checked`)?.value;
    if (mode) updateWifiVisibility(n, mode);
  }
  updateGeneralBaseline();
  _notifyGeneralChanged();
}

// The General MAC octet fields, on blur: anything but 0-2 hex digits turns the field red with an error; a single digit
// is padded ('5' -> '05') and mirrored into the config the input handler already updated. This only marks the field:
// a push checks the octets again itself (_pushMacOctets), since nothing stops one with the field still red.
function validateMacOctet(input) {
  const val = input.value.trim().toUpperCase();
  if (!/^[0-9A-F]{0,2}$/.test(val)) {
    input.style.borderColor = 'var(--red)';
    showToast(`Invalid hex value "${val}" — must be 00–FF`, 'error');
    return;
  }
  input.style.borderColor = '';
  if (val.length === 1) {
    input.value = '0' + val;
    _mirrorGeneral(onGeneralMacChange);   // the '5' was already announced as a pending change; no second toast
  }
}

// The General MAC octets as a push sends them, [octet2, octet3]: two hex digits each, a single digit padded, empty
// '00' (as the push has always defaulted). null, with a toast naming the octet, when either is not hex - a push of
// ?MAC,2,ZZ is refused by the firmware, so such a push must send nothing at all.
function _pushMacOctets(n) {
  const bad = _badMacOctet();
  if (bad) {
    showToast(`WCB ${n}: MAC octet ${bad.k} "${bad.v}" is not a hex value 00–FF — fix it in General first. Nothing was sent.`, 'error', 8000);
    return null;
  }
  return [2, 3].map(k => (document.getElementById(`g-mac${k}`)?.value ?? '').trim().toUpperCase().padStart(2, '0'));
}

// The first General MAC octet that is not 0-2 hex digits, as { k, v }, or null. Push All asks once, before any board
// starts (boardGoAll), so a bad octet is one message rather than one per board.
function _badMacOctet() {
  for (const k of [2, 3]) {
    const v = (document.getElementById(`g-mac${k}`)?.value ?? '').trim().toUpperCase();
    if (!/^[0-9A-F]{0,2}$/.test(v)) return { k, v };
  }
  return null;
}

// What a push of board n must refuse before anything is sent, as { reason } with the toast already shown, or null.
// boardGo and boardGoRemote ask once the page is synced into the config (config.kyber, config.sequences).
//  - Kyber Local with no port: S1 and S2 both held by other features (updateKyberPortDropdown says "S1 and S2 both in
//    use"), so the select reads back no port, and the ?KYBER,LOCAL emit's fallback (parser.js, `|| 2`) would claim S2
//    over the device there.
//  - A sequence with IF inside a ;t or ;w payload, refused as TEST and SAVE/UPDATE refuse it (validateSequenceValue):
//    the firmware rejects it as a timer payload. Only a row the push would send - one that differs from what the
//    board holds - is checked.
//  - The access token and the mesh channel against the region, below.
function _pushRowProblem(n, config, baseline) {
  if (config.kyber?.mode === 'local' && !config.kyber.port) {
    showToast(`WCB ${n}: Kyber is set to Local, but S1 and S2 are both in use — free one of them for the Kyber, or set Kyber to None. Nothing was sent.`, 'error', 10000);
    return { reason: 'Kyber Local has no free port (S1 and S2 both in use) — nothing was sent' };
  }
  const held = new Map((baseline?.sequences ?? []).map(s => [s.key, s.value]));
  const seq  = (config.sequences ?? []).find(s => held.get(s.key) !== s.value && SEQ_EMBEDDED_IF_RES.some(re => re.test(s.value)));
  if (seq) {
    showToast(`WCB ${n}: sequence "${seq.key}" — IF cannot be embedded in a ;t or ;w payload — the firmware rejects it. Put the IF before the token: IF,cond^;t500^cmd  /  IF,cond^;w2,cmd. Nothing was sent.`, 'error', 10000);
    return { reason: `sequence "${seq.key}" has IF inside a ;t or ;w payload — nothing was sent` };
  }
  //  - A WebSocket token the firmware would refuse (WCBParser.wifiTokenProblem is its rule): the board would keep its
  //    old token, or none, while the baseline recorded this one.
  const tokProblem = config.wifiToken ? WCBParser.wifiTokenProblem(config.wifiToken) : null;
  if (tokProblem) {
    showToast(`WCB ${n}: ${tokProblem}. Nothing was sent.`, 'error', 10000);
    return { reason: `invalid access token (${tokProblem}) — nothing was sent` };
  }
  //  - A mesh channel above the General region's top (12-13 in a 1-11 region): the board refuses the ?WCBCH, so this
  //    board would stay where it is while the rest of the fleet moved.
  const cc = document.getElementById('g-region')?.value || '01';
  const ch = parseInt(document.getElementById('g-meshch')?.value, 10) || 1;
  if (ch > WCBParser.regionMaxChannel(cc)) {
    showToast(`WCB ${n}: mesh channel ${ch} is outside region ${cc} (1–${WCBParser.regionMaxChannel(cc)}). Pick another channel or region. Nothing was sent.`, 'error', 10000);
    return { reason: `mesh channel ${ch} is outside region ${cc} — nothing was sent` };
  }
  return null;
}

// srcEl is the General input the user just typed into (index.html passes `this`). Only a user's edit is checked
// (WCBParser.commandCharProblem): the pull paths and the boot-banner sniffer call this with no argument to mirror the
// characters a board ALREADY uses, and a board still on a delimiter the firmware now refuses (',' from an older
// firmware) must be shown as it is, not "corrected" by a push. A refused character is put back to the one in use.
function onGeneralCmdCharChange(srcEl) {
  const field = { 'g-delimiter': 'delimiter', 'g-funcchar': 'funcChar', 'g-cmdchar': 'cmdChar' }[srcEl?.id];
  // Empty is a field being retyped (maxlength 1: the old character goes first); it means the default, as it always
  // has, and the character that follows is checked.
  if (field && srcEl.value !== '') {
    const dom   = (id, dflt) => document.getElementById(id)?.value || dflt;
    const chars = { delimiter: dom('g-delimiter', '^'), funcChar: dom('g-funcchar', '?'), cmdChar: dom('g-cmdchar', ';') };
    const why   = WCBParser.commandCharProblem(field, chars);
    if (why) {
      srcEl.value = systemConfig.general[field] || { delimiter: '^', funcChar: '?', cmdChar: ';' }[field];
      showToast(`${why}. Kept '${srcEl.value}'.`, 'error', 8000);
      return;
    }
  }
  systemConfig.general.delimiter = document.getElementById('g-delimiter').value || '^';
  systemConfig.general.funcChar  = document.getElementById('g-funcchar').value  || '?';
  systemConfig.general.cmdChar   = document.getElementById('g-cmdchar').value   || ';';
  for (const n in boardConfigs) {
    boardConfigs[n].delimiter = systemConfig.general.delimiter;
    boardConfigs[n].funcChar  = systemConfig.general.funcChar;
    boardConfigs[n].cmdChar   = systemConfig.general.cmdChar;
  }
  updateGeneralBaseline();
  _notifyGeneralChanged();
}

// Keep generalBaseline in sync whenever the user edits general fields in the UI,
// so a subsequent board-reboot + auto-pull doesn't falsely report a mismatch.
function updateGeneralBaseline() {
  if (!generalBaseline) return;
  generalBaseline.fields = extractGeneralFields(systemConfig.general);
}

function onETMToggle() {
  const enabled   = document.getElementById('g-etm-enabled').checked;
  const etmDetail = document.getElementById('etm-detail');
  systemConfig.general.etm.enabled = enabled;
  if (appMode === 'advanced' && enabled) etmDetail.classList.add('visible');
  else etmDetail.classList.remove('visible');
  for (const n in boardConfigs) boardConfigs[n].etm.enabled = enabled;
  updateGeneralBaseline();
  _notifyGeneralChanged();
}

function onETMChecksumToggle() {
  const enabled = document.getElementById('g-etm-chksm')?.checked ?? true;
  systemConfig.general.etm.checksumEnabled = enabled;
  for (const n in boardConfigs) boardConfigs[n].etm.checksumEnabled = enabled;
  updateGeneralBaseline();
  _notifyGeneralChanged();
}

function onGeneralETMChange() {
  const timeout = parseInt(document.getElementById('g-etm-timeout')?.value) || 500;
  const hb      = parseInt(document.getElementById('g-etm-hb')?.value)      || 10;
  // Fallbacks must match the firmware defaults AND survive its clamps, or the value can never
  // round-trip: the board clamps message count to 10-200, so a Wizard fallback of 3 was pushed,
  // silently raised to 10 by the firmware, and read back as a difference on the very next pull.
  const miss    = parseInt(document.getElementById('g-etm-miss')?.value)     || 5;
  const boot    = parseInt(document.getElementById('g-etm-boot')?.value)     || 2;
  const count   = Math.min(200, Math.max(10,
                  parseInt(document.getElementById('g-etm-count')?.value)    || 20));
  // 0 is a legal delay (the firmware takes 0-5000 ms and refuses anything else), so `|| 100` made a typed 0 into
  // 100 - and since every ETM input runs this handler, an edit to any other ETM field rewrote a board's 0 as 100.
  const delayIn = parseInt(document.getElementById('g-etm-delay')?.value);
  const delay   = Number.isNaN(delayIn) ? 100 : Math.min(5000, Math.max(0, delayIn));

  systemConfig.general.etm.timeoutMs        = timeout;
  systemConfig.general.etm.heartbeatSec     = hb;
  systemConfig.general.etm.missedHeartbeats = miss;
  systemConfig.general.etm.bootHeartbeatSec = boot;
  systemConfig.general.etm.messageCount     = count;
  systemConfig.general.etm.messageDelayMs   = delay;

  for (const n in boardConfigs) {
    boardConfigs[n].etm.timeoutMs        = timeout;
    boardConfigs[n].etm.heartbeatSec     = hb;
    boardConfigs[n].etm.missedHeartbeats = miss;
    boardConfigs[n].etm.bootHeartbeatSec = boot;
    boardConfigs[n].etm.messageCount     = count;
    boardConfigs[n].etm.messageDelayMs   = delay;
  }
  updateGeneralBaseline();
  _notifyGeneralChanged();
}

// ─── Controller (network-wide: NaviCore | Kyber | None) ───────────
// One animation controller drives the system. NaviCore and Kyber are mutually
// exclusive, so this is a single global choice in General Settings; each WCB
// then picks its participation in the relevant per-board section. The choice is
// UI state — it maps onto the firmware via per-board specialPeer (NaviCore) and
// kyber.mode (Kyber).

// Per-controller stash of board roles, so switching controllers resets to a
// clean slate but flipping back restores what you had — UNTIL you push, which
// commits the current state and clears the stash.
let controllerRoleHistory = { navicore: null, kyber: null };

function _snapshotControllerState() {
  const boards = {};
  for (const n in boardConfigs) boards[n] = JSON.parse(JSON.stringify(boardConfigs[n].kyber));
  return {
    boards,
    specialPeer:   !!systemConfig.general.specialPeer,
    specialPeerId: systemConfig.general.specialPeerId ?? 20,
  };
}

function _restoreControllerState(snap) {
  for (const n in boardConfigs) {
    if (snap.boards[n]) boardConfigs[n].kyber = JSON.parse(JSON.stringify(snap.boards[n]));
  }
  systemConfig.general.specialPeer   = snap.specialPeer;
  systemConfig.general.specialPeerId = snap.specialPeerId;
}

function _resetAllBoardRoles() {
  for (const n in boardConfigs) {
    const cfg = boardConfigs[n];
    if (cfg.type === 'client') continue;
    cfg.kyber.mode = 'none';
    cfg.kyber.port = null;
    cfg.kyber.marcduinoPort = null;
    cfg.kyber.targets = [];
  }
}

// Reconcile the auto-set Kyber serial-port labels with the board's current
// kyber.mode. Switching the controller away from Kyber must not leave orphaned
// "Kyber Maestro"/"Kyber Marcuino" labels (they'd push stale values to NVS);
// switching back to a restored local Kyber must re-apply them. Custom labels
// are never touched. evaluatePortClaims() re-derives claimedBy from the new mode.
function _reconcileKyberPortLabels(cfg) {
  const local = cfg.kyber.mode === 'local';
  for (let i = 0; i < cfg.serialPorts.length; i++) {
    const sp = cfg.serialPorts[i];
    const portNum = i + 1;
    if (local && cfg.kyber.port === portNum) {
      if (!sp.label) sp.label = 'Kyber Maestro';
    } else if (local && cfg.kyber.marcduinoPort === portNum) {
      if (!sp.label) sp.label = 'Kyber Marcuino';
    } else if (sp.label === 'Kyber Maestro' || sp.label === 'Kyber Marcuino') {
      sp.label = '';   // orphaned auto-label — clear so it isn't pushed
    }
  }
  WCBParser.evaluatePortClaims(cfg);
}

// Apply the controller's implied network flags to every WCB config and refresh
// every board's UI (radios, section visibility, status). Only called on a real
// controller switch (onControllerChange), so it also flags genuinely-changed
// boards 'unsaved' — otherwise their per-board Push buttons would stay green.
function _applyControllerToBoards() {
  const ctrl = systemConfig.general.controller || 'none';
  const usingNavi = ctrl === 'navicore';
  for (const n in boardConfigs) {
    if (boardConfigs[n].type === 'client') continue;
    boardConfigs[n].specialPeer   = usingNavi;
    boardConfigs[n].specialPeerId = systemConfig.general.specialPeerId ?? 20;
    _reconcileKyberPortLabels(boardConfigs[n]);
  }
  systemConfig.general.specialPeer = usingNavi;
  for (const n in boardConfigs) {
    populateUIFromConfig(n, boardConfigs[n]);
    if (boardConfigs[n].type === 'client') continue;
    const base = boardBaselines[n];
    const changed = !base
      || base.specialPeer !== boardConfigs[n].specialPeer
      || (base.kyber?.mode) !== boardConfigs[n].kyber.mode;
    if (changed) updateBoardStatusBadge(n, 'unsaved');
  }
  refreshControllerUI();
}

// Highlight the selected segmented chip and show the NaviCore ID only for NaviCore.
function refreshControllerUI() {
  const ctrl = systemConfig.general.controller || 'none';
  document.querySelectorAll('#g-controller-seg .ctrl-opt').forEach(btn => {
    btn.classList.toggle('selected', btn.dataset.controller === ctrl);
  });
  const detail = document.getElementById('g-navicore-detail');
  if (detail) detail.style.display = (ctrl === 'navicore') ? '' : 'none';
  const idEl = document.getElementById('g-navicore-id');
  if (idEl) idEl.value = systemConfig.general.specialPeerId ?? 20;
}

function onControllerChange(newType) {
  const oldType = systemConfig.general.controller || 'none';
  if (newType === oldType) return;

  // Stash the outgoing controller's per-board roles so flipping back restores them.
  if (oldType === 'navicore' || oldType === 'kyber') {
    controllerRoleHistory[oldType] = _snapshotControllerState();
  }

  systemConfig.general.controller = newType;

  // Restore the new controller's stashed roles if we have them, else clean slate.
  if ((newType === 'navicore' || newType === 'kyber') && controllerRoleHistory[newType]) {
    _restoreControllerState(controllerRoleHistory[newType]);
  } else {
    _resetAllBoardRoles();
    if (newType === 'navicore' && !systemConfig.general.specialPeerId) {
      systemConfig.general.specialPeerId = 20;
    }
  }

  _applyControllerToBoards();
  updateGeneralBaseline();
  _notifyGeneralChanged();
}

// Derive the global controller from the current board configs (used on load/pull).
function deriveControllerFromBoards() {
  let hasNavi = false, hasKyber = false, naviId = null;
  for (const n in boardConfigs) {
    const c = boardConfigs[n];
    if (c.specialPeer) { hasNavi = true; naviId = c.specialPeerId ?? naviId; }
    if (c.kyber?.mode === 'local' || (c.kyber?.mode === 'remote' && !c.specialPeer)) hasKyber = true;
  }
  systemConfig.general.controller = hasNavi ? 'navicore' : (hasKyber ? 'kyber' : 'none');
  if (naviId) systemConfig.general.specialPeerId = naviId;
}

function onNavicoreIdChange() {
  const id = parseInt(document.getElementById('g-navicore-id')?.value) || 20;
  systemConfig.general.specialPeerId = id;
  for (const n in boardConfigs) {
    if (boardConfigs[n].type === 'client') continue;
    boardConfigs[n].specialPeerId = id;
  }
  refreshAllNavicoreStatus();
  updateGeneralBaseline();
  _notifyGeneralChanged();
}

// ─── General Settings Conflict Helpers ────────────────────────────
// The WCB quantity is one of them: every push writes General's into the board (boardGo, boardGoRemote), so a second
// board on another quantity was pushed the first board's with no word - a label edit sent ?WCBQ too (W-16).
const GENERAL_FIELD_LABELS = {
  wcbQuantity:    'WCB Quantity',
  meshChannel:    'Mesh Channel',
  region:         'Region',
  chanSync:       'Channel Sync',
  espnowPassword: 'ESP-NOW Password',
  macOctet2:      'MAC Octet 2',
  macOctet3:      'MAC Octet 3',
  delimiter:      'Command Delimiter',
  funcChar:       'Local Function ID',
  cmdChar:        'Command Character',
  etmEnabled:     'ETM Enabled',
  etmTimeout:     'ETM Timeout (ms)',
  etmHb:          'ETM Heartbeat Interval (sec)',
  etmMiss:        'ETM Missed Heartbeats',
  etmBoot:        'ETM Boot Heartbeat (sec)',
  etmCount:       'ETM Message Count',
  etmDelay:       'ETM Message Delay (ms)',
  etmChecksum:    'ETM Checksum',
  navicoreEnabled:'NaviCore',
  navicoreId:     'NaviCore ID',
};

function extractGeneralFields(config) {
  return {
    wcbQuantity:    config.wcbQuantity             ?? 1,
    meshChannel:    config.meshChannel             ?? 1,
    region:         config.region                  ?? '01',
    chanSync:       config.chanSync                !== false,
    espnowPassword: config.espnowPassword          ?? '',
    macOctet2:      config.macOctet2               ?? '00',
    macOctet3:      config.macOctet3               ?? '00',
    delimiter:      config.delimiter               ?? '^',
    funcChar:       config.funcChar                ?? '?',
    cmdChar:        config.cmdChar                 ?? ';',
    etmEnabled:     config.etm?.enabled            ?? false,
    etmTimeout:     config.etm?.timeoutMs          ?? 500,
    etmHb:          config.etm?.heartbeatSec       ?? 10,
    etmMiss:        config.etm?.missedHeartbeats   ?? 5,
    etmBoot:        config.etm?.bootHeartbeatSec   ?? 2,
    etmCount:       config.etm?.messageCount       ?? 20,
    etmDelay:       config.etm?.messageDelayMs     ?? 100,
    etmChecksum:    config.etm?.checksumEnabled    ?? true,
    navicoreEnabled:config.specialPeer             ?? false,
    navicoreId:     config.specialPeerId           ?? 20,
  };
}

function getGeneralMismatches(a, b) {
  return Object.keys(GENERAL_FIELD_LABELS)
    .filter(k => String(a[k]) !== String(b[k]))
    .map(k => ({ key: k, label: GENERAL_FIELD_LABELS[k], aVal: a[k], bVal: b[k] }));
}

// Returns true when a freshly-flashed (factory-default) board sends back its
// default network credentials.  These will always differ from a configured
// generalBaseline, but there's no real conflict — the board just hasn't had its
// settings pushed yet.  Suppressing the mismatch modal for these values avoids
// a spurious warning after every flash/erase cycle.
//
// Detection strategy: factory firmware always ships with MAC octets 00:00.
// That is the reliable marker — the factory ESP-NOW password is the non-blank
// string "change_me_or_risk_takeover", so we cannot use a blank-password check.
function isDefaultNetworkSettings(fields) {
  const blankish = v => !v || v === '0' || v === '00' || v === 0;
  return blankish(fields.macOctet2) && blankish(fields.macOctet3);
}

// Write a set of extracted general fields back into a board's config object so
// the diff engine will see it as unsaved and allow a push to sync the board.
function applyGeneralFieldsToBoardConfig(n, fields) {
  const cfg = boardConfigs[n];
  if (!cfg) return;
  cfg.wcbQuantity    = fields.wcbQuantity;
  cfg.meshChannel    = fields.meshChannel;
  cfg.region         = fields.region;
  cfg.chanSync       = fields.chanSync;
  cfg.espnowPassword = fields.espnowPassword;
  cfg.macOctet2      = fields.macOctet2;
  cfg.macOctet3      = fields.macOctet3;
  cfg.delimiter      = fields.delimiter;
  cfg.funcChar       = fields.funcChar;
  cfg.cmdChar        = fields.cmdChar;
  if (cfg.etm) {
    cfg.etm.enabled          = fields.etmEnabled;
    cfg.etm.timeoutMs        = fields.etmTimeout;
    cfg.etm.heartbeatSec     = fields.etmHb;
    cfg.etm.missedHeartbeats = fields.etmMiss;
    cfg.etm.bootHeartbeatSec = fields.etmBoot;
    cfg.etm.messageCount     = fields.etmCount;
    cfg.etm.messageDelayMs   = fields.etmDelay;
    cfg.etm.checksumEnabled  = fields.etmChecksum;
  }
  if (cfg.type !== 'client') {
    cfg.specialPeer   = fields.navicoreEnabled;
    cfg.specialPeerId = fields.navicoreId;
  }
}

// ─── Board Field Handlers ─────────────────────────────────────────
function onBoardFieldChange(n) {
  _notifyBoardChanged(n);
  updateBoardStatusBadge(n, 'unsaved');
}

function boardUpdateFW(n) {
  if (remoteRelayForBoard[n]) {
    showToast('🔌 Connect via USB to update firmware — not available over wireless relay', 'warning');
    return;
  }
  boardGo(n, { mode: 'update' });
}

// Base64-encode a Uint8Array (small chunks only — fine for ≤1 KB OTA frames).
function _u8ToBase64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}

// Adaptive OTA entry point: stream over USB serial if the board is directly
// connected, or wirelessly over ESP-NOW via its relay if it's remote.
// Format an elapsed firmware-update duration (ms): "12.3s" under a minute, else "M:SS".
function _fmtDur(ms) {
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  // Round to whole seconds FIRST, then split — otherwise a value like 119.6s would
  // Math.round(59.6)→60 and render "1:60" instead of "2:00".
  const total = Math.round(s);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function boardOta(n) {
  if (remoteRelayForBoard[n]) return boardOtaRelay(n);
  return boardOtaSerial(n);
}

// ─── OTA over USB serial (Phase 1 of ESP-NOW relay OTA) ─────────────────────
// Streams the REAL firmware bin to the board's INACTIVE OTA slot via the
// ?OTALOCAL,* commands — writing through the running firmware, so it needs NO
// bootloader / download mode / BOOT button / auto-reset (the exact thing that
// fails on Macs and button-less boards). ACK-paced for reliable flow control.
// Faster USB serial rate for the OTA byte transfer. The 115200 terminal rate is the
// throughput bottleneck (a base64 app image over 115200 is minutes). Both sides switch
// for the transfer, and the board returns to 115200 after it (END reboots it; ABORT and
// its 30 s session timeout restore it). 115200 here disables the raise.
// A raised rate is proved before any DATA goes out: the board must answer STATUS at it.
// One that gets no answer is not used again on that port. On macOS, Apple's own CH34x
// driver (no WCH driver installed) carries 460800 and 1000000 to a CH9102 but nothing at
// all at 921600 (HIL, 2026-10-09). The board then stays at the raised rate until its
// session timeout (30 s from BEGIN), so the Wizard waits that out without sending - bytes
// at the wrong rate arrive as junk lines, which a WCB broadcasts as text - and then begins
// again one rate lower. The rate that worked is remembered per USB vendor/product id.
const OTA_XFER_BAUD = 921600;
const OTA_XFER_FALLBACKS = [460800];       // tried in order when a faster rate fails its proof
let OTA_SESSION_TIMEOUT_MS = 30000;        // the board's session timeout, from BEGIN (WCB_OTA.cpp); a spec shortens it
const OTA_BAUD_PROOF_MS = 1500;            // how long the board gets to answer STATUS at a raised rate

// A board's partition table is whatever its last USB flash wrote. OTA carries a new version
// onto the board without touching the table, so the version it reports says nothing about it.
// Releases before 6.1.0 shipped ESP32's default table (two 1.25 MB app slots), and so does an
// Arduino IDE upload on the Default scheme: such a board can OTA its way to 6.2.1 (which fit,
// by 11 KB) and then refuse 7.x at BEGIN. Only a USB flash rewrites the table - the flasher's
// migration check does it and keeps NVS - so say that, not the raw size line.
const OTA_LEGACY_SLOT_BYTES = 0x140000;    // the default table's app slot (1310720)
const _otaMB = (b) => (b / 1048576).toFixed(2);
const OTA_LEGACY_FIX = 'OTA cannot change a board\'s partition layout: update it once over USB with Update FW ' +
                       '(its config is kept). OTA works again after that.';

function _otaBaudKey(conn) {
  try {
    const i = conn?.port?.getInfo?.() || {};
    return i.usbVendorId != null ? `wcbOtaBaud:${i.usbVendorId}:${i.usbProductId}` : null;
  } catch (_) { return null; }
}

// The transfer rates to try on this connection, fastest first, capped at the rate this
// browser last found that kind of USB bridge to carry (none above 115200: no raise).
function _otaBaudLadder(conn) {
  const all = [OTA_XFER_BAUD, ...OTA_XFER_FALLBACKS].filter((r) => r !== 115200);
  const k = _otaBaudKey(conn);
  let cap = NaN;
  if (k) { try { cap = parseInt(localStorage.getItem(k), 10); } catch (_) { cap = NaN; } }
  return Number.isFinite(cap) ? all.filter((r) => r <= cap) : all;
}

function _otaBaudRemember(conn, rate) {
  const k = _otaBaudKey(conn);
  if (k) { try { localStorage.setItem(k, String(rate)); } catch (_) {} }
}

async function boardOtaSerial(n) {
  const conn = boardConnections[n];
  if (remoteRelayForBoard[n]) { showToast('OTA-over-serial needs a direct USB connection', 'warning'); return; }
  if (!conn?.isConnected())   { showToast('Connect the board via USB first', 'error'); return; }

  const btn = document.getElementById(`b${n}-btn-ota-serial`);
  const fc  = _liveFuncChar(n);
  const cmd = (s) => `${fc}OTALOCAL,${s}`;
  let bumped = false;   // did we raise the serial baud for the transfer? (restore on error)

  try {
    if (btn) { btn.disabled = true; btn.textContent = 'OTA…'; }
    setFlashUI(n, true);
    // Claim the port for the OTA so the 12 s mesh-discovery tick (and any other
    // _otaInProgress-gated pull) won't inject ?WDP,DUMP into the transfer — doubly
    // important now that the transfer runs at a raised baud. Mirrors the relay path.
    _otaInProgress.add(n);
    const _t0 = performance.now();
    setFlashStatus(n, 'Reading board…');
    termLog(n, '[OTA] starting OTA over USB serial…', 'sys');

    // 1) Ask the board its chip family so we fetch the matching image (the
    //    firmware also guards against a mismatch at BEGIN — this just avoids it).
    const status = await conn.sendAndCollect(cmd('STATUS'), 4000, 'Session:');
    const fm = status.match(/family\s+(\d)/i);
    if (!fm) throw new Error('could not read chip family (?OTALOCAL,STATUS) — is this OTA-capable firmware?');
    const family     = parseInt(fm[1]);
    const binaryType = family === 1 ? 'ESP32S3' : 'ESP32';
    termLog(n, `[OTA] board chip family ${family} → ${binaryType} image`, 'sys');

    // 2) Fetch the REAL firmware (same source the normal flasher uses).
    setFlashStatus(n, `Loading ${binaryType} firmware…`);
    const fw = await getBinaryData(binaryType, (m) => termLog(n, m, 'sys'));
    const appImg = fw.images.find(i => i.address === 0x10000);
    if (!appImg) throw new Error('app image (0x10000) missing from firmware bundle');
    const bytes = new Uint8Array(appImg.buf);
    const total = bytes.length;
    termLog(n, `[OTA] image ${total} bytes`, 'sys');

    // 3) BEGIN — board validates chip family + partition size, esp_ota_begin.
    setFlashStatus(n, 'Starting OTA…');
    let beganAt = 0;
    const begin = async () => {
      const beginResp = await conn.sendAndCollect(cmd(`BEGIN,${total},${family}`), 8000, '[OTA:BEGIN,');
      if (!/\[OTA:BEGIN,OK,/.test(beginResp)) {
        const why  = beginResp.match(/\[OTA\][^\r\n]*/)?.[0];
        const slot = parseInt(why?.match(/exceeds partition '[^']*' \((\d+) B\)/)?.[1], 10);
        if (slot > 0 && total > slot)
          throw new Error(`this board has the old partition layout: ${_otaMB(slot)} MB firmware slots, too small ` +
                          `for this ${_otaMB(total)} MB image. ${OTA_LEGACY_FIX}`);
        throw new Error('board rejected OTA BEGIN — ' + (why || 'see terminal'));
      }
      beganAt = performance.now();   // the board's session timeout runs from here
    };
    await begin();

    // 3b) Raise the transfer baud (best-effort). Only AFTER BEGIN, so the board's 30 s
    //     OTA timeout will restore its baud if anything strands the session. The board
    //     acks BAUD at 115200, then switches its UART; we switch ours after the ack.
    //     If the browser can't change baud live, we silently stay at 115200.
    if (OTA_XFER_BAUD !== 115200 && conn._shared) {
      // Shared-hub port: setBaud() needs the raw SerialPort, which the hub owns, so the
      // whole transfer runs at 115200 — minutes, not seconds. Say so up front; a silent
      // 2.5-minute upload reads as a stall and gets cancelled.
      termLog(n, '[OTA] shared port — transfer runs at 115200; expect a few minutes', 'sys');
    }
    if (OTA_XFER_BAUD !== 115200 && conn.port && typeof conn.port.reconfigure === 'function') {
      const ladder = _otaBaudLadder(conn);
      for (let i = 0; i < ladder.length; i++) {
        const rate = ladder[i];
        const br = await conn.sendAndCollect(cmd(`BAUD,${rate}`), 3000, '[OTA:BAUD,');
        if (!/\[OTA:BAUD,OK,/.test(br)) {
          // Board declined (old firmware / no active session) — both sides stay at 115200.
          termLog(n, '[OTA] board declined baud raise — staying at 115200', 'sys');
          break;
        }
        // The board switches its UART the instant it ACKs — independent of us — so once
        // we see OK we are COMMITTED. Set `bumped` BEFORE switching our side so a setBaud
        // failure runs the outer catch's 115200 restore, and make that failure FATAL:
        // streaming DATA at 115200 into a board now at a raised rate just garbles + stalls,
        // so abort immediately rather than silently continuing at a mismatched baud.
        bumped = true;
        await sleep(40);                     // let the board finish switching its UART
        try {
          await conn.setBaud(rate);          // switch our side to match
        } catch (e) {
          throw new Error(`could not match the board's raised baud (${e?.message ?? e}) — aborting OTA`);
        }
        // Prove the rate before streaming: the board must answer STATUS at it.
        const proof = await conn.sendAndCollect(cmd('STATUS'), OTA_BAUD_PROOF_MS, 'Session:');
        if (/Session:\s+ACTIVE/.test(proof)) {
          _otaBaudRemember(conn, rate);
          termLog(n, `[OTA] transfer baud raised to ${rate}`, 'sys');
          break;
        }
        // No answer: this USB serial driver cannot carry `rate` to this bridge. Back to
        // 115200 on our side, and wait out the board's session timeout without sending;
        // the timeout restores the board to 115200 and ends the session.
        const next = ladder[i + 1] ?? 115200;
        _otaBaudRemember(conn, next);
        try { await conn.setBaud(115200); } catch (_) {}
        bumped = false;
        const waitMs = Math.max(0, beganAt + OTA_SESSION_TIMEOUT_MS + 1500 - performance.now());
        termLog(n, `[OTA] no answer at ${rate} — this USB serial driver cannot carry it; waiting ` +
                   `${Math.ceil(waitMs / 1000)} s for the board to return to 115200, then trying ${next}`, 'sys');
        setFlashStatus(n, `No answer at ${rate} — waiting for the board…`);
        await sleep(waitMs);
        // The failed proof reached the board as junk bytes with no line end; the board keeps
        // them, and they would prefix the next command so it was not recognised. A bare CR
        // ends that line first.
        try { await conn.send('\r'); } catch (_) {}
        await sleep(200);
        const idle = await conn.sendAndCollect(cmd('STATUS'), 4000, 'Session:');
        if (!/Session:\s+idle/.test(idle))
          throw new Error(`the board did not return to 115200 after the failed ${rate} raise — unplug it, reconnect and retry`);
        await begin();                       // the timeout ended the session
      }
    }

    // 4) Stream chunks, ACK-paced. The board's ACK/NAK carries the authoritative
    //    write cursor; we always follow it (rewind on NAK).
    const CHUNK = 1024;
    let offset = 0, stalls = 0, peak = 0;
    while (offset < total) {
      const slice = bytes.subarray(offset, Math.min(offset + CHUNK, total));
      const resp  = await conn.sendAndCollect(cmd(`DATA,${offset},${_u8ToBase64(slice)}`), 6000, '[OTA:');
      const m = resp.match(/\[OTA:(ACK|NAK),(\d+)\]/);
      const cursor = m ? parseInt(m[2]) : -1;
      // Cursor collapsed to 0 after real progress → the board's session timed out
      // (it was too busy mid-flash to write for 30 s). Restreaming from 0 can't
      // succeed, so fail fast with a clear message instead of spinning.
      if (cursor === 0 && peak > CHUNK) {
        throw new Error(`board lost the OTA session at ${peak} bytes (timed out — likely too busy mid-flash); retry the OTA`);
      }
      // No ACK in the 6 s window, a NAK, or a non-advancing cursor → the board was
      // momentarily too busy to process this chunk. A busy board (ETM + HCR polls +
      // controller traffic) can stall its loop() for a few seconds, and the old
      // code aborted on the FIRST miss. Retry from the board's reported cursor
      // instead — the write core is idempotent (a dup/gap is rejected with the
      // real cursor) — and back off so a slow board gets time to catch up rather
      // than being flooded. The board's 30 s session timeout still bounds a board
      // that's truly wedged.
      if (!m || m[1] === 'NAK' || cursor <= offset) {
        if (++stalls > 60) throw new Error(`OTA stalled at ${offset} (no progress after retries — board not keeping up)`);
        if (cursor >= 0) { termLog(n, `[OTA] gap — resyncing to ${cursor}`, 'sys'); offset = cursor; }
        await sleep(Math.min(stalls * 50, 600));
        continue;
      }
      stalls = 0;
      offset = cursor;                       // ACK: advance to the board's confirmed cursor
      if (offset > peak) peak = offset;
      updateFlashBar(n, offset, total);
      setFlashStatus(n, `Uploading… ${Math.round(offset / total * 100)}% • ${_fmtDur(performance.now() - _t0)}`);
    }

    // 5) END — board verifies (SHA) + sets boot partition + reboots.
    setFlashStatus(n, 'Verifying…');
    const endResp = await conn.sendAndCollect(cmd('END'), 12000, '[OTA:END,');
    if (!/\[OTA:END,OK\]/.test(endResp))
      throw new Error('OTA verify/finalize failed — ' + (endResp.match(/\[OTA\][^\r\n]*/)?.[0] || 'see terminal'));

    // Verified + rebooting into 115200; the closeForReconnect/reconnect below reopens
    // the port at 115200, so our baud resets with no explicit restore on this path.
    bumped = false;

    // END,OK means the board switched boot slots and is rebooting NOW. Manage the
    // reconnect ourselves like the flash / config-reboot paths instead of a blind
    // delayed pull: a UART-bridge board keeps its port open across the reboot (so
    // _startReading never errors and never reconnects on its own), and the old
    // fixed 6 s pull often fired before the rebooted firmware finished WiFi/ESP-NOW
    // init — it failed silently with nothing to retry, so the board never came back
    // in the UI. Set _rebootManaged synchronously (NO await before it) so
    // _startReading can't race its own reconnect if the port does drop.
    conn._rebootManaged = true;
    const _el = _fmtDur(performance.now() - _t0);
    termLog(n, `[OTA] ✅ verified in ${_el} — board rebooting into new firmware`, 'sys');
    setFlashStatus(n, 'Rebooting…');
    showToast(`WCB ${n}: OTA complete in ${_el} — rebooting`, 'success');

    if (conn._shared) {
      // Shared-hub path: the hub owns the port and this conn's this.port is null, so
      // reconnect() returns false immediately (its first statement is `if (!this.port)
      // return false`) and the card would stick at "Not connected" after a SUCCESSFUL
      // OTA. A UART-bridge WCB keeps USB up through a software reboot anyway, so the
      // hub's read loop just resumes on the same live port — stay Connected and only
      // wait for the firmware to answer again. Mirrors boardGo's reboot path.
      conn._rebootManaged = false;
      termLog(n, '[OTA] board rebooting on the shared port — waiting for new firmware…', 'sys');
      (async () => {
        const ready = await waitForBoardReady(n, conn);
        if (ready) {
          showToast(`WCB ${n} back online — new firmware`, 'success');
          boardPull(n).catch(() => {});
        } else {
          termLog(n, '[OTA] board did not answer after reboot — pull manually', 'err');
        }
      })();
    } else {
      await conn.closeForReconnect();   // clean teardown so reconnect() reopens fresh
      updateConnectionUI(n, false);
      termLog(n, '[OTA] board rebooting — reconnecting…', 'sys');

      // Fire-and-forget so the finally block re-enables the button immediately.
      (async () => {
        const reconnected = await conn.reconnect(_isWindows ? 14 : 12, 2000);
        if (!reconnected) {
          updateConnectionUI(n, false);
          termLog(n, '[OTA] could not reconnect — reconnect manually', 'err');
          showToast(`WCB ${n} did not come back after OTA — reconnect manually`, 'error');
          return;
        }
        updateConnectionUI(n, true);
        termLog(n, '[OTA] reconnected — waiting for new firmware…', 'sys');
        // OTA keeps NVS, so just verify + refresh the version (no push). waitForBoardReady
        // re-sends ?backup until the firmware actually answers — absorbs slow S3 boots.
        const ready = await waitForBoardReady(n, conn);
        if (ready) {
          showToast(`WCB ${n} back online — new firmware`, 'success');
          boardPull(n).catch(() => {});
        } else {
          termLog(n, '[OTA] board did not respond after reboot — pull manually', 'err');
          showToast(`WCB ${n} did not respond after OTA`, 'error');
        }
      })();
    }
  } catch (e) {
    termLog(n, `[OTA] ✕ ${e.message}`, 'err');
    showToast(`OTA failed: ${e.message}`, 'error');
    try { await conn.send(cmd('ABORT') + '\r'); } catch (_) {}   // free the board's handle (at whatever baud we're on)
    if (bumped) {
      // The board restores its own baud on ABORT (and on its 30 s idle timeout); bring
      // our side back to 115200 too so the terminal isn't left mismatched. Let the
      // ABORT flush at the high baud first.
      await sleep(150);
      try { await conn.setBaud(115200); } catch (_) {}
      bumped = false;
    }
  } finally {
    _otaInProgress.delete(n);   // release the port for the mesh-discovery tick again
    setFlashUI(n, false);
    if (btn) { btn.disabled = false; btn.textContent = '⬆ OTA'; }
  }
}

// Send an "?OTA,…" command to the relay and wait for the target's relayed ACK
// line "[OTA:ACK,<target>,<session>,<offset>,<status>]". Returns {offset,status}
// or null on timeout (lost DATA or lost ACK → caller resends from its cursor).
async function _otaRelayAwaitAck(relayConn, command, targetWcb, session, timeoutMs) {
  const sentinel = `[OTA:ACK,${targetWcb},${session},`;
  const resp = await relayConn.sendAndCollect(command, timeoutMs, sentinel);
  const m = resp.match(new RegExp(`\\[OTA:ACK,${targetWcb},${session},(\\d+),(\\d+)\\]`));
  return m ? { offset: parseInt(m[1]), status: parseInt(m[2]) } : null;
}

// Every [OTA:ACK,<src>,<session>,<offset>,<status>] line the relay prints, from the moment this is called, queued in
// arrival order for the windowed stream (WCBParser.otaRelayStream). A listener of its own rather than sendAndCollect:
// with a window in flight the ACKs are not answers to the line just sent, and one arriving between two waits must
// not be lost. close() removes it.
function _otaAckReader(conn) {
  const queue = [];
  let waiter = null;
  const onLine = (line) => {
    const m = /\[OTA:ACK,(\d+),(\d+),(\d+),(\d+)\]/.exec(line);
    if (!m) return;
    const a = { src: +m[1], session: +m[2], offset: +m[3], status: +m[4] };
    if (waiter) { const w = waiter; waiter = null; w(a); } else queue.push(a);
  };
  conn._dataCallbacks.push(onLine);
  return {
    nextAck(timeoutMs) {
      if (queue.length) return Promise.resolve(queue.shift());
      return new Promise((resolve) => {
        const t = setTimeout(() => { waiter = null; resolve(null); }, Math.max(0, timeoutMs));
        waiter = (a) => { clearTimeout(t); resolve(a); };
      });
    },
    close() {
      conn._dataCallbacks = conn._dataCallbacks.filter(cb => cb !== onLine);
      if (waiter) { const w = waiter; waiter = null; w(null); }
    },
  };
}

// Which link reaches the relay, as a key of WCBParser.OTA_RELAY_LINKS (the window and pace, and why, are there).
// Web Serial - a direct port or a shared-hub tab - is 'usb'. Under Intellex the page's port is a WebSocket to the
// Intellex host (intellex_shim.js sets window.__intellexShimInstalled), and behind the host is either a COM port or the
// relay's own WebSocket; the host's /_api/status says which ("kind": "serial" | "ws"). A port that is not a real
// SerialPort with no Intellex to ask, or an Intellex that does not answer, gets the WebSocket's smaller window: too
// small costs time, too large drops lines at the relay.
async function _otaRelayLink(conn) {
  const intellex = !!window.__intellexShimInstalled;
  const foreignPort = !!conn?.port && typeof SerialPort === 'function' && !(conn.port instanceof SerialPort);
  if (!intellex && !foreignPort) return 'usb';
  if (intellex) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 1500);
      const st = await (await fetch('/_api/status', { cache: 'no-store', signal: ctl.signal })).json();
      clearTimeout(t);
      if (st?.kind === 'serial') return 'usb';
    } catch (_) {}
  }
  return 'ws';
}

// ─── OTA over ESP-NOW via a relay (Phase 2) ─────────────────────────────────
// The board is reachable only via a USB-connected RELAY. We stream the firmware
// to the relay over USB; the relay forwards each frame to the target over
// ESP-NOW; the target writes its inactive slot and reboots — no USB on the
// target at all. Windowed: several frames in flight, the target's cumulative
// write cursor pulling the window along (WCBParser.otaRelayStream).
async function boardOtaRelay(n) {
  const relayN    = remoteRelayForBoard[n];
  const relayConn = boardConnections[relayN];
  if (!relayConn?.isConnected()) { showToast(`Relay WCB ${relayN} not connected`, 'error'); return; }

  const targetWcb = boardConfigs[n]?.wcbNumber ?? n;
  const session   = Math.floor(Math.random() * 0xFFFE) + 1;   // 1..65535
  const fc        = _relayFuncChar(relayN);
  const cmd       = (s) => `${fc}OTA,${s}`;
  const btn       = document.getElementById(`b${n}-btn-ota-serial`);
  let acks        = null;   // the stream's ACK listener (_otaAckReader), removed in finally

  // Chip family from the target's known HW version (firmware BEGIN guard is the backstop).
  const hw         = boardConfigs[n]?.hwVersion;
  const binaryType = (hw === 31 || hw === 32) ? 'ESP32S3' : 'ESP32';
  const family     = binaryType === 'ESP32S3' ? 1 : 0;

  try {
    // Pause ETM-listener pulls so they don't fight the OTA stream. Register BOTH
    // keys: the ETM listener parses the WCB NUMBER off the relay's serial line,
    // while everything else here is keyed by board SLOT — they're usually equal
    // but not guaranteed to be.
    _otaInProgress.add(n);
    if (targetWcb !== n) _otaInProgress.add(targetWcb);
    const _t0 = performance.now();
    if (btn) { btn.disabled = true; btn.textContent = 'OTA…'; }
    setFlashUI(n, true);
    setFlashStatus(n, `Loading ${binaryType} firmware…`);
    termLog(n, `[OTA] wireless OTA to WCB${targetWcb} via relay WCB${relayN}…`, 'sys');

    const fw = await getBinaryData(binaryType, (m) => termLog(n, m, 'sys'));
    const appImg = fw.images.find(i => i.address === 0x10000);
    if (!appImg) throw new Error('app image (0x10000) missing from firmware bundle');
    const bytes = new Uint8Array(appImg.buf);
    const total = bytes.length;
    termLog(n, `[OTA] image ${total} bytes, session ${session}`, 'sys');

    // BEGIN
    setFlashStatus(n, 'Starting OTA…');
    const beginAck = await _otaRelayAwaitAck(relayConn, cmd(`BEGIN,${targetWcb},${session},${total},${family}`), targetWcb, session, 8000);
    if (!beginAck)              throw new Error(`no response from WCB${targetWcb} via relay — is it online & on this firmware?`);
    // The relay ACK carries a status, not the reason. Past the legacy slot the likely reason is
    // the old partition layout (see OTA_LEGACY_SLOT_BYTES); the family above comes from the HW
    // version setting, so a wrong one stays the other suspect.
    if (beginAck.status !== 0)  throw new Error(total > OTA_LEGACY_SLOT_BYTES
      ? `WCB${targetWcb} rejected OTA BEGIN. The likely cause is the old partition layout, whose ` +
        `${_otaMB(OTA_LEGACY_SLOT_BYTES)} MB firmware slots can't hold this ${_otaMB(total)} MB image. ` +
        `${OTA_LEGACY_FIX} If that isn't it, check its HW version (chip family).`
      : `WCB${targetWcb} rejected OTA BEGIN (chip family / partition?) — check its HW version`);

    // Stream 192-byte ESP-NOW frames, a window of them in flight, the target's write cursor pulling the window along
    // and rewinding it past a loss (WCBParser.otaRelayStream, which also holds the fast-fails: a cursor collapsing to
    // 0 after progress, and a non-zero ACK status). Window and pace come from the link to the relay
    // (WCBParser.OTA_RELAY_LINKS): its input queue is what overflows.
    const link = await _otaRelayLink(relayConn);
    const { window: win, paceMs } = WCBParser.OTA_RELAY_LINKS[link];
    termLog(n, `[OTA] relay link ${link === 'usb' ? 'USB serial' : 'WebSocket'}: ${win} frames in flight, ${paceMs} ms apart`, 'sys');
    const io = {
      send: (line) => relayConn.send(line + '\r'),
      nextAck: (ms) => acks.nextAck(ms),
      sleep,
      now: () => performance.now(),
      log: (text) => termLog(n, text, 'sys'),
      progress: (done, all) => {
        updateFlashBar(n, done, all);
        setFlashStatus(n, `Uploading… ${Math.round(done / all * 100)}% • ${_fmtDur(performance.now() - _t0)}`);
      },
    };
    acks = _otaAckReader(relayConn);
    const _ts = performance.now();
    const st = await WCBParser.otaRelayStream(bytes, io, { target: targetWcb, session, prefix: cmd(''), window: win, paceMs });
    const _sec = (performance.now() - _ts) / 1000;
    termLog(n, `[OTA] ${total} bytes sent in ${_fmtDur(_sec * 1000)} (${(total / 1024 / _sec).toFixed(1)} KB/s): ` +
               `${st.frames} frames, ${st.rewinds} rewind${st.rewinds === 1 ? '' : 's'}, ${st.timeouts} timeout${st.timeouts === 1 ? '' : 's'}`, 'sys');

    // END — target verifies (SHA) + switches boot + reboots. Late DATA ACKs are skipped (WCBParser.otaRelayFinish).
    setFlashStatus(n, 'Verifying…');
    const endAck = await WCBParser.otaRelayFinish(io, { target: targetWcb, session, prefix: cmd(''), timeoutMs: 12000 });
    if (!endAck || endAck.status !== 0) throw new Error('OTA verify/finalize failed on the target');

    const _el = _fmtDur(performance.now() - _t0);
    termLog(n, `[OTA] ✅ WCB${targetWcb} verified in ${_el} — rebooting into new firmware`, 'sys');
    setFlashStatus(n, 'Rebooting…');
    showToast(`WCB ${targetWcb}: wireless OTA complete in ${_el} — rebooting`, 'success');

    // The target reboots into the new image; its RTERM session state is volatile
    // and lost across the reboot. We can't rely on the firmware boot-announce
    // reaching the relay, nor on the ~33 s ETM offline edge (a fast reboot never
    // crosses it), so drive the re-establish ourselves and make it bulletproof:
    //   • re-assert the relay link (a long OTA can drop remoteRelayForBoard[n] if
    //     the relay's reader blipped) so the proactive pull always runs;
    //   • clear any stale in-flight guard left by an ETM-offline pull fired DURING
    //     the OTA, otherwise every re-pull is silently deduped → "nothing happens";
    //   • pull with a long attempt budget (12 ≈ ~100 s) because a freshly-OTA'd
    //     board re-inits WiFi/ESP-NOW and may not answer ?MGMT,PULL for a while.
    // remoteBoardPull re-arms the remote terminal (RTERM,START) on success and
    // stops retrying the moment the config comes back. If the boot-announce path
    // does fire first, its pull wins and this one is deduped — no double work.
    // setRemoteConnected (not a raw mapping write) so that if the relay's reader
    // blipped mid-OTA (clearRemoteBoardsForRelay tore down the mapping, remote
    // UI, and ETM listener) the WHOLE remote link is rebuilt, not just the map.
    // It is idempotent when nothing was torn down.
    setRemoteConnected(n, relayN);
    _pullingBoards.delete(n);
    setTimeout(() => {
      if (boardConnections[relayN]?.isConnected()) {
        termLog(relayN, `[OTA] re-establishing relay session to WCB${targetWcb} after reboot…`, 'sys');
        remoteBoardPull(relayN, n, 1, 12);
      }
    }, 8000);
  } catch (e) {
    termLog(n, `[OTA] ✕ ${e.message}`, 'err');
    showToast(`Wireless OTA failed: ${e.message}`, 'error');
    try { await relayConn.send(cmd(`ABORT,${targetWcb},${session}`) + '\r'); } catch (_) {}
  } finally {
    acks?.close();
    _otaInProgress.delete(n);          // re-enable ETM-listener pulls now the OTA is done
    _otaInProgress.delete(targetWcb);
    // Replay ETM edges swallowed during the transfer — but only once the LAST
    // concurrent OTA finishes (so overlapping OTAs don't fight a still-running
    // stream). Skip this OTA's own target (it already gets a dedicated delayed
    // re-pull above); re-resolve the relay live (it may have been torn down by
    // clearRemoteBoardsForRelay mid-OTA); and clear any stale in-flight pull so
    // the reconciliation isn't deduped into a no-op.
    if (_otaInProgress.size === 0 && _suppressedEtmEdges.size > 0) {
      const boards = [..._suppressedEtmEdges];
      _suppressedEtmEdges.clear();
      // SERIALISE these. Firing them in a bare loop started one remoteBoardPull per deferred
      // board with no await, so several listeners sat on the same relay stream at once. The
      // firmware relay keeps only ONE pullSession (WCB.ino), so overlapping requests thrash it —
      // and every live listener used to consume whichever reply arrived first. The reply is now
      // source-filtered, but running them one at a time is what actually makes the relay
      // answer each request. (The await below returns once a pull's first attempt is SENT;
      // remoteBoardPull's per-relay queue is what keeps the attempts themselves apart.)
      // Fire-and-forget the chain so the finally block still returns promptly to re-enable the UI.
      (async () => {
        for (const bn of boards) {
          if (bn === n || bn === targetWcb) continue;
          const r = remoteRelayForBoard[bn];
          if (!r || !boardConnections[r]?.isConnected()) continue;
          termLog(r, `[ETM] reconciling WCB${bn} after OTA (edge deferred during transfer)…`, 'sys');
          _pullingBoards.delete(bn);
          await remoteBoardPull(r, bn);
          await startRemoteTermSession(r, bn);
        }
      })();
    }
    setFlashUI(n, false);
    if (btn) { btn.disabled = false; btn.textContent = '⬆ OTA'; }
  }
}

function onSerialFieldChange(n) {
  syncSerialUIToConfig(n);
  onBoardFieldChange(n);
}

function onWCBNumberChange(n) {
  const sel = document.getElementById(`b${n}-wcb-number`);
  if (!sel) return;
  const val = parseInt(sel.value);
  // Any number the firmware takes (1..MAX_WCB_COUNT, updateWCBNumber in WCB.ino), not just up to the quantity: the
  // dropdown offers up to the quantity or the board's own number, whichever is higher (populateUIFromConfig), since WDP
  // joins boards above the quantity - and a pick above the quantity showed in the dropdown and was dropped (W-18).
  if (boardConfigs[n] && val >= 1 && val <= WCB_MAX) boardConfigs[n].wcbNumber = val;
  updateBoardAliasUI(n);   // header reads "WCB {wcbNumber} (Alias)"
  onBoardFieldChange(n);
}

// ─── Alias (per-WCB friendly name) ─────────────────────────────────
// Round-trips with the firmware ?ALIAS,<text> command (NVS-persisted).
// Stored in boardConfigs[n].alias, max 24 chars.
function onAliasChange(n) {
  const el = document.getElementById(`b${n}-alias`);
  if (!el || !boardConfigs[n]) return;
  let v = (el.value || '').slice(0, 24);
  // Mirror the firmware's saveWCBAlias() sanitization: any character that
  // would corrupt the chained backup ('^', ',', ';', '?') or split it across
  // lines ('\r', '\n') is replaced with '_' so the user's intent is still
  // visible. We also strip the *currently configured* delimiter in case the
  // user has overridden the default '^' (read it live each call so a
  // delimiter change made just before typing here picks up immediately).
  // Replacing — not dropping — matches firmware behaviour exactly, so a
  // typed alias here round-trips identically through ?ALIAS push and pull.
  const liveDelim = (document.getElementById('g-delimiter')?.value)
                  || boardConfigs[n].delimiter || '^';
  const bad = new Set(['^', ',', ';', '?', '\r', '\n', liveDelim]);
  let cleaned = '';
  for (const ch of v) cleaned += bad.has(ch) ? '_' : ch;
  if (cleaned !== v) {
    v = cleaned;
    el.value = v;
  }
  boardConfigs[n].alias = v;
  updateBoardAliasUI(n);
  onBoardFieldChange(n);
}

// Reflect the alias / slot type everywhere they appear: the board-card
// section header and the side-nav button. Safe to call when those
// elements don't exist yet (early renders / non-board contexts).
//
//   WCB slot:    "WCB 1 (Body)"
//   Client slot: "Client 1 (Dome Sensor)"
function updateBoardAliasUI(n) {
  const cfg = boardConfigs[n];
  if (!cfg) return;
  const isClient = cfg.type === 'client';
  const wcbN     = cfg.wcbNumber || n;
  const alias    = isClient ? (cfg.clientAlias || '').trim()
                            : (cfg.alias       || '').trim();
  const prefix   = isClient ? `Client ${wcbN}` : `WCB ${wcbN}`;
  const full     = alias ? `${prefix} (${alias})` : prefix;

  // Card header: keep the static "WCB {N}" h2 stable; everything dynamic
  // (including the prefix swap for client slots) lives in the suffix span.
  // For wcb mode → suffix is "(alias)" or empty; for client mode → suffix
  // is " · Client (alias)" so the original WCB number stays readable.
  const label = document.getElementById(`b${n}-alias-label`);
  if (label) {
    label.textContent = isClient
      ? (alias ? `· Client (${alias})` : '· Client')
      : (alias ? `(${alias})` : '');
  }

  const navBtn = document.getElementById(`wcb-nav-btn-${n}`);
  if (navBtn) navBtn.textContent = full;
}

// ─── Slot Type (Wizard-only: WCB vs WCB_Client) ────────────────────
// Hides/shows the WCB-only body vs the lightweight Client pane.
// Never sends anything to the physical board. Flipping back restores
// the saved WCB config exactly as it was — config is preserved, not
// deleted.
function updateSlotTypeUI(n) {
  const cfg = boardConfigs[n];
  if (!cfg) return;
  const isClient = cfg.type === 'client';

  // Radio state
  const radio = document.querySelector(`input[name="b${n}-slot-type"][value="${isClient ? 'client' : 'wcb'}"]`);
  if (radio) radio.checked = true;

  // Body vs Client-pane visibility
  const body   = document.getElementById(`b${n}-section-body`);
  const cpane  = document.getElementById(`b${n}-client-pane`);
  if (body)  body.style.display  = isClient ? 'none' : '';
  if (cpane) cpane.style.display = isClient ? ''     : 'none';

  // Header label format changes with type
  updateBoardAliasUI(n);
}

function onSlotTypeChange(n) {
  if (!boardConfigs[n]) return;
  const chosen = document.querySelector(`input[name="b${n}-slot-type"]:checked`)?.value;
  boardConfigs[n].type = (chosen === 'client') ? 'client' : 'wcb';
  updateSlotTypeUI(n);
  onBoardFieldChange(n);
}

function onClientAliasChange(n) {
  const el = document.getElementById(`b${n}-client-alias`);
  if (!el || !boardConfigs[n]) return;
  const v = (el.value || '').slice(0, 24);
  boardConfigs[n].clientAlias = v;
  updateBoardAliasUI(n);
  onBoardFieldChange(n);
}

// fromLoad = called by populateUIFromConfig while rendering a pulled config, NOT by the
// user touching the dropdown. Nothing here may then edit the config or mark it dirty.
function onHWVersionChange(n, fromLoad = false) {
  const hwVal = parseInt(document.getElementById(`b${n}-hw-version`)?.value);
  if (boardConfigs[n]) boardConfigs[n].hwVersion = hwVal;

  // Show LED pin group only for HW 3.1 and 3.2
  const show     = (hwVal === 31 || hwVal === 32);
  const ledGroup = document.getElementById(`b${n}-led-pin-group`);
  const ledCustom = document.getElementById(`b${n}-led-pin-custom`);
  if (ledGroup)  ledGroup.style.display  = show ? 'flex' : 'none';
  if (ledCustom) ledCustom.style.display = 'none'; // reset custom on HW change

  // NO automatic LED-pin rewrite on HW change. There used to be a "3.1 → GPIO38,
  // 3.2 → GPIO48" default here, and it had no hardware basis: both PCB/…V3.1 and
  // PCB/…V3.2 carry the identical ESP32-S3-DEVKITC-1-N8R2 and neither carrier board
  // routes an LED net at all. Worse, it ran on the LOAD path too (populateUIFromConfig
  // calls this after a pull), so it silently rewrote the pin the board had just
  // reported and pushed the change back to NVS — including reverting a HW-3.1 user who
  // had deliberately set 48 for a v1.0 DevKitC. The firmware default is 38
  // (WCB_Help.cpp:1009); 48/47 are in the dropdown for anyone who needs them.

  // Only a real user edit is a change. On the load path this fired for EVERY board of
  // every HW version, raising a spurious "Changes pending" toast right beside the
  // genuine "Config pulled" one.
  if (!fromLoad) onBoardFieldChange(n);
}

function onLEDPinChange(n) {
  const sel    = document.getElementById(`b${n}-led-pin`);
  const custom = document.getElementById(`b${n}-led-pin-custom`);
  const isOther = sel?.value === '0';
  if (custom) custom.style.display = isOther ? '' : 'none';
  if (!isOther) {
    const pin = parseInt(sel?.value) || 38;
    if (boardConfigs[n]) boardConfigs[n].statusLedPin = pin;
    onBoardFieldChange(n);
  }
}

function onLEDPinCustomChange(n) {
  const custom = document.getElementById(`b${n}-led-pin-custom`);
  const pin    = parseInt(custom?.value);
  if (!isNaN(pin) && pin >= 0 && pin <= 48) {
    if (boardConfigs[n]) boardConfigs[n].statusLedPin = pin;
    onBoardFieldChange(n);
  }
}

function syncKyberToConfig(n) {
  const config = boardConfigs[n];
  if (!config) return;
  const mode = document.querySelector(`input[name="b${n}-kyber"]:checked`)?.value ?? 'none';
  config.kyber.mode = mode;
  if (mode === 'local') {
    const portVal = parseInt(document.getElementById(`b${n}-kyber-port`)?.value) || null;
    config.kyber.port = portVal;
    const baud = parseInt(document.getElementById(`b${n}-kyber-baud`)?.value) || 115200;
    config.kyber.baud = baud;
    if (portVal >= 1 && portVal <= 5) {
      // Keep serial port baud in sync so the ?BAUD command is generated correctly
      config.serialPorts[portVal - 1].baud = baud;
    }
    const marcVal = parseInt(document.getElementById(`b${n}-kyber-marc-port`)?.value) || 0;
    config.kyber.marcduinoPort = marcVal >= 1 && marcVal <= 5 ? marcVal : null;
  } else {
    config.kyber.port = null;
    config.kyber.marcduinoPort = null;
  }
}

// ─── NaviCore vs Kyber "Remote" (per board) ───────────────────────
// Backend is ONE function (MAESTRO_REMOTE / kyber.mode==='remote'), but the UI
// tracks WHO drives it so only the matching control lights up:
//   • NaviCore ON  (specialPeer) → NaviCore-section Remote button lit; the Kyber
//                                  "Remote" radio is hidden so it can't light.
//   • NaviCore OFF                → Kyber-section Remote radio lit; NaviCore
//                                  section hidden.
// The canonical Kyber radio still carries the backend state and stays checked
// even when hidden, so syncKyberToConfig never clobbers 'remote'.
function updateRemoteSectionsUI(n) {
  const cfg = boardConfigs[n];
  if (!cfg) return;
  const ctrl     = (typeof systemConfig !== 'undefined' && systemConfig?.general?.controller) || 'none';
  const mode     = cfg.kyber?.mode ?? 'none';
  const isRemote = mode === 'remote';

  // Canonical Kyber radio reflects the backend mode (read by syncKyberToConfig,
  // even while the Kyber section is hidden under a different controller).
  const kyberRadio = document.querySelector(`input[name="b${n}-kyber"][value="${mode}"]`);
  if (kyberRadio) kyberRadio.checked = true;
  // NaviCore radio reflects remote/none.
  const naviRadio = document.querySelector(`input[name="b${n}-navicore-mode"][value="${isRemote ? 'remote' : 'none'}"]`);
  if (naviRadio) naviRadio.checked = true;

  // Adaptive sections: show ONLY the active controller's section; hide both when None.
  const kyberSection = document.getElementById(`b${n}-kyber-section`);
  const naviSection  = document.getElementById(`b${n}-navicore-section`);
  if (kyberSection) kyberSection.style.display = (ctrl === 'kyber')    ? '' : 'none';
  if (naviSection)  naviSection.style.display  = (ctrl === 'navicore') ? '' : 'none';

  updateNavicoreStatusText(n);
}

function updateNavicoreStatusText(n) {
  const el  = document.getElementById(`b${n}-navicore-status`);
  const cfg = boardConfigs[n];
  if (!el || !cfg) return;
  const isRemote = cfg.kyber?.mode === 'remote';
  const id       = cfg.specialPeerId ?? 20;
  if (isRemote && cfg.specialPeer) {
    el.innerHTML = `<span style="color:var(--accent);font-weight:600">🛰 Remote</span> — this WCB listens for Maestro protocol messages from NaviCore (ID ${id}) and passes them to its local Maestro.`;
  } else if (isRemote) {
    el.innerHTML = `<b>Remote</b> — this WCB listens for Maestro protocol messages from another board (Kyber). Not driven by NaviCore.`;
  } else if (cfg.specialPeer) {
    el.innerHTML = `Set to <b>None</b> — this WCB ignores NaviCore Maestro traffic. Choose <b>Remote</b> only if NaviCore drives this board's Maestro (not needed for serial-only commands).`;
  } else {
    el.innerHTML = `Not using NaviCore. Enable it in <b>General Settings</b>, then set any board whose Maestro is driven by NaviCore to <b>Remote</b>.`;
  }
}

function refreshAllNavicoreStatus() {
  for (const n in boardConfigs) updateRemoteSectionsUI(n);
}

// Central setter: drive the backend kyber.mode through the canonical radio so
// all the existing claim/visibility side-effects run, then resync the remote UI.
function setBoardKyberMode(n, mode) {
  const radio = document.querySelector(`input[name="b${n}-kyber"][value="${mode}"]`);
  if (radio) { radio.checked = true; onKyberChange(n); }
  else if (boardConfigs[n]) { boardConfigs[n].kyber.mode = mode; updateRemoteSectionsUI(n); }
}

// NaviCore-section radio (None/Remote) → set the backend mode accordingly.
function onNavicoreRemoteChange(n) {
  const mode = document.querySelector(`input[name="b${n}-navicore-mode"]:checked`)?.value ?? 'none';
  setBoardKyberMode(n, mode === 'remote' ? 'remote' : 'none');
}

// Reconcile remote mode with Maestro presence (called when Maestros change):
//   • remote but NO Maestro            → clear (remote relays a local Maestro's
//                                         data — pointless without one).
//   • NaviCore on + a Maestro + none   → set remote (parity with the wizard).
function reconcileRemoteWithMaestros(n) {
  const cfg = boardConfigs[n];
  if (!cfg || cfg.type === 'client') return;
  const hasMaestro = !!(cfg.maestros && cfg.maestros.length > 0);
  if (cfg.kyber.mode === 'remote' && !hasMaestro) {
    setBoardKyberMode(n, 'none');
  } else if (cfg.specialPeer && hasMaestro && cfg.kyber.mode === 'none') {
    setBoardKyberMode(n, 'remote');
  }
}

// ─── Audio devices (MP3 Trigger / HCR Vocalizer / DFPlayer) ────────
// A device enabled, disabled or switched Local/Remote takes or frees a port: re-filter every device picker on the board,
// as the port-change handlers do. Each mode handler refreshed only its own, so enabling the MP3 on S3 left the HCR
// (and DFPlayer) picker offering S3, and picking it there put two devices on one UART.
function _refreshDevicePortPickers(n) {
  updateMP3PortDropdown(n);
  updateDFPPortDropdown(n);
  updateHCRPortDropdown(n);
  refreshAllWLEDPortDropdowns(n);
  refreshAllMaestroPortDropdowns(n);
}

// Each device has an Enable checkbox (b<n>-<dev>-enable) that shows/hides its
// settings block, plus a Local/Remote sub-radio (name b<n>-<dev>). The effective
// "mode" is: not enabled -> 'none'; else the sub-radio value (default 'local').
function _audioMode(n, dev) {
  if (!document.getElementById(`b${n}-${dev}-enable`)?.checked) return 'none';
  return document.querySelector(`input[name="b${n}-${dev}"]:checked`)?.value || 'local';
}
// Enable-toggle handler: show/hide the device block, default a freshly-enabled
// device to Local, then run its change handler to sync config + inner fields.
function onAudioToggle(n, dev) {
  const on    = document.getElementById(`b${n}-${dev}-enable`)?.checked;
  const block = document.getElementById(`b${n}-${dev}-block`);
  if (block) block.style.display = on ? '' : 'none';
  if (on && !document.querySelector(`input[name="b${n}-${dev}"]:checked`)) {
    const localRadio = document.querySelector(`input[name="b${n}-${dev}"][value="local"]`);
    if (localRadio) localRadio.checked = true;
  }
  if      (dev === 'mp3') onMP3Change(n);
  else if (dev === 'hcr') onHCRChange(n);
  else if (dev === 'dfp') onDFPChange(n);
}

// ─── MP3 Trigger ──────────────────────────────────────────────────
function onMP3Change(n) {
  const mode     = _audioMode(n, 'mp3');
  const isLocal  = mode === 'local';
  const isRemote = mode === 'remote';
  ['port', 'baud', 'vol', 'onerr'].forEach(id => {
    const el = document.getElementById(`b${n}-mp3-${id}-wrap`);
    if (el) el.style.display = isLocal ? '' : 'none';
  });
  const remoteWrap = document.getElementById(`b${n}-mp3-remote-wrap`);
  if (remoteWrap) remoteWrap.style.display = isRemote ? '' : 'none';

  const config = boardConfigs[n];
  if (!config) return;

  // Clear any existing MP3 port claim
  for (const port of config.serialPorts) {
    if (port.claimedBy?.type === 'mp3') port.claimedBy = null;
  }

  config.mp3.enabled = isLocal;
  if (!isLocal) config.mp3.port = null;

  if (isRemote) {
    const hostSel = document.getElementById(`b${n}-mp3-remote-wcb`);
    // Built again each time, keeping the pick on screen: a board the mesh reported since is offered too.
    if (hostSel) _populateRouteHostDropdown(n, hostSel, parseInt(hostSel.value) || config.mp3.remoteWCB || 0);
    config.mp3.remoteWCB = parseInt(hostSel?.value) || 0;
  } else {
    config.mp3.remoteWCB = 0;   // None/Local — no manual route (push handles the delta-clear)
  }

  updateMP3PortDropdown(n);

  if (isLocal) {
    const portVal = parseInt(document.getElementById(`b${n}-mp3-port`)?.value);
    if (portVal >= 1 && portVal <= 5) {
      config.mp3.port = portVal;
      config.serialPorts[portVal - 1].claimedBy = { type: 'mp3' };
    }
  }

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);
  _refreshDevicePortPickers(n);   // the MP3 took or freed a port: every picker, not just its own
  onBoardFieldChange(n);
}

function onMP3PortChange(n) {
  const config = boardConfigs[n];
  if (!config) return;

  // Clear previous MP3 claim and restore its broadcast settings
  for (const port of config.serialPorts) {
    if (port.claimedBy?.type === 'mp3') {
      port.claimedBy    = null;
      port.broadcastIn  = true;
      port.broadcastOut = true;
    }
  }

  const portVal = parseInt(document.getElementById(`b${n}-mp3-port`)?.value);
  if (portVal >= 1 && portVal <= 5) {
    config.mp3.port = portVal;
    config.serialPorts[portVal - 1].claimedBy = { type: 'mp3' };

    // Cap baud at 57600 for software serial ports (S3–S5)
    const baudSel = document.getElementById(`b${n}-mp3-baud`);
    if (baudSel) {
      const isSoftSerial = portVal >= 3;
      // Show/hide options above 57600
      for (const opt of baudSel.options) {
        opt.hidden = isSoftSerial && parseInt(opt.value) > 57600;
      }
      // If current selection is now hidden, clamp to 57600
      if (isSoftSerial && parseInt(baudSel.value) > 57600) {
        baudSel.value = '57600';
        config.mp3.baud = 57600;
      }
    }
  }

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);
  updateMP3PortDropdown(n);
    // A freed/claimed port changes what the OTHER device pickers may offer — refresh them all,
    // otherwise a port this device released stays greyed out elsewhere until something
    // unrelated happens to rebuild those dropdowns.
    updateMP3PortDropdown?.(n);
    updateDFPPortDropdown?.(n);
    updateHCRPortDropdown?.(n);
    refreshAllWLEDPortDropdowns?.(n);
    refreshAllMaestroPortDropdowns?.(n);
  onBoardFieldChange(n);
}

function onMP3BaudChange(n) {
  const config = boardConfigs[n];
  if (!config) return;
  config.mp3.baud = parseInt(document.getElementById(`b${n}-mp3-baud`)?.value) || 9600;
  onBoardFieldChange(n);
}

function onMP3VolChange(n) {
  const config = boardConfigs[n];
  if (!config) return;
  let v = parseInt(document.getElementById(`b${n}-mp3-vol`)?.value);
  if (isNaN(v)) v = 0;
  v = Math.max(0, Math.min(64, v));
  config.mp3.volume = v;
  onBoardFieldChange(n);
}

function onMP3OnErrChange(n) {
  const config = boardConfigs[n];
  if (!config) return;
  config.mp3.onError = document.getElementById(`b${n}-mp3-onerr`)?.value?.trim() ?? '';
  onBoardFieldChange(n);
}

function updateMP3PortDropdown(n) {
  const portSel = document.getElementById(`b${n}-mp3-port`);
  if (!portSel) return;

  const config      = boardConfigs[n];
  const currentPort = config?.mp3?.port;

  portSel.innerHTML = '';
  for (let p = 1; p <= 5; p++) {
    const claim = config?.serialPorts?.[p - 1]?.claimedBy;
    // Show unclaimed ports, or the port already claimed by MP3
    if (!claim || claim.type === 'mp3') {
      const opt = document.createElement('option');
      opt.value = p;
      opt.textContent = `Serial ${p}`;
      if (p === currentPort) opt.selected = true;
      portSel.appendChild(opt);
    }
  }
}

function syncMP3ToConfig(n) {
  const config = boardConfigs[n];
  if (!config) return;
  const mode = _audioMode(n, 'mp3');
  config.mp3.enabled = mode === 'local';
  if (config.mp3.enabled) {
    config.mp3.port    = parseInt(document.getElementById(`b${n}-mp3-port`)?.value) || null;
    config.mp3.baud    = parseInt(document.getElementById(`b${n}-mp3-baud`)?.value) || 9600;
    // Clamp here too. onMP3VolChange clamps to 0-64 on edit, but this re-reads the RAW input
    // and runs on every push, so an out-of-range value typed and left un-blurred (or set by
    // the browser`s number spinner) went to the board unclamped.
    { const rawVol = parseInt(document.getElementById(`b${n}-mp3-vol`)?.value);
      config.mp3.volume = isNaN(rawVol) ? 0 : Math.max(0, Math.min(64, rawVol)); }
    config.mp3.onError = document.getElementById(`b${n}-mp3-onerr`)?.value?.trim() ?? '';
    config.mp3.remoteWCB = 0;   // hosts it locally now — can't also be a remote client
    // Keep serial port baud in sync so ?BAUD is generated correctly
    if (config.mp3.port >= 1 && config.mp3.port <= 5) {
      config.serialPorts[config.mp3.port - 1].baud = config.mp3.baud;
    }
  } else if (mode === 'remote') {
    config.mp3.port = null;
    config.mp3.remoteWCB = parseInt(document.getElementById(`b${n}-mp3-remote-wcb`)?.value) || config.mp3.remoteWCB || 0;
  } else {
    config.mp3.port = null;
    config.mp3.remoteWCB = 0;   // None — clears the route (push emits REMOTE,OFF only on a delta)
  }
}

// ─── DFPlayer Mini ────────────────────────────────────────────────
// Mirrors the MP3 pattern (single device, reserved port). DFPlayer runs
// at a fixed 9600 baud (no picker) and its volume range is 0-30.
// config.dfp round-trips via parser.js (DFP,S<port>:9600:V<vol> / REMOTE).
function onDFPChange(n) {
  const mode     = _audioMode(n, 'dfp');
  const isLocal  = mode === 'local';
  const isRemote = mode === 'remote';
  ['port', 'vol', 'onerr'].forEach(id => {
    const el = document.getElementById(`b${n}-dfp-${id}-wrap`);
    if (el) el.style.display = isLocal ? '' : 'none';
  });
  const remoteWrap = document.getElementById(`b${n}-dfp-remote-wrap`);
  if (remoteWrap) remoteWrap.style.display = isRemote ? '' : 'none';

  const config = boardConfigs[n];
  if (!config) return;
  // Configs loaded from a pre-DFPlayer save file have no .dfp — backfill it so
  // enabling the device here doesn't touch an undefined object.
  if (!config.dfp) config.dfp = { enabled:false, port:null, baud:9600, volume:15, onError:'', remoteWCB:0 };

  // Clear any existing DFP port claim
  for (const port of config.serialPorts) {
    if (port.claimedBy?.type === 'dfp') port.claimedBy = null;
  }

  config.dfp.enabled = isLocal;
  if (!isLocal) config.dfp.port = null;

  if (isRemote) {
    const hostSel = document.getElementById(`b${n}-dfp-remote-wcb`);
    // Built again each time, keeping the pick on screen: a board the mesh reported since is offered too.
    if (hostSel) _populateRouteHostDropdown(n, hostSel, parseInt(hostSel.value) || config.dfp.remoteWCB || 0);
    config.dfp.remoteWCB = parseInt(hostSel?.value) || 0;
  } else {
    config.dfp.remoteWCB = 0;   // None/Local — no manual route (push handles the delta-clear)
  }

  updateDFPPortDropdown(n);

  if (isLocal) {
    const portVal = parseInt(document.getElementById(`b${n}-dfp-port`)?.value);
    if (portVal >= 1 && portVal <= 5) {
      config.dfp.port = portVal;
      config.serialPorts[portVal - 1].claimedBy = { type: 'dfp' };
    }
  }

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);
  _refreshDevicePortPickers(n);   // the DFPlayer took or freed a port: every picker, not just its own
  onBoardFieldChange(n);
}

function onDFPPortChange(n) {
  const config = boardConfigs[n];
  if (!config) return;

  // Clear previous DFP claim and restore its broadcast settings
  for (const port of config.serialPorts) {
    if (port.claimedBy?.type === 'dfp') {
      port.claimedBy    = null;
      port.broadcastIn  = true;
      port.broadcastOut = true;
    }
  }

  const portVal = parseInt(document.getElementById(`b${n}-dfp-port`)?.value);
  if (portVal >= 1 && portVal <= 5) {
    config.dfp.port = portVal;
    config.serialPorts[portVal - 1].claimedBy = { type: 'dfp' };
  }

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);
  updateDFPPortDropdown(n);
    // A freed/claimed port changes what the OTHER device pickers may offer — refresh them all,
    // otherwise a port this device released stays greyed out elsewhere until something
    // unrelated happens to rebuild those dropdowns.
    updateMP3PortDropdown?.(n);
    updateDFPPortDropdown?.(n);
    updateHCRPortDropdown?.(n);
    refreshAllWLEDPortDropdowns?.(n);
    refreshAllMaestroPortDropdowns?.(n);
  onBoardFieldChange(n);
}

function onDFPVolChange(n) {
  const config = boardConfigs[n];
  if (!config) return;
  let v = parseInt(document.getElementById(`b${n}-dfp-vol`)?.value);
  if (isNaN(v)) v = 15;
  v = Math.max(0, Math.min(30, v));
  config.dfp.volume = v;
  onBoardFieldChange(n);
}

function onDFPOnErrChange(n) {
  const config = boardConfigs[n];
  if (!config) return;
  config.dfp.onError = document.getElementById(`b${n}-dfp-onerr`)?.value?.trim() ?? '';
  onBoardFieldChange(n);
}

function updateDFPPortDropdown(n) {
  const portSel = document.getElementById(`b${n}-dfp-port`);
  if (!portSel) return;

  const config      = boardConfigs[n];
  const currentPort = config?.dfp?.port;

  portSel.innerHTML = '';
  for (let p = 1; p <= 5; p++) {
    const claim = config?.serialPorts?.[p - 1]?.claimedBy;
    // Show unclaimed ports, or the port already claimed by DFPlayer
    if (!claim || claim.type === 'dfp') {
      const opt = document.createElement('option');
      opt.value = p;
      opt.textContent = `Serial ${p}`;
      if (p === currentPort) opt.selected = true;
      portSel.appendChild(opt);
    }
  }
}

function syncDFPToConfig(n) {
  const config = boardConfigs[n];
  if (!config) return;
  if (!config.dfp) config.dfp = { enabled:false, port:null, baud:9600, volume:15, onError:'', remoteWCB:0 };
  const mode = _audioMode(n, 'dfp');
  config.dfp.enabled = mode === 'local';
  if (config.dfp.enabled) {
    config.dfp.port   = parseInt(document.getElementById(`b${n}-dfp-port`)?.value) || null;
    config.dfp.baud   = 9600;   // DFPlayer is fixed at 9600
    let v = parseInt(document.getElementById(`b${n}-dfp-vol`)?.value);
    if (isNaN(v)) v = 15;
    config.dfp.volume  = Math.max(0, Math.min(30, v));
    config.dfp.onError = document.getElementById(`b${n}-dfp-onerr`)?.value?.trim() ?? '';
    config.dfp.remoteWCB = 0;   // hosts it locally now — can't also be a remote client
    if (config.dfp.port >= 1 && config.dfp.port <= 5) {
      config.serialPorts[config.dfp.port - 1].baud = 9600;
    }
  } else if (mode === 'remote') {
    config.dfp.port = null;
    config.dfp.remoteWCB = parseInt(document.getElementById(`b${n}-dfp-remote-wcb`)?.value) || config.dfp.remoteWCB || 0;
  } else {
    config.dfp.port = null;
    config.dfp.remoteWCB = 0;   // None — clears the route (push emits REMOTE,OFF only on a delta)
  }
}

// ─── HCR Vocalizer ────────────────────────────────────────────────
// Mirrors the MP3 pattern (single device, reserved port). HCR firmware
// blocks >57600 baud on software serial (S3-S5), so the baud dropdown is
// capped there (9600 until 2026-09-24, HIL_TEST_AUDIT.md F1). config.hcr round-trips via parser.js (HCR,PORT/POLL).
function _hcrApplyBaudCap(n) {
  const portVal = parseInt(document.getElementById(`b${n}-hcr-port`)?.value);
  const baudSel = document.getElementById(`b${n}-hcr-baud`);
  if (!baudSel) return;
  const isSoftSerial = portVal >= 3;          // S3-S5
  for (const opt of baudSel.options) {
    opt.hidden = isSoftSerial && parseInt(opt.value) > 57600;
  }
  if (isSoftSerial && parseInt(baudSel.value) > 57600) {
    baudSel.value = '57600';
    const config = boardConfigs[n];
    if (config) {
      config.hcr.baud = 57600;
      // Keep the underlying serial port baud in sync so buildCommandString
      // doesn't emit a contradictory ?BAUD,S<port>,<high> alongside
      // ?HCR,PORT,S<port>:57600 on the same push.
      if (portVal >= 1 && portVal <= 5 && config.serialPorts?.[portVal - 1]) {
        config.serialPorts[portVal - 1].baud = 57600;
        const sBaudEl = document.getElementById(`b${n}-s${portVal}-baud`);
        if (sBaudEl) sBaudEl.value = '57600';
      }
    }
  }
}

function updateHCRPortDropdown(n) {
  const portSel = document.getElementById(`b${n}-hcr-port`);
  if (!portSel) return;
  const config      = boardConfigs[n];
  const currentPort = config?.hcr?.port;
  portSel.innerHTML = '';
  for (let p = 1; p <= 5; p++) {
    const claim = config?.serialPorts?.[p - 1]?.claimedBy;
    if (!claim || claim.type === 'hcr') {
      const opt = document.createElement('option');
      opt.value = p;
      opt.textContent = `Serial ${p}`;
      if (p === currentPort) opt.selected = true;
      portSel.appendChild(opt);
    }
  }
}

// Populate a device-route "Host WCB" dropdown (HCR/MP3/DFPlayer Remote mode) with the mesh's
// WCB numbers, selecting the current host. Reused by every device. The boards offered are the ones
// a mapping destination offers (appendMappingDestination): the quantity's floor, every board the
// mesh reported or that is connected (desiredBoardNumbers - a board WDP joined above the floor
// included), the board's own number and the current host - with this board's own taken out.
function _populateRouteHostDropdown(n, sel, selectedHost) {
  if (!sel) return;
  const cfg  = boardConfigs[n];
  const self = cfg?.wcbNumber || 0;
  const qty = Math.max(
    systemConfig?.general?.wcbQuantity || 0,
    parseInt(document.getElementById('g-wcbq')?.value) || 0,
    self,
    selectedHost || 0,
    ...desiredBoardNumbers(),
    2
  );
  populateWCBDropdown(sel, qty, selectedHost || 0, true);
  // A board can't route to its OWN device — drop its own number from the host list.
  sel.querySelector(`option[value="${self}"]`)?.remove();
  // Select the current host, or the first valid (non-self) host — NEVER let the
  // <select> silently default to this board's own number (a dead self-route the
  // firmware rejects, which would then re-push forever).
  if (selectedHost && selectedHost !== self) sel.value = String(selectedHost);
  else if (sel.options.length)               sel.value = sel.options[0].value;
}

function onHCRChange(n) {
  const mode     = _audioMode(n, 'hcr');
  const isLocal  = mode === 'local';
  const isRemote = mode === 'remote';
  ['port', 'baud', 'poll'].forEach(id => {
    const el = document.getElementById(`b${n}-hcr-${id}-wrap`);
    if (el) el.style.display = isLocal ? '' : 'none';
  });
  const remoteWrap = document.getElementById(`b${n}-hcr-remote-wrap`);
  if (remoteWrap) remoteWrap.style.display = isRemote ? '' : 'none';

  const config = boardConfigs[n];
  if (!config) return;

  for (const port of config.serialPorts) {
    if (port.claimedBy?.type === 'hcr') port.claimedBy = null;
  }

  config.hcr.enabled = isLocal;
  if (!isLocal) config.hcr.port = null;

  if (isRemote) {
    const hostSel = document.getElementById(`b${n}-hcr-remote-wcb`);
    // Built again each time, keeping the pick on screen: a board the mesh reported since is offered too.
    if (hostSel) _populateRouteHostDropdown(n, hostSel, parseInt(hostSel.value) || config.hcr.remoteWCB || 0);
    config.hcr.remoteWCB = parseInt(hostSel?.value) || 0;
  } else {
    config.hcr.remoteWCB = 0;   // None/Local — no manual route (push handles the delta-clear)
  }

  updateHCRPortDropdown(n);

  if (isLocal) {
    const portVal = parseInt(document.getElementById(`b${n}-hcr-port`)?.value);
    if (portVal >= 1 && portVal <= 5) {
      config.hcr.port = portVal;
      config.serialPorts[portVal - 1].claimedBy = { type: 'hcr' };
      _hcrApplyBaudCap(n);
    }
  }

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);
  _refreshDevicePortPickers(n);   // the HCR took or freed a port: every picker, not just its own
  updateHCRStatusBtn(n);
  onBoardFieldChange(n);
}

function onHCRPortChange(n) {
  const config = boardConfigs[n];
  if (!config) return;

  for (const port of config.serialPorts) {
    if (port.claimedBy?.type === 'hcr') {
      port.claimedBy    = null;
      port.broadcastIn  = true;
      port.broadcastOut = true;
    }
  }

  const portVal = parseInt(document.getElementById(`b${n}-hcr-port`)?.value);
  if (portVal >= 1 && portVal <= 5) {
    config.hcr.port = portVal;
    config.serialPorts[portVal - 1].claimedBy = { type: 'hcr' };
    _hcrApplyBaudCap(n);
  }

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);
  updateHCRPortDropdown(n);
    // A freed/claimed port changes what the OTHER device pickers may offer — refresh them all,
    // otherwise a port this device released stays greyed out elsewhere until something
    // unrelated happens to rebuild those dropdowns.
    updateMP3PortDropdown?.(n);
    updateDFPPortDropdown?.(n);
    updateHCRPortDropdown?.(n);
    refreshAllWLEDPortDropdowns?.(n);
    refreshAllMaestroPortDropdowns?.(n);
  onBoardFieldChange(n);
}

function onHCRBaudChange(n) {
  const config = boardConfigs[n];
  if (!config) return;
  config.hcr.baud = parseInt(document.getElementById(`b${n}-hcr-baud`)?.value) || 9600;
  onBoardFieldChange(n);
}

function onHCRPollChange(n) {
  const config = boardConfigs[n];
  if (!config) return;
  let v = parseInt(document.getElementById(`b${n}-hcr-poll`)?.value);
  if (isNaN(v)) v = 10;
  // 0 = off; otherwise minimum 3s (keeps any serial port safe), max 3600.
  v = (v <= 0) ? 0 : Math.max(3, Math.min(3600, v));
  config.hcr.poll = v;
  const el = document.getElementById(`b${n}-hcr-poll`);
  if (el && parseInt(el.value) !== v) el.value = v;   // reflect the clamp
  onBoardFieldChange(n);
}

function syncHCRToConfig(n) {
  const config = boardConfigs[n];
  if (!config) return;
  const mode = _audioMode(n, 'hcr');
  config.hcr.enabled = mode === 'local';
  if (config.hcr.enabled) {
    config.hcr.port = parseInt(document.getElementById(`b${n}-hcr-port`)?.value) || null;
    config.hcr.baud = parseInt(document.getElementById(`b${n}-hcr-baud`)?.value) || 9600;
    let pv = parseInt(document.getElementById(`b${n}-hcr-poll`)?.value);
    config.hcr.poll = isNaN(pv) ? 10 : (pv <= 0 ? 0 : Math.max(3, Math.min(3600, pv)));
    config.hcr.remoteWCB = 0;   // hosts it locally now — can't also be a remote client
    // Keep serial port baud in sync so ?BAUD is generated correctly
    if (config.hcr.port >= 1 && config.hcr.port <= 5) {
      config.serialPorts[config.hcr.port - 1].baud = config.hcr.baud;
    }
  } else if (mode === 'remote') {
    config.hcr.port = null;
    config.hcr.remoteWCB = parseInt(document.getElementById(`b${n}-hcr-remote-wcb`)?.value) || config.hcr.remoteWCB || 0;
  } else {
    config.hcr.port = null;
    config.hcr.remoteWCB = 0;   // None — clears the route (push emits REMOTE,OFF only on a delta)
  }
}

// ─── WLED (serial lighting) ───────────────────────────────────────
// Mirrors the HCR device pattern. WLED speaks JSON at 115200, so the picker
// offers the hardware ports S1/S2 (the firmware rejects WLED above 9600 baud on
// the software-serial ports S3-S5). A port CLI-configured on S3-S5 @9600 is
// still preserved in the dropdown so a pulled config round-trips instead of
// collapsing to '' and getting wiped by a spurious WLED,CLEAR on the next push.
// ─── WLED (ID-addressed, multi-row — mirrors Maestro) ─────────────
const WLED_BAUD_RATES = [9600, 19200, 38400, 57600, 115200];

function addWLEDRow(n) {
  // Default to the lowest free ID 1-9. WLED IDs are network-unique, so avoid ids
  // already used by LOCAL rows AND by remote (auto-learned) WLEDs on this board.
  const cfg  = boardConfigs[n];
  const used = new Set([
    ...(cfg?.wleds ?? []).map(w => w.id),
    ...(cfg?.wledRemotes ?? []).map(w => w.id),
  ]);
  let id = 1; while (used.has(id) && id < 9) id++;
  appendWLEDRow(n, { id, port: null, baud: 115200 });
  onWLEDChange(n);
}

function appendWLEDRow(n, wled) {
  const tbody = document.getElementById(`b${n}-wled-tbody`);
  if (!tbody) return;
  const rowNum = tbody.rows.length + 1;
  const rowId  = `wled-row-${n}-${++_rowIdCounter}`;

  // Devices are ids 1-8 ONLY. id 9 (all-local) and id 0 (all-Maestros) are reserved ROUTING
  // targets in the firmware and are never stored as slots, so offering 9 produced a config the
  // board rejects (WCB_Maestro.cpp). See the slot-identity rules in CLAUDE.md.
  const idOptions = Array.from({length: 8}, (_, i) => i + 1).map(v =>
    `<option value="${v}" ${v === wled.id ? 'selected' : ''}>${v}</option>`).join('');

  const maxBaud  = (wled.port >= 3) ? 57600 : Infinity;   // S3-5 software serial cap (firmware: 115200 refused there)
  const safeBaud = Math.min(wled.baud, maxBaud);
  const baudOptions = WLED_BAUD_RATES.filter(b => b <= maxBaud).map(b =>
    `<option value="${b}" ${b === safeBaud ? 'selected' : ''}>${b.toLocaleString()}</option>`).join('');

  const tr = document.createElement('tr');
  tr.id = rowId;
  tr.innerHTML = `
    <td style="color:var(--text3)">${rowNum}</td>
    <td><select id="${rowId}-id" onchange="onWLEDChange(${n})">${idOptions}</select></td>
    <td><select id="${rowId}-port" onchange="onWLEDPortChange(${n},'${rowId}')">
      <option value="">&#8212; Select &#8212;</option>
    </select></td>
    <td><select id="${rowId}-baud" onchange="onWLEDChange(${n})">${baudOptions}</select></td>
    <td><button class="btn btn-danger btn-sm btn-icon" onclick="removeWLEDRow(${n},'${rowId}')">&#128465;</button></td>
  `;
  tbody.appendChild(tr);
  refreshWLEDPortDropdown(n, rowId, wled.port);
}

// Offer a port only if it's this row's own, or free, or claimed by another WLED
// row we can reuse — same "unclaimed or mine" rule as the Maestro picker, so a
// port held by HCR/MP3/Maestro/Kyber/PWM or another WLED row is filtered out.
function refreshWLEDPortDropdown(n, rowId, selectedPort) {
  const portSel = document.getElementById(`${rowId}-port`);
  if (!portSel) return;
  const config = boardConfigs[n];

  const otherClaims = new Set();
  document.getElementById(`b${n}-wled-tbody`)?.querySelectorAll('tr').forEach(row => {
    if (row.id === rowId) return;
    const p = parseInt(row.querySelector('[id$="-port"]')?.value);
    if (p) otherClaims.add(p);
  });

  portSel.innerHTML = '<option value="">— Select —</option>';
  for (let p = 1; p <= 5; p++) {
    const claim = config?.serialPorts?.[p - 1]?.claimedBy;
    const heldByOtherFeature = claim && claim.type !== 'wled';
    const heldByOtherWled    = otherClaims.has(p);
    const offer = (p === selectedPort) || (!heldByOtherFeature && !heldByOtherWled);
    if (!offer) continue;
    const opt = document.createElement('option');
    opt.value = p;
    opt.textContent = `Serial ${p}`;
    if (p === selectedPort) opt.selected = true;
    portSel.appendChild(opt);
  }
}

// Re-filter every open WLED row's port dropdown (call when a claim changes).
function refreshAllWLEDPortDropdowns(n) {
  document.getElementById(`b${n}-wled-tbody`)?.querySelectorAll('tr').forEach(row => {
    const portSel = row.querySelector('[id$="-port"]');
    if (portSel) refreshWLEDPortDropdown(n, row.id, parseInt(portSel.value) || null);
  });
}

function removeWLEDRow(n, rowId) {
  document.getElementById(rowId)?.remove();
  const tbody = document.getElementById(`b${n}-wled-tbody`);
  tbody?.querySelectorAll('tr').forEach((row, i) => { row.cells[0].textContent = i + 1; });
  onWLEDChange(n);
}

function populateWLEDsFromConfig(n, config) {
  const tbody = document.getElementById(`b${n}-wled-tbody`);
  if (!tbody) return;
  tbody.innerHTML = '';
  for (const w of (config.wleds ?? [])) appendWLEDRow(n, w);           // local — editable
  for (const r of (config.wledRemotes ?? [])) appendRemoteWLEDRow(n, r); // remote — read-only
  updateWLEDSectionUI(n);
}

// Read-only row for a WLED hosted on ANOTHER board (auto-learned over WDP). Pure
// observability — not editable, not pushed. Mirrors HCR's Remote view. Marked
// data-remote so syncWLEDsToConfig skips it.
function appendRemoteWLEDRow(n, remote) {
  const tbody = document.getElementById(`b${n}-wled-tbody`);
  if (!tbody) return;
  const rowNum = tbody.rows.length + 1;
  const tr = document.createElement('tr');
  tr.setAttribute('data-remote', '1');
  tr.style.opacity = '0.65';
  tr.innerHTML = `
    <td style="color:var(--text3)">${rowNum}</td>
    <td>${remote.id}</td>
    <td><span class="text-muted">&#8594; WCB${remote.host}</span></td>
    <td><span class="text-muted">${(remote.baud || 0).toLocaleString()}</span></td>
    <td><span title="Hosted on WCB${remote.host} — auto-learned from the mesh, managed by that board" style="opacity:0.5;font-size:15px;padding:0 8px">&#128274;</span></td>
  `;
  tbody.appendChild(tr);
}

function onWLEDPortChange(n, rowId) {
  const portSel = document.getElementById(`${rowId}-port`);
  const baudSel = document.getElementById(`${rowId}-baud`);
  if (portSel && baudSel) {
    const port    = parseInt(portSel.value) || 0;
    // S3-5 software-serial cap, the same as appendWLEDRow's: the firmware takes up to 57600 there (115200 refused).
    const maxBaud = port >= 3 ? 57600 : Infinity;
    const curBaud = parseInt(baudSel.value) || 115200;
    baudSel.innerHTML = WLED_BAUD_RATES.filter(b => b <= maxBaud).map(b =>
      `<option value="${b}" ${b === Math.min(curBaud, maxBaud) ? 'selected' : ''}>${b.toLocaleString()}</option>`).join('');
  }
  onWLEDChange(n);
}

function onWLEDChange(n) {
  syncWLEDsToConfig(n);
  updateWLEDSectionUI(n);
  onBoardFieldChange(n);
}

// Put port p of board n back to what the board reported (its baseline): the given fields in the config, and the
// label and baud in the serial section too - syncSerialUIToConfig reads those two back from the page at push time,
// so a value left there is pushed. The device syncs below use it for ports a push will not touch, which undoes what
// an earlier sync wrote for an edit the user has since taken back. A device-claimed port's own inputs are locked,
// so there is no user edit on it to lose.
function _restorePortFromBaseline(n, p, fields = ['label', 'broadcastIn', 'broadcastOut', 'baud']) {
  const bp = boardBaselines[n]?.serialPorts?.[p - 1];
  const sp = boardConfigs[n]?.serialPorts?.[p - 1];
  if (!bp || !sp) return;
  for (const f of fields) sp[f] = bp[f];
  if (fields.includes('label')) { const el = document.getElementById(`b${n}-s${p}-label`); if (el) el.value = bp.label ?? ''; }
  if (fields.includes('baud'))  { const el = document.getElementById(`b${n}-s${p}-baud`);  if (el) el.value = bp.baud; }
}

// Rebuild config.wleds + serial-port claims from the live WLED rows. Releases the WLED
// claims no row holds any more, then claims each row's port - and, when the push will send
// the table, mirrors the reservation the board makes (label 'WLED <id>', broadcast disabled
// both ways, the baud: the firmware's wledReserveLocalPort).
function syncWLEDsToConfig(n) {
  const config = boardConfigs[n];
  if (!config) return;

  const rows = [];
  document.getElementById(`b${n}-wled-tbody`)?.querySelectorAll('tr').forEach(row => {
    if (row.dataset.remote === '1') return;   // read-only remote WLED — not editable, not pushed
    const id   = parseInt(row.querySelector('[id$="-id"]')?.value);
    const port = parseInt(row.querySelector('[id$="-port"]')?.value);
    const baud = parseInt(row.querySelector('[id$="-baud"]')?.value) || 115200;
    if (id >= 1 && id <= 9 && port >= 1 && port <= 5) rows.push({ id, port, baud });
  });

  // The board reserves a WLED's port only when a ?WLED line reaches it, and the push sends the whole local table
  // exactly when any of it changed (buildCommandString): then every WLED port takes the reservation here too. With
  // the table as the board has it, nothing reaches those ports, so they go back to what the board reported - which
  // also undoes an earlier sync's reservation once the user takes the edit back. Forced on every sync, the
  // reservation made an unedited pulled board push a label and both broadcast flags (W-4, docs/hil_plan/WCB.md);
  // written once and never put back, a WLED baud edit undone still pushed a lone ?BAUD with no ?WLED line, and the
  // port ran at a baud its WLED does not use.
  const base     = boardBaselines[n];
  const reserve  = !base || JSON.stringify(base.wleds ?? []) !== JSON.stringify(rows);
  const held     = new Set(rows.map(r => r.port));
  const baseHeld = new Set((base?.wleds ?? []).map(w => w.port));

  for (let i = 0; i < config.serialPorts.length; i++) {
    const sp = config.serialPorts[i];
    if (sp.claimedBy?.type === 'wled') {
      sp.claimedBy = null;
      if (held.has(i + 1)) continue;   // still a WLED port: claimed again below
      // A port only this session claimed (a WLED added here, then removed or moved on): no push touches it.
      if (base && !baseHeld.has(i + 1)) { _restorePortFromBaseline(n, i + 1); continue; }
      // A WLED the board has leaves it: the board releases the port (wledReleaseLocalPort), broadcasts back on.
      sp.broadcastIn  = true;
      sp.broadcastOut = true;
      // Clear only the auto-generated label — legacy 'WLED' or the new 'WLED <id>' —
      // so a user's custom label on the port is preserved across a re-sync.
      if (/^WLED( \d+)?$/.test(sp.label)) {
        sp.label = '';
        const labelDom = document.getElementById(`b${n}-s${i + 1}-label`);
        if (labelDom) labelDom.value = '';
      }
    }
  }

  config.wleds = [];
  for (const { id, port, baud } of rows) {
    config.wleds.push({ id, port, baud });
    const sp = config.serialPorts[port - 1];
    sp.claimedBy = { type: 'wled', id };
    if (!reserve) { _restorePortFromBaseline(n, port); continue; }
    sp.label        = 'WLED ' + id;
    sp.broadcastOut = false;
    sp.broadcastIn  = false;
    sp.baud         = baud;   // keep the serial port baud consistent with ?BAUD
    // Mirror baud + label into the serial-section DOM too, so an EXPORT (which
    // reads the DOM via syncSerialUIToConfig, not syncWLEDsToConfig) can't read
    // a stale value back over these — matches syncMaestrosToConfig.
    const baudDom  = document.getElementById(`b${n}-s${port}-baud`);
    if (baudDom)  baudDom.value  = baud;
    const labelDom = document.getElementById(`b${n}-s${port}-label`);
    if (labelDom) labelDom.value = 'WLED ' + id;
  }

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);    // also re-filters the Maestro + WLED port dropdowns
  updateKyberPortDropdown(n);
}

// Live-control block is shown when this board hosts >=1 WLED. The Target dropdown
// lists the configured WLED IDs so the buttons address a specific one (;L<id>,…).
function updateWLEDSectionUI(n) {
  const controls = document.getElementById(`b${n}-wled-controls`);
  if (!controls) return;
  const locals  = boardConfigs[n]?.wleds ?? [];
  const remotes = boardConfigs[n]?.wledRemotes ?? [];
  // ;L<id> routes to whichever board hosts the id, so both local AND remote WLEDs
  // are firable from this board's controls.
  const ids = [...new Set([...locals.map(w => w.id), ...remotes.map(w => w.id)])].sort((a, b) => a - b);
  controls.style.display = ids.length ? '' : 'none';
  const target = document.getElementById(`b${n}-wled-target`);
  if (target) {
    const cur = target.value;
    target.innerHTML = ids.map(id => `<option value="${id}">WLED ${id}</option>`).join('');
    if (ids.some(id => String(id) === cur)) target.value = cur;   // preserve selection
  }
}

// Fire a runtime ;L<id>,<action> to the selected WLED. Reuses the sequence-Test
// routing so it works on a direct USB board and a remote board via its relay.
async function wledSend(n, action) {
  const cmdChar = _liveCmdChar(n);
  const id  = document.getElementById(`b${n}-wled-target`)?.value || '';
  const cmd = `${cmdChar}L${id},${action}`;
  const relayN = remoteRelayForBoard[n];
  if (relayN) {
    const relayConn = boardConnections[relayN];
    if (!relayConn?.isConnected()) { showToast(`Relay WCB ${relayN} not connected`, 'error'); return; }
    const sessionId = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
    const relayFc   = _relayFuncChar(relayN);
    const targetWCB = boardConfigs[n]?.wcbNumber || n;
    const mgmtCmd = `${relayFc}MGMT,FRAG,${targetWCB},${sessionId},0,1,${cmd}`;
    await sendMgmtReliable(relayConn, mgmtCmd, relayN);
    showToast(`Sent: ${cmd} (remote)`, 'info');
  } else {
    const conn = boardConnections[n];
    if (!conn?.isConnected()) { showToast('Board not connected', 'error'); return; }
    conn.send(cmd + '\r');
    termLog(n, cmd, 'in');
    showToast(`Sent: ${cmd}`, 'info');
  }
}

function wledFirePreset(n) {
  const ps = parseInt(document.getElementById(`b${n}-wled-ps`)?.value);
  if (!(ps >= 1)) { showToast('Enter a preset number (1 or higher)', 'error'); return; }
  wledSend(n, `PS,${ps}`);
}

function wledSetBri(n) {
  let v = parseInt(document.getElementById(`b${n}-wled-bri`)?.value);
  if (isNaN(v)) v = 128;
  v = Math.max(0, Math.min(255, v));
  wledSend(n, `BRI,${v}`);
}

function syncSerialUIToConfig(n) {
  const config = boardConfigs[n];
  if (!config) return;
  for (let p = 1; p <= 5; p++) {
    // Fall back to the CONFIGURED value, not 9600: a select that renders blank (no matching
    // option) would otherwise silently rewrite a good baud to 9600 on the next push.
    { const rawB = parseInt(document.getElementById(`b${n}-s${p}-baud`)?.value);
      config.serialPorts[p - 1].baud = rawB || config.serialPorts[p - 1].baud || 9600; }
    // Only read broadcast toggles for unclaimed or soft-claimed (serial-map) ports.
    // Hard claims (pwm/kyber/maestro/mp3) forcibly uncheck those boxes in updatePortClaimUI,
    // so reading them back would corrupt the config with spurious BCAST,OFF commands.
    // serial-map is a soft claim — the toggles remain live and should be synced normally.
    const claimType = config.serialPorts[p - 1].claimedBy?.type;
    const hardClaim = claimType && claimType !== 'serial-map' && claimType !== 'kyber-reserved';
    if (!hardClaim) {
      config.serialPorts[p - 1].broadcastIn  = document.getElementById(`b${n}-s${p}-bcin`)?.checked ?? true;
      config.serialPorts[p - 1].broadcastOut = document.getElementById(`b${n}-s${p}-bcout`)?.checked ?? true;
    }
    config.serialPorts[p - 1].label = document.getElementById(`b${n}-s${p}-label`)?.value ?? '';
  }
}

function populateUIFromConfig(n, config) {
  const wcbNumSel = document.getElementById(`b${n}-wcb-number`);
  if (wcbNumSel) {
    const selectedWcb = config.wcbNumber || n;
    const qty = Math.max(
      systemConfig?.general?.wcbQuantity || 0,
      parseInt(document.getElementById('g-wcbq')?.value) || 0,
      config.wcbQuantity || 0,
      selectedWcb   // always include the board's self-reported number
    );
    populateWCBDropdown(wcbNumSel, qty, selectedWcb, true);
  }

  // Alias input + header/nav label
  const aliasEl = document.getElementById(`b${n}-alias`);
  if (aliasEl) aliasEl.value = (config.alias || '').slice(0, 24);

  // Slot type + Client alias (Wizard-only — never touch the physical board)
  const cAliasEl = document.getElementById(`b${n}-client-alias`);
  if (cAliasEl) cAliasEl.value = (config.clientAlias || '').slice(0, 24);
  updateSlotTypeUI(n);   // sets radio, body/client-pane visibility, header

  const hwSel = document.getElementById(`b${n}-hw-version`);
  if (hwSel) { hwSel.value = config.hwVersion || 0; onHWVersionChange(n, true); }

  // LED pin — only visible for HW 3.1/3.2; handle preset vs custom values
  const ledPinSel    = document.getElementById(`b${n}-led-pin`);
  const ledPinCustom = document.getElementById(`b${n}-led-pin-custom`);
  if (ledPinSel) {
    const pin       = config.statusLedPin || 38;
    const presets   = ['38', '48', '47'];
    if (presets.includes(String(pin))) {
      ledPinSel.value = String(pin);
      if (ledPinCustom) ledPinCustom.style.display = 'none';
    } else {
      ledPinSel.value = '0';                  // "Other…"
      if (ledPinCustom) { ledPinCustom.value = pin; ledPinCustom.style.display = ''; }
    }
  }

  // Software version — show board version with update check, or '—' if not yet known
  updateBoardSwVersionDisplay(n);

  for (let p = 1; p <= 5; p++) {
    const sp = config.serialPorts[p - 1];
    const el = (id) => document.getElementById(`b${n}-s${p}-${id}`);
    if (el('baud') && ![...el('baud').options].some(o => +o.value === sp.baud)) {
      el('baud').innerHTML = _serialBaudOptions(p, sp.baud);   // a baud the table was not built with (marked (!))
    }
    if (el('baud'))  el('baud').value   = sp.baud;
    if (el('bcin'))  el('bcin').checked = sp.broadcastIn;
    if (el('bcout')) el('bcout').checked = sp.broadcastOut;
    if (el('label')) el('label').value  = sp.label;
  }

  // WiFi — per board. Tolerate a config from an older backup that has no wifi
  // block at all rather than throwing half-way through populating the card.
  const w = config.wifi ?? { mode: 'off' };
  const wifiInput = document.querySelector(`input[name="b${n}-wifi"][value="${w.mode ?? 'off'}"]`);
  if (wifiInput) wifiInput.checked = true;
  const setVal = (id, v) => { const e = document.getElementById(`b${n}-wifi-${id}`); if (e) e.value = v ?? ''; };
  setVal('ap-ssid',   w.apSsid);
  setVal('ap-pass',   w.apPass);
  setVal('join-ssid', w.joinSsid);
  setVal('join-pass', w.joinPass);
  setVal('token',     config.wifiToken);
  _showWifiTokenProblem(n);
  updateWifiVisibility(n, w.mode ?? 'off');

  // Kyber — None / Local / Remote are all directly selectable. "Remote" means
  // this board has no local Kyber but listens for Maestro/Pololu broadcasts
  // (e.g. driven by NaviCore).
  const kyberInput = document.querySelector(`input[name="b${n}-kyber"][value="${config.kyber.mode}"]`);
  if (kyberInput) {
    kyberInput.checked = true;
    const isLocal = config.kyber.mode === 'local';
    document.getElementById(`b${n}-kyber-port-wrap`).style.display = isLocal ? '' : 'none';
    const tw = document.getElementById(`b${n}-kyber-targets-wrap`);
    if (tw) tw.style.display = isLocal ? '' : 'none';
    const bw = document.getElementById(`b${n}-kyber-baud-wrap`);
    if (bw) bw.style.display = isLocal ? '' : 'none';
    const mw = document.getElementById(`b${n}-kyber-marc-port-wrap`);
    if (mw) mw.style.display = isLocal ? '' : 'none';
    updateKyberPortDropdown(n);
    updateKyberMarcPortDropdown(n);
    if (isLocal && config.kyber.port) {
      const portSel = document.getElementById(`b${n}-kyber-port`);
      if (portSel) portSel.value = config.kyber.port;
      // Derive kyber baud from the serial port baud (populated from ?BAUD commands in backup)
      const kyberBaud = config.serialPorts[config.kyber.port - 1]?.baud
                     ?? config.kyber.baud
                     ?? 115200;
      const baudSel = document.getElementById(`b${n}-kyber-baud`);
      if (baudSel) baudSel.value = kyberBaud;
    }
    if (isLocal) {
      const marcSel = document.getElementById(`b${n}-kyber-marc-port`);
      if (marcSel) marcSel.value = config.kyber.marcduinoPort ?? 0;
      populateKyberTargetsFromConfig(n, config);
    }
  }
  // The local-Kyber board's "Will target" panel lists every board's Maestros, so a board loaded after it refreshes it
  // too: it was filled only when the Kyber board itself was loaded, and left out every board pulled later.
  const kyberBoard = findKyberLocalBoard();
  if (kyberBoard !== null && kyberBoard !== n) populateKyberTargetsFromConfig(kyberBoard, boardConfigs[kyberBoard]);
  updateRemoteSectionsUI(n);
  // Sequences
  const tbody = document.getElementById(`b${n}-seq-tbody`);
  if (tbody) {
    tbody.innerHTML = '';
    for (const seq of config.sequences) appendSequenceRow(n, seq.key, seq.value, { bulk: true });
    updateSequencePlayButtons(n);
    refreshAllSeqSharedIndicators();   // board n's keys changed → refresh every board's hints
    _seqPager(n).page = 1;
    applySeqPager(n);                  // one page of them, with the filter kept
  }

  // Variables
  const varTbody = document.getElementById(`b${n}-var-tbody`);
  if (varTbody) {
    varTbody.innerHTML = '';
    for (const v of (config.variables ?? [])) appendVariableRow(n, v.name, v.value);
  }

  // MP3 Trigger — Enable toggle + Local/Remote sub-radio + fields
  {
    const mp3Mode = config.mp3.enabled ? 'local' : (config.mp3.remoteWCB > 0 ? 'remote' : 'none');
    const on = mp3Mode !== 'none';
    const enableEl = document.getElementById(`b${n}-mp3-enable`);
    if (enableEl) enableEl.checked = on;
    const blockEl = document.getElementById(`b${n}-mp3-block`);
    if (blockEl) blockEl.style.display = on ? '' : 'none';
    const mp3Input = on ? document.querySelector(`input[name="b${n}-mp3"][value="${mp3Mode}"]`) : null;
    if (mp3Input) {
      mp3Input.checked = true;
      const isLocal  = mp3Mode === 'local';
      const isRemote = mp3Mode === 'remote';
      ['port', 'baud', 'vol', 'onerr'].forEach(id => {
        const el = document.getElementById(`b${n}-mp3-${id}-wrap`);
        if (el) el.style.display = isLocal ? '' : 'none';
      });
      const remoteWrap = document.getElementById(`b${n}-mp3-remote-wrap`);
      if (remoteWrap) remoteWrap.style.display = isRemote ? '' : 'none';
      updateMP3PortDropdown(n);
      if (isLocal && config.mp3.port) {
        const portSel = document.getElementById(`b${n}-mp3-port`);
        if (portSel) portSel.value = config.mp3.port;
        // Apply S3-S5 baud cap in the dropdown
        const baudSel = document.getElementById(`b${n}-mp3-baud`);
        if (baudSel) {
          const isSoftSerial = config.mp3.port >= 3;
          for (const opt of baudSel.options) {
            opt.hidden = isSoftSerial && parseInt(opt.value) > 57600;
          }
          baudSel.value = config.mp3.baud ?? 9600;
        }
        const volEl = document.getElementById(`b${n}-mp3-vol`);
        if (volEl) volEl.value = config.mp3.volume ?? 0;
        const onErrEl = document.getElementById(`b${n}-mp3-onerr`);
        if (onErrEl) onErrEl.value = config.mp3.onError ?? '';
      } else if (isRemote) {
        _populateRouteHostDropdown(n, document.getElementById(`b${n}-mp3-remote-wcb`), config.mp3.remoteWCB);
      }
    }
  }

  // HCR Vocalizer — Enable toggle + Local/Remote sub-radio + fields
  {
    const hcrMode = config.hcr.enabled ? 'local' : (config.hcr.remoteWCB > 0 ? 'remote' : 'none');
    const on = hcrMode !== 'none';
    const enableEl = document.getElementById(`b${n}-hcr-enable`);
    if (enableEl) enableEl.checked = on;
    const blockEl = document.getElementById(`b${n}-hcr-block`);
    if (blockEl) blockEl.style.display = on ? '' : 'none';
    const hcrInput = on ? document.querySelector(`input[name="b${n}-hcr"][value="${hcrMode}"]`) : null;
    if (hcrInput) {
      hcrInput.checked = true;
      const isLocal  = hcrMode === 'local';
      const isRemote = hcrMode === 'remote';
      ['port', 'baud', 'poll'].forEach(id => {
        const el = document.getElementById(`b${n}-hcr-${id}-wrap`);
        if (el) el.style.display = isLocal ? '' : 'none';
      });
      const remoteWrap = document.getElementById(`b${n}-hcr-remote-wrap`);
      if (remoteWrap) remoteWrap.style.display = isRemote ? '' : 'none';
      updateHCRPortDropdown(n);
      if (isLocal && config.hcr.port) {
        const portSel = document.getElementById(`b${n}-hcr-port`);
        if (portSel) portSel.value = config.hcr.port;
        const baudSel = document.getElementById(`b${n}-hcr-baud`);
        if (baudSel) {
          const isSoftSerial = config.hcr.port >= 3;   // S3-S5 capped at 57600
          for (const opt of baudSel.options) {
            opt.hidden = isSoftSerial && parseInt(opt.value) > 57600;
          }
          baudSel.value = config.hcr.baud ?? 9600;
        }
        const pollEl = document.getElementById(`b${n}-hcr-poll`);
        if (pollEl) pollEl.value = config.hcr.poll ?? 10;
      } else if (isRemote) {
        _populateRouteHostDropdown(n, document.getElementById(`b${n}-hcr-remote-wcb`), config.hcr.remoteWCB);
      }
    }
  }

  // DFPlayer Mini — Enable toggle + Local/Remote sub-radio + fields
  {
    const dfpMode = (config.dfp && config.dfp.enabled) ? 'local'
                  : (config.dfp && config.dfp.remoteWCB > 0 ? 'remote' : 'none');
    const on = dfpMode !== 'none';
    const enableEl = document.getElementById(`b${n}-dfp-enable`);
    if (enableEl) enableEl.checked = on;
    const blockEl = document.getElementById(`b${n}-dfp-block`);
    if (blockEl) blockEl.style.display = on ? '' : 'none';
    const dfpInput = on ? document.querySelector(`input[name="b${n}-dfp"][value="${dfpMode}"]`) : null;
    if (dfpInput) {
      dfpInput.checked = true;
      const isLocal  = dfpMode === 'local';
      const isRemote = dfpMode === 'remote';
      ['port', 'vol', 'onerr'].forEach(id => {
        const el = document.getElementById(`b${n}-dfp-${id}-wrap`);
        if (el) el.style.display = isLocal ? '' : 'none';
      });
      const remoteWrap = document.getElementById(`b${n}-dfp-remote-wrap`);
      if (remoteWrap) remoteWrap.style.display = isRemote ? '' : 'none';
      updateDFPPortDropdown(n);
      if (isLocal && config.dfp.port) {
        const portSel = document.getElementById(`b${n}-dfp-port`);
        if (portSel) portSel.value = config.dfp.port;
        const volEl = document.getElementById(`b${n}-dfp-vol`);
        if (volEl) volEl.value = config.dfp.volume ?? 15;
        const onErrEl = document.getElementById(`b${n}-dfp-onerr`);
        if (onErrEl) onErrEl.value = config.dfp.onError ?? '';
      } else if (isRemote) {
        _populateRouteHostDropdown(n, document.getElementById(`b${n}-dfp-remote-wcb`), config.dfp.remoteWCB);
      }
    }
  }

  // WLED (serial lighting) — ID-addressed, multi-row
  populateWLEDsFromConfig(n, config);

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);
  updateHCRStatusBtn(n);
  updateKyberPortDropdown(n);
  updateKyberMarcPortDropdown(n);
  populateMaestrosFromConfig(n, config);
  populateMappingsFromConfig(n, config);
  // Detect and mark bidirectional pairs once all board configs are available
  detectBidirMappings(n);
  // Also re-check other boards whose mappings point to this board
  for (let bn = 1; bn <= 20; bn++) { if (bn !== n && boardConfigs[bn]) detectBidirMappings(bn); }
}

function updatePushAllButton() {
  const btn = document.getElementById('btn-push-all');
  if (!btn) return;
  // Amber if any visible board section has an unsaved badge showing, or general settings are dirty
  const anyUnsaved = generalSettingsDirty || !!document.querySelector('[id$="-unsaved-badge"]:not([style*="none"])');
  btn.classList.toggle('btn-success', !anyUnsaved);
  btn.classList.toggle('btn-pending', anyUnsaved);
}

// Live one-line board summary shown on the left of the action bar.
function updateActionSummary(n) {
  const el = document.getElementById(`b${n}-action-summary`);
  if (!el) return;
  const cfg = boardConfigs[n];
  if (!cfg) { el.textContent = ''; return; }
  const parts = [];
  if (cfg.hcr && cfg.hcr.enabled && cfg.hcr.port) parts.push(`HCR on S${cfg.hcr.port}`);
  if (cfg.mp3 && cfg.mp3.enabled && cfg.mp3.port) parts.push(`MP3 on S${cfg.mp3.port}`);
  if (cfg.dfp && cfg.dfp.enabled && cfg.dfp.port) parts.push(`DFPlayer on S${cfg.dfp.port}`);
  const maps = (cfg.mappings || []).length;
  if (maps) parts.push(`${maps} mapping${maps === 1 ? '' : 's'}`);
  const maes = (cfg.maestros || []).length;
  if (maes) parts.push(`${maes} Maestro${maes === 1 ? '' : 's'}`);
  const seqs = (cfg.sequences || []).length;
  if (seqs) parts.push(`${seqs} sequence${seqs === 1 ? '' : 's'}`);
  const vars = (cfg.variables || []).length;
  if (vars) parts.push(`${vars} variable${vars === 1 ? '' : 's'}`);
  el.textContent = parts.join('  \u00b7  ');
}

function updateBoardStatusBadge(n, state) {
  updateActionSummary(n);
  const unsavedBadge = document.getElementById(`b${n}-unsaved-badge`);
  const goBtn        = document.getElementById(`b${n}-btn-go`);
  if (state === 'unsaved') {
    if (unsavedBadge) unsavedBadge.style.display = '';
    // Amber Push Config button when there are pending changes
    if (goBtn && !goBtn.disabled) {
      goBtn.classList.remove('btn-success'); goBtn.classList.add('btn-pending');
    }
    updatePushAllButton();
    return;  // leave the connection badge alone
  }
  if (unsavedBadge) unsavedBadge.style.display = 'none';
  // Restore Push Config button to green
  if (goBtn) { goBtn.classList.remove('btn-pending'); goBtn.classList.add('btn-success'); }
  updatePushAllButton();

  const badge = document.getElementById(`b${n}-status-badge`);
  if (!badge) return;
  badge.className = 'badge';
  const states = {
    configured: ['badge-green',  '✅ Configured'],
    connected:  ['badge-green',  '● Connected'],
    remote:     ['badge-green',  '📡 Remote'],
    retrying:   ['badge-yellow', '↻ Retrying…'],
    error:      ['badge-red',    '✕ Pull Failed'],
    default:    ['badge-default','Not Connected'],
  };
  const [cls, text] = states[state] ?? states.default;
  badge.classList.add(cls);
  badge.textContent = text;

  // Keep the right-side status bar in sync with the badge colour
  const section = document.getElementById(`section-board-${n}`);
  if (section) {
    section.classList.remove('status-connected', 'status-retrying', 'status-error', 'status-disconnected');
    if      (cls === 'badge-green')  section.classList.add('status-connected');
    else if (cls === 'badge-yellow') section.classList.add('status-retrying');
    else if (cls === 'badge-red')    section.classList.add('status-error');
    else                             section.classList.add('status-disconnected'); // not connected → red
  }

  // Show retry button only when pull failed on a remote board
  const retryBtn = document.getElementById(`b${n}-btn-retry`);
  if (retryBtn) retryBtn.style.display = (state === 'error' && remoteRelayForBoard[n]) ? '' : 'none';
}

// ─── Maestro ──────────────────────────────────────────────────────
function addMaestroRow(n) {
  appendMaestroRow(n, { id: 1, port: null, baud: 115200 });
}

function appendMaestroRow(n, maestro, readOnly = false) {
  const tbody = document.getElementById(`b${n}-maestro-tbody`);
  if (!tbody) return;

  const rowNum   = tbody.rows.length + 1;
  const rowId    = `maestro-row-${n}-${++_rowIdCounter}`;
  const dis      = readOnly ? 'disabled' : '';
  const dimStyle = readOnly ? 'style="opacity:0.5"' : '';

  // Devices are ids 1-8 ONLY. id 9 (all-local) and id 0 (all-Maestros) are reserved ROUTING
  // targets in the firmware and are never stored as slots, so offering 9 produced a config the
  // board rejects (WCB_Maestro.cpp). See the slot-identity rules in CLAUDE.md.
  const idOptions = Array.from({length: 8}, (_, i) => i + 1).map(v =>
    `<option value="${v}" ${v === maestro.id ? 'selected' : ''}>${v}</option>`
  ).join('');

  // Baud options filtered by port (ports 3-5 cap at 57600)
  const maxBaud = (maestro.port >= 3) ? 57600 : Infinity;
  const safeBaud = Math.min(maestro.baud, maxBaud);
  const baudOptions = BAUD_RATES.filter(b => b <= maxBaud).map(b =>
    `<option value="${b}" ${b === safeBaud ? 'selected' : ''}>${b.toLocaleString()}</option>`
  ).join('');

  const kyberBoard = findKyberLocalBoard();
  const deleteBtn = readOnly
    ? `<span class="kyber-lock" title="Managed by Kyber targets on WCB ${kyberBoard}" style="opacity:0.4;font-size:18px;padding:0 8px">&#128274;</span>`
    : `<button class="btn btn-danger btn-sm btn-icon" onclick="removeMaestroRow(${n},'${rowId}')">&#128465;</button>`;

  const tr = document.createElement('tr');
  tr.id = rowId;
  tr.setAttribute('data-readonly', readOnly ? '1' : '0');
  tr.innerHTML = `
    <td style="color:var(--text3)" ${dimStyle}>${rowNum}</td>
    <td ${dimStyle}><select id="${rowId}-id" ${dis} onchange="onMaestroChange(${n})">${idOptions}</select></td>
    <td><select id="${rowId}-port" ${dis} onchange="onMaestroPortChange(${n},'${rowId}')">
      <option value="">&#8212; Select &#8212;</option>
    </select></td>
    <td ${dimStyle}><select id="${rowId}-baud" ${dis} onchange="onMaestroChange(${n})">${baudOptions}</select></td>
    <td>${deleteBtn}</td>
  `;
  tbody.appendChild(tr);

  refreshMaestroPortDropdown(n, rowId, maestro.port);
}

function refreshMaestroPortDropdown(n, rowId, selectedPort) {
  const portSel = document.getElementById(`${rowId}-port`);
  if (!portSel) return;
  const config = boardConfigs[n];

  // Find which ports are claimed by OTHER maestro rows (not this one)
  const otherClaims = new Set();
  document.getElementById(`b${n}-maestro-tbody`)?.querySelectorAll('tr').forEach(row => {
    if (row.id === rowId) return; // skip self
    const p = parseInt(row.querySelector('[id$="-port"]')?.value);
    if (p) otherClaims.add(p);
  });

  portSel.innerHTML = '<option value="">— Select —</option>';
  for (let p = 1; p <= 5; p++) {
    const claim = config?.serialPorts?.[p - 1]?.claimedBy;
    // Match the HCR/MP3/WLED port dropdowns' "unclaimed or mine" rule: offer a
    // port only if THIS row already holds it, or it's free, or the only claim on
    // it is a stray Maestro claim (not another live row). Anything held by HCR,
    // MP3, WLED, Kyber, PWM or a serial map — or by a DIFFERENT Maestro row — is
    // filtered out so two features can't fight over the same UART.
    // 'kyber-reserved' is not a hold: it keeps devices and PWM off S1 of a remote-Maestro
    // board, while that board's Maestro belongs there. The firmware refuses a Maestro only
    // on a local Kyber's own port (the 'kyber' claim).
    const heldByOtherFeature = claim && claim.type !== 'maestro' && claim.type !== 'kyber-reserved';
    const heldByOtherMaestro = otherClaims.has(p);
    const offer = (p === selectedPort) || (!heldByOtherFeature && !heldByOtherMaestro);
    if (!offer) continue;

    const opt = document.createElement('option');
    opt.value = p;
    opt.textContent = `Serial ${p}`;
    if (p === selectedPort) opt.selected = true;
    portSel.appendChild(opt);
  }
}

// Re-filter every open Maestro row's port dropdown on board n. Call whenever a
// port claim may have changed elsewhere (HCR/MP3/WLED/Kyber/PWM/serial-map) so a
// Maestro dropdown can't keep offering a port another feature just claimed.
function refreshAllMaestroPortDropdowns(n) {
  document.getElementById(`b${n}-maestro-tbody`)?.querySelectorAll('tr').forEach(row => {
    const portSel = row.querySelector('[id$="-port"]');
    if (portSel) refreshMaestroPortDropdown(n, row.id, parseInt(portSel.value) || null);
  });
}

function onMaestroPortChange(n, rowId) {
  const portSel = document.getElementById(`${rowId}-port`);
  const baudSel = document.getElementById(`${rowId}-baud`);
  if (portSel && baudSel) {
    const port    = parseInt(portSel.value) || 0;
    const maxBaud = port >= 3 ? 57600 : Infinity;

    // Preserve the current maestro baud — clamp to the new port's max if needed.
    // Do NOT read from the serial port's stored baud; the maestro baud is authoritative
    // and syncMaestrosToConfig will push it back to the serial port.
    const curBaud = parseInt(baudSel.value) || 57600;

    baudSel.innerHTML = BAUD_RATES.filter(b => b <= maxBaud).map(b =>
      `<option value="${b}" ${b === Math.min(curBaud, maxBaud) ? 'selected' : ''}>${b.toLocaleString()}</option>`
    ).join('');
  }
  onMaestroChange(n);
}

// Rebuild the system-wide Maestro routing table after ANY board's Maestros
// change. Every WCB needs the full table (id→wcb/port/baud) so it can forward a
// Maestro command to whichever board hosts that Maestro over ESP-NOW — the
// wizard builds this per board, but tools-page edits previously only updated the
// edited board. Also refreshes the Kyber-local board's embedded targets. Any
// board whose table actually changes is flagged unsaved so it gets re-pushed.
// Returns the number of OTHER boards (besides `editedN`) that changed.
function rebuildMaestroRoutingTables(editedN) {
  const all = [];
  for (const k in boardConfigs) {
    const cfg = boardConfigs[k];
    if (!cfg || cfg.type === 'client') continue;
    for (const m of (cfg.maestros || [])) {
      all.push({ id: m.id, wcb: cfg.wcbNumber, port: m.port, baud: m.baud });
    }
  }
  const snap = JSON.stringify(all);
  let othersChanged = 0;
  for (const k in boardConfigs) {
    const cfg = boardConfigs[k];
    if (!cfg || cfg.type === 'client') continue;
    let changed = false;
    if (JSON.stringify(cfg.maestroTable ?? null) !== snap) { cfg.maestroTable = JSON.parse(snap); changed = true; }
    // The Kyber-local board embeds the same full list as its KYBER,LOCAL targets.
    if (cfg.kyber?.mode === 'local' && JSON.stringify(cfg.kyber.targets ?? null) !== snap) {
      cfg.kyber.targets = JSON.parse(snap); changed = true;
    }
    if (changed) {
      updateBoardStatusBadge(k, 'unsaved');   // routing changed → needs re-push
      if (String(k) !== String(editedN)) othersChanged++;
    }
  }
  return othersChanged;
}

function onMaestroChange(n) {
  syncMaestrosToConfig(n);
  onBoardFieldChange(n);
  // Reconcile remote mode with Maestro presence: a board that gains a Maestro
  // under NaviCore starts listening for broadcasts; a board that loses its last
  // Maestro drops out of remote (remote is meaningless with no Maestro).
  reconcileRemoteWithMaestros(n);
  // Propagate the full Maestro routing table to EVERY board (so W1/W3 learn about
  // a Maestro added on W2, etc.) — works with or without a Kyber-local board.
  const othersChanged = rebuildMaestroRoutingTables(n);
  // Refresh the auto-computed Kyber targets display on the LOCAL board (if any)
  const kyberBoard = findKyberLocalBoard();
  if (kyberBoard !== null) {
    populateKyberTargetsFromConfig(kyberBoard, boardConfigs[kyberBoard]);
    if (kyberBoard !== n) showKyberRepushWarning(kyberBoard);
  }
  if (othersChanged > 0) {
    showToast(`Maestro routing updated on ${othersChanged} other board${othersChanged === 1 ? '' : 's'} — re-push them (or Push All)`, 'info', 6000);
  }
}

function syncMaestrosToConfig(n) {
  const config = boardConfigs[n];
  if (!config) return;
  const tbody = document.getElementById(`b${n}-maestro-tbody`);
  const rows  = [];
  tbody?.querySelectorAll('tr').forEach(row => {
    const id   = parseInt(row.querySelector('[id$="-id"]')?.value);
    const port = parseInt(row.querySelector('[id$="-port"]')?.value);
    const baud = parseInt(row.querySelector('[id$="-baud"]')?.value) || 57600;
    if (id && port) rows.push({ id, port, baud });
  });

  // A port's label and baud follow a Maestro only where the push changes it; everywhere else the port goes back to
  // what the board reported, which also undoes an earlier sync's write once the user takes the edit back. Both used to
  // be rewritten for every row on every sync, so a pulled board pushed with no edit relabelled its Maestro port -
  // 'Dome Maestro', or a port the board had left blank, became 'Maestro 1' (W-4, docs/hil_plan/WCB.md); and written
  // once and never put back, a Maestro baud edit undone still pushed a lone ?BAUD with no ?MAESTRO line, leaving the
  // port at a baud its Maestro does not use.
  //  - Baud: a ?MAESTRO line sets its port to the Maestro's baud on the board (configureMaestro, WCB_Maestro.cpp), and
  //    the push sends the whole table whenever any of it changed - so then every port follows its row here.
  //  - Label: the Wizard's own; the board never sets one. A Maestro new on its port gets 'Maestro <id>' in place of
  //    an empty or automatic label; a Maestro the board already has there keeps the label the board reported.
  const base         = boardBaselines[n];
  const baseRows     = base?.maestros ?? [];
  const tableChanged = !base || JSON.stringify(baseRows) !== JSON.stringify(rows);
  const isNew        = (r) => !baseRows.some(b => b.id === r.id && b.port === r.port);
  const baseHeld     = new Set(baseRows.map(m => m.port));
  const AUTO_LABEL   = /^Maestro \d+$/;
  const setLabel = (port, text) => {
    config.serialPorts[port - 1].label = text;
    const el = document.getElementById(`b${n}-s${port}-label`);
    if (el) el.value = text;
  };

  // Release the ports no row holds any more: one only this session claimed (a Maestro added here, then removed or
  // moved on) goes back to what the board reported; one the board's own Maestro leaves loses its automatic label.
  const held = new Set(rows.map(r => r.port));
  for (let i = 0; i < config.serialPorts.length; i++) {
    const sp = config.serialPorts[i];
    if (sp.claimedBy?.type !== 'maestro') continue;
    sp.claimedBy = null;
    if (held.has(i + 1)) continue;
    if (base && !baseHeld.has(i + 1)) _restorePortFromBaseline(n, i + 1);
    else if (AUTO_LABEL.test(sp.label ?? '')) setLabel(i + 1, '');
  }

  config.maestros = [];
  if (!tbody) return;

  for (const r of rows) {
    config.maestros.push(r);
    const sp = config.serialPorts[r.port - 1];
    sp.claimedBy = { type: 'maestro', id: r.id };
    if (!isNew(r)) _restorePortFromBaseline(n, r.port, ['label']);
    else if (!sp.label || AUTO_LABEL.test(sp.label)) setLabel(r.port, `Maestro ${r.id}`);
    if (!tableChanged) {
      _restorePortFromBaseline(n, r.port, ['baud']);
    } else {
      sp.baud = r.baud;
      const serialBaudEl = document.getElementById(`b${n}-s${r.port}-baud`);
      if (serialBaudEl) serialBaudEl.value = r.baud;
    }
  }

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);   // also re-filters every Maestro row's port dropdown
  updateKyberPortDropdown(n);
}

function removeMaestroRow(n, rowId) {
  document.getElementById(rowId)?.remove();
  // Renumber
  const tbody = document.getElementById(`b${n}-maestro-tbody`);
  tbody?.querySelectorAll('tr').forEach((row, i) => {
    row.cells[0].textContent = i + 1;
  });
  // Route through onMaestroChange so the remote-mode reconcile runs — removing
  // the last Maestro must drop the board out of remote (and re-push the clear).
  onMaestroChange(n);
}

function populateMaestrosFromConfig(n, config) {
  const tbody = document.getElementById(`b${n}-maestro-tbody`);
  if (!tbody) return;
  tbody.innerHTML = '';
  // Each board's local maestros are always editable — never grey them out.
  // (A maestro may also appear in the Kyber-local board's target list, but that
  // reflects how the Kyber LOCAL command reaches it via ESP-NOW; it doesn't make
  // the local row read-only on its own board.)
  for (const m of config.maestros) {
    appendMaestroRow(n, m);
  }
}

// ─── Mappings ─────────────────────────────────────────────────────
function addMappingRow(n) {
  appendMappingRow(n, { type: 'Serial', sourcePort: null, rawMode: false, destinations: [] });
}

function appendMappingRow(n, mapping, { bidirFrom = null } = {}) {
  const container = document.getElementById(`b${n}-mappings-container`);
  if (!container) return;

  // Show column headers once there's at least one mapping
  const headers = document.getElementById(`b${n}-mapping-headers`);
  if (headers) headers.style.display = '';

  const rowId    = `map-row-${n}-${++_rowIdCounter}`;
  const isSerial = mapping.type !== 'PWM';
  const div      = document.createElement('div');
  div.id         = rowId;
  div.className  = 'mapping-card';
  if (bidirFrom) div.dataset.bidirFrom = bidirFrom;

  div.innerHTML = `
    <div class="mapping-card-main">
      <select id="${rowId}-type" class="mc-type" onchange="onMappingTypeChange('${rowId}',${n})">
        <option value="Serial" ${mapping.type==='Serial'?'selected':''}>Serial</option>
        <option value="PWM"    ${mapping.type==='PWM'   ?'selected':''}>PWM</option>
      </select>
      <select id="${rowId}-src" class="mc-src" onchange="onMappingChange('${rowId}',${n})">
        <option value="">— Select —</option>
      </select>
      <span class="mc-toggle" id="${rowId}-raw-wrap" style="visibility:${isSerial?'visible':'hidden'}">
        <label class="toggle">
          <input type="checkbox" id="${rowId}-raw" ${mapping.rawMode?'checked':''} onchange="onMappingChange('${rowId}',${n})">
          <span class="toggle-track"></span>
        </label>
      </span>
      <span class="mc-toggle" id="${rowId}-bidir-wrap" style="visibility:${isSerial?'visible':'hidden'}" title="Mirror this mapping on the destination board automatically">
        <label class="toggle">
          <input type="checkbox" id="${rowId}-bidir" ${mapping.bidir?'checked':''} onchange="onBidirChange('${rowId}',${n})">
          <span class="toggle-track"></span>
        </label>
      </span>
      <div style="flex:1"></div>
      <button class="btn btn-primary btn-sm" onclick="saveMappingRow('${rowId}',${n})">Save</button>
      <button class="btn btn-danger btn-sm btn-icon" onclick="removeMappingRow('${rowId}',${n})">🗑</button>
    </div>
    <div id="${rowId}-destinations" class="mapping-destinations"></div>
    <button class="btn btn-ghost btn-sm" style="margin-top:6px" onclick="addMappingDestination('${rowId}',${n})">+ Add Destination</button>
  `;
  container.appendChild(div);

  refreshMappingSourceDropdown(n, rowId, mapping.sourcePort);

  for (const dest of mapping.destinations) {
    appendMappingDestination(rowId, n, dest);
  }
}

function refreshMappingSourceDropdown(n, rowId, selectedPort) {
  const sel    = document.getElementById(`${rowId}-src`);
  if (!sel) return;
  const config = boardConfigs[n];

  sel.innerHTML = '<option value="">— Select —</option>';
  for (let p = 1; p <= 5; p++) {
    const claim = config?.serialPorts?.[p - 1]?.claimedBy;
    // Allow unclaimed, PWM-claimed, and serial-map-claimed ports in the source dropdown.
    // serial-map is a soft claim — the port is already a mapping source, so it must remain
    // selectable (including for its own row when re-populating from config).
    if (!claim || claim.type === 'pwm' || claim.type === 'serial-map') {
      const opt = document.createElement('option');
      opt.value = p;
      opt.textContent = `Serial ${p}`;
      if (p === selectedPort) opt.selected = true;
      sel.appendChild(opt);
    }
  }
}

function onMappingTypeChange(rowId, n) {
  const type      = document.getElementById(`${rowId}-type`)?.value;
  const isSerial  = type === 'Serial';
  const rawWrap   = document.getElementById(`${rowId}-raw-wrap`);
  const bidirWrap = document.getElementById(`${rowId}-bidir-wrap`);
  if (rawWrap)   rawWrap.style.visibility   = isSerial ? 'visible' : 'hidden';
  if (bidirWrap) bidirWrap.style.visibility = isSerial ? 'visible' : 'hidden';

  // Rebuild destination port dropdowns to add/remove S0 (USB)
  const container = document.getElementById(`${rowId}-destinations`);
  if (container) {
    container.querySelectorAll('[id^="map-dest-"]').forEach(destRow => {
      const portSel  = destRow.querySelector('[id$="-port"]');
      const curPort  = parseInt(portSel?.value) ?? null;
      const portOptions = (isSerial ? [{ v:0, l:'S0 (USB)' }] : [])
        .concat([1,2,3,4,5].map(p => ({ v:p, l:`S${p}` })))
        .map(({ v, l }) => `<option value="${v}" ${curPort===v?'selected':''}>${l}</option>`)
        .join('');
      if (portSel) portSel.innerHTML = portOptions;
    });
  }

  onMappingChange(rowId, n);
}

function onMappingChange(rowId, n) {
  syncMappingsToConfig(n);
  onBoardFieldChange(n);
  // If bidir is active, refresh reverse mappings whenever source/dest changes
  if (document.getElementById(`${rowId}-bidir`)?.checked) applyBidirMapping(rowId, n);
}

function onBidirChange(rowId, n) {
  syncMappingsToConfig(n);
  onBoardFieldChange(n);
  applyBidirMapping(rowId, n);
}

function syncMappingsToConfig(n) {
  const config = boardConfigs[n];
  if (!config) return;

  // Release pwm claims
  for (const sp of config.serialPorts) {
    if (sp.claimedBy?.type === 'pwm') sp.claimedBy = null;
  }

  config.mappings = [];
  // Do NOT clear pwmOutputPorts here. It is not derived from this board's mapping rows — it is
  // populated by the parser from what the BOARD reported (parser.js:885), recording ports that a
  // REMOTE board's PWM mapping drives on this one. The DOM rows this function rebuilds from
  // contain only local mappings plus read-only ghost rows, so wiping it on any mapping edit
  // dropped the remote-driven ports from the config and from the next diff/export.

  const container = document.getElementById(`b${n}-mappings-container`);
  if (!container) return;

  container.querySelectorAll('[id^="map-row-"]').forEach(row => {
    const rowId = row.id;
    const type  = document.getElementById(`${rowId}-type`)?.value;
    const src   = parseInt(document.getElementById(`${rowId}-src`)?.value);
    const raw   = document.getElementById(`${rowId}-raw`)?.checked   ?? false;
    const bidir = document.getElementById(`${rowId}-bidir`)?.checked ?? false;
    if (!type || !src) return;

    const destinations = [];
    row.querySelectorAll('[id^="map-dest-"]').forEach(destRow => {
      const wcb  = parseInt(destRow.querySelector('[id$="-wcb"]')?.value)  || 0;
      const port = parseInt(destRow.querySelector('[id$="-port"]')?.value);
      if (port || port === 0) destinations.push({ wcbNumber: wcb, port });
    });

    config.mappings.push({ type, sourcePort: src, rawMode: raw, bidir, destinations });
    if (src >= 1 && src <= 5 && !config.serialPorts[src-1].claimedBy) {
      config.serialPorts[src - 1].claimedBy = { type: 'pwm' };
    }
  });

  WCBParser.evaluatePortClaims(config);
  updatePortClaimUI(n);
}

async function removeMappingRow(rowId, n) {
  // Capture mapping info before removing from DOM
  const type = document.getElementById(`${rowId}-type`)?.value;
  const src  = parseInt(document.getElementById(`${rowId}-src`)?.value);
  // A bidirectional serial mapping goes with its reverse halves, found now, while the row's destinations are on the page.
  const reverses = (type === 'Serial' && src && document.getElementById(`${rowId}-bidir`)?.checked)
    ? _bidirReverseHalves(rowId, n, src) : [];

  // Remove any bidir reverse-mapping rows that were created by this row
  _removeBidirRows(rowId);
  document.getElementById(rowId)?.remove();
  const container = document.getElementById(`b${n}-mappings-container`);
  const headers   = document.getElementById(`b${n}-mapping-headers`);
  if (headers && container && container.children.length === 0) headers.style.display = 'none';
  syncMappingsToConfig(n);

  // Send clear command to the board
  if (!type || !src) return;
  if (await _sendMapCommand(n, `MAP,${type.toUpperCase()},CLEAR,S${src}`)) {
    showToast(`Mapping cleared on WCB ${boardConfigs[n]?.wcbNumber || n}`, 'success');
    if (boardBaselines[n]) boardBaselines[n].mappings = JSON.parse(JSON.stringify(boardConfigs[n]?.mappings || []));
  }
  // ...and off each destination board. Dropping the mirrored row from the page alone (_removeBidirRows) left the
  // reverse mapping running there, and no push clears it: a removed mapping builds nothing (W-21).
  for (const r of reverses) await _removeReverseHalf(r);
}

// Send one ?MAP command (its body, without the function identifier) to board n at once: direct, or as a one-chunk MGMT
// session through its relay. True when it went; a board out of reach is toasted and keeps the mapping until it is
// cleared by hand.
async function _sendMapCommand(n, body) {
  const cmd    = `${_liveFuncChar(n)}${body}`;
  const relayN = remoteRelayForBoard[n];
  try {
    if (relayN) {
      const relayConn = boardConnections[relayN];
      if (!relayConn?.isConnected()) { showToast('Relay not connected — mapping removed locally only', 'warning'); return false; }
      const sessionId = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
      const mgmtTargetWCB = boardConfigs[n]?.wcbNumber || n;
      await sendMgmtReliable(relayConn, `${_relayFuncChar(relayN)}MGMT,FRAG,${mgmtTargetWCB},${sessionId},0,1,${cmd}`, relayN);
    } else {
      const conn = boardConnections[n];
      if (!conn?.isConnected()) { showToast('Board not connected — mapping removed locally only', 'info'); return false; }
      await conn.send(cmd + '\r');
      termLog(n, cmd, 'in');
    }
    return true;
  } catch (err) {
    console.error('[removeMappingRow] send failed:', err);
    showToast('Failed to clear mapping on board', 'error');
    return false;
  }
}

// Is mapping m the reverse half of S<src> on board srcWcb: a serial mapping from `port` back to W<srcWcb>S<src>?
function _isReverseOf(m, port, srcWcb, src) {
  return String(m.type).toUpperCase() === 'SERIAL' && m.sourcePort === port &&
         (m.destinations ?? []).some(d => d.wcbNumber === srcWcb && d.port === src);
}

// The reverse halves of the bidirectional serial mapping on row rowId (board n, source port src): for each remote
// destination W<d>S<p>, the mapping S<p> -> W<n>S<src> that board d holds - by its baseline, what was sent to it.
// Found by config, not by the page's bidir link (data-bidir-from): a pull draws a board's cards again under new ids
// and the link is gone, while detectBidirMappings ticks the box again from the configs alone.
function _bidirReverseHalves(rowId, n, src) {
  const srcWcb = boardConfigs[n]?.wcbNumber || n;
  const out = [];
  document.getElementById(`${rowId}-destinations`)?.querySelectorAll('[id^="map-dest-"]').forEach(destRow => {
    const wcb  = parseInt(destRow.querySelector('[id$="-wcb"]')?.value) || 0;
    const port = parseInt(destRow.querySelector('[id$="-port"]')?.value);
    const slot = wcb > 0 && wcb !== srcWcb ? _slotForWcbNumber(wcb) : null;
    if (slot === null || slot === n || Number.isNaN(port)) return;
    const held = boardBaselines[slot]?.mappings?.find(m => _isReverseOf(m, port, srcWcb, src));
    if (held) out.push({ slot, port, srcWcb, src, held: JSON.parse(JSON.stringify(held)) });
  });
  return out;
}

// Take a reverse half off its board: ?MAP,SERIAL,CLEAR when it was that port's only destination, else the mapping again
// without it. The board's config and baseline lose it too, and its cards are drawn again if they still showed it.
async function _removeReverseHalf({ slot, port, srcWcb, src, held }) {
  const back = (d) => d.wcbNumber === srcWcb && d.port === src;
  const rest = held.destinations.filter(d => !back(d));
  const body = rest.length
    ? `MAP,SERIAL,S${port}${held.rawMode ? ',R' : ''}` + rest.map(d => (d.wcbNumber === 0 ? `,S${d.port}` : `,W${d.wcbNumber}S${d.port}`)).join('')
    : `MAP,SERIAL,CLEAR,S${port}`;
  const drop = (list) => {               // the reverse destination, and the mapping once nothing is left of it
    const i = (list ?? []).findIndex(m => _isReverseOf(m, port, srcWcb, src));
    if (i < 0) return false;
    list[i].destinations = list[i].destinations.filter(d => !back(d));
    if (!list[i].destinations.length) list.splice(i, 1);
    return true;
  };
  if (drop(boardConfigs[slot]?.mappings)) {
    populateMappingsFromConfig(slot, boardConfigs[slot]);
    detectBidirMappings(slot);
  }
  if (!(await _sendMapCommand(slot, body))) return;
  drop(boardBaselines[slot]?.mappings);
  showToast(`Reverse mapping cleared on WCB ${boardConfigs[slot]?.wcbNumber || slot}`, 'success');
}

function _removeBidirRows(sourceRowId) {
  for (let bn = 1; bn <= 20; bn++) {
    const container = document.getElementById(`b${bn}-mappings-container`);
    if (!container) continue;
    const toRemove = [...container.querySelectorAll(`[data-bidir-from="${sourceRowId}"]`)];
    if (!toRemove.length) continue;
    toRemove.forEach(el => el.remove());
    const headers = document.getElementById(`b${bn}-mapping-headers`);
    if (headers && container.children.length === 0) headers.style.display = 'none';
    syncMappingsToConfig(bn);
  }
}

// Apply (or remove) auto-generated reverse mappings for a bidir mapping row.
// Called when the bidir checkbox changes or when source/dest fields change while bidir is on.
function applyBidirMapping(rowId, n) {
  // Always clear previous auto-rows for this source first
  _removeBidirRows(rowId);

  const bidir = document.getElementById(`${rowId}-bidir`)?.checked ?? false;
  if (!bidir) return;

  const type = document.getElementById(`${rowId}-type`)?.value;
  const src  = parseInt(document.getElementById(`${rowId}-src`)?.value);
  const raw  = document.getElementById(`${rowId}-raw`)?.checked ?? false;
  if (type !== 'Serial' || !src) return;

  const localWCB = boardConfigs[n]?.wcbNumber || n;

  document.getElementById(`${rowId}-destinations`)
    ?.querySelectorAll('[id^="map-dest-"]')
    .forEach(destRow => {
      const wcb  = parseInt(destRow.querySelector('[id$="-wcb"]')?.value) || 0;
      const port = parseInt(destRow.querySelector('[id$="-port"]')?.value);
      if (!wcb || isNaN(port) || !boardConfigs[wcb]) return;

      const destCfg = boardConfigs[wcb];
      // Skip if a manually-configured (non-bidir) reverse already exists
      const destContainer = document.getElementById(`b${wcb}-mappings-container`);
      const manualExists  = destContainer && [...destContainer.querySelectorAll('[id^="map-row-"]')]
        .filter(r => !r.dataset.bidirFrom)
        .some(r => {
          const rSrc = parseInt(document.getElementById(`${r.id}-src`)?.value);
          const dests = [...(document.getElementById(`${r.id}-destinations`)?.querySelectorAll('[id^="map-dest-"]') ?? [])];
          return rSrc === port && dests.some(d => {
            return parseInt(d.querySelector('[id$="-wcb"]')?.value) === localWCB &&
                   parseInt(d.querySelector('[id$="-port"]')?.value) === src;
          });
        });
      if (manualExists) return;

      // Add reverse mapping to dest config
      const reverseMapping = { type: 'Serial', sourcePort: port, rawMode: raw, bidir: false, destinations: [{ wcbNumber: localWCB, port: src }] };
      destCfg.mappings.push(reverseMapping);

      // Add row to dest board UI, tagged as auto-generated from this source row
      const destHeaders = document.getElementById(`b${wcb}-mapping-headers`);
      if (destHeaders) destHeaders.style.display = '';
      appendMappingRow(wcb, reverseMapping, { bidirFrom: rowId });
      syncMappingsToConfig(wcb);
      updateBoardStatusBadge(wcb, 'unsaved');
    });
}

// After a board pull, detect mapping pairs that are already bidirectional and
// check the bidir checkbox on both sides automatically.
function detectBidirMappings(n) {
  const config = boardConfigs[n];
  if (!config) return;
  const container = document.getElementById(`b${n}-mappings-container`);
  if (!container) return;
  const localWCB = config.wcbNumber || n;

  container.querySelectorAll('[id^="map-row-"]').forEach(row => {
    if (row.dataset.bidirFrom) return; // skip auto-generated rows
    const rowId = row.id;
    const src = parseInt(document.getElementById(`${rowId}-src`)?.value);
    if (!src) return;

    // Read destinations from config data (more reliable than DOM selects)
    const mapping = config.mappings.find(m =>
      m.type.toUpperCase() === 'SERIAL' && m.sourcePort === src
    );
    if (!mapping) return;

    let hasRemoteDest = false;
    let allBidir = true;

    for (const dest of mapping.destinations) {
      const destSlot = _slotForWcbNumber(dest.wcbNumber);
      if (!dest.wcbNumber || destSlot === null) { allBidir = false; continue; }
      hasRemoteDest = true;
      const hasReverse = boardConfigs[destSlot].mappings.some(m =>
        m.type.toUpperCase() === 'SERIAL' &&
        m.sourcePort === dest.port &&
        m.destinations.some(d => d.wcbNumber === localWCB && d.port === src)
      );
      if (!hasReverse) allBidir = false;
    }

    const cb = document.getElementById(`${rowId}-bidir`);
    if (cb) cb.checked = hasRemoteDest && allBidir;
  });
}

function addMappingDestination(rowId, n) {
  appendMappingDestination(rowId, n, { wcbNumber: 0, port: null });
}

function appendMappingDestination(rowId, n, dest) {
  const container = document.getElementById(`${rowId}-destinations`);
  if (!container) return;

  const destId   = `map-dest-${rowId}-${++_rowIdCounter}`;
  const mapType  = document.getElementById(`${rowId}-type`)?.value ?? 'Serial';
  const isSerial = mapType === 'Serial';

  // The option list must cover the board-number DOMAIN, not the WCBQ floor. The firmware accepts
  // any destination 1..MAX_WCB_COUNT, and WDP auto-join deliberately admits boards above the
  // floor — the repo's own ?WCBQ help recommends exactly that. Building only 1..wcbQty meant a
  // pulled destination above the floor matched no <option>, so the select fell back to its first
  // entry and syncMappingsToConfig read that back as the real value: the mapping was silently
  // retargeted (to "Local" when localWCB is 1, otherwise to WCB 1) and the original destination
  // was lost from both the config and the baseline. populateUIFromConfig already widens the range
  // this way for the same class of dropdown; this one was missed.
  const localWCB  = boardConfigs[n]?.wcbNumber || n;
  const wcbQty    = Math.max(
    parseInt(document.getElementById('g-wcbq')?.value) || 0,
    systemConfig?.general?.wcbQuantity || 0,
    dest.wcbNumber || 0,          // always keep the configured value selectable
    localWCB || 0,
    ...desiredBoardNumbers(),     // WDP-discovered + live-connected boards
    1
  );
  const wcbOptions = Array.from({length: wcbQty}, (_,i) => {
    const num = i + 1;
    if (num === localWCB) return `<option value="0" ${dest.wcbNumber===0?'selected':''}>Local</option>`;
    return `<option value="${num}" ${dest.wcbNumber===num?'selected':''}>WCB ${num}</option>`;
  }).join('');

  // S0 = USB Serial, only valid for Serial type mappings
  const portOptions = (isSerial ? [{ v:0, l:'S0 (USB)' }] : [])
    .concat([1,2,3,4,5].map(p => ({ v:p, l:`S${p}` })))
    .map(({ v, l }) => `<option value="${v}" ${dest.port===v?'selected':''}>${l}</option>`)
    .join('');

  const div = document.createElement('div');
  div.id    = destId;
  div.className = 'map-dest-row';
  div.innerHTML = `
    <span class="text-muted" style="min-width:16px">→</span>
    <select id="${destId}-wcb"  onchange="onMappingChange('${rowId}',${n})">${wcbOptions}</select>
    <select id="${destId}-port" onchange="onMappingChange('${rowId}',${n})">${portOptions}</select>
    <button class="btn btn-danger btn-sm btn-icon" onclick="document.getElementById('${destId}').remove();onMappingChange('${rowId}',${n})">🗑</button>
  `;
  container.appendChild(div);
}

async function saveMappingRow(rowId, n) {
  const config = boardConfigs[n];
  if (!config) return;

  const type  = document.getElementById(`${rowId}-type`)?.value;
  const src   = parseInt(document.getElementById(`${rowId}-src`)?.value);
  const raw   = document.getElementById(`${rowId}-raw`)?.checked   ?? false;
  const bidir = document.getElementById(`${rowId}-bidir`)?.checked ?? false;

  if (!type || !src) { showToast('Select a source port first', 'warning'); return; }

  // Capture old remote PWM destinations from the BASELINE (last saved firmware state), not the
  // live config — onMappingChange() calls syncMappingsToConfig() on every UI edit, so by the
  // time Save is clicked, config.mappings already reflects the deletion and contains nothing to diff.
  const oldRemotePWMDests = (type === 'PWM')
    ? (boardBaselines[n]?.mappings?.find(m => m.type === 'PWM' && m.sourcePort === src)?.destinations ?? [])
        .filter(d => d.wcbNumber !== 0)
    : [];

  syncMappingsToConfig(n);

  const destinations = [];
  document.getElementById(`${rowId}-destinations`)?.querySelectorAll('[id^="map-dest-"]').forEach(destRow => {
    const wcb  = parseInt(destRow.querySelector('[id$="-wcb"]')?.value)  || 0;
    const port = parseInt(destRow.querySelector('[id$="-port"]')?.value);
    if (port || port === 0) destinations.push({ wcbNumber: wcb, port });
  });

  const lfi = _liveFuncChar(n);
  let cmd = `${lfi}MAP,${type.toUpperCase()},S${src}`;
  if (type === 'Serial' && raw) cmd += ',R';
  for (const dest of destinations) {
    cmd += dest.wcbNumber === 0 ? `,S${dest.port}` : `,W${dest.wcbNumber}S${dest.port}`;
  }

  const relayN = remoteRelayForBoard[n];
  // Use the board's actual configured WCB number for MGMT routing (may differ from slot n)
  const mgmtTargetN = boardConfigs[n]?.wcbNumber || n;
  try {
    if (relayN) {
      const relayConn = boardConnections[relayN];
      if (!relayConn?.isConnected()) { showToast('Relay not connected', 'error'); return; }
      const sessionId = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
      const relayFc   = _relayFuncChar(relayN);
      const mgmtCmd = `${relayFc}MGMT,FRAG,${mgmtTargetN},${sessionId},0,1,${cmd}`;
      await sendMgmtReliable(relayConn, mgmtCmd, relayN);
    } else {
      const conn = boardConnections[n];
      if (!conn?.isConnected()) { showToast('Board not connected — mapping saved locally, push to apply', 'info'); return; }
      await conn.send(cmd + '\r');
      termLog(n, cmd, 'in');
    }
    showToast(`Mapping saved to WCB ${config.wcbNumber || n}`, 'success');
    // Sync the mapping into the baseline so Push Config won't re-send it as a diff
    if (boardBaselines[n]) boardBaselines[n].mappings = JSON.parse(JSON.stringify(config.mappings));
    updateBoardStatusBadge(n, 'configured');
    // Pull config back after sending so the tools page reflects the new mapping (port claim
    // state, PWM output flags, etc.) without a manual pull.
    //
    // A PWM mapping makes the firmware reboot: addPWMMapping() sets pwmRebootPending (WCB_PWM.cpp),
    // and loop() restarts once the command queue has been quiet for 4 s (20 s at the latest,
    // CLAUDE.md rule 11). A 2 s pull therefore landed on a board that was about to reset and either
    // timed out or returned a half-written config. Wait past the reboot AND the boot sequence for
    // that case; keep the short delay for serial mappings, which do not restart anything.
    const rebootsBoard = (type || '').toUpperCase() === 'PWM';
    setTimeout(() => boardPull(n), rebootsBoard ? 9000 : 2000);

    // PWM with remote destinations: the firmware on board n sends ?MAP,PWM,OUT,Sx to each
    // remote destination board automatically via ESP-NOW after processing the MAP command.
    // Pull those boards' configs too so their tools pages show the newly claimed output port.
    if (type === 'PWM') {
      const seenRemote = new Set();
      for (const dest of destinations) {
        if (dest.wcbNumber > 0 && !seenRemote.has(dest.wcbNumber)) {
          seenRemote.add(dest.wcbNumber);
          // 4 s: W2 processes MAP → sends OUT,Sx to W3 via ESP-NOW → W3 saves it.
          // Give a bit more runway than the local pull (2 s) to cover the relay hop.
          // boardPull takes a UI SLOT, not a WCB number — resolve it.
          const destPullSlot = _slotForWcbNumber(dest.wcbNumber);
          if (destPullSlot !== null) setTimeout(() => boardPull(destPullSlot), 4000);
        }
      }
    }

    // PWM: for any remote destinations that were removed, tell that board to clear its output port
    if (type === 'PWM') {
      const removedRemoteDests = oldRemotePWMDests.filter(old =>
        !destinations.some(nd => nd.wcbNumber === old.wcbNumber && nd.port === old.port)
      );
      for (const removed of removedRemoteDests) {
        // remoteRelayForBoard and boardConnections are keyed by board SLOT, not WCB number.
        // Find the slot whose wcbNumber matches.
        const removedSlot = parseInt(
          Object.keys(boardConfigs).find(idx => boardConfigs[idx]?.wcbNumber === removed.wcbNumber)
          ?? removed.wcbNumber
        );
        const removedCfg    = boardConfigs[removedSlot];
        const removedLfi    = _liveFuncChar(removedSlot);
        const clearCmd      = `${removedLfi}MAP,PWM,CLEAR,OUT,S${removed.port}`;
        // Fall back to the source board's relay if the removed board has no own relay/connection —
        // it's in the same ESP-NOW network so the same relay can reach it.
        const removedRelayN = remoteRelayForBoard[removedSlot] ?? relayN ?? null;
        const removedConn   = boardConnections[removedSlot];
        const removedWCBNum = removedCfg?.wcbNumber || removed.wcbNumber;
        try {
          let sentClear = false;
          if (removedRelayN && boardConnections[removedRelayN]?.isConnected()) {
            const sid      = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
            const relayFc  = _liveFuncChar(removedRelayN);
            const mgmt = `${relayFc}MGMT,FRAG,${removedWCBNum},${sid},0,1,${clearCmd}`;
            await sendMgmtReliable(boardConnections[removedRelayN], mgmt, removedRelayN);
            sentClear = true;
          } else if (removedConn?.isConnected()) {
            await removedConn.send(clearCmd + '\r');
            termLog(removedSlot, clearCmd, 'in');
            sentClear = true;
          } else {
            showToast(`WCB ${removed.wcbNumber} offline — push config to clear S${removed.port} PWM output`, 'warning', 5000);
          }
          if (sentClear) {
            showToast(`PWM output cleared on WCB ${removed.wcbNumber} S${removed.port} — rebooting…`, 'success');
            // The board restarts after 4 s with no further command (the deferred restart), then takes
            // ~4-5 s to boot; pull after 10 s.
            setTimeout(() => boardPull(removedSlot), 10000);
          }
        } catch (e) {
          showToast(`Failed to clear PWM output on WCB ${removed.wcbNumber}: ${e.message}`, 'error');
        }
      }
    }

    // Bidir: push reverse mapping directly to each remote destination board if online
    if (bidir && type === 'Serial') {
      for (const dest of destinations) {
        // destSlot is the UI slot; destWcbNum is the board NUMBER. They differ whenever slots were
        // assigned by USB enumeration order rather than board number, and mixing them wrote the
        // reverse mapping into (and pushed it to) a different board entirely.
        const destSlot = _slotForWcbNumber(dest.wcbNumber);
        if (dest.wcbNumber > 0 && destSlot !== null) {
          const destCfg  = boardConfigs[destSlot];
          const destWcb  = destSlot;
          const srcWcb   = config.wcbNumber || n;
          const alreadyExists = destCfg.mappings.some(m =>
            m.type === 'Serial' && m.sourcePort === dest.port &&
            m.destinations.some(d => d.wcbNumber === srcWcb && d.port === src)
          );
          if (!alreadyExists) {
            destCfg.mappings.push({
              type: 'Serial', sourcePort: dest.port, rawMode: raw, bidir: false,
              destinations: [{ wcbNumber: srcWcb, port: src }]
            });
            populateMappingsFromConfig(destWcb, destCfg);
          }

          // Build the reverse command using the destination board's funcChar
          const destLfi   = _liveFuncChar(destSlot);
          let   reverseCmd = `${destLfi}MAP,SERIAL,S${dest.port}`;
          if (raw) reverseCmd += ',R';
          reverseCmd += `,W${srcWcb}S${src}`;

          // Send to the destination board if reachable
          const destRelayN = remoteRelayForBoard[destWcb];
          const destConn   = boardConnections[destWcb];
          try {
            if (destRelayN && boardConnections[destRelayN]?.isConnected()) {
              const sid         = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
              const destRelayFc = _liveFuncChar(destRelayN);
              const destWCBNum  = boardConfigs[destWcb]?.wcbNumber || destWcb;
              const mgmt = `${destRelayFc}MGMT,FRAG,${destWCBNum},${sid},0,1,${reverseCmd}`;
              await sendMgmtReliable(boardConnections[destRelayN], mgmt, destRelayN);
              if (boardBaselines[destWcb]) boardBaselines[destWcb].mappings = JSON.parse(JSON.stringify(destCfg.mappings));
              updateBoardStatusBadge(destWcb, 'configured');
              showToast(`Reverse mapping pushed to WCB ${destWcb}`, 'success');
              setTimeout(() => boardPull(destWcb), 2000);
            } else if (destConn?.isConnected()) {
              await destConn.send(reverseCmd + '\r');
              termLog(destWcb, reverseCmd, 'in');
              if (boardBaselines[destWcb]) boardBaselines[destWcb].mappings = JSON.parse(JSON.stringify(destCfg.mappings));
              updateBoardStatusBadge(destWcb, 'configured');
              showToast(`Reverse mapping pushed to WCB ${destWcb}`, 'success');
              setTimeout(() => boardPull(destWcb), 2000);
            } else {
              updateBoardStatusBadge(destWcb, 'unsaved');
              showToast(`Reverse mapping saved locally for WCB ${destWcb} — push to apply`, 'info', 4000);
            }
          } catch (e) {
            updateBoardStatusBadge(destWcb, 'unsaved');
            showToast(`Reverse mapping push to WCB ${destWcb} failed: ${e.message}`, 'error');
          }
        }
      }
    }
  } catch (e) {
    showToast(`Save failed: ${e.message}`, 'error');
    termLog(relayN ?? n, `MAP save error: ${e.message}`, 'err');
  }
}

// ─── PWM Output Ghost Rows ────────────────────────────────────────
// When a board has ports in pwmOutputPorts it means a remote board's PWM mapping
// is driving those ports.  We show read-only "ghost" rows in the mapping section
// so it's obvious why a port is claimed and who is responsible for it.

// Scan all loaded boardConfigs and return { sourceWCB, sourcePort } for the
// board/port that drives targetWCB's output on targetPort, or null if unknown.
function findPWMOutputSource(targetWCB, targetPort) {
  for (const [slot, cfg] of Object.entries(boardConfigs)) {
    if (!cfg?.mappings) continue;
    for (const m of cfg.mappings) {
      if (m.type !== 'PWM') continue;
      for (const dest of m.destinations || []) {
        if (dest.wcbNumber === targetWCB && dest.port === targetPort) {
          return { sourceWCB: cfg.wcbNumber || parseInt(slot), sourcePort: m.sourcePort };
        }
      }
    }
  }
  return null;
}

// Remove stale ghost rows for board n and re-render them with fresh source info.
// Called whenever any board's config is pulled, so the description fills in as
// soon as the source board comes online.
function refreshPWMGhostRows(n) {
  const container = document.getElementById(`b${n}-mappings-container`);
  if (!container) return;
  container.querySelectorAll('.pwm-output-ghost').forEach(el => el.remove());
  appendPWMOutputGhostRows(n);
}

// Append a read-only ghost row for each port in config.pwmOutputPorts.
function appendPWMOutputGhostRows(n) {
  const config = boardConfigs[n];
  if (!config?.pwmOutputPorts?.length) return;
  const container = document.getElementById(`b${n}-mappings-container`);
  if (!container) return;
  const targetWCB = config.wcbNumber || n;

  for (const port of config.pwmOutputPorts) {
    const src = findPWMOutputSource(targetWCB, port);
    const desc = src
      ? `Managed by WCB ${src.sourceWCB} / Source of PWM signal is W${src.sourceWCB} S${src.sourcePort}`
      : 'Source unknown — waiting for source board to come online';

    const ghost = document.createElement('div');
    ghost.className = 'mapping-card pwm-output-ghost';
    ghost.style.cssText = 'opacity:0.75; border-style:dashed; background:var(--bg2)';
    ghost.innerHTML = `
      <div class="mapping-card-main" style="gap:10px; flex-wrap:nowrap">
        <span style="width:110px; flex-shrink:0; font-size:11px; font-weight:700;
                     font-family:var(--mono); color:var(--yellow);
                     background:rgba(255,208,32,0.08); border:1px solid var(--yellow2);
                     border-radius:4px; padding:3px 7px; text-align:center;
                     letter-spacing:0.5px; white-space:nowrap">PWM Output</span>
        <span style="width:60px; flex-shrink:0; font-family:var(--mono); font-size:14px;
                     font-weight:700; color:var(--text)">S${port}</span>
        <span style="font-size:13px; color:var(--text3); flex-shrink:0">←</span>
        <span style="flex:1; font-size:12px; color:var(--text2); font-family:var(--mono);
                     min-width:0; overflow:hidden; text-overflow:ellipsis;
                     white-space:nowrap" title="${desc}">${desc}</span>
        <span style="font-size:13px; color:var(--text3); flex-shrink:0"
              title="This port is managed by a remote board — remove the PWM mapping on the source board to release it">🔒</span>
      </div>`;
    container.appendChild(ghost);
  }
}

function populateMappingsFromConfig(n, config) {
  const container = document.getElementById(`b${n}-mappings-container`);
  if (!container) return;
  container.innerHTML = '';
  const headers = document.getElementById(`b${n}-mapping-headers`);
  if (headers) headers.style.display = config.mappings.length > 0 ? '' : 'none';
  for (const m of config.mappings) appendMappingRow(n, m);
  // Append read-only ghost rows for any PWM output ports on this board
  appendPWMOutputGhostRows(n);

  // If this board has PWM mappings with remote destinations, refresh those boards'
  // ghost rows now — they may have been showing "source unknown" while this config
  // was unloaded, and can now show the full "Managed by WCB n / Source is WnSp" label.
  for (const m of config.mappings) {
    if (m.type !== 'PWM') continue;
    for (const dest of m.destinations || []) {
      if (dest.wcbNumber <= 0) continue;
      const destSlot = parseInt(
        Object.keys(boardConfigs).find(k => boardConfigs[k]?.wcbNumber === dest.wcbNumber)
        ?? dest.wcbNumber
      );
      if (boardConfigs[destSlot]) refreshPWMGhostRows(destSlot);
    }
  }
}

// ─── Sequences ────────────────────────────────────────────────────

// Convert textarea lines → stored value string (delimiter-separated)
// Strips any whitespace between the command and an inline *** comment.
//
// A STANDALONE comment line is emitted as a DOUBLE delimiter (`^^***note`), because
// that is the only form seqValueToLines shows on its own line — a single `^***` is
// read back as an INLINE comment and folded onto the previous command. Without this
// the two are not inverses: a comment the user typed on its own line came back glued
// to the command above it on the next pull, and there was no way to author a
// standalone comment in the editor that survived a round trip. The firmware is
// unaffected either way — WCB_Storage.cpp:582-585 cuts each part at `***` and drops
// empty parts, so `^^` and `^` execute identically.
function seqTextareaToValue(text, delim) {
  const parts = [];
  for (const raw of text.split('\n')) {
    const l = raw.trim().replace(/\s+(\*\*\*)/, '$1');
    if (!l) continue;
    if (l.startsWith('***') && parts.length) parts.push('');   // force ^^ before an own-line comment
    parts.push(l);
  }
  return parts.join(delim);
}

// Firmware rejects IF embedded inside a timer payload (";t500,IF,cond") or a
// routed payload (";w2,IF,cond"). Catch those forms before TEST/UPDATE so the
// user gets a clear fix instead of a board-side error. The regexes are
// anchored to the token heads (",IF," must directly follow ;t<digits> or
// ;w<digits>) so a payload that merely contains the letters "if" is not
// false-flagged.
const SEQ_EMBEDDED_IF_RES = [/;t\d*\s*,\s*if\s*,/i, /;w\d+\s*,\s*if\s*,/i];
function validateSequenceValue(value) {
  if (SEQ_EMBEDDED_IF_RES.some(re => re.test(value))) {
    showToast('IF cannot be embedded in a ;t or ;w payload — the firmware rejects it. Put the IF before the token: IF,cond^;t500^cmd  /  IF,cond^;w2,cmd', 'error', 10000);
    return false;
  }
  return true;
}

// Convert stored value string → textarea lines (one command per line)
// Normalises inline *** comments to exactly one space: "CMD*** note" → "CMD *** note"
//
// Handles two legacy ^*** patterns:
//   ^***text   — inline comment (single delimiter before ***): fold onto the preceding
//                command line so it displays as "CMD ***text" on one line.
//   ^^***text  — standalone comment (double delimiter before ***): the empty segment
//                produced by ^^ signals "own line", so it is kept as a separate line.
//   CMD***text — already-inline comment (no leading delimiter): normalise spacing only.
//
// IF conditionals gate the NEXT chained command, with optional ;t delay tokens in
// between (e.g. "IF,flag=1^;t500^;M11") — the whole group is kept on ONE line
// (literal delimiters preserved) so the conditional reads as a unit and saving
// round-trips the exact same string.
function seqValueToLines(value, delim, cmdChar = ';') {
  if (!value) return '';
  const rawParts = value.split(delim); // keep empty segments — they signal ^^
  const lines = [];
  let prevWasEmpty = false;

  // Timer tokens (e.g. ";t500") that may sit between an IF and its gated command
  const cmdEsc  = cmdChar.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const timerRe = new RegExp(`^${cmdEsc}t\\d+$`, 'i');

  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i].trim();

    if (!part) {
      prevWasEmpty = true;
      continue;
    }

    if (part.startsWith('***')) {
      if (prevWasEmpty || lines.length === 0) {
        // ^^*** or a leading comment — display on its own line
        lines.push(part);
      } else {
        // ^*** — inline comment; fold onto the preceding command line
        lines[lines.length - 1] += ' ' + part;
      }
    } else if (/^IF,/i.test(part)) {
      // Merge the IF token, any ;t delay tokens, and the first actionable
      // command into one display line, keeping the delimiters within it.
      let group = part.replace(/(\S)\s*(\*\*\*)/, '$1 $2');
      while (i + 1 < rawParts.length) {
        const next = rawParts[i + 1].trim();
        if (!next || next.startsWith('***')) break;   // ^^ / comment — stop grouping
        group += delim + next.replace(/(\S)\s*(\*\*\*)/, '$1 $2');
        i++;
        if (!timerRe.test(next)) break;               // gated command consumed — group complete
      }
      lines.push(group);
    } else {
      // Normalise spacing around any inline *** already in the command text
      lines.push(part.replace(/(\S)\s*(\*\*\*)/, '$1 $2'));
    }

    prevWasEmpty = false;
  }

  return lines.join('\n');
}

function autoResizeTextarea(ta) {
  ta.style.height = 'auto';
  ta.style.height = ta.scrollHeight + 'px';
}

function updateSeqKeyCount(rowId) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const key = row.querySelector('.seq-key-input')?.value ?? '';
  const el = document.getElementById(`${rowId}-key-count`);
  if (el) el.textContent = `${key.length}/15`;
}

function updateSeqValCount(rowId, n) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const ta = row.querySelector('.seq-val-textarea');
  const el = document.getElementById(`${rowId}-val-count`);
  if (el && ta) {
    const delim = boardConfigs[n]?.delimiter ?? '^';
    el.textContent = _seqRowValue(row, ta, delim).length;
  }
  window.SeqBuilder?.scheduleThumb(n, rowId);   // the row's timing strip follows the text (seq-builder.js)
}

function addSequenceRow(n) {
  appendSequenceRow(n, '', '');
  // The new row is the last one and its empty key matches no filter: drop the filter and turn to the last page, so
  // what was just added is on screen with its key field focused.
  const st = _seqPager(n);
  if (st.filter) {
    st.filter = '';
    const f = document.getElementById(`b${n}-seq-filter`);
    if (f) f.value = '';
  }
  st.page = Infinity;
  applySeqPager(n);
  const rows = document.querySelectorAll(`#b${n}-seq-tbody tr`);
  rows[rows.length - 1]?.querySelector('.seq-key-input')?.focus();
}

// ── Stored-sequence pager ─────────────────────────────────────────────────────
// Some boards hold a hundred sequences or more, and the table showed every one. It now shows one page - 5, 10, 25,
// 50 or all, remembered in this browser - with a filter on name or contents and page buttons. Rows are only HIDDEN,
// never taken out: getSequencesFromUI() (the push), the shared-key hints and the TEST/SAVE buttons read every row in
// the table, so a sequence on another page is still pushed and still compared. A row being edited stays where it is
// until the filter, the page or the page size changes - re-filtering on every keystroke would hide it mid-word.
const SEQ_PAGE_SIZES    = [5, 10, 25, 50, 0];   // 0 = all
const SEQ_PAGE_SIZE_KEY = 'wcbWizard.seqPageSize';
const seqPagers = {};                          // board slot -> { page, size, filter }

function _seqPageSizeSaved() {
  try {
    const v = parseInt(localStorage.getItem(SEQ_PAGE_SIZE_KEY), 10);
    if (SEQ_PAGE_SIZES.includes(v)) return v;
  } catch (_) { /* storage blocked: the default */ }
  return 5;
}

function _seqPager(n) {
  if (!seqPagers[n]) seqPagers[n] = { page: 1, size: _seqPageSizeSaved(), filter: '' };
  return seqPagers[n];
}

function _seqRowMatches(row, needle) {
  if (!needle) return true;
  const key = (row.querySelector('.seq-key-input')?.value || '').toLowerCase();
  const val = (row.querySelector('.seq-val-textarea')?.value || '').toLowerCase();
  return key.includes(needle) || val.includes(needle);
}

// Page numbers to show: all of them up to 7, else the first, the last and the current one with its neighbours.
function _seqPageList(cur, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  let lo = Math.max(2, cur - 1), hi = Math.min(pages - 1, cur + 1);
  if (cur <= 3) { lo = 2; hi = 4; }
  if (cur >= pages - 2) { lo = pages - 3; hi = pages - 1; }
  const out = [1];
  if (lo > 2) out.push('…');
  for (let p = lo; p <= hi; p++) out.push(p);
  if (hi < pages - 1) out.push('…');
  out.push(pages);
  return out;
}

function applySeqPager(n) {
  const tbody = document.getElementById(`b${n}-seq-tbody`);
  if (!tbody) return;
  const st = _seqPager(n);
  const needle = st.filter.trim().toLowerCase();
  const rows = [...tbody.querySelectorAll('tr')];
  const matched = rows.filter(r => _seqRowMatches(r, needle));
  const size = st.size || Math.max(1, matched.length);
  const pages = Math.max(1, Math.ceil(matched.length / size));
  st.page = Math.min(Math.max(1, st.page), pages);
  const first = (st.page - 1) * size;
  const shown = new Set(matched.slice(first, first + size));
  for (const r of rows) r.style.display = shown.has(r) ? '' : 'none';
  // A textarea sized while its row was hidden measured 0 tall: size the ones now on screen.
  for (const r of shown) { const ta = r.querySelector('.seq-val-textarea'); if (ta) autoResizeTextarea(ta); }
  const sel = document.getElementById(`b${n}-seq-size`);
  if (sel) sel.value = String(st.size);
  const nav = document.getElementById(`b${n}-seq-pager`);
  if (!nav) return;
  if (!rows.length) { nav.innerHTML = ''; return; }
  const btn = (label, page, { active = false, disabled = false, title = '' } = {}) =>
    `<button type="button" class="btn btn-sm ${active ? 'btn-primary' : 'btn-ghost'}"${disabled ? ' disabled' : ''}` +
    `${title ? ` title="${title}"` : ''}${active ? ' aria-current="page"' : ''} onclick="seqPagerGo(${n},${page})">${label}</button>`;
  const parts = [];
  if (pages > 1) {
    parts.push(btn('‹', st.page - 1, { disabled: st.page <= 1, title: 'Previous page' }));
    for (const p of _seqPageList(st.page, pages)) {
      parts.push(p === '…' ? '<span class="seq-pager-gap">…</span>' : btn(String(p), p, { active: p === st.page }));
    }
    parts.push(btn('›', st.page + 1, { disabled: st.page >= pages, title: 'Next page' }));
  }
  const total = rows.length;
  const noun = total === 1 ? 'sequence' : 'sequences';
  let info;
  if (!matched.length)               info = `no match among ${total} ${noun}`;
  else if (matched.length === total) info = `${first + 1}–${first + shown.size} of ${total} ${noun}`;
  else                               info = `${first + 1}–${first + shown.size} of ${matched.length} matching (${total} ${noun})`;
  parts.push(`<span class="seq-pager-info">${info}</span>`);
  parts.push(`<span class="seq-pager-bytes" id="b${n}-seq-bytes"></span>`);
  nav.innerHTML = parts.join('');
  if (!tbody._seqBytesWired) {                 // an edit changes the size before any push: follow it as typed
    tbody._seqBytesWired = true;
    tbody.addEventListener('input', () => updateSeqBytes(n));
  }
  updateSeqBytes(n);
}

// ─── The sequence store's size ────────────────────────────────────
// The WIFI firmware keeps a board's sequences in a file of their own, one 'key,value' line each, capped in bytes rather
// than at a number of sequences - so the pager shows the bytes they take beside the count (Greg, 2026-10-15). Worked out
// here from what a push would send (getSequencesFromUI), so it follows an edit before it is pushed; it matches the
// board's own boot line ("3 stored sequence(s) ... (83 of 32768 bytes)"). Amber from SEQ_STORE_NEAR, red past the cap:
// the board refuses a ?SEQ,SAVE that does not fit ("no room"). Firmware older than the file store (fecd481, 29 Sep
// 2026) keeps sequences in the settings store beside everything else, which has no such figure: the count alone there.
// Two stores (Code/WCB/WCB_SeqStore.h): 32,768 bytes on min_spiffs's 128 KB partition, and on a board flashed with the
// 8 MB table (Wizard/flasher.js) 122,880 bytes and at most 1,000 sequences on wcbfs. Which one only the board knows -
// the table it was flashed with - so firmware from SEQ_STORE_LARGE_SINCE says it in ?version (boardSeqStore). Behind a
// relay it is never asked: the pager then shows the small store's figure, and calls it full only past the large one's.
const SEQ_STORE_BYTES       = 32768;    // WCB_SeqStore.h SEQ_FILE_MAX
const SEQ_STORE_LARGE_BYTES = 122880;   // SEQ_FILE_MAX_LARGE
const SEQ_STORE_LARGE_COUNT = 1000;     // SEQ_COUNT_MAX_LARGE
const SEQ_STORE_SINCE       = new Date(2026, 8, 29);
const SEQ_STORE_LARGE_SINCE = new Date(2026, 11, 6);
const SEQ_STORE_NEAR  = 0.9;
const _utf8Len = (str) => new TextEncoder().encode(str).length;

// {bytes, count} from a line that says which store a board runs, or null: ?version's "Sequence store: 122880 bytes,
// 1000 sequences (partition wcbfs)" / "...: 32768 bytes (partition spiffs)" / "...: the settings store this boot", the boot
// line "[SEQ] 3 stored sequence(s) in the sequence store (83 of 32768 bytes[, at most 1000 sequences, on wcbfs])", and
// ?NVS's "Sequences: 3 in the sequence store, 83 of 32768 bytes[, at most 1000 sequences] (partition ...)" or "Sequences:
// kept in the settings store this boot (...)".
function _parseSeqStoreLine(line) {
  let m = /^Sequence store: (?:(\d+) bytes(?:, (\d+) sequences)?|the settings store)/.exec(line)
       || /^\[SEQ\] \d+ stored sequence\(s\) in the sequence store \(\d+ of (\d+) bytes(?:, at most (\d+) sequences)?/.exec(line)
       || /^Sequences: (?:\d+ in the sequence store, \d+ of (\d+) bytes(?:, at most (\d+) sequences)?|kept in the settings store)/.exec(line);
  if (!m) return null;
  return { bytes: m[1] ? Number(m[1]) : 0, count: m[2] ? Number(m[2]) : 0 };
}

// The cap the pager measures against: {bytes, count, sure}. What the board said when it has; otherwise from its
// firmware's date, and not sure when that firmware may run either store.
function seqStoreLimit(n) {
  const told = boardSeqStore[n];
  if (told) return { bytes: told.bytes, count: told.count, sure: true };
  const built = parseWCBVersion(String(boardConfigs[n]?.fwVersion || ''));
  if (!built || built < SEQ_STORE_SINCE) return { bytes: 0, count: 0, sure: true };
  return { bytes: SEQ_STORE_BYTES, count: 0, sure: built < SEQ_STORE_LARGE_SINCE };
}

function seqStoreBytes(n) {
  return getSequencesFromUI(n).reduce((t, q) => t + _utf8Len(q.key) + 1 + _utf8Len(q.value) + 1, 0);
}

function updateSeqBytes(n) {
  const el = document.getElementById(`b${n}-seq-bytes`);
  if (!el) return;
  const cap = seqStoreLimit(n);
  if (!cap.bytes) { el.textContent = ''; el.className = 'seq-pager-bytes'; el.title = ''; return; }
  const used = seqStoreBytes(n);
  const fmt = (v) => v.toLocaleString('en-US');
  const seqs = cap.count ? getSequencesFromUI(n).length : 0;
  const overCount = cap.count > 0 && seqs > cap.count;
  // Not sure which store: only past the large one's bytes is it surely full; past the small one's, maybe (amber).
  const over = cap.sure ? (used > cap.bytes || overCount) : used > SEQ_STORE_LARGE_BYTES;
  const near = !over && used >= cap.bytes * SEQ_STORE_NEAR;
  el.textContent = `· ${fmt(used)} of ${fmt(cap.bytes)} bytes` + (overCount ? `, ${fmt(seqs)} of ${fmt(cap.count)}` : '');
  el.className = 'seq-pager-bytes' + (over ? ' seq-bytes-over' : near ? ' seq-bytes-near' : '');
  const most = cap.count ? `, at most ${fmt(cap.count)} sequences` : '';
  el.title = !cap.sure
    ? `This board's firmware holds ${fmt(SEQ_STORE_BYTES)} bytes of sequences, or ${fmt(SEQ_STORE_LARGE_BYTES)} (at most `
      + `${fmt(SEQ_STORE_LARGE_COUNT)}) on a board flashed with the 8 MB partition table. Connect it over USB to see `
      + 'which: each sequence takes its name, its commands and 2 bytes'
    : overCount
    ? `These are ${fmt(seqs)} sequences and the board holds ${fmt(cap.count)}: a push is refused for the ones past it`
    : over
    ? `These sequences take ${fmt(used)} bytes and the board holds ${fmt(cap.bytes)}: a push is refused for the ones that `
      + `do not fit ("no room"). Shorten or remove ${fmt(used - cap.bytes)} bytes' worth.`
    : near ? `${fmt(cap.bytes - used)} bytes left in the board's sequence store${most}`
    : `The board's sequence store: each sequence takes its name, its commands and 2 bytes${most}`;
}

function seqPagerGo(n, page) {
  _seqPager(n).page = page;
  applySeqPager(n);
}

function seqPagerFilter(n, text) {
  const st = _seqPager(n);
  st.filter = text || '';
  st.page = 1;
  applySeqPager(n);
}

// One size for every board, remembered in this browser; each board keeps the first sequence it had on screen.
function seqPagerSize(n, value) {
  let size = parseInt(value, 10);
  if (!SEQ_PAGE_SIZES.includes(size)) size = 5;
  try { localStorage.setItem(SEQ_PAGE_SIZE_KEY, String(size)); } catch (_) { /* not remembered */ }
  for (const slot of new Set([...Object.keys(seqPagers).map(Number), n])) {
    const st = _seqPager(slot);
    const firstShown = (st.page - 1) * (st.size || 0);
    st.size = size;
    st.page = size ? Math.floor(firstShown / size) + 1 : 1;
    applySeqPager(slot);
  }
}

// bulk: one of many rows a load appends (populateUIFromConfig), which updates the play buttons once after them all.
function appendSequenceRow(n, key, value, { bulk = false } = {}) {
  const tbody = document.getElementById(`b${n}-seq-tbody`);
  if (!tbody) return;
  const rowId = `seq-row-${n}-${++_rowIdCounter}`;

  // Convert stored delimiter-separated value → one-command-per-line for display
  const delim   = boardConfigs[n]?.delimiter ?? '^';
  const cmdChar = boardConfigs[n]?.cmdChar   ?? ';';
  const lines = seqValueToLines(value, delim, cmdChar);
  const keyLen  = key.length;
  const valLen  = value.length;

  const tr = document.createElement('tr');
  tr.id = rowId;
  tr.innerHTML = `
    <td class="seq-key-cell">
      <input class="seq-key-input" type="text" value="${escHtml(key)}"
             data-original-key="${escHtml(key)}"
             placeholder="KeyName" spellcheck="false" maxlength="15"
             oninput="updateSeqKeyCount('${rowId}'); refreshSeqSharedIndicators(${n})">
      <div class="seq-char-count" id="${rowId}-key-count">${keyLen}/15</div>
      <div class="seq-key-shared" id="${rowId}-shared" style="display:none"></div>
    </td>
    <td class="seq-val-cell">
      <textarea class="seq-val-textarea" placeholder="One command per line…" spellcheck="false"
                oninput="autoResizeTextarea(this); updateSeqValCount('${rowId}',${n})"
                >${escHtml(lines)}</textarea>
      <div class="seq-char-count" id="${rowId}-val-count">${valLen}</div>
      <div class="seq-thumb" id="${rowId}-thumb" role="button" tabindex="0" hidden
           onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();window.SeqBuilder?.open(${n},'${rowId}')}"></div>
    </td>
    <td class="seq-action-cell">
      <button class="btn btn-ghost btn-sm" title="Open on a timeline"
              onclick="window.SeqBuilder?.open(${n},'${rowId}')">TIMELINE</button>
      <button class="btn btn-primary btn-sm" title="Test"
              onclick="playSequence(${n},'${rowId}')" id="${rowId}-play">TEST</button>
      <button class="btn btn-primary btn-sm" title="Save/Update"
              onclick="updateSequence(${n},'${rowId}')" id="${rowId}-update">SAVE/UPDATE</button>
      <button class="btn btn-danger btn-sm" title="Remove"
              onclick="removeSequenceRow(${n},'${rowId}')">REMOVE</button>
    </td>
  `;
  tbody.appendChild(tr);

  // Auto-size the textarea to its initial content
  const ta = tr.querySelector('.seq-val-textarea');
  if (ta) requestAnimationFrame(() => autoResizeTextarea(ta));
  // What the row was built from, so an untouched row gives its stored value back exactly (_seqRowValue). The editor
  // text is a lossy view: seqTextareaToValue(seqValueToLines(v)) rewrites some firmware-legal values once
  // (';w2 ***note' -> ';w2***note', 'a^^b' -> 'a^b', the spaces around a ^), and each rewrite was a ?SEQ,SAVE the
  // user never asked for on the next push (W-10). An edited row is read from its text exactly as before.
  tr._seqLoaded = { value, text: ta ? ta.value : lines, delim };
  window.SeqBuilder?.renderRowThumb(n, rowId);

  // Every row's buttons, so once per load: per append, a board with thousands of sequences took ~15 s to load
  // (2,970 rows, each re-reading all the rows before it).
  if (!bulk) updateSequencePlayButtons(n);
  // NB: the "⇄ also on Wx" hint is populated by the caller — populateUIFromConfig runs one
  // refreshAllSeqSharedIndicators() after its append loop, and a single addSequenceRow starts
  // with an empty key (nothing to hint) and gets refreshed on the key's oninput. Refreshing
  // per-append here would make a bulk load O(rows² · boards) for no added coverage.
}

async function removeSequenceRow(n, rowId) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const key = row.querySelector('.seq-key-input')?.value?.trim();

  // Remove from DOM immediately
  row.remove();
  applySeqPager(n);   // the rows after it move up a place, and the last page may now be empty

  // Patch in-memory config and baseline so the key doesn't resurface on next push
  for (const store of [boardConfigs[n], boardBaselines[n]]) {
    if (!store?.sequences) continue;
    const idx = store.sequences.findIndex(s => s.key === key);
    if (idx >= 0) store.sequences.splice(idx, 1);
  }
  updateActionSummary(n);   // keep the action-bar summary's sequence count live
  refreshAllSeqSharedIndicators();   // removed key may no longer overlap → refresh hints

  if (!key) return;   // no key — nothing to tell the board

  // Send ?SEQ,CLEAR,key immediately so the board doesn't wait for a full push
  const funcChar = _liveFuncChar(n);
  const cmd = `${funcChar}SEQ,CLEAR,${key}`;
  const relayN = remoteRelayForBoard[n];

  try {
    if (relayN) {
      const relayConn = boardConnections[relayN];
      if (!relayConn?.isConnected()) return;   // relay gone — push will handle it later
      const sessionId   = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
      const relayFc     = _relayFuncChar(relayN);
      const seqTargetWCB = boardConfigs[n]?.wcbNumber || n;
      const mgmtCmd = `${relayFc}MGMT,FRAG,${seqTargetWCB},${sessionId},0,1,${cmd}`;
      await sendMgmtReliable(relayConn, mgmtCmd, relayN);
      showToast(`Sequence "${key}" removed from WCB ${n} (remote)`, 'info');
    } else {
      const conn = boardConnections[n];
      if (!conn?.isConnected()) return;         // not connected — push will handle it later
      await conn.send(cmd + '\r');
      termLog(n, cmd, 'in');
      showToast(`Sequence "${key}" removed from WCB ${n}`, 'info');
    }
  } catch (e) {
    termLog(relayN ?? n, `SEQ,CLEAR error: ${e.message}`, 'err');
  }
}

function updateSequencePlayButtons(n) {
  const directConnected = boardConnections[n]?.isConnected() ?? false;
  const remoteConnected = remoteRelayForBoard[n] !== undefined;
  const anyConnected = directConnected || remoteConnected;
  // Both TEST and UPDATE work for direct and remote boards.
  // Remote path sends via MGMT FRAG through the relay.
  document.querySelectorAll(`[id^="seq-row-${n}-"] [title="Test"]`).forEach(btn => {
    btn.disabled = !anyConnected;
  });
  document.querySelectorAll(`[id^="seq-row-${n}-"] [title="Save/Update"]`).forEach(btn => {
    btn.disabled = !anyConnected;
  });
}

// ── Shared-key indicator ────────────────────────────────────────────────────
// A top-level ;C/;SEQ recall now fires MESH-WIDE: every board that has a sequence
// under that name runs its own copy. So a key that also exists on other boards is a
// shared trigger. We surface that with a compact one-liner under the key name — no
// separate "remote keys" section, just a hint on the local rows that overlap.

// Other known boards (by WCB number) that have a stored sequence under `key`.
function seqKeyRemoteBoards(n, key) {
  const k = (key || '').trim();
  if (!k) return [];
  const out = [];
  for (const slot of Object.keys(boardConfigs)) {
    const m = +slot;
    if (m === n) continue;
    const seqs = boardConfigs[m]?.sequences;
    if (Array.isArray(seqs) && seqs.some(s => (s.key || '').trim() === k)) {
      out.push(boardConfigs[m]?.wcbNumber || m);
    }
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

// Recompute the "⇄ also on Wx" hint under each key in board n's sequence table.
function refreshSeqSharedIndicators(n) {
  const tbody = document.getElementById(`b${n}-seq-tbody`);
  if (!tbody) return;
  tbody.querySelectorAll('tr').forEach(row => {
    const ind = row.querySelector('.seq-key-shared');
    if (!ind) return;
    const key = row.querySelector('.seq-key-input')?.value ?? '';
    const remotes = seqKeyRemoteBoards(n, key);
    if (remotes.length) {
      ind.textContent = `⇄ also on ${remotes.map(w => 'W' + w).join(', ')}`;
      ind.title = 'This name also exists on these boards — a top-level ;C/;SEQ fires them all at once.';
      ind.style.display = '';
    } else {
      ind.textContent = '';
      ind.style.display = 'none';
    }
  });
}

// A board's sequences changed → every board's hints may reference it, so refresh all.
function refreshAllSeqSharedIndicators() {
  for (const slot of Object.keys(boardConfigs)) refreshSeqSharedIndicators(+slot);
}

async function playSequence(n, rowId) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const key = row.querySelector('.seq-key-input')?.value?.trim();
  if (!key) { showToast('Sequence key is empty', 'error'); return; }

  // Validate the editor contents before running — firmware rejects IF
  // embedded in ;t / ;w payloads (see validateSequenceValue)
  const ta    = row.querySelector('.seq-val-textarea');
  const delim = boardConfigs[n]?.delimiter ?? '^';
  if (!validateSequenceValue(seqTextareaToValue(ta?.value ?? '', delim))) return;

  const cmdChar = _liveCmdChar(n);
  // TEST defaults to this ONE board (,L = local-only) so validating a single row doesn't
  // fire the whole mesh. The "Test mesh-wide" checkbox drops the ,L so you can exercise the
  // real mesh-wide fan-out — every board that has this key runs its own copy.
  const meshWide = document.getElementById(`b${n}-seq-test-mesh`)?.checked ?? false;
  const cmd = meshWide ? `${cmdChar}SEQ${key}` : `${cmdChar}SEQ${key},L`;
  const scopeLabel = meshWide ? 'mesh-wide' : 'local';

  const relayN = remoteRelayForBoard[n];
  if (relayN) {
    // Remote board — deliver via MGMT FRAG through the relay
    const relayConn = boardConnections[relayN];
    if (!relayConn?.isConnected()) { showToast(`Relay WCB ${relayN} not connected`, 'error'); return; }
    const sessionId = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
    const relayFc   = _relayFuncChar(relayN);
    const seqRunTargetWCB = boardConfigs[n]?.wcbNumber || n;
    const mgmtCmd = `${relayFc}MGMT,FRAG,${seqRunTargetWCB},${sessionId},0,1,${cmd}`;
    await sendMgmtReliable(relayConn, mgmtCmd, relayN);
    showToast(`Sent: ${cmd} (${scopeLabel}, remote)`, 'info');
  } else {
    const conn = boardConnections[n];
    if (!conn?.isConnected()) { showToast('Board not connected', 'error'); return; }
    conn.send(cmd + '\r');
    termLog(n, cmd, 'in');
    showToast(`Sent: ${cmd} (${scopeLabel})`, 'info');
  }
}

async function updateSequence(n, rowId) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const keyInput   = row.querySelector('.seq-key-input');
  const key        = keyInput?.value?.trim();
  const originalKey = keyInput?.dataset?.originalKey ?? key;
  if (!key) { showToast('Sequence key is empty', 'error'); return; }
  const ta = row.querySelector('.seq-val-textarea');

  const delim    = boardConfigs[n]?.delimiter ?? '^';
  const funcChar = _liveFuncChar(n);
  const value    = ta ? _seqRowValue(row, ta, delim) : '';
  if (!value) { showToast('Sequence value is empty', 'error'); return; }
  // Firmware rejects IF embedded in ;t / ;w payloads — abort the save
  if (!validateSequenceValue(value)) return;

  const btn = document.getElementById(`${rowId}-update`);
  if (btn) btn.disabled = true;

  const relayN   = remoteRelayForBoard[n];
  const renamed  = originalKey && originalKey !== key;
  let logTarget  = n;

  try {
    // If the key was renamed, delete the old key first
    if (renamed) {
      const clearCmd = `${funcChar}SEQ,CLEAR,${originalKey}`;
      if (relayN) {
        const relayConn = boardConnections[relayN];
        if (relayConn?.isConnected()) {
          const sessionId = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
          const relayFc   = _relayFuncChar(relayN);
          const targetWCB = boardConfigs[n]?.wcbNumber || n;
          await sendMgmtReliable(relayConn, `${relayFc}MGMT,FRAG,${targetWCB},${sessionId},0,1,${clearCmd}`, relayN);
        }
      } else {
        const conn = boardConnections[n];
        if (conn?.isConnected()) { await conn.send(clearCmd + '\r'); termLog(n, clearCmd, 'in'); }
      }
      // Remove old key from in-memory stores
      for (const store of [boardConfigs[n], boardBaselines[n]]) {
        if (!store) continue;
        store.sequences = store.sequences.filter(s => s.key !== originalKey);
      }
    }

    const cmd = `${funcChar}SEQ,SAVE,${key},${value}`;

    if (relayN) {
      // Remote board — send via MGMT FRAG through the relay
      const relayConn = boardConnections[relayN];
      if (!relayConn?.isConnected()) { showToast(`Relay WCB ${relayN} not connected`, 'error'); return; }
      const relayFc   = _relayFuncChar(relayN);
      const seqSaveTargetWCB = boardConfigs[n]?.wcbNumber || n;
      logTarget = relayN;
      // A sequence is easily longer than one packet. Sending it as chunkIdx 0 of 1 used to hand
      // the relay a payload it could not carry: the relay's single-chunk ETM shortcut only takes
      // payload.length() <= 198 BYTES (186 under ?ETM,CHKSM; WCB.ino handleMgmtForward), and anything
      // longer fell through to the FRAG path, where one chunk over 179 bytes is refused. Fragment
      // properly when it does not fit the shortcut, by bytes (a value can hold multi-byte characters).
      const single = new TextEncoder().encode(cmd).length <= MGMT_SINGLE_MAX;
      let plan = null;
      if (!single) {
        // One command: one session, of up to MGMT_MAX_CHUNKS chunks, or a long one where this board and relay take
        // it (_relayLongChunks: the target and the relay say so in their WDP capability tags) - docs/MGMT_RELAY.md §10.
        plan = WCBParser.planRelayPush(cmd, { funcChar, delim, chunkBytes: MGMT_CHUNK_SIZE,
                                              maxChunks: MGMT_MAX_CHUNKS, longChunks: _relayLongChunks(relayN, n) });
        if (plan.problem || plan.sessions.length !== 1) {
          showToast(`Sequence "${key}" is too long to send via this relay (${plan.problem || 'more than one session'}). `
                  + `Save it over USB, or update the board and relay firmware.`, 'error', 10000);
          return;
        }
      }
      const send = async () => {
        if (single) {
          const sessionId = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
          await sendMgmtReliable(relayConn, `${relayFc}MGMT,FRAG,${seqSaveTargetWCB},${sessionId},0,1,${cmd}`, relayN);
        } else {
          await _sendRelaySession(relayConn, relayN, seqSaveTargetWCB, plan.sessions[0]);
        }
      };
      // Checked: the board is asked what it now holds (?MGMT,SEQGET) and the save sent again, under a new session, while
      // it holds something else. A multi-chunk save goes as broadcasts nobody ACKs, and one lost chunk left the board
      // without the sequence while this page showed it saved (wizard.seq_var_editors, run 20261024-173614). A WcbMgmt
      // relay (NaviCore, MgmtRelay) cannot ask, so its save is sent once and said so, as before.
      const parts = single ? 1 : plan.sessions[0].chunks.length;
      const checks = !boardConfigs[relayN]?.isRelay;
      let got = 'unchecked';
      for (let attempt = 1; attempt <= RELAY_SEQ_SAVE_TRIES; attempt++) {
        await send();
        if (!checks) break;
        await sleep(RELAY_SEQ_CHECK_DELAY_MS);
        got = await _relaySeqCheck(relayConn, relayN, seqSaveTargetWCB, key, value);
        if (got === 'noreply') {                 // the check's own request or answer lost: ask once more
          await sleep(RELAY_SEQ_CHECK_DELAY_MS);
          got = await _relaySeqCheck(relayConn, relayN, seqSaveTargetWCB, key, value);
        }
        if (got === 'ok') break;
        termLog(relayN, `[Seq] "${key}" on WCB ${n}: ${got === 'noreply' ? 'no answer to the check'
                         : got === 'missing' ? 'not on the board' : 'the board holds another value'}`
                         + (attempt < RELAY_SEQ_SAVE_TRIES ? ' - sending it again' : ''), 'sys');
      }
      if (got === 'ok') {
        showToast(`Sequence "${key}" saved on WCB ${n} (remote${parts > 1 ? `, ${parts} parts` : ''}) and checked`,
                  'success');
      } else if (got === 'unchecked' || got === 'noreply') {
        showToast(`Sequence "${key}" sent to WCB ${n}${parts > 1 ? ` in ${parts} parts` : ''}`
                + (got === 'noreply' ? `, but WCB ${relayN} did not answer the check` : '')
                + ` - pull the board to confirm it stored`, 'info', 8000);
      } else {
        showToast(`Sequence "${key}" did not store on WCB ${n} after ${RELAY_SEQ_SAVE_TRIES} tries `
                + `(${got === 'missing' ? 'the board does not have it' : 'the board holds another value'}). `
                + `Try again, or save it over USB.`, 'error', 10000);
        return;                                  // nothing stored: the config and baseline keep what the board has
      }
    } else {
      // Direct connection
      const conn = boardConnections[n];
      if (!conn?.isConnected()) { showToast('Board not connected', 'error'); return; }
      await conn.send(cmd + '\r');
      termLog(n, cmd, 'in');
      showToast(`Sequence "${key}" updated on WCB ${n}`, 'success');
    }

    // Patch the in-memory config and baseline so delta pushes stay accurate
    for (const store of [boardConfigs[n], boardBaselines[n]]) {
      if (!store) continue;
      const idx = store.sequences.findIndex(s => s.key === key);
      if (idx >= 0) store.sequences[idx].value = value;
      else store.sequences.push({ key, value });
    }
    // ... and the row now holds what the board holds, so the next push reads back exactly this value.
    if (ta) row._seqLoaded = { value, text: ta.value, delim };
    updateActionSummary(n);   // keep the action-bar summary's sequence count live
    refreshAllSeqSharedIndicators();   // saved key may now overlap other boards → refresh hints
    // Update the original-key marker so a second rename from this key works correctly
    if (keyInput) keyInput.dataset.originalKey = key;
  } catch (e) {
    showToast(`Update failed: ${e.message}`, 'error');
    termLog(logTarget, `Sequence update error: ${e.message}`, 'err');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function getSequencesFromUI(n) {
  const sequences = [];
  const delim = boardConfigs[n]?.delimiter ?? '^';
  document.getElementById(`b${n}-seq-tbody`)?.querySelectorAll('tr').forEach(row => {
    const key = row.querySelector('.seq-key-input')?.value?.trim();
    const ta  = row.querySelector('.seq-val-textarea');
    const val = ta ? _seqRowValue(row, ta, delim) : '';
    if (key && val) sequences.push({ key, value: val });
  });
  return sequences;
}

// A sequence row's value: the stored value it was built from while its text is untouched under the same delimiter
// (appendSequenceRow keeps it), else its text converted as always. A delimiter change re-reads every row from its
// text, so the values are re-joined with the new delimiter as before.
function _seqRowValue(row, ta, delim) {
  const loaded = row._seqLoaded;
  if (loaded && ta.value === loaded.text && delim === loaded.delim) return loaded.value;
  return seqTextareaToValue(ta.value, delim);
}

// ─── Variables ────────────────────────────────────────────────────

// Variable names: 1-15 chars, letters/digits/underscore, case-sensitive
const VAR_NAME_RE = /^[A-Za-z0-9_]{1,15}$/;

// Type badges (border + colored text on transparent — legible in light and dark).
const VAR_BADGE = {
  persist: `<span style="border:1px solid #3a9a5a;color:#3a9a5a;padding:0 6px;border-radius:8px;font-size:11px;white-space:nowrap">Persistent</span>`,
  temp:    `<span style="border:1px solid #d08a30;color:#d08a30;padding:0 6px;border-radius:8px;font-size:11px;white-space:nowrap">Temporary</span>`,
};

// Send a single funcChar command to board n — direct, or via relay MGMT FRAG.
// Returns true if the command was handed to a connection.
async function sendVariableCommand(n, cmd) {
  const relayN = remoteRelayForBoard[n];
  if (relayN) {
    const relayConn = boardConnections[relayN];
    if (!relayConn?.isConnected()) return false;
    const sessionId = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
    const relayFc   = _relayFuncChar(relayN);
    const targetWCB = boardConfigs[n]?.wcbNumber || n;
    await sendMgmtReliable(relayConn, `${relayFc}MGMT,FRAG,${targetWCB},${sessionId},0,1,${cmd}`, relayN);
    return true;
  }
  const conn = boardConnections[n];
  if (!conn?.isConnected()) return false;
  await conn.send(cmd + '\r');
  termLog(n, cmd, 'in');
  return true;
}

function addVariableRow(n) { appendVariableRow(n, '', 0); }
function addTemporaryVariableRow(n) { appendTempVariableRow(n, '', 0, false); }

// Editable TEMPORARY (volatile) variable row — SET sends ";V,name,value" (cmdChar),
// which updates the board's RAM value WITHOUT persisting it or touching the config.
// Used by "+ Temporary" (live=false, name editable) and by Refresh for each volatile
// var on the board (live=true, name read-only, cleared/rebuilt on the next Refresh).
function appendTempVariableRow(n, name, value, live = false) {
  const tbody = document.getElementById(`b${n}-var-tbody`);
  if (!tbody) return;
  const rowId = `var-row-${n}-${++_rowIdCounter}`;
  const tr = document.createElement('tr');
  tr.id = rowId;
  tr.dataset.varType = 'temporary';
  if (live) tr.className = 'var-row-live';
  tr.innerHTML = `
    <td class="seq-key-cell">
      <input class="seq-key-input var-name-input" type="text" value="${escHtml(name)}"
             data-original-name="${escHtml(name)}" ${live ? 'readonly style="opacity:.7"' : 'placeholder="VarName"'}
             spellcheck="false" maxlength="15">
    </td>
    <td class="seq-key-cell">
      <input class="seq-key-input var-value-input" type="number" step="1" value="${escHtml(String(value))}"
             placeholder="0" spellcheck="false">
    </td>
    <td class="seq-key-cell">${VAR_BADGE.temp}</td>
    <td class="seq-action-cell">
      <button class="btn btn-primary btn-sm" title="Save/Update Variable"
              onclick="updateTempVariable(${n},'${rowId}')" id="${rowId}-update">SET</button>
      <button class="btn btn-danger btn-sm" title="Remove Variable"
              onclick="clearVariableRow(${n},'${rowId}')">${live ? 'CLEAR' : 'REMOVE'}</button>
    </td>
  `;
  tbody.appendChild(tr);
  updateVariableButtons(n);
}

// SET on a temporary row → ";V,name,value" (volatile). Never touches config/baseline —
// it's runtime state, so it won't survive a reboot or appear in a config pull.
async function updateTempVariable(n, rowId) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const name = row.querySelector('.var-name-input')?.value?.trim();
  if (!name) { showToast('Variable name is empty', 'error'); return; }
  if (!VAR_NAME_RE.test(name)) {
    showToast('Invalid variable name — 1-15 chars, letters/digits/underscore only', 'error');
    return;
  }
  const value = parseInt(row.querySelector('.var-value-input')?.value, 10);
  if (!Number.isInteger(value)) { showToast('Variable value must be an integer', 'error'); return; }
  const cmdChar = _liveCmdChar(n);
  const btn = document.getElementById(`${rowId}-update`);
  if (btn) btn.disabled = true;
  try {
    const sent = await sendVariableCommand(n, `${cmdChar}V,${name},${value}`);
    if (!sent) { showToast('Board not connected', 'error'); return; }
    const nameInput = row.querySelector('.var-name-input');
    if (nameInput) nameInput.dataset.originalName = name;   // lock the name for a later CLEAR/Refresh pairing
    showToast(`Temporary "${name}" set to ${value} on WCB ${n} (runtime only — not saved)`, 'info');
  } catch (e) {
    showToast(`Set failed: ${e.message}`, 'error');
    termLog(remoteRelayForBoard[n] ?? n, `;V error: ${e.message}`, 'err');
  } finally {
    if (btn) btn.disabled = false;
    updateVariableButtons(n);
  }
}

// Remove a temporary/live row from the panel and clear it on the board. ?VAR,CLEAR
// deletes any variable (persistent OR volatile) from the board. Config rows use
// removeVariableRow() instead (which also prunes the in-memory config for pushes).
async function clearVariableRow(n, rowId) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const nameInput = row.querySelector('.var-name-input');
  const name = (nameInput?.dataset?.originalName || nameInput?.value || '').trim();
  row.remove();
  if (!name) return;   // never set — nothing on the board
  const funcChar = _liveFuncChar(n);
  try {
    const sent = await sendVariableCommand(n, `${funcChar}VAR,CLEAR,${name}`);
    if (sent) showToast(`Variable "${name}" cleared on WCB ${n}`, 'info');
  } catch (e) {
    termLog(remoteRelayForBoard[n] ?? n, `VAR,CLEAR error: ${e.message}`, 'err');
  }
}

function appendVariableRow(n, name, value) {
  const tbody = document.getElementById(`b${n}-var-tbody`);
  if (!tbody) return;
  const rowId = `var-row-${n}-${++_rowIdCounter}`;

  const tr = document.createElement('tr');
  tr.id = rowId;
  tr.innerHTML = `
    <td class="seq-key-cell">
      <input class="seq-key-input var-name-input" type="text" value="${escHtml(name)}"
             data-original-name="${escHtml(name)}"
             placeholder="VarName" spellcheck="false" maxlength="15">
    </td>
    <td class="seq-key-cell">
      <input class="seq-key-input var-value-input" type="number" step="1" value="${escHtml(String(value))}"
             placeholder="0" spellcheck="false">
    </td>
    <td class="seq-key-cell">${VAR_BADGE.persist}</td>
    <td class="seq-action-cell">
      <button class="btn btn-primary btn-sm" title="Save/Update Variable"
              onclick="updateVariable(${n},'${rowId}')" id="${rowId}-update">SAVE/UPDATE</button>
      <button class="btn btn-danger btn-sm" title="Remove Variable"
              onclick="removeVariableRow(${n},'${rowId}')">REMOVE</button>
    </td>
  `;
  tbody.appendChild(tr);

  updateVariableButtons(n);
}

function updateVariableButtons(n) {
  const directConnected = boardConnections[n]?.isConnected() ?? false;
  const remoteConnected = remoteRelayForBoard[n] !== undefined;
  const anyConnected = directConnected || remoteConnected;
  // SAVE/UPDATE works for direct and remote boards (remote via MGMT FRAG).
  document.querySelectorAll(`[id^="var-row-${n}-"] [title="Save/Update Variable"]`).forEach(btn => {
    btn.disabled = !anyConnected;
  });
  // Refresh (live ?VAR,LIST) needs a connection too.
  const refreshBtn = document.getElementById(`b${n}-var-refresh`);
  if (refreshBtn) refreshBtn.disabled = !anyConnected;
}

async function updateVariable(n, rowId) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const nameInput    = row.querySelector('.var-name-input');
  const name         = nameInput?.value?.trim();
  const originalName = nameInput?.dataset?.originalName ?? name;
  if (!name) { showToast('Variable name is empty', 'error'); return; }
  if (!VAR_NAME_RE.test(name)) {
    showToast('Invalid variable name — 1-15 chars, letters/digits/underscore only', 'error');
    return;
  }
  const value = parseInt(row.querySelector('.var-value-input')?.value, 10);
  if (!Number.isInteger(value)) { showToast('Variable value must be an integer', 'error'); return; }

  const funcChar = _liveFuncChar(n);
  const renamed  = originalName && originalName !== name;
  const btn = document.getElementById(`${rowId}-update`);
  if (btn) btn.disabled = true;

  try {
    // If the name changed, clear the old variable first
    if (renamed) {
      await sendVariableCommand(n, `${funcChar}VAR,CLEAR,${originalName}`);
      // Remove old name from in-memory stores
      for (const store of [boardConfigs[n], boardBaselines[n]]) {
        if (!store?.variables) continue;
        store.variables = store.variables.filter(v => v.name !== originalName);
      }
    }

    const sent = await sendVariableCommand(n, `${funcChar}VAR,SET,${name},${value}`);
    if (!sent) { showToast('Board not connected', 'error'); return; }
    showToast(`Variable "${name}" set to ${value} on WCB ${n}`, 'success');

    // Patch the in-memory config and baseline so delta pushes stay accurate
    for (const store of [boardConfigs[n], boardBaselines[n]]) {
      if (!store) continue;
      if (!store.variables) store.variables = [];
      const ex = store.variables.find(v => v.name === name);
      if (ex) ex.value = value;
      else store.variables.push({ name, value });
    }
    updateActionSummary(n);   // keep the action-bar summary's variable count live
    // Update the original-name marker so a second rename from this name works correctly
    if (nameInput) nameInput.dataset.originalName = name;
  } catch (e) {
    showToast(`Variable update failed: ${e.message}`, 'error');
    termLog(remoteRelayForBoard[n] ?? n, `VAR,SET error: ${e.message}`, 'err');
  } finally {
    if (btn) btn.disabled = false;
    updateVariableButtons(n);
  }
}

async function removeVariableRow(n, rowId) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const nameInput = row.querySelector('.var-name-input');
  const name = (nameInput?.dataset?.originalName || nameInput?.value || '').trim();

  // Remove from DOM immediately
  row.remove();

  // Patch in-memory config and baseline so the name doesn't resurface on next push
  for (const store of [boardConfigs[n], boardBaselines[n]]) {
    if (!store?.variables) continue;
    const idx = store.variables.findIndex(v => v.name === name);
    if (idx >= 0) store.variables.splice(idx, 1);
  }
  updateActionSummary(n);   // keep the action-bar summary's variable count live

  if (!name) return;   // never saved — nothing to tell the board

  // Send ?VAR,CLEAR,name immediately so the board doesn't wait for a full push
  const funcChar = _liveFuncChar(n);
  try {
    const sent = await sendVariableCommand(n, `${funcChar}VAR,CLEAR,${name}`);
    if (sent) showToast(`Variable "${name}" removed from WCB ${n}`, 'info');
  } catch (e) {
    termLog(remoteRelayForBoard[n] ?? n, `VAR,CLEAR error: ${e.message}`, 'err');
  }
}

// ─── Live variable view (?VAR,LIST) ───────────────────────────────────
// The config panel is fed by Pull Config / backup, which only carries PERSISTENT
// variables. To also surface TEMPORARY (runtime, ;V) variables — and any persistent
// var set on the board but not yet in the config — Refresh queries ?VAR,LIST live.
// Persistent vars stay editable config rows; temporary (and live-only) vars render
// read-only below them, cleared and rebuilt on each Refresh.

// Parse ?VAR,LIST output lines: "  <name> = <int>  [persistent|volatile]".
// Ignores the header / "N/100 used" footer / "(none)".
function parseVarList(lines) {
  const out = [];
  const re = /^\s*([A-Za-z0-9_]{1,15})\s*=\s*(-?\d+)\s+\[(persistent|volatile)\]/;
  for (const raw of (lines || [])) {
    const m = String(raw).match(re);
    if (m) out.push({ name: m[1], value: parseInt(m[2], 10), persist: m[3] === 'persistent' });
  }
  return out;
}

// Send ?VAR,LIST and collect the reply, direct OR via relay. Direct: raw serial
// lines. Via relay: the target's output returns as [TERM:<wcb>]<line> on the relay
// connection (the remote terminal is active for relay-managed boards). Resolves with
// the (unwrapped) response lines; finishes early on the "N/100 used"/"(none)" footer.
function collectVarList(n, timeoutMs = 3500) {
  const relayN = remoteRelayForBoard[n];
  const fc = _liveFuncChar(n);
  return new Promise((resolve, reject) => {
    let conn, extract, sendPromise;
    if (relayN !== undefined) {
      conn = boardConnections[relayN];
      if (!conn?.isConnected()) { reject(new Error(`relay WCB ${relayN} not connected`)); return; }
      const targetWCB = boardConfigs[n]?.wcbNumber || n;
      const termRe = new RegExp(`^\\[TERM:${targetWCB}\\](.*)`);
      extract = (line) => { const m = String(line).match(termRe); return m ? m[1] : null; };
      sendPromise = sendVariableCommand(n, `${fc}VAR,LIST`);   // routed via relay MGMT FRAG
    } else {
      conn = boardConnections[n];
      if (!conn?.isConnected()) { reject(new Error('board not connected')); return; }
      extract = (line) => line;
      sendPromise = conn.send(`${fc}VAR,LIST\r`);
    }
    const lines = [];
    let timer, done = false;
    const finish = () => {
      if (done) return; done = true;
      clearTimeout(timer);
      conn._dataCallbacks = conn._dataCallbacks.filter(cb => cb !== onLine);
      resolve(lines);
    };
    const onLine = (line) => {
      const inner = extract(line);
      if (inner == null) return;   // relay: not a [TERM:<wcb>] line for our target
      lines.push(inner);
      if (/\d+\/\d+\s+used/.test(inner) || /\(none\)/.test(inner)) finish();
    };
    conn._dataCallbacks.push(onLine);
    timer = setTimeout(finish, timeoutMs);
    Promise.resolve(sendPromise).catch(finish);
  });
}

// Read-only row for a variable that lives on the board but isn't an editable config
// row — a temporary (runtime) var, or a persistent var not yet pulled into the config.
function appendLiveVariableRow(n, name, value, persist) {
  const tbody = document.getElementById(`b${n}-var-tbody`);
  if (!tbody) return;
  const tr = document.createElement('tr');
  tr.className = 'var-row-live';
  const note = persist ? 'on board — not in config' : 'runtime — not saved';
  tr.innerHTML = `
    <td class="seq-key-cell"><span style="opacity:.65">${escHtml(name)}</span></td>
    <td class="seq-key-cell"><span style="opacity:.65">${escHtml(String(value))}</span></td>
    <td class="seq-key-cell">${persist ? VAR_BADGE.persist : VAR_BADGE.temp}</td>
    <td class="seq-action-cell"><span style="opacity:.55;font-size:11px">${note}</span></td>
  `;
  tbody.appendChild(tr);
}

// Reconcile the panel with a ?VAR,LIST result. For a board var that already has an
// editable row, refresh that row's DISPLAYED value to the live value (Refresh = show
// what's actually on the board) — but never yank the value out from under an active
// edit. For a persistent editable row, also sync the in-memory config + baseline so
// the display, the push baseline, and the board all agree (a later Push won't revert
// the value you just refreshed). Any board var without an editable row is added below:
// persistent → read-only, temporary → editable (SET → ;V). Prior live rows are rebuilt.
function renderLiveVariables(n, parsed) {
  const tbody = document.getElementById(`b${n}-var-tbody`);
  if (!tbody) return;
  tbody.querySelectorAll('.var-row-live').forEach(r => r.remove());
  const editableByName = new Map();
  for (const nameInput of tbody.querySelectorAll('tr:not(.var-row-live) .var-name-input')) {
    const nm = nameInput.value.trim();
    if (nm) editableByName.set(nm, nameInput.closest('tr'));
  }
  for (const v of parsed) {
    const row = editableByName.get(v.name);
    if (row) {
      const valInput = row.querySelector('.var-value-input');
      if (valInput && valInput !== document.activeElement) valInput.value = String(v.value);
      // Persistent editable rows are config — reconcile config + baseline to the board.
      if (row.dataset.varType !== 'temporary' && v.persist) {
        for (const store of [boardConfigs[n], boardBaselines[n]]) {
          if (!store) continue;
          if (!store.variables) store.variables = [];
          const ex = store.variables.find(x => x.name === v.name);
          if (ex) ex.value = v.value; else store.variables.push({ name: v.name, value: v.value });
        }
      }
      continue;
    }
    if (v.persist) appendLiveVariableRow(n, v.name, v.value, true);  // read-only (on board, not in config)
    else           appendTempVariableRow(n, v.name, v.value, true);  // editable temporary (SET → ;V)
  }
  updateActionSummary(n);   // keep the action-bar summary in sync after a reconcile
}

async function refreshVariablesFromBoard(n) {
  const btn = document.getElementById(`b${n}-var-refresh`);
  const directConnected = boardConnections[n]?.isConnected() ?? false;
  const remoteConnected = remoteRelayForBoard[n] !== undefined;
  if (!directConnected && !remoteConnected) { showToast('Board not connected', 'error'); return; }
  if (btn) { btn.disabled = true; btn.textContent = '↻ …'; }
  try {
    const lines  = await collectVarList(n);
    const parsed = parseVarList(lines);
    renderLiveVariables(n, parsed);
    const p = parsed.filter(v => v.persist).length;
    const t = parsed.length - p;
    showToast(`WCB ${n}: ${parsed.length} variable(s) on board — ${p} persistent, ${t} temporary`, 'info');
  } catch (e) {
    showToast(`Variable refresh failed: ${e.message}`, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '↻ Refresh'; }
  }
}

// Collects the variable rows for a push/export.
// Guard rails (a dropped row makes buildCommandString's diff emit VAR,CLEAR
// for a variable that's still live on the board — silent destruction):
//   - blank / non-integer VALUE → keep the row, treat the value as 0
//   - INVALID name (fails VAR_NAME_RE) → return null; the caller must abort.
//     A toast naming the bad row is shown here so every caller reports it.
//   - completely blank NAME → skipped (a never-saved placeholder row; it has
//     no on-board counterpart to clear)
//   - TEMPORARY (runtime ;V) rows → skipped: they are volatile, live only in the
//     board's RAM, and are NOT part of the persistent config. Including them here
//     would make buildCommandString emit ?VAR,SET (persistent) for a volatile var —
//     silently promoting it to NVS and wearing the flash, the exact thing the
//     volatile/persistent split exists to prevent. (Read-only live rows have no
//     input and are skipped by the blank-name guard already.)
// Returns the variables array, or null when an invalid name must block the push.
function getVariablesFromUI(n) {
  const variables = [];
  let badName = null;
  document.getElementById(`b${n}-var-tbody`)?.querySelectorAll('tr').forEach(row => {
    if (row.dataset.varType === 'temporary') return;      // runtime-only — never in the persistent config
    const name = row.querySelector('.var-name-input')?.value?.trim();
    if (!name) return;                                    // empty placeholder row
    if (!VAR_NAME_RE.test(name)) { badName ??= name; return; }
    const val = parseInt(row.querySelector('.var-value-input')?.value, 10);
    variables.push({ name, value: Number.isInteger(val) ? val : 0 });
  });
  if (badName !== null) {
    showToast(`WCB ${n}: invalid variable name "${badName}" — 1-15 chars, letters/digits/underscore only. Fix or remove that row first.`, 'error');
    return null;
  }
  return variables;
}

// ─── BoardConnection Class ────────────────────────────────────────
class BoardConnection {
  constructor(boardIndex) {
    this.boardIndex = boardIndex;
    this.port = null;
    this.reader = null;
    this._connected = false;
    this._dataCallbacks = [];
    // Set true before ?reboot when boardGo is managing the reconnect itself.
    // Prevents _startReading's auto-reconnect from racing with the fire-and-forget.
    this._rebootManaged = false;
    // Shared-hub ("share port across tabs") transport — see connectShared(). When
    // true this board has NO SerialPort of its own; all I/O rides the WcbSerialHub.
    this._shared = false;
    this._hub = null;
  }

  // For a shared-hub board, "connected" == the shared port is actually open (live,
  // from the hub) rather than our own _connected bookkeeping — so any card rebuild
  // that re-derives state via isConnected() (see addBoardSection) can't leave a
  // genuinely-live shared board showing "Not Connected".
  isConnected() { return this._shared ? !!this._hub?.portOpen : this._connected; }

  async connect(existingPort = null, usedPorts = new Set()) {
    if (!('serial' in navigator)) throw new Error('WebSerial not supported in this browser');
    if (existingPort) {
      this.port = existingPort;
    } else {
      this.port = await navigator.serial.requestPort();
      if (usedPorts.has(this.port)) {
        this.port = null;
        throw new Error('That port is already connected to another WCB. Please select a different port.');
      }
    }
    try {
      await this.port.open({ baudRate: 115200 });
    } catch (e) {
      // If the port is already open (e.g. detect left it open) and the readable
      // stream is free, use it as-is rather than failing the connection.
      const msg = e?.message ?? '';
      if ((msg.includes('already open') || msg.includes('already been opened'))
          && this.port.readable && !this.port.readable.locked) {
        // Port is open and usable — proceed
      } else {
        throw e;
      }
    }
    // Explicitly assert DTR=true.  On CDC devices (CH9102F/"USB Single Serial")
    // this enables UART→USB data forwarding.  The RC differentiator fires a
    // one-shot reset (not a continuous EN-pin hold), so the board boots normally
    // and stays running with DTR=true — identical to the Arduino Serial Monitor.
    // This also recovers from cases where a previous session (e.g. esptool-js)
    // left DTR=false and would otherwise permanently gate incoming data.
    // RTS is intentionally left unchanged to avoid disturbing IO0/BOOT mode.
    try { await this.port.setSignals({ dataTerminalReady: true }); } catch (_) {}
    this._connected = true;
    this._startReading();
  }

  // Tear down the active connection without nulling this.port, so reconnect() can reopen it.
  // Cancels any pending reader.read() (unblocks hangs), sets _connected=false so
  // _startReading exits without trying its own reconnect.
  async closeForReconnect() {
    this._connected = false;
    this._rebootManaged = false; // clear flag — fire-and-forget reconnect takes over from here
    if (this.reader) {
      // Cancel unblocks any pending reader.read(), then explicitly release the
      // lock before closing the port.  Without the explicit releaseLock() there
      // is a microtask gap between cancel() resolving and _startReading's finally
      // block calling releaseLock(), during which port.close() (and a subsequent
      // flash's getReader()) can fail with "ReadableStream is locked to a reader".
      try { await this.reader.cancel(); } catch (_) {}
      try { this.reader.releaseLock(); }  catch (_) {}
      this.reader = null;
    }
    try { if (this.port) await this.port.close(); } catch (_) {}
  }

  // After a reboot, attempt to reopen the same port.
  // Mac Chrome can "detach" a SerialPort object after USB re-enumeration, causing
  // port.open() to fail permanently on the stale reference.  When that happens we
  // fall back to navigator.serial.getPorts() to get a fresh handle.
  async reconnect(maxAttempts = 10, delayMs = 1500, { skipFreshPortSearch = false } = {}) {
    if (!this.port) return false;

    // ── Initial close ──────────────────────────────────────────────────────
    // On Windows, esptool-js transport.disconnect() sometimes fails silently,
    // leaving the COM handle stuck "open".  Retry a few times with short waits.
    // On Mac one close is sufficient — the port object may be stale but opens fine.
    if (_isWindows) {
      for (let ci = 0; ci < 4; ci++) {
        try { await this.port.close(); break; } catch (_) { if (ci < 3) await sleep(300); }
      }
    } else {
      try { await this.port.close(); } catch (_) {}
    }

    // Capture the VID of this port once so we can match a fresh handle later.
    const portInfo = this.port.getInfo?.() ?? {};

    // ── Windows: listen for USB reconnect events ───────────────────────────
    // navigator.serial 'connect' fires when a USB serial device re-enumerates.
    // On Windows the board may briefly drop USB during the hard-reset cycle;
    // this event lets us grab the new port handle the moment it appears.
    // Mac doesn't need this — getPorts() already returns a fresh handle.
    let _freshFromEvent = null;
    const _onSerialConnect = _isWindows ? (evt) => {
      const p = evt.port;
      if (!p) return;
      const info = p.getInfo?.() ?? {};
      if (!portInfo.usbVendorId || info.usbVendorId === portInfo.usbVendorId)
        _freshFromEvent = p;
    } : null;
    if (_onSerialConnect)
      try { navigator.serial?.addEventListener?.('connect', _onSerialConnect); } catch (_) {}

    const _cleanup = () => {
      if (_onSerialConnect)
        try { navigator.serial?.removeEventListener?.('connect', _onSerialConnect); } catch (_) {}
    };

    for (let i = 0; i < maxAttempts; i++) {
      await sleep(delayMs);

      // ── Try the current port reference ───────────────────────────────────
      try {
        await this.port.open({ baudRate: 115200 });
        // Pulse DTR false→true to guarantee the CH9102F/"USB Single Serial" driver
        // processes a state transition. After esptool operations the driver may have
        // DTR=1 cached — a plain setSignals(DTR=true) would be a no-op (no 0→1 edge)
        // and UART→USB data forwarding would remain gated. The false→true edge also
        // triggers the RC differentiator, giving the board a clean reset at 115200.
        try { await this.port.setSignals({ dataTerminalReady: false }); } catch (_) {}
        await new Promise(r => setTimeout(r, 150));
        try { await this.port.setSignals({ dataTerminalReady: true }); }
        catch (e) { termLog(this.boardIndex, `⚠ reconnect DTR=true failed: ${e?.message ?? e}`, 'sys'); }
        this._connected = true;
        this._srDataSeen = false;
        this._startReading();
        _cleanup();
        return true;
      } catch (e) {
        const msg = e?.message ?? String(e);

        // ── Windows only: port stuck open from esptool session ───────────
        // If port.open() says "already open" but readable is still available
        // and unlocked, the port never actually closed after the flash.
        // Reconfigure to 115200 and resume reading — no reopen needed.
        if (_isWindows) {
          const isAlreadyOpen = msg.includes('already open') || msg.includes('already been opened');
          if (isAlreadyOpen && this.port.readable && !this.port.readable.locked) {
            termLog(this.boardIndex, 'Port still open from flash — reconfiguring to 115200…', 'sys');
            try {
              if (typeof this.port.reconfigure === 'function')
                await this.port.reconfigure({ baudRate: 115200 });
              try { await this.port.setSignals({ dataTerminalReady: true }); } catch (_) {} // enable CDC data flow; see connect() comment
              this._connected = true;
              this._startReading();
              _cleanup();
              return true;
            } catch (re) {
              termLog(this.boardIndex, `Reconfigure failed (${re?.message ?? re}) — retrying close…`, 'sys');
              try { await this.port.close(); } catch (_) {}
            }
          }
        }

        termLog(this.boardIndex, `Reconnect attempt ${i + 1}/${maxAttempts}: ${msg}`, 'sys');
      }

      // ── Windows only: event-based fresh port ─────────────────────────────
      // If the board's USB chip briefly disconnected and reconnected, the
      // 'connect' event will have fired with a new port handle.
      if (_isWindows && _freshFromEvent && _freshFromEvent !== this.port) {
        const evtPort = _freshFromEvent;
        _freshFromEvent = null;
        termLog(this.boardIndex, 'USB connect event — trying reconnected port handle…', 'sys');
        try { await evtPort.close(); } catch (_) {}
        try {
          await evtPort.open({ baudRate: 115200 });
          try { await evtPort.setSignals({ dataTerminalReady: true }); } catch (_) {} // enable CDC data flow; see connect() comment
          this.port = evtPort;
          this._connected = true;
          this._startReading();
          _cleanup();
          return true;
        } catch (e3) {
          termLog(this.boardIndex, `Event port open failed: ${e3?.message ?? e3}`, 'sys');
        }
      }

      // ── Mac/fresh-handle fallback ─────────────────────────────────────────
      // Chrome on Mac creates a NEW SerialPort object for a USB device after
      // re-enumeration. The old reference stays permanently broken, but
      // getPorts() returns the new one.  On Windows, Chrome reuses the same
      // object (same=true), so this path is primarily for Mac.
      // Skipped when skipFreshPortSearch is true (flash-failure recovery):
      // in that case we only want to retry the exact same port, never touch
      // another board's port that might appear unclaimed in getPorts().
      if (!skipFreshPortSearch && navigator.serial?.getPorts) {
        try {
          // Ports currently held open by OTHER board connections (skip those).
          const activePorts = Object.values(boardConnections)
            .filter(c => c !== this && c.port)
            .map(c => c.port);

          const available = await navigator.serial.getPorts();
          // Diagnostic: log what getPorts() returned so reconnect issues are visible
          const portSummary = available.map(p => {
            const info = p.getInfo?.() ?? {};
            return `VID=${info.usbVendorId ?? '?'} PID=${info.usbProductId ?? '?'} same=${p === this.port}`;
          }).join(' | ') || '(none)';
          termLog(this.boardIndex, `getPorts [${available.length}]: ${portSummary}`, 'sys');

          const fresh = available.find(p => {
            if (p === this.port) return false;          // same stale reference
            if (activePorts.includes(p)) return false;  // claimed by another board
            if (!portInfo.usbVendorId) return true;     // no VID to compare — try first unclaimed
            const info = p.getInfo?.() ?? {};
            return info.usbVendorId === portInfo.usbVendorId;
          });

          if (fresh) {
            termLog(this.boardIndex, 'Found fresh port handle — trying…', 'sys');
            try { await fresh.close(); } catch (_) {}
            try {
              await fresh.open({ baudRate: 115200 });
              try { await fresh.setSignals({ dataTerminalReady: true }); } catch (_) {} // enable CDC data flow; see connect() comment
              this.port = fresh;   // keep the new reference for future reconnects
              this._connected = true;
              this._startReading();
              _cleanup();
              return true;
            } catch (e2) {
              termLog(this.boardIndex, `Fresh port not ready yet: ${e2?.message ?? e2}`, 'sys');
            }
          } else {
            if (_isWindows) {
              // Windows: Chrome reuses the same SerialPort object (same=true expected).
              // The main port.open() retry above is the correct path — just log status.
              const hasMatchingUnclaimed = available.some(p =>
                !activePorts.includes(p) &&
                (portInfo.usbVendorId ? (p.getInfo?.() ?? {}).usbVendorId === portInfo.usbVendorId : true)
              );
              termLog(this.boardIndex,
                hasMatchingUnclaimed
                  ? `Port visible (waiting for re-enumeration)…`
                  : `No fresh port found (our VID=${portInfo.usbVendorId ?? '?'})`,
                'sys');
            } else {
              termLog(this.boardIndex, `No fresh port found (our VID=${portInfo.usbVendorId ?? '?'})`, 'sys');
            }
          }
        } catch (gpe) {
          termLog(this.boardIndex, `getPorts() failed: ${gpe?.message ?? gpe}`, 'sys');
        }
      }
    }

    _cleanup();
    termLog(this.boardIndex, `Reconnect gave up after ${maxAttempts} attempts`, 'err');
    return false;
  }

  async disconnect() {
    this._connected = false;
    try {
      if (this.reader) {
        await this.reader.cancel();
        this.reader = null;
      }
    } catch (_) {}
    try {
      if (this.port) {
        await this.port.close();
        this.port = null;
      }
    } catch (_) {}
  }

  // Change the live serial baud WITHOUT closing the port. Uses SerialPort.reconfigure(),
  // which keeps the active reader/writer streams intact and — crucially — does NOT toggle
  // DTR, so it can't trigger the RC-differentiator reset mid-OTA (a close/reopen would).
  // Used to run the OTA byte transfer faster than the 115200 terminal rate. Throws if the
  // browser lacks reconfigure() so the caller can fall back to staying at 115200.
  async setBaud(baud) {
    if (!this.port || typeof this.port.reconfigure !== 'function')
      throw new Error('live baud change (SerialPort.reconfigure) not supported by this browser');
    await this.port.reconfigure({ baudRate: baud });
  }

  async send(data) {
    // Shared-hub mode: hand the bytes to the hub (leader writes to the real port;
    // a follower relays to the leader). Await it so multi-fragment sends stay paced.
    if (this._shared) { await this._hub.send(data); return; }
    if (!this._connected || !this.port?.writable) throw new Error('Not connected');
    // Serialize sends per connection. Concurrent send() calls — e.g. arming several boards
    // through ONE relay, each firing RTERM,START plus a config request at once — would each
    // call getWriter() on the port's single WritableStream and the later ones throw
    // "Cannot create writer when WritableStream is locked". Chain each send after the prior.
    const prev = this._sendChain || Promise.resolve();
    let release;
    this._sendChain = new Promise(r => { release = r; });
    try {
      await prev;                     // wait for the previous send (this promise never rejects)
      const writer = this.port.writable.getWriter();
      try { await writer.write(new TextEncoder().encode(data)); }
      finally { writer.releaseLock(); }
    } finally {
      release();                      // let the next queued send proceed, even if this one threw
    }
  }

  // Send a command and collect all response lines until timeout or sentinel. timeoutMs is the wait for an answer.
  // With idleMs, once the board answers the read lasts while it keeps sending: it ends after idleMs with no BYTES (not
  // lines: _rxAt), and maxMs caps the whole read - so an answer of any length arrives whole. A full store of the
  // shortest sequences prints ~190 KB of ?backup, ~18 s over a classic ESP32's 115200-baud USB, and each of its two
  // one-line chains is ~62 KB, over 5 s for one line. With startMarker, lines before it are dropped and the sentinel
  // counts only after it, so the tail of an earlier answer still arriving (a boot probe's) is never taken for this one.
  async sendAndCollect(command, timeoutMs = 8000, sentinel = 'End of Backup',
                       { idleMs = 0, maxMs = 0, startMarker = '' } = {}) {
    return new Promise((resolve) => {
      const lines = [];
      let timer, capTimer;
      let done = false;
      let started = !startMarker;

      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearTimeout(capTimer);
        this._dataCallbacks = this._dataCallbacks.filter(cb => cb !== onLine);
        resolve(lines.join('\n'));
      };

      // Quiet for idleMs counts from the last bytes that arrived: a long line still arriving is not quiet.
      const idleCheck = () => {
        const quiet = Date.now() - (this._rxAt || 0);
        if (quiet < idleMs) timer = setTimeout(idleCheck, idleMs - quiet);
        else finish();
      };
      const onLine = (line) => {
        if (idleMs) {                        // the board is talking: wait for it to go quiet
          clearTimeout(timer);
          timer = setTimeout(idleCheck, idleMs);
        }
        if (!started) {
          if (!line.includes(startMarker)) return;
          started = true;
        }
        lines.push(line);
        if (line.includes(sentinel)) finish();
      };

      this._dataCallbacks.push(onLine);
      timer = setTimeout(finish, timeoutMs);
      if (idleMs && maxMs) capTimer = setTimeout(finish, maxMs);
      this.send(command + '\r').catch(finish);
    });
  }

  // Send a command and wait until the board has responded AND then gone quiet
  // for `quietMs` — i.e. its handler finished, including any blocking NVS
  // commit. This replaces blind fixed-delay pacing: it waits exactly as long
  // as the board actually needs (a slow flash commit keeps emitting/holding
  // output, which keeps the quiet window from elapsing) and no longer.
  //
  // Returns { ok, lines }. ok === false means NO response arrived within
  // hardTimeoutMs — the command was almost certainly dropped, and the caller
  // should retry it. Every WCB config command prints at least one response
  // line, so this is a reliable, command-agnostic acknowledgement.
  async sendAndAwaitIdle(command, { quietMs = 250, hardTimeoutMs = 4000 } = {}) {
    return new Promise((resolve) => {
      const lines = [];
      let quietTimer = null;
      let hardTimer  = null;
      let done = false;

      const finish = () => {
        if (done) return;
        done = true;
        if (quietTimer) clearTimeout(quietTimer);
        if (hardTimer)  clearTimeout(hardTimer);
        this._dataCallbacks = this._dataCallbacks.filter(cb => cb !== onLine);
        resolve({ ok: lines.length > 0, lines });
      };

      const onLine = (line) => {
        lines.push(line);
        // Restart the quiet window on every line so we keep waiting while the
        // board is still emitting output (e.g. mid-NVS-commit chatter).
        if (quietTimer) clearTimeout(quietTimer);
        quietTimer = setTimeout(finish, quietMs);
      };

      this._dataCallbacks.push(onLine);
      // Hard cap so a fully-dropped command can't hang the push forever.
      hardTimer = setTimeout(finish, hardTimeoutMs);
      this.send(command + '\r').catch(finish);
    });
  }

  onData(callback) { this._dataCallbacks.push(callback); }

  // Process ONE already-trimmed serial line: RC-noise filter → data callbacks,
  // RC-discovery sniffer, boot-message char/version sniffer, and terminal routing.
  // Factored out of _startReading so shared-hub mode (WcbSerialHub) can push the
  // very same per-line logic for bytes that arrive over the hub instead of a port.
  _handleLine(line) {
    // RC-Controller telemetry (rc_hb heartbeat ~0.5 Hz, rc_ch stick
    // data) is consumed by the RC Controllers panel via the discovery
    // hook below — don't ALSO echo it to the terminal. Once the
    // firmware's RC-JSON relay is subscribed (any ;w command) the
    // heartbeat streams forever, otherwise burying real board output.
    // Low-rate rc_trig / rc_mode events stay visible.
    const _isRcNoise = line[0] === '{' &&
      (line.indexOf('"rc_hb"') !== -1 || line.indexOf('"rc_ch"') !== -1);
    // Each listener in its own try: one listener's bug must not cost the others this line. On a direct port
    // _handleLine runs inside _startReading's try, so a throw that escaped here also read as "Port closed": the
    // relay was marked disconnected, every board behind it un-managed and the port reopened, on every line that
    // tripped it.
    if (!_isRcNoise) this._dataCallbacks.forEach(cb => {
      try {
        cb(line);
      } catch (e) {
        console.error('[Wizard] a line listener threw:', e);
        termLog(this.boardIndex, `[Wizard] a line listener failed: ${e?.message ?? e}`, 'err');
      }
    });

    // ── RC-Controller discovery sniffer (Phase 4) ──────────────────
    // Every serial line on every connected WCB gets fed to the RC
    // discovery hook.  Fast-paths inside return early for non-JSON
    // and JSON without a known rc_* type — see _rcDiscoveryHook
    // at end of app.js for details.
    if (typeof _rcDiscoveryHook === 'function') {
      try { _rcDiscoveryHook(line, this.boardIndex); } catch (_) {}
    }

    // ── Boot-message sniffer ──────────────────────────────────────
    // The firmware prints configured chars and software version during
    // every boot.  Capture them so we have the correct funcChar for
    // backup/reboot commands before a full pull has succeeded.
    // Note: firmware has a typo — "Delimeter" (one 'm').
    const n = this.boardIndex;
    let charDetected = false;
    const funcMatch  = line.match(/^Local Function Identifier:\s*(\S)/);
    const delimMatch = line.match(/^Delimeter Character:\s*(\S)/);
    const cmdMatch   = line.match(/^Command Character:\s*(\S)/);
    const verMatch   = line.match(/^Software Version:\s*(\S+)/);
    if (funcMatch) {
      boardBootChars[n] ??= {};
      boardBootChars[n].funcChar  = funcMatch[1];
      if (boardConfigs[n]) boardConfigs[n].funcChar  = funcMatch[1];
      charDetected = true;
    }
    if (delimMatch) {
      boardBootChars[n] ??= {};
      boardBootChars[n].delimiter = delimMatch[1];
      if (boardConfigs[n]) boardConfigs[n].delimiter = delimMatch[1];
      charDetected = true;
    }
    if (cmdMatch) {
      boardBootChars[n] ??= {};
      boardBootChars[n].cmdChar   = cmdMatch[1];
      if (boardConfigs[n]) boardConfigs[n].cmdChar   = cmdMatch[1];
      charDetected = true;
    }
    if (verMatch) {
      const ver = verMatch[1].trim();
      if (boardConfigs[n]) boardConfigs[n].fwVersion = ver;
      updateBoardSwVersionDisplay(n);
    }
    // Which sequence store the board runs and its caps (WCB_SeqStore.cpp): ?version's line, the boot line, ?NVS's.
    const store = _parseSeqStoreLine(line);
    if (store) {
      boardSeqStore[n] = store;
      updateSeqBytes(n);
    }
    if (charDetected) {
      boardBootChars[n].over = boardBaselines[n];   // seen after this baseline: newer than it (_liveChar)
      // Also keep the general DOM fields and systemConfig in sync so
      // subsequent buildCommandString calls use the right chars.
      const fc = boardConfigs[n].funcChar;
      const dl = boardConfigs[n].delimiter;
      const cc = boardConfigs[n].cmdChar;
      const gFC = document.getElementById('g-funcchar');
      const gDL = document.getElementById('g-delimiter');
      const gCC = document.getElementById('g-cmdchar');
      let domChanged = false;
      if (gFC && gFC.value !== fc) { gFC.value = fc; domChanged = true; }
      if (gDL && gDL.value !== dl) { gDL.value = dl; domChanged = true; }
      if (gCC && gCC.value !== cc) { gCC.value = cc; domChanged = true; }
      // Propagate updated DOM values to systemConfig and all boardConfigs
      if (domChanged) onGeneralCmdCharChange();
    }

    // Route [TERM:N]<text> lines to the remote board's terminal pane
    // instead of the relay's own pane. N is the SOURCE board's WCB number,
    // but terminals are keyed by UI SLOT — which needn't equal the WCB
    // number. Map it to the slot reached via THIS relay whose configured
    // wcbNumber matches; otherwise two differently-numbered boards behind
    // one relay cross-contaminate each other's terminals (e.g. W3's output
    // landing in W1's pane). Fall back to the number if it's not yet known.
    const termMatch = line.match(/^\[TERM:(\d+)\](.*)/);
    if (termMatch) {
      const srcWcb = parseInt(termMatch[1]);
      let slot = srcWcb;
      for (const s of Object.keys(remoteRelayForBoard)) {
        if (remoteRelayForBoard[s] === this.boardIndex &&
            (boardConfigs[s]?.wcbNumber ?? +s) === srcWcb) { slot = +s; break; }
      }
      // A mirrored board can itself be a relay answering someone else's pull: its [MGMT:CONFIG/CFGPART] lines
      // arrive here inside [TERM:n], and get the same summary as the relay's own.
      const termText = _summariseMgmtConfigLine(termMatch[2]);
      if (!_suppressTerminalLine(termText) && !_rtermKeepAliveEcho(slot, termText))
        termLog(slot, termText, 'out');
    } else {
      const displayed = _summariseMgmtConfigLine(line);   // config text (and its passwords) never reaches the pane
      // Don't echo RC telemetry noise (rc_hb 0.5Hz, rc_ch up to 20Hz) to the terminal —
      // the RC Controllers panel / discovery hook already consume it, and now that the WCB
      // relays rc_ch it would bury real board output. (rc_trig / rc_mode aren't _isRcNoise,
      // so those low-rate events still show.)
      // _isRcNoise (rc_hb/rc_ch) is normally hard-suppressed here; ?TERMDEBUG,ON (_termVerbose)
      // overrides it so even the high-rate telemetry surfaces for troubleshooting.
      if ((_termVerbose || !_isRcNoise) && displayed !== null && !_suppressTerminalLine(displayed))
        termLog(this.boardIndex, displayed, 'out');
    }
  }

  // ── Shared-hub transport (opt-in "share port across tabs") ─────────────────
  // When shared mode is on, this board does NOT own a SerialPort. All I/O rides
  // the singleton WcbSerialHub: send() posts to the hub (leader writes it to the
  // real port; a follower relays it to the leader), and inbound bytes arrive via
  // the hub's 'data' event, decoded + line-split here and pushed through the SAME
  // _handleLine() path as a direct connection. The heavy port machinery
  // (_startReading / reconnect / flashing) is intentionally bypassed — flashing
  // needs the raw port and stays on a normal direct connection.
  connectShared(hub) {
    this._shared = true;
    this._hub = hub;
    // The same splitter as the direct reader (parser.js makeLineSplitter): one streaming decoder per connection.
    const splitHub = WCBParser.makeLineSplitter(line => this._handleLine(line));
    this._onHubData = (bytes) => { this._rxAt = Date.now(); splitHub(bytes); };   // _rxAt: sendAndCollect's idle read
    this._onHubState = (st) => {
      // Reflect the shared port's open/closed state as this board's connection state.
      // Always re-apply (idempotent) so a card rebuilt mid-session can't get stuck
      // showing the wrong state; isConnected() already tracks the live hub value.
      const open = !!st.portOpen;
      this._connected = open;
      updateConnectionUI(this.boardIndex, open);
    };
    this._onHubLog = (m) => termLog(this.boardIndex, `[hub] ${m}`, 'sys');
    hub.on('data',  this._onHubData);
    hub.on('state', this._onHubState);
    hub.on('log',   this._onHubLog);
    hub.join();
    this._connected = hub.portOpen;
  }

  // Detach from the hub without disturbing the port (other tabs keep sharing it).
  leaveShared() {
    if (!this._shared) return;
    try { this._hub?.off('data',  this._onHubData); }  catch (_) {}
    try { this._hub?.off('state', this._onHubState); } catch (_) {}
    try { this._hub?.off('log',   this._onHubLog); }   catch (_) {}
    try { this._hub?.leave(); } catch (_) {}
    this._shared = false;
    this._hub = null;
    this._connected = false;
    updateConnectionUI(this.boardIndex, false);
  }

  // ── Transport swap: shared ⇄ direct (used by flash/erase auto-demote) ──────
  // Convert this SHARED board into a DIRECT owner of `port`, which the caller has
  // already borrowed OPEN from the hub (see hub.releasePortKeepOpen). Detaches the
  // hub listeners and starts a direct read loop, so conn.send()/reads work at once —
  // erase relies on sending ?ERASE,NVS over the live port before it closes/reconnects.
  becomeDirect(port) {
    try { this._hub?.off('data',  this._onHubData); }  catch (_) {}
    try { this._hub?.off('state', this._onHubState); } catch (_) {}
    try { this._hub?.off('log',   this._onHubLog); }   catch (_) {}
    this._shared = false;
    this._hub = null;
    this.port = port;
    this._connected = true;
    this._startReading();
  }

  // Convert this DIRECT connection back into a SHARED one on its (currently OPEN)
  // port with NO reopen — so the WCB isn't reset again after a flash. Stops the direct
  // read loop and releases the reader (leaving the port open+unlocked), then hands it
  // to a fresh hub that adopts it as-is. Awaits until the hub is actually leading with
  // the port open, so config-push sends that follow aren't dropped by a not-yet-leader.
  async becomeShared() {
    const port = this.port;
    if (!port) throw new Error('becomeShared: no port to share');
    this._connected     = false;   // stop _startReading cleanly (no self-reconnect)
    this._rebootManaged = false;
    if (this.reader) {
      try { await this.reader.cancel(); } catch (_) {}
      try { this.reader.releaseLock(); }  catch (_) {}
      this.reader = null;
    }
    this.port = null;              // the hub owns the port now
    if (_sharedHub) { try { _sharedHub.leave(); } catch (_) {} _sharedHub = null; }
    const hub = getSharedHub();
    await hub.adoptPort(port);     // hub opens it (already-open → used as-is) once it leads
    this.connectShared(hub);
    for (let i = 0; i < 40 && !hub.portOpen; i++) await new Promise(r => setTimeout(r, 50));
    // Record the shared slot so a later refresh→reconnect can auto-join this board (mirrors
    // sharedConnect). Without this, a board first shared via the RC "Open" launcher or a flash
    // re-share was invisible to establishConnection's failover-reconnect on a multi-port setup.
    try { localStorage.setItem('wcbSharedSlot', String(this.boardIndex)); } catch (_) {}
  }

  async _startReading() {
    termLog(this.boardIndex, `[sr] start: connected=${this._connected} readable=${!!this.port?.readable}`, 'sys');
    // One splitter (parser.js makeLineSplitter: one streaming TextDecoder) for this read loop. Fresh per call, so a
    // line the port dropped halfway through never prefixes the first line after a reconnect.
    const splitLines = WCBParser.makeLineSplitter(line => this._handleLine(line));
    outer: while (this._connected && this.port?.readable) {
      try {
        this.reader = this.port.readable.getReader();
        termLog(this.boardIndex, '[sr] reader acquired', 'sys');
      } catch (e) {
        // Port no longer readable — board disconnected/rebooted
        termLog(this.boardIndex, `[sr] getReader failed: ${e?.message}`, 'sys');
        break outer;
      }
      try {
        while (this._connected) {
          const { value, done } = await this.reader.read();
          if (done) { termLog(this.boardIndex, '[sr] reader done', 'sys'); break outer; }
          if (value?.length > 0 && !this._srDataSeen) { this._srDataSeen = true; termLog(this.boardIndex, `[sr] first data: ${value.length} bytes`, 'sys'); }
          if (value?.length > 0) this._rxAt = Date.now();   // bytes, not lines: sendAndCollect's idle read
          splitLines(value);
        }
      } catch (e) {
        // Board disconnected mid-read (e.g. reboot) — exit outer loop to trigger reconnect
        termLog(this.boardIndex, `Port closed: ${e.message}`, 'sys');
        break outer;
      } finally {
        try { this.reader?.releaseLock(); } catch (_) {}
        this.reader = null;
      }
      if (!this._connected) break outer;
    }
    // Clean up if we exited due to board reboot rather than user disconnect.
    // Skip the auto-reconnect if _rebootManaged is set — that means boardGo
    // already sent ?reboot and is managing the reconnect via fire-and-forget.
    // Running two concurrent reconnect attempts on the same port causes the
    // double-?backup race that breaks the wizard on Mac.
    if (this._connected && !this._rebootManaged) {
      this._connected = false;
      updateConnectionUI(this.boardIndex, false);
      // Snapshot the boards this relay was managing BEFORE tearing them down. A relay
      // reboot drops every one of its remote boards, and nothing in the reconnect path
      // put them back — the cards stayed "Not connected" until the user hit Route All
      // again, even though the relay itself recovered fine seconds later.
      const _managed = Object.keys(remoteRelayForBoard)
        .filter(k => remoteRelayForBoard[k] === this.boardIndex)
        .map(Number);
      clearRemoteBoardsForRelay(this.boardIndex);   // drop any remote boards using this as relay
      termLog(this.boardIndex, 'Board disconnected — attempting reconnect…', 'sys');
      // Try to reconnect to the same port (board rebooting)
      const reconnected = await this.reconnect(10, 1500);
      if (reconnected) {
        updateConnectionUI(this.boardIndex, true);
        termLog(this.boardIndex, 'Reconnected after reboot', 'sys');
        showToast(`WCB ${this.boardIndex} reconnected`, 'success');
        // Re-arm the remote boards this relay was managing. Go through relayManageOne,
        // NOT setRemoteConnected directly: a user can plug one of these in over direct
        // USB during the reconnect window, and relayManageOne's guard skips a board that
        // is now directly connected (calling setRemoteConnected on it would relabel a
        // live board "Remote via WCB n" and disable its flash radios). This also
        // re-installs the ETM listener and re-issues RTERM,START, so even if the relay
        // is still booting and the immediate START is lost, the next ONLINE edge repairs it.
        for (const bn of _managed) relayManageOne(this.boardIndex, bn, false);
        // In wizard mode wizardWatchForConnect handles the verify pull itself.
        // Auto-pulling here would race with that pull and potentially clobber
        // boardConfigs[n] with factory defaults before the wizard pushes config.
        if (!_wizardOpen) {
          termLog(this.boardIndex, 'Auto-pulling config…', 'sys');
          setTimeout(() => boardPull(this.boardIndex), 3000);
        }
      } else {
        termLog(this.boardIndex, 'Could not reconnect — board may need manual reconnect', 'err');
        showToast(`WCB ${this.boardIndex} did not come back — reconnect manually`, 'error');
        // A management relay that never came back: free its slot + card so a real board of that
        // number can surface later (the physical-unplug path doesn't run boardDisconnect's cleanup).
        const rn = this.boardIndex;
        if (_relaySlots.has(rn)) {
          _relaySlots.delete(rn);
          delete _relayNodes[rn];
          delete boardConnections[rn];
          document.getElementById(`relay-card-${rn}`)?.remove();
          reconcileBoardGrid();
        }
      }
    }
  }
}

// ─── Board Actions ────────────────────────────────────────────────
// ─── Connect Modal ────────────────────────────────────────────────
// ─── Shared serial hub (opt-in "share port across tabs") ───────────────────
// One WcbSerialHub per page, lazily created. Lets the Wizard coexist with the
// NaviCore config tool (or a second Wizard tab) on ONE USB-tethered board: the
// first same-origin tab to grab the port is the leader/owner, the rest are
// followers that relay through it. Requires same-origin tabs (BroadcastChannel +
// Web Locks). Flashing is NOT available in shared mode — it needs the raw port.
let _sharedHub = null;
function getSharedHub() {
  if (!_sharedHub) {
    if (typeof WcbSerialHub === 'undefined' || !WcbSerialHub.supported)
      throw new Error('Port sharing needs a Chromium browser (WebSerial + Web Locks + BroadcastChannel)');
    _sharedHub = new WcbSerialHub({ baudRate: 115200 });
  }
  return _sharedHub;
}

// True once some board is using the shared hub (the ONE shared port is taken). New
// connections auto-share only while this is false — see establishConnection(). A board
// borrowed for a flash (conn._wasSharedBeforeFlash) still OWNS the slot even though it's
// temporarily direct, so a board connected mid-flash goes DIRECT, not a 2nd shared hub.
function _hasSharedPort() {
  return Object.values(boardConnections).some(c => c && (c._shared || c._wasSharedBeforeFlash));
}

// True if another same-origin tab already LEADS the shared hub (holds its Web Lock).
// Probed before we join, so any held instance is necessarily a different tab. Gates
// auto-share: joining as a follower would silently relay to THAT tab's port, not the one
// the user just picked. Best-effort — returns false where navigator.locks is unavailable.
async function _anotherTabLeadsShare() {
  if (!navigator.locks || !navigator.locks.query) return false;
  try {
    const nm = (_sharedHub && _sharedHub.lockName) || 'wcb-shared-serial-owner';
    const q  = await navigator.locks.query();
    return (q.held || []).some(l => l.name === nm);
  } catch (_) { return false; }
}

// True if the shared hub we LEAD has other tabs queued as followers on its Web Lock.
// A flash borrow releases the lock, which would let a follower promote and grab the
// device mid-flash — so we refuse to borrow (steer to direct USB) when followers exist.
async function _hubHasFollowers(hub) {
  if (!navigator.locks || !navigator.locks.query) return false;
  try {
    const nm = (hub && hub.lockName) || 'wcb-shared-serial-owner';
    const q  = await navigator.locks.query();
    return (q.pending || []).some(l => l.name === nm);
  } catch (_) { return false; }
}

// Guards the auto-share decision against a parallel-connect race (first-time
// auto-detect connects several boards at once): the first caller claims the shared
// slot synchronously so the rest go direct, even before the shared conn exists.
let _autoShareClaimed = false;

// Establish slot n on an already-granted port. The FIRST board connected (while no
// shared port exists yet) is opened as the SHARED port, so the NaviCore tab / a 2nd
// Wizard tab can always attach to one; every board after that is a normal direct USB
// connection. Returns the BoardConnection (already stored in boardConnections[n]).
async function establishConnection(n, port, usedPorts = new Set(), allowShare = true) {
  // Auto-share only when (a) the caller allows it — the first-time BULK auto-detect opts
  // out (allowShare=false) so every board connects direct and a busy port is reported
  // rather than silently "shared"; (b) no shared port exists yet in this tab; (c) no
  // parallel connect already claimed the slot; and (d) NO other same-origin tab already
  // leads the shared hub — else we'd join as a follower and relay to THAT tab's port
  // instead of opening the one the user picked (silently configuring the wrong board).
  // The claim is checked again AFTER the lock query's await: two connects started together both pass the first
  // check before either resumes, and without the second both took the share (the second sharedConnect then tore
  // the first board's share down).
  if (allowShare && !_hasSharedPort() && !_autoShareClaimed && !(await _anotherTabLeadsShare())
      && !_hasSharedPort() && !_autoShareClaimed) {
    _autoShareClaimed = true;                 // claim synchronously → parallel connects go direct
    try {
      const conn = await sharedConnect(n, port);
      // Confirm the shared port actually OPENED. adoptPort/_openAndRead SWALLOW an open
      // failure (e.g. the port is already open in another app), which would otherwise
      // leave the board showing "connected" on a dead share. Wait briefly for real
      // leadership + portOpen; if it never opens, tear the share down and fall through to
      // a direct connect so the caller surfaces the real port error, not a phantom connect.
      const hub = conn._hub;
      // ~3s — matches the sibling hub-open waits (becomeShared 2s, modalSharedConnect 4s)
      // so a slow-but-valid first open (Windows CH340/CP2102 driver load) isn't demoted.
      for (let i = 0; i < 60 && hub && !hub.portOpen; i++) await new Promise(r => setTimeout(r, 50));
      if (hub && hub.portOpen) {
        showToast(`WCB ${n} is the shared port — the NaviCore tab / a 2nd Wizard tab can attach to it`, 'info', 6000);
        return conn;
      }
      try { conn.leaveShared(); } catch (_) {}
      if (_sharedHub) { try { _sharedHub.leave(); } catch (_) {} _sharedHub = null; }
      delete boardConnections[n];
      // Auto-share failed and we're falling through to a DIRECT connect → don't leave the stale
      // shared-slot marker sharedConnect just set, pointing at a now-direct slot.
      try { if (localStorage.getItem('wcbSharedSlot') === String(n)) localStorage.removeItem('wcbSharedSlot'); } catch (_) {}
    } finally {
      _autoShareClaimed = false;              // the _shared conn now exists → _hasSharedPort() covers it
    }
  }
  const conn = new BoardConnection(n);
  try {
    await conn.connect(port, usedPorts);
  } catch (e) {
    // Auto-recover the "refreshed the Wizard, NaviCore took over the port" case: if the
    // open failed AND another same-origin tab is leading the shared hub, this port is the
    // one that tab holds open — a direct open() here can NEVER succeed, so JOIN its shared
    // session as a follower instead of surfacing a confusing "failed to open" error. Gated
    // on an open-type failure + a live shared leader, so a genuinely-absent/other-app port
    // still errors normally (and we don't blindly follow a DIFFERENT port — see auto-share).
    const msg = (e && e.message) || '';
    // Decide whether joining the leader's share can only attach us to the RIGHT board.
    // Two safe signals (either suffices):
    //   (a) exactly ONE granted port  → the port that just failed IS unambiguously the one
    //       the leading tab holds, so the share is that board.
    //   (b) THIS slot was the shared port in a prior session of this tab (persisted across
    //       the refresh that handed leadership to the other tab) → the busy port is the same
    //       board by identity, even with many ports granted. This is the common real case:
    //       Greg shares W1, refreshes, NaviCore takes over W1, he reconnects W1.
    // Without one of these we can't tell whether the port failed because the sharing tab
    // holds it or for an unrelated reason (e.g. it's open in the Arduino IDE), so we don't
    // guess — the explicit "Share port" button stays the manual recovery. A LIVE shared
    // leader is required in all cases, so a stale persisted slot alone can never misfire.
    let onlyGrantedPort = false;
    try { onlyGrantedPort = (await navigator.serial.getPorts()).length === 1; } catch (_) {}
    let wasSharedHere = false;
    try { wasSharedHere = localStorage.getItem('wcbSharedSlot') === String(n); } catch (_) {}
    if (/open|already|access|busy|in use/i.test(msg) && (onlyGrantedPort || wasSharedHere) && await _anotherTabLeadsShare()) {
      const shared = await sharedConnect(n, port);
      // wasSharedHere is a slot NUMBER, not a port identity: with 2+ granted ports it can't tell
      // whether the leader holds the SAME board whose port just failed. As a follower we ride the
      // LEADER's port, so verify it matches the port the user picked before trusting the join —
      // hub._leaderPortInfo is the leader's getInfo(), announced via its 'state'. On a definite
      // mismatch, roll the join back and surface the real open error instead of silently binding
      // this slot to a DIFFERENT board. (onlyGrantedPort is exact → skip; two identical-model
      // boards share VID/PID, so this stays best-effort in that case.)
      if (!onlyGrantedPort) {
        const jhub = shared && shared._hub;
        let want = null; try { want = port && port.getInfo ? port.getInfo() : null; } catch (_) {}
        // Wait for the leader's 'state' broadcast — it sets _leaderPortOpen AND overwrites
        // _leaderPortInfo with the LEADER's port. Before it lands, _leaderPortInfo still holds
        // OUR just-adopted port (serial-hub.js adoptPort), which would false-match. If it never
        // arrives (~600ms), proceed best-effort rather than block the user.
        for (let i = 0; i < 24 && jhub && !jhub._leaderPortOpen; i++) await new Promise(r => setTimeout(r, 25));
        const got = (jhub && jhub._leaderPortOpen) ? jhub._leaderPortInfo : null;
        if (want && got && want.usbVendorId != null && got.usbVendorId != null &&
            (want.usbVendorId !== got.usbVendorId || want.usbProductId !== got.usbProductId)) {
          try { shared.leaveShared(); } catch (_) {}
          if (_sharedHub) { try { _sharedHub.leave(); } catch (_) {} _sharedHub = null; }
          delete boardConnections[n];
          updateConnectionUI(n, false);
          showToast('That port is a different board than the shared session holds — not joining.', 'warning', 8000);
          throw e;
        }
      }
      showToast('That port is shared by another tab — joining the shared session.', 'info', 7000);
      return shared;
    }
    throw e;
  }
  boardConnections[n] = conn;
  return conn;
}

// Connect a board slot through the shared hub. requestPort() is called FIRST,
// straight from the Connect click, so it still has the user activation the picker
// needs. If this tab becomes the leader the hub opens the picked port; if a
// follower (another tab already owns it), the picked port is ignored — cancelling
// the picker is the right move for a follower.
async function sharedConnect(n, existingPort = null) {
  // The shared hub owns exactly ONE port and can't switch it in place: once asked
  // to move to a new port it gets stuck following the dead/old one ("no tab has
  // opened the port yet") and a MgmtRelay's card is left orphaned. Since it's a
  // singleton that's never rebuilt, retrying just reuses the broken hub. So on
  // EVERY shared connect, fully tear down any prior share and REBUILD the hub from
  // scratch. This block is synchronous (no await) so it runs BEFORE requestPort
  // while the Connect click's user activation is still valid for the port picker.
  for (const [k, c] of Object.entries(boardConnections)) {
    if (!c?._shared) continue;
    // Clear a shared MgmtRelay's managed remote boards BEFORE leaveShared(), so the
    // best-effort RTERM,STOP can still forward through the still-live hub and so
    // remoteRelayForBoard / the ETM listener / the disabled per-board UI don't orphan
    // onto a slot we're about to delete (mirrors boardDisconnect's teardown order).
    if (_relaySlots.has(+k)) clearRemoteBoardsForRelay(+k);
    try { c.leaveShared(); } catch (_) {}
    if (_relaySlots.has(+k)) {                     // a shared MgmtRelay → drop its card + slot too
      _relaySlots.delete(+k); delete _relayNodes[+k]; _relayRouteAllBusy.delete(+k);
      document.getElementById(`relay-card-${k}`)?.remove();
    }
    delete boardConnections[k];
    updateConnectionUI(+k, false);
  }
  if (_sharedHub) { try { _sharedHub.leave(); } catch (_) {} _sharedHub = null; }
  reconcileBoardGrid();

  const hub = getSharedHub();                       // fresh hub for the new port
  try {
    if (existingPort) await hub.adoptPort(existingPort);   // auto-share: reuse the already-granted port (no picker)
    else              await hub.requestPort();             // explicit "Share" button: pick a port now
  } catch (_) { /* follower / cancelled — fine */ }
  if (boardConnections[n]?.isConnected?.()) await boardDisconnect(n);
  const conn = new BoardConnection(n);
  conn.connectShared(hub);
  boardConnections[n] = conn;
  delete remoteRelayForBoard[n];
  // Remember which slot is the shared port. Survives a refresh (localStorage), so when the
  // Wizard reloads and the OTHER tab has taken over the port, a direct reconnect of THIS
  // same slot can safely auto-join the leader's share — the busy port is unambiguously the
  // same board even with many ports granted. See establishConnection's open-failure branch.
  try { localStorage.setItem('wcbSharedSlot', String(n)); } catch (_) {}
  return conn;
}

// Connect-modal action: share this slot's port across tabs.
async function modalSharedConnect() {
  const n = _connectModalSlot;
  document.getElementById('connect-modal').classList.remove('open');
  _connectModalSlot = null;
  if (n === null) return;
  _detecting[n] = false;
  const btn = document.getElementById(`b${n}-btn-connect`);
  if (btn) { btn.textContent = 'Sharing…'; btn.disabled = true; }
  try {
    await sharedConnect(n);
    const hub = getSharedHub();
    // Leader election + the port actually opening settle a beat after join(). Wait
    // (bounded) for the shared port to open, THEN reflect the connected state and
    // pull — so the card doesn't flash/stick on "Not Connected". The hub's 'state'
    // handler also drives the card reactively as a backstop.
    for (let i = 0; i < 40 && !hub.portOpen; i++) await new Promise(r => setTimeout(r, 100));
    updateConnectionUI(n, hub.portOpen);
    if (hub.portOpen) {
      showToast(`WCB ${n} shared (this tab is ${hub.role})`, 'success');
      boardPull(n);
    } else {
      // No tab ever opened the port — the user cancelled the picker, or the leader has none.
      // Do NOT leave a dead _shared connection installed for this slot: it reports
      // isConnected() from hub.portOpen (false), so the card looks disconnected while every send
      // silently goes nowhere, and _hasSharedPort() still counts this slot as the shared one and
      // refuses a later direct connect. Tear it down and leave the slot genuinely unconnected.
      showToast(`WCB ${n}: shared — no tab has opened the port yet`, 'warning', 6000);
      await _dropFailedShare(n);
    }
  } catch (e) {
    showToast(`Share failed: ${e.message}`, 'error');
    await _dropFailedShare(n);
  } finally {
    if (btn) btn.disabled = false;
  }
}

// Take down a slot whose share never opened (or failed). Off the hub it joined: disconnect() alone left the
// connection's listeners on that hub, so a later 'state' from it redrew the card as connected for a connection that
// no longer existed. And no longer remembered as the shared slot (wcbSharedSlot), as boardDisconnect does.
async function _dropFailedShare(n) {
  const c = boardConnections[n];
  try {
    if (c?._shared) {
      const hub = c._hub;
      c.leaveShared();
      if (hub && _sharedHub === hub) _sharedHub = null;
    } else {
      await c?.disconnect?.();
    }
  } catch (_) {}
  try { if (localStorage.getItem('wcbSharedSlot') === String(n)) localStorage.removeItem('wcbSharedSlot'); } catch (_) {}
  delete boardConnections[n];
  updateConnectionUI(n, false);
}

function openConnectModal(n) {
  _connectModalSlot = n;
  // Title reflects whether auto-detect is already running
  document.getElementById('connect-modal-title').textContent =
    _detecting[n] ? `WCB ${n}: Auto-Detecting…` : `Connect WCB ${n}`;

  // Populate remote relay options — boards already connected via USB that can relay
  const remoteSection = document.getElementById('connect-modal-remote-section');
  const relays = Object.entries(boardConnections)
    .filter(([k, c]) => parseInt(k) !== n && c?.isConnected())
    .map(([k]) => parseInt(k));

  let _remoteHtml = '';
  if (relays.length > 0) {
    _remoteHtml =
      `<div class="modal-divider-label">or connect wirelessly</div>` +
      relays.map(r =>
        `<button class="modal-option" onclick="modalRemoteConnect(${r})">
          <span class="modal-option-icon">📡</span>
          <div class="modal-option-text">
            <div class="modal-option-title">Remote via WCB ${r}</div>
            <div class="modal-option-desc">Pull and push config wirelessly using WCB ${r} as relay over ESP-NOW.</div>
          </div>
        </button>`
      ).join('');
  }
  // Always offer the cross-tab shared-port option (coexist with the NaviCore tab).
  _remoteHtml +=
    `<div class="modal-divider-label">or share a port across tabs</div>
    <button class="modal-option" onclick="modalSharedConnect()">
      <span class="modal-option-icon">🔗</span>
      <div class="modal-option-text">
        <div class="modal-option-title">Share port across tabs</div>
        <div class="modal-option-desc">Coexist with the NaviCore tab (or a 2nd Wizard tab) on ONE USB board — the first tab picks the port, the rest follow. Your first connected board already shares automatically; use this to share a specific board instead. Flashing borrows the port and re-shares. Same-origin only.</div>
      </div>
    </button>`;
  remoteSection.innerHTML = _remoteHtml;
  remoteSection.style.display = 'flex';

  document.getElementById('connect-modal').classList.add('open');
}

function closeConnectModal(event) {
  if (event && event.target !== document.getElementById('connect-modal')) return;
  // Cancel any in-progress auto-detect
  const n = _connectModalSlot ?? _detectingInModal;
  if (n !== null) { _detecting[n] = false; wizPortStopDetect(n); }
  _detectingInModal = null;
  _connectModalSlot = null;
  // Reset modal back to options view for next open
  const opts = document.getElementById('connect-modal-options');
  const det  = document.getElementById('connect-modal-detecting');
  if (opts) opts.style.display = '';
  if (det)  det.style.display  = 'none';
  document.getElementById('connect-modal').classList.remove('open');
}

function modalAutoDetect() {
  const n = _connectModalSlot;
  if (n === null) return;
  _connectModalSlot = null;
  _detecting[n] = false;
  // Switch modal to the detecting view — keep modal open as the status UI
  _detectingInModal = n;
  document.getElementById('connect-modal-options').style.display  = 'none';
  document.getElementById('connect-modal-detecting').style.display = '';
  document.getElementById('connect-modal-title').textContent = `Detecting WCB ${n}…`;
  document.getElementById('connect-modal-cancel-btn').textContent = 'Cancel';
  wizPortDetect(n);
}

async function modalManualSelect() {
  const n = _connectModalSlot;
  document.getElementById('connect-modal').classList.remove('open');
  _connectModalSlot = null;
  if (n === null) return;
  _detecting[n] = false;
  // Open the browser's native WebSerial picker — shows real COM port names
  try {
    // Unfiltered picker — show ALL serial ports so every board (WCB bridge chips,
    // S3-native USB, older boards with other USB-serial chips) is selectable.
    const port = await navigator.serial.requestPort();
    if (port) await _modalDoConnect(n, port);
  } catch (e) {
    if (e?.name !== 'NotFoundError') showToast(`Connect failed: ${e.message}`, 'error');
  }
}

async function modalAuthorize() {
  const n = _connectModalSlot;
  document.getElementById('connect-modal').classList.remove('open');
  _connectModalSlot = null;
  if (n === null) return;
  _detecting[n] = false;
  try {
    // Unfiltered picker — show ALL serial ports so every board (WCB bridge chips,
    // S3-native USB, older boards with other USB-serial chips) is selectable.
    const port = await navigator.serial.requestPort();
    if (port) await _modalDoConnect(n, port);
  } catch (e) {
    if (e?.name !== 'NotFoundError') showToast(`Connect failed: ${e.message}`, 'error');
  }
}

// Shared helper: connect to a port chosen via the modal (manual / authorize paths)
async function _modalDoConnect(n, port) {
  const btn = document.getElementById(`b${n}-btn-connect`);
  if (btn) { btn.textContent = 'Connecting…'; btn.disabled = true; }
  try {
    const usedPorts = new Set(
      Object.entries(boardConnections)
        .filter(([k, c]) => parseInt(k) !== n && c?.isConnected() && c.port)
        .map(([, c]) => c.port)
    );
    if (boardConnections[n]?.isConnected()) await boardDisconnect(n);
    const conn = await establishConnection(n, port, usedPorts);
    delete remoteRelayForBoard[n];
    updateConnectionUI(n, true);
    showToast(`WCB ${n} connected — pulling config…`, 'success');
    setTimeout(() => boardPull(n), 3000);
  } catch (e) {
    if (btn) { btn.textContent = 'Connect'; btn.disabled = false; }
    showToast(`Connect failed: ${e.message}`, 'error');
  }
}

function modalRemoteConnect(relayN) {
  const n = _connectModalSlot;
  document.getElementById('connect-modal').classList.remove('open');
  _connectModalSlot = null;
  if (n === null) return;
  _detecting[n] = false;
  setRemoteConnected(n, relayN);
  remoteBoardPull(relayN, n);
}

function setRemoteConnected(n, relayN) {
  remoteRelayForBoard[n] = relayN;
  const label = document.getElementById(`b${n}-conn-label`);
  if (label) label.textContent = `Remote via WCB ${relayN}`;
  const connBtn     = document.getElementById(`b${n}-btn-connect`);
  const pullBtn     = document.getElementById(`b${n}-btn-pull`);
  const goBtn       = document.getElementById(`b${n}-btn-go`);
  const eraseBtn    = document.getElementById(`b${n}-btn-erase`);
  const identifyBtn = document.getElementById(`b${n}-btn-identify`);
  const etmCharBtn  = document.getElementById(`b${n}-btn-etm-char`);
  const statsBtn    = document.getElementById(`b${n}-btn-stats`);
  if (connBtn)     { connBtn.textContent = 'Disconnect'; connBtn.classList.remove('btn-detecting', 'btn-primary'); connBtn.classList.add('btn-danger'); }
  if (pullBtn)     { pullBtn.disabled = false; pullBtn.textContent = 'Pull Config'; }
  if (goBtn)       { goBtn.disabled = false; }  // Go now delegates to boardGoRemote for remote boards
  // Dim ETM/Stats/Factory Reset — keep clickable so title tooltip shows on hover
  if (etmCharBtn) {
    etmCharBtn.disabled = false;
    etmCharBtn.style.opacity = '';
    etmCharBtn.style.cursor  = '';
    etmCharBtn.title = 'Run ETM characterization via wireless relay (~15 seconds)';
  }
  if (statsBtn) {
    statsBtn.disabled = false;
    statsBtn.style.opacity = '';
    statsBtn.style.cursor  = '';
    statsBtn.title = 'View ESP-NOW stats via wireless relay';
  }
  // Dim the Factory Reset button but keep it clickable so the user gets a toast explanation
  if (eraseBtn) {
    eraseBtn.disabled      = false;   // must explicitly enable — button starts as disabled in HTML
    eraseBtn.style.opacity = '0.45';
    eraseBtn.style.cursor  = 'not-allowed';
    eraseBtn.title = 'Connect via USB to factory reset — not available over wireless relay';
  }
  if (identifyBtn) identifyBtn.disabled = false; // identify works via MGMT channel
  // Disable flash/update/factory modes — remote boards can only be configured via relay
  ['flash', 'update', 'factory'].forEach(mode => {
    const radio = document.querySelector(`input[name="b${n}-mode"][value="${mode}"]`);
    if (radio) radio.disabled = true;
  });
  const configRadio = document.querySelector(`input[name="b${n}-mode"][value="configure"]`);
  if (configRadio) configRadio.checked = true;
  // Dim the Update FW button (but keep it clickable so the user gets a toast explanation)
  const updateFwBtn = document.getElementById(`b${n}-btn-update-fw`);
  if (updateFwBtn) {
    updateFwBtn.style.opacity = '0.45';
    updateFwBtn.style.cursor  = 'not-allowed';
    updateFwBtn.title = 'Connect via USB to update firmware — not available over wireless relay';
  }
  updateBoardStatusBadge(n, 'remote');
  updateHCRStatusBtn(n);               // disabled through a relay, with a tooltip saying so
  ensureTerminalPane(relayN);          // relay's own pane (its [TERM] demux + [MGMT] replies)
  ensureTerminalPane(n);               // the TARGET board gets its own pane for [TERM:n] output
  updateTerminalPaneDot(n, true);
  updateSequencePlayButtons(n);        // enable UPDATE/TEST buttons for remote boards
  updateVariableButtons(n);            // enable SAVE/UPDATE buttons for remote boards
  installEtmListener(relayN);         // track live/offline state via relay's ETM output
  // Start the remote-terminal stream NOW, independent of the config pull. The pull can time out
  // (or a MgmtRelay may never answer ?MGMT,PULL), and the ETM-online path never fires for a relay
  // that emits no ETM heartbeats — so without this the target board would have no usable terminal.
  // RTERM,START is idempotent, so the pull-success path re-issuing it is harmless.
  startRemoteTermSession(relayN, n);
}

// When a relay board goes offline, disconnect every remote board that relied on it.
function clearRemoteBoardsForRelay(relayN) {
  Object.keys(remoteRelayForBoard)
    .map(Number)
    .filter(n => remoteRelayForBoard[n] === relayN)
    .forEach(n => {
      termLog(relayN, `[Remote] WCB${n} disconnected — relay WCB${relayN} went offline`, 'sys');
      clearRemoteConnected(n);
    });
}

function clearRemoteConnected(n) {
  const relayN = remoteRelayForBoard[n];
  _rtermKeepAliveStop(n);              // no more re-arms for a board that is no longer managed
  // Best-effort: tell the target board to stop forwarding terminal output
  if (relayN) stopRemoteTermSession(relayN, n);
  delete remoteRelayForBoard[n];
  // Re-enable flash/update/factory mode radios that setRemoteConnected disabled
  ['flash', 'update', 'factory'].forEach(mode => {
    const radio = document.querySelector(`input[name="b${n}-mode"][value="${mode}"]`);
    if (radio) radio.disabled = false;
  });
  // Restore the Update FW button to its normal clickable state
  const updateFwBtn = document.getElementById(`b${n}-btn-update-fw`);
  if (updateFwBtn) {
    updateFwBtn.style.opacity = '';
    updateFwBtn.style.cursor  = '';
    updateFwBtn.title = 'A newer firmware version is available';
  }
  // Restore ETM/Stats/Factory Reset dim styles (updateConnectionUI handles disabled state)
  const etmCharBtnR = document.getElementById(`b${n}-btn-etm-char`);
  if (etmCharBtnR) { etmCharBtnR.style.opacity = ''; etmCharBtnR.style.cursor = ''; etmCharBtnR.title = ''; }
  const statsBtnR = document.getElementById(`b${n}-btn-stats`);
  if (statsBtnR)   { statsBtnR.style.opacity   = ''; statsBtnR.style.cursor   = ''; statsBtnR.title   = ''; }
  const eraseBtn = document.getElementById(`b${n}-btn-erase`);
  if (eraseBtn) {
    eraseBtn.style.opacity = '';
    eraseBtn.style.cursor  = '';
    eraseBtn.title = 'Erase all settings and reboot — optionally re-flash firmware';
  }
  // Remove the ETM listener from the relay if no other boards still use it
  if (relayN && !Object.values(remoteRelayForBoard).includes(relayN)) {
    removeEtmListener(relayN);
  }
  updateConnectionUI(n, false);        // resets buttons and badge to disconnected state
}

// ─── Remote Terminal Session Management ───────────────────────────
// Starts a remote terminal session on board targetN by sending ?RTERM,START,<relayN>
// via MGMT. Sent 3× (matching the config-req retry count): the arming rides a single
// FRAG forward with NO relay-side retry, so one dropped ESP-NOW packet leaves the
// target receiving commands but never mirroring its output back — a silent, deaf
// terminal. RTERM,START is idempotent, so repeating it is harmless.
async function startRemoteTermSession(relayN, targetN) {
  const relayConn = boardConnections[relayN];
  if (!relayConn?.isConnected()) return;
  try {
    await sendMgmtReliable(relayConn, _rtermStartCmd(relayN, targetN), null, 3, 250);   // 3× for reliable arming — see note above
    termLog(relayN, `[Remote] WCB${targetN} remote terminal started`, 'sys');
    _rtermKeepAliveArm(relayN, targetN);   // the next re-arm, RTERM_KEEPALIVE_MS after this one
  } catch (_) {}
}

// ?RTERM,START,<relay> for targetN as the relay forwards it: a one-chunk MGMT FRAG with a fresh session id.
function _rtermStartCmd(relayN, targetN) {
  const sessionId  = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
  const wcbNum     = boardConfigs[targetN]?.wcbNumber || targetN;
  const relayWcb   = boardConfigs[relayN]?.wcbNumber  || relayN;   // firmware forwards to this WCB NUMBER, not the slot
  const relayFc    = _relayFuncChar(relayN);
  const targetFc   = _liveFuncChar(targetN);
  return `${relayFc}MGMT,FRAG,${wcbNum},${sessionId},0,1,${targetFc}RTERM,START,${relayWcb}`;
}

// ─── Remote-terminal keep-alive ───────────────────────────────────
// The firmware ends a remote-terminal session nobody re-armed for 30 s (WCBSerial::expireIfIdle, RTERM_IDLE_MS), so a
// page that went away without ?RTERM,STOP no longer leaves its boards mirroring every line over the mesh. While a board
// stays managed through a relay, the page re-sends its ?RTERM,START,<relay> RTERM_KEEPALIVE_MS after the last one any
// path sent (setRemoteConnected, a pull that landed, an ETM came-ONLINE edge, relayRouteAll, the post-OTA replay - all
// through startRemoteTermSession, which re-schedules it): two chances inside the 30 s, and a session that did lapse is
// started again by the next one. One copy, not the arming's three: a one-chunk FRAG reaches the target as an ETM
// unicast, so every copy runs (and re-announces), and a board must see no more than 6 starts in any minute (the HIL
// bound, s35_intellex_wifi.py RATE_BOUND) - 12 s apart is at most 6. Quiet: no relay-pane line, and the target's own
// "[RTERM] Session started" echo of a keep-alive is kept out of its pane (_rtermKeepAliveEcho). While the relay is
// mid-push or either board is in an OTA the re-arm waits, checking every second: a line on the relay's USB then could
// pass for a command's acknowledgement, or cut into the OTA stream. It stops when the board is un-managed
// (clearRemoteConnected) and when its relay is no longer connected.
const RTERM_KEEPALIVE_MS      = 12000;
const RTERM_KEEPALIVE_WAIT_MS = 1000;
const _rtermKeepAlive = {};   // target slot -> { relay, timer, sentAt }

function _rtermKeepAliveArm(relayN, targetN) {
  const prev = _rtermKeepAlive[targetN];
  if (prev?.timer) clearTimeout(prev.timer);
  delete _rtermKeepAlive[targetN];
  if (remoteRelayForBoard[targetN] !== relayN) return;   // only a board this relay manages is kept alive
  const k = { relay: relayN, timer: null, sentAt: prev?.sentAt ?? 0 };
  k.timer = setTimeout(() => _rtermKeepAliveTick(targetN, k), RTERM_KEEPALIVE_MS);
  _rtermKeepAlive[targetN] = k;
}

function _rtermKeepAliveStop(targetN) {
  const k = _rtermKeepAlive[targetN];
  if (k?.timer) clearTimeout(k.timer);
  delete _rtermKeepAlive[targetN];
}

async function _rtermKeepAliveTick(targetN, k) {
  if (_rtermKeepAlive[targetN] !== k) return;            // re-armed or stopped meanwhile
  k.timer = null;
  const relayN    = k.relay;
  const relayConn = boardConnections[relayN];
  if (remoteRelayForBoard[targetN] !== relayN || !relayConn?.isConnected()) { delete _rtermKeepAlive[targetN]; return; }
  if (_pushingBoards.has(relayN) || _otaInProgress.has(relayN) || _otaInProgress.has(targetN)) {
    k.timer = setTimeout(() => _rtermKeepAliveTick(targetN, k), RTERM_KEEPALIVE_WAIT_MS);
    return;
  }
  try {
    k.sentAt = Date.now();
    await relayConn.send(_rtermStartCmd(relayN, targetN) + '\r');
  } catch (_) {}
  if (_rtermKeepAlive[targetN] === k) k.timer = setTimeout(() => _rtermKeepAliveTick(targetN, k), RTERM_KEEPALIVE_MS);
}

// True for the "[RTERM] Session started" line a keep-alive just made board `slot` print (within 5 s of the send), once
// per send: the line is left out of the pane. Any other start's announcement (the arming, a re-arm after a reboot) shows.
function _rtermKeepAliveEcho(slot, text) {
  const k = _rtermKeepAlive[slot];
  if (_termVerbose || !k?.sentAt || !/^\[RTERM\] Session started\b/.test(text)) return false;
  const mine = Date.now() - k.sentAt < 5000;
  k.sentAt = 0;
  return mine;
}

// Stops the remote terminal session on board targetN.
async function stopRemoteTermSession(relayN, targetN) {
  const relayConn = boardConnections[relayN];
  if (!relayConn?.isConnected()) return;
  try {
    const sessionId  = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
    const stopRelayFc  = _relayFuncChar(relayN);
    const stopTargetFc = _liveFuncChar(targetN);
    const stopWCBNum   = boardConfigs[targetN]?.wcbNumber || targetN;
    const rtermStopCmd = `${stopRelayFc}MGMT,FRAG,${stopWCBNum},${sessionId},0,1,${stopTargetFc}RTERM,STOP`;
    await sendMgmtReliable(relayConn, rtermStopCmd, null);
  } catch (_) {}
}

// ─── General Settings Conflict Modal ──────────────────────────────
function showGeneralMismatchModal(baselineBoard, baselineFields, newBoard, newFields, mismatches) {
  const srcLabel = typeof baselineBoard === 'number' ? `WCB ${baselineBoard}` : 'loaded file';
  const newLabel = `WCB ${newBoard}`;

  document.getElementById('general-conflict-body').innerHTML = `
    <p style="margin-bottom:12px;font-size:12px;color:var(--text2)">
      <strong style="color:var(--yellow)">${newLabel}</strong> reports different network settings
      than <strong style="color:var(--text)">${srcLabel}</strong>.
      These must match across all boards — choose which values to keep:
    </p>
    <table class="serial-table">
      <thead><tr>
        <th>Field</th>
        <th>${srcLabel} <span style="color:var(--text3);font-weight:400">(current)</span></th>
        <th>${newLabel} <span style="color:var(--text3);font-weight:400">(incoming)</span></th>
      </tr></thead>
      <tbody>${mismatches.map(m => `<tr>
        <td style="color:var(--text2)">${m.label}</td>
        <td style="color:var(--yellow);font-family:var(--mono);font-size:12px">${escHtml(String(m.aVal))}</td>
        <td style="color:var(--accent);font-family:var(--mono);font-size:12px">${escHtml(String(m.bVal))}</td>
      </tr>`).join('')}</tbody>
    </table>`;

  // Clone buttons to clear any stale listeners from previous invocations
  ['general-conflict-keep', 'general-conflict-use'].forEach(id => {
    const old = document.getElementById(id);
    const fresh = old.cloneNode(true);
    old.parentNode.replaceChild(fresh, old);
  });

  document.getElementById('general-conflict-keep').textContent = `Keep ${srcLabel} values`;
  document.getElementById('general-conflict-keep').addEventListener('click', () => {
    // Write the correct (baseline) values into the mismatching board's config so
    // the diff engine sees a real difference and the Push Config button goes amber.
    if (boardConfigs[newBoard]) {
      applyGeneralFieldsToBoardConfig(newBoard, baselineFields);
      updateBoardStatusBadge(newBoard, 'unsaved');
    }
    document.getElementById('general-conflict-modal').classList.remove('open');
    showToast(`Kept ${srcLabel} general settings — push to WCB${newBoard} to apply`, 'info');
  });

  document.getElementById('general-conflict-use').textContent = `Use ${newLabel} values`;
  document.getElementById('general-conflict-use').addEventListener('click', () => {
    generalBaseline = { sourceBoard: newBoard, fields: newFields };
    const set    = (id, val) => { const el = document.getElementById(id); if (el) el.value   = val; };
    const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = val; };
    set('g-password',  newFields.espnowPassword);
    set('g-mac2',      newFields.macOctet2);
    set('g-mac3',      newFields.macOctet3);
    set('g-meshch',    newFields.meshChannel);
    set('g-region',    newFields.region);
    set('g-chsync',    newFields.chanSync ? 'on' : 'off');
    set('g-delimiter', newFields.delimiter);
    set('g-funcchar',  newFields.funcChar);
    set('g-cmdchar',   newFields.cmdChar);
    setChk('g-etm-enabled', newFields.etmEnabled);
    setChk('g-etm-chksm',   newFields.etmChecksum);
    set('g-etm-timeout', newFields.etmTimeout);
    set('g-etm-hb',      newFields.etmHb);
    set('g-etm-miss',    newFields.etmMiss);
    set('g-etm-boot',    newFields.etmBoot);
    set('g-etm-count',   newFields.etmCount);
    set('g-etm-delay',   newFields.etmDelay);
    // The quantity as syncGeneralFromConfig shows one: an option above the collapsed range needs the full list first.
    const wcbqSel = document.getElementById('g-wcbq');
    if (wcbqSel && newFields.wcbQuantity > WCB_SHOW_COLLAPSED) {
      populateWCBDropdown(wcbqSel, Math.max(newFields.wcbQuantity, WCB_MAX), newFields.wcbQuantity, true);
    }
    set('g-wcbq', newFields.wcbQuantity);
    onWCBQuantityChange();
    onGeneralPasswordChange();
    onGeneralMacChange();
    onRegionChange();
    onMeshChannelChange();
    onChanSyncChange();
    onGeneralCmdCharChange();
    onETMToggle();
    onETMChecksumToggle();
    onGeneralETMChange();
    // NaviCore is one of the fields this modal DIFFS and DISPLAYS (GENERAL_FIELD_LABELS
    // ends with navicoreEnabled/navicoreId), but nothing above applied it — so a user who
    // read a NaviCore row and clicked "Use <new> values" got every other field applied and
    // that one silently ignored, and re-pulling the board re-opened the identical modal
    // forever. Apply it here, BEFORE updateGeneralBaseline() runs at the tail of the
    // handlers above/below, so the new baseline is re-derived from the updated values.
    // controller must be re-derived too: refreshControllerUI/updateRemoteSectionsUI render
    // from systemConfig.general.controller, and a stale 'navicore' would make the next
    // _applyControllerToBoards() set specialPeer=true on every board and undo this.
    systemConfig.general.specialPeer   = newFields.navicoreEnabled;
    systemConfig.general.specialPeerId = newFields.navicoreId;
    for (const n in boardConfigs) {
      if (boardConfigs[n].type === 'client') continue;   // clients don't carry the special peer
      boardConfigs[n].specialPeer   = newFields.navicoreEnabled;
      boardConfigs[n].specialPeerId = newFields.navicoreId;
    }
    deriveControllerFromBoards();   // re-derive 'navicore' | 'kyber' | 'none'
    refreshControllerUI();          // chip state + g-navicore-detail + g-navicore-id
    refreshAllNavicoreStatus();     // per-board section visibility + status text
    // The handlers above re-derived the baseline before the NaviCore fields were applied, so it still held the old
    // controller and the next pull of newBoard opened this modal again. Re-derive it now that every field is in.
    updateGeneralBaseline();
    // Amber Push Config on every board except newBoard — their boards still have
    // the old values and need a push. newBoard is already in sync (its board has
    // the new values and its baseline was set from the same pulled config).
    for (const n in boardConfigs) {
      if (parseInt(n) !== newBoard) updateBoardStatusBadge(parseInt(n), 'unsaved');
    }
    document.getElementById('general-conflict-modal').classList.remove('open');
    showToast(`General settings updated to match ${newLabel}`, 'success');
  });

  document.getElementById('general-conflict-modal').classList.add('open');
}

function closeGeneralConflictModal(event) {
  if (event && event.target !== document.getElementById('general-conflict-modal')) return;
  document.getElementById('general-conflict-modal').classList.remove('open');
}

// Single entry point:
//   Not connected, not detecting → open modal AND start auto-detect simultaneously
//   Detecting (clicked again)    → open modal (continue / switch to manual / cancel)
//   Connected                    → disconnect
function boardConnect(n) {
  if (boardConnections[n]?.isConnected()) { boardDisconnect(n); return; }
  if (remoteRelayForBoard[n]) { clearRemoteConnected(n); return; }
  openConnectModal(n);
}

async function boardConnectCancel(n) {
  await wizPortStopDetect(n);
  const strip = document.getElementById(`b${n}-connect-strip`);
  if (strip) strip.style.display = 'none';
}

async function boardDisconnect(n) {
  const btn = document.getElementById(`b${n}-btn-connect`);
  if (btn) { btn.textContent = 'Disconnecting…'; btn.disabled = true; }
  clearRemoteBoardsForRelay(n);              // drop remote boards that relay through this one
  const _c = boardConnections[n];
  try {
    if (_c?._shared) _c.leaveShared();       // shared mode: detach from the hub (other tabs keep the port)
    else await _c?.disconnect();
  } catch (_) {}
  // Any deliberate disconnect of THIS slot clears the remembered shared slot when it points here —
  // whether the slot was truly shared or a stale marker was left on a now-direct slot (e.g. a
  // failed auto-share). A refresh does NOT hit this path, so the failover-reconnect flow still
  // finds the slot when the OTHER tab has legitimately taken over the port.
  try { if (localStorage.getItem('wcbSharedSlot') === String(n)) localStorage.removeItem('wcbSharedSlot'); } catch (_) {}
  delete boardConnections[n];
  delete remoteRelayForBoard[n];
  if (_relaySlots.has(n)) {                   // a MgmtRelay: drop its flag + dedicated card so the
    _relaySlots.delete(n);                    // slot is freed and a real board of that number can show
    delete _relayNodes[n];
    document.getElementById(`relay-card-${n}`)?.remove();
    reconcileBoardGrid();
  }
  updateConnectionUI(n, false);
  if (btn) btn.disabled = false;
}

// ─── Port Picker Modal ────────────────────────────────────────
let _portPickerPorts        = [];
let _portPickerResolve      = null;
let _portPickerStopMonitors = null; // async fn that cancels all open port readers

const PORT_VENDOR_NAMES = {
  0x10C4: 'Silicon Labs CP2102',
  0x1A86: 'QinHeng CH340',
  0x0403: 'FTDI FT232R',
};

function portVendorLabel(info) {
  const name = PORT_VENDOR_NAMES[info?.usbVendorId];
  if (name) return name;
  if (info?.usbVendorId) {
    const vid = `0x${info.usbVendorId.toString(16).toUpperCase().padStart(4, '0')}`;
    const pid = info.usbProductId
      ? ` / PID 0x${info.usbProductId.toString(16).toUpperCase().padStart(4, '0')}`
      : '';
    return `USB-Serial VID ${vid}${pid}`;
  }
  return 'Serial Device';
}

// Module-level hooks so portPickerDetect() / portPickerCancelDetect() can
// reach into the active picker's closure.
let _portPickerDetectFn = null;
let _portPickerCancelDetectFn = null;

function portPickerDetect(index) { _portPickerDetectFn?.(index); }
function portPickerCancelDetect() { _portPickerCancelDetectFn?.(); }

async function showPortPickerModal(n, initialPorts, usedPorts, usedByBoard) {
  // Await the previous picker's cleanup BEFORE setting up new state.
  // If this is not awaited, the old _portPickerStopMonitors async continuation
  // runs after the new picker has set _portPickerDetectFn and nulls it out,
  // making every Detect button click a no-op.
  await _portPickerStopMonitors?.();

  return new Promise(resolve => {
    _portPickerPorts   = [...initialPorts];
    _portPickerResolve = resolve;

    document.getElementById('port-picker-title').textContent = `Select Port — WCB ${n}`;

    // ── One active detect job at a time ───────────────────────────
    // detectJob = { port, cancel, done } while a detect is running; null otherwise.
    let detectJob = null;

    async function stopDetect() {
      if (!detectJob) return;
      detectJob.cancel();
      await detectJob.done;
      detectJob = null;
    }

    // ── Render ────────────────────────────────────────────────────
    function renderBody() {
      const pts = _portPickerPorts;

      if (pts.length === 0) {
        document.getElementById('port-picker-body').innerHTML =
          `<p style="font-size:12px;color:var(--text2);margin:0 0 8px">
             No boards authorized yet — click <strong>+ Authorize…</strong> below
             to let the browser see your WCB.<br>
             <span style="font-size:11px;color:var(--text3)">
               You'll see a popup listing USB-serial devices (CP2102, CH340, FT232).
               Each board only needs to be authorized once per browser.
             </span>
           </p>`;
        return;
      }

      const items = pts.map((port, i) => {
        const info       = port.getInfo ? port.getInfo() : {};
        const chip       = portVendorLabel(info);
        const claimed    = usedPorts.has(port);
        const byBoard    = usedByBoard.get(port);
        const detecting  = detectJob?.port === port;

        let right;
        if (claimed) {
          right = `<span class="badge badge-yellow" style="font-size:10px;white-space:nowrap">WCB ${byBoard ?? '?'} in use</span>`;
        } else if (detecting) {
          right = `<span style="font-size:11px;color:var(--text2);margin-right:6px">⊙ Press reset…</span>
                   <button class="btn btn-ghost btn-sm" style="padding:2px 7px;font-size:11px"
                           onclick="event.stopPropagation();portPickerCancelDetect()">✕</button>`;
        } else {
          right = `<button class="btn btn-ghost btn-sm" style="padding:2px 7px;font-size:11px;margin-right:4px"
                           onclick="event.stopPropagation();portPickerDetect(${i})" title="Open this port and wait for a reset press">🔍 Detect</button>
                   <span class="port-picker-arrow">→</span>`;
        }

        return `<div class="port-picker-item${claimed ? ' port-picker-item--used' : ''}"
                     ${!claimed ? `onclick="portPickerSelect(${i})"` : ''}>
          <div class="port-picker-item-left">
            <span class="port-picker-num">Port ${i + 1}</span>
            <span class="port-picker-chip">${escHtml(chip)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:2px">${right}</div>
        </div>`;
      }).join('');

      const hint = `
        <p style="font-size:11px;color:var(--text3);margin:8px 0 0;line-height:1.6">
          <strong style="color:var(--text2)">Know which port?</strong> Click its row to select it directly.<br>
          <strong style="color:var(--text2)">Not sure?</strong> Click <strong>🔍 Detect</strong> on a row,
          then press the reset button on that board — it will auto-select when it reboots.
        </p>`;

      document.getElementById('port-picker-body').innerHTML =
        `<div class="port-picker-list">${items}</div>${hint}`;
    }

    // ── Per-port detect job ────────────────────────────────────────
    // Opens ONE port, deasserts DTR/RTS, drains briefly, then waits for the
    // ESP32 boot-log signature that means the user pressed the reset button.
    // Auto-selects on match.  Only one detect runs at a time so there is no
    // cross-port interference and no cascading power-sag resets.
    async function startDetect(index) {
      await stopDetect(); // cancel any previous job first

      const port = _portPickerPorts[index];
      if (!port || usedPorts.has(port)) return;

      let cancelled = false;
      let resolveDone;
      const donePromise = new Promise(r => { resolveDone = r; });

      detectJob = { port, cancel: () => { cancelled = true; }, done: donePromise };
      renderBody(); // show "⊙ Press reset…" on this row

      (async () => {
        let reader     = null;
        let openedByUs = false;
        let drainTimer = null;
        let timeoutTimer = null;
        try {
          try {
            await port.open({ baudRate: 115200 });
            openedByUs = true;
          } catch (e) {
            // On Windows a post-flash port can be stuck open — use it as-is.
            if (_isWindows) {
              const msg = e?.message ?? '';
              if ((msg.includes('already open') || msg.includes('already been opened'))
                  && port.readable && !port.readable.locked) {
                // fall through — don't close on exit
              } else { return; }
            } else { return; }
          }

          try { await port.setSignals({ dataTerminalReady: true }); } catch (_) {} // enable CDC data flow; see BoardConnection.connect() comment

          reader = port.readable.getReader();

          // Short drain: absorbs the DTR-triggered auto-reset from opening this
          // one port.  2 s is enough because only this board was opened.
          const DRAIN_MS = 2000;
          const BOOT_RE  = /rst:0x|ets Jun|ets Jul|configsip:|cpu_start:|ESP-ROM:|Brownout/;
          const dec = new TextDecoder();
          let buf = '';
          let settled = false;
          drainTimer   = setTimeout(() => { settled = true; },  DRAIN_MS);
          timeoutTimer = setTimeout(() => { cancelled = true; }, 20000); // 20 s to press reset

          while (!cancelled) {
            const { value, done } = await reader.read();
            if (done || cancelled) break;
            if (!settled) continue;
            if (value?.length > 0) {
              buf += dec.decode(value, { stream: true });
              if (buf.length > 256) buf = buf.slice(-256);
              if (BOOT_RE.test(buf)) {
                // Board rebooted — auto-select it and close the modal.
                clearTimeout(drainTimer);  drainTimer = null;
                clearTimeout(timeoutTimer); timeoutTimer = null;
                try { reader.releaseLock(); } catch (_) {}  reader = null;
                if (openedByUs) { try { await port.close(); } catch (_) {} }
                openedByUs = false;

                if (detectJob?.port === port) {
                  detectJob = null;
                  document.getElementById('port-picker-modal').classList.remove('open');
                  const r = _portPickerResolve; _portPickerResolve = null;
                  r?.(port);
                }
                return; // done — skip the finally cleanup for port (already closed)
              }
            }
          }
        } catch (_) { /* reader cancelled */ }
        finally {
          clearTimeout(drainTimer);
          clearTimeout(timeoutTimer);
          if (reader)     { try { reader.releaseLock(); } catch (_) {} }
          if (openedByUs) { try { await port.close();   } catch (_) {} }
          if (detectJob?.port === port) { detectJob = null; renderBody(); }
          resolveDone();
        }
      })();
    }

    _portPickerDetectFn       = startDetect;
    _portPickerCancelDetectFn = () => stopDetect().then(renderBody);

    _portPickerStopMonitors = async () => {
      await stopDetect();
      _portPickerDetectFn       = null;
      _portPickerCancelDetectFn = null;
      _portPickerStopMonitors   = null;
    };

    // ── "+ Authorize…" ────────────────────────────────────────────
    const oldBtn = document.getElementById('port-picker-new-btn');
    const newBtn = oldBtn.cloneNode(true);
    oldBtn.parentNode.replaceChild(newBtn, oldBtn);
    newBtn.textContent = '+ Authorize…';
    newBtn.addEventListener('click', async () => {
      try {
        await navigator.serial.requestPort();   // unfiltered — authorize any serial port
        _portPickerPorts = await navigator.serial.getPorts();
        renderBody();
      } catch { /* user cancelled */ }
    });

    // ── "Select by COM#…" ─────────────────────────────────────────
    const oldComBtn = document.getElementById('port-picker-com-btn');
    const newComBtn = oldComBtn.cloneNode(true);
    oldComBtn.parentNode.replaceChild(newComBtn, oldComBtn);
    newComBtn.addEventListener('click', async () => {
      try {
        const port = await navigator.serial.requestPort();
        if (port) {
          await _portPickerStopMonitors?.();
          document.getElementById('port-picker-modal').classList.remove('open');
          const r = _portPickerResolve; _portPickerResolve = null;
          r?.(port);
        }
      } catch { /* user cancelled */ }
    });

    renderBody();
    document.getElementById('port-picker-modal').classList.add('open');
  });
}

async function portPickerSelect(index) {
  await _portPickerStopMonitors?.(); // wait for all monitored ports to fully close
  document.getElementById('port-picker-modal').classList.remove('open');
  const r = _portPickerResolve; _portPickerResolve = null;
  r?.(_portPickerPorts[index] ?? null);
}

async function closePortPickerModal(event) {
  if (event && event.target !== document.getElementById('port-picker-modal')) return;
  await _portPickerStopMonitors?.(); // wait for all monitored ports to fully close
  document.getElementById('port-picker-modal').classList.remove('open');
  const r = _portPickerResolve; _portPickerResolve = null;
  r?.(null);
}

// ─── Manual connect (port picker) ─────────────────────────────────
async function boardManualConnect(n) {
  const btn = document.getElementById(`b${n}-btn-connect`);
  if (btn) { btn.textContent = 'Connecting…'; btn.disabled = true; }
  try {
    const usedPorts = new Set(
      Object.entries(boardConnections)
        .filter(([k, c]) => parseInt(k) !== n && c?.isConnected() && c.port)
        .map(([, c]) => c.port)
    );
    const usedByBoard = new Map(
      Object.entries(boardConnections)
        .filter(([k, c]) => parseInt(k) !== n && c?.isConnected() && c.port)
        .map(([k, c]) => [c.port, parseInt(k)])
    );

    // Always show the custom picker — even when no ports are yet authorized.
    // "Authorize…" inside the picker uses a filtered requestPort() (WCB chips
    // only) and resolves directly with the port, so there is never a second
    // native dialog and the flow always goes through our UI.
    const knownPorts  = await navigator.serial.getPorts();
    const pick        = await showPortPickerModal(n, knownPorts, usedPorts, usedByBoard);
    if (pick === null) {
      if (btn) btn.disabled = false;
      return; // user cancelled or dismissed
    }
    const selectedPort = pick; // always a SerialPort object at this point

    const conn = await establishConnection(n, selectedPort, usedPorts);
    delete remoteRelayForBoard[n];   // direct USB connection — not routed via relay
    updateConnectionUI(n, true);
    showToast(`Connected to WCB ${n} — pulling config…`, 'success');
    setTimeout(() => boardPull(n), 3000);
  } catch (e) {
    if (e.name !== 'NotFoundError') showToast(`Connection failed: ${e.message}`, 'error');
  }
  if (btn) btn.disabled = false; // text already set correctly by updateConnectionUI
}

// ─── Auto-detect: monitor ports for reset, connect the one that resets ─
async function boardAutoDetect(n) {
  const btn = document.getElementById(`b${n}-btn-connect`);

  function setDetecting(yes) {
    if (btn) {
      if (yes) {
        btn.textContent = '⊙ Detecting… (cancel)';
      } else if (!boardConnections[n]?.isConnected() && remoteRelayForBoard[n] === undefined) {
        btn.textContent = 'Connect'; // only reset if we didn't end up connected (direct or remote)
      }
      btn.classList.toggle('btn-detecting', yes);
      btn.disabled = false; // always keep clickable so user can cancel
    }
  }

  _detecting[n] = true;
  setDetecting(true);

  // ── Step 1: get all already-authorized ports ──────────────────
  let knownPorts = await navigator.serial.getPorts();
  const firstTime = knownPorts.length === 0;

  if (firstTime) {
    showToast('No paired boards — select your WCB boards in the picker to authorize them.', 'info', 7000);
    try {
      await navigator.serial.requestPort();   // unfiltered — show every serial port
      knownPorts = await navigator.serial.getPorts();
    } catch {
      _detecting[n] = false; setDetecting(false); return;
    }
  }

  if (!_detecting[n]) { setDetecting(false); return; } // cancelled during picker

  // Filter to WCB-type ports not already in use
  const usedPorts = new Set(
    Object.values(boardConnections).filter(c => c?.isConnected() && c.port).map(c => c.port)
  );
  // No USB-vendor filter — any authorized port not already in use is eligible, so a
  // board whose USB-serial chip isn't a known WCB bridge (e.g. some V1 boards, or an
  // S3-native board) auto-connects too. NOTE: a continuously-streaming authorized board
  // can win the reset-monitor race below; press reset on the board you actually want.
  const available = knownPorts.filter(p => !usedPorts.has(p));

  // ── First-time: connect ALL authorized boards immediately ─────
  if (firstTime) {
    if (available.length === 0) {
      showToast('No WCB boards found to connect.', 'info');
      _detecting[n] = false; setDetecting(false); return;
    }
    const freeSlots = [];
    for (let s = 1; s <= WCB_MAX; s++) {
      if (!boardConnections[s]?.isConnected()) freeSlots.push(s);
    }
    let busy = 0;
    await Promise.all(available.slice(0, freeSlots.length).map(async (port, i) => {
      const slot = freeSlots[i];
      try {
        const conn = await establishConnection(slot, port, new Set(), false);  // bulk: all direct, report busy ports
        updateConnectionUI(slot, true);
        setTimeout(() => boardPull(slot), 3000);
      } catch (err) {
        if (/open|use|busy|access/i.test(err.message)) busy++;
      }
    }));
    if (busy > 0)
      showToast(`${busy} port${busy > 1 ? 's' : ''} skipped — already open in another application`, 'warning', 8000);
    _detecting[n] = false; setDetecting(false); return;
  }

  if (available.length === 0) {
    showToast('All known WCB boards are already connected.', 'info');
    _detecting[n] = false; setDetecting(false); return;
  }

  const resetToast = showToast(`WCB ${n}: press the reset button on the board you want here…`, 'info', 45000);

  // ── Monitor all available ports for reset (boot data) ─────────
  let triggered = false;
  const openReaders = new Map();

  async function cleanup(winningPort) {
    clearTimeout(timeoutId);
    for (const [port, reader] of openReaders) {
      try { await reader.cancel(); } catch (_) {}
      try { reader.releaseLock(); } catch (_) {}
      if (port !== winningPort) { try { await port.close(); } catch (_) {} }
    }
    openReaders.clear();
  }

  async function onReset(port) {
    triggered = true;
    await cleanup(port);
    resetToast?.remove(); // dismiss the "press reset" prompt immediately
    try { await port.close(); } catch (_) {}
    try {
      const conn = await establishConnection(n, port);
      updateConnectionUI(n, true);
      // Auto-close the connect modal if it's still open for this slot
      if (_connectModalSlot === n) {
        document.getElementById('connect-modal').classList.remove('open');
        _connectModalSlot = null;
      }
      showToast(`WCB ${n}: board detected — waiting for boot…`, 'success');
      setTimeout(() => boardPull(n), 3500);
    } catch (err) {
      showToast(`Auto-connect failed: ${err.message}`, 'error');
    }
    _detecting[n] = false; setDetecting(false);
  }

  async function monitorPort(port) {
    try { await port.open({ baudRate: 115200 }); } catch {
      showToast('One port skipped — already open in another application', 'warning', 6000);
      return;
    }
    const reader = port.readable.getReader();
    openReaders.set(port, reader);
    try {
      while (!triggered && _detecting[n]) {
        const { value, done } = await reader.read();
        if (done || triggered || !_detecting[n]) break;
        if (value?.length > 0 && !triggered) { await onReset(port); break; }
      }
    } catch (_) { /* cancelled by cleanup */ }
  }

  // Poll for cancel via Connect button click
  const cancelCheck = setInterval(async () => {
    if (!_detecting[n] && !triggered) {
      triggered = true;
      await cleanup(null);
      setDetecting(false);
      clearInterval(cancelCheck);
      showToast(`WCB ${n}: auto-detect cancelled`, 'info');
    }
    if (triggered) clearInterval(cancelCheck);
  }, 300);

  const timeoutId = setTimeout(async () => {
    if (triggered) return;
    triggered = true; _detecting[n] = false;
    await cleanup(null);
    setDetecting(false);
    showToast(`WCB ${n}: nothing detected — auto-detect timed out`, 'info');
  }, 45000);

  for (const port of available) monitorPort(port);
}

// Wait for the board's firmware to boot and respond to ?backup.
//
// WHY a persistent listener instead of sendAndCollect():
//  After a factory-reset flash the ESP32 takes 60+ s to boot (WiFi init,
//  ESP-NOW init, loading NVS defaults).  sendAndCollect() removes its callback
//  after its own timeout fires — so the ?backup response that arrives 60 s
//  later has nobody listening.  Instead we register ONE persistent listener on
//  _dataCallbacks (which survives USB disconnect/reconnect because it is never
//  cleared on reconnect) and re-send ?backup every 10 s until the board
//  answers.  The moment "End of Backup" arrives in any received line the
//  listener resolves immediately.
// How a USB pull reads a backup (BoardConnection.sendAndCollect): as long as the board keeps sending - 3 s of quiet
// ends it, 2 min caps it - and from its own header on. Nothing about it depends on how much the board has stored.
const USB_PULL_READ = { idleMs: 3000, maxMs: 120000, startMarker: 'WCB Configuration Backup' };

async function waitForBoardReady(n, conn, { totalTimeoutMs = 150000, preDelayMs = 5000 } = {}) {
  termLog(n, '⏳ Waiting for firmware to boot…', 'sys');
  if (preDelayMs > 0) await sleep(preDelayMs);

  return new Promise(resolve => {
    let done      = false;
    let tickTimer = null;
    const startedAt = Date.now();
    let sendAttempt = 0;
    // A backup on its way: its header seen, its end not yet, and bytes within the last 5 s (a one-line chain of a full
    // store takes longer than that). A probe sent meanwhile would queue another whole backup behind it (a full
    // sequence store's takes up to ~18 s), so none is.
    let backupAt = 0;
    const answering = () => backupAt && Date.now() - Math.max(backupAt, conn._rxAt || 0) < 5000;

    // ── Persistent listener ───────────────────────────────────────────────
    // Registered once; _startReading dispatches every incoming line here.
    // Survives USB drops because _dataCallbacks is never cleared on reconnect.
    const onLine = (line) => {
      if (done) return;
      // NB: do NOT echo every received line here — the normal terminal already shows
      // them, so echoing would double every line (and tag anything the user types
      // during the boot-watch with a "[wait]" prefix). We only watch for the sentinel.
      if (line.includes('WCB Configuration Backup') || (backupAt && !line.includes('End of Backup'))) backupAt = Date.now();
      if (line.includes('End of Backup')) {
        done = true;
        clearTimeout(tickTimer);
        conn._dataCallbacks = conn._dataCallbacks.filter(cb => cb !== onLine);
        termLog(n, '✓ Firmware ready', 'sys');
        resolve(true);
      }
    };
    conn._dataCallbacks.push(onLine);

    // ── Periodic sender ───────────────────────────────────────────────────
    // Re-sends ?backup every 10 s so the command handler (whenever it becomes
    // active) has a fresh command to answer.  The persistent listener above
    // will catch the response regardless of when it arrives.
    const tick = async () => {
      if (done) return;
      sendAttempt++;
      const elapsed   = Math.round((Date.now() - startedAt) / 1000);
      const connected = conn.isConnected();
      const hasReader = conn.reader !== null;

      if (Date.now() - startedAt >= totalTimeoutMs) {
        done = true;
        conn._dataCallbacks = conn._dataCallbacks.filter(cb => cb !== onLine);
        termLog(n, `✕ Timed out after ${elapsed}s — board did not respond`, 'sys');
        resolve(false);
        return;
      }

      termLog(n, `⏳ Still waiting… (${elapsed}s, probe ${sendAttempt}) connected=${connected} reader=${hasReader}`, 'sys');

      if (connected && hasReader && !answering()) {
        // Always try the fixed bootstrap command first — works regardless of the
        // board's configured funcChar (new firmware).  Then the funcChar-prefixed
        // form as a fallback for pre-bootstrap firmware, unless a backup has
        // started meanwhile (a second would only queue behind it).
        const pullFuncChar = _liveFuncChar(n);
        try {
          await conn.send('WCB_WEBTOOL_CONFIG_PULL\r');
          await sleep(200);   // a board that takes it starts its backup's header well inside this
          if (!done && !answering()) await conn.send(`${pullFuncChar}backup\r`);
        }
        catch (e) { termLog(n, `⚠ backup probe send failed: ${e?.message ?? e}`, 'sys'); }
      }

      tickTimer = setTimeout(tick, 10000);
    };

    // Fire first tick immediately
    tickTimer = setTimeout(tick, 0);
  });
}

// In-flight guard for direct-connect pulls. Prevents two boardPull(n) calls
// from racing against each other on the same slot — the function awaits
// twice (sendAndCollect bootstrap + funcChar fallback) and is called from
// auto-detect, reconnect-after-reboot timers, and post-save fire-and-forget.
// Without this guard, two parallel pulls can both call parseBackupString
// and one writes boardConfigs[n] from a partial buffer, then the other
// overwrites it — or worse, they interleave and produce a torn config.
const _boardPullInFlight = new Set();

async function boardPull(n, opts = {}) {
  // Delegate to remote pull if this board is reached via relay
  if (remoteRelayForBoard[n]) { boardPullRemote(n); return; }

  // Drop overlapping pulls on the same slot. The first caller wins; the
  // second silently returns. Anyone who needs guaranteed freshness can
  // call again after this one resolves (badge state will reflect it).
  if (_boardPullInFlight.has(n)) {
    return;
  }
  _boardPullInFlight.add(n);

  const conn = boardConnections[n];
  if (!conn?.isConnected()) {
    _boardPullInFlight.delete(n);
    // Only a USER-initiated pull (Pull Config button → {manual:true}) shows the
    // error. Background verify pulls after a push/reboot/reconnect fail quietly —
    // the board is just mid-reboot, and the connection badge already reflects it.
    if (opts.manual) showToast('Board not connected', 'error');
    return;
  }

  const btn = document.getElementById(`b${n}-btn-pull`);
  if (btn) { btn.disabled = true; btn.textContent = 'Pulling…'; }

  // ── Two-tier backup request ───────────────────────────────────────────────
  // Tier 1: fixed bootstrap command — recognised regardless of configured funcChar.
  //   Firmware that supports it responds immediately with the full backup.
  //   This breaks the chicken-and-egg where the board ignores ?backup because
  //   its funcChar was changed to something non-default.
  // Tier 2: funcChar-prefixed fallback — for firmware that pre-dates the
  //   bootstrap command.  Uses the best-known funcChar from the config/baseline,
  //   falling back to '?' (firmware default) for fresh boards.
  // Each waits for the board to go quiet, not a fixed time: a full sequence store's backup takes ~9 s over a classic
  // ESP32's 115200-baud USB, and the fixed 3 s and 8 s cut it off part way (USB_PULL_READ). The bootstrap's answer
  // arriving after the fallback was sent then ended the fallback's read with no beginning.
  const BOOTSTRAP_CMD = 'WCB_WEBTOOL_CONFIG_PULL';
  termLog(n, BOOTSTRAP_CMD, 'in');
  let raw = await conn.sendAndCollect(BOOTSTRAP_CMD, 3000, 'End of Backup', USB_PULL_READ);
  if (!raw.includes('End of Backup')) {
    const pullFuncChar = _liveFuncChar(n);
    termLog(n, `${pullFuncChar}backup`, 'in');
    raw = await conn.sendAndCollect(`${pullFuncChar}backup`, 8000, 'End of Backup', USB_PULL_READ);
  }

  // A backup MUST be terminated by its end marker. Without this check a truncated or empty
  // response — a board that rebooted mid-pull, a relay that dropped, a timeout that returned a
  // partial buffer — was parsed anyway, and the resulting mostly-default config was written over
  // boardConfigs[n] AND boardBaselines[n]. That is the damaging part: the baseline is what the
  // next Push diffs against, so the very next push would try to "restore" those defaults onto a
  // board that never lost them.
  if (!raw || !raw.includes('End of Backup')) {
    const shown = (raw || '').trim().slice(0, 120);
    termLog(n, `⚠ Config pull returned no complete backup (${(raw || '').length} chars` +
               `${shown ? `, starts: "${shown}"` : ''}) — keeping the existing config`, 'err');
    showToast(`WCB ${n}: config pull incomplete — nothing was changed. Try again.`, 'error', 8000);
    updateBoardStatusBadge(n, 'error');
    _boardPullInFlight.delete(n);
    return;
  }

  let migrated = false;
  try {
    const config = WCBParser.parseBackupString(raw);

    // ── Management relay (?RELAY,1): dedicated card, kept OUT of the numbered WCB grid ──
    // Short-circuit BEFORE the general-settings baseline / WCBQ render / slot-migrate — a
    // relay is a special conduit, not a configurable board, so it must not seed the network
    // baseline, inflate the grid from its own ?WCBQ, or get a numbered board section.
    if (config.isRelay) {
      // Anchor the relay at slot = its WCB number so the connection SLOT and mesh WCB
      // NUMBER stop colliding (the relay's DEVICE_ID is a value no real board uses). This
      // fixes the duplicate "WCB 19" and makes it list/route as "WCB <id>" via relay.
      let relaySlot = config.wcbNumber || n;
      // Don't clobber a real board already LIVE at that number (nothing enforces the relay's id
      // being unused). Keep the relay on its landed slot and warn, rather than orphan the board.
      if (relaySlot !== n && boardConnections[relaySlot] !== conn && boardConnections[relaySlot]?.isConnected?.()) {
        showToast(`Relay id ${relaySlot} is already a connected WCB — give the relay a spare id`, 'warning', 8000);
        relaySlot = n;
      }
      if (relaySlot !== n) {
        conn.boardIndex = relaySlot;
        boardConnections[relaySlot] = conn;
        delete boardConnections[n];
        document.getElementById(`section-board-${n}`)?.remove();
        delete boardConfigs[n];
        delete boardBaselines[n];
        _relaySlots.delete(n);
        _meshBoards.delete(n);
        updateConnectionUI(n, false);          // clear the vacated landed slot's header/buttons
        // A relay landing on a placeholder slot leaves the SAME phantom terminal pane
        // as the normal migration (hub logs + config backup printed to slot n). Move
        // them to the relay's pane and remove the stale slot-n pane/tab — this is the
        // "WCB 1 shows up when only the relay is connected" bug.
        migrateTerminalPane(n, relaySlot);
      }
      boardConfigs[relaySlot]   = config;
      boardBaselines[relaySlot] = JSON.parse(JSON.stringify(config));
      _relaySlots.add(relaySlot);
      applyRelayRole(relaySlot);               // evict any grid section, render the relay card
      fetchBoardVersion(relaySlot);            // async: fills config.fwVersion; card refreshes on mesh tick
      _boardPullInFlight.delete(n);
      _boardPullInFlight.delete(relaySlot);
      if (btn) { btn.textContent = 'Pull Config'; btn.disabled = false; }
      return;
    }

    // ── General settings: establish baseline on first pull, detect mismatches after ──
    const incomingGeneral = extractGeneralFields(config);
    if (!generalBaseline) {
      syncGeneralFromConfig(config);
      generalBaseline = { sourceBoard: config.wcbNumber || n, fields: incomingGeneral };
    } else {
      const mismatches = getGeneralMismatches(generalBaseline.fields, incomingGeneral);
      if (mismatches.length > 0 && !_wizardOpen && !isDefaultNetworkSettings(incomingGeneral)) {
        setTimeout(() => showGeneralMismatchModal(
          generalBaseline.sourceBoard, generalBaseline.fields,
          config.wcbNumber || n, incomingGeneral, mismatches
        ), 200);
      }
    }
    if (config.wcbQuantity > 1) renderBoards(config.wcbQuantity);

    const detected = config.wcbNumber;

    // detected === 1 is excluded from the migrate/warn block below because a factory board
    // ships as WCB 1, so it is the expected value in any slot until the user renumbers.
    // Say so once when a SECOND slot claims a number another populated slot already holds:
    // duplicate numbers survive unnoticed until an export writes two identical [WCB<n>]
    // sections and the reload silently drops one of the boards.
    if (detected >= 1 && detected <= WCB_MAX) {
      const twin = Object.keys(boardConfigs)
        .map(Number)
        .find(k => k !== n && boardConfigs[k]?.wcbNumber === detected);
      if (twin !== undefined) {
        showToast(`Slot ${n} and slot ${twin} both report WCB ${detected}. Renumber one — ` +
                  `two boards on one number share a derived MAC and cannot be saved to a config file.`,
                  'warning', 10000);
      }
    }

    if (detected !== n && detected >= 2 && detected <= WCB_MAX) {
      // ── Board self-identifies as a different slot ─────────────────
      if (boardConnections[detected]?.isConnected()) {
        // Conflict: target slot already occupied → keep in current slot with a warning
        showToast(
          `WCB ${detected} detected in slot ${n} — slot ${detected} is already connected, keeping here`,
          'warning', 8000
        );
        boardConfigs[n]   = config;
        boardBaselines[n] = JSON.parse(JSON.stringify(config));
        populateUIFromConfig(n, config);
        if (boardConnections[n] === conn) updateBoardStatusBadge(n, 'connected');
        fetchBoardVersion(n);
      } else {
        // Migrate: move connection + config from slot n → slot detected
        conn.boardIndex          = detected;
        boardConnections[detected] = conn;
        delete boardConnections[n];

        boardConfigs[detected]   = config;
        boardBaselines[detected] = JSON.parse(JSON.stringify(config));
        delete boardConfigs[n];
        delete boardBaselines[n];

        // The target slot's card may not exist yet (e.g. only slot n was rendered).
        // boardConnections[detected] is now live, so desiredBoardNumbers() includes
        // it — reconcile builds section-board-detected (and, via addBoardSection,
        // reflects the live connection + config) before we populate it below.
        reconcileBoardGrid();

        populateUIFromConfig(detected, config);
        updateConnectionUI(n, false);        // clear vacated slot
        updateConnectionUI(detected, true);  // activate correct slot

        termLog(detected, `↑ Auto-migrated from slot ${n} — this board is WCB ${detected}`, 'sys');
        // The config-backup dump already printed to the placeholder slot's pane (the
        // pull ran before we knew the WCB number). Move it into the real board's pane
        // and drop the now-phantom slot-n pane + tab.
        migrateTerminalPane(n, detected);
        showToast(`WCB ${detected} detected — moved from slot ${n} → slot ${detected}`, 'info', 6000);
        migrated = true;
        fetchBoardVersion(detected);
      }
    } else {
      // ── Board number matches slot (normal path) ───────────────────
      boardConfigs[n]   = config;
      boardBaselines[n] = JSON.parse(JSON.stringify(config));
      populateUIFromConfig(n, config);
      // Only update badge if the connection is still the same one that
      // started this pull — user may have disconnected while we waited.
      if (boardConnections[n] === conn) updateBoardStatusBadge(n, 'connected');
      showToast(`Config pulled from WCB ${n}`, 'success');
      fetchBoardVersion(n);
    }
  } catch (e) {
    const isTimeout = /timeout/i.test(e.message);
    const msg = isTimeout
      ? `Pull timed out — board may have no firmware loaded. Try Flash mode first.`
      : `Pull failed: ${e.message}`;
    showToast(msg, 'error');
    termLog(n, msg, 'err');
  }

  // Only restore slot-n's pull button if we didn't migrate away from it
  // (migration calls updateConnectionUI(n, false) which already disables it)
  if (!migrated && btn) { btn.textContent = 'Pull Config'; btn.disabled = false; }

  // Release the in-flight guard — pull is complete (success or fail).
  // On migration we release the original slot only; the new slot was never
  // in the in-flight set.
  _boardPullInFlight.delete(n);
}

// Fetch the firmware version string directly from the board and display it.
// Sends ?version and parses "Software Version: <ver>" from the response.
// Updates the SOFTWARE VERSION field in the board panel with the full version string.
async function fetchBoardVersion(n) {
  const conn = boardConnections[n];
  if (!conn?.isConnected()) return;
  try {
    // Use the board's known funcChar — ?version is ignored if funcChar ≠ '?'
    const fc    = _liveFuncChar(n);
    const raw   = await conn.sendAndCollect(`${fc}version`, 3000, 'End of Version');
    const match = raw.match(/Software Version:\s*(\S+)/i);
    if (match) {
      const ver = match[1].trim();
      if (boardConfigs[n]) boardConfigs[n].fwVersion = ver;
      updateBoardSwVersionDisplay(n);
    }
  } catch (_) { /* version fetch is optional — ignore timeouts/errors */ }
}

// After a flash/erase that auto-demoted a shared board (see boardGo's guard), hand the
// now-reconnected port back to a fresh shared hub so the "one shared port" the NaviCore
// tab attaches to is restored. No-op unless the board was shared before the operation.
// Runs BEFORE the post-flash config push, which then flows over the re-shared hub.
async function _reshareAfterFlash(conn, n) {
  if (!conn || !conn._wasSharedBeforeFlash) return;
  conn._wasSharedBeforeFlash = false;         // clear on EVERY path so the borrow flag can't latch
  // Board didn't come back (reconnect failed) → nothing live to re-share.
  if (!conn._connected || !conn.port) {
    termLog(n, '⚠ Port not re-shared — the board is offline after the operation.', 'sys');
    return;
  }
  // Another board grabbed the shared slot while we were borrowed → stay a valid DIRECT
  // connection rather than clobbering it. (_hasSharedPort steers concurrent connects
  // direct during the borrow, so this is belt-and-suspenders.)
  if (Object.values(boardConnections).some(c => c && c !== conn && c._shared)) {
    conn._connected = true;
    termLog(n, 'Another board is already the shared port — staying direct.', 'sys');
    return;
  }
  try {
    await conn.becomeShared();
    termLog(n, '🔌→🔗 Re-shared the port across tabs.', 'sys');
  } catch (e) {
    termLog(n, `⚠ Could not re-share the port after the operation: ${e && e.message || e}`, 'sys');
  }
}

// How this push changes the board's command characters: the bootstrap commands in the order they go out, or why
// the push must not start (WCBParser.planCommandCharChange). Planned from the board's CURRENT characters - its
// baseline, or the defaults a flashed or erased board has - because the board checks every change against its live
// characters as it lands, and a push that ends somewhere legal can still take a step the board refuses. The General
// inputs refuse a character the firmware never takes when it is typed, but a loaded system file can put one there,
// and only the board's own characters say what order works.
function _pushCharPlan(config, baseline) {
  return WCBParser.planCommandCharChange(baseline ?? null, config);
}

// The verify pull after a reboot on the shared port, which the direct path gets from its reconnect (W-14). Call it as
// soon as `?reboot` is sent. The hub holds the port open through the reboot (a UART-bridge WCB keeps USB up through a
// software restart), so nothing closes or reopens to say when the board is back: its own lines do. The firmware
// answers `Reboot queued` and restarts once its command queue has been quiet for 4 s (PWM_REBOOT_QUIET_MS, WCB.ino;
// 20 s at the latest); older firmware said `Rebooting in 2 seconds`. Then it boots and prints its banner. The pull runs
// 3 s after the banner's `Software Version:` line - as the direct path pulls 3 s after it reopens the port, which is
// when that board starts booting - and on the bench the banner came 9-10 s after `?reboot`, so no fixed wait fits.
// Without a banner: 30 s after a restart was announced (the 20 s cap, a boot, a margin), or 4 s after `?reboot` when
// none was - a board that said nothing about a restart is asked at once, and the pull says whether it answers.
function _pullAfterSharedReboot(n, conn) {
  let timer = null, announced = false;
  const done = () => { clearTimeout(timer); conn._dataCallbacks = conn._dataCallbacks.filter(cb => cb !== onLine); };
  const pullIn = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      done();
      if (boardConnections[n] !== conn || !conn.isConnected()) return;   // disconnected, or the slot changed hands
      termLog(n, 'Auto-pulling config…', 'sys');
      boardPull(n);
    }, ms);
  };
  const onLine = (line) => {
    if (/^Software Version:/.test(line)) pullIn(3000);
    else if (!announced && /^(Reboot queued|Rebooting)/.test(line)) { announced = true; pullIn(30000); }
  };
  conn._dataCallbacks.push(onLine);
  pullIn(4000);
}

async function boardGo(n, opts = {}) {
  // Assume failure until a push actually finishes. Set BEFORE the relay delegation below:
  // boardGoRemote is a separate function with its own exits, and leaving the reset after the
  // delegation meant a relay-managed slot never wrote an outcome at all — so a reader saw
  // either nothing, or a stale success from the last time that slot was pushed over USB.
  boardPushOutcome[n] = { ok: false, aborted: true, reason: 'push did not run' };

  // Delegate to the remote push path when this board is reached via relay
  if (remoteRelayForBoard[n]) return boardGoRemote(n, opts);
  const skipReboot = opts.skipReboot ?? false;

  const conn = boardConnections[n];
  if (!conn?.isConnected()) {
    boardPushOutcome[n].reason = 'board not connected';
    showToast('Board not connected', 'error'); return;
  }

  const mode       = opts.mode ?? boardFlashMode[n] ?? 'configure';
  const isFlash    = mode === 'flash';
  const isUpdate   = mode === 'update';
  const isFactory  = mode === 'factory';
  const isErase    = mode === 'erase';
  const pushConfig = opts.pushConfig ?? true;  // false = skip auto-push after factory reset
  const btn       = document.getElementById(`b${n}-btn-go`);

  // Shared-hub mode has no raw SerialPort in this tab, and esptool-based operations
  // (flash / update / factory) plus erase (close/reopen for the NVS-erase reboot) need
  // one. Rather than forcing the user to tear down the share by hand, AUTO-DEMOTE:
  // borrow the still-OPEN port the hub holds, run the op as a direct connection, then
  // re-share the same port afterwards (see _reshareAfterFlash at the reconnect points).
  // If this tab is only FOLLOWING the shared port (another tab is the leader that owns
  // it), we can't borrow it — steer the user to a direct USB connect instead.
  if (conn._shared && (isFlash || isUpdate || isFactory || isErase)) {
    const hub = conn._hub;
    // Borrow only when THIS tab is the leader that actually holds the OPEN port. A
    // follower has hub._port set too (adoptPort sets it unconditionally), so test role +
    // the PRIVATE _portOpen (the public getter is true for a follower whose remote leader
    // holds the port) — a follower must not borrow a port it never opened.
    if (!hub || hub.role !== 'leader' || !hub._portOpen) {
      showToast('Flashing/erase needs the shared port, and this tab is only following it. Reconnect this board via direct USB, then flash.', 'warning', 9000);
      return;
    }
    // Refuse when another tab is actively sharing this port: borrowing releases our Web
    // Lock, and a queued follower would promote and grab the device mid-flash (corrupting
    // both the flash and the share). Have the user close the other tab or use direct USB.
    if (await _hubHasFollowers(hub)) {
      showToast('Another tab (NaviCore / a 2nd Wizard) is sharing this board. Close it first — or connect this board via direct USB — to flash it.', 'warning', 10000);
      return;
    }
    termLog(n, '🔗→🔌 Borrowing the shared port for this operation (will re-share after)…', 'sys');
    const borrowedPort = await hub.releasePortKeepOpen();   // stop the hub, keep the port OPEN
    if (_sharedHub === hub) _sharedHub = null;
    conn.becomeDirect(borrowedPort);      // conn now directly owns + reads the live port
    conn._wasSharedBeforeFlash = true;    // re-share the port once the op settles (also holds the slot)
    // fall through — the rest of boardGo now treats conn as a normal direct connection
  }

  btn.disabled = true;
  btn.textContent = (isFlash || isUpdate || isFactory) ? 'Flashing…' : isErase ? 'Erasing…' : 'Pushing…';
  _pushingBoards.add(n);   // cleared in the finally below

  if (isFlash || isUpdate || isFactory) {
    // ── HW version is a hint, not a gate ─────────────────────────
    // flashFirmware detects the real chip family (and flash size) after the
    // bootloader handshake and picks the matching binaries itself — the HW
    // selection only pre-fetches a guess and is overridden (with a log) when
    // it doesn't match the connected chip. So a missing selection no longer
    // blocks flashing; it just skips the pre-fetch optimisation.
    const hwVersion = boardConfigs[n]?.hwVersion;
    if (!hwVersion) {
      termLog(n, 'No hardware version selected — firmware will be chosen by chip auto-detection', 'sys');
    }

    // ── Snapshot config and DOM NOW — before the flash starts ────────────
    // The flash takes 30–60 s; during that window other boardPulls can
    // overwrite boardConfigs[n] and the shared general DOM fields (password,
    // MACs, WCBQ), so we must capture here while everything is still correct.
    const preFlashConfigSnapshot  = boardConfigs[n] ? JSON.parse(JSON.stringify(boardConfigs[n])) : null;
    const preFlashGeneralSnapshot = captureGeneralDOMSnapshot();

    // ── Save port ref, then close normal connection ───────────────
    const savedPort = conn.port;
    _boardFlashing[n] = true;      // suppress "Not connected" UI during flash
    await conn.closeForReconnect();
    updateConnectionUI(n, false);  // guard shows "Flashing…" instead of "Not connected"

    // Belt-and-suspenders: force connect button to "Flashing…" in case any
    // subsequent updateConnectionUI call overwrites the guard's text change.
    const connBtn   = document.getElementById(`b${n}-btn-connect`);
    const connLabel = document.getElementById(`b${n}-conn-label`);
    if (connBtn) {
      connBtn.textContent = 'Flashing…';
      connBtn.classList.remove('btn-primary', 'btn-danger', 'btn-detecting');
      connBtn.classList.add('btn-flashing');
    }
    if (connLabel) connLabel.textContent = 'Flashing…';

    btn.textContent = 'Flashing…';
    setFlashUI(n, true);

    const _flashT0 = performance.now();
    let flashOk = false;
    try {
      await flashFirmware(savedPort, hwVersion, {
        onProgress: (written, total) => updateFlashBar(n, written, total),
        onLog:      (msg)            => termLog(n, msg, 'sys'),
        onStatus:   (msg)            => { const _e = _fmtDur(performance.now() - _flashT0); setFlashStatus(n, `${msg} • ${_e}`); mirrorStatusToWizard(n, `⚡ ${msg} • ${_e}`); },
        appOnly:    isUpdate,         // Update FW: app-only, NVS preserved (escalates to a
                                      // full NVS-preserving flash once if the partition
                                      // table changed — see flasher.js migration check)
        eraseNvs:   isFactory,        // Factory Reset: wipe NVS before flashing
      });
      flashOk = true;
      // Track flashed version so we can display it in the board section
      if (latestFirmwareVersion && boardConfigs[n])
        boardConfigs[n].fwVersion = latestFirmwareVersion.replace(/^v/, '');
      if (boardConfigs[n]?.fwVersion) updateBoardSwVersionDisplay(n);
      else setBoardSwVersion(n, '(flashed)', true);
      const label = isUpdate ? 'updated' : isFactory ? 'factory reset' : 'flashed';
      const _el = _fmtDur(performance.now() - _flashT0);
      termLog(n, `Firmware ${label} in ${_el}`, 'sys');
      showToast(`WCB ${n} firmware ${label} in ${_el}!`, 'success');
    } catch (e) {
      showToast(`Flash failed: ${e.message.split('\n')[0]}`, 'error');
      termLog(n, `Flash error: ${e.message}`, 'err');
    }

    setFlashUI(n, false);
    delete _boardFlashing[n];      // reconnect (or failure) can now update UI normally

    if (flashOk) {
      // Always close the port after flash — esptool-js transport.disconnect() can
      // fail silently on any platform, leaving the handle open with DTR in whatever
      // state esptool left it (typically false after its hard-reset exit sequence).
      // Explicitly closing forces reconnect() to call port.open() fresh, which lets
      // Chrome re-assert DTR=true (CDC default) and unblocks CH9102F data flow.
      await sleep(1500);
      for (let ci = 0; ci < 6; ci++) {
        try { await conn.port.close(); break; } catch (_) { if (ci < 5) await sleep(300); }
      }
      termLog(n, 'Reconnecting after flash…', 'sys');
      // Windows gets more attempts (14 × 2 s = 28 s) to account for driver delays;
      // Mac keeps the original 12 × 2 s = 24 s which has always been sufficient.
      const reconnected = await conn.reconnect(_isWindows ? 14 : 12, 2000);
      if (reconnected) {
        updateConnectionUI(n, true);
        boardFlashMode[n] = 'configure';   // reset mode after flash
        await _reshareAfterFlash(conn, n); // give the port back to a shared hub if it was shared pre-flash

        if (isUpdate) {
          // App-only update: NVS is intact — verify and/or push wizard config
          termLog(n, 'Reconnected — waiting for firmware to be ready…', 'sys');
          showToast(`WCB ${n} updated — verifying config…`, 'success');
          if (_wizardOpen) {
            // Wizard context: await so wizardCheckAllDone fires only after push completes
            const ready = await waitForBoardReady(n, conn);
            if (!ready) {
              termLog(n, '✕ Board did not respond after update — cannot push config', 'err');
              showToast(`WCB ${n} did not respond after update`, 'error');
              // Restore the button before bailing — this return skips boardGo's tail, which is
              // the only other place the label/disabled state is reset, so the card would keep
              // showing a dead 'Flashing…'/'Erasing…' Push button (which also suppresses the
              // amber unsaved badge, gated on !goBtn.disabled). The board IS reconnected here,
              // so a manual retry push is exactly what the user should be able to do.
              btn.disabled    = false;
              btn.textContent = 'Push Config';
              return;
            }
            if (preFlashConfigSnapshot) {
              boardConfigs[n]   = JSON.parse(JSON.stringify(preFlashConfigSnapshot));
              boardBaselines[n] = null;
              populateUIFromConfig(n, boardConfigs[n]);
            }
            await boardGo(n, { mode: 'configure' });
          } else {
            // Non-wizard update path: wait for firmware to be running before pulling
            (async () => {
              const ready = await waitForBoardReady(n, conn);
              if (ready) boardPull(n);
              else termLog(n, '✕ Board did not respond after update — pull manually', 'err');
            })();
          }
        } else {
          // Flash or Factory Reset: NVS is blank.
          const resetLabel = isFactory ? 'factory reset' : 'flashed';
          delete boardAutoPushAfterFlash[n];

          postFlashGeneralSnapshot[n] = preFlashGeneralSnapshot;

          // Wait until the board's firmware is actually running before pushing
          // config — avoids the old fixed 8 s blind wait that was too short on Mac.
          termLog(n, `Reconnected after ${resetLabel} — waiting for firmware…`, 'sys');
          showToast(`WCB ${n} ${resetLabel} — waiting for firmware…`, 'success');
          if (!pushConfig) {
            // Checkbox unchecked — just pull the fresh defaults, no push.
            termLog(n, 'Skipping config push (unchecked) — auto-pulling after boot…', 'sys');
            (async () => {
              const ready = await waitForBoardReady(n, conn);
              if (ready) boardPull(n);
              else termLog(n, '✕ Board did not respond after flash — pull manually', 'err');
            })();
          } else if (_wizardOpen) {
            // Wizard context: await so wizardCheckAllDone fires only after push completes
            const ready = await waitForBoardReady(n, conn);
            if (!ready) {
              termLog(n, '✕ Board did not respond after flash — cannot push config', 'err');
              showToast(`WCB ${n} did not respond after flash`, 'error');
              // Restore the button before bailing — this return skips boardGo's tail, which is
              // the only other place the label/disabled state is reset, so the card would keep
              // showing a dead 'Flashing…'/'Erasing…' Push button (which also suppresses the
              // amber unsaved badge, gated on !goBtn.disabled). The board IS reconnected here,
              // so a manual retry push is exactly what the user should be able to do.
              btn.disabled    = false;
              btn.textContent = 'Push Config';
              return;
            }
            termLog(n, 'Firmware confirmed — pushing config…', 'sys');
            if (preFlashConfigSnapshot) {
              boardConfigs[n]   = JSON.parse(JSON.stringify(preFlashConfigSnapshot));
              boardBaselines[n] = null;
              populateUIFromConfig(n, boardConfigs[n]);
            }
            await boardGo(n, { mode: 'configure' });  // postFlashGeneralSnapshot restored inside
          } else {
            // Non-wizard: use waitForBoardReady instead of blind 8 s sleep
            // so Mac isn't penalised when the board needs longer than 8 s.
            (async () => {
              const ready = await waitForBoardReady(n, conn);
              if (!ready) {
                termLog(n, '✕ Board did not respond after flash — connect manually', 'err');
                showToast(`WCB ${n} did not respond after flash`, 'error');
                return;
              }
              if (preFlashConfigSnapshot) {
                boardConfigs[n]   = JSON.parse(JSON.stringify(preFlashConfigSnapshot));
                boardBaselines[n] = null;
                populateUIFromConfig(n, boardConfigs[n]);
              }
              boardGo(n, { mode: 'configure' });
            })();
          }
        }
      } else {
        termLog(n, 'Reconnect failed — connect manually', 'err');
        showToast(`WCB ${n} did not come back — reconnect manually`, 'error');
      }
    } else {
      // ── Flash failed ─────────────────────────────────────────────────────
      // The error toast was already shown above.  Reconnect the board so the
      // UI doesn't stay in a disconnected state, then check whether we can
      // still complete the wizard without a successful flash.
      termLog(n, 'Flash failed — attempting reconnect…', 'sys');
      // On Windows esptool-js transport.disconnect() can fail silently after a
      // write error, leaving the COM handle stuck open.  Same pre-close as the
      // success path: give the driver a moment then retry port.close() several
      // times before conn.reconnect() tries to reopen it.
      if (_isWindows) {
        await sleep(1500);
        for (let ci = 0; ci < 6; ci++) {
          try { await conn.port.close(); break; } catch (_) { if (ci < 5) await sleep(300); }
        }
      }
      // Skip fresh-port search: after a flash failure the port is simply stuck
      // open on the same handle.  Searching getPorts risks accidentally matching
      // another board's port if its connection briefly dropped during the flash.
      const recovered = await conn.reconnect(5, 1500, { skipFreshPortSearch: true });
      if (recovered) {
        updateConnectionUI(n, true);
        boardFlashMode[n] = 'configure';
        await _reshareAfterFlash(conn, n);

        if (isFactory) {
          // A factory reset MUST erase NVS before we configure — we cannot
          // safely fall through because nothing was written.  User must retry.
          termLog(n, '✕ Factory reset incomplete — NVS not erased. Retry to complete.', 'err');
          showToast(`WCB ${n}: factory reset incomplete — retry required`, 'error');

        } else if (_wizardOpen && latestFirmwareVersion) {
          // Wizard path: "Bootloader connection failed" means esptool never
          // synced — nothing was written, board is intact on its existing
          // firmware.  If that version already matches the target we can skip
          // the flash and go straight to config push.
          const boardVer  = (preFlashConfigSnapshot?.fwVersion ?? boardConfigs[n]?.fwVersion ?? '').trim();
          const targetVer = latestFirmwareVersion.replace(/^v/, '').trim();

          if (boardVer && boardVer === targetVer) {
            termLog(n, `✓ Board already on firmware ${boardVer} — skipping flash, pushing config…`, 'sys');
            showToast(`WCB ${n}: already on firmware ${boardVer} — pushing config…`, 'success');

            // Restore the intended config snapshot (same as the normal flash path does).
            if (preFlashConfigSnapshot) {
              boardConfigs[n]   = JSON.parse(JSON.stringify(preFlashConfigSnapshot));
              boardBaselines[n] = null;
              populateUIFromConfig(n, boardConfigs[n]);
            }
            // Stash the general snapshot so boardGo(configure) restores it.
            postFlashGeneralSnapshot[n] = preFlashGeneralSnapshot;

            // Confirm firmware is actually responding before we push.
            const ready = await waitForBoardReady(n, conn);
            if (ready) {
              await boardGo(n, { mode: 'configure' });
            } else {
              termLog(n, '✕ Board did not respond — push config manually', 'err');
              showToast(`WCB ${n}: did not respond — push config manually`, 'error');
            }

          } else {
            const have = boardVer || '(unknown)';
            termLog(n, `✕ Board has firmware ${have}, needs ${targetVer} — retry flash`, 'err');
            showToast(`WCB ${n}: needs firmware ${targetVer} — retry flash`, 'error');
          }

        }
        // Non-wizard / version-unknown: board is reconnected, user can proceed manually.
      }
    }

    await _reshareAfterFlash(conn, n);   // catch-all: re-share (or clear the borrow flag) on any flash exit
    btn.disabled = false;
    btn.textContent = 'Push Config';
    _pushingBoards.delete(n);   // early exit — release the mesh-discovery hold
    return;
  }

  // ── Erase-only path (already installed, erase NVS then push config) ─────
  if (isErase) {
    // Snapshot the full wizard config NOW before any erase/reconnect happens.
    // After the board comes back, something (auto-detect, startup handler) may
    // trigger a boardPull that overwrites boardConfigs[n] with factory defaults.
    // We restore this snapshot inside the setTimeout callback — right before
    // calling boardGo — so the full push always uses the intended wizard config
    // regardless of any intervening pulls.
    const preEraseConfigSnapshot  = boardConfigs[n] ? JSON.parse(JSON.stringify(boardConfigs[n])) : null;
    const preEraseGeneralSnapshot = captureGeneralDOMSnapshot();

    const eraseFc = _liveFuncChar(n);
    termLog(n, `${eraseFc}ERASE,NVS`, 'in');
    try {
      await conn.send(`${eraseFc}ERASE,NVS\r`);
      // The firmware erases as soon as it runs the command, then restarts once its command
      // queue has been quiet for 4 s, or 20 s after the request at the latest (the deferred
      // restart, CLAUDE.md rule 11) - there is no countdown. Closing the port resets a
      // UART-bridge board, so closing before the board has run the command loses it: the 4 s
      // wait covers the erase with room to spare, and the close or the deferred restart,
      // whichever comes first, brings the board back up.
      termLog(n, 'Waiting for the erase to finish…', 'sys');
      showToast(`WCB ${n} erasing — do not disconnect…`, 'warning', 5000);
      await sleep(4000);
      termLog(n, 'NVS erased — board rebooting…', 'sys');
      updateBoardStatusBadge(n, 'default');

      await conn.closeForReconnect();
      updateConnectionUI(n, false);
      boardFlashMode[n] = 'configure';   // reset so follow-up push is a normal configure
      termLog(n, 'Board disconnected — attempting reconnect…', 'sys');

      const reconnected = await conn.reconnect(10, 1500);
      if (reconnected) {
        updateConnectionUI(n, true);
        delete boardAutoPushAfterFlash[n];
        await _reshareAfterFlash(conn, n);

        // Restore the pre-erase config snapshot right before pushing so any boardPull
        // that fired during the wait doesn't overwrite boardConfigs[n].
        termLog(n, 'Reconnected after NVS erase — waiting for firmware…', 'sys');
        showToast(`WCB ${n} reconnected — waiting for firmware…`, 'success');
        if (_wizardOpen) {
          // Wizard context: await so wizardCheckAllDone fires only after push completes
          const ready = await waitForBoardReady(n, conn);
          if (!ready) {
            termLog(n, '✕ Board did not respond after erase — cannot push config', 'err');
            showToast(`WCB ${n} did not respond after erase`, 'error');
            // Restore the button before bailing — this return skips boardGo's tail, which is
            // the only other place the label/disabled state is reset, so the card would keep
            // showing a dead 'Flashing…'/'Erasing…' Push button (which also suppresses the
            // amber unsaved badge, gated on !goBtn.disabled). The board IS reconnected here,
            // so a manual retry push is exactly what the user should be able to do.
            btn.disabled    = false;
            btn.textContent = 'Push Config';
            return;
          }
          termLog(n, 'Firmware confirmed — pushing config…', 'sys');
          if (preEraseConfigSnapshot) {
            boardConfigs[n]   = JSON.parse(JSON.stringify(preEraseConfigSnapshot));
            boardBaselines[n] = null;   // force full push — board NVS is blank
            populateUIFromConfig(n, boardConfigs[n]);   // re-sync DOM to wizard config
          }
          restoreGeneralDOMSnapshot(preEraseGeneralSnapshot);
          await boardGo(n, { mode: 'configure' });
        } else {
          // Non-wizard: use waitForBoardReady instead of blind 8 s sleep
          (async () => {
            const ready = await waitForBoardReady(n, conn);
            if (!ready) {
              termLog(n, '✕ Board did not respond after erase — connect manually', 'err');
              showToast(`WCB ${n} did not respond after erase`, 'error');
              return;
            }
            if (preEraseConfigSnapshot) {
              boardConfigs[n]   = JSON.parse(JSON.stringify(preEraseConfigSnapshot));
              boardBaselines[n] = null;   // force full push — board NVS is blank
              populateUIFromConfig(n, boardConfigs[n]);   // re-sync DOM to wizard config
            }
            // The General fields as they were before the erase, as the wizard branch above and the flash path
            // (postFlashGeneralSnapshot) restore them: a pull meanwhile can have put the erased board's defaults
            // there, and this push would then send them - the default password and MACs - to a blank board.
            restoreGeneralDOMSnapshot(preEraseGeneralSnapshot);
            boardGo(n, { mode: 'configure' });
          })();
        }
      } else {
        termLog(n, 'Could not auto-reconnect — reconnect manually, then push config', 'err');
        showToast(`WCB ${n} did not come back — reconnect manually`, 'error');
      }
    } catch (e) {
      showToast(`Erase failed: ${e.message}`, 'error');
      termLog(n, `Erase error: ${e.message}`, 'err');
    }
    await _reshareAfterFlash(conn, n);   // catch-all: re-share (or clear the borrow flag) on any erase exit
    btn.disabled = false;
    btn.textContent = 'Push Config';
    _pushingBoards.delete(n);   // early exit — release the mesh-discovery hold
    return;
  }

  let _needsReboot = false;
  try {
    // If this push follows a flash/factory reset, restore the pre-flash general DOM
    // snapshot now so the correct network settings (password, MACs, WCBQ) are used.
    // The DOM may have drifted during the long flash operation.
    if (postFlashGeneralSnapshot[n]) {
      restoreGeneralDOMSnapshot(postFlashGeneralSnapshot[n]);
      delete postFlashGeneralSnapshot[n];
    }

    // Collect current UI state into config
    syncSerialUIToConfig(n);
    syncMaestrosToConfig(n);
    syncKyberToConfig(n);
    syncMP3ToConfig(n);
    syncHCRToConfig(n);
    syncDFPToConfig(n);
    syncWLEDsToConfig(n);
    autoComputeKyberTargets(n);   // derive targets from all boards' Maestros
    const config = boardConfigs[n];
    config.sequences     = getSequencesFromUI(n);
    const uiVariables    = getVariablesFromUI(n);
    if (uiVariables === null) {
      // Invalid variable name — getVariablesFromUI already showed the toast.
      // Abort before building the command string so the diff can't emit a
      // destructive VAR,CLEAR for a row that failed validation.
      boardPushOutcome[n].reason = 'invalid variable name — nothing was sent';
      btn.disabled = false;
      btn.textContent = 'Push Config';
      return;
    }
    const macOctets = _pushMacOctets(n);
    if (!macOctets) {
      boardPushOutcome[n].reason = 'invalid MAC octet — nothing was sent';
      btn.disabled = false;
      btn.textContent = 'Push Config';
      return;
    }
    const rowProblem = _pushRowProblem(n, config, boardBaselines[n]);
    if (rowProblem) {
      boardPushOutcome[n].reason = rowProblem.reason;
      btn.disabled = false;
      btn.textContent = 'Push Config';
      return;
    }
    config.variables     = uiVariables;
    config.espnowPassword = document.getElementById('g-password').value || 'change_me_or_risk_takeover';
    [config.macOctet2, config.macOctet3] = macOctets;
    config.meshChannel    = parseInt(document.getElementById('g-meshch')?.value) || 1;
    config.region         = document.getElementById('g-region')?.value || '01';
    config.chanSync       = (document.getElementById('g-chsync')?.value ?? 'on') !== 'off';
    config.delimiter      = document.getElementById('g-delimiter').value || '^';
    config.funcChar       = document.getElementById('g-funcchar').value  || '?';
    config.cmdChar        = document.getElementById('g-cmdchar').value   || ';';
    config.wcbQuantity    = parseInt(document.getElementById('g-wcbq').value) || 1;

    const fullPush  = !boardBaselines[n];
    const cmdString = WCBParser.buildCommandString(config, boardBaselines[n] ?? null, fullPush);

    if (!cmdString) {
      boardPushOutcome[n] = { ok: true, aborted: false, reason: 'no changes to push' };
      showToast('No changes to push', 'info');
      btn.disabled = false;
      btn.textContent = 'Push Config';
      return;
    }

    // Before anything is sent: the character changes must be ones the board takes in the order they arrive, and a
    // board still on ',' takes nothing until its delimiter has moved (_pushCharPlan).
    const charPlan = _pushCharPlan(config, boardBaselines[n]);
    if (charPlan.problem) {
      boardPushOutcome[n].reason = charPlan.problem;
      showToast(`WCB ${n}: ${charPlan.problem}. Nothing was sent.`, 'error', 15000);
      termLog(n, `Push refused, nothing sent: ${charPlan.problem}`, 'err');
      btn.disabled = false;
      btn.textContent = 'Push Config';
      return;
    }

    // A new number another board already has: the user decides (confirmWcbNumberTaken, Cancel by default), before
    // anything is sent - as through a relay. Renumbering is deliberate, so it is asked, never refused.
    if (boardBaselines[n] && boardBaselines[n].wcbNumber !== config.wcbNumber) {
      const taken = _renumberTaken(n, config.wcbNumber, null);
      if (taken && !(await confirmWcbNumberTaken(n, config.wcbNumber, taken))) {
        boardPushOutcome[n] = { ok: false, aborted: true, reason: `cancelled: ${taken} - nothing was sent` };
        termLog(n, `Push cancelled: ${taken}`, 'sys');
        btn.disabled = false;
        btn.textContent = 'Push Config';
        return;
      }
    }

    // ── Bootstrap: char-change commands must use the board's CURRENT funcChar ──
    // buildCommandString prefixes every command with the TARGET funcChar.  If the
    // user changed funcChar / delimiter / cmdChar, the board still speaks the OLD
    // char when the push starts, so the prefixed commands are silently ignored.
    // Fix: send DELIM, CMDCHAR, FUNCCHAR first, in that order, behind the current (baseline)
    // char, so the board switches over before the rest of the push arrives - the plan's commands.
    // FUNCCHAR must be LAST — the board switches its parser immediately on receipt,
    // so any bootstrap command after it would need the NEW prefix, not the current one.
    // Setting it back to '?' IS now supported: the firmware exempts FUNCCHAR,/CMDCHAR, from the
    // trailing-'?' help shortcut, so `xFUNCCHAR,?` reaches the setter. Suppressing it used to
    // leave the board on the old char while the rest of the push went out with '?' —
    // unrecognised, so the board sprayed every command to its serial ports and over the mesh.
    if (charPlan.commands.length) {
      let switched = true;
      for (const cmd of charPlan.commands) {
        termLog(n, cmd, 'in');
        // These char-change commands gate every command that follows, so a
        // dropped one breaks the whole push. ACK-pace them with one retry.
        let r = await conn.sendAndAwaitIdle(cmd, { quietMs: 250, hardTimeoutMs: 4000 });
        if (!r.ok) {
          termLog(n, `No response to "${cmd}" — retrying`, 'sys');
          r = await conn.sendAndAwaitIdle(cmd, { quietMs: 250, hardTimeoutMs: 4000 });
          if (!r.ok) { switched = false; termLog(n, `Still no response to "${cmd}" — board may not have applied it`, 'err'); }
        }
      }
      // The board speaks the new characters from here on, but its baseline keeps the old ones until the verify pull
      // replaces it - after a reboot and a reconnect, on a push that reboots. Record the switch for the commands sent
      // to it at once meanwhile (_liveChar): Push All's relay reboot, the mesh poll. Never into the baseline, which the
      // next push diffs against. An unanswered switch leaves the board's characters unknown, so the baseline's stand.
      if (switched) {
        boardBootChars[n] = { funcChar: config.funcChar, delimiter: config.delimiter, cmdChar: config.cmdChar,
                              over: boardBaselines[n] };
      }
    }

    // Split on delimiter+funcChar boundary (e.g. "^?") rather than every "^",
    // so that sequence values containing "^" (chained device commands) are not torn
    // apart.  Each split piece after the first needs the funcChar re-prepended.
    const funcChar = config.funcChar || '?';
    const delim    = config.delimiter || '^';
    const rawParts = cmdString.split(delim + funcChar);
    const commands = rawParts.map((p, i) => (i === 0 ? p : funcChar + p).trim()).filter(Boolean);
    // ACK-paced send: wait for the board to respond and go idle (including any
    // blocking NVS flash commit) before sending the next command, instead of a
    // blind fixed delay that could overrun the UART RX buffer mid-commit and
    // silently drop a setting. One retry per command if no response arrives.
    let _pushFullyAcked = true;
    const _pushTotal = commands.length;
    let _pushDone = 0;
    // A push commits the current controller/role state — drop the switch-undo
    // history so a later controller change starts a fresh clean slate.
    controllerRoleHistory = { navicore: null, kyber: null };
    setFlashUI(n, true);                                          // reuse the board progress bar
    setFlashStatus(n, `Pushing configuration… (${_pushTotal} settings)`);
    for (const cmd of commands) {
      termLog(n, cmd, 'in');
      let r = await conn.sendAndAwaitIdle(cmd, { quietMs: 250, hardTimeoutMs: 5000 });
      if (!r.ok) {
        termLog(n, `No response to "${cmd}" — retrying`, 'sys');
        r = await conn.sendAndAwaitIdle(cmd, { quietMs: 250, hardTimeoutMs: 5000 });
      }
      if (!r.ok) {
        _pushFullyAcked = false;
        termLog(n, `No response to "${cmd}" after retry — config may be incomplete`, 'err');
      }
      reportPushProgress(n, ++_pushDone, _pushTotal);
    }
    setFlashUI(n, false);                                         // hide the bar once all settings are sent
    // Every command was sent; _pushFullyAcked says whether the board answered them all.
    boardPushOutcome[n] = { ok: _pushFullyAcked, aborted: false,
                            reason: _pushFullyAcked ? '' : 'some settings got no response after retry' };

    _needsReboot = commandStringNeedsReboot(cmdString, funcChar, delim);
    if (_needsReboot) {
      if (!skipReboot) {
        // ── Reboot path ─────────────────────────────────────────────────
        await sleep(1500);   // allow board time to finish all NVS writes before rebooting
        // Flag before sending — prevents _startReading from racing if the board
        // disconnects before closeForReconnect() can set _connected=false.
        conn._rebootManaged = true;
        await conn.send(`${funcChar}reboot\r`);
        termLog(n, `${funcChar}reboot`, 'in');

        updateBoardStatusBadge(n, 'configured');
        showToast(`WCB ${n} configured — rebooting…`, 'success');

        // Close our side immediately — this cancels any pending reader.read() so
        // _startReading exits cleanly (sees _connected=false, skips its own reconnect).
        // Then we manage the reconnect ourselves in the background.
        if (conn._shared) {
          // Shared-hub path: the hub owns the port, and a UART-bridge WCB gateway keeps
          // USB up through a SOFTWARE reboot — so there is nothing to close/reopen; the
          // hub's read loop just resumes on the same live port. Running the direct
          // closeForReconnect()+reconnect() here would operate on a portless shared conn
          // (this.port===null) and falsely report "did not come back". Stay Connected.
          conn._rebootManaged = false;
          termLog(n, 'Board rebooting on the shared port…', 'sys');
          // The verify pull the direct path runs after its reconnect - without it the baseline kept the values from
          // before this push, and the next push sent every change again and rebooted the board again (W-14).
          // The wizard does its own (wizardWatchForConnect), as on the direct path.
          if (!_wizardOpen) _pullAfterSharedReboot(n, conn);
        } else {
          await conn.closeForReconnect();
          updateConnectionUI(n, false);
          termLog(n, 'Board disconnected — attempting reconnect…', 'sys');

          // Fire-and-forget reconnect so the Go button re-enables right away.
          // In wizard context, wizardWatchForConnect polls isConnected() and
          // waits for this background reconnect to finish before marking ✓ Done.
          // Use 15 attempts × 2 s = up to 30 s — Mac USB re-enumeration can be
          // significantly slower than Windows for CH340/CP2102 adapters.
          (async () => {
            const reconnected = await conn.reconnect(15, 2000);
            if (reconnected) {
              updateConnectionUI(n, true);
              termLog(n, 'Reconnected after reboot', 'sys');
              showToast(`WCB ${n} reconnected`, 'success');
              if (!_wizardOpen) {
                // Wizard path: wizardWatchForConnect does its own verify pull.
                // Only auto-pull when wizard is not in control.
                termLog(n, 'Auto-pulling config…', 'sys');
                setTimeout(() => boardPull(n), 3000);
              }
            } else {
              termLog(n, 'Could not auto-reconnect — reconnect manually', 'err');
              showToast(`WCB ${n} did not come back — reconnect manually`, 'error');
            }
          })();
        }

      } else {
        // ── Deferred-reboot path — boardGoAll sends the reboot explicitly ──
        // Config is applied; connection stays open so the relay can forward
        // MGMT reboot commands to remote boards before it goes down itself.
        // Do NOT advance boardBaselines optimistically — the post-reboot
        // reconnect+pull establishes the verified baseline from real NVS
        // state. If left stale, a re-push only re-sends idempotent diffs
        // (safe); a falsely-advanced baseline would instead hide an
        // unapplied setting behind "No changes to push".
        updateBoardStatusBadge(n, 'configured');
        termLog(n, 'Config applied — reboot queued by Push All…', 'sys');
        showToast(`WCB ${n} configured`, 'info');
      }

    } else {
      // ── No-reboot path ────────────────────────────────────────
      // All sent commands took effect immediately and were ACK-paced, so the
      // board has already finished every NVS commit by the time we get here —
      // the verify pull no longer races in-flight writes. Do NOT advance the
      // baseline optimistically; let boardPull() set it from the board's real
      // post-push state so any dropped setting stays a visible pending diff
      // instead of being masked as "No changes to push".
      updateBoardStatusBadge(n, _pushFullyAcked ? 'configured' : 'error');
      if (_pushFullyAcked) {
        termLog(n, 'Config applied (no reboot needed) — verifying…', 'sys');
        showToast(`WCB ${n} configured`, 'success');
      } else {
        termLog(n, 'Some commands got no response — verifying actual board state…', 'err');
        showToast(`WCB ${n}: some settings may not have applied — re-pull to check`, 'error');
      }
      setTimeout(() => boardPull(n), 300);
    }

    // If the pushed config contained remote PWM outputs (W<n>S<port>), the
    // firmware sent ?MAP,PWM,OUT,S<port> to those WCBs via ESP-NOW.  That
    // command takes effect immediately (no reboot), but we still need to re-
    // pull those boards so the config tool reflects the updated state.
    const remoteWcbNums = new Set();
    for (const m of cmdString.matchAll(/W(\d+)S\d+/gi)) {
      remoteWcbNums.add(parseInt(m[1], 10));
    }
    for (const wcbNum of remoteWcbNums) {
      const remoteIdx = Object.keys(boardConnections).find(
        idx => boardConfigs[idx]?.wcbNumber === wcbNum
      );
      if (remoteIdx !== undefined && boardConnections[remoteIdx]?.isConnected()) {
        termLog(n, `Refreshing WCB ${wcbNum} config (remote PWM output updated)…`, 'sys');
        setTimeout(() => boardPull(remoteIdx), 2500);
      }
    }

  } catch (e) {
    boardPushOutcome[n] = { ok: false, aborted: false, reason: e.message };
    showToast(`Push failed: ${e.message}`, 'error');
    termLog(n, `Push error: ${e.message}`, 'err');
  } finally {
    _pushingBoards.delete(n);   // release the mesh-discovery hold on every exit path
  }

  btn.disabled = false;
  btn.textContent = 'Push Config';
  return _needsReboot;
}

function updateConnectionUI(n, connected) {
  // Don't clobber a remote connection's UI with a spurious direct-disconnect event.
  // clearRemoteConnected() always deletes remoteRelayForBoard[n] first, so this
  // guard only fires for unintended callers (e.g. boardAutoDetect timing out).
  if (!connected && remoteRelayForBoard[n] !== undefined) return;

  // While a flash is in progress, suppress the "Not connected / Connect" state —
  // show "Flashing…" instead so the header doesn't look broken mid-update.
  if (!connected && _boardFlashing[n]) {
    const label   = document.getElementById(`b${n}-conn-label`);
    const connBtn = document.getElementById(`b${n}-btn-connect`);
    if (label)   label.textContent   = 'Flashing…';
    if (connBtn) { connBtn.textContent = 'Flashing…'; connBtn.classList.remove('btn-primary', 'btn-danger', 'btn-detecting'); connBtn.classList.add('btn-flashing'); }
    return;
  }

  document.getElementById(`b${n}-dot`)?.classList.toggle('connected', connected);
  const label = document.getElementById(`b${n}-conn-label`);
  if (label) label.textContent = connected ? 'Connected' : 'Not connected';
  const pullBtn     = document.getElementById(`b${n}-btn-pull`);
  const goBtn       = document.getElementById(`b${n}-btn-go`);
  const connBtn     = document.getElementById(`b${n}-btn-connect`);
  const eraseBtn    = document.getElementById(`b${n}-btn-erase`);
  const identifyBtn = document.getElementById(`b${n}-btn-identify`);
  const etmCharBtn  = document.getElementById(`b${n}-btn-etm-char`);
  const statsBtn    = document.getElementById(`b${n}-btn-stats`);
  if (pullBtn)     { pullBtn.disabled = !connected; if (!connected) pullBtn.textContent = 'Pull Config'; }
  if (goBtn)       goBtn.disabled       = !connected;
  if (eraseBtn)    eraseBtn.disabled    = !connected;
  if (etmCharBtn)  etmCharBtn.disabled  = !connected;
  if (statsBtn)    statsBtn.disabled    = !connected;
  if (identifyBtn) identifyBtn.disabled = !connected;
  updateHCRStatusBtn(n);
  if (connBtn) {
    connBtn.disabled = false;
    connBtn.classList.remove('btn-flashing');
    connBtn.textContent = connected ? 'Disconnect' : 'Connect';
    connBtn.classList.toggle('btn-primary', !connected);
    connBtn.classList.toggle('btn-danger',   connected);
    if (!connected) connBtn.classList.remove('btn-detecting');
  }
  updateBoardStatusBadge(n, connected ? 'connected' : 'default');
  updateSequencePlayButtons(n);
  updateVariableButtons(n);

  // Create pane on first connect; update dot/input state on any connect/disconnect
  if (connected) ensureTerminalPane(n);
  updateTerminalPaneDot(n, connected);
  if (connected) updatePaneVisibilityChip(n);

  // A relay slot has no board section — refresh its dedicated card's status dot instead.
  if (_relaySlots.has(n)) renderRelayCard(n);
}

// ─── Remote Management ────────────────────────────────────────────

// Sends a MGMT FRAG command to the relay board via USB serial.
//
// Single-chunk commands (totalChunks=1, which is every tools-page command)
// are now routed through ETM on the relay side — the relay's handleMgmtForward()
// detects totalChunks==1 and calls sendESPNowMessage(target, payload, true),
// giving unicast + ACK + retry for free.  The `times` parameter is therefore 1.
//
// Multi-chunk push config uses the existing broadcast path and is not called
// through this helper (it has its own send loop).
//
//   relayConn  — the relay board's connection object
//   mgmtCmd    — the full command string WITHOUT the trailing \r
//   relaySlot  — passed to termLog on the first send; pass null to skip logging
//   times      — left at 1; ETM handles reliability on the firmware side
//   gapMs      — milliseconds between sends (unused when times=1)
async function sendMgmtReliable(relayConn, mgmtCmd, relaySlot, times = 1, gapMs = 300) {
  for (let i = 0; i < times; i++) {
    await relayConn.send(mgmtCmd + '\r');
    if (i === 0 && relaySlot != null) termLog(relaySlot, mgmtCmd, 'in');
    if (i < times - 1) await new Promise(r => setTimeout(r, gapMs));
  }
}

// Install a persistent ETM listener on a relay board's serial stream.
// Parses "[ETM] WCBn came ONLINE" / "[ETM] WCBn went OFFLINE" and drives
// the connected dot for whichever remote boards are behind that relay.
function installEtmListener(relayN) {
  if (_etmCallbacks[relayN]) return;            // already registered
  const relayConn = boardConnections[relayN];
  if (!relayConn) return;

  const cb = (line) => {
    const onlineMatch  = line.match(/\[ETM\] WCB(\d+) came ONLINE/);
    const offlineMatch = line.match(/\[ETM\] WCB(\d+) went OFFLINE/);
    // Not for a board being pushed right now: its pull would replace the config the push is sending - a two-step
    // renumber's restart announces the board under its new number mid-push. A restart after the push announces it again.
    const edgeSlot = (m) => _slotForWcbNumber(parseInt(m[1])) ?? parseInt(m[1]);
    if ((onlineMatch || offlineMatch) && _pushingBoards.has(edgeSlot(onlineMatch || offlineMatch))) return;
    // The line names a board NUMBER; everything below is keyed by slot. They differ for a board whose slot has not
    // followed a renumber (_moveRemoteBoardToNumber keeps it where it is when the new slot is taken).
    if (onlineMatch) {
      const bn = edgeSlot(onlineMatch);
      // Any in-flight wireless OTA owns the relay link: a config pull triggered
      // here (even for a DIFFERENT board) would fight the OTA stream for the
      // same relay USB bandwidth + ESP-NOW airtime. DEFER the edge (record it)
      // rather than drop it — a board that reboots mid-OTA still gets reconciled
      // when the transfer finishes (ETM edges are one-shot; nothing replays them).
      if (_otaInProgress.size > 0) {
        if (remoteRelayForBoard[bn] === relayN) _suppressedEtmEdges.add(bn);
        return;
      }
      if (remoteRelayForBoard[bn] === relayN) {
        document.getElementById(`b${bn}-dot`)?.classList.add('connected');
        // Board announced itself — pull fresh config to confirm reachability and update state
        updateBoardStatusBadge(bn, 'remote');
        remoteBoardPull(relayN, bn);
        // Re-establish the remote terminal session regardless of whether the
        // config pull succeeds.  The pull callback also calls this on success,
        // but if the pull times out (e.g. board still booting) the terminal
        // would stay silent.  Sending RTERM,START twice is idempotent — the
        // board just re-sets _relayWCB to the same value.
        // ETM retry means we don't need to wait for a "fully booted" delay.
        startRemoteTermSession(relayN, bn);
      }
    } else if (offlineMatch) {
      const bn = edgeSlot(offlineMatch);
      // Offline edges are EXPECTED noise while an OTA saturates the channel —
      // defer (record) rather than toast/badge/pull until the transfer finishes.
      if (_otaInProgress.size > 0) {
        if (remoteRelayForBoard[bn] === relayN) _suppressedEtmEdges.add(bn);
        return;
      }
      if (remoteRelayForBoard[bn] === relayN) {
        document.getElementById(`b${bn}-dot`)?.classList.remove('connected');
        // Guard: don't stack pulls if a verification is already running
        const badge = document.getElementById(`b${bn}-status-badge`);
        const alreadyVerifying = badge?.classList.contains('badge-yellow');
        if (!alreadyVerifying) {
          showToast(`⚠️ WCB ${bn}: ETM timeout — verifying reachability…`, 'warning', 4000);
          updateBoardStatusBadge(bn, 'retrying');
          remoteBoardPull(relayN, bn);
        }
      }
    }
  };

  relayConn.onData(cb);
  _etmCallbacks[relayN] = cb;
}

function removeEtmListener(relayN) {
  const cb = _etmCallbacks[relayN];
  if (!cb) return;
  const relayConn = boardConnections[relayN];
  if (relayConn) {
    relayConn._dataCallbacks = relayConn._dataCallbacks.filter(c => c !== cb);
  }
  delete _etmCallbacks[relayN];
}

// A relay push, a session at a time (WCBParser.planRelayPush, docs/MGMT_RELAY.md §10). Chunks are cut by UTF-8 BYTES
// (WCBParser.utf8Chunks): the relay counts bytes, and a 179-character chunk holding an 'é' was refused there.
function fragmentString(str, chunkSize) {
  return WCBParser.utf8Chunks(str, chunkSize);
}

// The most chunks ONE command may take through relayN to board n, where it is longer than one session: a long
// ?SEQ,SAVE (up to 4025 characters, 23 chunks). Read from the capability tags each WCB advertises about itself
// (WCBParser.relayLongChunks; _meshSeen, from the ?WDP,DUMP rows): a WCB that takes one as a target says "mgmt.rx24" -
// every ESP32-S3 on the firmware that sends tags, and a classic ESP32 since it saves from the queued line (2026-10-24;
// it said "mgmt.fwd24", forwarding 24 but taking 16, the day before); a WcbMgmt relay (NaviCore, MgmtRelay) forwards
// any count. 0 = one session at most, as before - and so for a board or relay whose tags no dump has shown yet, as for
// firmware that sends none.
// Whether board n saves a ?SEQ,SAVE of the whole 3,999 characters the store takes. An ESP32-S3 (HW 3.1, 3.2) always
// did; a classic ESP32 (HW 1.0, 2.x) does from the firmware that saves from the queued line (2026-10-24), which says
// so with "mgmt.rx24" in its WDP row - before it, about 7x a value's length in heap stopped it near 2,400 characters.
// The Sequence Builder warns only where this is false (seq-builder.js sbAnalyze).
function boardTakesLongSave(n) {
  const cfg = boardConfigs[n] || {};
  if (+cfg.hwVersion === 31 || +cfg.hwVersion === 32) return true;
  const tags = _meshSeen.get(+(cfg.wcbNumber || n))?.capTags || '';
  const m = /(^|\s)mgmt\.rx(\d+)(\s|$)/.exec(tags);
  return !!m && +m[2] >= 23;
}

function _relayLongChunks(relayN, n) {
  const relay = boardConfigs[relayN];
  const targetNum = boardBaselines[n]?.wcbNumber || boardConfigs[n]?.wcbNumber || n;
  const relayNum  = relay?.wcbNumber || relayN;
  return WCBParser.relayLongChunks(_meshSeen.get(+targetNum)?.capTags, _meshSeen.get(+relayNum)?.capTags,
                                   { relayForwardsAny: !!relay?.isRelay, maxChunks: MGMT_MAX_CHUNKS });
}

// Who else answers to newNum, in words, or '' when nothing the Wizard knows says another device has it: the relay's
// own number, another slot's pulled or connected board, a live ?WDP,DUMP row for that number (_meshSeen, heard
// within its TTL). A board given a number another one has shares that board's radio address (02:..:<n>) until one
// of them is renumbered, so the push asks first (confirmWcbNumberTaken) - by USB or through a relay, one session or
// two. relayN null: a USB push.
function _renumberTaken(n, newNum, relayN) {
  const num = +newNum;
  if (relayN != null && +(boardConfigs[relayN]?.wcbNumber || relayN) === num) return `WCB ${num} is the relay's own number`;
  for (const k of Object.keys(boardConfigs)) {
    if (+k === +n || (relayN != null && +k === +relayN)) continue;
    const pulled = boardBaselines[k]?.wcbNumber === num;
    const live   = boardConnections[k]?.isConnected?.() && boardConfigs[k]?.wcbNumber === num;
    if (pulled || live) return `WCB ${num} is already a board here (slot ${k})`;
  }
  const seen = _meshSeen.get(num);
  if (seen?.live) return `WCB ${num} is already on the mesh (${seen.client ? 'a client device' : 'a WCB'} heard by WDP)`;
  return '';
}

// Ask before giving board n a number another device has (taken: _renumberTaken's words). Resolves true only for the
// "Push anyway" button: Cancel, Escape, Enter (Cancel has the focus) and a click outside all keep both boards as
// they are. twoSteps: a relay push that goes in two steps, whose rest is addressed to that number.
function confirmWcbNumberTaken(n, newNum, taken, { twoSteps = false } = {}) {
  return new Promise((resolve) => {
    const body = document.getElementById('wcb-number-taken-body');
    if (body) body.innerHTML = `
      <p>This push gives <strong>WCB ${n}</strong> the number <strong>${newNum}</strong>, but ${_wdpEsc(taken)}.</p>
      <p>Two boards on one number share one radio address. Until one of them is given another number, the mesh cannot
      tell them apart: commands for WCB ${newNum} reach both or neither, and each can be taken for the other.</p>
      ${twoSteps ? `<p>This push goes in two steps: after the restart, the rest of it is addressed to WCB ${newNum},
      so the other board may take it too.</p>` : ''}
      <p style="margin-top:10px">Cancel leaves both boards as they are. Push anyway only if you are about to give the
      other board a new number as well.</p>`;
    const modal   = document.getElementById('wcb-number-taken-modal');
    const okBtn   = document.getElementById('wcb-number-taken-confirm');
    const noBtn   = document.getElementById('wcb-number-taken-cancel');
    if (!modal || !okBtn || !noBtn) { resolve(false); return; }
    const done = (v) => {
      modal.classList.remove('open');
      okBtn.onclick = noBtn.onclick = modal.onclick = null;
      modal.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); done(false); }
      else if (e.key === 'Enter' && document.activeElement !== okBtn) { e.preventDefault(); done(false); }
    };
    okBtn.onclick = () => done(true);
    noBtn.onclick = () => done(false);
    modal.onclick = (e) => { if (e.target === modal) done(false); };
    modal.addEventListener('keydown', onKey, true);
    modal.classList.add('open');
    noBtn.focus();
  });
}

// How long step 2 of a two-step renumber waits to hear the board under its new number: its restart waits for 4 s of
// quiet (20 s at most, rule 11), a boot takes about 5 s and its first WDP advert follows ~1.6 s later.
let _renumberReturnMs = 45000;
const RENUMBER_POLL_MS = 2000;

// After step 1 of a two-step renumber (sent at sentAt): poll relayN's ?WDP,DUMP until it has a WCB row for num heard
// since then (AGE no older than the time since sentAt), or _renumberReturnMs passes -> true / false. Before its restart
// the board's adverts carry the new number from the old address, which every receiver drops (the sender-MAC binding),
// so a fresh row means the board is back under the new number - or, if the user confirmed a number another board has,
// that board. Every relay answers ?WDP,DUMP: a WCB from its neighbour table, a WcbMgmt relay from WCB_Client's.
async function _awaitBoardAs(relayN, num, sentAt) {
  const deadline = sentAt + _renumberReturnMs;
  while (Date.now() < deadline) {
    const conn = boardConnections[relayN];
    if (!conn?.isConnected()) return false;
    while (_meshDiscoverBusy && Date.now() < deadline) await sleep(200);   // one ?WDP,DUMP on the relay at a time
    try {
      const raw   = await conn.sendAndCollect(`${_relayFuncChar(relayN)}WDP,DUMP`, 4000, '[WDP:END');
      const nodes = parseWdpDump(raw).nodes;
      _noteMeshDump(nodes);
      const since = (Date.now() - sentAt) / 1000;
      if (nodes.some((nd) => nd.n === +num && !nd.client && nd.live && nd.age <= since)) return true;
    } catch (_) { /* the next poll asks again */ }
    await sleep(RENUMBER_POLL_MS);
  }
  return false;
}

// Numbers a board left by a relay renumber: { to, at }. The relay (and every other board) keeps the old number's WDP
// row - stale, never forgotten - so a row for it not heard since the move is the moved board's leftover, not a board:
// it must not surface a section of its own or count as taken (_rowLeftByRenumber). A fresh one is a board again.
const _renumberedAway = new Map();
function _rowLeftByRenumber(nd) {
  const r = nd && _renumberedAway.get(nd.n);
  if (!r) return false;
  // Heard since the move (AGE is whole seconds, so a margin of one): a board answers to that number again.
  if (nd.age + 1 < (Date.now() - r.at) / 1000) { _renumberedAway.delete(nd.n); return false; }
  return true;
}

// A relay push that gave board n (slot n) the number num: the board shows once, under num. Its config, baseline, relay
// route, push outcome, terminal pane and mesh records move to slot num, and slot n is dropped (or, inside the WCBQ
// floor, left as an empty placeholder) - otherwise the mesh poll adds a section for num beside it, and the ETM
// listener, which goes by number, never finds the board under its new one. Kept where it is (with a toast) when slot
// num holds another board. Returns the slot the board is in.
function _moveRemoteBoardToNumber(n, num, relayN) {
  n = +n; num = +num;
  if (n === num) return n;
  const busy = boardConnections[num]?.isConnected?.() || !!boardBaselines[num] ||
               (remoteRelayForBoard[num] !== undefined && remoteRelayForBoard[num] !== relayN);
  if (busy) {
    showToast(`WCB ${n} now answers to ${num}, but slot ${num} holds another board, so it stays in slot ${n}. `
            + `Give one of them another number.`, 'warning', 10000);
    return n;
  }
  _rtermKeepAliveStop(n);
  boardConfigs[num]   = boardConfigs[n];
  boardBaselines[num] = boardBaselines[n];
  boardPushOutcome[num] = boardPushOutcome[n];   // slot n keeps its copy: a caller reads the slot it pushed
  delete boardConfigs[n];
  delete boardBaselines[n];
  delete remoteRelayForBoard[n];
  _meshBoards.delete(n);
  _meshBoards.add(num);
  _meshSeen.delete(n);
  _renumberedAway.delete(num);
  _renumberedAway.set(n, { to: num, at: Date.now() });
  reconcileBoardGrid();                    // builds section num from boardConfigs[num]; drops section n outside the floor
  if (document.getElementById(`section-board-${n}`)) {
    // Inside the WCBQ floor: an empty placeholder, as a slot nobody has been found on.
    boardConfigs[n] = WCBParser.createDefaultBoardConfig();
    boardConfigs[n].wcbNumber = n;
    populateUIFromConfig(n, boardConfigs[n]);
    updateConnectionUI(n, false);
  }
  populateUIFromConfig(num, boardConfigs[num]);
  migrateTerminalPane(n, num);
  setRemoteConnected(num, relayN);         // the route, the card, the ETM listener and the remote terminal
  updateBoardStatusBadge(num, 'configured');
  _refreshRouteHostDropdowns();
  termLog(relayN, `[Remote] WCB ${n} is now WCB ${num}: moved to slot ${num}`, 'sys');
  return num;
}

// The commands one relay session may carry: the target queues them all at once, from its WiFi task, and its command
// queue holds 200 (WCB.ino) - a session of more lost the rest.
const MGMT_PUSH_MAX_CMDS = 150;

// How long to wait after a session before the next: long enough for the target to run what it queued (a ?SEQ,SAVE or
// ?SEQ,CLEAR rewrites the sequence store, up to a few hundred ms on the 32 KB store; most commands take a few) and at
// least the 2 s after which a target gives up a session that lost a chunk (handleMgmtPacket's busy guard), so a lost
// chunk costs that session, never the next one too.
const RELAY_SESSION_GAP_MS = 2500;
function _relaySessionGap(session, funcChar = '?', seqMs = 250) {
  const seq = session.list.filter((c) => /^SEQ,(SAVE|CLEAR),/i.test(c.slice(funcChar.length))).length;
  return Math.max(RELAY_SESSION_GAP_MS, seq * seqMs + (session.cmds - seq) * 25);
}
// What one ?SEQ,SAVE may take on board n. A replace rewrites the whole store file (WCB_SeqStore.cpp fileRewrite), so the
// time scales with the store: 250 ms for the 32 KB one, four times that for the 120 KB one on wcbfs - extrapolated, not
// yet measured on the bench. A board that has not said which store it runs (behind a relay, seqStoreLimit) is taken for
// the large one when its firmware may have it: a gap too long costs seconds, one too short overflows its command queue.
function _relaySeqSaveMs(n) {
  const cap = seqStoreLimit(n);
  return !cap.sure || cap.bytes > SEQ_STORE_BYTES ? 1000 : 250;
}

// One session's chunks through the relay, MGMT_CHUNK_DELAY apart, under a session id of its own.
// A checked relay save (updateSequence): tries in all, and the wait before asking what the board holds. A save is
// stored within ~100 ms of its last chunk (the store's append); 1.5 s leaves room for a busy target.
const RELAY_SEQ_SAVE_TRIES    = 3;
const RELAY_SEQ_CHECK_DELAY_MS = 1500;

// What board targetWCB holds under key, asked through relayN (?MGMT,SEQGET; a value too long for one reply comes in
// parts the relay joins), against value -> 'ok' | 'different' | 'missing' | 'noreply'. Only a WCB relay answers.
async function _relaySeqCheck(relayConn, relayN, targetWCB, key, value) {
  const tag = `[MGMT:SEQVAL,${targetWCB}]${key},`;
  let raw = '';
  try {
    raw = await relayConn.sendAndCollect(`${_relayFuncChar(relayN)}MGMT,SEQGET,${targetWCB},${key}`, 8000, tag);
  } catch (_) { return 'noreply'; }
  const line = String(raw || '').split('\n').map((l) => l.replace(/\r$/, '').replace(/^\[TERM:\d+\]/, ''))
                                .find((l) => l.startsWith(tag));
  if (!line) return 'noreply';
  const rest = line.slice(tag.length);
  if (rest.startsWith('OK,')) return rest.slice(3) === value ? 'ok' : 'different';
  return 'missing';
}

async function _sendRelaySession(relayConn, relayN, targetWCB, session) {
  const sessionId = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
  const total = session.chunks.length;
  for (let i = 0; i < total; i++) {
    const cmd = `${_relayFuncChar(relayN)}MGMT,FRAG,${targetWCB},${sessionId},${i},${total},${session.chunks[i]}\r`;
    termLog(relayN, cmd.trim(), 'in');
    await relayConn.send(cmd);
    if (i < total - 1) await sleep(MGMT_CHUNK_DELAY);
  }
}

async function boardGoRemote(n, opts = {}) {
  const skipReboot  = opts.skipReboot  ?? false;
  const skipConfirm = opts.skipConfirm ?? false;
  const btn = document.getElementById(`b${n}-btn-go`);

  const relayN = remoteRelayForBoard[n];
  // boardGo already stamped { ok:false, aborted:true }; refine the reason on each abort so a
  // caller gating on the outcome can say WHICH stage failed.
  if (!relayN) { boardPushOutcome[n].reason = 'no relay set for this board';
                 showToast('No relay board set for this board', 'error'); return; }
  const relayConn = boardConnections[relayN];
  if (!relayConn?.isConnected()) { boardPushOutcome[n].reason = `relay WCB ${relayN} not connected`;
                                   showToast(`WCB ${relayN} (relay) not connected`, 'error'); return; }

  // Sync all UI state into the config object
  syncSerialUIToConfig(n);
  syncMaestrosToConfig(n);
  syncKyberToConfig(n);
  syncMP3ToConfig(n);
  syncHCRToConfig(n);
  syncDFPToConfig(n);
  syncWLEDsToConfig(n);
  autoComputeKyberTargets(n);
  const config = boardConfigs[n];
  if (!config) { boardPushOutcome[n].reason = 'no config for this board';
                 showToast('No config for this board', 'error'); if (btn) { btn.disabled = false; btn.textContent = 'Push Config'; } return; }

  config.sequences      = getSequencesFromUI(n);
  const uiVariables     = getVariablesFromUI(n);
  if (uiVariables === null) {
    // Invalid variable name — getVariablesFromUI already showed the toast.
    // Abort before the diff can emit a destructive VAR,CLEAR.
    boardPushOutcome[n].reason = 'invalid variable name — nothing was sent';
    if (btn) { btn.disabled = false; btn.textContent = 'Push Config'; }
    return;
  }
  const macOctets = _pushMacOctets(n);
  if (!macOctets) {
    boardPushOutcome[n].reason = 'invalid MAC octet — nothing was sent';
    if (btn) { btn.disabled = false; btn.textContent = 'Push Config'; }
    return;
  }
  const rowProblem = _pushRowProblem(n, config, boardBaselines[n]);
  if (rowProblem) {
    boardPushOutcome[n].reason = rowProblem.reason;
    if (btn) { btn.disabled = false; btn.textContent = 'Push Config'; }
    return;
  }
  config.variables      = uiVariables;
  config.espnowPassword = document.getElementById('g-password').value || 'change_me_or_risk_takeover';
  [config.macOctet2, config.macOctet3] = macOctets;
  config.meshChannel    = parseInt(document.getElementById('g-meshch')?.value) || 1;
  config.region         = document.getElementById('g-region')?.value || '01';
  config.chanSync       = (document.getElementById('g-chsync')?.value ?? 'on') !== 'off';
  config.delimiter      = document.getElementById('g-delimiter').value || '^';
  config.funcChar       = document.getElementById('g-funcchar').value  || '?';
  config.cmdChar        = document.getElementById('g-cmdchar').value   || ';';
  config.wcbQuantity    = parseInt(document.getElementById('g-wcbq').value) || 1;

  // Diff-based push: only send commands that differ from the pulled baseline
  const fullPush  = !boardBaselines[n];
  const cmdString = WCBParser.buildCommandString(config, boardBaselines[n] ?? null, fullPush);
  // Nothing to send is a legitimate success, not a failure — same as the direct path.
  if (!cmdString) { boardPushOutcome[n] = { ok: true, aborted: false, reason: 'no changes to push' };
                    showToast('Nothing to push — no changes detected', 'info'); if (btn) { btn.disabled = false; btn.textContent = 'Push Config'; } return; }

  // As on the direct path, and before the size check, the confirm or any send: character changes the board takes in
  // the order they arrive, from its own characters (_pushCharPlan). The relay push goes out as ONE session that the
  // target splits on its live delimiter, so a refused bootstrap here turned the whole push into a single command.
  const charPlan = _pushCharPlan(config, boardBaselines[n]);
  if (charPlan.problem) {
    boardPushOutcome[n].reason = charPlan.problem;
    showToast(`WCB ${n}: ${charPlan.problem}. Nothing was sent.`, 'error', 15000);
    termLog(relayN, `[Remote] Push for WCB ${n} refused, nothing sent: ${charPlan.problem}`, 'err');
    if (btn) { btn.disabled = false; btn.textContent = 'Push Config'; }
    return;
  }

  const funcChar    = config.funcChar  || '?';
  const delim       = config.delimiter || '^';
  const needsReboot = commandStringNeedsReboot(cmdString, funcChar, delim);

  // Embed ?reboot atomically at the end of the MGMT session payload when needed.
  // A MAC change (e.g. ?MAC,3,07) updates umac_oct2/3 in memory immediately on
  // the target board; any subsequent ESP-NOW packet arriving with the relay's old
  // src_addr is silently dropped by the firmware's MAC filter — making a separate
  // MGMT reboot session unreachable.  Appending the reboot to the same session
  // ensures the sequence is: config change → reboot, all inside one session
  // execution, with no ESP-NOW exchange in between.
  // The push as relay sessions (WCBParser.planRelayPush, docs/MGMT_RELAY.md §10). The relay forwards a session of at
  // most MGMT_MAX_CHUNKS chunks and a released target reassembles no more, so a push longer than one session goes as
  // several, each whole commands, the network and restart commands in the last; one fits one, in its own order, as
  // before. Planned BEFORE the network-group confirm and the character bootstrap below (F14, W-9): a push that cannot
  // be sent is refused before the user is asked to approve it and before a bootstrap switches the target's delimiter or
  // function identifier. Refused only for what cannot be carried at all (one command longer than this board and relay
  // take) - nothing is sent then.
  // Addressed to the number the board answers to NOW - its baseline's. A push that changes it (?WCB,<new>) used to go
  // to the new number, which the board only takes once that push runs, so it never arrived. A push that changes it
  // and needs more than one session goes in two steps (planRelayPush): ?WCB,<new> and ?reboot to the number it has
  // now; once the relay hears it under the new number (_awaitBoardAs), the rest to the new number (session.to 'new').
  const relayPushTarget = boardBaselines[n]?.wcbNumber || boardConfigs[n]?.wcbNumber || n;
  const relayNewTarget  = config.wcbNumber || relayPushTarget;
  const wcbChange       = !!boardBaselines[n] && boardBaselines[n].wcbNumber !== config.wcbNumber;
  const plan = WCBParser.planRelayPush(cmdString, {
    funcChar, delim, reboot: needsReboot && !skipReboot, chunkBytes: MGMT_CHUNK_SIZE, maxChunks: MGMT_MAX_CHUNKS,
    maxCmds: MGMT_PUSH_MAX_CMDS, longChunks: _relayLongChunks(relayN, n), wcbChange,
    restReboot: (rest) => !skipReboot && commandStringNeedsReboot(rest, funcChar, delim) });
  if (plan.problem) {
    boardPushOutcome[n].reason = `cannot be pushed via a relay: ${plan.problem}`;
    showToast(`WCB ${n}: this push cannot go via a relay — ${plan.problem}. Push it over USB.`, 'error', 12000);
    termLog(relayN, `[Remote] Refusing push for WCB ${n}: ${plan.problem}`, 'err');
    if (btn) { btn.disabled = false; btn.textContent = 'Push Config'; }
    return false;
  }
  const total = plan.sessions.reduce((t, x) => t + x.chunks.length, 0);

  // ── A new number another board already has: the user decides (confirmWcbNumberTaken, Cancel by default) ──
  // Not refused: renumbering is deliberate, and the user may be about to move the other board too. Asked before the
  // network-group confirm and the bootstrap, so Cancel sends nothing.
  if (wcbChange) {
    const taken = _renumberTaken(n, relayNewTarget, relayN);
    if (taken && !(await confirmWcbNumberTaken(n, relayNewTarget, taken, { twoSteps: plan.renumber }))) {
      boardPushOutcome[n] = { ok: false, aborted: true, reason: `cancelled: ${taken} - nothing was sent` };
      termLog(relayN, `[Remote] Push for WCB ${n} cancelled: ${taken}`, 'sys');
      if (btn) { btn.disabled = false; btn.textContent = 'Push Config'; }
      return false;
    }
  }

  // ── Network-group change guard ─────────────────────────────────────
  // MAC octets and password define the ESP-NOW network group.  After our
  // firmware fix, a board with mismatched octets can no longer communicate
  // with the relay at all — so pushing these changes to a single remote board
  // will silently brick that board's wireless connection until all other boards
  // are updated too.  Require an explicit click-through before proceeding.
  if (!skipConfirm && commandStringChangesNetworkGroup(cmdString, funcChar, delim)) {
    const confirmed = await confirmNetworkGroupChange(n, cmdString, funcChar, delim);
    if (!confirmed) {
      if (btn) { btn.disabled = false; btn.textContent = 'Push Config'; }
      return;
    }
  }

  // ── Bootstrap: char-change commands must reach the target in ITS CURRENT chars ──
  // The direct path does this at boardGo; the relay path had no equivalent, so changing a
  // delimiter or funcChar over a relay produced a chain the target could not parse. The
  // target splits the reassembled chain on its LIVE delimiter and dispatches each command
  // against its LIVE funcChar, so a chain written in the NEW characters is either taken as
  // one giant command (delimiter case — everything after the first token is dropped) or
  // ignored outright. Send DELIM / CMDCHAR / FUNCCHAR first, each as its own single-chunk
  // MGMT session in the chars the target still speaks; the main chain below then goes out in
  // the new ones (the chain then re-issues the same values harmlessly). FUNCCHAR goes LAST —
  // the target switches its parser the moment it lands. Placed AFTER the network-group
  // confirm so cancelling there cannot leave the board on a character set nothing else knows.
  // The commands are the plan's (charPlan, checked above), so what is sent is exactly what was
  // judged: the order, and the two-character ?D<x> a target still on ',' needs for its delimiter.
  {
    const bootstrap = charPlan.commands;
    if (bootstrap.length) {
      const bootTargetWCB = relayPushTarget;
      termLog(relayN, `[Remote] WCB ${n}: switching command characters before the push`, 'sys');
      for (const bcmd of bootstrap) {
        const bSession = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
        const wrapped  = `${_relayFuncChar(relayN)}MGMT,FRAG,${bootTargetWCB},${bSession},0,1,${bcmd}`;
        await sendMgmtReliable(relayConn, wrapped, relayN, 3, 250);   // unACKed hop — send 3×
        await sleep(400);   // let the target apply it before the next one changes the parser
      }
      // Deliberately do NOT write the new chars into boardBaselines[n] here. On success the
      // whole baseline is replaced with `config` below anyway; on FAILURE, recording them
      // would make the baseline claim a character set the board may never have received, and
      // the next attempt would skip this bootstrap and send a chain the target cannot parse.
      // Leaving the baseline stale means a failed push simply re-runs the bootstrap, which is
      // idempotent.
    }
  }

  if (btn) { btn.disabled = true; btn.textContent = 'Pushing…'; }

  const changeCount = cmdString.split('^').filter(Boolean).length;
  const changeLabel = fullPush ? 'full push' : `${changeCount} change${changeCount !== 1 ? 's' : ''}`;

  if (needsReboot && !skipReboot) {
    showToast(`⚠️ WCB ${n}: board will reboot after push — remote connection may be lost`, 'warning', 6000);
  }

  const sessions = plan.sessions;
  termLog(relayN, `[Remote] Pushing WCB ${n} config (${changeLabel}) — ${total} chunk(s)`
                + (sessions.length > 1 ? ` in ${sessions.length} sessions` : '')
                + (plan.renumber ? `: first the number ${relayNewTarget} and a restart to WCB ${relayPushTarget}, then `
                                 + `the rest to WCB ${relayNewTarget} once it is heard under that number` : ''), 'sys');

  let pushSucceeded = false, backAsNew = false;
  _pushingBoards.add(n);   // the 12 s mesh poll holds off: _awaitBoardAs reads the relay's ?WDP,DUMP itself
  try {
    // Route by the board's configured WCB NUMBER, not its UI slot — the two can differ
    // (auto-migration, relay setups). The single-chunk MGMT paths already resolve wcbNumber;
    // this multi-chunk push must match or a mismatched board's config lands on the wrong WCB.
    for (let s = 0; s < sessions.length; s++) {
      const sentAt = Date.now();
      await _sendRelaySession(relayConn, relayN, sessions[s].to === 'new' ? relayNewTarget : relayPushTarget, sessions[s]);
      if (sessions[s].restart) {
        // Step 1 is in: the board takes the new number and restarts once its queue has been quiet for 4 s. The rest
        // goes only once the relay hears it under the new number, at its new address.
        termLog(relayN, `[Remote] WCB ${relayPushTarget} takes the number ${relayNewTarget} and restarts — waiting `
                      + `for WCB ${relayNewTarget} on the mesh…`, 'sys');
        if (!(await _awaitBoardAs(relayN, relayNewTarget, sentAt))) {
          throw new Error(`WCB ${relayPushTarget} was given the number ${relayNewTarget} and told to restart, but WCB `
                        + `${relayNewTarget} was not heard through WCB ${relayN} within `
                        + `${Math.round(_renumberReturnMs / 1000)} s, so the rest of the push was not sent. Pull it `
                        + `(it is asked for as WCB ${relayNewTarget}) to see which number it answers to, then push again`);
        }
        termLog(relayN, `[Remote] WCB ${relayNewTarget} is back — sending the rest of the push`, 'sys');
        // It answers to the new number now: a push after a failed step 2 goes there, with the rest as its diff.
        if (boardBaselines[n]) boardBaselines[n].wcbNumber = relayNewTarget;
        backAsNew = true;
        continue;
      }
      // The target runs a session's commands from its queue: let it, and let a session that lost a chunk lapse
      // (_relaySessionGap), before the next one arrives.
      if (s < sessions.length - 1) await sleep(_relaySessionGap(sessions[s], funcChar, _relaySeqSaveMs(n)));
    }
    showToast(`WCB ${n}: ${changeLabel} sent via WCB ${relayN}`, 'success');
    termLog(relayN, `[Remote] All chunks sent for WCB ${n}`, 'sys');
    // Update baseline so the next push is diff-based against this state
    boardBaselines[n] = JSON.parse(JSON.stringify(config));
    pushSucceeded = true;
    boardPushOutcome[n] = { ok: true, aborted: false, reason: '' };
  } catch (e) {
    boardPushOutcome[n] = { ok: false, aborted: false, reason: e.message };
    showToast(`Remote push failed: ${e.message}`, 'error', 15000);
    termLog(relayN, `[Remote] Error: ${e.message}`, 'err');
  } finally {
    _pushingBoards.delete(n);
  }

  // Always restore the button — boardGoRemote has no other reset path
  if (btn) { btn.disabled = false; btn.textContent = 'Push Config'; }
  if (pushSucceeded) updateBoardStatusBadge(n, 'configured');
  // A renumbered board shows once, under its new number (_moveRemoteBoardToNumber): its slot, relay route, terminal
  // pane and mesh records follow it, so the mesh poll does not add a second section for it. Also when step 2 of a
  // two-step renumber failed: the board was heard under its new number.
  if ((pushSucceeded && wcbChange) || backAsNew) _moveRemoteBoardToNumber(n, relayNewTarget, relayN);

  return pushSucceeded && needsReboot;
}

// Pull config from a remote board via the relay's CONFIG_REQ/CONFIG_FRAG protocol.
// Sends ?MGMT,PULL,<n>,P to the relay. The ',P' asks for parts: a target whose reply is over 2912 characters
// (16 frags x 182, the most one relay message carries) sends it as [MGMT:CFGPART,n] lines instead of refusing. An
// old relay reads '<n>,P' as <n> (toInt / atoi) and sends a plain request, so the flag costs nothing there. What
// comes back is decoded by WCBParser.createPullCollector (parser.js has the line formats):
//   [MGMT:CONFIG,n]<reply>  a single reply, CRC-checked like a join -> the success path
//   K x [MGMT:CFGPART,n]    parts of one id, joined and CRC-checked -> the same success path with the joined text
//   [MGMT:CONFIG,n] empty   the target could not build the reply (out of heap) -> retried, reported at the end
//   [MGMT:CFGERR,n]         NOMEM / CHANGED / NOPARTS -> retried like a timeout; TOOBIG -> stop at once
//   a reply or join failing its CRC (or with no ^?CHK) -> retried, never stored (parts of two builds, a corrupted
//                           line). A legacy reply went unchecked until 2026-09-27 (W-7): a body cut short became the
//                           config AND the baseline, and the next push wrote the damage back (CLAUDE.md rule 15).
//   ... with U+FFFD in it   -> retried once; a second job's join failing the same way stops the pull (_pullNotUtf8).
//                           Every legacy reply counts as a job of its own.
// Each attempt waits PULL_TIMEOUT_MS, restarted by every NEW part, and the pull retries up to maxAttempts times
// (PULL_RETRY_MS apart), all inside PULL_DEADLINE_MS of the call.
// The timeout is short on purpose: a successful pull returns in well under a second,
// and the relay+target now send CONFIG_REQ/FRAG redundantly, so a dropped first frame
// should be rare — when it does happen we want to retry quickly, not stall ~15 s.
const MAX_PULL_ATTEMPTS = 3;
const PULL_TIMEOUT_MS   = 6000;
const PULL_RETRY_MS     = 2500;
// A cap on the whole cycle, counted from the call. Intellex's shim calls remoteBoardPull(slot, n, 1, 3, cb) behind a
// 45 s watchdog sized for 3 x 6 s + 2 x 2.5 s = 23 s, and then pulls the next board through the same relay. With the
// timer restarted per part, a failing parts pull grows with K (3 x (K x ~0.64 s + 6 s) + 5 s passes 45 s near
// K = 12), and that next board would land on a relay still busy with this one. Time queued behind other pulls on the
// relay counts too, because nothing else bounds it: a target that never answers holds the relay 6 s per attempt, so
// a pull called behind three of them first went on the air 18 s later, and a cap counted from that send ran out 58 s
// after the call, past the watchdog. A caller that asks for more than MAX_PULL_ATTEMPTS (the post-OTA pull asks for
// 12, sized for a board that is still rebooting) gets a full PULL_TIMEOUT_MS + PULL_RETRY_MS more per extra attempt,
// so its ~100 s budget is not cut to 40 s.
const PULL_DEADLINE_MS  = 40000;
// ...and a parts reply gets as long as its parts take, whatever their number and pace: every NEW part moves the cap out
// to (parts still to come) x PULL_PART_MS + PULL_TIMEOUT_MS from now, if that is later. Parts come ~0.65 s apart for a
// config of long sequences and ~1.26 s for 2,972 short ones (22 parts in 27.7 s, wizard.remote_pull_many_sequences: a
// part costs the target a walk of the config up to it). With one lost part and the retry, a pull like that ran past
// 40 s. A job is still bounded: K parts, each within PULL_TIMEOUT_MS of the one before.
const PULL_PART_MS      = 1500;

// One pull attempt on the air per relay. The relay reassembles ONE reply at a time and a new session wipes the one
// in progress (WCB.ino handleConfigFragPacket; WcbMgmt the same), so two targets answering through one relay at once
// can both lose - and a parts reply holds the relay for K x ~0.64 s per attempt, not ~0.64 s. Nothing upstream
// serialises pulls: the ETM came-ONLINE listener fires one per announcing board, the post-OTA reconciliation and the
// OTA'd board's own 12-attempt pull overlap, and Intellex moves on to the next board after its watchdog while a pull
// may still be retrying. So every attempt, a retry included, queues here; its PULL_TIMEOUT_MS starts only when it is
// sent, and the relay is freed on the attempt's outcome, so another board's attempt runs in our retry gap instead of
// colliding with it. Keyed by relay SLOT, and per tab: another tab sharing the port through the hub is not covered.
const _pullRelayQueues = {};   // { relaySlot: { active: ticket|null, waiting: [ticket] } }
// The live pull per target slot. Only the pull that owns this entry releases _pullingBoards (the dedup guard, which
// Intellex also reads by name): the post-OTA paths clear the guard by hand to force a fresh pull, and the older pull
// must not release the fresh one's guard when it ends. The older pull is settled (superseded) as the fresh one starts.
const _activePulls = new Map();   // { targetSlot: pull }

function _pullRelayPump(relayN) {
  const q = _pullRelayQueues[relayN];
  while (q && !q.active && q.waiting.length) {
    const ticket = q.waiting.shift();
    q.active = ticket;
    try {
      ticket.run();
    } catch (e) {
      console.error('[Remote] a pull attempt failed to start:', e);
      if (q.active === ticket) q.active = null;
    }
  }
}

// Queue a ticket ({ relayN, run }) to run when its relay has no attempt on the air. The caller keeps the ticket
// BEFORE queueing it: run() can start - and its pull end - before this returns.
function _pullRelayEnqueue(ticket) {
  const q = (_pullRelayQueues[ticket.relayN] ??= { active: null, waiting: [] });
  q.waiting.push(ticket);
  _pullRelayPump(ticket.relayN);
}

// Free the relay if this ticket holds it, or take the ticket out of the queue if it never ran. Idempotent.
function _pullRelayRelease(ticket) {
  const q = ticket && _pullRelayQueues[ticket.relayN];
  if (!q) return;
  if (q.active === ticket) q.active = null;
  else q.waiting = q.waiting.filter(t => t !== ticket);
  _pullRelayPump(ticket.relayN);
}

// onComplete(success:boolean) — optional, fired ONCE when this pull cycle fully
// settles (config parsed, or all retries exhausted). Lets a bulk caller
// (relayRouteAll) sequence pulls strictly one-at-a-time; retries thread the
// same callback through so it fires only on the final outcome.
// Intellex calls this by name with these same 5 positional arguments (intellex_shim.js routeMeshThroughBoard). The
// returned promise settles once attempt 1 is sent (rejecting if that send throws, as it always has), or when the
// pull ends before it could be sent; the OUTCOME only ever arrives through onComplete.
async function remoteBoardPull(relayN, targetN, attempt = 1, maxAttempts = MAX_PULL_ATTEMPTS, onComplete = null) {
  const relayConn = boardConnections[relayN];
  if (!relayConn?.isConnected()) {
    showToast('Relay board not connected', 'error');
    onComplete?.(false);
    return;
  }

  // Guard against duplicate pulls triggered by the double "[ETM] WCBn came ONLINE" on boot
  if (attempt === 1 && _pullingBoards.has(targetN)) {
    termLog(relayN, `[Remote] Pull for WCB${targetN} already in progress — skipping duplicate`, 'sys');
    onComplete?.(false);
    return;
  }
  const stale = _activePulls.get(targetN);
  if (stale) {
    termLog(stale.relayN, `[Remote] Earlier pull for WCB${targetN} superseded by a new one`, 'sys');
    _pullSettle(stale, false);
  }

  // The WCB number we ask for and accept. The reply carries the SOURCE board's number, and more than one
  // pull can be in flight on the same relay (post-OTA reconciliation fires one per deferred board, and the
  // ETM came-ONLINE listener can fire two within a second). Every live listener sees every line on that
  // relay's stream, so without this check the first reply to arrive was consumed by ALL of them — one
  // board's config written onto another board's slot, baseline and wcbNumber included. A later "Push
  // Config" on the victim slot then wrote the wrong board's settings to real hardware.
  const wantWCB = boardConfigs[targetN]?.wcbNumber || targetN;
  const pull = {
    relayN, targetN, wantWCB, attempt, maxAttempts, onComplete,
    collector: WCBParser.createPullCollector(wantWCB),
    deadlineMs: PULL_DEADLINE_MS + Math.max(0, maxAttempts - MAX_PULL_ATTEMPTS) * (PULL_TIMEOUT_MS + PULL_RETRY_MS),
    conn: null, onLine: null, ticket: null,
    onAir: false, settled: false, finished: false,
    attemptTimer: null, retryTimer: null, deadlineTimer: null, deadlineAt: 0, calledAt: Date.now(),
    notUtf8Id: null,   // the job id of the first join that held U+FFFD (_pullNotUtf8)
    firstSent: false, resolveFirst: null, rejectFirst: null,
  };
  const firstSend = new Promise((res, rej) => { pull.resolveFirst = res; pull.rejectFirst = rej; });
  pull.onLine = (line) => _pullOnLine(pull, line);
  _activePulls.set(targetN, pull);
  _pullingBoards.add(targetN);   // from the moment it is queued, not when it reaches the air
  // The cap runs from the call (PULL_DEADLINE_MS). Armed before the first attempt is queued: that attempt can settle
  // the pull before _pullQueueAttempt returns, and settling is what clears this timer.
  pull.deadlineAt = Date.now() + pull.deadlineMs;
  pull.deadlineTimer = setTimeout(() => _pullGiveUp(pull), pull.deadlineMs);
  _pullAttach(pull, relayConn);
  _pullQueueAttempt(pull);
  return firstSend;
}

// The listener lives for the whole pull, retry gaps and queue waits included, so a reply that arrives late (a parts
// job that outlived an attempt's timeout, a legacy reply to an attempt already given up on) still completes it.
// It follows the relay's connection object if that was replaced between attempts.
function _pullAttach(pull, conn) {
  if (pull.conn === conn) return;
  if (pull.conn) pull.conn._dataCallbacks = pull.conn._dataCallbacks.filter(cb => cb !== pull.onLine);
  pull.conn = conn;
  conn._dataCallbacks.push(pull.onLine);
}

function _pullQueueAttempt(pull) {
  pull.retryTimer = null;
  if (pull.settled) return;
  const ticket = { relayN: pull.relayN, run: () => { _pullSendAttempt(pull); } };
  pull.ticket = ticket;
  _pullRelayEnqueue(ticket);
  if (!pull.settled && !pull.onAir && pull.ticket === ticket) {
    termLog(pull.relayN, `[Remote] Pull for WCB${pull.targetN} queued — WCB${pull.relayN} is answering another pull`, 'sys');
  }
}

async function _pullSendAttempt(pull) {
  const { relayN, targetN, maxAttempts } = pull;
  const attempt = pull.attempt;
  if (Date.now() >= pull.deadlineAt) {
    // Its turn came as the cap ran out, before the deadline timer fired (timers due in the same instant, a background
    // tab's throttled timers): end it here rather than put a request on the air for a pull that is already over.
    _pullGiveUp(pull);
    return;
  }
  const relayConn = boardConnections[relayN];
  if (!relayConn?.isConnected()) {
    // The relay dropped between the call (or the last attempt) and this attempt's turn. Settle, never just return:
    // a retry that bailed here without releasing the guard left the board in _pullingBoards for good, and every
    // later pull was rejected as a "duplicate" - a relay that drops between a timeout and the retry does exactly that.
    showToast('Relay board not connected', 'error');
    _pullSettle(pull, false);
    return;
  }
  _pullAttach(pull, relayConn);
  pull.onAir = true;
  termLog(relayN, `[Remote] Requesting config from WCB${targetN} (attempt ${attempt}/${maxAttempts})…`, 'sys');
  showToast(attempt === 1
    ? `Pulling config from WCB${targetN} via WCB${relayN}…`
    : `Retrying pull from WCB${targetN} (attempt ${attempt}/${maxAttempts})…`, 'info');
  pull.attemptTimer = setTimeout(() => _pullAttemptFailed(pull, null), PULL_TIMEOUT_MS);

  // wantWCB: the board's known WCB number if already pulled; otherwise the slot (best guess)
  const pullRelayFc = _relayFuncChar(relayN);
  try {
    await relayConn.send(`${pullRelayFc}MGMT,PULL,${pull.wantWCB},P\r`);
  } catch (e) {
    // If the send itself throws (e.g. relay just disconnected), end the pull now: settling releases the
    // in-flight marker, so a subsequent ETM-online event can re-trigger the pull. Otherwise the slot is
    // permanently locked until the next page reload.
    if (pull.settled) return;
    termLog(relayN, `[Remote] Send to relay failed: ${e.message}`, 'err');
    updateBoardStatusBadge(targetN, 'error');
    _pullSettle(pull, false, e);
    return;
  }
  if (!pull.firstSent) { pull.firstSent = true; pull.resolveFirst(); }
}

function _pullOnLine(pull, line) {
  if (pull.settled) return;
  const r = pull.collector.feed(line);
  switch (r.kind) {
    case 'partial':
      // A NEW part is progress: this attempt is being answered, so it gets another PULL_TIMEOUT_MS. A duplicate is not.
      if (r.progress && pull.onAir) {
        clearTimeout(pull.attemptTimer);
        pull.attemptTimer = setTimeout(() => _pullAttemptFailed(pull, null), PULL_TIMEOUT_MS);
      }
      if (r.progress) _pullBudgetParts(pull, r.K, r.have);
      return;
    case 'legacy':
      _pullSucceeded(pull, r.body);
      return;
    case 'complete':
      termLog(pull.relayN, `[Remote] WCB${pull.targetN}: ${r.K} config parts joined, checksum OK`, 'sys');
      _pullSucceeded(pull, r.text);
      return;
    case 'empty':
      _pullAttemptFailed(pull, 'empty config response (out of memory on the target?)');
      return;
    case 'crcFail':
      // A join of parts carries its id; a single legacy reply does not. Neither is stored: the slot keeps its config
      // and baseline, and the attempt is retried.
      _pullAttemptFailed(pull, `config ${r.id ? 'parts' : 'reply'} failed the checksum — ${r.reason}`);
      return;
    case 'error':
      if (r.code === 'NOTUTF8') _pullNotUtf8(pull, r);
      else if (r.retryable) _pullAttemptFailed(pull, r.reason);
      else _pullFailNow(pull, r.reason);
      return;
    default:
      return;   // 'ignored': another board's reply, another tag, a malformed part
  }
}

// The attempt on the air ended without a config: a timeout (reason null) or a retryable reply. Frees the relay and
// retries after PULL_RETRY_MS, or reports the last reason once the attempts are used up. A retryable reply that
// arrives while no attempt is on the air belongs to an attempt already counted (the empty legacy reply a target
// sends after its CFGERR NOMEM, a late reply to a timed-out attempt), so it is not counted twice.
function _pullAttemptFailed(pull, reason) {
  if (pull.settled || !pull.onAir) return;
  const { relayN, targetN, attempt, maxAttempts } = pull;
  pull.onAir = false;
  clearTimeout(pull.attemptTimer);
  pull.attemptTimer = null;
  const ticket = pull.ticket;
  pull.ticket = null;
  _pullRelayRelease(ticket);
  if (attempt < maxAttempts) {
    updateBoardStatusBadge(targetN, 'retrying');
    termLog(relayN, reason
      ? `[Remote] Pull attempt ${attempt}/${maxAttempts}: ${reason} — retrying in ${PULL_RETRY_MS / 1000}s…`
      : `[Remote] Pull attempt ${attempt}/${maxAttempts} timed out — retrying in ${PULL_RETRY_MS / 1000}s…`, 'sys');
    pull.attempt = attempt + 1;
    pull.retryTimer = setTimeout(() => _pullQueueAttempt(pull), PULL_RETRY_MS);
  } else {
    const why = reason ? ` — ${reason}` : '';
    updateBoardStatusBadge(targetN, 'error');
    showToast(`WCB${targetN}: config pull failed after ${maxAttempts} attempts${why}`, 'error');
    termLog(relayN, `[Remote] Config pull from WCB${targetN} failed after ${maxAttempts} attempts${why}`, 'err');
    _pullSettle(pull, false);
  }
}

// A join that failed its CRC with U+FFFD in it (parser.js, code NOTUTF8). One such join has two possible causes: a
// byte lost on the way inside a multi-byte character, which is random (the next job's parts arrive whole), or bytes
// stored on the target that are not UTF-8 (a label typed from a Latin-1 terminal), which fail every job the same way.
// So the first is retried like any CRC failure, and a join from a SECOND job failing the same way stops the pull. The
// same job's parts delivered again prove nothing new: ignored, and the attempt on the air keeps waiting for its own.
function _pullNotUtf8(pull, r) {
  if (pull.notUtf8Id === null) {
    pull.notUtf8Id = r.id;
    _pullAttemptFailed(pull, r.reason);
  } else if (r.id !== pull.notUtf8Id) {
    _pullFailNow(pull, 'config text is not valid UTF-8 in two replies, so its checksum can never match - read it over USB');
  }
}

// A reply that no retry can change (CFGERR TOOBIG or a code this Wizard does not know, a config that is not UTF-8 in
// two jobs' replies): stop at once.
function _pullFailNow(pull, reason) {
  updateBoardStatusBadge(pull.targetN, 'error');
  showToast(`WCB${pull.targetN}: ${reason}`, 'error');
  termLog(pull.relayN, `[Remote] Config pull from WCB${pull.targetN} stopped: ${reason}`, 'err');
  _pullSettle(pull, false);
}

// A new part of a job of K, `have` of them in: the pull's cap moves out to cover the rest from now, if that is later.
function _pullBudgetParts(pull, K, have) {
  if (!(K > 0)) return;
  const until = Date.now() + Math.max(0, K - (have || 0)) * PULL_PART_MS + PULL_TIMEOUT_MS;
  if (until <= pull.deadlineAt) return;
  pull.deadlineAt = until;
  pull.deadlineMs = until - pull.calledAt;
  clearTimeout(pull.deadlineTimer);
  pull.deadlineTimer = setTimeout(() => _pullGiveUp(pull), until - Date.now());
}

function _pullGiveUp(pull) {
  if (pull.settled) return;
  const secs = Math.round(pull.deadlineMs / 1000);
  updateBoardStatusBadge(pull.targetN, 'error');
  showToast(`WCB${pull.targetN}: config pull gave up — no complete reply within ${secs} s`, 'error');
  // An attempt still waiting its turn says so: the time went to other boards' pulls on the relay, not to this target.
  const waiting = !pull.onAir && pull.ticket ? `, waiting for WCB${pull.relayN} to finish another pull` : '';
  termLog(pull.relayN, `[Remote] Config pull from WCB${pull.targetN} gave up after ${secs} s (attempt ${pull.attempt}/${pull.maxAttempts}${waiting})`, 'err');
  _pullSettle(pull, false);
}

function _pullSucceeded(pull, configStr) {
  // Listener and timers off first, then the config, then the guard and the callback: the order the legacy path
  // always had. _pullSettle repeats the detach, which is idempotent.
  _pullDetach(pull);
  let ok = false;
  try {
    ok = _applyRemotePulledConfig(pull.relayN, pull.targetN, configStr);
  } finally {
    _pullSettle(pull, ok);
  }
}

// Every way a pull ends goes through here: timers stopped, listener removed, relay freed, the dedup guard released
// (by the pull that owns it), onComplete fired exactly once. relayRouteAll awaits onComplete with no watchdog, and a
// pull left in _pullingBoards is "already in progress" to every later pull until a reload.
function _pullSettle(pull, ok, sendError = null) {
  _pullDetach(pull);
  _pullFinish(pull, ok, sendError);
}

function _pullDetach(pull) {
  pull.settled = true;
  pull.onAir = false;
  clearTimeout(pull.attemptTimer);
  clearTimeout(pull.retryTimer);
  clearTimeout(pull.deadlineTimer);
  pull.attemptTimer = pull.retryTimer = pull.deadlineTimer = null;
  if (pull.conn) pull.conn._dataCallbacks = pull.conn._dataCallbacks.filter(cb => cb !== pull.onLine);
  pull.conn = null;
}

function _pullFinish(pull, ok, sendError = null) {
  if (pull.finished) return;
  pull.finished = true;
  if (_activePulls.get(pull.targetN) === pull) {
    _activePulls.delete(pull.targetN);
    _pullingBoards.delete(pull.targetN);
  }
  if (!pull.firstSent) {
    pull.firstSent = true;
    if (sendError) pull.rejectFirst(sendError);
    else pull.resolveFirst();
  }
  const cb = pull.onComplete;
  pull.onComplete = null;
  try {
    cb?.(ok);
  } catch (e) {
    console.error('[Remote] a pull onComplete callback threw:', e);
  } finally {
    const ticket = pull.ticket;
    pull.ticket = null;
    _pullRelayRelease(ticket);
  }
}

// The remote-pull success path, for a single legacy reply and for joined parts alike, both CRC-checked by then.
// configStr is the reply without its [MGMT:...] tag: [VER:<fw>]<chain>^?CHK<crc>. It becomes the slot's config AND the
// baseline the next push diffs against. Returns true when stored; a parse failure is reported here and returns
// false. The caller releases _pullingBoards and fires onComplete.
function _applyRemotePulledConfig(relayN, targetN, configStr) {
  // Extract the [VER:<version>] prefix the config pull adds (configPullWalk, WCB.ino) and strip it
  // before handing the command string to the parser.
  let remoteFwVersion = null;
  const verMatch = configStr.match(/^\[VER:([^\]]+)\]/);
  if (verMatch) {
    remoteFwVersion = verMatch[1].trim();
    configStr = configStr.slice(verMatch[0].length);
  }

  try {
    const config = WCBParser.parseBackupString(configStr);

    // ── General settings: establish baseline on first pull, detect mismatches after ──
    const incomingGeneral = extractGeneralFields(config);
    if (!generalBaseline) {
      syncGeneralFromConfig(config);
      generalBaseline = { sourceBoard: config.wcbNumber || targetN, fields: incomingGeneral };
    } else {
      const mismatches = getGeneralMismatches(generalBaseline.fields, incomingGeneral);
      if (mismatches.length > 0 && !_wizardOpen && !isDefaultNetworkSettings(incomingGeneral)) {
        setTimeout(() => showGeneralMismatchModal(
          generalBaseline.sourceBoard, generalBaseline.fields,
          config.wcbNumber || targetN, incomingGeneral, mismatches
        ), 200);
      }
    }

    boardConfigs[targetN]   = config;
    boardBaselines[targetN] = JSON.parse(JSON.stringify(config));
    // Store the firmware version from the VER prefix (if present) and update display
    if (remoteFwVersion) {
      boardConfigs[targetN].fwVersion = remoteFwVersion;
      updateBoardSwVersionDisplay(targetN);
    }
    populateUIFromConfig(targetN, config);
    // Preserve remote badge and connection label (setRemoteConnected may have run before us)
    updateBoardStatusBadge(targetN, remoteRelayForBoard[targetN] ? 'remote' : 'configured');
    showToast(`Config pulled from WCB${targetN} (remote via WCB${relayN})`, 'success');
    termLog(relayN, `[Remote] Config received from WCB${targetN} (${configStr.length} chars)`, 'sys');
    // Enable the terminal input and debug buttons for this remote board
    ensureTerminalPane(targetN);
    updateTerminalPaneDot(targetN, true);
    updatePaneVisibilityChip(targetN);   // refresh label in case board switched USB→remote
    // Start the remote terminal session so WCB${targetN}'s Serial output is mirrored here
    startRemoteTermSession(relayN, targetN);
    return true;
  } catch (e) {
    updateBoardStatusBadge(targetN, 'error');
    showToast(`WCB${targetN}: config parse failed — ${e.message}`, 'error');
    termLog(relayN, `[Remote] Config parse error for WCB${targetN}: ${e.message}`, 'err');
    return false;
  }
}

// Terminal display for config replies, stateless. Every [MGMT:CONFIG,n] and [MGMT:CFGPART,n] line is shown as a
// length summary whether or not a pull is waiting for it: the text is a board's whole config, WiFi passphrase and
// mesh password (EPASS) included, and those sit in its first ~300 characters - inside part 1. This used to be a
// per-pull transform in one slot per connection that any finishing pull cleared, so an overlapping pull, a retry
// gap or a reply nobody asked for printed the raw text. [MGMT:CFGERR,n] lines carry no config: shown in full.
function _summariseMgmtConfigLine(line) {
  const m = /^\[MGMT:(CONFIG|CFGPART),[^\]]*\]/.exec(line);
  if (!m) return line;
  const body = line.slice(m[0].length);
  const part = m[1] === 'CFGPART' ? WCBParser.parseConfigPart(body) : null;
  return part
    ? `${m[0]} <part ${part.k}/${part.K} (id ${part.id}), ${part.data.length} chars received>`
    : `${m[0]} <${body.length} chars received>`;
}

// A line that answers a pull (config reply, part, pull error, sequence reply), bare or inside a mirrored board's
// [TERM:n]. The stats and ETM captures leave these out, direct and relayed alike: they keep every line their board
// prints for 5 s to 120 s, and a board that relays pulls prints parts of other boards' configs, WiFi passphrase and
// mesh password included, into the modal whose text users paste into bug reports.
const _PULL_REPLY_LINE_RE = /^(?:\[TERM:\d+\])?\[MGMT:(CONFIG|CFGPART|CFGERR|SEQ|SEQVAL),/;

// Convenience wrapper — uses the relay tracked for this board
function boardPullRemote(n) {
  const relayN = remoteRelayForBoard[n];
  if (!relayN) { showToast('No relay board set for this board', 'error'); return; }
  if (relayN === n) { showToast(`WCB${n} is the relay — connect directly`, 'error'); return; }
  remoteBoardPull(relayN, n);
}

// Manual retry after a failed remote pull — resets badge and starts a fresh attempt cycle
function boardRetryPull(n) {
  const relayN = remoteRelayForBoard[n];
  if (!relayN) { showToast('Board is no longer set as remote', 'error'); return; }
  updateBoardStatusBadge(n, 'remote');
  remoteBoardPull(relayN, n);
}

function syncGeneralFromConfig(config) {
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  // If the pulled quantity exceeds the collapsed range, expand the dropdown
  // first so the option exists before we try to select it.
  const wcbqSel = document.getElementById('g-wcbq');
  if (wcbqSel && config.wcbQuantity > WCB_SHOW_COLLAPSED) {
    populateWCBDropdown(wcbqSel, Math.max(config.wcbQuantity, WCB_MAX), config.wcbQuantity, true);
  }
  set('g-wcbq',      config.wcbQuantity);

  // Live mesh membership badge (PEERSLIVE telemetry — WCBQ floor + auto-joined).
  // Only shown when the pulled config carried the value (newer firmware).
  const plEl = document.getElementById('g-peerslive');
  if (plEl) {
    if (typeof config.livePeerCount === 'number' && config.livePeerCount >= 0) {
      plEl.textContent = `mesh: ${config.livePeerCount} live peer${config.livePeerCount === 1 ? '' : 's'}`;
      plEl.style.display = '';
    } else {
      plEl.style.display = 'none';
    }
  }

  set('g-password',  config.espnowPassword);
  set('g-mac2',      config.macOctet2);
  set('g-mac3',      config.macOctet3);
  set('g-meshch',    config.meshChannel || 1);
  set('g-region',    config.region || '01');
  set('g-chsync',    config.chanSync !== false ? 'on' : 'off');
  set('g-delimiter', config.delimiter);
  set('g-funcchar',  config.funcChar);
  set('g-cmdchar',   config.cmdChar);

  // Keep systemConfig.general in sync — el.value assignments above don't fire
  // oninput/onchange, so systemConfig.general would otherwise stay at its defaults.
  if (systemConfig?.general) systemConfig.general.wcbQuantity = config.wcbQuantity;
  if (systemConfig?.general) systemConfig.general.meshChannel = config.meshChannel ?? 1;
  _mirrorGeneral(() => {          // the board's own values: nothing pending (W-19)
    onGeneralPasswordChange();
    onGeneralMacChange();
    onGeneralCmdCharChange();
    onRegionChange();             // also re-marks the channel dropdown for the region
    onChanSyncChange();
  });

  const etmEl = document.getElementById('g-etm-enabled');
  if (etmEl) etmEl.checked = config.etm.enabled;
  // The details whether ETM is on or off: the board keeps them either way (its backup lists them), and every ETM input
  // runs onGeneralETMChange, which reads all six back - left at the page's defaults for a board pulled with ETM off,
  // the first ETM edit pushed those over the board's own values.
  set('g-etm-timeout', config.etm.timeoutMs);
  set('g-etm-hb',      config.etm.heartbeatSec);
  set('g-etm-miss',    config.etm.missedHeartbeats);
  set('g-etm-boot',    config.etm.bootHeartbeatSec);
  set('g-etm-count',   config.etm.messageCount);
  set('g-etm-delay',   config.etm.messageDelayMs);
  if (config.etm.enabled && appMode === 'advanced') document.getElementById('etm-detail').classList.add('visible');
  const chksmEl = document.getElementById('g-etm-chksm');
  if (chksmEl) chksmEl.checked = config.etm.checksumEnabled ?? true;
  // ...and into systemConfig.general.etm and every board, as the network fields above are: left at the page's
  // defaults there, an export wrote them into [GENERAL], and the next General edit's updateGeneralBaseline put them in
  // the baseline - so the next pull of the same board opened the keep/use modal over ETM values it never changed.
  _mirrorGeneral(() => {
    onETMToggle();
    onETMChecksumToggle();
    onGeneralETMChange();
  });

  // Controller (network-wide) — reflect the pulled board's value, then derive
  // which controller the segmented selector should show.
  if (systemConfig?.general) {
    systemConfig.general.specialPeer   = !!config.specialPeer;
    systemConfig.general.specialPeerId = config.specialPeerId ?? 20;
  }
  deriveControllerFromBoards();
  if (config.specialPeer) {
    systemConfig.general.controller = 'navicore';
  } else if (config.kyber && (config.kyber.mode === 'local' || config.kyber.mode === 'remote')
             && systemConfig.general.controller === 'none') {
    systemConfig.general.controller = 'kyber';
  }
  refreshControllerUI();
  refreshAllNavicoreStatus();
}

// ─── General DOM Snapshot ─────────────────────────────────────────
// Capture / restore the shared general-network DOM fields so that a
// boardPull() triggered on connect cannot clobber the wizard-applied
// values before the config push fires.

function captureGeneralDOMSnapshot() {
  const g = (id) => document.getElementById(id)?.value ?? '';
  return {
    password:  g('g-password'),
    mac2:      g('g-mac2'),
    mac3:      g('g-mac3'),
    meshch:    g('g-meshch'),
    region:    g('g-region'),
    chsync:    g('g-chsync'),
    wcbq:      g('g-wcbq'),
    delimiter: g('g-delimiter'),
    funcchar:  g('g-funcchar'),
    cmdchar:   g('g-cmdchar'),
    controller: (systemConfig?.general?.controller) || 'none',
    naviId:    g('g-navicore-id'),
  };
}

function restoreGeneralDOMSnapshot(snap) {
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  set('g-password',  snap.password);
  set('g-mac2',      snap.mac2);
  set('g-mac3',      snap.mac3);
  set('g-meshch',    snap.meshch);
  if (snap.region) set('g-region', snap.region);
  if (snap.chsync) set('g-chsync', snap.chsync);
  set('g-wcbq',      snap.wcbq);
  set('g-delimiter', snap.delimiter);
  set('g-funcchar',  snap.funcchar);
  set('g-cmdchar',   snap.cmdchar);
  if (snap.naviId) set('g-navicore-id', snap.naviId);
  if (systemConfig?.general && snap.controller) systemConfig.general.controller = snap.controller;
  refreshControllerUI();
  // Keep systemConfig.general in sync (mirrors what syncGeneralFromConfig does)
  onGeneralPasswordChange();
  onGeneralMacChange();
  onGeneralCmdCharChange();
  onRegionChange();
  onChanSyncChange();
}

// ─── Reboot Detection ─────────────────────────────────────────────
// Returns true if any command in the built string requires a board reboot
// to take effect, based on WCB firmware documentation and source code.
//
// Reboot-required:  HW, WCB (the number), MAC, WCBCH, REGION, WIFI (not WIFI,TOKEN), KYBER, MAESTRO,REMOTE,
//                   MAP PWM input (not OUT)
// Immediate effect: WCBQ (the firmware reconciles peers live - ?WCBQ, WCB.ino), EPASS, DELIM, FUNCCHAR, CMDCHAR,
//                   BAUD, LABEL, BCAST, MAESTRO, ETM, MAP SERIAL, MAP PWM OUT, SEQ, CHSYNC, WIFI,TOKEN
//
// Both checks read the chain command by command - split exactly as the push splits it, on delimiter + function
// identifier - and look only at each command's own verb. They used to match substrings of the whole chain, so a
// label or a sequence value passed for a command: '?LABEL,S1,My WCB, dome' holds 'WCB,', 'SHOW,' holds 'HW,', and
// so does ';S2HW,1' in a sequence - each pushed a reboot, or the network-group confirm, for nothing (W-8).
function _chainCommands(cmdString, funcChar = '?', delim = '^') {
  return String(cmdString ?? '').split(delim + funcChar)
    .map((p, i) => (i === 0 && p.startsWith(funcChar) ? p.slice(funcChar.length) : p).trim())
    .filter(Boolean)
    .map(c => c.toUpperCase().split(','));   // [VERB, SUB, ...]
}

function commandStringNeedsReboot(cmdString, funcChar = '?', delim = '^') {
  return _chainCommands(cmdString, funcChar, delim).some(([verb, sub, third]) =>
    verb === 'HW'    ||   // Hardware version — pin map changes
    verb === 'WCB'   ||   // Board number — peers, MAC and ETM re-init need a reboot (not WCBQ: that is live)
    verb === 'MAC'   ||   // MAC octets — ESP-NOW identity
    verb === 'WCBCH' ||   // Mesh channel — firmware applies it on reboot, not live
    verb === 'REGION' ||  // Channel sync region — applied at the next boot, before the channel (CHANNEL_SYNC.md §6)
    // WiFi mode/SSID — firmware applies it on reboot, not live. Not the token: it applies to the next session.
    (verb === 'WIFI' && sub !== 'TOKEN') ||
    // Kyber mode — serial port reservation. MAESTRO,REMOTE too: it is how a push leaves Kyber LOCAL for remote,
    // and the Maestro-remote bridge task only starts at boot. buildCommandString (parser.js) sends it only on a
    // real mode change or a full push, so a delta push of Maestro lines alone doesn't ask for a reboot.
    verb === 'KYBER' || (verb === 'MAESTRO' && sub === 'REMOTE') ||
    // PWM INPUT mapping (MAP,PWM,Sx,...) — firmware auto-reboots, but we signal it too
    // PWM OUTPUT declaration (MAP,PWM,OUT,Sx) does NOT need a reboot
    (verb === 'MAP' && sub === 'PWM' && /^S\d/.test(third ?? '')));
}

// What in the chain changes the ESP-NOW network group — MAC octets, the shared password or the mesh channel — as
// the lines of the confirm modal. Pushing these to a remote board breaks the relay↔remote link the moment the board
// reboots, because the relay still has the old values and the MAC-group check in the firmware will reject all
// packets from the now-mismatched board.
function _networkGroupChanges(cmdString, funcChar = '?', delim = '^') {
  const cmds = _chainCommands(cmdString, funcChar, delim);
  const changes = [];
  if (cmds.some(([v, s]) => v === 'MAC' && (s === '2' || s === '3'))) changes.push('MAC octets — ESP-NOW network group address');
  if (cmds.some(([v]) => v === 'EPASS')) changes.push('ESP-NOW password');
  if (cmds.some(([v]) => v === 'WCBCH')) changes.push('Mesh channel — the rebooted board lands on a different radio channel');
  return changes;
}

function commandStringChangesNetworkGroup(cmdString, funcChar = '?', delim = '^') {
  return _networkGroupChanges(cmdString, funcChar, delim).length > 0;
}

// Shows a blocking confirmation modal and returns a Promise that resolves true
// (user confirmed) or false (user cancelled).  Called by boardGoRemote() when
// commandStringChangesNetworkGroup() is true.
function confirmNetworkGroupChange(n, cmdString, funcChar = '?', delim = '^') {
  return new Promise((resolve) => {
    const changes = _networkGroupChanges(cmdString, funcChar, delim);

    const list = changes.map(c => `<li style="margin-bottom:4px">${c}</li>`).join('');
    document.getElementById('network-group-change-body').innerHTML = `
      <p>This push to <strong>WCB ${n}</strong> (remote) changes:</p>
      <ul style="margin:8px 0 12px 20px">${list}</ul>
      <p>After the board reboots, the relay will no longer share the same network
      group settings — <strong>the remote connection will be lost</strong> until
      every board is updated and rebooted with matching values.</p>
      <p style="margin-top:10px;color:var(--warn)">
        ⚠ Use <strong>Push All</strong> to update every board at the same time
        and avoid losing connectivity mid-push.
      </p>
    `;

    const modal      = document.getElementById('network-group-change-modal');
    const confirmBtn = document.getElementById('network-group-change-confirm');
    const cancelBtn  = document.getElementById('network-group-change-cancel');

    const cleanup = () => {
      modal.classList.remove('open');
      confirmBtn.onclick = null;
      cancelBtn.onclick  = null;
    };

    confirmBtn.onclick = () => { cleanup(); resolve(true);  };
    cancelBtn.onclick  = () => { cleanup(); resolve(false); };

    modal.classList.add('open');
  });
}

// ─── Push All ─────────────────────────────────────────────────────
async function boardGoAll() {
  // Exclude MgmtRelay slots. They have no board section and no Push button, so boardGo() throws
  // on the missing DOM element — and because that happens inside the staged loop it aborted the
  // remaining stages, including the deferred reboots that later stages are responsible for
  // sending. A relay is a transport, not a configurable board.
  const directSlots = Object.keys(boardConnections)
    .filter(n => boardConnections[n]?.isConnected() && !_relaySlots.has(+n))
    .map(Number);
  // Remote boards that aren't also directly connected
  const remoteSlots = Object.keys(remoteRelayForBoard)
    .map(Number)
    .filter(n => !boardConnections[n]?.isConnected());

  const total = directSlots.length + remoteSlots.length;
  if (total === 0) {
    showToast('No boards connected', 'error');
    return;
  }
  // The General MAC octets go to every board, so a bad one stops Push All before any board starts: one message, nothing
  // pushed anywhere, General left pending. Each board's push checks again (_pushMacOctets) for a single Push.
  const badMac = _badMacOctet();
  if (badMac) {
    showToast(`MAC octet ${badMac.k} "${badMac.v}" is not a hex value 00–FF — fix it in General first. Nothing was pushed to any board.`, 'error', 8000);
    return;
  }

  // Push All uses a four-stage approach so that every board that needs a
  // reboot (MAC, HW, WCB#, KYBER, PWM map) actually gets one, in the right order:
  //
  //  1. Push configs to remote boards — reboot is embedded atomically in the same
  //     MGMT session payload (see boardGoRemote).  This avoids the MAC-filter race:
  //     after a ?MAC change the target immediately starts rejecting ESP-NOW packets
  //     with the relay's old src_addr, so a separate MGMT reboot would never arrive.
  //  2. Push configs to non-relay direct boards — their reboots don't affect anyone else.
  //  3. Push configs to relay boards — skipReboot so the relay stays alive for step 4.
  //  4. Reboot relay boards last — relay goes down after all remotes are done.
  //
  // This guarantees the relay never reboots before its remote boards have received
  // and executed both their config and their reboot command.
  const relayBoardSet   = new Set(Object.values(remoteRelayForBoard).map(Number));
  const directRelays    = directSlots.filter(n =>  relayBoardSet.has(n));
  const directNonRelays = directSlots.filter(n => !relayBoardSet.has(n));

  showToast(`Pushing to ${total} board${total > 1 ? 's' : ''}…`, 'info', 4000);

  const relayRebootList = [];   // relay board numbers that need a reboot

  // ── Stage 1: remote configs + embedded reboot (atomic, no race) ──────────
  // skipConfirm: true — boardGoAll skips per-board network-group modals since
  // we're updating every board at the same time (the whole point of Push All).
  for (const n of remoteSlots) {
    await boardGoRemote(n, { skipConfirm: true });
  }

  // ── Stage 2: non-relay direct boards (handle their own reboots normally) ──
  for (const n of directNonRelays) await boardGo(n);

  // ── Stage 3: relay configs (no reboot yet — relay must stay alive) ────────
  for (const n of directRelays) {
    const needsReboot = await boardGo(n, { skipReboot: true });
    if (needsReboot) relayRebootList.push(n);
  }

  // ── Stage 4: reboot relay boards last ────────────────────────────────────
  for (const n of relayRebootList) {
    const conn = boardConnections[n];
    if (!conn?.isConnected()) continue;
    await sleep(300);
    const relayFuncChar = _liveFuncChar(n);
    conn._rebootManaged = true;   // prevent _startReading race on fast USB disconnect
    await conn.send(`${relayFuncChar}reboot\r`);
    termLog(n, `${relayFuncChar}reboot`, 'in');
    showToast(`WCB ${n} rebooting…`, 'success');
    updateBoardStatusBadge(n, 'configured');
    if (conn._shared) {
      // A relay on the shared port - the connection the first board of a page gets - has no port of its own to close
      // and reopen: reconnect() returned false at once, the page said it "did not come back" and greyed its card while
      // the hub still held the port (W-15). The hub keeps the port through the reboot, as boardGo's shared path knows:
      // stay connected, and pull the relay again once it is back.
      conn._rebootManaged = false;
      termLog(n, 'Board rebooting on the shared port…', 'sys');
      _pullAfterSharedReboot(n, conn);
      continue;
    }
    await conn.closeForReconnect();
    updateConnectionUI(n, false);
    termLog(n, 'Board disconnected — attempting reconnect…', 'sys');
    (async () => {
      const reconnected = await conn.reconnect(10, 1500);
      if (reconnected) {
        updateConnectionUI(n, true);
        termLog(n, 'Reconnected after reboot', 'sys');
        showToast(`WCB ${n} reconnected`, 'success');
        setTimeout(() => boardPull(n), 3000);
      } else {
        termLog(n, 'Could not auto-reconnect — reconnect manually', 'err');
        showToast(`WCB ${n} did not come back — reconnect manually`, 'error');
      }
    })();
  }

  // General settings have been pushed to all boards — clear the dirty flag
  generalSettingsDirty = false;
  updatePushAllButton();
}

// ─── File Import ──────────────────────────────────────────────────

function loadFileFromInput(event) {
  const file = event.target.files[0];
  if (file) readFile(file);
  event.target.value = '';
}

function readFile(file) {
  const reader = new FileReader();
  reader.onload = e => loadSystemFileContent(e.target.result);
  reader.readAsText(file);
}

function loadSystemFileContent(content) {
  try {
    // A text with no [GENERAL] or [WCB<n>] section is not a system file (parseSystemFile reads only those): refuse it
    // before General or the boards are touched, instead of loading it as an empty system with General reset.
    if (!content.split(/\r?\n/).some(l => /^\[(?:GENERAL|WCB\d+)\]$/i.test(l.trim()))) {
      showToast('Not a WCB system file: it has no [GENERAL] or [WCB n] section. Nothing was loaded.', 'error', 8000);
      return;
    }
    const system = WCBParser.parseSystemFile(content);
    systemConfig = system;

    // File load establishes a new general baseline
    generalBaseline = {
      sourceBoard: 'file',
      fields: extractGeneralFields({
        wcbQuantity:    system.general.wcbQuantity,
        meshChannel:    system.general.meshChannel,
        region:         system.general.region,
        chanSync:       system.general.chanSync,
        espnowPassword: system.general.espnowPassword,
        macOctet2:      system.general.macOctet2,
        macOctet3:      system.general.macOctet3,
        delimiter:      system.general.delimiter,
        funcChar:       system.general.funcChar,
        cmdChar:        system.general.cmdChar,
      }),
    };

    syncGeneralFromConfig(Object.assign(WCBParser.createDefaultBoardConfig(), {
      wcbQuantity: system.general.wcbQuantity,
      meshChannel: system.general.meshChannel,
      region:      system.general.region,
      chanSync:    system.general.chanSync,
      espnowPassword: system.general.espnowPassword,
      macOctet2: system.general.macOctet2,
      macOctet3: system.general.macOctet3,
      delimiter: system.general.delimiter,
      funcChar:  system.general.funcChar,
      cmdChar:   system.general.cmdChar,
      etm: system.general.etm,
      // The file's controller too: without it syncGeneralFromConfig set General's to off, and the next General edit
      // put that in the baseline - a NaviCore board pulled afterwards then opened the keep/use modal.
      specialPeer:   system.general.specialPeer,
      specialPeerId: system.general.specialPeerId,
    }));

    renderBoards(system.general.wcbQuantity);
    // A board above the quantity (one WDP joined) and a client slot get sections of their own, as the export wrote
    // them: the floor alone left them with none, so the next export wrote them from a missing card, with no labels,
    // sequences or variables (W-17). The same numbers populateUIFromConfig fills below.
    addDiscoveredBoards(system.boards.map((b, i) => b.wcbNumber || (i + 1))
                                     .filter((n) => n > system.general.wcbQuantity));
    for (let i = 0; i < system.boards.length; i++) {
      const board = system.boards[i];
      const n = board.wcbNumber || (i + 1);
      boardConfigs[n] = board;
      populateUIFromConfig(n, board);
      updateBoardStatusBadge(n, 'default');
    }
    // Derive the global Controller from the loaded boards and reflect it in the
    // selector + per-board section visibility.
    deriveControllerFromBoards();
    refreshControllerUI();
    refreshAllNavicoreStatus();

    showToast(`Loaded: ${system.droidName || 'unnamed droid'} — ${system.boards.length} board(s)`, 'success');
  } catch (e) {
    showToast(`Failed to parse file: ${e.message}`, 'error');
    console.error(e);
  }
}

// ─── File Export ──────────────────────────────────────────────────
function exportSystemFile() {
  systemConfig.general.wcbQuantity    = parseInt(document.getElementById('g-wcbq').value) || 1;
  systemConfig.general.meshChannel    = parseInt(document.getElementById('g-meshch').value) || 1;
  systemConfig.general.region         = document.getElementById('g-region')?.value || '01';
  systemConfig.general.chanSync       = (document.getElementById('g-chsync')?.value ?? 'on') !== 'off';
  systemConfig.general.espnowPassword = document.getElementById('g-password').value;
  systemConfig.general.macOctet2      = document.getElementById('g-mac2').value?.toUpperCase();
  systemConfig.general.macOctet3      = document.getElementById('g-mac3').value?.toUpperCase();
  systemConfig.general.delimiter      = document.getElementById('g-delimiter').value || '^';
  systemConfig.general.funcChar       = document.getElementById('g-funcchar').value  || '?';
  systemConfig.general.cmdChar        = document.getElementById('g-cmdchar').value   || ';';
  systemConfig.general.etm.enabled         = document.getElementById('g-etm-enabled').checked;
  systemConfig.general.etm.checksumEnabled = document.getElementById('g-etm-chksm')?.checked ?? true;

  systemConfig.boards = [];
  // Export every board the tool actually knows about, not just the WCBQ floor. WDP auto-join
  // routinely puts boards above the floor (the firmware's own ?WCBQ help recommends keeping WCBQ
  // small and letting discovery cover the rest), and those were silently missing from the saved
  // system file — the user's backup quietly omitted real boards.
  const exportNumbers = [...new Set([
    ...Array.from({ length: systemConfig.general.wcbQuantity }, (_, i) => i + 1),
    ...desiredBoardNumbers(),
    ...Object.keys(boardConfigs).map(Number).filter(Number.isFinite),
  ])].filter(n => n >= 1 && n <= WCB_MAX && !_relaySlots.has(n)).sort((a, b) => a - b);
  for (const n of exportNumbers) {
    if (boardConfigs[n]) {
      syncSerialUIToConfig(n);
      boardConfigs[n].sequences = getSequencesFromUI(n);
      const uiVariables = getVariablesFromUI(n);
      if (uiVariables === null) {
        // Invalid variable name — getVariablesFromUI already showed the toast
        // naming the bad row. Abort so the export can't silently drop it.
        showToast(`Export aborted — fix the variable name on WCB ${n} first`, 'error');
        return;
      }
      boardConfigs[n].variables = uiVariables;
      systemConfig.boards.push(boardConfigs[n]);
    }
  }

  // A system file names each board section `[WCB<n>]` from its wcbNumber, and the parser
  // keys sections by name — so two populated slots sharing a number write two `[WCB1]`
  // blocks and only the last survives the reload, taking a whole board config with it.
  // Two slots CAN legitimately hold the same number for a moment (a fresh board ships as
  // WCB 1; auto-detect only warns from the second duplicate onward), so refuse at export
  // rather than silently writing a file that cannot round-trip. Mirrors the wizard guard.
  const _byNumber = {};
  for (const b of systemConfig.boards) {
    const num = b.wcbNumber;
    if (!num) continue;
    (_byNumber[num] = _byNumber[num] || []).push(b);
  }
  const _dupes = Object.keys(_byNumber).filter(k => _byNumber[k].length > 1);
  if (_dupes.length) {
    const detail = _dupes
      .map(k => `WCB ${k} (${_byNumber[k].map(b => b.alias || b.clientAlias || 'unnamed').join(', ')})`)
      .join('; ');
    showToast(`Export aborted — two boards share the same number: ${detail}. ` +
              `Renumber one of them first, or the saved file will lose a board on reload.`,
              'error', 12000);
    return;
  }

  const content  = WCBParser.buildSystemFile(systemConfig);
  const blob     = new Blob([content], { type: 'text/plain' });
  const url      = URL.createObjectURL(blob);
  const a        = document.createElement('a');
  a.href         = url;
  a.download     = `WCB_system_${new Date().toISOString().slice(0,10)}.txt`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Config file exported', 'success');
}

// ─── Terminal ─────────────────────────────────────────────────────
function initTerminalResize() {
  const drawer = document.getElementById('terminal-drawer');
  if (!drawer) return;

  let startY, startH, dragging = false, activeHandle = null;

  // Event DELEGATION on document — not a direct listener on the handle. A direct
  // listener was silently lost because the terminal drawer/handle is re-rendered
  // after init, leaving the listener on a detached element (resize then did
  // nothing and the drag became a text-selection). Delegation survives any
  // re-render: we match the handle with closest() on each pointerdown, then use
  // pointer capture + a global userSelect lock so the drag can't turn into a
  // text selection no matter where the cursor travels.
  document.addEventListener('pointerdown', e => {
    const handle = e.target?.closest?.('.terminal-resize-handle');
    if (!handle) return;
    dragging = true;
    activeHandle = handle;
    startY = e.clientY;
    startH = drawer.offsetHeight;
    handle.classList.add('dragging');
    document.body.style.userSelect = 'none';      // suppress text selection while dragging
    try { handle.setPointerCapture(e.pointerId); } catch (_) {}
    e.preventDefault();
  });

  document.addEventListener('pointermove', e => {
    if (!dragging) return;
    const delta = startY - e.clientY;             // drag up = increase height
    const maxH  = (window.innerHeight || 800) * 0.8;
    const newH  = Math.min(Math.max(startH + delta, 120), maxH);
    drawer.style.height = newH + 'px';
    syncMainPadding();                            // keep page content above the terminal
    e.preventDefault();
  });

  function endDrag(e) {
    if (!dragging) return;
    dragging = false;
    if (activeHandle) {
      activeHandle.classList.remove('dragging');
      try { activeHandle.releasePointerCapture(e.pointerId); } catch (_) {}
      activeHandle = null;
    }
    document.body.style.userSelect = '';
    syncMainPadding();
  }
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);
}

function syncMainPadding() {
  const drawer = document.getElementById('terminal-drawer');
  const main   = document.querySelector('.main');
  if (!drawer || !main) return;
  // When the terminal is open, push the page content above it so nothing is hidden behind it.
  // When closed, clear the inline style so the CSS default (120 px) takes over.
  main.style.paddingBottom = drawer.classList.contains('open')
    ? (drawer.offsetHeight + 24) + 'px'
    : '';
}

function toggleTerminal() {
  const drawer = document.getElementById('terminal-drawer');
  drawer.classList.toggle('open');
  syncMainPadding();
  // On open, scroll every pane to the bottom so the most recent output is visible.
  if (drawer.classList.contains('open')) {
    drawer.querySelectorAll('.terminal-pane-output').forEach(el => {
      el.scrollTop = el.scrollHeight;
    });
  }
}

// ─── Multi-pane Terminal ──────────────────────────────────────────

// Per-board terminal state (debug flags reset on reboot; timestamp/scroll are UI-only)
const boardDebugStates = {};
const boardTimestamp   = {};   // false = off (default)
const boardAutoScroll  = {};   // true  = on  (default)

// Per-board command history (persists for the session; index -1 = typing new command)
const boardCmdHistory  = {};   // { [n]: string[] }  oldest → newest
const boardHistoryIdx  = {};   // { [n]: number }    current recall position

const DEBUG_MODES = [
  { key: 'main',  label: 'COMMANDS', cmd: 'DEBUG'       },
  { key: 'maestro', label: 'MAESTRO', cmd: 'DEBUG,MAESTRO' },
  { key: 'pwm',   label: 'PWM',      cmd: 'DEBUG,PWM'   },
  { key: 'hcr',   label: 'HCR',      cmd: 'DEBUG,HCR'   },
  { key: 'etm',   label: 'ETM',      cmd: 'DEBUG,ETM'   },
  { key: 'mgmt',  label: 'MGMT',     cmd: 'DEBUG,MGMT'  },
];

function ensureDebugState(n) {
  if (!boardDebugStates[n])
    boardDebugStates[n] = { main: false, maestro: false, pwm: false, hcr: false, etm: false, mgmt: false };
  return boardDebugStates[n];
}

// Master refresh — call whenever connection state or toggle state changes
function updateTerminalControls(n) {
  const state     = boardDebugStates[n] ?? {};
  // Board is reachable if directly connected OR accessible via a relay
  const connected = boardConnections[n]?.isConnected() ?? false;
  const reachable = connected || (remoteRelayForBoard[n] !== undefined &&
                    boardConnections[remoteRelayForBoard[n]]?.isConnected());

  // Debug buttons
  for (const { key } of DEBUG_MODES) {
    const btn = document.getElementById(`dbg-btn-${n}-${key}`);
    if (!btn) continue;
    btn.disabled = !reachable;
    btn.classList.toggle('debug-on', !!state[key]);
  }

  // Timestamp button (always enabled — it's a display preference, not board-dependent)
  const tsBtn = document.getElementById(`term-ts-btn-${n}`);
  if (tsBtn) tsBtn.classList.toggle('debug-on', !!boardTimestamp[n]);

  // Auto-scroll button
  const scrollBtn = document.getElementById(`term-scroll-btn-${n}`);
  if (scrollBtn) {
    const on = boardAutoScroll[n] !== false;
    scrollBtn.classList.toggle('debug-on',       on);
    scrollBtn.classList.toggle('scroll-paused', !on);
    scrollBtn.title = on ? 'Auto-scroll ON — click to pause' : 'Auto-scroll PAUSED — click to resume';
  }
}

async function toggleDebug(n, modeKey) {
  const state    = ensureDebugState(n);
  state[modeKey] = !state[modeKey];
  const onOff    = state[modeKey] ? 'ON' : 'OFF';

  const funcChar = _liveFuncChar(n);
  const modeInfo = DEBUG_MODES.find(m => m.key === modeKey);
  if (!modeInfo) return;

  const cmd = `${funcChar}${modeInfo.cmd},${onOff}`;

  // Remote board — forward through the relay via MGMT
  const relayN = remoteRelayForBoard[n];
  if (relayN) {
    const relayConn = boardConnections[relayN];
    if (!relayConn?.isConnected()) { state[modeKey] = !state[modeKey]; return; } // revert
    termLog(n, cmd, 'in');
    try {
      const sessionId    = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
      const stateRelayFc = _relayFuncChar(relayN);
      const stateWCBNum  = boardConfigs[n]?.wcbNumber || n;
      const stateMgmt    = `${stateRelayFc}MGMT,FRAG,${stateWCBNum},${sessionId},0,1,${cmd}`;
      await sendMgmtReliable(relayConn, stateMgmt, null);
    } catch (_) { state[modeKey] = !state[modeKey]; } // revert on error
    updateTerminalControls(n);
    return;
  }

  // Direct board
  const conn = boardConnections[n];
  if (!conn?.isConnected()) { state[modeKey] = !state[modeKey]; return; } // revert
  await conn.send(cmd + '\r');
  termLog(n, cmd, 'in');
  updateTerminalControls(n);
}

function toggleTimestamp(n) {
  boardTimestamp[n] = !boardTimestamp[n];
  updateTerminalControls(n);
}

function toggleAutoScroll(n) {
  boardAutoScroll[n] = boardAutoScroll[n] === false; // toggle (default is true)
  // If re-enabling, jump to bottom immediately
  if (boardAutoScroll[n] !== false) {
    const out = document.getElementById(`term-pane-output-${n}`);
    if (out) out.scrollTop = out.scrollHeight;
  }
  updateTerminalControls(n);
}

// Update the chip label to reflect how the board is connected
function updatePaneVisibilityChip(n) {
  const label = document.getElementById(`term-vis-label-${n}`);
  if (!label) return;
  const relayN = remoteRelayForBoard[n];
  label.textContent = relayN ? `WCB ${n} (via WCB ${relayN})` : `WCB ${n} (USB)`;
}

function togglePaneVisibility(n) {
  const cb   = document.getElementById(`term-vis-cb-${n}`);
  const pane = document.getElementById(`term-pane-${n}`);
  if (!pane) return;
  pane.style.display = cb?.checked ? '' : 'none';
}

function ensureTerminalPane(n) {
  if (document.getElementById(`term-pane-${n}`)) return; // already exists

  // Hide the empty-state placeholder
  const noBoards = document.getElementById('terminal-no-boards');
  if (noBoards) noBoards.style.display = 'none';

  // Add a visibility toggle chip to the terminal header
  const toggleBar = document.getElementById('terminal-visibility-toggles');
  if (toggleBar && !document.getElementById(`term-vis-cb-${n}`)) {
    const chip = document.createElement('label');
    chip.className = 'term-vis-chip';
    chip.id = `term-vis-chip-${n}`;
    chip.innerHTML =
      `<input type="checkbox" id="term-vis-cb-${n}" checked onchange="togglePaneVisibility(${n})">` +
      `<span id="term-vis-label-${n}">WCB ${n}</span>`;
    toggleBar.appendChild(chip);
  }
  updatePaneVisibilityChip(n);

  const debugBtns = DEBUG_MODES.map(({ key, label }) =>
    `<button class="btn btn-ghost btn-sm debug-btn" id="dbg-btn-${n}-${key}"
             onclick="toggleDebug(${n},'${key}')" disabled title="${label} debug">${label}</button>`
  ).join('');

  const pane = document.createElement('div');
  pane.className = 'terminal-pane';
  pane.id = `term-pane-${n}`;
  pane.innerHTML = `
    <div class="terminal-pane-header" id="term-pane-header-${n}">
      <span class="term-status-dot" id="term-dot-${n}"></span>
      <span class="term-pane-label">WCB ${n}</span>
      <span class="term-btn-divider"></span>
      <span class="debug-bar-label">DEBUG:</span>
      ${debugBtns}
      <span class="term-btn-divider"></span>
      <button class="btn btn-ghost btn-sm debug-btn debug-on" id="term-scroll-btn-${n}"
              onclick="toggleAutoScroll(${n})" title="Auto-scroll ON — click to pause">⇩</button>
      <button class="btn btn-ghost btn-sm debug-btn" id="term-ts-btn-${n}"
              onclick="toggleTimestamp(${n})" title="Toggle timestamps">⏱</button>
      <span class="term-btn-divider"></span>
      <button class="btn btn-ghost btn-sm debug-btn"
              onclick="clearTerminalPane(${n})" title="Clear output">✕</button>
    </div>
    <div class="terminal-pane-output" id="term-pane-output-${n}"></div>
    <div class="terminal-input-row">
      <input class="terminal-input" id="term-pane-input-${n}" type="text"
        placeholder="Send to WCB ${n}…"
        onkeydown="onTerminalKeydown(event,${n})"
        spellcheck="false" autocomplete="off">
      <button class="btn btn-ghost btn-sm" onclick="sendTerminalCommandTo(${n})">Send ↵</button>
    </div>`;
  document.getElementById('terminal-panes').appendChild(pane);

  // Auto-scroll intelligence: pause when user scrolls up, resume when at bottom
  const output = pane.querySelector('.terminal-pane-output');
  output.addEventListener('scroll', () => {
    const atBottom = output.scrollTop + output.clientHeight >= output.scrollHeight - 10;
    const wasOn    = boardAutoScroll[n] !== false;
    if (atBottom !== wasOn) {
      boardAutoScroll[n] = atBottom;
      updateTerminalControls(n);
    }
  });
}

function updateTerminalPaneDot(n, connected) {
  const dot    = document.getElementById(`term-dot-${n}`);
  const header = document.getElementById(`term-pane-header-${n}`);
  const input  = document.getElementById(`term-pane-input-${n}`);
  if (dot)    dot.classList.toggle('connected', connected);
  if (header) header.classList.toggle('disconnected', !connected);
  if (input) {
    input.disabled    = !connected;
    input.placeholder = connected ? `Send to WCB ${n}…` : 'Board disconnected';
  }
  // Reset debug flags on disconnect — board loses them on every reboot
  if (!connected) boardDebugStates[n] = { main: false, maestro: false, pwm: false, hcr: false, etm: false, mgmt: false };
  // Timestamp and auto-scroll are UI preferences — keep them across reconnects
  updateTerminalControls(n);
}

function clearTerminalPane(n) {
  const out = document.getElementById(`term-pane-output-${n}`);
  if (out) out.innerHTML = '';
}

// Remove a terminal pane and its visibility chip entirely (not just clear it) —
// used when a board auto-migrates OFF a placeholder slot so the vacated slot's
// pane doesn't linger as a phantom "WCB n" terminal for a board that isn't there.
function removeTerminalPane(n) {
  document.getElementById(`term-pane-${n}`)?.remove();
  document.getElementById(`term-vis-chip-${n}`)?.remove();
}

// Move a placeholder slot's terminal output into the real board's pane and remove
// the now-phantom slot pane/tab. Used by BOTH the normal slot-migration AND the
// relay-role path: a connection lands on slot `from`, prints hub logs + the config-
// pull backup there, then its true WCB number `to` is learned. The destination pane
// is ENSURED first, so the relay path — whose `to` pane isn't created until remote-
// management setup runs later — still MOVES the captured backup instead of discarding
// it when removeTerminalPane deletes the source. Without this the vacated slot also
// lingers as a stale "WCB <from>" terminal.
function migrateTerminalPane(from, to) {
  if (from === to) return;              // nothing to migrate; must not delete the live pane
  ensureTerminalPane(to);               // guarantee the destination exists before the move
  const srcOut = document.getElementById(`term-pane-output-${from}`);
  const dstOut = document.getElementById(`term-pane-output-${to}`);
  if (srcOut && dstOut && srcOut !== dstOut) {
    const frag = document.createDocumentFragment();
    while (srcOut.firstChild) frag.appendChild(srcOut.firstChild);
    dstOut.insertBefore(frag, dstOut.firstChild);
  }
  removeTerminalPane(from);
}

function clearAllTerminals() {
  document.querySelectorAll('[id^="term-pane-output-"]').forEach(el => el.innerHTML = '');
}

// Terminal DISPLAY filter (visual only). By the time a line reaches the terminal-
// render step in _startReading(), it has already been handed to _dataCallbacks —
// so sendAndCollect() and the WDP parser have seen it. Suppressing it here just
// keeps the pane readable. The mesh-discovery poller fires ?WDP,DUMP every ~12s;
// its multi-line reply (plus the command echo) would otherwise bury real board
// output. That data is shown in the Mesh panel instead. Informational one-off
// lines like "[WDP] learned …" / "[WDP] advert sent …" are NOT hidden — they end
// in ']' not ':', so they don't match.
// A MANUALLY-typed ?WDP,DUMP (from the terminal input) opens this short window during
// which the dump's [WDP…] rows are SHOWN — so you can read the roster + AGE= field by
// hand — while the ~12s auto-poll flood stays hidden. sendTerminalCommandTo() sets it;
// this closes it on the terminating [WDP:END row.
let _showWdpDumpUntil = 0;
// "Terminal debug" — hidden, command-only (NO menu-bar toggle by design). OFF by default:
// the routine telemetry/poll noise below is filtered so the pane stays readable. Type
// ?TERMDEBUG,ON in any terminal to reveal ALL of it for advanced troubleshooting (and
// ?TERMDEBUG,OFF / bare ?TERMDEBUG to toggle back). sendTerminalCommandTo() flips this.
let _termVerbose = false;
function _suppressTerminalLine(line) {
  if (_termVerbose) return false;                                 // advanced troubleshooting: show EVERYTHING, unfiltered
  const showWdp = Date.now() < _showWdpDumpUntil;                  // a hand-typed ?WDP,DUMP is in flight
  if (showWdp && /^\[WDP:END/.test(line)) _showWdpDumpUntil = 0;   // dump done — re-hide the auto-poll flood
  return (!showWdp && /^\[WDP[A-Z]*:/.test(line))                  // [WDP:…] [WDPIF:…] [WDPCFG:…] [WDPX:…] [WDPPWM:…] — discovery-dump rows (parsed separately; hidden unless a manual dump is in flight)
      || /^Processing (?:ETM )?input from \S+:\s*\?WDP,DUMP\b/.test(line)  // the ?WDP,DUMP command echo
      || /"sys":\s*1\b/.test(line)                     // FUTURE-PROOF opt-in marker: any machine/config-tool message tagged with "sys":1 is hidden. Once NaviCore stamps its automated requests (and the firmware its poll/telemetry replies) with "sys":1, NEW message types auto-hide with NO Wizard change — retiring the per-type list below. This is Greg's "start every automated request with something in particular" idea.
      || /\{"f":\d+,"of":\d+,"sid":\d+,/.test(line)    // fragmented-transfer chunks {"f":i,"of":n,"sid":s,"s":"…"} — a single config SAVE is ~36 of these, GET_WCB_META ~4. TYPE-AGNOSTIC (the envelope is the marker): the reassembled payload is consumed by the tool's transport layer, never the terminal. Matched ANYWHERE so it also hides the ";w<n>,{"f":…}" echo + "Sending Unicast…{"f":…}" send lines. This one rule covers ALL current + future fragmented traffic. (Audit-confirmed display-only safe: the Wizard never emits/reassembles this shape; _suppressTerminalLine runs AFTER _dataCallbacks.)
      || /\{"b[bcds]":/.test(line)                     // bulk command-library push envelopes {"bb":…} BEGIN / {"bc":…} CHUNK / {"bd":…} DONE / {"bs":…} STATUS — these carry NO "type" and are NOT fragment-shaped, so neither rule above catches them; a >15KB library Save floods the bridge with them. (config-tool _bulkLine index.html:11526 + WCBClient _bulkSend* WCB_Client.cpp:1065/1084/1090 — audit-confirmed the complete bb/bc/bd/bs key set.)
      || /"type":"(?:rc_hb|rc_ch|rc_trig|rc_mode|rc_err|GET_WCB_STATUS|WCB_STATUS|GET_WCB_META|WCB_META|GET_CONFIG|GET_CMDLIB_META|CMDLIB_META|START_MONITOR|STOP_MONITOR|SET_DEBUG_FLAGS|PWM_UPDATE|PING|PONG|ACK)"/.test(line); // INTERIM per-type list — AUDIT-COMPLETE set of every automated config-tool request + RC reply/telemetry that reaches the shared bridge (was missing GET_CONFIG/GET_CMDLIB_META/CMDLIB_META/START_MONITOR/STOP_MONITOR/SET_DEBUG_FLAGS/rc_err until the cross-repo audit). Matches the type token ANYWHERE (bare replies, [TERM:N]{…} relayed forms, and the "Processing input…"/"Sending Unicast…" echo+send prefixes). DELIBERATELY EXCLUDED: ERROR/INFO/bare CONFIG/bare CMDLIB (Direct-USB-only + user-useful — an anywhere-match would bury real parse errors / requested config dumps). NOTE: rc_err (RC error beacons) IS hidden by default → use ?TERMDEBUG,ON to see them. Retire this whole clause once everything carries "sys":1. ?TERMDEBUG,ON reveals all of the above. (rc_hb/rc_ch also gated on the main read path by _isRcNoise; see there for the _termVerbose override.)
}

function termLog(boardIndex, text, type = 'out') {
  const addLine = (output, idx) => {
    const line = document.createElement('div');
    line.className = `terminal-line-${type}`;
    // Prepend timestamp if enabled for this board
    if (boardTimestamp[idx]) {
      const now = new Date();
      const ts  = now.toTimeString().slice(0, 8); // HH:MM:SS
      line.textContent = `[${ts}] ${text}`;
    } else {
      line.textContent = text;
    }
    output.appendChild(line);
    // Auto-scroll unless the user has scrolled up to review history
    if (boardAutoScroll[idx] !== false) output.scrollTop = output.scrollHeight;
  };

  // Use this board's pane if it exists; otherwise create one on the fly — but ONLY for a
  // board the user can actually talk to: connected over USB (a connection object exists),
  // reached via a relay, or a pane they opened themselves (the Terminal button). A merely
  // DISCOVERED board — heard on the mesh but never connected — must NOT sprout an
  // auto-terminal; its output falls through to the shared/system pane below instead.
  if (boardIndex > 0) {
    const managed = !!boardConnections[boardIndex]
                 || remoteRelayForBoard[boardIndex] !== undefined
                 || !!document.getElementById(`term-pane-${boardIndex}`);
    if (managed) {
      ensureTerminalPane(boardIndex);
      const output = document.getElementById(`term-pane-output-${boardIndex}`);
      if (output) { addLine(output, boardIndex); return; }
    }
  }
  // boardIndex 0 (system) → log to first available pane, or ignore
  const anyOutput = document.querySelector('[id^="term-pane-output-"]');
  if (anyOutput) {
    const idx = parseInt(anyOutput.id.replace('term-pane-output-', '')) || 0;
    addLine(anyOutput, idx);
  }
}

function onTerminalKeydown(e, n) {
  if (e.key === 'Enter') {
    sendTerminalCommandTo(n);
    return;
  }

  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    const history = boardCmdHistory[n];
    if (!history?.length) return;
    e.preventDefault();   // don't move the text-cursor

    let idx = boardHistoryIdx[n] ?? -1;

    if (e.key === 'ArrowUp') {
      idx = Math.min(idx + 1, history.length - 1);
    } else {
      idx = Math.max(idx - 1, -1);
    }
    boardHistoryIdx[n] = idx;

    const input = document.getElementById(`term-pane-input-${n}`);
    if (!input) return;
    input.value = idx === -1 ? '' : history[history.length - 1 - idx];
    // Move cursor to end of recalled text
    input.setSelectionRange(input.value.length, input.value.length);
  }
}

async function sendTerminalCommandTo(n) {
  const input = document.getElementById(`term-pane-input-${n}`);
  const cmd   = input?.value?.trim();
  if (!cmd) return;
  input.value = '';

  // Wizard-LOCAL terminal command (never sent to the board): ?TERMDEBUG toggles "terminal
  // debug", which reveals the telemetry/poll noise (rc_hb/rc_ch/rc_trig/rc_mode, WDP dumps,
  // and the config-tool GET_WCB_STATUS/PING round-trip) that's filtered by default. This is
  // the deliberately-hidden advanced-troubleshooting switch — no menu-bar button.
  const tdMatch = cmd.match(/^\?TERMDEBUG(?:,\s*(ON|OFF))?$/i);
  if (tdMatch) {
    const arg = tdMatch[1]?.toUpperCase();
    _termVerbose = arg ? (arg === 'ON') : !_termVerbose;
    termLog(n, _termVerbose
      ? 'Terminal debug ON — showing ALL filtered telemetry/poll noise (rc_*, WDP dumps, status/ping). ?TERMDEBUG,OFF to re-hide.'
      : 'Terminal debug OFF — telemetry/poll noise hidden (default). ?TERMDEBUG,ON to reveal.', 'sys');
    return;
  }

  // A hand-typed ?WDP,DUMP should actually SHOW its output — open a brief window so its
  // [WDP…] rows bypass the terminal filter that otherwise hides the 12s auto-poll flood.
  if (/wdp,dump$/i.test(cmd)) _showWdpDumpUntil = Date.now() + 8000;

  // Push to per-board history (skip duplicates of the last entry)
  if (!boardCmdHistory[n]) boardCmdHistory[n] = [];
  const hist = boardCmdHistory[n];
  if (hist[hist.length - 1] !== cmd) hist.push(cmd);
  boardHistoryIdx[n] = -1;   // reset to "typing new command"

  // Remote board — forward through the relay via MGMT (single-chunk push)
  const relayN = remoteRelayForBoard[n];
  if (relayN) {
    const relayConn = boardConnections[relayN];
    if (!relayConn?.isConnected()) { termLog(n, `Relay WCB${relayN} not connected`, 'err'); return; }
    termLog(n, cmd, 'in');
    try {
      const sessionId   = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
      const wcbNum      = boardConfigs[n]?.wcbNumber || n;
      const termRelayFc = _relayFuncChar(relayN);
      const termMgmt    = `${termRelayFc}MGMT,FRAG,${wcbNum},${sessionId},0,1,${cmd}`;
      await sendMgmtReliable(relayConn, termMgmt, null);
    } catch (e) { termLog(n, `Send error: ${e.message}`, 'err'); }
    return;
  }

  // Direct board — send straight over the USB serial connection
  const conn = boardConnections[n];
  if (!conn?.isConnected()) { termLog(n, 'Board not connected', 'err'); return; }

  termLog(n, cmd, 'in');
  try { await conn.send(cmd + '\r'); }
  catch (e) { termLog(n, `Send error: ${e.message}`, 'err'); }
}


// ─── Kyber Board Helpers ──────────────────────────────────────────
function findKyberLocalBoard() {
  for (const [bn, config] of Object.entries(boardConfigs)) {
    if (config?.kyber?.mode === 'local') return parseInt(bn);
  }
  return null;
}

let _kyberWarnedBoards = new Set();
function showKyberRepushWarning(kyberBoardNum) {
  if (_kyberWarnedBoards.has(kyberBoardNum)) return;
  _kyberWarnedBoards.add(kyberBoardNum);
  showToast(
    `WCB ${kyberBoardNum} has Kyber Local — re-push WCB ${kyberBoardNum} after finishing all board configurations`,
    'info',
    7000
  );
  setTimeout(() => _kyberWarnedBoards.delete(kyberBoardNum), 30000);
}

// ─── Kyber Targets ────────────────────────────────────────────────
// The editable Kyber-target table was replaced by the read-only auto-computed info div
// (index.html: b{N}-kyber-targets-info) — targets are derived from every board’s Maestro
// rows by autoComputeKyberTargets(). The old add/append/remove/sync row helpers were left
// behind as unreachable code: nothing rendered `b{N}-kyber-target-tbody`, so they were
// dead, and syncKyberTargetsToConfig() cleared config.kyber.targets BEFORE bailing on the
// missing tbody — a live hazard if anything had ever called it. Removed.

function populateKyberTargetsFromConfig(n, _config) {
  // The Kyber targets info div is auto-computed from all boards' Maestros.
  // _config is unused — we always scan boardConfigs[] for live accuracy.
  const info = document.getElementById(`b${n}-kyber-targets-info`);
  if (!info) return;
  const parts = [];
  for (let b = 1; b <= 20; b++) {
    const bc = boardConfigs[b];
    if (!bc?.maestros?.length) continue;
    const wcbNum = bc.wcbNumber || b;
    for (const m of bc.maestros) {
      parts.push(`M${m.id} · WCB${wcbNum} S${m.port} · ${m.baud.toLocaleString()} baud`);
    }
  }
  info.innerHTML = parts.length > 0
    ? '<strong>Will target:</strong> ' + parts.join(' &nbsp;&nbsp;|&nbsp;&nbsp; ')
    : 'No Maestros configured yet — add Maestros to each board first, then push.';
}

// Scan all boardConfigs to build Kyber LOCAL targets automatically so the user
// never has to maintain a separate targets table.
function autoComputeKyberTargets(n) {
  const config = boardConfigs[n];
  if (!config || config.kyber.mode !== 'local') return;

  // Preserve the existing target list (populated from the last ?backup) so that
  // remote maestros on boards that haven't connected yet are still included.
  // Connected boards always win — their live boardConfigs[b].maestros take priority.
  const prevTargets = config.kyber.targets ?? [];

  config.kyber.targets = [];
  // The boards whose Maestro list is live here. A remembered target is kept only when its board is NOT one of
  // them: the same Maestro id can live on two boards (CLAUDE.md rule 5), so keying the fallback on the id alone
  // dropped a remembered M1 on an unconnected W3 as soon as any connected board reported its own M1, and the
  // Kyber board lost that route until W3 was pulled again (HIL_TEST_AUDIT.md F4). A live list replaces every
  // remembered entry for its own board, so a Maestro removed or moved there does not linger.
  const liveBoards = new Set();

  for (let b = 1; b <= 20; b++) {
    const bc = boardConfigs[b];
    if (!bc?.maestros?.length) continue;
    const wcbNum = bc.wcbNumber || b;
    liveBoards.add(wcbNum);
    for (const m of bc.maestros) {
      config.kyber.targets.push({ id: m.id, wcb: wcbNum, port: m.port, baud: m.baud });
    }
  }

  // Fall back to previously-known targets on boards that aren't connected yet.
  for (const t of prevTargets) {
    if (!liveBoards.has(t.wcb)) {
      config.kyber.targets.push(t);
    }
  }
}


// ─── Flash Progress UI ────────────────────────────────────────────
function setFlashUI(n, visible) {
  const wrap = document.getElementById(`b${n}-flash-wrap`);
  if (!wrap) return;
  wrap.style.display = visible ? '' : 'none';
  if (visible) {
    const bar = document.getElementById(`b${n}-flash-bar`);
    if (bar) bar.style.width = '0%';
    const pct = document.getElementById(`b${n}-flash-pct`);
    if (pct) pct.textContent = '';
  }
}

function setFlashStatus(n, msg) {
  const el = document.getElementById(`b${n}-flash-status`);
  if (el) el.textContent = msg;
}

// Mirror a flash/push status line into the Setup Wizard's connect row (if the
// wizard is on screen). The board-section progress bar lives behind the wizard
// modal, so without this the wizard looks idle during flashing/pushing.
function mirrorStatusToWizard(n, text) {
  if (typeof wizardSetConnectStatus === 'function' &&
      document.getElementById(`wiz-connect-status-${n}`)) {
    wizardSetConnectStatus(n, 'busy', text);
  }
}

function updateFlashBar(n, written, total) {
  const pct = total > 0 ? Math.round(written / total * 100) : 0;
  const bar = document.getElementById(`b${n}-flash-bar`);
  if (bar) bar.style.width = `${pct}%`;
  // The percent is shown in the status line (e.g. "Uploading… 22% • 1:16" / "Flashing… 22%")
  // — don't also stamp it on the bar; one percentage is enough. The bar's fill is the visual.
  const pctEl = document.getElementById(`b${n}-flash-pct`);
  if (pctEl) pctEl.textContent = '';
  setFlashStatus(n, `Flashing… ${pct}%`);
  mirrorStatusToWizard(n, `⚡ Flashing firmware… ${pct}%`);
}

// Config push has no byte stream like flashing — progress is "commands sent /
// total". Reuse the board's progress-bar elements AND, when the Setup Wizard's
// connect step is on screen, surface the percent in its status row (so a
// non-technical user sees motion instead of an apparently-idle screen).
function reportPushProgress(n, done, total) {
  const pct = total > 0 ? Math.round(done / total * 100) : 0;
  const bar = document.getElementById(`b${n}-flash-bar`);
  if (bar) bar.style.width = `${pct}%`;
  const pctEl = document.getElementById(`b${n}-flash-pct`);
  if (pctEl) pctEl.textContent = `${pct}%`;
  setFlashStatus(n, `Pushing… ${done}/${total} settings (${pct}%)`);
  mirrorStatusToWizard(n, `📤 Pushing config… ${pct}%`);
}

// ─── Identify ─────────────────────────────────────────────────────
async function boardIdentify(n) {
  // Remote board — send ?IDENTIFY via the relay's MGMT channel
  if (remoteRelayForBoard[n]) {
    const relayN    = remoteRelayForBoard[n];
    const relayConn = boardConnections[relayN];
    if (!relayConn?.isConnected()) { showToast(`WCB ${relayN} (relay) not connected`, 'error'); return; }
    try {
      const sessionId    = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
      const idRelayFc    = _relayFuncChar(relayN);
      const idTargetFc   = _liveFuncChar(n);
      const idTargetWCB  = boardConfigs[n]?.wcbNumber     || n;
      const cmd = `${idRelayFc}MGMT,FRAG,${idTargetWCB},${sessionId},0,1,${idTargetFc}IDENTIFY`;
      termLog(relayN, cmd, 'in');
      await sendMgmtReliable(relayConn, cmd, null);
      showToast(`WCB ${n} identifying — watch the LED`, 'info', 5500);
    } catch (e) {
      showToast(`Identify failed: ${e.message}`, 'error');
    }
    return;
  }

  // Direct board — send straight over the serial connection
  const conn = boardConnections[n];
  if (!conn?.isConnected()) { showToast('Board not connected', 'error'); return; }
  try {
    const idFc = _liveFuncChar(n);
    await conn.send(`${idFc}IDENTIFY\r`);
    termLog(n, `${idFc}IDENTIFY`, 'in');
    showToast(`WCB ${n} identifying — watch the LED`, 'info', 5500);
  } catch (e) {
    showToast(`Identify failed: ${e.message}`, 'error');
  }
}

// ─── Factory Reset ────────────────────────────────────────────────
let _factoryResetSlot = null;   // board slot the factory-reset modal is open for

function boardFactoryReset(n) {
  if (remoteRelayForBoard[n]) {
    showToast('🔌 Connect via USB to factory reset — not available over wireless relay', 'warning');
    return;
  }
  const conn = boardConnections[n];
  if (!conn?.isConnected()) { showToast('Board not connected', 'error'); return; }

  _factoryResetSlot = n;
  document.getElementById('factory-reset-modal-title').textContent = `🏭 Factory Reset WCB ${n}`;
  document.getElementById('factory-reset-modal').classList.add('open');
}

function closeFactoryResetModal(event) {
  if (event && event.target !== document.getElementById('factory-reset-modal')) return;
  document.getElementById('factory-reset-modal').classList.remove('open');
  _factoryResetSlot = null;
}

function doFactoryResetWithFw() {
  const n = _factoryResetSlot;
  const pushConfig = document.getElementById('factory-reset-push-config').checked;
  document.getElementById('factory-reset-modal').classList.remove('open');
  _factoryResetSlot = null;
  if (!n) return;
  // Delegate to boardGo with factory mode — handles erase + flash + reconnect + push prompt
  boardGo(n, { mode: 'factory', pushConfig });
}

async function doFactoryResetEraseOnly() {
  const n = _factoryResetSlot;
  document.getElementById('factory-reset-modal').classList.remove('open');
  _factoryResetSlot = null;
  if (!n) return;

  const conn = boardConnections[n];
  if (!conn?.isConnected()) { showToast('Board not connected', 'error'); return; }

  // ── Erase-only path ──────────────────────────────────────────────
  const eraseOnlyFc = _liveFuncChar(n);
  termLog(n, `${eraseOnlyFc}ERASE,NVS`, 'in');
  try {
    await conn.send(`${eraseOnlyFc}ERASE,NVS\r`);
    // No countdown: the firmware erases as it runs the command and restarts after 4 s of a
    // quiet command queue (20 s at the latest, CLAUDE.md rule 11). The 4 s wait keeps the port
    // open - closing it resets a UART-bridge board - until the erase has certainly run. See
    // boardGo's erase path.
    termLog(n, 'Waiting for the erase to finish…', 'sys');
    showToast(`WCB ${n} erasing — do not disconnect…`, 'warning', 5000);
    await sleep(4000);
    termLog(n, 'NVS erased — board rebooting…', 'sys');
    updateBoardStatusBadge(n, 'default');

    await conn.closeForReconnect();
    updateConnectionUI(n, false);
    termLog(n, 'Board disconnected — attempting reconnect…', 'sys');

    (async () => {
      const reconnected = await conn.reconnect(10, 1500);
      if (reconnected) {
        updateConnectionUI(n, true);
        termLog(n, 'Reconnected after NVS erase', 'sys');
        showToast(`WCB ${n} reconnected`, 'success');
        termLog(n, 'Auto-pulling config…', 'sys');
        setTimeout(() => boardPull(n), 3000);
      } else {
        termLog(n, 'Could not auto-reconnect — reconnect manually', 'err');
        showToast(`WCB ${n} did not come back — reconnect manually`, 'error');
      }
    })();
  } catch (e) {
    showToast(`Erase failed: ${e.message}`, 'error');
  }
}

// ─── Toast Notifications ──────────────────────────────────────────
function showToast(message, type = 'info', duration = 3500) {
  const container = document.getElementById('toast-container');
  const toast     = document.createElement('div');
  toast.className = `toast ${type}`;
  const icon = type === 'success' ? '✅' : type === 'error' ? '❌' : type === 'warning' ? '⚠' : 'ℹ';

  // Error toasts stay longer; all toasts get copy + dismiss buttons.
  // A duration of 0 (or non-finite) means persistent — dismiss-only.
  const effectiveDuration = type === 'error' ? Math.max(duration, 12000) : duration;

  const copySvg = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2H3.5A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"/></svg>`;

  toast.innerHTML = `
    <span>${icon}</span>
    <span class="toast-msg">${escHtml(message)}</span>
    <button class="toast-btn toast-copy" title="Copy message">${copySvg}</button>
    <button class="toast-btn toast-dismiss" title="Dismiss">✕</button>`;

  toast.querySelector('.toast-copy').addEventListener('click', () => {
    navigator.clipboard.writeText(message).catch(() => {});
    const btn = toast.querySelector('.toast-copy');
    btn.textContent = '✓';
    btn.style.color = 'var(--green2)';
    setTimeout(() => { btn.innerHTML = copySvg; btn.style.color = ''; }, 1500);
  });
  toast.querySelector('.toast-dismiss').addEventListener('click', () => toast.remove());

  container.appendChild(toast);
  // Only auto-remove for a finite, positive duration — 0/Infinity = persistent.
  // (setTimeout coerces Infinity to 0, which would remove it immediately.)
  if (Number.isFinite(effectiveDuration) && effectiveDuration > 0) {
    setTimeout(() => toast.remove(), effectiveDuration);
  }
  return toast;
}

// Shows a persistent action prompt after a flash/factory reset reconnect.

// ─── Setup Wizard ─────────────────────────────────────────────────

// ── State ──────────────────────────────────────────────────────────
let wizardState = null;

function wizardDefaultState() {
  return {
    currentIdx:    0,
    steps:         [],
    quantity:      1,
    password:      '',
    mac2:          '00',
    mac3:          '00',
    delimiter:     '^',
    funcChar:      '?',
    cmdChar:       ';',
    boards:        [wizardDefaultBoard(1)],
    kyberEnabled:        false,
    kyberBoard:          1,
    kyberPort:           2,
    kyberBaud:           115200,
    kyberMarcduinoPort:  3,
    kyberTargets:        [],
    maestroEnabled: null,   // null = not yet chosen; true/false = explicit Yes/No
    maestros:      [],            // [{ boardSlot, id, port, baud }]
    etmEnabled:    true,
    etmConfig:     { timeoutMs:500, heartbeatSec:10, missedHeartbeats:5,
                     bootHeartbeatSec:2, messageCount:20, messageDelayMs:100,
                     checksumEnabled:true },
    needsFirmware:    false,
    eraseNvs:         true,
    activeBoardTab: 0,
    connectMode:   null,   // null = not chosen yet, 'all', 'seq'
    connectSeqN:   1,      // current board slot in sequential connect mode
    // ---- NaviCore (remote astromech brain; IS the special peer) ----
    // navicoreEnabled drives useSpecialPeer at save time; navicoreId is the
    // special-peer ID (default 20, changeable).
    navicoreEnabled: false,
    navicoreId:      20,
    useSpecialPeer:  false,   // set from navicoreEnabled — the firmware ?SPECIAL flag
    specialAlias:    '',
    // Control-system choice (step 3): 'navicore' | 'kyber' | 'other' | null.
    // Drives navicoreEnabled / kyberEnabled (mutually exclusive).
    controlSystem:   null,
  };
}

function wizardDefaultBoard(slotIndex) {
  return {
    wcbNumber:    slotIndex,
    hwVersion:    0,
    statusLedPin: 38,
    serialPorts: Array.from({length: 5}, () => ({ baud: 9600, label: '' })),
    // ---- Slot type metadata (Wizard-only, mirrors Phase B config-tool) ----
    type:         'wcb',   // 'wcb' | 'client'
    alias:        '',      // WCB alias (round-trips to firmware via ?ALIAS)
    clientAlias:  '',      // Client alias (Wizard-only; used when type='client')
  };
}

function wizardInitBoards(qty) {
  const prev = wizardState.boards;
  wizardState.boards = Array.from({length: qty}, (_, i) =>
    prev[i] ?? wizardDefaultBoard(i + 1)
  );
  if (wizardState.kyberBoard > qty) wizardState.kyberBoard = 1;
  // Reducing the slot count can leave activeBoardTab pointing past the end, which renders the
  // Board Identity step with an empty panel and no obviously-selected tab. Clamp it here, where
  // the array is resized, so every step that reads it stays in range.
  if (wizardState.activeBoardTab >= qty) wizardState.activeBoardTab = Math.max(0, qty - 1);

  // When the board count shrinks, any maestros/kybers that referenced a now-
  // truncated slot would later dereference ws.boards[m.boardSlot-1].wcbNumber
  // and throw (TypeError: cannot read property 'wcbNumber' of undefined).
  // Drop those orphaned entries here so identity / kyber / maestro / serial
  // steps and wizardExportConfig all see a self-consistent state.
  if (Array.isArray(wizardState.maestros)) {
    wizardState.maestros = wizardState.maestros.filter(m => m.boardSlot >= 1 && m.boardSlot <= qty);
  }
  if (Array.isArray(wizardState.kybers)) {
    wizardState.kybers = wizardState.kybers.filter(k => k.boardSlot >= 1 && k.boardSlot <= qty);
  }
  // If kyberBoard was already valid (<= qty) and pointed at a slot that's
  // now a Client (post-Phase-B), the kyber/maestro steps will catch and re-
  // prompt; nothing to truncate here.
}

// ── Step list ──────────────────────────────────────────────────────
function buildWizardSteps() {
  // Kyber and Maestro come before Serial so claimed ports are visible when labelling.
  // Network comes after Serial so port labels and claimed ports are set before network entry.
  // Step 3 is a single Control-System choice — NaviCore, Kyber, or Other (they're
  // mutually exclusive: Kyber can't run remote). The follow-up setup step (3b) is
  // whichever one was chosen; "Other" has no follow-up.
  const steps = ['welcome','quantity','identity','control'];
  if (wizardState.controlSystem === 'navicore') {
    steps.push('navicore-config');
  } else if (wizardState.controlSystem === 'kyber') {
    steps.push('kyber-config');
  }
  steps.push('maestro');
  if (wizardState.maestroEnabled) steps.push('maestro-config');
  steps.push('serial','network','etm','review','firmware','connect');
  return steps;
}

// ── Open / Close ───────────────────────────────────────────────────
function _wizardClearAllWatchers() {
  Object.keys(wizardConnectWatchers).forEach(n => {
    clearInterval(wizardConnectWatchers[n]);
    delete wizardConnectWatchers[n];
  });
  // Cancel any in-progress detect jobs (don't await — fire-and-forget on close)
  Object.keys(_wizPortDetectJobs).forEach(n => {
    _wizPortDetectJobs[n]?.cancel();
    delete _wizPortDetectJobs[n];
  });
  Object.keys(_wizPortConfigSnaps).forEach(n => delete _wizPortConfigSnaps[n]);
}

function openWizard() {
  _wizardOpen = true;
  _wizardSessionId++;           // invalidate any stale close timers from prior sessions
  _wizardClearAllWatchers();    // clear any lingering connect watchers
  wizardState = wizardDefaultState();
  wizardState.password = wizardGenPassword();
  wizardState.mac2     = wizardGenMacOctet();
  wizardState.mac3     = wizardGenMacOctet();
  wizardState.steps    = buildWizardSteps();
  document.getElementById('wizard-modal').classList.add('open');
  wizardRenderStep();
}

function closeWizard(event) {
  if (event && event.target !== document.getElementById('wizard-modal')) return;
  _wizardOpen = false;
  wizardCancelAutoAdvance();    // drop any pending card auto-advance
  _wizardClearAllWatchers();    // stop all board connect watchers when wizard closes
  document.getElementById('wizard-modal').classList.remove('open');
}

// ── Navigation ─────────────────────────────────────────────────────
function wizardNext() {
  wizardCancelAutoAdvance();   // a manual/auto advance supersedes any pending one
  const key = wizardState.steps[wizardState.currentIdx];

  // Validate before saving
  const err = wizardValidateStep(key);
  if (err) { showToast(err, 'error'); return; }

  wizardSaveStep(key);

  // Rebuild steps in case yes/no answers changed
  const wasKyber   = wizardState.kyberEnabled;
  const wasMaestro = wizardState.maestroEnabled;
  wizardState.steps = buildWizardSteps();

  // If we're on the last step, just advance to the connect step (don't apply yet)
  if (key === 'review') {
    wizardState.currentIdx++;
    wizardRenderStep();
    return;
  }

  // After firmware choice is made, record the flash mode for each board.
  // Skip Client slots entirely — there's no firmware to flash on a client
  // (it runs its own sketch) and nothing to push to (no WCB at that slot).
  if (key === 'firmware') {
    const modeVal = !wizardState.needsFirmware ? (wizardState.eraseNvs ? 'erase' : 'configure')
                  : wizardState.eraseNvs       ? 'factory'
                  :                              'update';
    wizardState.boards.forEach((b, i) => {
      if (b.type === 'client') return;
      boardFlashMode[i + 1]          = modeVal;
      boardAutoPushAfterFlash[i + 1] = true;
    });
  }

  if (wizardState.currentIdx < wizardState.steps.length - 1) {
    wizardState.currentIdx++;
    wizardRenderStep();
  }
}

function wizardBack() {
  wizardCancelAutoAdvance();   // don't let a pending auto-advance fire after going back
  if (wizardState.currentIdx > 0) {
    wizardSaveStep(wizardState.steps[wizardState.currentIdx]);
    wizardState.currentIdx--;
    wizardRenderStep();
  }
}

// ── Render shell ───────────────────────────────────────────────────
function wizardRenderStep() {
  const steps = wizardState.steps;
  const idx   = wizardState.currentIdx;
  const key   = steps[idx];

  // Title
  const titles = {
    'welcome':       'Setup Wizard',
    'quantity':      'Step 1 — System Size',
    'identity':      'Step 2 — Board Identity',
    'control':        'Step 3 — Control System',
    'navicore-config':'Step 3b — NaviCore Setup',
    'kyber-config':  'Step 3b — Kyber Setup',
    'maestro':       'Step 4 — Maestro Controller',
    'maestro-config':'Step 4b — Maestro Setup',
    'serial':        'Step 5 — Serial Ports',
    'network':       'Step 6 — Network',
    'etm':           'Step 7 — Ensured Transmission Mode (ETM)',
    'review':        'Review — Almost Done!',
    'firmware':      'Step 8 — Firmware',
    'connect':       'Connect & Push',
  };
  document.getElementById('wizard-modal-title').textContent = titles[key] ?? 'Setup Wizard';

  // Dots
  const dotWrap = document.getElementById('wizard-step-indicator');
  dotWrap.innerHTML = steps.map((s, i) => {
    const cls = i < idx ? 'wizard-dot done' : i === idx ? 'wizard-dot active' : 'wizard-dot';
    return `<span class="${cls}"></span>`;
  }).join('');

  // Nav buttons
  document.getElementById('wizard-back-btn').style.visibility = idx === 0 ? 'hidden' : '';
  const nextBtn = document.getElementById('wizard-next-btn');

  // Export button — only shown on the review step, inserted just before Next
  let exportBtn = document.getElementById('wizard-export-btn');
  if (key === 'review') {
    if (!exportBtn) {
      exportBtn = document.createElement('button');
      exportBtn.id        = 'wizard-export-btn';
      exportBtn.className = 'btn btn-ghost btn-sm';
      exportBtn.textContent = '💾 Export Config';
      exportBtn.onclick   = wizardExportConfig;
      nextBtn.parentNode.insertBefore(exportBtn, nextBtn);
    }
  } else if (exportBtn) {
    exportBtn.remove();
  }

  if (key === 'connect') {
    // Always hide the next button during the connect step — wizardCheckAllDone
    // re-shows it when every board is done.  Auto-select sequential mode if not set.
    nextBtn.style.display = 'none';
    if (!wizardState.connectMode) {
      setTimeout(() => wizardSelectConnectMode('seq'), 0);
    } else {
      // RE-ENTRY (user hit Back, edited something, came forward again). connectMode
      // survives for the whole wizard session, so the branch above no longer fires —
      // and it is the only caller of wizardApplyConfig() and _wizPortOpenPanel(). Without
      // this branch the post-Back edits never reach boardConfigs (so the push sends the
      // pre-Back config) and the port panel stays stuck on its "Loading ports…"
      // placeholder, because wizardRenderStep just replaced the whole step body.
      // connectSeqN runs one past the last slot once every board is done (that is what the
      // "All boards configured" banner tests), so it is not always a real slot.
      const n    = wizardState.connectSeqN;
      const busy = !!wizardConnectWatchers[n] || !!boardConnections[n]?.isConnected?.();
      const inRange = n >= 1 && n <= wizardState.boards.length;
      if (!busy && inRange) {
        // Only when this slot is idle: wizardApplyConfig() overwrites boardConfigs from
        // wizardState, which would clobber a config a live/in-flight board just pulled,
        // and re-opening the panel under an active watcher would race its own connect.
        wizardApplyConfig();
        setTimeout(() => _wizPortOpenPanel(n), 0);
      }
    }
  } else if (key === 'review') {
    nextBtn.textContent = 'Apply & Connect →';
    nextBtn.disabled = false;
    nextBtn.style.display = '';
    nextBtn.onclick = wizardNext;
  } else {
    nextBtn.textContent = 'Next →';
    nextBtn.disabled = false;
    nextBtn.style.display = '';
    nextBtn.onclick = wizardNext;
  }

  // Body
  const body = document.getElementById('wizard-body');
  body.innerHTML = wizardBuildStepHTML(key);

  // Post-render hooks
  if (key === 'connect') wizardStartConnectWatchers();
}

// ── Tooltip helper — renders a ⓘ icon that shows a hint on hover ──
const wizHint = (tip, cls = '') => `<span class="wiz-hint${cls ? ' ' + cls : ''}" data-tip="${tip}">ⓘ</span>`;

// ── Per-step HTML builders ─────────────────────────────────────────
function wizardBuildStepHTML(key) {
  switch (key) {
    case 'welcome':      return wizardHTMLWelcome();
    case 'quantity':     return wizardHTMLQuantity();
    case 'network':      return wizardHTMLNetwork();
    case 'identity':     return wizardHTMLIdentity();
    case 'serial':       wizardState.activeBoardTab = 0; return wizardHTMLSerial();
    case 'control':      return wizardHTMLControl();
    case 'navicore-config': return wizardHTMLNavicoreConfig();
    case 'kyber-config': return wizardHTMLKyberConfig();
    case 'maestro':      return wizardHTMLMaestro();
    case 'maestro-config': return wizardHTMLMaestroConfig();
    case 'etm':          return wizardHTMLEtm();
    case 'review':       return wizardHTMLReview();
    case 'firmware':     return wizardHTMLFirmware();
    case 'connect':      return wizardHTMLConnect();
    default: return '';
  }
}

function wizardHTMLWelcome() {
  return `
    <div class="wizard-hero">
      <div class="wizard-hero-icon">📡</div>
      <div class="wizard-hero-title">Welcome to the WCB Setup Wizard</div>
      <div class="wizard-hero-desc">
        This wizard will walk you through configuring your Wireless Communication Board system
        step by step. No technical knowledge required — just answer the questions and we'll
        handle the rest. At the end we'll connect to each board and push the configuration
        automatically.
      </div>
    </div>
    <div class="wizard-info-block">
      <div class="wizard-info-row">
        <span class="wizard-info-icon">ℹ</span>
        <div>
          <strong>What you'll need</strong><br>
          Chrome or Edge browser · About 5 minutes
        </div>
      </div>
      <div class="wizard-info-divider"></div>
      <div class="wizard-info-row">
        <span class="wizard-info-icon">🔌</span>
        <div>
          <strong>Connecting your boards</strong><br>
          <strong>Preferred:</strong> Connect all boards via their own USB cable simultaneously — the wizard will push to each one automatically.<br>
          <strong>Alternatively:</strong> Connect and configure one board at a time, repeating the connect &amp; push step for each board.
        </div>
      </div>
    </div>`;
}

function wizardHTMLQuantity() {
  const q            = wizardState.quantity;
  const showExpanded = q > 8;

  const primaryBtns = Array.from({length: 8}, (_, i) => {
    const n = i + 1;
    return `<button class="wizard-qty-btn ${n === q ? 'selected' : ''}"
              onclick="wizardSelectQty(${n})">${n}</button>`;
  }).join('');

  const expandedBtns = Array.from({length: 12}, (_, i) => {
    const n = i + 9;
    return `<button class="wizard-qty-btn ${n === q ? 'selected' : ''}"
              onclick="wizardSelectQty(${n})">${n}</button>`;
  }).join('');

  return `
    <div class="wizard-section-title">How many slots total in your system?</div>
    <div class="wizard-section-desc">Count <strong>WCBs + WCB_Clients</strong> combined — each occupies one ID slot (they share the same ID/MAC address space).</div>
    <div class="wizard-qty-grid">
      ${primaryBtns}
      <button id="wiz-qty-more-btn" class="wizard-qty-btn wizard-qty-more"
              style="grid-column:1/-1${showExpanded ? ';display:none' : ''}"
              onclick="wizardExpandQty()">More…</button>
    </div>
    <div id="wiz-qty-expanded" class="wizard-qty-grid"
         style="margin-top:8px${showExpanded ? '' : ';display:none'}">
      ${expandedBtns}
    </div>`;
}

function wizardExpandQty() {
  const moreBtn = document.getElementById('wiz-qty-more-btn');
  const expanded = document.getElementById('wiz-qty-expanded');
  if (moreBtn)  moreBtn.style.display  = 'none';
  if (expanded) expanded.style.display = 'grid';
}

function wizardHTMLNetwork() {
  const { password, mac2, mac3, delimiter, funcChar, cmdChar } = wizardState;
  return `
    <div class="wizard-section-title">Network Configuration</div>
    <div class="wizard-section-desc">All boards in the same system must share these settings. We've suggested random secure values — feel free to change them.</div>
    <div class="wizard-field-row">
      <label>ESP-NOW Password</label>${wizHint('Shared password for all boards on this network. Every board must use the same password to communicate with each other.')}
      <input id="wiz-password" type="text" value="${escHtml(password)}" spellcheck="false">
      <button class="wizard-gen-btn" title="Generate random" onclick="wizardFillGen('wiz-password','password')">🎲</button>
    </div>
    <div class="wizard-field-row">
      <label>MAC Octet 2 ${wizHint('Second byte of the custom MAC address. All boards on the same network must share identical octets — this is what separates your network from others nearby. Use 🎲 to randomize if the one presented does not work.')}</label>
      <input id="wiz-mac2" type="text" maxlength="2" value="${escHtml(mac2)}"
             style="text-transform:uppercase;max-width:80px" spellcheck="false">
      <button class="wizard-gen-btn" title="Generate random" onclick="wizardFillGen('wiz-mac2','mac')">🎲</button>
    </div>
    <div class="wizard-field-row">
      <label>MAC Octet 3 ${wizHint('Third byte of the broadcast MAC address. Together with Octet 2, this uniquely identifies your network group. Use 🎲 to randomize if the one presented does not work.')}</label>
      <input id="wiz-mac3" type="text" maxlength="2" value="${escHtml(mac3)}"
             style="text-transform:uppercase;max-width:80px" spellcheck="false">
      <button class="wizard-gen-btn" title="Generate random" onclick="wizardFillGen('wiz-mac3','mac')">🎲</button>
    </div>

    <div class="wizard-section-title" style="margin-top:18px">Command Characters</div>
    <div class="wizard-section-desc">Advanced — only change these if your system requires non-default characters. All boards must share the same values.</div>
    <div class="wizard-field-row">
      <label>Delimiter ${wizHint('Character that separates multiple commands in a single message. Default is ^. All boards must share the same value.')}</label>
      <input id="wiz-delim" type="text" maxlength="1" value="${escHtml(delimiter)}"
             style="max-width:60px;font-family:monospace" spellcheck="false">
      <span class="wizard-hint">default: <code>^</code></span>
    </div>
    <div class="wizard-field-row">
      <label>Function Char ${wizHint('Prefix character that marks a WCB board Configuration command (e.g. ?reboot, ?IDENTIFY). Default is ?. All boards must share the same value.')}</label>
      <input id="wiz-funcchar" type="text" maxlength="1" value="${escHtml(funcChar)}"
             style="max-width:60px;font-family:monospace" spellcheck="false">
      <span class="wizard-hint">default: <code>?</code></span>
    </div>
    <div class="wizard-field-row">
      <label>Command Char ${wizHint('Prefix character for routing commands to connected peripherals (e.g. Kyber, Maestro). Default is ;. All boards must share the same value.')}</label>
      <input id="wiz-cmdchar" type="text" maxlength="1" value="${escHtml(cmdChar)}"
             style="max-width:60px;font-family:monospace" spellcheck="false">
      <span class="wizard-hint">default: <code>;</code></span>
    </div>`;
}

function wizardHTMLIdentity() {
  const tabs   = wizardBoardTabs('identity');
  const panels = wizardState.boards.map((b, i) => {
    const hwOpts = Object.entries(WCBParser.HW_VERSION_MAP).map(([val, info]) =>
      `<option value="${val}" ${b.hwVersion == val ? 'selected' : ''}>${info.display}</option>`
    ).join('');
    const ledPin    = b.statusLedPin || 38;
    const ledShown  = (b.hwVersion === 31 || b.hwVersion === 32);
    const isCustom  = ![38, 48, 47].includes(ledPin);
    const isClient  = b.type === 'client';
    const wcbChecked    = isClient ? ''        : 'checked';
    const clientChecked = isClient ? 'checked' : '';
    return `
      <div class="wizard-tab-panel ${i === wizardState.activeBoardTab ? 'active' : ''}" id="wiz-panel-identity-${i}">

        <!-- Slot Type — WCB vs WCB_Client. Wizard-only metadata.
             Flipping hides the WCB-specific fields and shows the Client
             fields; it never sends anything to a physical board. -->
        <div style="display:flex;gap:18px;align-items:center;padding-bottom:10px;border-bottom:1px solid var(--border);margin-bottom:12px;font-size:13px">
          <span style="opacity:0.75;font-weight:500">Type:</span>
          <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer">
            <input type="radio" name="wiz-slot-type-${i}" value="wcb" ${wcbChecked}
                   onchange="wizardOnSlotTypeChange(${i})"><span>WCB</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer">
            <input type="radio" name="wiz-slot-type-${i}" value="client" ${clientChecked}
                   onchange="wizardOnSlotTypeChange(${i})"><span>WCB_Client</span>
          </label>
          ${wizHint('A slot is either a WCB board or a WCB_Client device — they share the same ID/MAC. Clients run their own sketch; the Wizard observes them but cannot flash or configure them.')}
        </div>

        <!-- WCB fields (hidden when type='client') -->
        <div id="wiz-b${i}-wcb-fields" style="${isClient ? 'display:none' : ''}">
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">

            <!-- WCB # -->
            <div style="display:flex;flex-direction:column;gap:4px;width:62px;flex-shrink:0">
              <div class="wizard-ident-label">WCB # ${wizHint(`Unique ID for this board (1–${WCB_MAX}). Each board must have a different number.`)}</div>
              <input id="wiz-b${i}-wcbnum" type="number" min="1" max="${WCB_MAX}" value="${b.wcbNumber}"
                     class="wizard-ident-input">
            </div>

            <!-- Hardware Version -->
            <div style="display:flex;flex-direction:column;gap:4px;width:140px;flex-shrink:0">
              <div class="wizard-ident-label">Hardware Version ${wizHint('PCB version printed on the board label as VER:X.X — see the photo below.')}</div>
              <select id="wiz-b${i}-hwver" onchange="wizardOnHWVerChange(${i})" class="wizard-ident-input">
                <option value="0">— Select —</option>
                ${hwOpts}
              </select>
            </div>

            <!-- LED Pin (HW 3.1/3.2) -->
            <div id="wiz-b${i}-led-row" style="${ledShown?'display:flex':'display:none'};flex-direction:column;gap:4px;flex-shrink:0">
              <div class="wizard-ident-label" style="text-align:center;justify-content:center">
                LED Pin ${wizHint('GPIO pin for the NeoPixel LED. Default 38. Alternatives: 48, 47.', 'tip-left')}
              </div>
              <div style="display:flex;gap:4px">
                <select id="wiz-b${i}-ledpin" class="wizard-ident-input" style="width:82px"
                        onchange="wizardOnLEDPinChange(${i})">
                  <option value="38" ${!isCustom&&ledPin==38?'selected':''}>38</option>
                  <option value="48" ${!isCustom&&ledPin==48?'selected':''}>48</option>
                  <option value="47" ${!isCustom&&ledPin==47?'selected':''}>47</option>
                  <option value="0"  ${isCustom?'selected':''}>Other…</option>
                </select>
                <input type="number" id="wiz-b${i}-ledpin-custom" class="wizard-ident-input"
                       min="0" max="48" placeholder="GPIO #"
                       value="${isCustom ? ledPin : ''}"
                       style="display:${isCustom?'':'none'};width:70px">
              </div>
            </div>

            <!-- Alias (WCB-side; round-trips via ?ALIAS) -->
            <div style="display:flex;flex-direction:column;gap:4px;width:180px;flex-shrink:0">
              <div class="wizard-ident-label">Alias ${wizHint('Friendly name for this WCB (e.g. Body, Dome). ≤24 chars. Saved to the WCB.')}</div>
              <input id="wiz-b${i}-alias" type="text" maxlength="24" placeholder="e.g. Body"
                     value="${escHtml(b.alias || '')}" class="wizard-ident-input">
            </div>

          </div>

          <!-- HW 3.2 dual-USB-port flashing guidance — toggled by wizardOnHWVerChange -->
          <div id="wiz-b${i}-s3usb-note" style="${b.hwVersion === 32 ? '' : 'display:none'}">
            ${s3PortGuidanceBoxHTML('margin:12px 0 0')}
          </div>
        </div>

        <!-- Client fields (shown when type='client') -->
        <div id="wiz-b${i}-client-fields" style="${isClient ? '' : 'display:none'}">
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">

            <div style="display:flex;flex-direction:column;gap:4px;width:62px;flex-shrink:0">
              <div class="wizard-ident-label">ID ${wizHint(`The device_id this client occupies in your network (1–${WCB_MAX}). Must be unique among all slots.`)}</div>
              <input id="wiz-b${i}-cnum" type="number" min="1" max="${WCB_MAX}" value="${b.wcbNumber}"
                     class="wizard-ident-input">
            </div>

            <div style="display:flex;flex-direction:column;gap:4px;width:220px;flex-shrink:0">
              <div class="wizard-ident-label">Client Alias ${wizHint('Friendly name for this client device. Wizard-only — the client device has no Wizard-config of its own. ≤24 chars.')}</div>
              <input id="wiz-b${i}-calias" type="text" maxlength="24" placeholder="e.g. Dome Sensor"
                     value="${escHtml(b.clientAlias || '')}" class="wizard-ident-input">
            </div>

            <div style="flex:1 1 100%;opacity:0.7;font-size:12px;padding-top:6px">
              Client devices run their own sketch (using the WCB_Client library).
              The Wizard does not flash, push to, or pull from a client.
            </div>

          </div>
        </div>

      </div>`;
  }).join('');

  // ─── Special slot (ID 20) ───────────────────────────────────────────
  // Renders only when wizardState.useSpecialPeer is set. Always a client
  // (no WCB lives at ID 20 by design); the alias is Wizard-only.
  const specialPanel = wizardState.useSpecialPeer ? `
    <div style="margin-top:20px;padding:14px;border:1px dashed var(--border);border-radius:8px;background:rgba(0,0,0,0.03)">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
        <strong>Special Slot — ID 20</strong>
        <span style="opacity:0.7;font-size:12px">always a WCB_Client (out-of-band)</span>
      </div>
      <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap">
        <div style="display:flex;flex-direction:column;gap:4px;width:220px;flex-shrink:0">
          <div class="wizard-ident-label">Client Alias ${wizHint('Friendly name for the ID-20 client device. Wizard-only.')}</div>
          <input id="wiz-special-alias-ident" type="text" maxlength="24" placeholder="e.g. Pump Controller"
                 value="${escHtml(wizardState.specialAlias || '')}"
                 oninput="wizardState.specialAlias = this.value.slice(0,24)"
                 class="wizard-ident-input">
        </div>
      </div>
    </div>` : '';
  // Real board photo — shows the silkscreened label with VER: clearly visible.
  const labelSVG = `
    <div class="wizard-hw-label-hint">
      <div class="wizard-hw-label-caption">The version number is silkscreened directly onto the PCB. Look for <strong>VER:</strong> on the board label:</div>
      <img src="../Images/LabelOnly.jpg" class="wizard-hw-label-svg" alt="WCB PCB label showing version number location">
      <div class="wizard-hw-label-note">Every WCB hardware version has this text printed on the board. The number after <code>VER:</code> is what you need — e.g. <code>VER:2.4</code> → select <strong>2.4</strong>.</div>
    </div>`;

  return `
    <div class="wizard-section-title">Slot Identity</div>
    <div class="wizard-section-desc">For each slot, choose its type. WCB slots need a hardware version; Client slots only need an alias. Slot order follows the ID — clients keep their assigned ID just like WCBs.</div>
    ${tabs}${panels}${specialPanel}
    ${labelSVG}`;
}

function wizardOnHWVerChange(i) {
  const hwVal  = parseInt(document.getElementById(`wiz-b${i}-hwver`)?.value ?? 0);
  const ledRow = document.getElementById(`wiz-b${i}-led-row`);
  if (ledRow) ledRow.style.display = (hwVal === 31 || hwVal === 32) ? 'flex' : 'none';
  // HW 3.2 (S3) has two USB ports — show the flash/monitor port guidance.
  const s3Note = document.getElementById(`wiz-b${i}-s3usb-note`);
  if (s3Note) s3Note.style.display = (hwVal === 32) ? '' : 'none';
  // No automatic LED-pin default per HW version — see onHWVersionChange for why the
  // 3.1→38 / 3.2→48 rule was wrong (identical DevKitC on both PCBs, no LED net on
  // either carrier). The pin stays at whatever the user picked / the firmware default.
}

// Flip a slot between WCB and Client. Reveals/hides the per-type field
// blocks and updates wizardState; doesn't touch boardConfigs or send
// anything to a board — that happens at the end via wizardApplyConfig.
function wizardOnSlotTypeChange(i) {
  const chosen = document.querySelector(`input[name="wiz-slot-type-${i}"]:checked`)?.value;
  if (!wizardState.boards[i]) return;
  const isClient = (chosen === 'client');
  wizardState.boards[i].type = isClient ? 'client' : 'wcb';
  const wcbFields    = document.getElementById(`wiz-b${i}-wcb-fields`);
  const clientFields = document.getElementById(`wiz-b${i}-client-fields`);
  if (wcbFields)    wcbFields.style.display    = isClient ? 'none' : '';
  if (clientFields) clientFields.style.display = isClient ? ''     : 'none';
  // Keep the two ID inputs in sync so flipping back and forth doesn't
  // surprise the user with a different ID after the toggle.
  const src = document.getElementById(isClient ? `wiz-b${i}-wcbnum` : `wiz-b${i}-cnum`);
  const dst = document.getElementById(isClient ? `wiz-b${i}-cnum`   : `wiz-b${i}-wcbnum`);
  if (src && dst && src.value) dst.value = src.value;
}

function wizardOnLEDPinChange(i) {
  const sel    = document.getElementById(`wiz-b${i}-ledpin`);
  const custom = document.getElementById(`wiz-b${i}-ledpin-custom`);
  if (custom) custom.style.display = sel?.value === '0' ? '' : 'none';
}

function wizardHTMLSerial() {
  // Snap activeBoardTab off any Client slot before rendering so the
  // tab strip and panels stay in sync (only WCBs are visible here).
  if ((wizardState.boards[wizardState.activeBoardTab]?.type || 'wcb') === 'client') {
    const firstWcb = wizardNextWcbSlot(1);
    wizardState.activeBoardTab = firstWcb ? firstWcb - 1 : 0;
  }
  const tabs   = wizardBoardTabs('serial');
  const panels = wizardState.boards.map((b, i) => {
    // Client slots aren't configurable here — they run their own sketch
    // with their own serial setup. Render nothing for them.
    if ((b.type || 'wcb') === 'client') return '';
    const boardSlot = i + 1;

    // Build a claim map: portNum (1-based) → { owner, baud }
    // Kyber claims its port at 115200; each Maestro claims its port at its configured baud
    const claims = {};
    if (wizardState.kyberEnabled && wizardState.kyberBoard === boardSlot) {
      claims[wizardState.kyberPort] = { owner: 'Kyber Maestro', baud: wizardState.kyberBaud };
      if (wizardState.kyberMarcduinoPort) {
        claims[wizardState.kyberMarcduinoPort] = { owner: 'Kyber Marcduino', baud: 9600 };
      }
    }
    for (const m of wizardState.maestros) {
      if (m.boardSlot === boardSlot) {
        claims[m.port] = { owner: `Maestro ID ${m.id}`, baud: m.baud };
      }
    }

    const rows = b.serialPorts.map((sp, p) => {
      const portNum  = p + 1;
      const claim    = claims[portNum];

      if (claim) {
        // Claimed port — baud locked, label pre-filled (user can still customise it)
        const displayLabel = sp.label || claim.owner;
        return `<tr style="background:var(--card-bg2,rgba(0,0,0,0.08))">
          <td>Serial ${portNum}</td>
          <td>
            <span style="font-family:var(--mono);font-size:12px">${claim.baud.toLocaleString()}</span>
            <span style="font-size:10px;color:var(--text3);margin-left:4px">(locked)</span>
            <input type="hidden" id="wiz-b${i}-s${p}-baud" value="${claim.baud}">
          </td>
          <td style="display:flex;align-items:center;gap:6px">
            <input type="text" id="wiz-b${i}-s${p}-label" value="${escHtml(displayLabel)}"
                   style="min-width:100px" placeholder="label">
            <span style="font-size:10px;color:var(--text3);white-space:nowrap">🔒 ${claim.owner}</span>
          </td>
        </tr>`;
      }

      // Normal editable port
      const maxBaud  = p >= 2 ? 57600 : Infinity;
      const safeBaud = Math.min(sp.baud, maxBaud);
      const baudOpts = BAUD_RATES.filter(r => r <= maxBaud).map(r =>
        `<option value="${r}" ${r === safeBaud ? 'selected' : ''}>${r.toLocaleString()}</option>`
      ).join('');
      return `<tr>
        <td>Serial ${portNum}</td>
        <td><select id="wiz-b${i}-s${p}-baud">${baudOpts}</select></td>
        <td><input type="text" id="wiz-b${i}-s${p}-label" value="${escHtml(sp.label)}"
                   placeholder="optional label" style="min-width:100px"></td>
      </tr>`;
    }).join('');

    return `
      <div class="wizard-tab-panel ${i === wizardState.activeBoardTab ? 'active' : ''}" id="wiz-panel-serial-${i}">
        <table class="wizard-serial-table">
          <thead><tr><th>Port</th><th>Baud Rate ${wizHint('Communication speed for this serial port. Must match the baud rate of the device connected to it.')}</th><th>Label ${wizHint('Optional name for this port to remind you what is connected (e.g. Kyber, Maestro, GPS). Useful for troubleshooting.')}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }).join('');

  return `
    <div class="wizard-section-title">Serial Port Configuration</div>
    <div class="wizard-section-desc">Set the baud rate for each serial port and add an optional label.
      Ports already claimed by Kyber or Maestro are shown with a locked baud rate and a pre-filled label — you can still rename them.</div>
    ${tabs}${panels}`;
}

function wizardHTMLControl() {
  const cs = wizardState.controlSystem;   // 'navicore' | 'kyber' | 'other' | null
  return `
    <div class="wizard-section-title">Control System</div>
    <div class="wizard-section-desc">How are your animations driven? Pick one — <strong>NaviCore</strong> and <strong>Kyber</strong> can't be used together.</div>
    <div class="wizard-choice-grid three">
      <button class="wizard-choice-btn navicore-yes ${cs === 'navicore' ? 'selected' : ''}" onclick="wizardSetControl('navicore',this)">
        <img src="../Images/navicore-icon.png" class="wizard-choice-logo" alt="NaviCore">
        <span class="wizard-choice-label"><span class="navicore-wordmark">Navi<span>Core</span></span></span>
        <span class="navicore-tagline">ASTROMECH ANIMATION CONTROLLER</span>
        <span class="wizard-choice-desc">Remote brain on ID 20 — broadcasts Maestro commands to every board</span>
      </button>
      <button class="wizard-choice-btn kyber-yes ${cs === 'kyber' ? 'selected' : ''}" onclick="wizardSetControl('kyber',this)">
        <img src="../Images/kyberLogo.png" class="wizard-choice-banner" alt="Kyber Controls">
        <span class="wizard-choice-label">Kyber</span>
        <span class="wizard-choice-desc">One WCB drives a Kyber sound board over serial</span>
      </button>
      <button class="wizard-choice-btn ${cs === 'other' ? 'selected-no' : ''}" onclick="wizardSetControl('other',this)">
        <span class="wizard-choice-icon">🎛️</span>
        <span class="wizard-choice-label">Other / None</span>
        <span class="wizard-choice-desc">Neither NaviCore nor Kyber — standard WCB setup</span>
      </button>
    </div>`;
}

function wizardHTMLNavicoreConfig() {
  const id = wizardState.navicoreId || 20;
  const idOpts = Array.from({length: 20}, (_, i) => i + 1)
    .map(n => `<option value="${n}" ${n === id ? 'selected' : ''}>${n}${n === 20 ? ' — default' : ''}</option>`).join('');
  return `
    <div class="wizard-section-title">NaviCore Setup</div>
    <div class="wizard-section-desc">NaviCore runs as a remote peer on its own reserved ID, outside the numbered 1…N boards. It broadcasts Maestro animations over the mesh — every board with a Maestro listens automatically.</div>
    <div class="wizard-field-row">
      <label>NaviCore ID ${wizHint('The reserved peer ID NaviCore communicates on. Defaults to 20 (the out-of-band slot). Only change this if your NaviCore is configured for a different ID.')}</label>
      <select id="wiz-navicore-id">${idOpts}</select>
    </div>`;
}

function wizardHTMLKyberConfig() {
  // Only WCB slots can host a Kyber — Client slots run their own sketch and
  // don't have the firmware to drive a Kyber. Snap kyberBoard to a WCB slot
  // first so the dropdown's selected value always points at something valid.
  const firstWcb = wizardNextWcbSlot(1);
  if (!firstWcb) {
    // All Clients — no valid kyber host. Same banner pattern as Maestro.
    return `
      <div class="wizard-section-title">Kyber Setup</div>
      <div class="wizard-warn-banner" style="background:#fffbe8;border:1px solid #e8c850;padding:12px;border-radius:6px;margin-top:10px">
        ⚠️ No WCB slots are configured — every slot in this system is a WCB_Client.
        A Kyber sound controller can only be hosted by a WCB (Clients run their own sketch).
        Go back and change at least one slot's <b>Type</b> to <b>WCB</b>, or skip Kyber.
      </div>`;
  }
  if ((wizardState.boards[wizardState.kyberBoard - 1]?.type || 'wcb') === 'client') {
    wizardState.kyberBoard = firstWcb;
  }
  const { kyberBoard, kyberPort, kyberBaud, kyberMarcduinoPort, quantity } = wizardState;
  const boardOpts = Array.from({length: quantity}, (_, i) => {
    if ((wizardState.boards[i]?.type || 'wcb') === 'client') return '';
    return `<option value="${i+1}" ${(i+1) === kyberBoard ? 'selected' : ''}>Board ${i+1} (WCB ${wizardState.boards[i].wcbNumber})</option>`;
  }).filter(Boolean).join('');
  // S1/S2 only: the firmware refuses ?KYBER,LOCAL on S3-S5 (software serial can't receive the
  // Kyber's 115200). kyberPort is always 1 or 2 here - it defaults to 2 and is only ever read
  // back from this select.
  const maestroPortOpts = [1, 2].map(p =>
    `<option value="${p}" ${p === kyberPort ? 'selected' : ''}>Serial ${p}</option>`
  ).join('');
  const kyberBaudRates = [9600, 38400, 57600, 115200];
  const baudOpts = kyberBaudRates.map(r =>
    `<option value="${r}" ${r === kyberBaud ? 'selected' : ''}>${r.toLocaleString()}</option>`
  ).join('');
  // Marcduino port excludes the Maestro port
  const marcPortOpts = `<option value="0">— None —</option>` +
    Array.from({length: 5}, (_, p) => {
      const pn = p + 1;
      if (pn === kyberPort) return '';
      return `<option value="${pn}" ${pn === kyberMarcduinoPort ? 'selected' : ''}>Serial ${pn}</option>`;
    }).join('');
  return `
    <div class="wizard-section-title">Kyber Setup</div>
    <div class="wizard-section-desc">Select which board and serial ports the Kyber sound controller is connected to. Maestro targets can be added on the next screen and in the config page.</div>

    <div class="wizard-field-row">
      <label>Local Kyber Board</label>${wizHint('Which WCB is physically connected to the Kyber via serial cable.')}
      <select id="wiz-kyber-board">${boardOpts}</select>
    </div>

    <div class="wizard-subsection-title">Kyber&#39;s Maestro Port</div>
    <div class="wizard-field-row">
      <label>Serial Port ${wizHint('Which serial port on that board the Kyber TX/RX wires are connected to from the Maestro port on the Kyber. Serial 1 or 2 only: Serial 3-5 are software serial and cannot receive the Kyber at 115,200.')}</label>
      <select id="wiz-kyber-port" onchange="onWizKyberPortChange()">${maestroPortOpts}</select>
    </div>
    <div class="wizard-field-row">
      <label>Baud Rate ${wizHint('Communication speed for the Kyber Maestro port. Use 115,200 for current Kyber firmware or 57,600 for older versions.')}</label>
      <select id="wiz-kyber-baud">${baudOpts}</select>
      <span style="font-size:11px;color:var(--text3);margin-left:8px">115,200 current · 57,600 older</span>
    </div>

    <div class="wizard-subsection-title" style="margin-top:14px">Kyber&#39;s Marcduino Port</div>
    <div class="wizard-section-desc" style="margin-bottom:8px">The Marcduino port lets Kyber receive broadcast commands. Baud is always 9,600 and broadcasts are enabled automatically.</div>
    <div class="wizard-field-row">
      <label>Serial Port ${wizHint('Which serial port on that board the Kyber Marcduino TX/RX wires are connected to. Broadcasts will be enabled on this port automatically.')}</label>
      <select id="wiz-kyber-marcduino-port">${marcPortOpts}</select>
    </div>`;
}

function onWizKyberPortChange() {
  const kyberPort = parseInt(document.getElementById('wiz-kyber-port')?.value) || null;
  const marcSel   = document.getElementById('wiz-kyber-marcduino-port');
  if (!marcSel) return;
  const currentMarc = parseInt(marcSel.value) || 0;
  marcSel.innerHTML = '<option value="0">— None —</option>' +
    Array.from({length: 5}, (_, p) => {
      const pn = p + 1;
      if (pn === kyberPort) return '';
      return `<option value="${pn}" ${pn === currentMarc ? 'selected' : ''}>Serial ${pn}</option>`;
    }).join('');
}

function wizardHTMLMaestro() {
  // Auto-select Yes when Kyber is enabled and user hasn't explicitly declined.
  // Kyber requires a Maestro, so if the user said Yes to Kyber, Maestro is implied.
  if (wizardState.kyberEnabled && wizardState.maestroEnabled !== false) {
    wizardState.maestroEnabled = true;
  }
  const yes = wizardState.maestroEnabled === true;
  const no  = wizardState.maestroEnabled === false;
  return `
    <div class="wizard-section-title">Maestro Servo Controller</div>
    <div class="wizard-section-desc">Are any of your WCBs connected to a Pololu Maestro servo controller?</div>
    <div class="wizard-choice-grid">
      <button class="wizard-choice-btn maestro-yes ${yes ? 'selected' : ''}" onclick="wizardSetChoice('maestroEnabled',true,this)">
        <img src="../Images/PololuLogo.png" class="wizard-choice-logo" alt="Pololu Maestro">
        <span class="wizard-choice-label">Yes, I use Maestro</span>
        <span class="wizard-choice-desc">One or more WCBs control Maestro boards via serial</span>
      </button>
      <button class="wizard-choice-btn ${no ? 'selected-no' : ''}" onclick="wizardSetChoice('maestroEnabled',false,this)">
        <span class="wizard-choice-icon">✕</span>
        <span class="wizard-choice-label">No Maestro</span>
        <span class="wizard-choice-desc">Skip Maestro configuration</span>
      </button>
    </div>`;
}

function wizardHTMLMaestroConfig() {
  // Maestros can only live on WCB slots (Clients run their own sketch and
  // don't have the WCB firmware to drive a Maestro). Snap any maestro
  // currently pointing at a Client slot to the first WCB slot.
  const firstWcb = wizardNextWcbSlot(1);
  if (!firstWcb) {
    // All slots are Clients — there's no WCB to host a Maestro. Render a
    // banner explaining this; do NOT seed a maestros[] entry on a Client
    // slot (would later dereference ws.boards[0].wcbNumber for the WCB
    // build, even though slot 1 is a Client).
    wizardState.maestros = [];   // clear any stale entries from before re-type
    return `
      <div class="wizard-section-title">Maestro Servo Controller Configuration</div>
      <div class="wizard-warn-banner" style="background:#fffbe8;border:1px solid #e8c850;padding:12px;border-radius:6px;margin-top:10px">
        ⚠️ No WCB slots are configured — every slot in this system is a WCB_Client.
        A Pololu Maestro can only be controlled by a WCB (Clients run their own sketch).
        Go back and change at least one slot's <b>Type</b> to <b>WCB</b>, or skip Maestro.
      </div>`;
  }
  wizardState.maestros.forEach(m => {
    if ((wizardState.boards[m.boardSlot - 1]?.type || 'wcb') === 'client') {
      m.boardSlot = firstWcb;
    }
  });
  // Always start with at least one Maestro row — the user chose Maestro, so there's at least one.
  if (wizardState.maestros.length === 0) {
    wizardState.maestros.push({ boardSlot: firstWcb, id: 1, port: 1, baud: 115200 });
  }
  const { maestros, quantity } = wizardState;
  // Filter out Client slots from the Board dropdown.
  const boardOpts = (sel) => Array.from({length: quantity}, (_, i) => {
    if ((wizardState.boards[i]?.type || 'wcb') === 'client') return '';
    return `<option value="${i+1}" ${(i+1) === sel ? 'selected' : ''}>Board ${i+1} (WCB ${wizardState.boards[i].wcbNumber})</option>`;
  }).filter(Boolean).join('');
  const rows = maestros.map((m, mi) => {
    // Baud capped by port (ports 3-5 max 57600)
    const maxBaud = m.port >= 3 ? 57600 : Infinity;
    const safeBaud = Math.min(m.baud, maxBaud);
    const baudOpts = BAUD_RATES.filter(r => r <= maxBaud).map(r =>
      `<option value="${r}" ${r === safeBaud ? 'selected' : ''}>${r.toLocaleString()}</option>`
    ).join('');
    // Exclude the Kyber ports if this maestro is on the Kyber board
    const isKyberBoard = wizardState.kyberEnabled && m.boardSlot === wizardState.kyberBoard;
    const kyberPortForBoard = isKyberBoard ? wizardState.kyberPort : null;
    const marcPortForBoard  = isKyberBoard ? wizardState.kyberMarcduinoPort : null;
    const portOpts = Array.from({length: 5}, (_, p) => {
      const portNum = p + 1;
      if (portNum === kyberPortForBoard)
        return `<option value="${portNum}" disabled>Serial ${portNum} — Kyber Maestro</option>`;
      if (portNum === marcPortForBoard)
        return `<option value="${portNum}" disabled>Serial ${portNum} — Kyber Marcduino</option>`;
      return `<option value="${portNum}" ${portNum === m.port ? 'selected' : ''}>Serial ${portNum}</option>`;
    }).join('');
    const idOpts = Array.from({length: 9}, (_, i) =>
      `<option value="${i+1}" ${(i+1) === m.id ? 'selected' : ''}>${i+1}</option>`
    ).join('');
    // Column order: ID → Board → Port → Baud
    return `<tr id="wiz-maestro-row-${mi}">
      <td style="color:var(--text3);font-size:11px;width:20px">${mi+1}</td>
      <td style="min-width:60px"><select id="wiz-m${mi}-id">${idOpts}</select></td>
      <td style="min-width:155px"><select id="wiz-m${mi}-board" onchange="wizardMaestroBoardChange(${mi})">${boardOpts(m.boardSlot)}</select></td>
      <td style="min-width:125px"><select id="wiz-m${mi}-port" onchange="wizardMaestroPortChange(${mi})">${portOpts}</select></td>
      <td style="min-width:100px"><select id="wiz-m${mi}-baud">${baudOpts}</select></td>
      <td><button class="btn btn-danger btn-sm btn-icon" onclick="wizardRemoveMaestro(${mi})">🗑</button></td>
    </tr>`;
  }).join('');
  return `
    <div class="wizard-section-title">Maestro Setup</div>
    <div class="wizard-section-desc">Add one row per Maestro. Select its ID, which board it's on, and which serial port it uses.</div>
    <table class="wizard-serial-table" style="margin-bottom:4px">
      <thead><tr><th>#</th><th>ID ${wizHint('Maestro controller ID — set this in the Pololu Maestro Control Center under Device Settings > Serial Settings.')}</th><th>Board ${wizHint('Which WCB is physically connected to this Maestro via serial cable.')}</th><th>Port ${wizHint('Which serial port on that WCB the Maestro TX/RX wires are connected to.')}</th><th>Baud ${wizHint('Communication speed — must match the baud rate configured in the Pololu Maestro Control Center.')}</th><th></th></tr></thead>
      <tbody id="wiz-maestro-tbody">${rows}</tbody>
    </table>
    <button class="btn btn-primary btn-sm" onclick="wizardAddMaestro()">+ Add Maestro</button>`;
}

function wizardHTMLEtm() {
  const { etmEnabled, etmConfig } = wizardState;
  const detailDisplay = etmEnabled ? '' : 'display:none';
  return `
    <div class="wizard-section-title">Ensured Transmission Mode (ETM)</div>
    <div class="wizard-section-desc">ETM improves message reliability by tracking receipt of each transmission and automatically retransmitting if delivery is not acknowledged — so commands always get through. ETM is <strong>enabled by default</strong> and is required for remote management of WCBs over ESP-NOW.</div>
    <div class="wizard-etm-toggle">
      <input type="checkbox" id="wiz-etm-enabled" ${etmEnabled ? 'checked' : ''}
             onchange="wizardToggleEtmDetail(this.checked)">
      <label for="wiz-etm-enabled">Enable ETM on all boards ${wizHint('Ensure Transmission Mode monitors board-to-board communication and automatically marks boards as offline when they stop responding.')}</label>
    </div>
    <div class="wizard-etm-fields" id="wiz-etm-fields" style="${detailDisplay}">
      <div class="wizard-field-row">
        <label>Timeout (ms)</label>${wizHint('How long to wait for an ETM acknowledgement before counting it as missed. Lower = faster detection but more sensitive to brief delays. Default: 500 ms.')}
        <input id="wiz-etm-timeout" type="number" value="${etmConfig.timeoutMs}">
      </div>
      <div class="wizard-field-row">
        <label>Heartbeat (sec)</label>${wizHint('How often boards broadcast a keep-alive signal to each other. Lower = faster offline detection, but generates more wireless traffic. Default: 10 sec.')}
        <input id="wiz-etm-hb" type="number" value="${etmConfig.heartbeatSec}">
      </div>
      <div class="wizard-field-row">
        <label>Missed before action</label>${wizHint('How many consecutive missed heartbeats before a board is marked offline. Higher = more tolerance for brief dropouts. Default: 5.')}
        <input id="wiz-etm-miss" type="number" value="${etmConfig.missedHeartbeats}">
      </div>
      <div class="wizard-field-row">
        <label>Boot heartbeat (sec)</label>${wizHint('After a boot, a board sends its first heartbeat at a random moment between 1 second and this many seconds, so boards powered on together do not all announce at once. 1-30. Default: 2 sec.')}
        <input id="wiz-etm-boot" type="number" value="${etmConfig.bootHeartbeatSec}">
      </div>
      <div class="wizard-field-row">
        <label>Packet Checksum Verification</label>${wizHint('Adds a checksum to ETM packets so boards can detect and discard corrupted messages. Recommended — leave enabled unless debugging specific issues.')}
        <input type="checkbox" id="wiz-etm-chksm" ${(etmConfig.checksumEnabled ?? true) ? 'checked' : ''}>
      </div>
    </div>`;
}

function wizardHTMLReview() {
  const { quantity, password, mac2, mac3, kyberEnabled, maestroEnabled, etmEnabled, boards,
          navicoreEnabled, navicoreId } = wizardState;
  const wcbCount    = boards.filter(b => b.type !== 'client').length;
  const clientCount = boards.filter(b => b.type === 'client').length;
  const boardRows = boards.map((b, i) => {
    if (b.type === 'client') {
      const al = (b.clientAlias || '').trim();
      return `<div class="wizard-review-row">
        <span class="wizard-review-label">Slot ${i+1}</span>
        <span class="wizard-review-value">Client · ID ${b.wcbNumber}${al ? ` · ${escHtml(al)}` : ''}</span>
      </div>`;
    }
    const hwLabel = WCBParser.HW_VERSION_MAP[b.hwVersion]?.display ?? 'Not set';
    const al      = (b.alias || '').trim();
    return `<div class="wizard-review-row">
      <span class="wizard-review-label">Slot ${i+1}</span>
      <span class="wizard-review-value">WCB ${b.wcbNumber} · HW ${hwLabel}${al ? ` · ${escHtml(al)}` : ''}</span>
    </div>`;
  }).join('');
  const navicoreRow = navicoreEnabled ? `
    <div class="wizard-review-row">
      <span class="wizard-review-label">NaviCore</span>
      <span class="wizard-review-value">✅ Enabled · peer ID ${navicoreId}</span>
    </div>` : '';
  return `
    <div class="wizard-section-title">Everything looks good!</div>
    <div class="wizard-section-desc">Review your settings below. Click "Apply & Connect" to write these to the config page and start connecting your boards.</div>

    <div class="wizard-review-section">
      <div class="wizard-review-heading">System</div>
      <div class="wizard-review-row"><span class="wizard-review-label">Slots total</span><span class="wizard-review-value">${quantity} (${wcbCount} WCB${wcbCount===1?'':'s'}, ${clientCount} Client${clientCount===1?'':'s'})</span></div>
      <div class="wizard-review-row"><span class="wizard-review-label">ESP-NOW Password</span><span class="wizard-review-value">${escHtml(password)}</span></div>
      <div class="wizard-review-row"><span class="wizard-review-label">MAC Octets</span><span class="wizard-review-value">XX:XX:${mac2.toUpperCase()}:${mac3.toUpperCase()}:XX:XX</span></div>
      ${navicoreRow}
    </div>
    <div class="wizard-review-section">
      <div class="wizard-review-heading">Slots</div>
      ${boardRows}
    </div>
    <div class="wizard-review-section">
      <div class="wizard-review-heading">Optional Features</div>
      <div class="wizard-review-row"><span class="wizard-review-label">Kyber</span><span class="wizard-review-value">${kyberEnabled ? '✅ Enabled' : '—'}</span></div>
      <div class="wizard-review-row"><span class="wizard-review-label">Maestro</span><span class="wizard-review-value">${maestroEnabled ? '✅ Enabled' : '—'}</span></div>
      <div class="wizard-review-row"><span class="wizard-review-label">ETM</span><span class="wizard-review-value">${etmEnabled ? '✅ Enabled' : '—'}</span></div>
    </div>`;
}

function wizardHTMLFirmware() {
  const yes = wizardState.needsFirmware === true;
  return `
    <div class="wizard-section-title">Firmware Upload</div>
    <div class="wizard-section-desc">Does WCB firmware need to be uploaded to these boards? Choose "Yes" if the boards are brand new or have never had WCB firmware installed.</div>
    <div class="wizard-choice-grid">
      <button class="wizard-choice-btn ${yes ? 'selected' : ''}"
              onclick="wizardFirmwareChoice(true,this)">
        <span class="wizard-choice-icon">💾</span>
        <span class="wizard-choice-label">Yes, upload firmware</span>
        <span class="wizard-choice-desc">Brand new boards or boards without WCB firmware yet</span>
      </button>
      <button class="wizard-choice-btn ${!yes ? 'selected-no' : ''}"
              onclick="wizardFirmwareChoice(false,this)">
        <span class="wizard-choice-icon">✓</span>
        <span class="wizard-choice-label">No, already installed</span>
        <span class="wizard-choice-desc">Firmware is already on the boards — just push configuration</span>
      </button>
    </div>`;
}

function wizardFirmwareChoice(val, btn) {
  wizardState.needsFirmware = val;
  // Re-render to update the checkbox description text
  document.getElementById('wizard-body').innerHTML = wizardBuildStepHTML('firmware');
}

// ── HW 3.2 (ESP32-S3) dual-USB-port guidance ───────────────────────
// The 3.2 board (an ESP32-S3-DevKitC-1 module) exposes TWO USB ports:
//   • LEFT  — the chip's native USB-Serial/JTAG (silk-labeled "USB")
//   • RIGHT — a CP2102 USB-UART bridge with DTR/RTS auto-reset ("UART")
// On macOS the CP2102's reset lines behave unreliably through Web Serial, so the
// download handshake fails on the RIGHT port — flashing must use the LEFT
// (native) port, which resets via the chip's internal USB peripheral. The RIGHT
// port still works fine for the serial monitor. Windows and Linux drive the
// CP2102 reset correctly, so the RIGHT port handles both flash + monitor there.
function s3PortGuidanceInnerHTML() {
  return _isMac
    ? `On a <strong>Mac</strong>: flash from the <strong>LEFT</strong> port — the native USB-Serial/JTAG port, silk-labeled <code>USB</code> (its reset is reliable on macOS). Use the <strong>RIGHT</strong> port — the CP2102 UART bridge, silk-labeled <code>UART</code> — for the serial monitor.`
    : `On <strong>Windows</strong>/<strong>Linux</strong>: use the <strong>RIGHT</strong> port — the CP2102 UART bridge, silk-labeled <code>UART</code> — to flash and monitor.`;
}

function s3PortGuidanceBoxHTML(extraStyle = '') {
  return `
    <div class="wiz-s3-usb-note" style="margin:0 0 14px;padding:11px 14px;border:1px solid var(--border);border-left:3px solid var(--accent);border-radius:8px;background:rgba(0,0,0,0.03);font-size:12.5px;line-height:1.55;${extraStyle}">
      <div style="font-weight:600;margin-bottom:4px">🔌 HW 3.2 (ESP32-S3) has two USB ports</div>
      <div style="opacity:0.92">${s3PortGuidanceInnerHTML()}</div>
    </div>`;
}

// True when any non-client slot in the wizard is a HW 3.2 (S3) board.
function wizardHasHW32() {
  return (wizardState.boards || []).some(b => b.type !== 'client' && b.hwVersion === 32);
}

function wizardHTMLConnect() {
  const { connectMode, connectSeqN, boards, needsFirmware, eraseNvs } = wizardState;
  // ── Auto-select sequential mode — skip the picker entirely ───────
  if (!connectMode) {
    // Don't render anything — wizardRender will call wizardSelectConnectMode('seq')
    // which re-renders. Return empty string as a safety fallback.
    return '';
  }

  // ── Step 1+: Board rows ─────────────────────────────────────────
  // Skip Client slots — they have no USB port to connect to, no firmware
  // to flash, and no WCB to push config to. They're rendered as a small
  // informational footer below the connect rows instead.
  const rows = boards.map((b, i) => {
    if (b.type === 'client') return '';
    const n = i + 1;
    const isSeq    = connectMode === 'seq';
    const isActive = !isSeq || n === connectSeqN;
    const isDimmed = isSeq && n > connectSeqN;
    const fwBadge = !needsFirmware && !eraseNvs ? ''
      : needsFirmware && eraseNvs  ? `<span class="badge badge-red"    style="font-size:9px;padding:2px 6px">Factory Reset</span>`
      : needsFirmware              ? `<span class="badge badge-yellow" style="font-size:9px;padding:2px 6px">Upload FW</span>`
      :                              `<span class="badge badge-orange" style="font-size:9px;padding:2px 6px">Erase NVS</span>`;
    return `
      <div class="wizard-connect-row ${isDimmed ? 'wiz-connect-dimmed' : ''}" id="wiz-connect-row-${n}"
           style="flex-direction:column;align-items:stretch;gap:0">
        <div style="display:flex;align-items:center;gap:12px">
          <span class="wizard-connect-label">
            WCB ${n} ${fwBadge}
            <span style="color:var(--text3);font-weight:400;font-size:11px;display:block">Board #${b.wcbNumber}</span>
          </span>
          <div style="display:flex;gap:6px;flex-shrink:0;align-items:center">
            <!-- Reconnect button — only shown after Cancel or after Done -->
            <span id="wiz-connect-btns-${n}" style="display:none;gap:6px">
              <button class="btn btn-ghost btn-sm" id="wiz-manual-btn-${n}"
                      onclick="wizardManualConnect(${n})">🔌 Reconnect</button>
            </span>
            <button class="btn btn-ghost btn-sm" id="wiz-cancel-btn-${n}"
                    style="${isActive ? '' : 'display:none'}" onclick="wizardCancelConnect(${n})">✕</button>
            <span id="wiz-connect-pending-${n}" style="${isDimmed ? '' : 'display:none'};color:var(--text3);font-size:11px">↓ Up next</span>
          </div>
          <span class="wizard-connect-status" id="wiz-connect-status-${n}">${isActive ? 'Select port…' : isDimmed ? '' : 'Waiting…'}</span>
        </div>
        <div id="wiz-port-panel-${n}" style="${isActive ? '' : 'display:none'};margin-top:10px">
          ${isActive ? '<span style="font-size:11px;color:var(--text3)">Loading ports…</span>' : ''}
        </div>
      </div>`;
  }).join('');

  const bannerHtml = wizardConnectBannerText();
  const banner = bannerHtml
    ? `<div class="wizard-connect-banner" id="wiz-connect-banner">${bannerHtml}</div>`
    : `<div id="wiz-connect-banner" style="display:none"></div>`;

  const tipHtml = `
    <details class="wizard-connect-tip-details">
      <summary>💡 How to connect &amp; authorize ports</summary>
      <div class="wizard-connect-tip-body">
        Connect all WCBs via USB before proceeding — this is the preferred method.
        Click <strong>🔍 Detect</strong> on each row, then press the reset button on that board to auto-select its port.<br><br>
        <strong>First time connecting?</strong> Click <strong>+ Authorize…</strong> to grant the browser permission
        to access each board's USB port. You will need to do this once per WCB you want to configure. So if you are configuring 3 WCBs, click the Authorize button 3 times to grant permissions to the 3 serial ports.
      </div>
    </details>`;

  // Informational footer: list any Client slots (and ID 20) so the user
  // knows the Wizard isn't connecting to them by design.
  const clients = boards
    .map((b, i) => ({ b, id: b.wcbNumber, alias: b.clientAlias, idx: i }))
    .filter(c => c.b.type === 'client');
  const hasSpecial = !!wizardState.useSpecialPeer;
  const clientFooter = (clients.length > 0 || hasSpecial) ? `
    <div style="margin-top:18px;padding:12px 14px;border:1px dashed var(--border);border-radius:8px;font-size:13px;opacity:0.85">
      <div style="font-weight:600;margin-bottom:6px">Client slots — not connected by the Wizard</div>
      <div style="opacity:0.8;font-size:12px;margin-bottom:8px">
        Client devices run their own sketch and connect to the network on their own.
        The Wizard cannot flash or push to them; ${hasSpecial ? '<code>?CONTROLLER,ON</code> will be sent to every WCB so they can talk to ID 20. ' : ''}You'll exercise them via the regular boards.
      </div>
      <ul style="margin:0;padding-left:18px">
        ${clients.map(c => `<li>ID ${c.id}${c.alias ? ` — <strong>${escHtml(c.alias)}</strong>` : ''}</li>`).join('')}
        ${hasSpecial ? `<li>ID 20 (special)${wizardState.specialAlias ? ` — <strong>${escHtml(wizardState.specialAlias)}</strong>` : ''}</li>` : ''}
      </ul>
    </div>` : '';

  const s3PortGuidance = wizardHasHW32() ? s3PortGuidanceBoxHTML() : '';

  return `
    <div class="wizard-section-title">Connect &amp; Push</div>
    ${tipHtml}
    ${s3PortGuidance}
    ${banner}
    ${rows}
    ${clientFooter}`;
}

function wizardConnectBannerText() {
  const { connectMode, connectSeqN, boards } = wizardState;
  if (connectMode !== 'seq') return '';
  if (connectSeqN > boards.length) return '✅ All boards configured!';
  return '';
}

// Find the first WCB-type slot index (1-based) at or after `start`.
// Returns 0 if no WCB slot remains (all clients).
function wizardNextWcbSlot(start) {
  for (let n = Math.max(1, start); n <= wizardState.quantity; n++) {
    if ((wizardState.boards[n - 1]?.type || 'wcb') !== 'client') return n;
  }
  return 0;
}

function wizardSelectConnectMode(mode) {
  wizardState.connectMode = mode;
  // Sequential mode starts at the first WCB slot (skipping any leading clients).
  wizardState.connectSeqN = wizardNextWcbSlot(1) || 1;
  // Apply config to the main page only when the user commits to a connection mode
  if (mode) wizardApplyConfig();
  document.getElementById('wizard-body').innerHTML = wizardBuildStepHTML('connect');
  const nextBtn = document.getElementById('wizard-next-btn');
  if (mode) {
    // Board rows now visible — hide the forward button
    if (nextBtn) nextBtn.style.display = 'none';
    wizardStartConnectWatchers();
    // Auto-open port panel(s) — no Connect button click needed. Client
    // slots are skipped (no USB port to open, no firmware to flash).
    if (mode === 'seq') {
      const first = wizardNextWcbSlot(1);
      if (first) setTimeout(() => _wizPortOpenPanel(first), 0);
    } else {
      // All-at-once: open panels for every WCB slot
      setTimeout(() => {
        for (let i = 1; i <= wizardState.quantity; i++) {
          if ((wizardState.boards[i - 1]?.type || 'wcb') === 'client') continue;
          _wizPortOpenPanel(i);
        }
      }, 0);
    }
  } else {
    // Reset to mode picker — restore the forward button
    if (nextBtn) {
      nextBtn.textContent = 'One at a time →';
      nextBtn.disabled = false;
      nextBtn.style.display = '';
      nextBtn.onclick = () => wizardSelectConnectMode('seq');
    }
  }
}

function wizardSeqAdvance(completedSlot) {
  if (wizardState.connectMode !== 'seq') return;
  // Advance to the next WCB-type slot, skipping any client slots in between.
  const nextSlot = wizardNextWcbSlot(completedSlot + 1);
  const bannerEl = document.getElementById('wiz-connect-banner');

  if (!nextSlot) {
    // All done — update banner
    if (bannerEl) { bannerEl.innerHTML = '✅ All boards configured!'; bannerEl.style.display = ''; }
    return;
  }
  wizardState.connectSeqN = nextSlot;

  // Activate next board — remove dim, hide pending label
  const pendingEl = document.getElementById(`wiz-connect-pending-${nextSlot}`);
  if (pendingEl) pendingEl.style.display = 'none';
  const rowEl = document.getElementById(`wiz-connect-row-${nextSlot}`);
  if (rowEl) rowEl.classList.remove('wiz-connect-dimmed');

  // Update banner
  if (bannerEl) { bannerEl.innerHTML = wizardConnectBannerText(); bannerEl.style.display = ''; }

  // Scroll next row into view, then auto-open its port panel
  if (rowEl) rowEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  setTimeout(() => _wizPortOpenPanel(nextSlot), 50);
}

// ── Interactive helpers used in step HTML ──────────────────────────
function wizardSelectQty(n) {
  wizardState.quantity = n;
  wizardInitBoards(n);
  document.querySelectorAll('.wizard-qty-btn').forEach(btn => {
    btn.classList.toggle('selected', parseInt(btn.textContent) === n);
  });
  // Clicking a quantity card advances like the step 3/4 choice cards. (The
  // "More…" button calls wizardExpandQty, not this, so it won't auto-advance.)
  wizardAdvanceAfterChoice();
}

function wizardSetChoice(field, value, btn) {
  wizardState[field] = value;
  const parent = btn.closest('.wizard-choice-grid');
  parent.querySelectorAll('.wizard-choice-btn').forEach(b => {
    b.classList.remove('selected','selected-no');
  });
  btn.classList.add(value ? 'selected' : 'selected-no');
  wizardAdvanceAfterChoice();
}

// Click-a-card → auto-advance to the next step. Small delay so the user sees
// the card highlight register before the step transitions away. A single
// cancelable timer keyed to the originating step: re-clicking (or a native
// double-click) collapses to one advance, and if the step changes before it
// fires (Back, or a different card) the stale timer is discarded.
function wizardAdvanceAfterChoice() {
  wizardCancelAutoAdvance();
  const fromIdx = wizardState.currentIdx;
  _wizAdvanceTimer = setTimeout(() => {
    _wizAdvanceTimer = null;
    if (_wizardOpen && wizardState.currentIdx === fromIdx) wizardNext();
  }, 200);
}

// Step-3 control-system selection. NaviCore / Kyber are mutually exclusive;
// "other" means neither. Keeps the derived flags + special-peer state in sync,
// then auto-advances to the matching setup step (3b) — or straight to Maestro.
function wizardSetControl(system, btn) {
  wizardState.controlSystem   = system;
  wizardState.navicoreEnabled = (system === 'navicore');
  wizardState.kyberEnabled    = (system === 'kyber');
  wizardState.useSpecialPeer  = wizardState.navicoreEnabled;
  if (wizardState.navicoreEnabled && !wizardState.specialAlias) wizardState.specialAlias = 'NaviCore';
  const parent = btn.closest('.wizard-choice-grid');
  parent.querySelectorAll('.wizard-choice-btn').forEach(b => b.classList.remove('selected','selected-no'));
  btn.classList.add(system === 'other' ? 'selected-no' : 'selected');
  wizardAdvanceAfterChoice();
}

function wizardFillGen(inputId, type) {
  const val = type === 'password' ? wizardGenPassword() : wizardGenMacOctet();
  const el  = document.getElementById(inputId);
  if (el) el.value = val;
}

function wizardSwitchBoardTab(step, i) {
  wizardSaveStep(step); // save current tab first
  wizardState.activeBoardTab = i;
  // `i` is the BOARD INDEX, which is not the DOM position: every per-board step except
  // identity filters Client slots out of both the tab strip and the panel list, so one
  // Client slot ahead of a WCB slot makes index and position diverge and a positional
  // compare lights the wrong tab and hides every panel. Match on identity instead.
  // The panel compare must be an exact id, not a prefix — at quantity 10-20 the
  // `wiz-panel-serial-` prefix selector matches both `-1` and `-1x`.
  document.querySelectorAll(`.wizard-board-tab`).forEach(t =>
    t.classList.toggle('active', Number(t.dataset.board) === i));
  document.querySelectorAll(`[id^="wiz-panel-${step}-"]`).forEach(p =>
    p.classList.toggle('active', p.id === `wiz-panel-${step}-${i}`));
}

function wizardBoardTabs(step) {
  // The identity step is the one place where Client slots must remain
  // visible — that's where the user chooses each slot's type. Every other
  // per-board step (serial, etc.) only applies to WCBs.
  const includeClients = (step === 'identity');
  return `<div class="wizard-board-tabs">
    ${wizardState.boards.map((b, i) => {
      if (!includeClients && (b.type || 'wcb') === 'client') return '';
      return `<button class="wizard-board-tab ${i === wizardState.activeBoardTab ? 'active' : ''}"
               data-board="${i}"
               onclick="wizardSwitchBoardTab('${step}',${i})">
        WCB&nbsp;${b.wcbNumber}
      </button>`;
    }).filter(Boolean).join('')}
  </div>`;
}

function wizardToggleEtmDetail(on) {
  wizardState.etmEnabled = on;
  const el = document.getElementById('wiz-etm-fields');
  if (el) el.style.display = on ? '' : 'none';
}

function wizardAddKyberTarget() {
  wizardState.kyberTargets.push({ id: wizardState.kyberTargets.length + 1, wcbNumber: 1, port: 1, baud: 57600 });
  document.getElementById('wizard-body').innerHTML = wizardBuildStepHTML('kyber-config');
}
function wizardRemoveKyberTarget(ti) {
  wizardSaveStep('kyber-config');
  wizardState.kyberTargets.splice(ti, 1);
  document.getElementById('wizard-body').innerHTML = wizardBuildStepHTML('kyber-config');
}
function wizardMaestroPortChange(mi) {
  const portSel = document.getElementById(`wiz-m${mi}-port`);
  const baudSel = document.getElementById(`wiz-m${mi}-baud`);
  if (!portSel || !baudSel) return;
  const port    = parseInt(portSel.value) || 1;
  const maxBaud = port >= 3 ? 57600 : Infinity;
  const curBaud = parseInt(baudSel.value) || 57600;
  baudSel.innerHTML = BAUD_RATES.filter(b => b <= maxBaud).map(b =>
    `<option value="${b}" ${b === Math.min(curBaud, maxBaud) ? 'selected' : ''}>${b.toLocaleString()}</option>`
  ).join('');
}

function wizardMaestroBoardChange(mi) {
  // When the board for a maestro changes, rebuild the port dropdown so the
  // Kyber-port exclusion is applied only for the Kyber board, not others.
  const boardSel = document.getElementById(`wiz-m${mi}-board`);
  const portSel  = document.getElementById(`wiz-m${mi}-port`);
  if (!boardSel || !portSel) return;

  const newBoardSlot = parseInt(boardSel.value) || 1;
  const curPort      = parseInt(portSel.value)  || 1;

  // Exclude Kyber ports only when this maestro is on the Kyber board
  const isKyberBoard = wizardState.kyberEnabled && newBoardSlot === wizardState.kyberBoard;
  const kyberPortForBoard = isKyberBoard ? wizardState.kyberPort : null;
  const marcPortForBoard  = isKyberBoard ? wizardState.kyberMarcduinoPort : null;

  portSel.innerHTML = Array.from({length: 5}, (_, p) => {
    const portNum = p + 1;
    if (portNum === kyberPortForBoard)
      return `<option value="${portNum}" disabled>Serial ${portNum} — Kyber Maestro</option>`;
    if (portNum === marcPortForBoard)
      return `<option value="${portNum}" disabled>Serial ${portNum} — Kyber Marcduino</option>`;
    return `<option value="${portNum}" ${portNum === curPort ? 'selected' : ''}>Serial ${portNum}</option>`;
  }).join('');

  // If the currently selected port was an excluded port, bump to first available
  if (curPort === kyberPortForBoard || curPort === marcPortForBoard) {
    const firstAvail = portSel.querySelector('option');
    if (firstAvail) portSel.value = firstAvail.value;
  }

  wizardMaestroPortChange(mi); // refresh baud options for the newly selected port
}

function wizardAddMaestro() {
  wizardSaveStep('maestro-config'); // preserve existing rows before adding
  // Default port: first port not reserved by Kyber on board slot 1
  const isKyberBoard = wizardState.kyberEnabled && (wizardState.kyberBoard === 1);
  const kyberPort    = isKyberBoard ? (wizardState.kyberPort          || null) : null;
  const marcPort     = isKyberBoard ? (wizardState.kyberMarcduinoPort || null) : null;
  let defaultPort = 1;
  for (let p = 1; p <= 5; p++) {
    if (p !== kyberPort && p !== marcPort) { defaultPort = p; break; }
  }
  wizardState.maestros.push({ boardSlot: 1, id: wizardState.maestros.length + 1, port: defaultPort, baud: 115200 });
  document.getElementById('wizard-body').innerHTML = wizardBuildStepHTML('maestro-config');
}
function wizardRemoveMaestro(mi) {
  wizardSaveStep('maestro-config');
  const [gone] = wizardState.maestros.splice(mi, 1);
  // The port it held is released: back to 9600 if it still has the Maestro's baud, as wizardSaveStep does for a Maestro
  // moved off a port (a removed one used to keep its baud there, and Apply pushed it with nothing on the port).
  if (gone) {
    const stillHeld = wizardState.maestros.some(m => m.boardSlot === gone.boardSlot && m.port === gone.port) ||
      (wizardState.kyberEnabled && wizardState.kyberBoard === gone.boardSlot &&
       (wizardState.kyberPort === gone.port || wizardState.kyberMarcduinoPort === gone.port));
    const sp = wizardState.boards[gone.boardSlot - 1]?.serialPorts[gone.port - 1];
    if (!stillHeld && sp && sp.baud === gone.baud) sp.baud = 9600;
  }
  document.getElementById('wizard-body').innerHTML = wizardBuildStepHTML('maestro-config');
}

// ── Save step values into state ────────────────────────────────────
function wizardSaveStep(key) {
  const get = (id) => document.getElementById(id);
  switch (key) {
    case 'control':
      // Control system is chosen via cards (wizardSetControl). Re-derive the
      // flags here too so Back/Next always persist a consistent state, and
      // mirror the special-peer flag (NaviCore IS the special peer).
      wizardState.navicoreEnabled = (wizardState.controlSystem === 'navicore');
      wizardState.kyberEnabled    = (wizardState.controlSystem === 'kyber');
      wizardState.useSpecialPeer  = wizardState.navicoreEnabled;
      if (wizardState.navicoreEnabled && !wizardState.specialAlias) wizardState.specialAlias = 'NaviCore';
      break;
    case 'navicore-config': {
      const idv = parseInt(get('wiz-navicore-id')?.value);
      if (!isNaN(idv) && idv >= 1 && idv <= 20) wizardState.navicoreId = idv;
      break;
    }
    case 'network':
      if (get('wiz-password')) wizardState.password = get('wiz-password').value.trim();
      if (get('wiz-mac2')) wizardState.mac2 = get('wiz-mac2').value.trim().toUpperCase().padStart(2,'0');
      if (get('wiz-mac3')) wizardState.mac3 = get('wiz-mac3').value.trim().toUpperCase().padStart(2,'0');
      wizardState.delimiter = get('wiz-delim')?.value.trim().charAt(0)    || '^';
      wizardState.funcChar  = get('wiz-funcchar')?.value.trim().charAt(0) || '?';
      wizardState.cmdChar   = get('wiz-cmdchar')?.value.trim().charAt(0)  || ';';
      break;
    case 'identity':
      wizardState.boards.forEach((b, i) => {
        const chosen   = document.querySelector(`input[name="wiz-slot-type-${i}"]:checked`)?.value;
        const isClient = (chosen === 'client');
        b.type = isClient ? 'client' : 'wcb';
        // ID input lives in the visible block (WCB vs Client share the slot)
        const numEl   = get(isClient ? `wiz-b${i}-cnum` : `wiz-b${i}-wcbnum`);
        const num     = parseInt(numEl?.value);
        if (!isNaN(num)) b.wcbNumber = num;
        if (isClient) {
          // Client: only the clientAlias matters; HW/LED stay at their saved
          // values so flipping back to WCB restores the prior selection.
          b.clientAlias = (get(`wiz-b${i}-calias`)?.value || '').slice(0, 24);
        } else {
          const hw         = parseInt(get(`wiz-b${i}-hwver`)?.value ?? 0);
          const ledSelVal  = get(`wiz-b${i}-ledpin`)?.value ?? '38';
          const ledPin     = ledSelVal === '0'
                             ? (parseInt(get(`wiz-b${i}-ledpin-custom`)?.value) || 38)
                             : (parseInt(ledSelVal) || 38);
          if (!isNaN(hw))  b.hwVersion = hw;
          b.statusLedPin = ledPin;
          b.alias        = (get(`wiz-b${i}-alias`)?.value || '').slice(0, 24);
        }
      });
      // Special peer (ID 20) alias — read the identity-step input if present;
      // fallback to the quantity-step input.
      const sAliasEl = get('wiz-special-alias-ident') || get('wiz-special-alias');
      if (sAliasEl) wizardState.specialAlias = (sAliasEl.value || '').slice(0, 24);
      break;
    case 'serial': {
      // Rebuild the claim map so we can distinguish user-typed labels from
      // the auto-generated claim-owner text (e.g. "Kyber Maestro").
      // If a claimed port's label still matches the auto-fill default, save ''
      // instead — this way, if the user later moves Kyber/Maestro to a different
      // port and comes back, the freed port doesn't retain the stale owner name.
      wizardState.boards.forEach((b, i) => {
        if ((b.type || 'wcb') === 'client') return;  // no serial inputs rendered for clients
        const boardSlot = i + 1;
        const claims = {};
        if (wizardState.kyberEnabled && wizardState.kyberBoard === boardSlot) {
          claims[wizardState.kyberPort] = { owner: 'Kyber Maestro' };
          if (wizardState.kyberMarcduinoPort)
            claims[wizardState.kyberMarcduinoPort] = { owner: 'Kyber Marcduino' };
        }
        for (const m of wizardState.maestros) {
          if (m.boardSlot === boardSlot)
            claims[m.port] = { owner: `Maestro ID ${m.id}` };
        }
        b.serialPorts.forEach((sp, p) => {
          const baud = parseInt(get(`wiz-b${i}-s${p}-baud`)?.value);
          const lbl  = get(`wiz-b${i}-s${p}-label`)?.value ?? '';
          if (!isNaN(baud)) sp.baud = baud;
          const claim = claims[p + 1];
          // Only preserve the label if the user actually customised it.
          // If it still matches the auto-generated owner name, treat it as
          // unset ('') so future renders derive the name from the current claims.
          sp.label = (claim && lbl === claim.owner) ? '' : lbl;
        });
      });
      break;
    }
    case 'kyber-config':
      wizardState.kyberBoard         = parseInt(get('wiz-kyber-board')?.value ?? 1);
      wizardState.kyberPort          = parseInt(get('wiz-kyber-port')?.value  ?? 2);
      wizardState.kyberBaud          = parseInt(get('wiz-kyber-baud')?.value  ?? 115200);
      wizardState.kyberMarcduinoPort = parseInt(get('wiz-kyber-marcduino-port')?.value) || null;
      break;
    case 'firmware':
      // needsFirmware is set by wizardFirmwareChoice(); eraseNvs is always true in the wizard
      wizardState.eraseNvs = true;
      break;
    case 'maestro-config': {
      // Snapshot old claims (boardSlot-port → baud) before updating
      const oldMaestroClaims = {};
      for (const m of wizardState.maestros) {
        oldMaestroClaims[`${m.boardSlot}-${m.port}`] = m.baud;
      }
      wizardState.maestros = wizardState.maestros.map((m, mi) => ({
        boardSlot: parseInt(get(`wiz-m${mi}-board`)?.value ?? m.boardSlot),
        id:        parseInt(get(`wiz-m${mi}-id`)?.value    ?? m.id),
        port:      parseInt(get(`wiz-m${mi}-port`)?.value  ?? m.port),
        baud:      parseInt(get(`wiz-m${mi}-baud`)?.value  ?? m.baud),
      }));
      // Build new claim set so we can find ports that are no longer claimed
      const newMaestroClaimed = new Set(wizardState.maestros.map(m => `${m.boardSlot}-${m.port}`));
      if (wizardState.kyberEnabled) {
        newMaestroClaimed.add(`${wizardState.kyberBoard}-${wizardState.kyberPort}`);
        if (wizardState.kyberMarcduinoPort)
          newMaestroClaimed.add(`${wizardState.kyberBoard}-${wizardState.kyberMarcduinoPort}`);
      }
      // Reset baud to 9600 for any port that was claimed but no longer is,
      // but only if it still holds the baud that the old maestro set (don't
      // clobber a value the user intentionally changed in the serial step).
      for (const [claimKey, oldBaud] of Object.entries(oldMaestroClaims)) {
        if (!newMaestroClaimed.has(claimKey)) {
          const [bs, pt] = claimKey.split('-').map(Number);
          const sp = wizardState.boards[bs - 1]?.serialPorts[pt - 1];
          if (sp && sp.baud === oldBaud) sp.baud = 9600;
        }
      }
      break;
    }
    case 'etm':
      if (get('wiz-etm-enabled')) wizardState.etmEnabled = get('wiz-etm-enabled').checked;
      if (wizardState.etmEnabled) {
        // An emptied field is the default, as in General (onGeneralETMChange): parseInt('') saved NaN, and Apply
        // copied that into every board's config, so the push sent ?ETM,TIMEOUT,NaN.
        wizardState.etmConfig.timeoutMs        = parseInt(get('wiz-etm-timeout')?.value) || 500;
        wizardState.etmConfig.heartbeatSec     = parseInt(get('wiz-etm-hb')?.value)      || 10;
        wizardState.etmConfig.missedHeartbeats = parseInt(get('wiz-etm-miss')?.value)    || 5;
        wizardState.etmConfig.bootHeartbeatSec = parseInt(get('wiz-etm-boot')?.value)    || 2;
      }
      wizardState.etmConfig.checksumEnabled = get('wiz-etm-chksm')?.checked ?? true;
      break;
  }
}

// ── Validation ─────────────────────────────────────────────────────
function wizardValidateStep(key) {
  switch (key) {
    case 'control':
      if (!wizardState.controlSystem)
        return 'Please choose a control system — NaviCore, Kyber, or Other.';
      break;
    case 'network': {
      const pw = document.getElementById('wiz-password')?.value?.trim() ?? '';
      if (pw.length < 8) return 'Password must be at least 8 characters.';
      const m2 = document.getElementById('wiz-mac2')?.value?.trim() ?? '';
      const m3 = document.getElementById('wiz-mac3')?.value?.trim() ?? '';
      if (!/^[0-9A-Fa-f]{2}$/.test(m2)) return 'MAC Octet 2 must be two hex digits (00–FF).';
      if (!/^[0-9A-Fa-f]{2}$/.test(m3)) return 'MAC Octet 3 must be two hex digits (00–FF).';
      // The command characters, read the way wizardSaveStep reads them: ones the firmware accepts, reachable in one
      // push from the ^ ? ; a fresh board starts on (the wizard's push is where they get set).
      const ch = (id, dflt) => document.getElementById(id)?.value.trim().charAt(0) || dflt;
      const chars = { delimiter: ch('wiz-delim', '^'), funcChar: ch('wiz-funcchar', '?'), cmdChar: ch('wiz-cmdchar', ';') };
      const plan  = WCBParser.planCommandCharChange(null, chars);
      if (plan.problem) return `${plan.problem}.`;
      break;
    }
    case 'identity': {
      // Pull the ID from whichever input is visible (WCB or Client side).
      const slotInfo = wizardState.boards.map((_, i) => {
        const chosen   = document.querySelector(`input[name="wiz-slot-type-${i}"]:checked`)?.value;
        const isClient = (chosen === 'client');
        const idEl     = document.getElementById(isClient ? `wiz-b${i}-cnum` : `wiz-b${i}-wcbnum`);
        return {
          id:       parseInt(idEl?.value ?? 0),
          isClient,
        };
      });
      const ids = slotInfo.map(s => s.id);
      // 1..WCB_MAX, the firmware's MAX_WCB_COUNT (WCB.ino): ?WCB refuses a number past it.
      if (ids.some(n => n < 1 || n > WCB_MAX || isNaN(n)))
        return `Each slot must have an ID between 1 and ${WCB_MAX}.`;
      if (new Set(ids).size !== ids.length)
        return 'Each slot must have a unique ID (WCBs and Clients share the same address space).';
      // Use the CONFIGURED controller id, not a hardcoded 20. The wizard lets the user pick any
      // NaviCore ID 1-20 (wizardHTMLNavicoreConfig), so hardcoding 20 both missed a real clash on
      // a non-default id and spuriously rejected 20 when the controller had been moved elsewhere.
      // A clash matters: the firmware derives each peer's MAC from its id, so two peers sharing
      // one id share a MAC.
      const reservedId = wizardState.navicoreId || 20;
      if (wizardState.useSpecialPeer && ids.includes(reservedId))
        return `ID ${reservedId} is reserved for the controller/special peer — pick a different ID for that slot, or uncheck the special peer option in the previous step.`;
      // HW version required only for WCB-type slots; clients run their own
      // sketch and don't have a WCB hardware version.
      const missingHw = slotInfo.some((s, i) => {
        if (s.isClient) return false;
        const hw = parseInt(document.getElementById(`wiz-b${i}-hwver`)?.value ?? 0);
        return hw === 0;
      });
      if (missingHw) return 'Please select a hardware version for every WCB slot.';
      break;
    }
    case 'maestro-config': {
      // Read live DOM values — validation runs before wizardSaveStep, so
      // wizardState.maestros may not reflect the user's latest edits yet.
      const liveMaestros = wizardState.maestros.map((m, mi) => ({
        boardSlot: parseInt(document.getElementById(`wiz-m${mi}-board`)?.value) || m.boardSlot,
        id:        parseInt(document.getElementById(`wiz-m${mi}-id`)?.value)    || m.id,
        port:      parseInt(document.getElementById(`wiz-m${mi}-port`)?.value)  || m.port,
      }));

      // Duplicate board+port check: each Maestro row must be unique by board+port
      for (let a = 0; a < liveMaestros.length; a++) {
        for (let b = a + 1; b < liveMaestros.length; b++) {
          if (liveMaestros[a].boardSlot === liveMaestros[b].boardSlot &&
              liveMaestros[a].port      === liveMaestros[b].port) {
            return `Two Maestros are both assigned to Board ${liveMaestros[a].boardSlot}, ` +
                   `Serial ${liveMaestros[a].port}. Each Maestro must use a unique port.`;
          }
        }
      }

      // Kyber conflict checks
      if (wizardState.kyberEnabled) {
        for (const m of liveMaestros) {
          if (m.boardSlot === wizardState.kyberBoard && m.port === wizardState.kyberPort) {
            return `Maestro ID ${m.id} uses Serial ${m.port}, which is already claimed by Kyber's Maestro port on Board ${wizardState.kyberBoard}. Choose a different port.`;
          }
          if (wizardState.kyberMarcduinoPort &&
              m.boardSlot === wizardState.kyberBoard && m.port === wizardState.kyberMarcduinoPort) {
            return `Maestro ID ${m.id} uses Serial ${m.port}, which is already claimed by Kyber's Marcduino port on Board ${wizardState.kyberBoard}. Choose a different port.`;
          }
        }
      }
      break;
    }
  }
  return null;
}

// ── Random generators ──────────────────────────────────────────────
function wizardGenPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({length: 14}, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}
function wizardGenMacOctet() {
  return Math.floor(Math.random() * 256).toString(16).padStart(2, '0').toUpperCase();
}

// ── Apply config to the main config page ──────────────────────────
function wizardApplyConfig() {
  const ws = wizardState;

  // Quantity → render board sections
  const qtyEl = document.getElementById('g-wcbq');
  if (qtyEl) qtyEl.value = ws.quantity;
  renderBoards(ws.quantity);
  systemConfig.general.wcbQuantity = ws.quantity;

  // General network fields
  const setEl = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  setEl('g-password', ws.password);
  setEl('g-mac2', ws.mac2);
  setEl('g-mac3', ws.mac3);
  setEl('g-delimiter', ws.delimiter);
  setEl('g-funcchar',  ws.funcChar);
  setEl('g-cmdchar',   ws.cmdChar);
  onGeneralPasswordChange();
  onGeneralMacChange();
  onGeneralCmdCharChange();

  // Per-board fields
  ws.boards.forEach((b, i) => {
    const n = i + 1;
    const cfg = WCBParser.createDefaultBoardConfig();
    cfg.wcbNumber    = b.wcbNumber;
    cfg.hwVersion    = b.hwVersion;
    cfg.statusLedPin = b.statusLedPin ?? 38;
    cfg.espnowPassword = ws.password;
    cfg.macOctet2  = ws.mac2;
    cfg.macOctet3  = ws.mac3;
    cfg.delimiter  = ws.delimiter;
    cfg.funcChar   = ws.funcChar;
    cfg.cmdChar    = ws.cmdChar;
    // Slot type metadata + aliases. specialPeer is a NETWORK setting
    // (must be the same on every WCB), so apply ws.useSpecialPeer to
    // every WCB-type slot — Client slots don't need it (they don't push).
    cfg.type        = b.type || 'wcb';
    cfg.alias       = (b.alias       || '').slice(0, 24);
    cfg.clientAlias = (b.clientAlias || '').slice(0, 24);
    if (cfg.type !== 'client') { cfg.specialPeer = !!ws.useSpecialPeer; cfg.specialPeerId = ws.navicoreId || 20; }

    b.serialPorts.forEach((sp, p) => {
      cfg.serialPorts[p].baud  = sp.baud;
      cfg.serialPorts[p].label = sp.label;
    });

    // Store + render. Client slots stop HERE, but only after committing: the
    // Kyber/Maestro/ETM block below is WCB-only (a client runs its own sketch),
    // while type/alias/clientAlias and the user-typed client ID must still land
    // in boardConfigs or the slot silently reverts to a default WCB card and the
    // export writes it out as [WCB n]. Committing BEFORE that block instead would
    // regress every WCB slot — populateUIFromConfig renders the Kyber/Maestro/ETM
    // fields, so it has to run after they are filled in.
    const commit = () => {
      boardConfigs[n] = cfg;
      populateUIFromConfig(n, cfg);
      onBoardFieldChange(n);
    };
    if (cfg.type === 'client') { commit(); return; }

    // Kyber
    if (ws.kyberEnabled) {
      if ((i + 1) === ws.kyberBoard) {
        cfg.kyber.mode = 'local';
        cfg.kyber.port = ws.kyberPort;
        cfg.kyber.baud = ws.kyberBaud;
        // Mirror kyber baud into the serial port so ?BAUD is generated correctly
        cfg.serialPorts[ws.kyberPort - 1].baud  = ws.kyberBaud;
        cfg.serialPorts[ws.kyberPort - 1].label = cfg.serialPorts[ws.kyberPort - 1].label || 'Kyber Maestro';
        // Marcduino port — always 9600, broadcasts enabled
        if (ws.kyberMarcduinoPort) {
          const marcIdx = ws.kyberMarcduinoPort - 1;
          cfg.kyber.marcduinoPort               = ws.kyberMarcduinoPort;
          cfg.serialPorts[marcIdx].baud         = 9600;
          cfg.serialPorts[marcIdx].label        = 'Kyber Marcuino';
          cfg.serialPorts[marcIdx].broadcastIn  = true;
          cfg.serialPorts[marcIdx].broadcastOut = true;
        }
        // Include ALL maestros (local and remote) as Kyber targets so the firmware
        // knows every Maestro it must forward commands to — both those on this same
        // board (via local serial) and those on remote boards (via ESP-NOW).
        // Use wcbNumber (not boardSlot) so the WCB numbers in the KYBER,LOCAL
        // command match those in the MAESTRO routing table.
        cfg.kyber.targets = ws.maestros
          .map(m => ({
            id:   m.id,
            wcb:  ws.boards[m.boardSlot - 1].wcbNumber,
            port: m.port,
            baud: m.baud,
          }));
      } else {
        // Any non-kyber board that has a Maestro with ID 1 or 2 must be
        // configured as KYBER_REMOTE so it receives Kyber commands via ESP-NOW
        const hasPrimaryMaestro = ws.maestros.some(
          m => m.boardSlot === (i + 1) && (m.id === 1 || m.id === 2)
        );
        if (hasPrimaryMaestro) {
          cfg.kyber.mode = 'remote';
        }
      }
    }

    // NaviCore: every board with a Maestro listens to NaviCore's Pololu broadcasts
    // via Kyber "remote" mode (Kyber itself can't run remote, so this reuses that path).
    if (ws.navicoreEnabled && ws.maestros.some(m => m.boardSlot === (i + 1))) {
      cfg.kyber.mode = 'remote';
    }

    // Maestro — local entries only (for port claiming, UI display, etc.)
    const myMaestros = ws.maestros.filter(m => m.boardSlot === (i + 1));
    cfg.maestros = myMaestros.map(m => ({ id: m.id, port: m.port, baud: m.baud }));
    // Full routing table — all maestros across all boards, with correct WCB numbers.
    // Used by buildCommandString to emit the complete ?MAESTRO routing table so that
    // every board knows where to route commands for remote maestros (via ESP-NOW).
    // De-duplicate by ID: if two wizard rows share the same Maestro ID, prefer the
    // entry that belongs to THIS board (local wins); otherwise keep the first seen.
    if (ws.maestros.length > 0) {
      cfg.maestroTable = ws.maestros.map(m => ({
        id:   m.id,
        wcb:  ws.boards[m.boardSlot - 1].wcbNumber,
        port: m.port,
        baud: m.baud,
      }));
    }

    // ETM
    if (ws.etmEnabled) {
      cfg.etm = { enabled: true, ...ws.etmConfig };
    } else {
      cfg.etm.enabled = false;
    }

    commit();

    // Note: firmware mode radios are stamped in wizardNext when leaving the firmware step
  });

  // ETM global toggle
  const etmEl = document.getElementById('g-etm-enabled');
  if (ws.etmEnabled) {
    if (etmEl) { etmEl.checked = true; onETMToggle(); }
    setEl('g-etm-timeout', ws.etmConfig.timeoutMs);
    setEl('g-etm-hb',      ws.etmConfig.heartbeatSec);
    setEl('g-etm-miss',    ws.etmConfig.missedHeartbeats);
    setEl('g-etm-boot',    ws.etmConfig.bootHeartbeatSec);
    setEl('g-etm-count',   ws.etmConfig.messageCount);
    setEl('g-etm-delay',   ws.etmConfig.messageDelayMs);
    const chksmEl = document.getElementById('g-etm-chksm');
    if (chksmEl) chksmEl.checked = ws.etmConfig.checksumEnabled ?? true;
    systemConfig.general.etm = { enabled: true, ...ws.etmConfig };
  } else {
    if (etmEl) { etmEl.checked = false; onETMToggle(); }
    systemConfig.general.etm = { ...systemConfig.general.etm, enabled: false };
  }

  // NaviCore global toggle (network-wide special peer). Board configs already
  // carry specialPeer/specialPeerId from the per-board loop above; reflect it
  // into the General Settings UI so the toggle matches the wizard choice.
  // Controller (network-wide) reflects the wizard's choice.
  if (systemConfig?.general) {
    systemConfig.general.specialPeer   = !!ws.useSpecialPeer;
    systemConfig.general.specialPeerId = ws.navicoreId || 20;
    systemConfig.general.controller    = ws.useSpecialPeer ? 'navicore'
                                       : (ws.kyberEnabled ? 'kyber' : 'none');
  }
  const naviIdEl = document.getElementById('g-navicore-id');
  if (naviIdEl) naviIdEl.value = ws.navicoreId || 20;
  refreshControllerUI();
  refreshAllNavicoreStatus();

  showToast('Config page updated from wizard', 'success');
}

// ── Export config file from wizard state without touching the main page ──
function wizardExportConfig() {
  const ws = wizardState;

  const tmpGeneral = {
    wcbQuantity:    ws.quantity,
    espnowPassword: ws.password,
    macOctet2:      ws.mac2,
    macOctet3:      ws.mac3,
    delimiter:      ws.delimiter || '^',
    funcChar:       ws.funcChar  || '?',
    cmdChar:        ws.cmdChar   || ';',
    etm: ws.etmEnabled
      ? { enabled: true, ...ws.etmConfig }
      : { enabled: false },
  };

  const tmpBoards = ws.boards.map((b, i) => {
    const cfg = WCBParser.createDefaultBoardConfig();
    cfg.wcbNumber      = b.wcbNumber;
    cfg.wcbQuantity    = ws.quantity;
    cfg.hwVersion      = b.hwVersion;
    cfg.espnowPassword = ws.password;
    cfg.macOctet2      = ws.mac2;
    cfg.macOctet3      = ws.mac3;
    cfg.delimiter      = ws.delimiter || '^';
    cfg.funcChar       = ws.funcChar  || '?';
    cfg.cmdChar        = ws.cmdChar   || ';';
    // Slot type / aliases / special-peer (same metadata as wizardApplyConfig)
    cfg.type        = b.type || 'wcb';
    cfg.alias       = (b.alias       || '').slice(0, 24);
    cfg.clientAlias = (b.clientAlias || '').slice(0, 24);
    if (cfg.type !== 'client') { cfg.specialPeer = !!ws.useSpecialPeer; cfg.specialPeerId = ws.navicoreId || 20; }

    b.serialPorts.forEach((sp, p) => {
      cfg.serialPorts[p].baud  = sp.baud;
      cfg.serialPorts[p].label = sp.label;
    });

    // Client slots get only the metadata above — no Kyber/Maestro/ETM
    // routing (clients run their own sketch). Return the metadata-only
    // cfg so it's still in the exported file (otherwise .map() yields
    // `undefined` here and buildSystemFile crashes on board.wcbNumber).
    if (cfg.type === 'client') return cfg;

    if (ws.kyberEnabled) {
      if ((i + 1) === ws.kyberBoard) {
        cfg.kyber.mode = 'local';
        cfg.kyber.port = ws.kyberPort;
        cfg.kyber.baud = ws.kyberBaud;
        cfg.serialPorts[ws.kyberPort - 1].baud  = ws.kyberBaud;
        cfg.serialPorts[ws.kyberPort - 1].label = cfg.serialPorts[ws.kyberPort - 1].label || 'Kyber Maestro';
        if (ws.kyberMarcduinoPort) {
          const marcIdx = ws.kyberMarcduinoPort - 1;
          cfg.kyber.marcduinoPort               = ws.kyberMarcduinoPort;
          cfg.serialPorts[marcIdx].baud         = 9600;
          cfg.serialPorts[marcIdx].label        = 'Kyber Marcuino';
          cfg.serialPorts[marcIdx].broadcastIn  = true;
          cfg.serialPorts[marcIdx].broadcastOut = true;
        }
        cfg.kyber.targets = ws.maestros.map(m => ({
          id:   m.id,
          wcb:  ws.boards[m.boardSlot - 1].wcbNumber,
          port: m.port,
          baud: m.baud,
        }));
      } else {
        const hasPrimaryMaestro = ws.maestros.some(m => m.boardSlot === (i + 1) && (m.id === 1 || m.id === 2));
        if (hasPrimaryMaestro) cfg.kyber.mode = 'remote';
      }
    }

    // NaviCore: Maestro boards listen to NaviCore Pololu broadcasts via remote mode.
    if (ws.navicoreEnabled && ws.maestros.some(m => m.boardSlot === (i + 1))) {
      cfg.kyber.mode = 'remote';
    }

    const myMaestros = ws.maestros.filter(m => m.boardSlot === (i + 1));
    cfg.maestros = myMaestros.map(m => ({ id: m.id, port: m.port, baud: m.baud }));
    if (ws.maestros.length > 0) {
      cfg.maestroTable = ws.maestros.map(m => ({
        id:   m.id,
        wcb:  ws.boards[m.boardSlot - 1].wcbNumber,
        port: m.port,
        baud: m.baud,
      }));
    }

    cfg.etm = ws.etmEnabled ? { enabled: true, ...ws.etmConfig } : { ...cfg.etm, enabled: false };
    return cfg;
  });

  const tmpSystem = { general: tmpGeneral, boards: tmpBoards };
  const content   = WCBParser.buildSystemFile(tmpSystem);
  const blob      = new Blob([content], { type: 'text/plain' });
  const url       = URL.createObjectURL(blob);
  const a         = document.createElement('a');
  a.href          = url;
  a.download      = `WCB_system_${new Date().toISOString().slice(0,10)}.txt`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Config file exported', 'success');
}

// ── Connect & push each board ──────────────────────────────────────
const wizardConnectWatchers = {};   // interval IDs keyed by board slot

// ── Inline port panel (replaces the modal inside the wizard) ───────
const _wizPortDetectJobs  = {};  // n → { port, cancel, done } | null
const _wizPortConfigSnaps = {};  // n → { configSnapshot, generalSnapshot }

// Returns the set of ports already claimed by other slots.
function _wizPortUsedByOthers(excludeSlot) {
  const used = new Set();
  const max = wizardState?.quantity ?? Math.max(...Object.keys(boardConnections).map(Number), 0);
  for (let s = 1; s <= max; s++) {
    if (s === excludeSlot) continue;
    const p = boardConnections[s]?.port;
    if (p) used.add(p);
  }
  return used;
}

async function wizPortRenderPanel(n, { noPortsHint = false } = {}) {
  // Render to the wizard's panel AND/OR the tool page's inline connect strip panel,
  // whichever currently exists in the DOM.
  const panels = [
    document.getElementById(`wiz-port-panel-${n}`),
    document.getElementById(`b${n}-strip-panel`),
    _detectingInModal === n ? document.getElementById('connect-modal-detect-panel') : null,
  ].filter(Boolean);
  if (!panels.length) return;

  const job       = _wizPortDetectJobs[n] ?? null;
  const detecting = !!job;
  const ready     = job?.ready ?? false;    // true after drain period completes

  let inner;
  if (detecting && !ready) {
    // Drain phase — opening ports, absorbing DTR resets. Don't press yet.
    inner = `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
               <span style="font-size:12px;color:var(--text2)">⏳ Preparing… please wait</span>
               <button class="btn btn-ghost btn-sm" style="padding:2px 8px;font-size:11px"
                       onclick="wizPortCancelDetect(${n})">✕ Cancel</button>
             </div>`;
  } else if (detecting && ready) {
    // Drain done — safe to press reset now
    inner = `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
               <span style="font-size:12px;color:var(--accent);font-weight:600">👆 Press the reset button on WCB ${n} now!</span>
               <button class="btn btn-ghost btn-sm" style="padding:2px 8px;font-size:11px"
                       onclick="wizPortCancelDetect(${n})">✕ Cancel</button>
             </div>`;
  } else if (noPortsHint) {
    // No authorized ports available — prompt user to authorize one first
    inner = `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
               <span style="font-size:12px;color:var(--text3)">No authorized ports.</span>
               <button class="btn btn-ghost btn-sm" onclick="wizPortAuthorize(${n})">+ Authorize…</button>
               <button class="btn btn-ghost btn-sm" onclick="wizPortComPicker(${n})">Select by COM#…</button>
             </div>`;
  } else {
    inner = `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
               <button class="btn btn-primary btn-sm" onclick="wizPortDetect(${n})">🔍 Detect</button>
               <button class="btn btn-ghost btn-sm" onclick="wizPortAuthorize(${n})">+ Authorize…</button>
               <button class="btn btn-ghost btn-sm" onclick="wizPortComPicker(${n})">Select by COM#…</button>
             </div>`;
  }
  panels.forEach(p => p.innerHTML = inner);
}

async function wizPortStopDetect(n) {
  const job = _wizPortDetectJobs[n];
  if (!job) return;
  job.cancel(); // sets cancelled flag and cancels all active readers
  await job.done;
  _wizPortDetectJobs[n] = null;
}

// One Detect button handles ALL authorized ports simultaneously.
// After a 3s drain (to absorb DTR-triggered resets on port open),
// only rst:0x1 (POWERON_RESET) matches — which is a physical button press.
// The boot-loop SW resets (rst:0x3) are silently ignored.
async function wizPortDetect(n) {
  // Update strip status synchronously before any async work — if this doesn't
  // appear when Detect is clicked, the onclick handler is not reaching this function.
  const _diagStatus = document.getElementById(`b${n}-strip-status`);
  if (_diagStatus) _diagStatus.textContent = 'Scanning…';

  await wizPortStopDetect(n);

  // ── Release any existing reader lock on slot n's port ─────────────────────
  // _startReading() holds a ReadableStream lock; port.open() / getReader() will
  // both fail with "port is already open / locked" while that lock is held.
  // closeForReconnect() cancels the reader, releases the lock, and closes the
  // port — making it available for the detect workers below.  We do NOT call
  // boardDisconnect() here because wizPortComplete() handles the full reconnect
  // (including updateConnectionUI) when detection succeeds.
  if (boardConnections[n]) {
    try { await boardConnections[n].closeForReconnect(); } catch (_) {}
  }

  const allPorts     = await navigator.serial.getPorts();
  const usedByOthers = _wizPortUsedByOthers(n);
  const ports        = allPorts.filter(p => !usedByOthers.has(p));

  if (ports.length === 0) {
    await wizPortRenderPanel(n, { noPortsHint: true });
    return;
  }

  let cancelled = false;
  let detected  = false;
  let resolveDone;
  const done = new Promise(r => { resolveDone = r; });

  // Shared cancel — sets flag and cancels all open readers
  const activeReaders = new Set();
  const cancelAll = () => {
    console.trace(`[detect] cancelAll() called — cancelled was ${cancelled}`);
    cancelled = true;
    activeReaders.forEach(r => { try { r.cancel(); } catch (_) {} });
  };

  _wizPortDetectJobs[n] = { cancel: cancelAll, done, ready: false };
  await wizPortRenderPanel(n); // show "⏳ Preparing…"

  const DRAIN_MS   = 3000;   // absorb DTR-triggered rst:0x1 on port open
  // After drain, flip to "ready" and re-render to show "Press reset now!"
  setTimeout(() => {
    const job = _wizPortDetectJobs[n];
    if (job && !job.ready) {
      job.ready = true;
      wizPortRenderPanel(n);
    }
  }, DRAIN_MS);
  const TIMEOUT_MS = 30000;
  // Primary:   rst:0x1 (POWERON_RESET) — standard ESP32 reset output.
  // Secondary: Reset reason: — WCB firmware boot line, catches v1.x boards whose
  //            RTCWDT two-stage boot may cause rst:0x1 to arrive before the drain
  //            settles or be swallowed by a brief port disconnect during the bounce.
  //            Safe post-drain because the board is already running by then — any
  //            new "Reset reason:" means the user just pressed reset.
  const DETECT_RE = /rst:0x1 \(POWERON_RESET\)|Reset reason:/;

  const timeoutId = setTimeout(() => cancelAll(), TIMEOUT_MS);

  const workers = ports.map(port => (async () => {
    const portLabel = (() => { try { const i = port.getInfo(); return `VID=${i.usbVendorId} PID=${i.usbProductId}`; } catch(_){return '?';} })();
    console.log(`[detect] worker starting for port: ${portLabel}`);

    // One reconnect attempt — handles boards (e.g. v1.x) whose RTCWDT bounce
    // briefly drops the serial connection during the drain period.
    let retriesLeft = 1;

    const tryOpen = async () => {
      try {
        await port.open({ baudRate: 115200 });
        console.log(`[detect] port opened: ${portLabel}`);
        return true;
      } catch (e) {
        const msg = e?.message ?? '';
        console.warn(`[detect] port open failed: ${msg || e} (isWindows=${_isWindows}, readable=${port.readable ? 'yes' : 'null'}, locked=${port.readable?.locked})`);
        // On Windows: if the port reports "already open" but readable is unlocked, use it.
        // Also handles the generic "USB Single Serial" driver which may report differently.
        if (port.readable && !port.readable.locked) {
          console.log(`[detect] port readable+unlocked, using as-is: ${portLabel}`);
          return true;
        }
        const _s = document.getElementById(`b${n}-strip-status`);
        if (_s) _s.textContent = `Port error: ${msg || e}`;
        return false;
      }
    };

    let reader = null, openedByUs = false, drainTimer = null;
    try {
      openedByUs = await tryOpen();
      if (!openedByUs && !(port.readable && !port.readable.locked)) {
        console.warn(`[detect] could not open port, worker exiting: ${portLabel}`);
        return;
      }

      // Do NOT change DTR or RTS here.  Chrome's CDC default (DTR=true) is already
      // correct: it enables data flow on the CH9102F/"USB Single Serial" driver AND
      // triggers a one-shot reset via the RC differentiator on LilyGO v1.x boards.
      // Explicitly setting DTR=false would gate UART data and leave boards stuck in
      // download mode; setting RTS would pull IO0 low and force download-boot mode.
      // We behave like the Arduino Serial Monitor: stay connected, let the drain
      // window absorb the initial boot, then detect the user's manual reset.

      reader = port.readable.getReader();
      activeReaders.add(reader);
      console.log(`[detect] reader started, drain=${DRAIN_MS}ms`);

      const dec = new TextDecoder();
      let buf = '', drainBuf = '', settled = false, sawRTCWDTDuringDrain = false;
      drainTimer = setTimeout(async () => {
        if (sawRTCWDTDuringDrain) {
          // LilyGO v1.x (CH9102F/"USB Single Serial"): after the initial 3s drain the
          // board's RTCWDT auto-boot is still in progress (~4s).  Keep settled=false and
          // flip the UI panel back to "Preparing…" so the user doesn't see "Press reset"
          // until we're actually ready — otherwise they press during the absorb window,
          // get no response, and have to press a second time.
          console.log(`[detect] RTCWDT: absorbing auto-reset boot (~4s)...`);
          const job = _wizPortDetectJobs[n];
          if (job) { job.ready = false; wizPortRenderPanel(n); }
          await new Promise(r => setTimeout(r, 4000));
          if (cancelled) return;
          buf = '';
          settled = true;
          // Absorb complete — now it's safe.  Show "Press reset" in UI.
          if (job) { job.ready = true; wizPortRenderPanel(n); }
          console.log(`[detect] RTCWDT: auto-boot absorbed — press reset button to assign board`);
        } else {
          settled = true;
          console.log(`[detect] drain complete — now listening for reset`);
        }
      }, DRAIN_MS);

      // livePort tracks the current port for this worker.  For boards (e.g. LilyGO
      // v1.x) that cause a USB disconnect/reconnect during their RTCWDT two-stage boot,
      // Chrome may create a new SerialPort object on reconnect — if so livePort is
      // updated to the fresh object so the post-reset data actually arrives.
      let livePort = port;

      while (!cancelled) {
        let value, rdone;
        try {
          ({ value, done: rdone } = await reader.read());
        } catch (e) {
          console.warn(`[detect] read() threw:`, e);
          rdone = true; // treat read error as disconnect
        }

        if (rdone) {
          console.warn(`[detect] reader done (port disconnected?), retriesLeft=${retriesLeft}`);
          if (!cancelled && retriesLeft-- > 0) {
            // Port dropped mid-session — clean up and retry
            activeReaders.delete(reader);
            try { reader.releaseLock(); } catch (_) {} reader = null;
            if (openedByUs) { try { await port.close(); } catch (_) {} openedByUs = false; }

            // RTCWDT boards (e.g. LilyGO v1.x) need extra time for their full boot
            // cycle.  Chrome may also create a NEW SerialPort object for the
            // reconnected USB device, leaving the old object stale (no data flows).
            // Use getPorts() to find the fresh object before reopening.
            const waitMs = sawRTCWDTDuringDrain ? 4000 : 2500;
            console.log(`[detect] waiting ${waitMs}ms before retry...`);
            await new Promise(r => setTimeout(r, waitMs));
            if (cancelled) break;

            if (sawRTCWDTDuringDrain) {
              const freshPorts = await navigator.serial.getPorts();
              const info = (() => { try { return port.getInfo(); } catch(_) { return {}; } })();
              const usedByOthers = _wizPortUsedByOthers(n);
              const freshPort = freshPorts.find(p => {
                if (usedByOthers.has(p)) return false;
                try {
                  const i = p.getInfo();
                  return i.usbVendorId === info.usbVendorId && i.usbProductId === info.usbProductId;
                } catch { return false; }
              });
              if (freshPort) {
                if (freshPort !== livePort) console.log(`[detect] RTCWDT: switching to fresh port object`);
                livePort = freshPort;
              }
            }

            // Open the (possibly fresh) port
            try {
              await livePort.open({ baudRate: 115200 });
              openedByUs = true;
            } catch (e) {
              const msg = e?.message ?? '';
              if ((msg.includes('already open') || msg.includes('already been opened'))
                  && livePort.readable && !livePort.readable.locked) {
                console.log(`[detect] retry: port already open, using as-is`);
                openedByUs = false;
              } else {
                console.warn(`[detect] retry open failed: ${msg}`);
                break;
              }
            }
            if (sawRTCWDTDuringDrain) {
              // CDC boards (LilyGO v1.x "USB Single Serial") require DTR=true for data flow.
              // DTR=true also triggers a controlled reset via the RC differentiator circuit —
              // we detect the resulting rst:0x1 immediately since settled=true at this point.
              // RTS is left alone (Chrome CDC default keeps IO0 high → normal flash boot).
              try { await livePort.setSignals({ dataTerminalReady: true }); } catch (_) {}
            } else {
              try { await livePort.setSignals({ dataTerminalReady: false }); } catch (_) {}
            }
            reader = livePort.readable.getReader();
            activeReaders.add(reader);
            buf = '';
            console.log(`[detect] retry reader started`);
            continue;
          }
          break;
        }

        if (cancelled) break;
        if (!settled) {
          if (value?.length > 0) {
            const drainChunk = new TextDecoder().decode(value);
            drainBuf += drainChunk;
            console.log(`[detect] (draining) ${JSON.stringify(drainChunk)}`);
            if (!sawRTCWDTDuringDrain && /rst:0x10 \(RTCWDT/.test(drainBuf)) {
              sawRTCWDTDuringDrain = true;
              console.log(`[detect] RTCWDT pattern captured during drain — will use extended retry`);
            }
          }
          continue;
        }
        if (value?.length > 0) {
          const chunk = dec.decode(value, { stream: true });
          console.log(`[detect] chunk (${chunk.length} chars): ${JSON.stringify(chunk)}`);
          buf += chunk;
          // Test BEFORE trimming — on slow/buffered systems the entire reset burst
          // may arrive in one read(); trimming first would discard early patterns
          // (e.g. rst:0x1) that appear near the top of a large output block.
          if (!detected && DETECT_RE.test(buf)) {
            console.log(`[detect] MATCHED! buf="${buf.slice(0,120)}..."`);
            detected = true;
            // Stop everything else
            clearTimeout(drainTimer); drainTimer = null;
            clearTimeout(timeoutId);
            activeReaders.delete(reader);
            try { reader.releaseLock(); } catch (_) {} reader = null;
            if (openedByUs) { try { await livePort.close(); } catch (_) {} } openedByUs = false;
            cancelAll(); // cancel remaining port readers
            if (_wizPortDetectJobs[n]) {
              _wizPortDetectJobs[n] = null;
              wizPortComplete(n, livePort);
            }
            return;
          }
          // Trim after checking so we never miss a pattern at the start of a large burst
          if (buf.length > 512) buf = buf.slice(-512);
        }
      }
      console.log(`[detect] worker loop ended — cancelled=${cancelled} detected=${detected}`);
    } catch (e) {
      console.error(`[detect] worker threw:`, e);
    }
    finally {
      clearTimeout(drainTimer);
      if (reader) { activeReaders.delete(reader); try { reader.releaseLock(); } catch (_) {} }
      if (openedByUs) { try { await port.close(); } catch (_) {} }
      console.log(`[detect] worker cleanup done: ${portLabel}`);
    }
  })());

  Promise.all(workers).then(() => {
    clearTimeout(timeoutId);
    if (_wizPortDetectJobs[n]) {
      _wizPortDetectJobs[n] = null;
      wizPortRenderPanel(n); // timed out or cancelled — restore Detect button
    }
    // Reset status if it's still showing the scanning message
    const _s = document.getElementById(`b${n}-strip-status`);
    if (_s && _s.textContent === 'Scanning…') _s.textContent = 'Select port…';
    resolveDone();
  });
}

async function wizPortCancelDetect(n) {
  await wizPortStopDetect(n);
  await wizPortRenderPanel(n);
}

async function wizPortUse(n, portIdx) {
  await wizPortStopDetect(n);
  const ports = await navigator.serial.getPorts();
  const port  = ports[portIdx];
  if (!port) return;
  await wizPortComplete(n, port);
}

async function wizPortAuthorize(n) {
  const inWizard = document.getElementById('wizard-modal')?.classList.contains('open');
  let port;
  try {
    port = await navigator.serial.requestPort();   // unfiltered — show every serial port
  } catch { /* user cancelled */ }
  if (!inWizard && port) {
    // On the main page, the user already knows which board this is — connect immediately.
    await wizPortStopDetect(n);
    await wizPortComplete(n, port);
  } else {
    // In the wizard, just add the port to the authorized list so Detect can find it.
    await wizPortRenderPanel(n);
  }
}

async function wizPortComPicker(n) {
  try {
    const port = await navigator.serial.requestPort();
    if (port) {
      await wizPortStopDetect(n);
      await wizPortComplete(n, port);
    }
  } catch { /* user cancelled */ }
}

// Open (or re-open) the inline port panel for slot n.
// Takes a config snapshot and renders the port list.
async function _wizPortOpenPanel(n) {
  _wizPortConfigSnaps[n] = {
    configSnapshot:  boardConfigs[n] ? JSON.parse(JSON.stringify(boardConfigs[n])) : null,
    generalSnapshot: captureGeneralDOMSnapshot(),
  };
  // Ensure panel is visible, cancel shown, reconnect button hidden
  const panelEl  = document.getElementById(`wiz-port-panel-${n}`);
  const cancelEl = document.getElementById(`wiz-cancel-btn-${n}`);
  const btnsEl   = document.getElementById(`wiz-connect-btns-${n}`);
  if (panelEl)  panelEl.style.display  = '';
  if (cancelEl) cancelEl.style.display = '';
  if (btnsEl)   btnsEl.style.display   = 'none';
  wizardSetConnectStatus(n, '', 'Select port…');
  await wizPortRenderPanel(n);
}

async function wizPortComplete(n, port) {
  const inWizard = document.getElementById('wizard-modal')?.classList.contains('open');

  if (inWizard) {
    // ── Wizard context ────────────────────────────────────────────────────────
    const panelEl = document.getElementById(`wiz-port-panel-${n}`);
    if (panelEl) panelEl.style.display = 'none';
    wizardSetConnectStatus(n, 'busy', 'Connecting…');

    const snap = _wizPortConfigSnaps[n] ?? {};
    delete _wizPortConfigSnaps[n];

    const usedPorts = _wizPortUsedByOthers(n);
    try {
      if (boardConnections[n]?.isConnected()) await boardDisconnect(n);
      const conn = await establishConnection(n, port, usedPorts);
      delete remoteRelayForBoard[n];
      // The watcher's readiness gate is `isConnected() && boardBaselines[n]` — it means "the
      // post-connect pull finished". A baseline left over from an earlier session satisfies it
      // immediately, so the push fires ~500 ms after the port opens and races the pull
      // scheduled below. Nothing else clears it on the recommended Detect flow: wizPortDetect
      // calls closeForReconnect(), not boardDisconnect(), so the isConnected() test above is
      // already false by the time we get here and boardDisconnect never runs.
      delete boardBaselines[n];
      updateConnectionUI(n, true);
      showToast(`WCB ${n} connected — pulling config…`, 'success');
      setTimeout(() => boardPull(n), 3000);
      wizardWatchForConnect(n, snap.configSnapshot ?? null, snap.generalSnapshot ?? null);
    } catch (e) {
      wizardSetConnectStatus(n, 'err', '✕ Connect failed');
      if (panelEl) { panelEl.style.display = ''; await wizPortRenderPanel(n); }
      wizardEnableConnectBtns(n);
    }

  } else if (_detectingInModal === n) {
    // ── Connect modal detection context ───────────────────────────────────────
    _detectingInModal = null;
    document.getElementById('connect-modal-detect-panel').innerHTML =
      '<span style="font-size:12px;color:var(--text2)">Connecting…</span>';
    const usedPorts = _wizPortUsedByOthers(n);
    try {
      if (boardConnections[n]?.isConnected()) await boardDisconnect(n);
      const conn = await establishConnection(n, port, usedPorts);
      delete remoteRelayForBoard[n];
      // Close modal and reset it to options view
      document.getElementById('connect-modal-options').style.display  = '';
      document.getElementById('connect-modal-detecting').style.display = 'none';
      document.getElementById('connect-modal-title').textContent = `Connect WCB ${n}`;
      document.getElementById('connect-modal').classList.remove('open');
      updateConnectionUI(n, true);
      showToast(`WCB ${n} connected — pulling config…`, 'success');
      setTimeout(() => boardPull(n), 3000);
    } catch (e) {
      document.getElementById('connect-modal-detect-panel').innerHTML =
        `<span style="font-size:12px;color:var(--error)">✕ Connect failed — ${e.message}</span>`;
    }

  } else {
    // ── Tool page context — inline connect strip ───────────────────────────────
    const strip   = document.getElementById(`b${n}-connect-strip`);
    const statusEl = document.getElementById(`b${n}-strip-status`);
    if (statusEl) statusEl.textContent = 'Connecting…';

    const usedPorts = _wizPortUsedByOthers(n);
    try {
      if (boardConnections[n]?.isConnected()) await boardDisconnect(n);
      const conn = await establishConnection(n, port, usedPorts);
      delete remoteRelayForBoard[n];
      if (strip) strip.style.display = 'none';
      updateConnectionUI(n, true);
      showToast(`WCB ${n} connected — pulling config…`, 'success');
      setTimeout(() => boardPull(n), 3000);
    } catch (e) {
      if (statusEl) statusEl.textContent = '✕ Connect failed';
      await wizPortRenderPanel(n);  // re-show the Detect/Authorize buttons
    }
  }
}

function wizardDisableConnectBtns(n) {
  const grp = document.getElementById(`wiz-connect-btns-${n}`);
  if (grp) grp.style.display = 'none';
  const cancel = document.getElementById(`wiz-cancel-btn-${n}`);
  if (cancel) cancel.style.display = '';
}
function wizardEnableConnectBtns(n) {
  const grp = document.getElementById(`wiz-connect-btns-${n}`);
  if (grp) grp.style.display = 'flex';
  const cancel = document.getElementById(`wiz-cancel-btn-${n}`);
  if (cancel) cancel.style.display = 'none';
}

async function wizardCancelConnect(n) {
  // Stop any active detect job and hide the inline panel
  await wizPortStopDetect(n);
  delete _wizPortConfigSnaps[n];
  const panelEl  = document.getElementById(`wiz-port-panel-${n}`);
  const cancelEl = document.getElementById(`wiz-cancel-btn-${n}`);
  if (panelEl)  panelEl.style.display  = 'none';
  if (cancelEl) cancelEl.style.display = 'none';

  if (wizardConnectWatchers[n]) {
    clearInterval(wizardConnectWatchers[n]);
    delete wizardConnectWatchers[n];
  }
  try { await boardConnections[n]?.disconnect(); } catch (_) {}
  delete boardConnections[n];
  // Show the Reconnect button so user can re-open the panel
  wizardEnableConnectBtns(n);
  wizardSetConnectStatus(n, '', 'Cancelled');
}

async function wizardManualConnect(n) {
  // Disconnect any stale connection first (e.g. user clicked Reconnect after Done)
  if (boardConnections[n]?.isConnected()) {
    wizardSetConnectStatus(n, 'busy', 'Disconnecting…');
    if (wizardConnectWatchers[n]) {
      clearInterval(wizardConnectWatchers[n]);
      delete wizardConnectWatchers[n];
    }
    await boardDisconnect(n);
  }
  await _wizPortOpenPanel(n);
}

function wizardWatchForConnect(n, preConfigSnapshot, preGeneralSnapshot) {
  // Use pre-taken snapshots if provided (from wizardManualConnect, taken before
  // the board connects so boardPull cannot overwrite the wizard config first).
  // Fall back to snapshotting now for callers that connect before calling us.
  const configSnapshot  = preConfigSnapshot  ?? (boardConfigs[n] ? JSON.parse(JSON.stringify(boardConfigs[n])) : null);
  const generalSnapshot = preGeneralSnapshot ?? captureGeneralDOMSnapshot();

  let attempts = 0;
  const iv = setInterval(async () => {
    attempts++;
    // Wait until the board is connected AND the initial ?backup has completed.
    // boardBaselines[n] being non-null means boardPull finished — the board is
    // fully booted and responsive, so it's safe to push the full config.
    if (boardConnections[n]?.isConnected() && boardBaselines[n]) {
      clearInterval(iv);
      delete wizardConnectWatchers[n];
      wizardEnableConnectBtns(n);           // hide Cancel, restore Auto/Manual
      wizardSetConnectStatus(n, 'busy', 'Pushing…');

      // Restore wizard config — boardPull will have overwritten boardConfigs[n]
      // and the general DOM fields with the board's current values.  Put the
      // wizard's intended config back before pushing.
      if (configSnapshot) {
        boardConfigs[n]   = JSON.parse(JSON.stringify(configSnapshot));
        boardBaselines[n] = null;   // force a full push
        populateUIFromConfig(n, boardConfigs[n]);
      }
      restoreGeneralDOMSnapshot(generalSnapshot);

      try {
        wizardSetConnectStatus(n, 'busy', '📤 Pushing…');
        await boardGo(n);
        // If boardGo kicked off a reboot (configure path), the reconnect is
        // fire-and-forget. Poll here until the board comes back (up to 30 s —
        // matches the 15-attempt × 2 s window in the fire-and-forget reconnect).
        if (!boardConnections[n]?.isConnected()) {
          wizardSetConnectStatus(n, 'busy', '⏳ Reconnecting…');
          for (let i = 0; i < 60 && !boardConnections[n]?.isConnected(); i++) {
            await sleep(500);
          }
        }
        if (boardConnections[n]?.isConnected()) {
          wizardSetConnectStatus(n, 'busy', '🔍 Verifying…');
          // Wait for the board to finish booting before sending ?backup.
          // Mac USB re-enumeration + CH340 driver settle time can easily exceed
          // 4 s after the port opens, so give 8 s here.
          await sleep(8000);
          await boardPull(n);
          // Retry up to twice more if the board hasn't responded yet.
          if (boardConnections[n]?.isConnected() && !boardBaselines[n]) {
            wizardSetConnectStatus(n, 'busy', '🔍 Retrying verify…');
            await sleep(5000);
            await boardPull(n);
          }
          if (boardConnections[n]?.isConnected() && !boardBaselines[n]) {
            wizardSetConnectStatus(n, 'busy', '🔍 Final verify attempt…');
            await sleep(5000);
            await boardPull(n);
          }
        }
        // ── Report the REAL outcome ────────────────────────────────────────
        // Nothing above can throw for an ordinary failure: boardGo swallows push
        // errors in its own catch and boardPull is quiet for a non-manual pull. So
        // the catch below is nearly dead, and an unconditional "✓ Done" here marked
        // a board green whether it was configured or never sent a byte — and 'ok'
        // advances the sequencer and can auto-close the wizard. Gate on all three
        // signals instead, and say which stage failed: "pushed but unverified" and
        // "never pushed" need very different follow-up from the user.
        const outcome = boardPushOutcome[n] || { ok: false, aborted: true, reason: 'no result' };
        const backOnline = !!boardConnections[n]?.isConnected();
        const verified   = !!boardBaselines[n];
        if (!outcome.ok) {
          wizardSetConnectStatus(n, 'err', outcome.aborted ? '✕ Not pushed' : '✕ Push incomplete');
          termLog(n, `Wizard: push did not succeed — ${outcome.reason || 'unknown'}`, 'err');
          showToast(`WCB ${n}: ${outcome.aborted ? 'nothing was pushed' : 'push incomplete'} — ${outcome.reason || 'unknown'}`, 'error');
        } else if (!backOnline) {
          wizardSetConnectStatus(n, 'err', '✕ No reconnect');
          termLog(n, 'Wizard: config was pushed but the board never came back after reboot', 'err');
        } else if (!verified) {
          wizardSetConnectStatus(n, 'err', '✕ Unverified');
          termLog(n, 'Wizard: config was pushed and the board reconnected, but ?backup never answered — re-pull to confirm', 'err');
        } else {
          wizardSetConnectStatus(n, 'ok', '✓ Done');
        }
      } catch(e) {
        wizardSetConnectStatus(n, 'err', '✕ Push failed');
      }
    } else if (attempts > 180) { // 90s timeout
      clearInterval(iv);
      delete wizardConnectWatchers[n];
      wizardEnableConnectBtns(n);
      wizardSetConnectStatus(n, 'err', '✕ Timed out');
    }
  }, 500);
  wizardConnectWatchers[n] = iv;    // store so Cancel can clear it
}

function wizardSetConnectStatus(n, type, text) {
  const el = document.getElementById(`wiz-connect-status-${n}`);
  if (!el) return;
  el.className = `wizard-connect-status ${type}`;
  el.textContent = text;
  if (type === 'ok' || type === 'err') {
    wizardCheckAllDone();
    if (type === 'ok') wizardSeqAdvance(n);
  }
}

function wizardCheckAllDone() {
  let anyBusy    = false;
  let anyWaiting = false;
  let anyOk      = false;
  for (let n = 1; n <= wizardState.quantity; n++) {
    const el = document.getElementById(`wiz-connect-status-${n}`);
    if (!el) continue;
    if (el.classList.contains('busy'))               { anyBusy = true; break; }
    if (el.classList.contains('ok'))                   anyOk = true;
    else if (!el.classList.contains('err'))            anyWaiting = true; // still at initial state
  }
  // Once all boards are resolved show a manual ✓ Close button (covers error cases
  // where auto-close won't fire because anyOk is false).
  if (!anyBusy && !anyWaiting) {
    const closeBtn = document.getElementById('wizard-next-btn');
    if (closeBtn) {
      closeBtn.textContent = '✓ Close';
      closeBtn.disabled = false;
      closeBtn.style.display = '';
      closeBtn.onclick = () => closeWizard();
    }
  }
  // Auto-close when every board is resolved and at least one succeeded
  if (!anyBusy && !anyWaiting && anyOk) {
    const sessionAtClose = _wizardSessionId;
    setTimeout(() => { if (_wizardSessionId === sessionAtClose) closeWizard(); }, 2500);
  }
}

function wizardStartConnectWatchers() {
  // Intentionally does nothing for already-connected boards.
  // The user must always click "Connect" for each slot so they explicitly
  // confirm which physical board maps to which slot. wizardManualConnect()
  // handles disconnecting any stale connection before showing the port picker.
}

// ─── ETM Char / ESP-NOW Stats Modal ───────────────────────────────
let _statsBoardN = null;
let _statsType   = null;   // 'etm' | 'stats'
// True while an ETM/stats capture is in flight. The 12s mesh WDP poll checks this
// and skips its ?WDP,DUMP so it can't inject into (and corrupt) the captured output.
let _statsFetchBusy = false;

function openStatsModal(n, type) {
  stopHCRStatusPolling();   // never leave the HCR poller running behind another view
  _statsBoardN = n;
  _statsType   = type;
  const wcbNum = boardConfigs[n]?.wcbNumber || n;
  const titles = {
    etm:   `ETM Characterization — WCB ${wcbNum}`,
    stats: `ESP-NOW Stats — WCB ${wcbNum}`,
  };
  document.getElementById('stats-modal-title').textContent = titles[type] || `Stats — WCB ${wcbNum}`;
  document.getElementById('stats-modal-output').textContent = 'Fetching…';
  document.getElementById('stats-modal').classList.add('open');
  fetchStatsData();
}

function closeStatsModal(event) {
  if (event && event.target !== document.getElementById('stats-modal')) return;
  document.getElementById('stats-modal').classList.remove('open');
  _statsBoardN = null;
  _statsType   = null;
  stopHCRStatusPolling();
}

function refreshStatsModal() {
  if (_hcrModalN != null) { fetchHCRStatus(); return; }
  fetchStatsData();
}

// ─── HCR Status (on-demand modal — polls only while open) ─────────
// Reuses the stats-modal DOM. Sends ?HCR,STATUS every 3s ONLY while the
// modal is open; polling stops the instant it closes (no idle serial
// traffic). The button is hidden unless HCR is configured on the board.
let _hcrModalN     = null;
let _hcrModalTimer = null;

function stopHCRStatusPolling() {
  if (_hcrModalTimer) { clearInterval(_hcrModalTimer); _hcrModalTimer = null; }
  _hcrModalN = null;
}

function openHCRStatusModal(n) {
  stopHCRStatusPolling();
  // Switching from an ETM/Stats view? Clear that state too.
  _statsBoardN = null;
  _statsType   = null;
  _hcrModalN   = n;
  const wcbNum = boardConfigs[n]?.wcbNumber || n;
  document.getElementById('stats-modal-title').textContent  = `HCR Status — WCB ${wcbNum}`;
  document.getElementById('stats-modal-output').textContent = 'Fetching HCR status…';
  document.getElementById('stats-modal').classList.add('open');
  fetchHCRStatus();
  _hcrModalTimer = setInterval(fetchHCRStatus, 3000);   // 3s while open
}

function _renderHCRStatus(line) {
  // line: [HCR:cfg=1,port=3,poll=10,age=2,H=..,S=..,M=..,C=..,dur=..,
  //        ovr=..,muse=..,wav=..,pV=..,pA=..,pB=..,vV=..,vA=..,vB=..]
  const m = line.match(/\[HCR:([^\]]*)\]/);
  if (!m) return 'No [HCR:...] response (board may not be running HCR firmware).';
  const kv = {};
  for (const pair of m[1].split(',')) {
    const i = pair.indexOf('=');
    if (i > 0) kv[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
  }
  if (kv.cfg === '0') return 'HCR is not configured on this board.\n\nSet it up under the board’s “HCR Vocalizer” section, then Push Config.';
  const playing = ch => (kv[ch] === undefined ? '?' : (kv[ch] === '-1' ? 'idle' : `file ${kv[ch]}`));
  return [
    `Port            : S${kv.port ?? '?'}`,
    `Auto-poll       : ${kv.poll === '0' ? 'off' : (kv.poll ?? '?') + ' s'}`,
    `Last update     : ${kv.age ?? '?'} s ago`,
    ``,
    `Emotions   H:${kv.H ?? '?'}  S:${kv.S ?? '?'}  M:${kv.M ?? '?'}  C:${kv.C ?? '?'}`,
    `Emote dur. : ${kv.dur ?? '?'} s`,
    `Override   : ${kv.ovr === '1' ? 'ON' : 'off'}`,
    `Muse       : ${kv.muse === '1' ? 'ON' : 'off'}`,
    `WAV files  : ${kv.wav ?? '?'}`,
    ``,
    `Playing  Vocalizer:${playing('pV')}  A:${playing('pA')}  B:${playing('pB')}`,
    `Volume   V:${kv.vV ?? '?'}  A:${kv.vA ?? '?'}  B:${kv.vB ?? '?'}`,
    ``,
    `raw: ${line.trim()}`,
  ].join('\n');
}

async function fetchHCRStatus() {
  const n = _hcrModalN;
  if (n == null) return;
  const out = document.getElementById('stats-modal-output');
  if (!out) return;

  const conn = boardConnections[n];
  if (!conn?.isConnected()) {
    // Pre-await — modal state can't have changed yet; safe to write directly.
    out.textContent = remoteRelayForBoard[n]
      ? 'Open HCR Status on the board the HCR is directly connected to (relay not supported yet).'
      : 'Board not connected.';
    return;
  }
  const fc = _liveFuncChar(n);
  // Helper: drop the result if the user closed the modal or switched to a
  // different board / a different stats view while sendAndCollect was awaiting.
  // Otherwise a late HCR response would overwrite the freshly-opened view.
  const stillCurrent = () => _hcrModalN === n;
  try {
    const raw  = await conn.sendAndCollect(`${fc}HCR,STATUS`, 2500, '[HCR:');
    if (!stillCurrent()) return;
    const hcrLine = (raw || '').split('\n').reverse().find(l => l.includes('[HCR:'));
    out.textContent = hcrLine
      ? _renderHCRStatus(hcrLine)
      : 'No HCR status response (timed out). Is HCR configured and the board on HCR firmware?';
  } catch (e) {
    if (!stillCurrent()) return;
    out.textContent = `HCR status error: ${e.message || e}`;
  }
}

// Show the HCR Status button only when HCR is configured on this board; enable it only while the board is on USB.
// fetchHCRStatus asks the board's own connection, so a board managed through a relay gets the button disabled with
// a tooltip saying why, rather than a modal that then says relay is not supported.
function updateHCRStatusBtn(n) {
  const btn = document.getElementById(`b${n}-btn-hcr-status`);
  if (!btn) return;
  const enabled   = !!boardConfigs[n]?.hcr?.enabled;
  const connected = boardConnections[n]?.isConnected() ?? false;
  const relayed   = !connected && remoteRelayForBoard[n] !== undefined;
  btn.style.display = enabled ? '' : 'none';
  btn.disabled      = !connected;
  btn.title         = relayed ? 'HCR Status is not supported through a relay — connect this board over USB to see it'
                              : 'Live HCR Vocalizer status (polls while open)';   // index.html's own title
  btn.classList.toggle('btn-why', relayed);   // styles.css: a disabled .btn takes no hover unless it says why
}

async function fetchStatsData() {
  const n    = _statsBoardN;
  const type = _statsType;
  if (n == null || !type) return;

  const isEtm  = type === 'etm';
  const config = boardConfigs[n];
  const lfi    = _liveFuncChar(n);
  const cmd    = isEtm ? `${lfi}ETM,CHAR` : `${lfi}STATS`;
  const output = document.getElementById('stats-modal-output');
  if (!output) return;

  // ETM characterization runs 3 phases — warn the user it takes time
  const relayN = remoteRelayForBoard[n];
  output.textContent = isEtm
    ? (relayN ? `Running characterization on WCB ${n} via WCB ${relayN} — this can take 30–60s…`
              : 'Running characterization — this can take 30–60s…')
    : (relayN ? `Fetching stats from WCB ${n} via WCB ${relayN}…` : 'Fetching…');

  // ETM runs the firmware through 3 phases. Phase 3 loads the network on purpose
  // (it floods every peer with traffic), so under that self-induced congestion its
  // ACKs get delayed/lost and the phase runs toward its internal phaseTimeout
  // (≈29s for a couple of peers, more with more) rather than completing early. So
  // the whole sweep legitimately takes ~30-60s+. Give the collection room — the
  // 'Based on worst' sentinel ends it the instant the summary prints, so a healthy
  // run still returns as soon as it's actually done, not at the cap.
  const timeout = isEtm ? 75000 : 5000;
  const relayTimeout = isEtm ? 120000 : 10000;  // relay adds the ESP-NOW round-trip on top
  _statsFetchBusy = true;   // pause the 12s mesh WDP poll so ?WDP,DUMP can't inject into the capture
  try {
    let result = '';
    if (relayN) {
      // ── Relay path: send ?MGMT,STATS/ETM,<n> via relay; collect multiline response ──
      const relayConn = boardConnections[relayN];
      if (!relayConn?.isConnected()) { output.textContent = 'Relay board not connected.'; return; }
      const targetWCBNum = boardConfigs[n]?.wcbNumber || n;
      const relayFc      = _relayFuncChar(relayN);
      const mgmtCmd      = isEtm ? `${relayFc}MGMT,ETM,CHAR,${targetWCBNum}`
                                 : `${relayFc}MGMT,STATS,${targetWCBNum}`;
      const responsePrefix = isEtm ? `[MGMT:ETM,`    : `[MGMT:STATS,`;
      // Sentinel = last distinct line of the firmware output
      const sentinel       = isEtm ? '----------------------------'
                                   : '--- End of ESP-NOW Statistics ---';

      termLog(relayN, mgmtCmd, 'in');
      result = await new Promise((resolve, reject) => {
        let done = false;
        let collecting = false;
        const lines = [];

        const finish = () => {
          done = true;
          relayConn._dataCallbacks = relayConn._dataCallbacks.filter(cb => cb !== onLine);
        };

        const timer = setTimeout(() => {
          if (done) return;
          finish();
          // Resolve with whatever we collected — partial data is better than nothing
          if (lines.length > 0) resolve(lines.join('\n').trim());
          else reject(new Error(`Timed out waiting for ${isEtm ? 'ETM' : 'stats'} response from WCB ${n}`));
        }, relayTimeout);

        const onLine = (line) => {
          if (done) return;
          if (!collecting) {
            if (!line.startsWith(responsePrefix)) return;
            const closeIdx = line.indexOf(']', responsePrefix.length);
            if (closeIdx < 0) return;
            collecting = true;
            const firstChunk = line.slice(closeIdx + 1);
            if (firstChunk.trim()) lines.push(firstChunk);
          } else {
            // A pull reply on the same relay is never part of this capture. One with no closing sentinel (a relayed
            // '[ERROR] Result too large...', a lost tail) appends every relay line for 10 s / 120 s: a 2.9 KB part of
            // another board's config, passwords included, would land in the modal, or its data match the ETM dash
            // sentinel and end the capture with it.
            if (_PULL_REPLY_LINE_RE.test(line)) return;
            lines.push(line);
          }
          // Stop when the terminal sentinel line is seen
          if (collecting && line.includes(sentinel)) {
            clearTimeout(timer);
            finish();
            resolve(lines.join('\n').trim());
          }
        };
        relayConn._dataCallbacks.push(onLine);
        relayConn.send(mgmtCmd + '\r');
      });
      result = result || '(no response received)';
    } else {
      // ── Direct path: use sendAndCollect ──
      // Sentinel is the last meaningful line of the ETM output; for ?STATS use a
      // string that will never appear so the timeout acts as the stop condition.
      const sentinel = isEtm ? 'Based on worst' : 'NOMATCH_STATS_DONE_XYZ';
      const conn = boardConnections[n];
      if (!conn?.isConnected()) { output.textContent = 'Board not connected.'; return; }
      termLog(n, cmd, 'in');
      result = await conn.sendAndCollect(cmd, timeout, sentinel);
      // The same rule as the relay path: this board may be relaying pulls for others meanwhile (installEtmListener
      // fires one per ONLINE or OFFLINE edge, and ETM,CHAR's phase 3 load is when OFFLINE edges come), and those
      // replies are not this board's output.
      result = result.split('\n').filter(l => !_PULL_REPLY_LINE_RE.test(l.trim())).join('\n');
      result = result.trim() || '(no response received)';
    }

    // ETM: extract only the summary block. The output has TWO headers matching the same
    // pattern — the opening banner at the top and the results banner at the end. We want
    // the LAST occurrence, which is the results summary. findIndex returns the first, so
    // we search backwards instead.
    if (isEtm) {
      const lines = result.split('\n');
      let summaryIdx = -1;
      for (let i = lines.length - 1; i >= 0; i--) {
        if (/^-{3,}.*ETM Network Characterization.*-{3,}/.test(lines[i].trim())) {
          summaryIdx = i;
          break;
        }
      }
      if (summaryIdx >= 0) {
        result = lines.slice(summaryIdx).join('\n').trim();
      } else {
        // Summary banner not found — strip noise lines and show what we have
        result = lines
          .filter(l => !l.includes('[CHAR DEBUG]') && !l.startsWith('[ETM]'))
          .join('\n')
          .trim();
      }
    }

    output.textContent = result || '(no response received)';
  } catch (e) {
    output.textContent = `Error: ${e.message}`;
  } finally {
    _statsFetchBusy = false;   // re-enable the mesh WDP poll now the capture is done
  }
}

// ─── Utilities ────────────────────────────────────────────────────
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function escHtml(str) {
  return String(str)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
// ════════════════════════════════════════════════════════════════════════
//  RC-Controller discovery (Phase 4 of remote-management bridge)
//
//  Every line that any tethered WCB prints to USB Serial passes through
//  _rcDiscoveryHook() below (wired into BoardConnection._startReading()).
//  When a JSON line of the form {"type":"rc_hb","id":N,...} arrives, we
//  record the RC's metadata in _rcOnlineMap and re-render the
//  #rc-devices-section panel.  Entries auto-expire after 6 s of silence
//  (heartbeat is 0.5 Hz = 2 s, so 3 missed beats = offline).
//
//  The "Open in Config Tool" button on each card launches the RC config
//  tool in a new tab using the URL the user has saved in localStorage.
//  Default is the canonical repo-relative path (works when both repos
//  are sibling clones under one GitHub root); user can override via the
//  small "edit Config Tool URL" link at the bottom of the panel.
// ════════════════════════════════════════════════════════════════════════

const _rcOnlineMap   = new Map();   // rcId → { fw, mode, model, up, lastSeenAt, viaBoardIdx }
const RC_OFFLINE_MS  = 12000;       // 6 missed 2-second rc_hb beacons — generous so a couple of lost unACK'd broadcasts (esp. under mesh congestion) don't hide the RC "Open" launcher (was 6s/3-missed, which flickered the RC panel in/out)
// The RC "Open" launcher must NOT depend on the rc_hb telemetry relay, which the
// firmware streams ONLY while a host is subscribed (bridging / a config tool live) —
// otherwise the launcher for the config tool needs the config tool already open. So
// ALSO feed the panel from WDP discovery: any mesh device advertising the 'rc'
// capability (e.g. NaviCore). That roster is robust (~180s board-side, polled every
// 12s), so the launcher stays put; live rc_hb detail enriches it when it IS streaming.
const _rcWdpMap      = new Map();   // rcId → { id, name, fw, lastSeenAt } — WDP-discovered RC controllers
const RC_WDP_STALE_MS = 40000;      // drop a WDP-discovered RC after ~3 missed 12s mesh sweeps
const RC_TOOL_URL_KEY = 'rc_config_tool_url';
const RC_TOOL_URL_DEFAULT = 'https://greghulette.github.io/NaviCore/config_tool/';

function _rcToolUrl() {
  try {
    return localStorage.getItem(RC_TOOL_URL_KEY) || RC_TOOL_URL_DEFAULT;
  } catch (_) { return RC_TOOL_URL_DEFAULT; }
}

// Open the RC config tool. If THIS Wizard is the shared-port leader, hand the tool
// a ?share=1 flag so it auto-joins the shared port (as a follower of OUR port) —
// the user never has to pick "Via a WCB" over there. If we're NOT sharing, the
// tool can't grab the port (we hold it), so hint the user and open the plain URL.
function rcOpenConfigTool(ev) {
  ev.preventDefault();                       // we open the window ourselves (synchronously, so the popup isn't blocked)
  const url       = _rcToolUrl();
  const withShare = url + (url.includes('?') ? '&' : '?') + 'share=1';
  try {
    let hub = (typeof getSharedHub === 'function') ? getSharedHub() : null;

    // Already leading the shared port → hand NaviCore ?share=1 straight away. Use the PRIVATE
    // _portOpen (WE opened it), not the public portOpen getter which is also true for a follower
    // that merely sees the leader's port.
    if (hub && hub.role === 'leader' && hub._portOpen) {
      window.open(withShare, '_blank', 'noopener');
      return false;
    }

    // We hold a board on a DIRECT USB port → promote it to SHARED in place (no reopen, so the
    // WCB isn't reset) so the config tool can attach. This is what actually makes "the first
    // WCB you connect is the shared port" true even when auto-share didn't fire at connect
    // time (e.g. the first-time bulk auto-detect, or another tab held the lock). Open the tab
    // NOW during the click (so it isn't popup-blocked), share, THEN navigate it to ?share=1.
    const direct = Object.entries(boardConnections)
      .find(([, c]) => c && !c._shared && c.isConnected?.() && c.port);
    if (direct) {
      const [k, conn] = direct;
      const w = window.open('about:blank', '_blank');   // keep the handle → do NOT use 'noopener'
      (async () => {
        // GUARD: if another same-origin tab ALREADY leads the shared hub, promoting THIS board
        // would lose the lock election and leave us a FOLLOWER of the OTHER tab's board — the
        // config tool would then attach to the wrong WCB and our direct board would be orphaned
        // (becomeShared nulls this.port). Don't promote; open the tool plain so it can attach to
        // the existing share itself. Mirrors establishConnection's auto-share guard.
        if (await _anotherTabLeadsShare()) {
          showToast('Another tab already holds the shared port — opening the tool; connect it there if needed.', 'info', 7000);
          if (w) w.location.href = url; else window.open(url, '_blank', 'noopener');
          return;
        }
        showToast(`Sharing WCB ${k} so the config tool can attach…`, 'info', 4000);
        try {
          await conn.becomeShared();
          const h = (typeof getSharedHub === 'function') ? getSharedHub() : null;
          const ok = !!(h && h.role === 'leader' && h._portOpen);   // WE actually lead with OUR port open
          if (!ok) showToast('Shared, but this tab didn’t win the port — the tool may need a manual connect.', 'warning', 6000);
          const dest = ok ? withShare : url;
          if (w) w.location.href = dest; else window.open(dest, '_blank', 'noopener');
        } catch (e) {
          showToast(`Couldn’t share WCB ${k}: ${e.message}. Opening the tool for a manual connect.`, 'error', 7000);
          if (w) w.location.href = url; else window.open(url, '_blank', 'noopener');
        }
      })();
      return false;
    }

    // Nothing connected here to share → open plain + explain how sharing works.
    showToast('Connect a WCB here first — the first board you connect becomes the shared port the config tool attaches to.', 'info', 7000);
    window.open(url, '_blank', 'noopener');
  } catch (_) {
    try { window.open(url, '_blank', 'noopener'); } catch (_) {}
  }
  return false;
}

function _rcDiscoveryHook(line, boardIdx) {
  // Fast-path: rc_hb lines start with `{"type":"rc_hb"`.  Cheaper than a
  // full JSON.parse on every serial line (which includes plenty of WCB
  // chatter).  If the prefix matches we then parse properly.
  if (!line || line.length < 20 || line[0] !== '{') return;
  if (line.indexOf('"rc_hb"') === -1 && line.indexOf('"rc_trig"') === -1 &&
      line.indexOf('"rc_mode"') === -1) return;
  let msg;
  try { msg = JSON.parse(line); } catch (_) { return; }
  if (!msg || typeof msg.id !== 'number') return;

  const id   = msg.id;
  const now  = Date.now();
  let entry  = _rcOnlineMap.get(id);
  if (!entry) entry = { id, viaBoardIdx: boardIdx };
  entry.lastSeenAt = now;
  entry.viaBoardIdx = boardIdx;
  if (msg.type === 'rc_hb') {
    if (typeof msg.fw    === 'string') entry.fw    = msg.fw;
    if (typeof msg.mode  === 'number') entry.mode  = msg.mode;
    if (typeof msg.model === 'number') entry.model = msg.model;
    if (typeof msg.up    === 'number') entry.up    = msg.up;
  } else if (msg.type === 'rc_mode' && typeof msg.mode === 'number') {
    entry.mode = msg.mode;
  } else if (msg.type === 'rc_trig') {
    entry.lastTrig = { mode: msg.mode, btn: msg.btn, tap: msg.tap, at: now };
  }
  _rcOnlineMap.set(id, entry);
  _renderRcDevices();
}

// Friendly TX-model names.  Mirror of TX_MODELS in the RC's config_tool —
// kept short here since the Wizard just needs the label.
const _RC_MODEL_NAMES = { 0: 'X18', 1: 'X-Lite', 2: 'X20' };

function _renderRcDevices() {
  const section = document.getElementById('rc-devices-section');
  const list    = document.getElementById('rc-devices-list');
  if (!section || !list) return;

  // Sweep expired: live rc_hb entries (12s) and WDP-discovered ones (40s / ~3 sweeps).
  const now = Date.now();
  for (const [id, e] of _rcOnlineMap) {
    if (now - e.lastSeenAt > RC_OFFLINE_MS) _rcOnlineMap.delete(id);
  }
  for (const [id, w] of _rcWdpMap) {
    if (now - w.lastSeenAt > RC_WDP_STALE_MS) _rcWdpMap.delete(id);
  }

  // An RC shows if it's heard LIVE (rc_hb) OR merely DISCOVERED on the mesh (WDP) —
  // so the "Open" launcher is available even when no telemetry is streaming.
  const ids = [...new Set([..._rcOnlineMap.keys(), ..._rcWdpMap.keys()])].sort((a, b) => a - b);
  if (ids.length === 0) { section.style.display = 'none'; return; }
  section.style.display = '';

  const openBtn = `
        <a class="rc-open-btn" href="${escHtml(_rcToolUrl())}" target="_blank" onclick="return rcOpenConfigTool(event)"
           title="Opens the RC config tool in a new tab. If this WCB is shared across tabs, the tool auto-connects to it; otherwise pick 'Via a WCB' there.">
          Open ↗
        </a>`;

  list.innerHTML = ids.map(id => {
    const e = _rcOnlineMap.get(id);   // live rc_hb detail, if streaming
    const w = _rcWdpMap.get(id);      // WDP-discovered presence, if on the mesh
    if (e) {
      const age = Math.max(0, Math.round((now - e.lastSeenAt) / 1000));
      const ageClass = age >= 3 ? 'rc-stale' : '';
      const modelLbl = _RC_MODEL_NAMES[e.model] || ('model ' + e.model);
      const modeLbl  = e.mode ? `mode ${e.mode}` : 'mode —';
      const fwLbl    = e.fw || (w && w.fw) || '—';
      const upLbl    = (typeof e.up === 'number') ? `up ${Math.round(e.up)}s` : '';
      const trigLbl  = e.lastTrig ? `· last trig: m${e.lastTrig.mode}b${e.lastTrig.btn}t${e.lastTrig.tap}` : '';
      return `
      <div class="rc-device-card">
        <div class="rc-id">RC #${id}</div>
        <div class="rc-meta">
          <div class="rc-meta-line">${escHtml(modelLbl)} · ${escHtml(modeLbl)}</div>
          <div class="rc-meta-line">fw ${escHtml(fwLbl)} · ${escHtml(upLbl)}</div>
          <div class="rc-meta-line ${ageClass}">last seen ${age}s ago ${trigLbl}</div>
        </div>${openBtn}
      </div>`;
    }
    // WDP-only — discovered on the mesh, but no live telemetry stream right now.
    return `
      <div class="rc-device-card">
        <div class="rc-id">RC #${id}</div>
        <div class="rc-meta">
          <div class="rc-meta-line">${escHtml((w && w.name) || ('RC #' + id))}</div>
          <div class="rc-meta-line">fw ${escHtml((w && w.fw) || '—')}</div>
          <div class="rc-meta-line rc-stale">on the mesh · live telemetry off (bridge, or open the tool, to stream)</div>
        </div>${openBtn}
      </div>`;
  }).join('');
}

// Periodic re-render so "last seen Ns ago" counters tick and stale entries
// disappear without needing a new heartbeat to drive the GC sweep.
setInterval(() => { if (_rcOnlineMap.size > 0 || _rcWdpMap.size > 0) _renderRcDevices(); }, 1000);  // include _rcWdpMap so WDP-only RC cards (no live rc_hb) still age out via the RC_WDP_STALE_MS sweep

// ─── WDP mesh view ──────────────────────────────────────────────────────────
// wdpMeshRefresh() queries a connected board with ?WDP,DUMP and renders the
// mesh it has discovered (WCBs + client devices + serial-attached devices) into
// #wdp-mesh-body. Read-only. A board doesn't list itself in its own table.

function _wdpEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
// For a double-quoted HTML attribute value.
function _wdpAttr(s) {
  return _wdpEsc(s).replace(/"/g, '&quot;');
}

// What the Wizard last read about each device in a ?WDP,DUMP (the mesh poll, the panel's Refresh), by number - the
// queried board's own row (PEER=3) included: { capTags, live, client, alias, at }. A WCB's capability tags say what its
// firmware takes (docs/WDP_DESIGN.md §3; _relayLongChunks); live says it was heard within the WDP TTL
// (_renumberTaken). An entry is replaced by the next row that names its number, and kept while none does: a board
// that drops out of a dump has not changed its firmware. A relay renumber drops the old number's entry and ignores the
// stale row the board left under it (_rowLeftByRenumber). Also read during a two-step renumber (_awaitBoardAs).
const _meshSeen = new Map();
function _noteMeshDump(nodes) {
  const at = Date.now();
  for (const nd of nodes || []) {
    if (!nd || nd.n < 1 || _rowLeftByRenumber(nd)) continue;   // the stale row a renumbered board left behind
    // alias: what the sequence builder matches a mesh CLIENT by - a device that is its own node, such as an Uppity
    // Spinner, takes its commands by unicast to its number (seq-builder.js sbMeshDeviceDest).
    _meshSeen.set(nd.n, { capTags: nd.capTags || '', live: !!nd.live, client: !!nd.client, alias: nd.alias || '', at });
  }
}

// Parse the ?WDP,DUMP response. String fields are scrubbed of ',' and ']' on the
// board, so [^,] / [^\]] field matching is safe. PEER= (membership: 0 none,
// 1 WCBQ-floor, 2 auto-joined) and the [WDPCFG:...] summary are optional so
// dumps from older firmware still parse. Returns { nodes, cfg } — cfg is null
// when the firmware didn't send the summary line.
function parseWdpDump(raw) {
  const nodes = {}, order = [];
  let cfg = null;
  // [WDPCH:...] (docs/CHANNEL_SYNC.md §2): one per device that sent its channel facts, the queried board first - which
  // can come before that board's own [WDP:] row, so they are kept by number and attached at the end. A dump with none
  // at all is from a board whose firmware predates channel sync (chanSeen false): it cannot say who else would follow.
  const chans = new Map();
  for (const line of String(raw).split('\n')) {
    const t = line.trim();
    const ch = WCBParser.parseWdpChanLine(t);
    if (ch) { chans.set(ch.n, ch); continue; }
    let m = t.match(/^\[WDP:N=(\d+),CLIENT=(\d+),ALIAS=([^,]*),HW=(\d+),HWREV=([^,]*),FW=([^,]*),CAP=([0-9A-Fa-f]+),CTRL=(\d+),CAPTAGS=([^,]*),MAESTRO=([^,]*),AGE=(\d+),SEEN=(\d+)(?:,PEER=(\d))?\]$/);
    if (m) {
      const n = +m[1];
      nodes[n] = { n, client: m[2] === '1', alias: m[3], hw: +m[4], hwRev: m[5],
                   fw: m[6], cap: parseInt(m[7], 16), ctrl: +m[8], capTags: m[9],
                   maestro: m[10], age: +m[11], live: m[12] === '1',
                   peer: m[13] !== undefined ? +m[13] : null,
                   mb: '', wl: '', pwm: [], ifs: [], da: [] };
      order.push(n);
      continue;
    }
    m = t.match(/^\[WDPIF:N=(\d+),S=(\d+),DEV=([^\]]*)\]$/);
    if (m) { const n = +m[1]; if (nodes[n]) nodes[n].ifs.push({ s: +m[2], dev: m[3] }); continue; }
    // [WDPDA:...] — one device announcing on board N's serial port S (WDP-DA). Every board's
    // devices, not just the queried one's. SEEN=0 = saved but not heard lately; a dump from
    // firmware before SEEN (it dropped quiet devices instead) counts as heard.
    m = t.match(/^\[WDPDA:N=(\d+),S=(\d+),TYPE=([^,]*),FW=([^,]*),HW=([^,]*),CAPS=([^,]*)(?:,SEEN=(\d))?(?:,AGE=([^\]]*))?\]$/);
    if (m) {
      const n = +m[1];
      if (nodes[n]) nodes[n].da.push({ s: +m[2], type: m[3], fw: m[4], hw: m[5], caps: m[6],
                                       seen: m[7] === undefined ? true : m[7] === '1' });
      continue;
    }
    // Supplementary [WDPX:...] — per-device Maestro/WLED baud (id@baud dot-lists)
    // the terse main record drops. New line type; older dumps simply omit it.
    m = t.match(/^\[WDPX:N=(\d+),MB=([^,]*),WL=([^\]]*)\]$/);
    if (m) { const n = +m[1]; if (nodes[n]) { nodes[n].mb = m[2]; nodes[n].wl = m[3]; } continue; }
    // [WDPPWM:...] — a remote-PWM drive edge: board N drives WCB DST's serial S.
    // Attached to the driving (source) node so its row shows what it drives.
    m = t.match(/^\[WDPPWM:N=(\d+),DST=(\d+),S=(\d+)\]$/);
    if (m) { const n = +m[1]; if (nodes[n]) nodes[n].pwm.push({ dst: +m[2], s: +m[3] }); continue; }
    // EN= is optional so a dump from firmware before the EN field still parses.
    m = t.match(/^\[WDPCFG:(?:EN=(\d),)?AUTOJOIN=(\d),PEERS=(\d+)\]$/);
    if (m) cfg = { enabled: m[1] === undefined ? true : m[1] === '1',
                   autojoin: m[2] === '1', peers: +m[3] };
  }
  for (const n of order) nodes[n].chan = chans.get(n) ?? null;
  return { nodes: order.map(n => nodes[n]), cfg, chanSeen: chans.size > 0 };
}

// ─── Channel sync in the mesh panel (docs/CHANNEL_SYNC.md) ────────────────────
// The leader comes from the queried board's ?CHSYNC ([CHSYNC:...] line), which only the Refresh button asks for: the
// 12 s sweep must not put a command into the terminal that firmware before channel sync answers "Unknown command".
// The sweep keeps showing the last answer, with its age.
let _chanSyncStatus = null;   // { wcb, st (WCBParser.parseChanSyncStatus), at }

// The Channel cell: the channel facts a device advertised, or why there are none. Colour on the tag's edge only.
function _wdpChanCell(nd, chanSeen, st) {
  const c = nd.chan;
  if (!c) {
    if (!chanSeen) return '<span class="wdp-sub">&mdash;</span>';
    return `<span class="wdp-ch-tag wdp-ch-old" title="It sent no channel facts: its firmware predates channel sync. ` +
           `When the mesh moves to another channel this device stays behind, and nothing on the mesh hears it until ` +
           `it is updated or moved by hand.">older firmware: won't follow a channel move</span>`;
  }
  const tags = [];
  if (st && st.leader === nd.n) tags.push('<span class="wdp-ch-tag wdp-ch-lead" title="The device the mesh follows (the queried board\'s ?CHSYNC)">leader</span>');
  if (c.pinned) tags.push('<span class="wdp-ch-tag wdp-ch-pin" title="Joined to an access point: the mesh goes to its channel, not the other way">pinned</span>');
  if (!c.sync)  tags.push('<span class="wdp-ch-tag wdp-ch-off" title="Channel sync is off on it (?CHSYNC,OFF): it never moves">sync off</span>');
  if (c.rank === 255) tags.push('<span class="wdp-sub" title="Rank 255: never leads (temporary peers, management relays); it still follows">never leads</span>');
  const rank = c.rank !== null && c.rank !== 255 ? ` · rank ${c.rank}` : '';
  return `${c.ch ?? '?'} <span class="wdp-sub">${_wdpEsc(c.cc || '')}${rank}</span>${tags.length ? ' ' + tags.join(' ') : ''}`;
}

// The line above the table: who leads, or why the panel cannot say.
function _wdpChanSummary(nodes, viaWcb, chanSeen, st, at) {
  if (!chanSeen) return `<div class="rc-devices-note">WCB ${viaWcb}'s firmware predates channel sync, so it cannot ` +
                        `tell which boards would follow a channel move. Update it to see that here.</div>`;
  if (!st) return `<div class="wdp-toolbar"><span class="wdp-sub">Channel sync: <button class="wdp-btn" onclick="wdpMeshRefresh()" ` +
                  `title="Asks WCB ${viaWcb} for its channel sync status (?CHSYNC)">Refresh</button> to see who leads.</span></div>`;
  const age  = at ? Math.round((Date.now() - at) / 1000) : 0;
  const ln   = nodes.find(nd => nd.n === st.leader);
  const who  = st.leader === +viaWcb ? `WCB ${viaWcb} (this board)`
             : ln ? `${_wdpKind(ln)} ${ln.n}${ln.alias ? ` (${_wdpEsc(ln.alias)})` : ''}`
             : `#${st.leader}`;
  const lead = st.leader ? `${who}${st.leaderRank !== null ? `, rank ${st.leaderRank}${st.leaderPinned ? ', pinned' : ''}` : ''}` : 'none heard';
  return `<div class="wdp-toolbar"><span class="wdp-sub">WCB ${viaWcb}: channel sync ${st.enabled ? 'on' : '<strong>off</strong>'} · ` +
         `channel ${st.ch ?? '?'} of 1–${st.maxCh ?? '?'} (region ${_wdpEsc(st.cc || '?')}) · ` +
         `leader ${lead} · ${_wdpEsc(st.state || 'idle')}${age > 20 ? ` · as of ${age < 120 ? age + ' s' : Math.round(age / 60) + ' min'} ago` : ''}</span></div>`;
}

const _WDP_CAP_BITS = [
  [0x0001, 'HCR'], [0x0002, 'MP3'], [0x0004, 'WLED'], [0x0008, 'Kyber'],
  [0x0010, 'Maestro-remote'], [0x0020, 'PWM'], [0x0040, 'Controller'], [0x0080, 'Maestro-host'],
  [0x0100, 'DFPlayer'],
];
function _wdpCapLabels(cap) {
  return _WDP_CAP_BITS.filter(([b]) => cap & b).map(([, n]) => n).join(', ');
}
function _wdpPlatform(nd) {
  if (nd.client) return 'client';
  if (nd.hw >= 31) return 'ESP32-S3';
  if (nd.hw > 0)   return 'ESP32';
  return '?';
}
function _wdpKind(nd) {
  if (!nd.client) return 'WCB';
  return /^(navicore|sab)/i.test(nd.alias || '') ? 'Controller' : 'Client';
}

// Membership cell: what the queried board's peer table says about this
// neighbor. Auto-joined (learned) peers get a Forget button — removing one is
// deliberately a user action (membership is permanent otherwise).
function _wdpPeerCell(nd) {
  if (nd.peer === null) return '<span class="wdp-sub">&mdash;</span>';
  // TEMPORARY peer: live but never persisted; it drops itself on silence
  // and is gone on reboot. Shown for clients too (a temp management relay is a client).
  if (nd.peer === 4)
    return `<span class="wdp-peer-learned">temporary</span>` +
           `<button class="wdp-btn-forget" onclick="wdpForgetPeer(${nd.n})" ` +
           `title="Drop this temporary peer now. It re-adopts if it keeps advertising as temporary, and never persists across a reboot.">✕</button>`;
  if (nd.peer === 2)
    return `<span class="wdp-peer-learned">auto-joined</span>` +
           `<button class="wdp-btn-forget" onclick="wdpForgetPeer(${nd.n})" ` +
           `title="Remove WCB ${nd.n} from this board's learned peer list (it will re-join on the next adverts if auto-join is on)">✕</button>`;
  if (nd.peer === 1) return '<span class="wdp-peer-floor">configured</span>';
  if (nd.client) return '<span class="wdp-sub">&mdash;</span>';   // non-member client (e.g. controller)
  return '<span class="wdp-sub">not peered</span>';
}

// chanSeen: the dump carried [WDPCH] lines (parseWdpDump); left out, it is read off the nodes. Without them the queried
// board's firmware predates channel sync: no Channel column (it could only say "unknown" on every row), a note instead.
function renderWdpMesh(nodes, viaWcb, cfg, chanSeen) {
  const body = document.getElementById('wdp-mesh-body');
  if (!body) return;
  if (chanSeen === undefined) chanSeen = (nodes || []).some(nd => nd.chan);
  const cs = _chanSyncStatus && +_chanSyncStatus.wcb === +viaWcb ? _chanSyncStatus : null;

  // WDP turned OFF on this board — a definitive state, not "no neighbors yet".
  // (cfg.enabled is only reported by firmware that sends the EN= field.)
  if (cfg && cfg.enabled === false) {
    body.innerHTML = `<div class="rc-devices-note">WDP discovery is <strong>disabled</strong> on WCB ${viaWcb} — enable it with <code>?WDP,ON</code> to see the mesh.</div>`;
    return;
  }

  // Toolbar (only when the firmware reports membership state): auto-join
  // toggle + live peer count + clear-learned when any learned peers exist.
  let toolbar = '';
  if (cfg) {
    const anyLearned = nodes.some(nd => nd.peer === 2);
    toolbar = `<div class="wdp-toolbar">
      <span class="wdp-sub">Auto-join:</span>
      <button class="wdp-btn" onclick="wdpAutoJoinToggle(${cfg.autojoin ? 1 : 0})"
        title="When on, this board permanently adds any WCB it hears advertise (twice) as a mesh peer.">
        ${cfg.autojoin ? 'ON — heard boards join automatically' : 'OFF — peer list is pinned'}
      </button>
      <span class="wdp-sub">Live peers: ${cfg.peers}</span>
      <button class="wdp-btn" onclick="wdpPollMesh()"
        title="Ask every board to advertise now (?WDP,POLL) — refreshes the whole mesh in about a second instead of waiting for the periodic backstop.">Poll mesh</button>
      ${anyLearned ? `<button class="wdp-btn" onclick="wdpClearLearned()"
        title="Forget ALL auto-joined peers on this board (configured 1..WCBQ peers are kept).">Clear learned</button>` : ''}
    </div>`;
  }

  if (!nodes.length) {
    body.innerHTML = toolbar + `<div class="rc-devices-note">WCB ${viaWcb} hasn't discovered any neighbors yet — give the mesh a few seconds, or verify WDP is on (<code>?WDP,STATUS</code>).</div>`;
    return;
  }
  const rows = nodes.map(nd => {
    const isSelf  = nd.peer === 3;   // firmware flags the querying board's own row
    const caps    = nd.client ? _wdpEsc(nd.capTags || '') : _wdpCapLabels(nd.cap);
    const ctrl    = nd.ctrl ? ` <span class="wdp-sub">&rarr;ctrl ${nd.ctrl}</span>` : '';
    // Prefer the richer id@baud list (WDPX MB=) when the board sent it; fall back to
    // the terse id-only MAESTRO= field from the main record for older firmware.
    const maestro = (nd.mb && nd.mb !== '-') ? _wdpEsc(nd.mb)
                  : ((nd.maestro && nd.maestro !== '-') ? _wdpEsc(nd.maestro) : '&mdash;');
    // Devices cell = advertised port interfaces + remote WLED nodes + remote-PWM
    // wiring (edges "this board drives WCB<dst> S<port>"), all previously invisible.
    // Under each port, the devices announcing on it (WDP-DA), each with a Forget button.
    const ports = new Map();
    for (const i of nd.ifs) ports.set(i.s, { dev: i.dev, da: [] });
    for (const d of (nd.da || [])) {
      if (!ports.has(d.s)) ports.set(d.s, { dev: '', da: [] });
      ports.get(d.s).da.push(d);
    }
    const devParts = [...ports.entries()].sort((a, b) => a[0] - b[0]).map(([s, p]) => {
      const devs = p.da.map(d =>
        `<div class="wdp-da${d.seen ? '' : ' wdp-quiet'}">${_wdpEsc(d.type)}` +
        (d.fw ? ` <span class="wdp-sub">fw ${_wdpEsc(d.fw)}</span>` : '') +
        (d.seen ? '' : ' <span class="wdp-sub">(not heard)</span>') +
        `<button class="wdp-btn-forget" data-n="${nd.n}" data-s="${s}" data-type="${_wdpAttr(d.type)}" ` +
        `onclick="wdpForgetDevice(this)" title="Forget this device on WCB ${nd.n} S${s}. ` +
        `If it is still announcing it comes back within about 30 seconds.">✕</button></div>`).join('');
      return `<div class="wdp-if">S${s} ${_wdpEsc(p.dev)}${devs}</div>`;
    });
    if (nd.wl && nd.wl !== '-')
      devParts.push(`<div class="wdp-if">WLED ${_wdpEsc(nd.wl)}</div>`);
    for (const e of (nd.pwm || []))
      devParts.push(`<div class="wdp-if wdp-sub">PWM &rarr; WCB${e.dst} S${e.s}</div>`);
    const ifs = devParts.length ? devParts.join('') : '<span class="wdp-sub">&mdash;</span>';
    return `<tr class="${nd.live ? '' : 'wdp-stale'}${isSelf ? ' wdp-self' : ''}">
      <td>${nd.n}</td>
      <td><strong>${_wdpEsc(nd.alias || '—')}</strong>${isSelf ? ' <span class="wdp-self-tag">this board</span>' : ''}${ctrl}</td>
      <td>${_wdpKind(nd)}</td>
      <td>${_wdpEsc(_wdpPlatform(nd))}</td>
      <td>${_wdpEsc(nd.fw || '—')}${nd.hwRev ? ' <span class="wdp-sub">(' + _wdpEsc(nd.hwRev) + ')</span>' : ''}</td>
      ${chanSeen ? `<td>${_wdpChanCell(nd, chanSeen, cs?.st)}</td>` : ''}
      <td>${caps || '&mdash;'}</td>
      <td>${maestro}</td>
      <td>${ifs}</td>
      <td>${isSelf ? '<span class="wdp-sub">&mdash;</span>' : _wdpPeerCell(nd)}</td>
      <td class="wdp-sub">${isSelf ? '&mdash;' : nd.age + 's'}</td>
      <td>${isSelf ? '<span class="wdp-live">&#9679; this board</span>' : (nd.live ? '<span class="wdp-live">&#9679; live</span>' : '<span class="wdp-sub">stale</span>')}</td>
    </tr>`;
  }).join('');
  body.innerHTML = toolbar + _wdpChanSummary(nodes, viaWcb, chanSeen, cs?.st, cs?.at) + `
    <div class="wdp-mesh-scroll">
      <table class="wdp-mesh-table">
        <thead><tr>
          <th>WCB</th><th>Name</th><th>Kind</th><th>Platform</th><th>Firmware</th>${chanSeen ? '<th>Channel</th>' : ''}
          <th>Capabilities</th><th>Maestros</th><th>Devices</th><th>Peer</th><th>Age</th><th>State</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="rc-devices-note">${(() => {
      const hasSelf = nodes.some(nd => nd.peer === 3);
      const others  = nodes.length - (hasSelf ? 1 : 0);
      if (hasSelf && others === 0)
        return `The mesh as seen from WCB ${viaWcb} &middot; only <em>this board</em> so far — no other boards heard yet.`;
      if (hasSelf)
        return `The mesh as seen from WCB ${viaWcb} &middot; ${nodes.length} boards, incl. <em>this board</em> and ${others} it hears.`;
      return `Discovered by WCB ${viaWcb} &middot; ${nodes.length} node${nodes.length === 1 ? '' : 's'}. Shows what that board hears on the mesh (it doesn't list itself).`;
    })()}</div>`;
}

// First connected board = the one the mesh panel talks to (same rule the
// refresh has always used). Returns null when nothing is connected.
function _wdpMeshConn() {
  for (const [k, c] of Object.entries(boardConnections)) {
    if (c && c.isConnected()) {
      const fc = _liveFuncChar(k);
      return { slot: k, conn: c, fc, wcbNum: boardConfigs[k]?.wcbNumber || k };
    }
  }
  return null;
}

async function wdpMeshRefresh() {
  const body = document.getElementById('wdp-mesh-body');
  const t = _wdpMeshConn();
  if (!t) {
    if (body) body.innerHTML = `<div class="rc-devices-note">No board connected — connect one first, then Refresh.</div>`;
    return;
  }
  const btn = document.getElementById('wdp-mesh-refresh');
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    const raw    = await t.conn.sendAndCollect(`${t.fc}WDP,DUMP`, 4000, '[WDP:END');
    const parsed = parseWdpDump(raw);
    _noteMeshDump(parsed.nodes);   // capability tags and presence by number (_relayLongChunks, _renumberTaken)
    // Who leads: asked only here, and only of a board whose dump shows it has channel sync (its own [WDPCH] line).
    if (parsed.chanSeen) {
      const st = WCBParser.parseChanSyncStatus(await t.conn.sendAndCollect(`${t.fc}CHSYNC`, 2500, '[CHSYNC:'));
      if (st) _chanSyncStatus = { wcb: t.wcbNum, st, at: Date.now() };
    }
    renderWdpMesh(parsed.nodes, t.wcbNum, parsed.cfg, parsed.chanSeen);
  } catch (e) {
    if (body) body.innerHTML = `<div class="rc-devices-note">Failed to read the mesh: ${_wdpEsc((e && e.message) || e)}</div>`;
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '↻ Refresh'; }
  }
}

// Fire a ?WDP subcommand at the mesh board, then re-pull the table so the
// panel always reflects what the firmware actually did.
async function _wdpMeshCommand(sub) {
  const t = _wdpMeshConn();
  if (!t) return;
  try { await t.conn.send(`${t.fc}WDP,${sub}\r`); } catch (_) {}
  setTimeout(wdpMeshRefresh, 300);   // give the board a beat to apply + persist
}

function wdpAutoJoinToggle(currentlyOn) {
  _wdpMeshCommand(`AUTOJOIN,${currentlyOn ? 'OFF' : 'ON'}`);
}

function wdpForgetPeer(n) {
  if (!confirm(`Forget WCB ${n}?\n\nRemoves it from this board's learned peer list (and NVS). If auto-join is on and the board is still advertising, it will re-join automatically.`)) return;
  _wdpMeshCommand(`FORGET,${n}`);
}

function wdpClearLearned() {
  if (!confirm('Forget ALL auto-joined peers on this board?\n\nConfigured peers (1..WCBQ) are kept. Boards still advertising will re-join if auto-join stays on.')) return;
  _wdpMeshCommand('CLEAR');
}

// Forget one serial-attached (WDP-DA) device from the board it is wired to. Devices are
// kept until forgotten, so this is how a removed or replaced board leaves the list. On the
// board the panel talks to it is a plain ?WDP,DA,FORGET; on any other board the command is
// relayed through that one (MGMT FRAG, as wledSend does), and the other boards drop the
// device when its board re-sends its list, so the refresh waits a little longer.
function wdpForgetDevice(btn) {
  const n = +btn.dataset.n, s = +btn.dataset.s, type = btn.dataset.type;
  if (!confirm(`Forget "${type}" on WCB ${n} S${s}?\n\nRemoves it from that board's saved device list. If the device is still announcing, it comes back within about 30 seconds.`)) return;
  const t = _wdpMeshConn();
  if (!t) return;
  const sub = `DA,FORGET,S${s},${type}`;
  if (n === +t.wcbNum) { _wdpMeshCommand(sub); return; }
  const targetFc  = _liveFuncChar(_slotForWcbNumber(n));
  const sessionId = Math.floor(Math.random() * 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
  sendMgmtReliable(t.conn, `${t.fc}MGMT,FRAG,${n},${sessionId},0,1,${targetFc}WDP,${sub}`, t.slot)
    .catch(() => {})
    .finally(() => setTimeout(wdpMeshRefresh, 1500));
}

// ?WDP,POLL — ask every board to advertise now, then re-pull. Solicited replies are
// jittered up to ~600 ms, so wait a beat longer than _wdpMeshCommand's 300 ms before
// refreshing so the freshly-heard boards are already in the table.
async function wdpPollMesh() {
  const t = _wdpMeshConn();
  if (!t) return;
  try { await t.conn.send(`${t.fc}WDP,POLL\r`); } catch (_) {}
  setTimeout(wdpMeshRefresh, 900);
}

// ── Automatic mesh discovery ────────────────────────────────────────────────
// Polls the connected board's WDP neighbor table on a timer (no Refresh click),
// keeps the mesh panel live (so CLIENT devices show status + capabilities on
// their own, read-only), and auto-adds any real WCB it hasn't seen to the config
// grid — connecting it via the relay and pulling its config, the same tested
// path as a manual "remote connect". Client devices never get a config section.
// Skips while an OTA owns the relay link. Reuses the WDP dump the panel already
// parses, so no new board-side traffic beyond one ?WDP,DUMP per interval.
let _meshDiscoverBusy = false;

// ── WCB_Client cards ────────────────────────────────────────────────────────
// A client (e.g. NaviCore) has no remote management — the Wizard can only observe
// it. So instead of a full config section we reuse the slot's lightweight "client"
// view (the b{N}-client-pane / slot-type='client' path) and fill it with the live
// status + advertised capabilities parsed from the WDP dump. Idempotent: called
// every discovery sweep to refresh; never auto-pulls or configures anything.
function upsertClientCard(nd) {
  const n = nd.n;
  if (!(n >= 1 && n <= WCB_MAX)) return;
  // Feed the RC-Controllers "Open" launcher from WDP discovery (robust ~180s roster,
  // polled every 12s) so it doesn't depend on the rc_hb telemetry relay being
  // subscribed. Any mesh device advertising the 'rc' capability is an RC controller.
  if (nd.live && /(^|\s)rc(\.|\s|$)/i.test(nd.capTags || '')) {   // case-insensitive + dotted-namespace tolerant (rc, RC, rc.tx) but still boundary-anchored (not arc/src)
    _rcWdpMap.set(n, { id: n, name: nd.alias || ('RC #' + n), fw: nd.fw || '', lastSeenAt: Date.now() });
    _renderRcDevices();
  }
  if (boardConnections[n]?.isConnected?.()) return;   // a live USB-connected WCB owns this slot
  addDiscoveredBoards([n]);                            // ensure the section exists (idempotent)
  const cfg = boardConfigs[n];
  if (!cfg) return;                                    // section not built yet — next sweep catches it
  if (cfg.type !== 'client') {                         // flip to the lightweight client view
    cfg.type = 'client';
    updateSlotTypeUI(n);
  }
  // Seed the Wizard-only friendly name from the advert if the user hasn't typed one.
  if (nd.alias && !cfg.clientAlias) {
    cfg.clientAlias = nd.alias.slice(0, 24);
    const aliasEl = document.getElementById(`b${n}-client-alias`);
    if (aliasEl && !aliasEl.value) aliasEl.value = cfg.clientAlias;
    updateBoardAliasUI(n);
  }
  _meshClients.set(n, nd);
  renderClientStatus(n, nd, nd.live);   // honor the dump's SEEN flag — a stale row is NOT "Online"
}

// Render the live status/capabilities block inside a client card. `online`
// reflects whether we heard the client on the most recent sweep.
function renderClientStatus(n, nd, online) {
  const host = document.getElementById(`b${n}-client-status`);
  if (!host) return;
  const kind    = _wdpKind(nd);                        // 'Controller' | 'Client'
  const capList = (nd.capTags || '').trim() ? nd.capTags.trim().split(/\s+/) : [];
  const seen    = (nd.age != null) ? ` <span class="cs-sub">· heard ${nd.age}s ago</span>` : '';
  const caps    = capList.length
    ? capList.map(c => `<span class="cs-cap">${_wdpEsc(c)}</span>`).join(' ')
    : '<span class="cs-sub">none advertised</span>';
  host.innerHTML =
    `<div class="cs-row"><span class="cs-k">Status</span><span class="cs-v">` +
      `<span class="cs-dot ${online ? 'on' : 'off'}"></span>${online ? 'Online' : 'Offline'}${online ? seen : ''}</span></div>` +
    `<div class="cs-row"><span class="cs-k">Type</span><span class="cs-v">${_wdpEsc(kind)}` +
      `${nd.ctrl ? ` <span class="cs-sub">&rarr; controller ${nd.ctrl}</span>` : ''}</span></div>` +
    `<div class="cs-row"><span class="cs-k">Firmware</span><span class="cs-v">${_wdpEsc(nd.fw || '—')}` +
      `${nd.hwRev ? ` <span class="cs-sub">(${_wdpEsc(nd.hwRev)})</span>` : ''}</span></div>` +
    `<div class="cs-row"><span class="cs-k">Capabilities</span><span class="cs-v">${caps}</span></div>`;
}

// A previously-seen client wasn't in this sweep's dump — show it offline but keep
// the card (last-known identity/caps) so it doesn't silently disappear.
function markClientOffline(n) {
  const nd = _meshClients.get(n);
  if (nd) renderClientStatus(n, nd, false);
}

// A TEMPORARY (ephemeral) client that dropped out of the dump should VANISH, not linger as
// an Offline tombstone — it was only ever a transient session (e.g. a mgmt relay). Mirrors
// the relay-card removal path (drop from _meshBoards so reconcile won't re-add the section).
function removeClientCard(n) {
  if (boardConnections[n]?.isConnected?.()) return;   // never yank a live board
  _meshClients.delete(n);
  _meshBoards.delete(n);
  delete boardConnections[n];
  // Keep boardConfigs[n]: if this ephemeral peer returns, addBoardSection preserves the
  // existing config so a user-typed client alias isn't lost. The section is what vanishes.
  document.getElementById(`section-board-${n}`)?.remove();
  reconcileBoardGrid();
}

async function meshAutoDiscoverTick() {
  if (_meshDiscoverBusy) return;
  if (_statsFetchBusy) return;   // don't inject ?WDP,DUMP into an in-flight ETM/stats capture
  // ...nor into an in-flight config push. The board answers ?WDP,DUMP on the same stream the
  // push is reading acknowledgements from, so a dump line can satisfy a pending read and fake
  // an ACK for a config command that was actually dropped.
  if (_pushingBoards.size > 0) return;
  if (Object.keys(_boardFlashing).length > 0) return;   // nor into a flash/erase
  if (typeof _otaInProgress !== 'undefined' && _otaInProgress.size > 0) return;  // don't fight an OTA
  const t = _wdpMeshConn();
  if (!t) return;
  _meshDiscoverBusy = true;
  try {
    const raw    = await t.conn.sendAndCollect(`${t.fc}WDP,DUMP`, 4000, '[WDP:END');
    const parsed = parseWdpDump(raw);
    _noteMeshDump(parsed.nodes);   // capability tags and presence by number (_relayLongChunks, _renumberTaken)
    if (!parsed.nodes || !parsed.nodes.length) return;
    renderWdpMesh(parsed.nodes, t.wcbNum, parsed.cfg, parsed.chanSeen);   // keep the panel live (covers clients)
    // Feed EVERY relay card from this sweep — any connected board's dump shows the whole mesh,
    // so the relay card stays live even when the mesh is queried through a non-relay board.
    for (const rs of _relaySlots) { _relayNodes[rs] = parsed.nodes; renderRelayCard(rs); }

    const seenClients = new Set();
    for (const nd of parsed.nodes) {
      const n = nd.n;
      // Skip the querying board's own self-row, and any management relay's node — a relay has
      // its own dedicated card, so it must NOT be surfaced as a numbered mesh board (that was
      // the duplicate "WCB 19"). NB: match relays by NUMBER (_relaySlots is keyed by wcbNumber).
      if (n === t.wcbNum || _relaySlots.has(n)) continue;
      // The row a board renumbered through a relay left under its old number (every board keeps it, stale): the
      // board itself is shown under its new number, so this is no board (_moveRemoteBoardToNumber).
      if (_rowLeftByRenumber(nd)) continue;
      if (nd.client) {
        seenClients.add(n);
        upsertClientCard(nd);                              // clients get a lightweight status/capabilities card
        continue;
      }
      if (boardConnections[n]?.isConnected?.()) continue;            // already connected directly
      // Detection just SURFACES the board — create its section and stop. We do NOT
      // auto-connect or auto-pull anymore: the user pulls when ready via the card's
      // Connect button (which arms the relay + pulls). Auto-pulling on every newly
      // heard peer fought live traffic and surprised the user; enabling the card is
      // enough.
      addDiscoveredBoards([n]);                             // idempotent: keep the section
      // Seed the tab's friendly name from the WDP advert so a discovered-but-not-yet-connected
      // WCB shows "(Dome)" straight away instead of a bare "WCB N" — the same courtesy clients
      // get in upsertClientCard. Only when the user hasn't typed an alias (a later config pull
      // overwrites with the authoritative one, and this never clobbers a user edit / live board).
      const dcfg = boardConfigs[n];
      if (dcfg && nd.alias && !(dcfg.alias || '').trim()) {
        dcfg.alias = nd.alias.slice(0, 24);
        const dAliasEl = document.getElementById(`b${n}-alias`);
        if (dAliasEl && !dAliasEl.value) dAliasEl.value = dcfg.alias;
        updateBoardAliasUI(n);                             // refresh the tab label now
      }
    }
    // A client we've shown before but didn't hear this sweep: a TEMPORARY peer VANISHES
    // (its ephemeral session ended — e.g. a mgmt relay evicted after its TTL); any other
    // client tombstones as Offline (keep last-known identity so it doesn't silently vanish).
    // Snapshot the keys — removeClientCard mutates _meshClients during the loop.
    for (const id of [..._meshClients.keys()])
      if (!seenClients.has(id)) {
        const prev = _meshClients.get(id);
        // A temporary peer OUTSIDE the WCBQ floor vanishes; a floor slot (1..floor) always
        // renders, so tombstone it Offline instead of fighting reconcileBoardGrid re-adding it.
        if (prev && prev.peer === 4 && id > _boardFloor) removeClientCard(id);
        else                                             markClientOffline(id);
      }
  } catch (_) { /* transient — the next tick retries the DUMP, not the pull */ }
  finally { _meshDiscoverBusy = false; }
}

// Poll every 12 s while a board is connected; first sweep a few seconds after load.
setInterval(meshAutoDiscoverTick, 12000);
setTimeout(meshAutoDiscoverTick, 4000);

// ── RC-telemetry relay: ON-DEMAND, not always-on ────────────────────────────
// We deliberately do NOT auto-subscribe the firmware's RC-JSON relay. It's
// opened only by an actual ;w bridge command (Via-WCB mode) and expires ~20 s
// after the last one, so a board that isn't being actively driven never streams
// rc_hb/rc_trig/rc_mode to USB — the terminal stays quiet by default. The RC
// Controllers panel therefore populates while you're bridging and goes stale
// otherwise; if we ever want always-on monitoring it should be an explicit,
// user-toggled opt-in, not a silent background keep-alive.

// "Edit Config Tool URL" link handler — small prompt to override the
// default path.  Stored in localStorage so it survives reloads.
document.addEventListener('click', (ev) => {
  const t = ev.target;
  if (!t || t.id !== 'rc-tool-url-edit') return;
  ev.preventDefault();
  const current = _rcToolUrl();
  const next    = prompt(
    'URL to your NaviCore config tool.\n' +
    'Default (hosted):\n' + RC_TOOL_URL_DEFAULT,
    current
  );
  if (next === null) return;   // cancelled
  try {
    if (next === '' || next === RC_TOOL_URL_DEFAULT) {
      localStorage.removeItem(RC_TOOL_URL_KEY);
    } else {
      localStorage.setItem(RC_TOOL_URL_KEY, next.trim());
    }
  } catch (_) {}
  _renderRcDevices();
});
