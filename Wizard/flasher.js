// ════════════════════════════════════════════════════════════════
//  WCB Firmware Flasher
//
//  Uses esptool-js (Espressif's official browser flash library)
//  to flash ESP32 / ESP32-S3 firmware over WebSerial.
//
//  Dependencies loaded dynamically from CDN:
//    - CryptoJS  (MD5 verification required by esptool-js)
//    - esptool-js
// ════════════════════════════════════════════════════════════════

// Flash-tool dependencies are VENDORED locally (Wizard/vendor/) — no external
// CDN at runtime, so flashing works offline and can't break from a CDN outage.
// esptool-js is the project's self-contained ESM bundle (pako + every chip's
// target ROM inlined, zero dynamic import()s). This replaced a CDN load that
// broke when jsDelivr's "+esm" started returning an infinite redirect loop for
// esptool-js's per-chip target modules ("Failed to fetch dynamically imported
// module" at "Connecting to bootloader…"). Paths are relative to the Wizard
// page so they resolve under the GitHub Pages subpath too. See vendor/README.md.
// Resolve vendored deps relative to THIS script's own URL (flasher.js always
// ships alongside vendor/), not the document base. A page whose base URL isn't
// the Wizard dir — a directory-listing root, a redirect, an odd host path —
// would otherwise make these 404 ("Could not load esptool-js / CryptoJS").
// Falls back to the document-relative path if currentScript is unavailable.
const _VENDOR_BASE = (() => {
  try {
    const u = document.currentScript && document.currentScript.src;
    if (u) return new URL('vendor/', u).href;
  } catch (_) {}
  return './vendor/';
})();
const ESPTOOL_SRC  = _VENDOR_BASE + 'esptool-js/esptool-js-0.4.7.bundle.js';
const CRYPTOJS_SRC = _VENDOR_BASE + 'crypto-js/crypto-js-4.2.0.min.js';

// ─── Firmware source config ───────────────────────────────────────
// Binaries live in Code/bin/ on GitHub with versioned names like:
//   WCB_6.0_271328RFEB2026_multi_maestro_ESP32.bin
//   WCB_6.0_271328RFEB2026_multi_maestro_ESP32S3.bin
// The suffix (_ESP32.bin / _ESP32S3.bin) is stable; the prefix changes each build.
// We use the GitHub Contents API to find the right file, then fetch it.
// The branch is resolved at fetch time by getFirmwareBranch(), which derives it
// from the URL the Wizard is served from (/dev/<branch>/Wizard → that branch;
// /Wizard, localhost, file:// → 'main').
const GITHUB_OWNER  = 'greghulette';
const GITHUB_REPO   = 'Wireless_Communication_Board-WCB';
const GITHUB_BRANCH_DEFAULT = 'main';
const GITHUB_BIN_PATH = 'Code/bin';

// Which branch's binaries the flasher pulls. The URL is the source of truth:
// the deploy publishes branch previews to gh-pages:/dev/<branch>/Wizard (see
// .github/workflows/pages-deploy.yml), so a Wizard served from there pulls THAT
// branch's firmware, while production at /Wizard (and localhost / file://) pulls
// 'main' (released). Never default to anything but 'main' — the public tool must
// always pull released firmware.
//
// Whitelist what counts as a valid branch name: alphanumerics, '.', '_',
// '-', '/'. This is the safe subset of Git ref names AND keeps the value
// from being able to inject URL operators (?, &, #, =, /../) into the
// GitHub Contents API request when interpolated. Anything outside it is
// dropped silently and the default is used instead.
const FW_BRANCH_RE = /^[A-Za-z0-9._/-]+$/;
function isValidFwBranch(b) {
  return typeof b === 'string' && b.length > 0 && b.length <= 100 && FW_BRANCH_RE.test(b);
}
function getFirmwareBranch() {
  // URL wins: a /dev/<branch>/Wizard preview always flashes its own branch.
  // <branch> is the exact git ref name (slashes preserved, e.g. feature/x),
  // which is also what the GitHub Contents API ?ref= expects.
  try {
    const m = location.pathname.match(/\/dev\/(.+)\/Wizard(?:\/|$)/);
    if (m && isValidFwBranch(m[1])) return m[1];
  } catch (_) { /* no location (non-browser) — fall through */ }
  // Escape hatch (no UI): from prod/localhost you can force a branch by setting
  // localStorage 'wcb_fw_branch' in the console; remove it to go back to 'main'.
  // Ignored on a /dev/ preview URL above, so previews stay true to their path.
  try {
    const b = (localStorage.getItem('wcb_fw_branch') || '').trim();
    if (isValidFwBranch(b)) return b;
  } catch (_) { /* localStorage unavailable — fall through */ }
  return GITHUB_BRANCH_DEFAULT;
}

// ─── Script loader ────────────────────────────────────────────────
function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
    const s    = document.createElement('script');
    s.src      = src;
    s.onload   = resolve;
    s.onerror  = () => reject(new Error(`Failed to load CDN script: ${src}`));
    document.head.appendChild(s);
  });
}

// ─── BEGIN gh-explain: why a firmware download from GitHub failed ──────
// The SAME block is in the WCB Wizard (Wizard/flasher.js) and the NaviCore config
// tool (config_tool/flasher.js). Keep the two byte-identical: the WCB repo's
// nctool.fw_gh_explain_same_code test compares them.
//
// The firmware comes from GitHub (the file list from api.github.com, the bytes from
// raw.githubusercontent.com). When GitHub is down, throttled or out of reach, a flash
// fails for a reason nobody at the bench can fix, and "HTTP 503" does not say so.
// ghExplain(err) turns such a failure into one sentence that says whose problem it
// is. It runs only AFTER a failure: a download that works makes no extra request.
//   1. no internet  navigator.onLine is false, or neither GitHub nor its status page answers
//   2. rate limit   403/429 with x-ratelimit-remaining: 0, or GitHub's rate-limit message
//   3. GitHub down  githubstatus.com reports Git Operations, API Requests or Pages as not operational
//   4. GitHub error a 5xx (or no answer) while the status page says all is well
//   5. not found    a 404 is ours, not GitHub's (the branch has no such image):
//                   ghExplain returns null and the caller keeps its own message
// Under Intellex the page's GitHub calls are answered by the host (/_api/gh/*), which
// works out why on its side and sends the sentence as `explain`; that is used as it is.
const GH_STATUS_URL        = 'https://www.githubstatus.com/api/v2/components.json';
const GH_STATUS_TIMEOUT_MS = 4000;    // the status page answers in well under a second
const GH_STATUS_CACHE_MS   = 60000;   // one look a minute, however many downloads fail
const GH_STATUS_PARTS      = ['Git Operations', 'API Requests', 'Pages'];
let _ghStatusCache = null;            // { at, trouble }: the last answer the status page gave

// The error to throw for a GitHub reply that was not ok. `message` is the technical
// detail (it stays in the log); `.gh` is what ghExplain() reads.
async function ghHttpError(resp, message) {
  const e = new Error(message);
  const hdr = (k) => { try { return resp.headers.get(k); } catch (_) { return null; } };
  let body = '';
  try { body = (await resp.clone().text()).slice(0, 4000); } catch (_) { /* unreadable body */ }
  let hostExplain = '';
  try {
    // Only a same-origin reply can carry an explanation: that is the Intellex host.
    if (new URL(resp.url, location.href).origin === location.origin) {
      const j = JSON.parse(body);
      if (j && typeof j.explain === 'string') hostExplain = j.explain.trim();
    }
  } catch (_) { /* not JSON, or no location */ }
  const reset = parseInt(hdr('x-ratelimit-reset') || '', 10);
  const after = parseInt(hdr('retry-after') || '', 10);
  e.gh = {
    status: resp.status,
    timeout: false,
    rateLimited: (resp.status === 403 || resp.status === 429)
                 && (hdr('x-ratelimit-remaining') === '0' || /rate limit/i.test(body)),
    resetAt: reset > 0 ? reset * 1000 : (after >= 0 ? Date.now() + after * 1000 : 0),
    hostExplain,
  };
  return e;
}

// fetch() for a GitHub URL: a request that gets no answer at all throws an error
// ghExplain() can read. A reply that is not ok is returned; the caller words it.
async function ghFetch(url, what, init) {
  try {
    return await fetch(url, init);
  } catch (err) {
    const e = new Error(`no answer from GitHub for ${what}: ${(err && err.message) || err}`);
    const name = err && err.name;
    e.gh = { status: 0, timeout: name === 'TimeoutError' || name === 'AbortError',
             rateLimited: false, resetAt: 0, hostExplain: '' };
    throw e;
  }
}

// The download-related parts githubstatus.com reports as not operational, worded:
// [] when all of them are fine, null when the status page could not be read.
async function ghStatusTrouble() {
  if (_ghStatusCache && Date.now() - _ghStatusCache.at < GH_STATUS_CACHE_MS) return _ghStatusCache.trouble;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), GH_STATUS_TIMEOUT_MS);
  try {
    const r = await fetch(GH_STATUS_URL, { cache: 'no-store', signal: ctl.signal });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j || !Array.isArray(j.components)) return null;
    const want = GH_STATUS_PARTS.map((s) => s.toLowerCase());
    const trouble = j.components
      .filter((c) => c && typeof c.name === 'string' && want.includes(c.name.trim().toLowerCase())
                     && typeof c.status === 'string' && c.status !== 'operational')
      .map((c) => `${c.name.trim()}: ${c.status.replace(/_/g, ' ')}`);
    _ghStatusCache = { at: Date.now(), trouble };
    return trouble;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const GH_MSG_OFFLINE = "Can't reach the internet - check this computer's connection.";
function ghMsgRateLimit(resetAt) {
  const when = resetAt > 0
    ? `It resets at ${new Date(resetAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`
    : 'It resets within the hour.';
  return "GitHub's download limit for this network is used up (60 requests an hour without signing in). "
    + `${when} This is GitHub's limit, not a fault in the WCB tools.`;
}
function ghMsgTrouble(trouble) {
  return `GitHub is having problems right now (${trouble.join('; ')}). The firmware download depends on GitHub, `
    + "so this isn't something on your side or in the WCB tools - try again once GitHub recovers. "
    + 'Live status: githubstatus.com';
}
function ghMsgServer(code) {
  return `GitHub's servers answered with an error (${code}). That's usually a short-lived problem on GitHub's side `
    + '- try again in a few minutes. If it keeps happening, check githubstatus.com.';
}

// One sentence for the user about a failed GitHub fetch, or null when the failure is
// not GitHub's (a 404, a file missing from the list, anything not from ghFetch /
// ghHttpError): the caller then keeps its own message.
async function ghExplain(err) {
  const g = err && err.gh;
  if (!g) return null;
  if (g.hostExplain) return g.hostExplain;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return GH_MSG_OFFLINE;
  if (g.status === 404) return null;
  if (g.rateLimited) return ghMsgRateLimit(g.resetAt);
  const trouble = await ghStatusTrouble();
  if (trouble && trouble.length) return ghMsgTrouble(trouble);
  if (!g.status) return trouble ? ghMsgServer(g.timeout ? 'timeout' : 'no response') : GH_MSG_OFFLINE;
  return ghMsgServer(g.status);
}
// ─── END gh-explain ─────────────────────────────────────────────────────

// ─── Binary fetching ──────────────────────────────────────────────
// Fetches bootloader(s), partition table, and app from GitHub Contents API.
// Returns { images, boot, hasBootPart }:
//   images — [{ buf, address }, ...]: partition (0x8000, when available) and
//            app (0x10000). The bootloader is intentionally NOT in this list —
//            it is selected at flash time, AFTER the real chip and flash size
//            have been detected (see flashFirmware Step 3a).
//   boot   — bootloader candidate buffers:
//              ESP32   → { single: buf|null }                  flashed at 0x1000
//              ESP32S3 → { '8MB': buf|null, '16MB': buf|null } flashed at 0x0
//            The S3 bootloader header declares the flash size; writing the
//            wrong-size variant silently corrupts NVS, so BOTH sizes are
//            fetched here and the matching one is chosen after detection.
//            Legacy builds publish only `_ESP32S3_boot.bin`, which IS the
//            16 MB build — used as the 16MB fallback when the sized name
//            is missing.
//
// Flash map (NVS at 0x9000 is intentionally NOT written):
//   ESP32:   boot→0x1000  part→0x8000  app→0x10000
//   ESP32S3: boot→0x0     part→0x8000  app→0x10000
async function getBinaryData(binaryType, onLog) {
  const GITHUB_BRANCH = getFirmwareBranch();
  const apiUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/contents/${GITHUB_BIN_PATH}?ref=${GITHUB_BRANCH}`;

  try {
    if (GITHUB_BRANCH !== GITHUB_BRANCH_DEFAULT)
      onLog(`⚠ Firmware source branch: ${GITHUB_BRANCH} (NOT released 'main')`);
    onLog(`Scanning ${GITHUB_BIN_PATH}/ on GitHub (${GITHUB_BRANCH})…`);
    const listResp = await ghFetch(apiUrl, 'the firmware list');
    if (!listResp.ok) throw await ghHttpError(listResp, `GitHub API: HTTP ${listResp.status}`);
    const files = await listResp.json();

    const listed = (suffix) => files.some(f => f.type === 'file' && f.name.endsWith(suffix));

    // Find a file by suffix and fetch its binary content
    async function fetchBySuffix(suffix) {
      const match = files.find(f => f.type === 'file' && f.name.endsWith(suffix));
      if (!match) throw new Error(`No file ending with "${suffix}" found in ${GITHUB_BIN_PATH}/`);
      onLog(`Found: ${match.name}`);
      const r = await ghFetch(match.download_url, match.name);
      if (!r.ok) throw await ghHttpError(r, `HTTP ${r.status} fetching ${match.name}`);
      const buf = await r.arrayBuffer();
      if (buf.byteLength === 0) throw new Error(`${match.name} is empty`);
      return buf;
    }

    // Fetch app (required) + bootloader and partitions (optional — may not exist yet
    // on first build after adding multi-file support)
    const appBuf = await fetchBySuffix(`_${binaryType}.bin`);
    const images = [{ buf: appBuf, address: 0x10000 }];
    const boot   = binaryType === 'ESP32S3'
      ? { '8MB': null, '16MB': null }
      : { single: null };

    // The 8 MB flash set (Code/bin/build.sh): a partition table whose rows 0-5 are min_spiffs's plus "wcbfs", a 4 MB
    // LittleFS above 0x400000 that the sequence store moves into (120 KB of sequences instead of 32), and for the
    // classic ESP32 a bootloader declaring 8 MB - the bootloader refuses a table with a row past the flash its own
    // header declares. Chosen only after the flash size is measured (flashFirmware, Step 3a).
    const big = { part: null, boot: null };
    let hasBootPart = true;
    try {
      const partBuf = await fetchBySuffix(`_${binaryType}_part.bin`);
      if (binaryType === 'ESP32S3') {
        // 16 MB: prefer the sized name; the legacy unsized bin IS the 16 MB
        // build (kept published for back-compat).
        try {
          boot['16MB'] = await fetchBySuffix(`_${binaryType}_boot_16MB.bin`);
        } catch (_) {
          boot['16MB'] = await fetchBySuffix(`_${binaryType}_boot.bin`);
        }
        // 8 MB: sized name only. Missing is non-fatal here — the flash-time
        // guard refuses to write the bootloader on an 8 MB board without it.
        try {
          boot['8MB'] = await fetchBySuffix(`_${binaryType}_boot_8MB.bin`);
        } catch (e8) {
          onLog(`⚠️ No 8 MB ESP32-S3 bootloader available (${e8.message}) — 8 MB boards cannot receive a bootloader this run`);
        }
      } else {
        boot.single = await fetchBySuffix(`_${binaryType}_boot.bin`);
      }
      // The 8 MB set is optional - a build from before it lists none, and every board then keeps min_spiffs - but a
      // file the listing NAMES must arrive, like the ones above. Taken as absent, a failed fetch put a board already on
      // the 8 MB table back on min_spiffs: Update FW compared its table with min_spiffs, saw a mismatch and wrote the
      // full set, leaving its sequences on wcbfs, which that table does not name. So a failure here drops this run to
      // app-only with the rest, and the table is left as it is.
      if (listed(`_${binaryType}_part_8MB.bin`)) {
        big.part = await fetchBySuffix(`_${binaryType}_part_8MB.bin`);
        if (binaryType !== 'ESP32S3') big.boot = await fetchBySuffix(`_${binaryType}_boot_8MB.bin`);
      } else {
        onLog('No 8 MB partition table in this build - every board keeps the 4 MB layout');
      }
      images.unshift({ buf: partBuf, address: 0x8000 });
    } catch (e) {
      // The _boot.bin/_part.bin files DO exist on GitHub — landing here means
      // a transient fetch failure (rate limit, network). Without the partition
      // image we cannot run the partition-table migration check, so make this
      // loud instead of pretending it's expected. Nothing fetched before the
      // failure is used: no bootloader, no table, app only.
      hasBootPart = false;
      big.part = big.boot = null;
      for (const k of Object.keys(boot)) boot[k] = null;
      onLog(`⚠️ Could not fetch bootloader/partition files (${e.message}) — flashing app only;`);
      onLog('   the partition-table migration check was SKIPPED this run. If this persists,');
      onLog('   wait a minute (GitHub rate limit) and try again.');
      showToast(`⚠️ Could not fetch bootloader/partition files (${e.message}) — flashing app only; partition-table migration check SKIPPED this run`, 'warning', 10000);
    }

    const bootKB = Object.values(boot).reduce((s, b) => s + (b ? b.byteLength : 0), 0);
    const totalKB = Math.round((images.reduce((s, i) => s + i.buf.byteLength, 0) + bootKB) / 1024);
    onLog(`Loaded ${totalKB} KB (${hasBootPart ? 'boot + partitions + app' : 'app only'})`);
    return { images, boot, hasBootPart, big };

  } catch (e) {
    onLog(`GitHub fetch failed: ${e.message}`);   // the technical detail, always
    // GitHub down, throttled or out of reach: say whose problem it is, in one
    // sentence. The caller shows it once (boardGo's "Flash failed: …", the OTA
    // toasts), so no toast here as well.
    const why = await ghExplain(e);
    if (why) {
      onLog(`✕ ${why}`);
      const err = new Error(why);
      err.gh = e.gh;
      throw err;
    }
    showToast(`Could not fetch firmware from GitHub: ${e.message}`, 'error');
    throw new Error(`GitHub fetch failed: ${e.message}`);
  }
}

// File picker fallback — only used if GitHub fetch fails
function pickBinaryFile() {
  return new Promise((resolve, reject) => {
    const input   = document.createElement('input');
    input.type    = 'file';
    input.accept  = '.bin';

    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) { reject(new Error('No file selected')); return; }
      try {
        const buf = await file.arrayBuffer();
        if (buf.byteLength === 0) {
          reject(new Error(`"${file.name}" is empty`));
        } else {
          resolve(buf);
        }
      } catch (e) {
        reject(e);
      }
    });

    // Modern Chrome (113+) fires a 'cancel' event when the picker is dismissed
    input.addEventListener('cancel', () => reject(new Error('No file selected')));

    document.body.appendChild(input);
    input.click();
    document.body.removeChild(input);
  });
}

// ─── Buffer helpers ───────────────────────────────────────────────
// esptool-js requires flash data as a Latin1 string, not a Uint8Array
function bufToLatin1(buf) {
  const u8 = new Uint8Array(buf);
  let s = '';
  // Process in chunks to avoid call stack overflow on large binaries
  const CHUNK = 65536;
  for (let i = 0; i < u8.length; i += CHUNK) {
    s += String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK));
  }
  return s;
}

// ─── Partition-table comparison ──────────────────────────────────
// Compares the on-board partition table at 0x8000 against the new partition
// image we're about to flash. Returns:
//   'match'      — tables identical, app-only flash is safe
//   'mismatch'   — partition scheme changed (e.g. default → min_spiffs);
//                  a full bootloader+partitions+app flash is required
//   'unreadable' — flash read unavailable/failed; caller decides how to react
//                  (auto-detect mode forces a safe full flash; update mode
//                  stays conservative and keeps app-only)
async function comparePartitionTable(loader, partImg) {
  try {
    const readFlashFn = loader.readFlash ?? loader.read_flash;
    if (typeof readFlashFn !== 'function') return 'unreadable';
    const CMP_LEN = 0x200;  // covers all partition entries; before any MD5/padding
    const want = new Uint8Array(partImg.buf, 0, Math.min(CMP_LEN, partImg.buf.byteLength));
    const got0 = await readFlashFn.call(loader, 0x8000, want.length);
    const got  = got0 instanceof Uint8Array ? got0 : new Uint8Array(got0.buffer ?? got0);
    let same = got.length >= want.length;
    for (let i = 0; same && i < want.length; i++) if (got[i] !== want[i]) same = false;
    return same ? 'match' : 'mismatch';
  } catch (_) {
    return 'unreadable';
  }
}

// The flash size the bootloader on the board declares, in MB: its image header's byte 3, high nibble (0 = 1 MB, 1 = 2,
// 2 = 4, 3 = 8, 4 = 16, ... 7 = 128). null when it cannot be read or is no image (magic 0xE9).
async function readBootloaderFlashMB(loader, bootAddr) {
  try {
    const readFlashFn = loader.readFlash ?? loader.read_flash;
    if (typeof readFlashFn !== 'function') return null;
    const got0 = await readFlashFn.call(loader, bootAddr, 4);
    const got  = got0 instanceof Uint8Array ? got0 : new Uint8Array(got0.buffer ?? got0);
    if (got.length < 4 || got[0] !== 0xE9) return null;
    const code = got[3] >> 4;
    return code <= 7 ? 1 << code : null;
  } catch (_) {
    return null;
  }
}

// ─── Flash-size detection ────────────────────────────────────────
// Asks the connected chip for its real SPI flash size. esptool-js 0.4.7
// exposes ESPLoader.getFlashSize() (returns KB, mapped from the SPI flash ID
// via DETECTED_FLASH_SIZES_NUM); readFlashId() is the lower-level fallback —
// bits 16-23 of the flash ID are log2(size in bytes). Returns the size in
// whole MB (e.g. 8 or 16), or null if it cannot be determined — callers must
// treat null as "do NOT write the bootloader" (its header declares the flash
// size; a mismatch silently corrupts NVS).
async function detectFlashSizeMB(loader) {
  try {
    const getFlashSizeFn = loader.getFlashSize ?? loader.get_flash_size;
    if (typeof getFlashSizeFn === 'function') {
      const kb = await getFlashSizeFn.call(loader);
      if (Number.isFinite(kb) && kb > 0) return kb / 1024;
    }
  } catch (_) { /* fall through to raw flash-ID read */ }
  try {
    const readFlashIdFn = loader.readFlashId ?? loader.read_flash_id ?? loader.flashId ?? loader.flash_id;
    if (typeof readFlashIdFn === 'function') {
      const flashId = await readFlashIdFn.call(loader);
      const szId = (flashId >> 16) & 0xFF;
      if (szId >= 0x12 && szId <= 0x19) return (1 << szId) / (1024 * 1024);
    }
  } catch (_) { /* undetectable */ }
  return null;
}

// ─── Entering the ROM bootloader ──────────────────────────────────
// esptool resets the chip into its ROM loader through the USB bridge's DTR and RTS lines and two
// transistors: RTS alone pulls EN low, DTR alone pulls GPIO0 low, both or neither release both.
// So leaving reset with GPIO0 low takes two line changes, and between them EN is already rising
// with GPIO0 still high. A WCB 2.4's EN (10 kΩ / 0.1 µF) crosses its threshold ~1.2 ms after the
// first change, so the PC must make both inside that: on the bench PC (Windows 11, CP210x driver
// 11.1) ~1 ms passed every time and 0.5 ms more failed every time (2026-10-20), and a user's PC on
// a hub never made it. No order of the two changes avoids the race. When the automatic reset
// fails, the Wizard holds GPIO0 low (DTR alone) and asks for a RESET tap, which leaves reset with
// GPIO0 already low whatever the PC's timing: 10 of 10 taps reached the ROM loader on the bench.
const AUTO_RESET_ATTEMPTS = 2;      // esptool's connect() makes 7: ~50 s of failing on a slow PC
let BOOTLOADER_ASSIST_MS = 60000;   // how long a RESET tap is waited for; a spec shortens it

// esptool's "never synced" error, as opposed to a port that would not open or a step after sync.
const isNoSync = (e) => /Failed to connect with the device/i.test(e?.message ?? String(e));

// What to tell the user when the board never reached bootloader mode, even with the RESET tap.
// A WCB 2.4 has one button, S1, and it is RESET (PCB/V2.4), so "hold BOOT" is advice its owner
// cannot follow. The other revisions ride a module with its own buttons (S3-DevKitC-1 on 3.x has
// BOOT; 1.0's T7 and 2.1/2.3 are not in this repo).
function bootloaderAdvice(hwVersion) {
  const retry = 'Try again, and tap the board\'s RESET button when the Wizard asks. If the board drops ' +
                'off USB when you tap it, try another cable, or a USB port on the computer itself (no hub).';
  if (String(hwVersion) === '24')
    return `${retry} A WCB 2.4 has no BOOT button: RESET is its only button. OTA (⬆ OTA) needs no bootloader mode at all.`;
  return `${retry} On a board with a BOOT button, holding BOOT while you tap RESET works too.`;
}

// Hold GPIO0 low and wait for the user's RESET tap, retrying main() with no reset of its own.
// The port stays open from the failed automatic attempt: opening it again toggles DTR/RTS, which
// can reset the chip back out of the ROM loader. So transport.connect() is a no-op while the port
// is open, and still opens it after changeBaud() has closed it.
async function enterBootloaderAssisted(loader, transport, { onLog, onStatus, quiet }) {
  const lost = () => transport.device?.readable === null;   // Web Serial: null once the port is closed or gone
  const dropped = 'the board dropped off USB - reconnect it and try again';
  if (lost()) throw new Error(dropped);
  await transport.setRTS(false);
  await transport.setDTR(true);            // GPIO0 low with EN released: a RESET tap boots the ROM loader
  const realConnect = transport.connect;
  transport.connect = async function (baud, opts) {
    if (this.device?.readable) { this.baudrate = baud; this.leftOver = new Uint8Array(0); return; }
    return realConnect.call(this, baud, opts);
  };
  const ask = 'Tap the RESET button on the board now - the Wizard is holding it ready for bootloader mode';
  onLog(`► ${ask}`);
  if (typeof showToast === 'function') showToast(ask, 'warning', 15000);
  const deadline = Date.now() + BOOTLOADER_ASSIST_MS;
  loader._wcbAttemptCap = 1;               // one attempt per main(), so a tap is answered within ~4 s
  quiet.on = true;
  try {
    for (;;) {
      onStatus(`Tap RESET on the board now… ${Math.max(0, Math.ceil((deadline - Date.now()) / 1000))} s`);
      try { return await loader.main('no_reset'); }
      catch (e) {
        if (!isNoSync(e)) throw e;
        if (lost()) throw new Error(dropped);
        if (Date.now() >= deadline) throw new Error('no RESET tap was seen');
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  } finally {
    quiet.on = false;
    loader._wcbAttemptCap = undefined;
    transport.connect = realConnect;
    try { await transport.setDTR(false); } catch (_) {}   // release GPIO0: the post-flash reset must boot the firmware
  }
}

// ─── Main flash function ──────────────────────────────────────────
//
// port       — WebSerial SerialPort, must be CLOSED before calling
// hwVersion  — numeric HW version (1, 21, 23, 24, 31, 32). Used only as a
//              pre-fetch hint for which firmware family to download — the
//              CONNECTED CHIP is authoritative (Step 3a re-fetches and logs
//              if the manual selection was wrong).
// callbacks  — { onProgress(written, total), onLog(msg), onStatus(msg) }
//
// Throws on error (caller is responsible for UI cleanup).
// appOnly  — if true, skip blank-board detection and always flash app at 0x10000 only
// eraseNvs — if true, prepend a blank (0xFF) image at the NVS partition address
//            (0x9000, 24 KB) so esptool erases+rewrites it, producing a factory-fresh NVS
async function flashFirmware(port, hwVersion, { onProgress, onLog, onStatus, appOnly = false, eraseNvs = false }) {

  // ── Step 1: Load vendored flash-tool dependencies ──────────────
  onStatus('Loading flash tool…');

  onLog('Loading CryptoJS…');
  try {
    await loadScript(CRYPTOJS_SRC);
  } catch (e) {
    throw new Error(`Could not load CryptoJS (vendor/crypto-js) — try a hard refresh.\n${e.message}`);
  }

  onLog('Loading esptool-js…');
  let ESPLoader, Transport;
  try {
    ({ ESPLoader, Transport } = await import(ESPTOOL_SRC));
  } catch (e) {
    throw new Error(`Could not load esptool-js (vendor/esptool-js) — try a hard refresh.\n${e.message}`);
  }
  onLog('Flash tool loaded');

  // ── Step 2: Pre-fetch firmware images ───────────────────────────
  // The hwVersion-derived type is only a pre-fetch GUESS so the download can
  // happen before the bootloader handshake. Step 3a detects the real chip
  // family and re-fetches if the manual selection was wrong.
  let binaryType = WCBParser.HW_VERSION_MAP[String(hwVersion)]?.binary ?? 'ESP32';
  if (hwVersion) onLog(`HW${hwVersion} → ${binaryType} binary (pre-fetch; chip auto-detection is authoritative)`);
  else           onLog(`No HW version selected — pre-fetching ${binaryType} binary (chip auto-detection is authoritative)`);
  onStatus(`Loading ${binaryType} firmware…`);

  let fw;  // { images, boot, hasBootPart } — see getBinaryData
  try {
    fw = await getBinaryData(binaryType, onLog);
  } catch (e) {
    throw new Error(e.message);   // 'No file selected' or fetch error
  }

  // ── Step 3: Connect to ESP bootloader ──────────────────────────
  onStatus('Connecting to bootloader…');
  onLog('Connecting to ESP bootloader…');
  onLog('► Resetting the board into bootloader mode — watch for sync attempts below');

  // Route esptool-js internal logs to the terminal so the user can see sync progress. While a
  // RESET tap is awaited, its per-sync dots and "Connecting..." would bury the request.
  const quiet = { on: false };
  const show = (msg) => {
    const m = msg?.trim();
    if (m && !(quiet.on && /^(\.+|_+|Connecting\.*)$/.test(m))) onLog(`[esptool] ${m}`);
  };
  const terminal = { clean: () => {}, writeLine: show, write: show };

  const transport = new Transport(port, false);
  const loader    = new ESPLoader({
    transport,
    // On Windows, the CP210x driver doesn't fully release the readable-stream
    // lock during the 115200→460800 baud-rate change, causing a mid-write
    // "ReadableStreamDefaultReader already locked" failure.  Keep 115200 on
    // Windows to skip the baud-rate-change step entirely (4× slower but
    // reliable).  Mac/Linux can still use 460800 for fast uploads.
    baudrate: (typeof _isWindows !== 'undefined' && _isWindows) ? 115200 : 460800,
    romBaudrate: 115200,
    enableTracing: false,
    terminal,
  });

  // Fewer automatic attempts than esptool's 7: where the reset race is lost it is lost every time,
  // and each attempt only delays the RESET-tap request. (The specs' fake esptool has no connect().)
  if (typeof loader.connect === 'function') {
    const connect = loader.connect.bind(loader);
    loader.connect = (mode, attempts = 7, detecting) =>
      connect(mode, Math.min(attempts, loader._wcbAttemptCap ?? AUTO_RESET_ATTEMPTS), detecting);
  }

  let chip;
  try {
    chip = await loader.main();
  } catch (e) {
    if (!isNoSync(e)) {
      try { await transport.disconnect(); } catch (_) {}
      throw new Error(`Bootloader connection failed: ${e.message}\n\n${bootloaderAdvice(hwVersion)}`);
    }
    onLog('The automatic reset did not reach bootloader mode');
    try {
      chip = await enterBootloaderAssisted(loader, transport, { onLog, onStatus, quiet });
      onLog('Bootloader mode entered after the RESET tap');
    } catch (e2) {
      try { await transport.disconnect(); } catch (_) {}
      throw new Error(`Bootloader connection failed: ${e2.message}\n\n${bootloaderAdvice(hwVersion)}`);
    }
  }
  onLog(`Chip identified: ${chip}`);

  // ── Step 3a: Detect chip family + flash size, select bootloader ──
  // The connected chip is the ground truth. If the user picked the wrong HW
  // version (e.g. selected 3.2 but plugged in a classic ESP32 board), flashing
  // the hwVersion-mapped binary would brick the board — detection overrides.
  // Strict allowlist: only the two families we ship firmware for. Variants
  // (S2, C3, C6, H2, P4, …) must NOT fall through to the classic ESP32 binary.
  let detectedType = null;
  const chipName = loader?.chip?.CHIP_NAME ?? String(chip ?? '');
  if (/ESP32[-_]?S3/i.test(chipName)) {
    detectedType = 'ESP32S3';
  } else if (/^ESP32\b/i.test(chipName) && !/-(S2|S3|C\d|H\d|P\d)/i.test(chipName)) {
    detectedType = 'ESP32';   // classic ESP32 only (e.g. ESP32-D0WD, ESP32-PICO)
  }

  if (detectedType && detectedType !== binaryType) {
    onLog(`⚠ Detected chip "${chipName}" does not match the selected HW version (${binaryType} firmware)`);
    onLog(`  → auto-detection overrides the manual selection: flashing ${detectedType} firmware instead`);
    showToast(`Detected ${detectedType === 'ESP32S3' ? 'an ESP32-S3' : 'a classic ESP32'} chip — flashing ${detectedType} firmware (overrides the selected HW version)`, 'warning', 10000);
    binaryType = detectedType;
    onStatus(`Loading ${binaryType} firmware…`);
    try {
      fw = await getBinaryData(binaryType, onLog);   // re-fetch the right family
    } catch (e) {
      // Release the serial port before bailing — matches the sibling error paths
      try { await transport.disconnect(); } catch (_) {}
      throw new Error(`Could not load the ${binaryType} firmware after chip detection: ${e.message}`);
    }
  } else if (!detectedType && /ESP32[-_]?(S2|C\d+|H\d+|P\d+)/i.test(chipName)) {
    // A RECOGNISED but unsupported ESP32 variant (S2/C2/C3/C5/C6/C61/H2/P4). Falling through to
    // the hwVersion-mapped binary would write ESP32 or S3 firmware onto silicon it was not built
    // for. The WCB ships no firmware for these, so refuse rather than guess — the fallback below
    // exists for an UNREADABLE chip id, not for a chip we can positively identify as wrong.
    const msg = `${chipName} is not a supported WCB chip — refusing to flash`;
    onLog(`✕ ${msg}`);
    onLog('  The WCB ships firmware for the classic ESP32 and the ESP32-S3 only.');
    showToast(msg, 'error', 12000);
    try { await transport.disconnect(); } catch (_) {}
    throw new Error(msg);
  } else if (!detectedType) {
    if (!hwVersion) {
      // binaryType is only the '?? ESP32' pre-fetch default — with no user
      // selection AND no recognizable chip, flashing would be a blind guess.
      const msg = 'Could not identify the chip and no hardware version selected — refusing to flash';
      onLog(`✕ ${msg} (chip reported: "${chipName}")`);
      showToast(msg, 'error', 12000);
      try { await transport.disconnect(); } catch (_) {}
      throw new Error(msg);
    }
    onLog(`Could not determine chip family from "${chipName}" — falling back to the HW version selection (${binaryType})`);
  } else {
    onLog(`Chip family confirmed: ${detectedType}`);
  }

  // Real flash size — needed to pick the right S3 bootloader (its header
  // declares the flash size; a mismatched header silently corrupts NVS).
  const flashSizeMB = await detectFlashSizeMB(loader);
  if (flashSizeMB) onLog(`Flash size detected: ${flashSizeMB} MB`);
  else             onLog('⚠ Could not detect flash size');

  // ESP32-S3 bootloader lives at 0x0; classic ESP32 uses 0x1000
  const bootAddr = binaryType === 'ESP32S3' ? 0x0 : 0x1000;
  let bootImage       = null;  // { buf, address } | null — included in the full image set
  let bootBlockReason = null;  // set → any path that writes the bootloader must ABORT
  if (binaryType === 'ESP32S3') {
    const candidate = flashSizeMB === 16 ? fw.boot['16MB']
                    : flashSizeMB === 8  ? fw.boot['8MB']
                    : null;
    if (candidate) {
      bootImage = { buf: candidate, address: bootAddr };
      onLog(`Selected the ${flashSizeMB} MB ESP32-S3 bootloader`);
    } else if (fw.hasBootPart) {
      bootBlockReason = flashSizeMB
        ? `No ${flashSizeMB} MB ESP32-S3 bootloader is available`
        : 'Cannot determine flash size';
    }
    // !fw.hasBootPart → transient fetch failure already warned loudly in
    // getBinaryData; no bootloader exists to write, so nothing to block.
  } else if (fw.boot.single) {
    // Classic ESP32: the single compiled bootloader, declaring 4 MB (min_spiffs), unless the 8 MB table is chosen below.
    bootImage = { buf: fw.boot.single, address: bootAddr };
  }

  // ── Step 3a-2: which partition table ──────────────────────────────
  // The 8 MB one (the 4 MB wcbfs sequence store) on a chip measured at 8 MB or more, when this build has it - with a
  // bootloader that declares 8 MB or more: the S3's size-matched one above, the classic ESP32's _boot_8MB. Anything else
  // keeps min_spiffs: a 4 MB chip given a bootloader declaring 8 MB does not boot. A board ALREADY on the 8 MB table
  // keeps it when the size cannot be measured - writing min_spiffs over it would leave its sequences on a partition no
  // table names - so an update stays app-only. (The S3 then has no size-matched bootloader, and the guard below refuses
  // any write that needs one; the classic ESP32 needs _boot_8MB for that.)
  let fwImages = fw.images;
  let useBig = false;
  if (fw.big?.part) {
    const bootFits = binaryType === 'ESP32S3' ? !!bootImage : !!fw.big.boot;
    useBig = bootFits && flashSizeMB >= 8;
    if (!useBig && !flashSizeMB && (binaryType === 'ESP32S3' || fw.big.boot)) {
      useBig = (await comparePartitionTable(loader, { buf: fw.big.part })) === 'match';
      if (useBig) onLog('Flash size unknown, but the board already has the 8 MB partition table - keeping it');
    }
    if (useBig) {
      fwImages = fw.images.map(img => (img.address === 0x8000 ? { buf: fw.big.part, address: 0x8000 } : img));
      if (binaryType !== 'ESP32S3') bootImage = { buf: fw.big.boot, address: bootAddr };
      if (flashSizeMB) onLog(`${flashSizeMB} MB flash: the 8 MB partition table (sequence store on wcbfs, 120 KB)`);
    } else {
      onLog(flashSizeMB ? `${flashSizeMB} MB flash: the 4 MB partition table (min_spiffs)`
                        : 'Flash size unknown: the 4 MB partition table (min_spiffs)');
    }
  }

  // Full image set: bootloader (when selected) + partitions + app.
  // [{ buf: ArrayBuffer, address: number }, ...]
  const flashImages = bootImage ? [bootImage, ...fwImages] : fwImages;

  // ── Step 3b: Decide what to flash ──────────────────────────────
  let imagesToFlash;

  if (appOnly) {
    // Explicit app-only update — but FIRST check for a partition-scheme
    // migration (default → min_spiffs). Boards that only ever use "Update FW"
    // would otherwise never migrate to the new table, and once the app
    // outgrows the old scheme's app slot an app-only write would brick them.
    // On mismatch, escalate ONCE to the full image set (bootloader +
    // partitions + app). NVS at 0x9000 is NOT in that set and is never
    // erased here, so saved configuration survives.
    let migrate = false;
    const partImg = flashImages.find(img => img.address === 0x8000);
    if (partImg) {
      const cmp = await comparePartitionTable(loader, partImg);
      if (cmp === 'mismatch') {
        migrate = true;
        onLog('⚠ Partition table mismatch — performing one-time full update to migrate to the new layout (settings preserved)');
        showToast('Partition layout updated — performing a one-time full update (settings preserved)', 'info', 8000);
      } else if (cmp === 'match') {
        onLog('Partition table matches — proceeding with app-only update');
      } else {
        // Update mode is conservative by contract: a failed read must NOT
        // force a full flash. But that is only safe while the app still fits
        // the OLD default-scheme ota_0 slot (0x140000) — on an un-migrated
        // board a larger app would overrun into the next partition. If we
        // can't verify the layout AND the app no longer fits, refuse.
        const OLD_OTA0_SIZE = 0x140000;  // default-scheme ota_0 slot size
        const appImg = flashImages.find(img => img.address === 0x10000);
        if (appImg && appImg.buf.byteLength > OLD_OTA0_SIZE) {
          const msg = 'Cannot verify partition layout and the firmware no longer fits the legacy layout — use the full Flash path';
          onLog(`✕ ${msg}`);
          showToast(msg, 'error', 10000);
          try { await transport.disconnect(); } catch (_) {}
          throw new Error(msg);
        }
        onLog('Could not read on-board partition table — migration check skipped, flashing app only');
      }
    } else {
      onLog('No partition image available — migration check skipped, flashing app only');
    }
    if (migrate) {
      imagesToFlash = flashImages;
      onLog('Full update — bootloader, partitions, and app will be written (NVS untouched)');
    } else {
      imagesToFlash = flashImages.filter(img => img.address === 0x10000);
      onLog('App-only update — bootloader, partitions, and NVS will not be touched');
    }
  } else if (eraseNvs) {
    // Factory reset: always write the full image (bootloader + partition table + app).
    // The auto-detect below would see the existing valid bootloader (magic 0xE9) and
    // fall back to app-only, but a factory reset must guarantee a completely fresh
    // firmware install — no stale partition table, no stale bootloader.
    imagesToFlash = flashImages;
    onLog('Factory reset — flashing full image (bootloader + partitions + app)');
  } else {
    // Auto-detect: read bootloader magic to decide blank vs. programmed vs. bricked
    // (bootAddr was derived from the DETECTED chip family in Step 3a)
    let isBlankBoard  = false;
    let forceFull     = false;   // partition-table change → must write boot+part+app
    try {
      const readFlashFn = loader.readFlash ?? loader.read_flash;
      if (typeof readFlashFn === 'function') {
        const sample = await readFlashFn.call(loader, bootAddr, 4);
        const view   = new DataView(sample.buffer ?? sample);
        const magic  = view.getUint8(0);
        // 0xFF = blank, 0xE9 = valid ESP image — anything else means bricked/corrupted.
        // Three cases:
        //   0xFF → blank board (no firmware yet)             → full flash, isBlankBoard
        //   0xE9 → valid image                                → app-only fast path (unless partition mismatch)
        //   else → corrupted bootloader                       → full flash to recover (forceFull)
        // The previous `(magic === 0xFF || magic !== 0xE9)` simplified to
        // `magic !== 0xE9`, making the `=== 0xFF` clause dead. Split into
        // explicit branches so the corrupted-recovery path is no longer
        // implicit / accidental.
        isBlankBoard = (magic === 0xFF);
        if (magic === 0xFF) {
          onLog('Blank board detected — will flash bootloader + partitions + app');
        } else if (magic === 0xE9) {
          // Existing firmware. App-only is the fast path — but ONLY if the
          // on-flash partition TABLE matches the firmware we're about to
          // write. A partition-scheme change (e.g. default → min_spiffs)
          // moves app1/spiffs; flashing the new, larger app over the old
          // 1.25 MB slot would overrun. Compare the table at 0x8000 and, on
          // any mismatch (or if it can't be read), force a full
          // bootloader+partition+app flash. NVS (0x9000) is NOT in this
          // image set and is never erased here, so saved config survives.
          const partImg = flashImages.find(img => img.address === 0x8000);
          if (!partImg) {
            onLog('Existing firmware detected — will flash app only (NVS preserved)');
          } else {
            const cmp = await comparePartitionTable(loader, partImg);
            if (cmp === 'match') {
              onLog('Existing firmware, partition table matches — flashing app only (NVS preserved)');
            } else if (cmp === 'mismatch') {
              forceFull = true;
              onLog('⚠ Partition table changed — full flash required (boot + partitions + app).');
              onLog('  NVS at 0x9000 is NOT erased — your saved configuration is preserved.');
              showToast('Partition layout updated — performing a one-time full flash (config preserved)', 'info', 8000);
            } else {
              // Couldn't verify the table — be safe, not fast: a full
              // NVS-preserving flash can never brick; app-only on a
              // mismatched table can. Force full.
              forceFull = true;
              onLog('Could not read partition table — forcing a safe full flash (NVS preserved)');
            }
          }
        } else {
          // Corrupted bootloader — explicitly force full flash so a future
          // refactor can't accidentally short-circuit recovery via the
          // app-only fast path.
          forceFull = true;
          onLog(`Corrupted bootloader detected (0x${magic.toString(16).padStart(2,'0')}) — forcing full flash to recover`);
        }
      } else {
        onLog('Cannot read flash — forcing a safe full flash (NVS preserved)');
        forceFull = true;
      }
    } catch (_) {
      onLog('Flash read check failed — forcing a safe full flash (NVS preserved)');
      forceFull = true;
    }
    imagesToFlash = (isBlankBoard || forceFull)
      ? flashImages
      : flashImages.filter(img => img.address === 0x10000);
  }

  // ── Step 3b-2: the bootloader must declare the flash the table needs ──
  // The bootloader checks every row of the partition table against the flash size in its OWN header (byte 3, high
  // nibble) and refuses the whole table at the first row past it: "partition 6 invalid ... exceeds flash chip size",
  // "load partition table error!", a reset, every boot - the app never runs. The 8 MB table's wcbfs row ends at 8 MB,
  // so a board found with that table and a bootloader declaring less (another flasher or a hand flash that wrote
  // _part_8MB.bin beside the stock bootloader, an IDE build at FlashSize=4M) is in that loop. Every path above that
  // keeps NVS sees its table match and writes the app alone, so only a factory reset used to bring it back - and that
  // blanked its settings and, with them, its sequences. Write the matching bootloader too, settings kept. (No bootloader
  // to write - an S3 whose size cannot be measured - and the guard below refuses, saying why.)
  if (useBig && imagesToFlash !== flashImages) {
    const declared = await readBootloaderFlashMB(loader, bootAddr);
    if (declared && declared < 8) {
      imagesToFlash = flashImages;
      onLog(`⚠ The bootloader declares ${declared} MB of flash and the 8 MB partition table needs 8 - the board cannot boot ` +
            'like that. Writing the matching bootloader too (settings preserved)');
      showToast('This board\'s bootloader did not match its partition table - writing the right one (settings preserved)',
                'info', 8000);
    }
  }

  // ── Step 3b-guard: a full (bootloader-writing) flash must have boot images ──
  // Every path that intends a full flash (blank board, factory reset, forceFull
  // recovery, partition migration) assigns the full `flashImages` set by
  // reference. If a transient GitHub fetch failure earlier dropped the
  // bootloader/partition images (fw.hasBootPart === false), `flashImages` is
  // app-only — writing it on a board that NEEDS a bootloader leaves it
  // non-booting. Refuse loudly and have the operator retry, rather than
  // silently producing a brick. (Single chokepoint covering all full-flash
  // paths, and outside the read-probe try/catch so the abort propagates.)
  if (imagesToFlash === flashImages && !fw.hasBootPart) {
    const msg = 'A full flash is required (blank / changed / corrupted board) but the bootloader + partition files could not be fetched — refusing to flash app-only, which would not boot. Check your connection and retry.';
    onLog(`✕ ${msg}`);
    showToast(msg, 'error', 12000);
    try { await transport.disconnect(); } catch (_) {}
    throw new Error(msg);
  }

  // ── Step 3b-guard: NEVER write a mismatched bootloader ─────────
  // If no size-matched bootloader could be selected (flash size undetectable,
  // or no bootloader built for the detected size), ABORT — a bootloader whose
  // header declares the wrong flash size silently corrupts NVS. App-only
  // updates filter down to 0x10000 and never touch the bootloader, so they
  // pass through.
  if (imagesToFlash === flashImages && bootBlockReason) {
    const msg = `${bootBlockReason} / no matching bootloader — refusing to write bootloader region`;
    onLog(`✕ ${msg}`);
    onLog('  (a bootloader built for the wrong flash size silently corrupts saved settings)');
    showToast(msg, 'error', 12000);
    try { await transport.disconnect(); } catch (_) {}
    throw new Error(msg);
  }

  // ── Step 3c: reset the OTA boot selector (ALWAYS) + erase NVS (factory only) ──
  // WCB partition layout (PartitionScheme=min_spiffs; the 8 MB table has these same rows):
  //   nvs     @ 0x9000,  size 0x5000  (20 KB)
  //   otadata @ 0xE000,  size 0x2000  (8 KB — two 4 KB flash sectors)
  //   ota_0   @ 0x10000, size 0x1E0000 (~1.9 MB)
  //   ota_1   @ 0x1F0000
  //   spiffs  @ 0x3D0000 (128 KB: the sequence store on min_spiffs), coredump @ 0x3F0000
  //   wcbfs   @ 0x400000, size 0x400000 (8 MB table only: the sequence store, moved in at its first boot)
  //
  // ALWAYS erase otadata on an esptool flash. esptool writes the app to ota_0
  // (0x10000), so the boot selector MUST point at ota_0 afterward — otherwise a
  // board that a prior OTA (?OTA / ?OTALOCAL) switched to ota_1 keeps booting
  // ota_1 ("flashed but the version didn't change"), or hits the rollback
  // reboot-loop if ota_1 is empty. This mirrors what the Arduino IDE upload does
  // (it writes boot_app0.bin to 0xE000 every time), so IDE / esptool / OTA all
  // agree on which slot boots. Writing a 0xFF buffer makes esptool erase the
  // sector → bootloader defaults to ota_0. NVS (saved config) is left untouched
  // here; wiping it is the opt-in factory-reset path below.
  const otadataBlank = new ArrayBuffer(0x2000);  // otadata: 8 KB @ 0xE000
  new Uint8Array(otadataBlank).fill(0xFF);
  imagesToFlash = [...imagesToFlash, { buf: otadataBlank, address: 0xE000 }];

  if (eraseNvs) {
    const nvsBlank = new ArrayBuffer(0x5000);    // NVS: 20 KB @ 0x9000
    new Uint8Array(nvsBlank).fill(0xFF);
    imagesToFlash = [...imagesToFlash, { buf: nvsBlank, address: 0x9000 }];
    onLog('Factory reset — NVS (0x9000, 20 KB) and OTA boot selector (0xE000) will be erased');
  } else {
    onLog('Reset OTA boot selector (0xE000) → board boots the freshly-flashed app (ota_0); NVS/config preserved');
  }

  // Flash regions in ascending address order (bootloader → partitions → nvs →
  // otadata → app), regardless of the order they were appended above.
  imagesToFlash.sort((a, b) => a.address - b.address);

  const totalBytes = imagesToFlash.reduce((sum, img) => sum + img.buf.byteLength, 0);

  // ── Step 4: Flash ──────────────────────────────────────────────
  // CRITICAL warning to the user: between the first byte being written and
  // the bootloader + partition + app trio all completing successfully, the
  // chip is in an inconsistent state. A USB disconnect / power loss in this
  // window leaves the board unbootable (it can be recovered with esptool +
  // the BOOT button, but it's not a great UX). Make this loud.
  const willWriteBootOrPart = imagesToFlash.some(
    img => img.address === 0x0 || img.address === 0x1000 || img.address === 0x8000
  );
  if (willWriteBootOrPart) {
    onLog('⚠️  DO NOT DISCONNECT THE BOARD until flashing completes!');
    onLog('   Boot loader and partition table are being rewritten — a mid-flash');
    onLog('   disconnect can leave the board needing manual recovery.');
  }
  onStatus(`Flashing ${chip}…`);
  onLog(`Writing ${Math.round(totalBytes / 1024)} KB across ${imagesToFlash.length} region(s)…`);
  onProgress(0, totalBytes);

  // esptool-js 0.4.x renamed write_flash → writeFlash (camelCase)
  const writeFlashFn = loader.writeFlash ?? loader.write_flash;
  if (typeof writeFlashFn !== 'function') {
    try { await transport.disconnect(); } catch (_) {}
    throw new Error('esptool-js: writeFlash method not found — unexpected library version');
  }

  // One automatic retry on transient failure. USB hiccups, Windows stream
  // locks, and timing-related glitches are usually one-shot — a single
  // immediate retry often recovers without bothering the user. After two
  // failures we give a clear recovery message instead of generic error text.
  const attemptWrite = async () => {
    let bytesWritten = 0;
    await writeFlashFn.call(loader, {
      fileArray: imagesToFlash.map(img => ({ data: bufToLatin1(img.buf), address: img.address })),
      flashSize: 'keep',
      flashMode: 'keep',
      flashFreq: 'keep',
      eraseAll:  false,
      compress:  true,
      reportProgress: (_fileIdx, written, total) => {
        // esptool-js resets written/total per file, so accumulate across files. IMPORTANT: with
        // compress:true the `written`/`total` it reports are COMPRESSED byte counts, while
        // totalBytes above is the sum of UNCOMPRESSED image sizes — so a raw
        // (bytesWritten + written) / totalBytes ratio topped out around 62 % and the bar appeared
        // to stall near the end of a perfectly healthy flash.
        //
        // Use each file's own reported total as the per-file denominator and weight it by that
        // file's uncompressed share, which is correct for both compressed and uncompressed runs.
        const img      = imagesToFlash[_fileIdx];
        const imgBytes = img ? img.buf.byteLength : 0;
        const frac     = total > 0 ? (written / total) : 0;
        onProgress(Math.min(totalBytes, bytesWritten + Math.round(frac * imgBytes)), totalBytes);
        if (written === total) bytesWritten += imgBytes;
      },
      calculateMD5Hash: (img) =>
        CryptoJS.MD5(CryptoJS.enc.Latin1.parse(img)).toString(),
    });
  };

  try {
    await attemptWrite();
  } catch (e1) {
    onLog(`Flash failed once (${e1.message || e1}) — retrying automatically…`);
    onProgress(0, totalBytes);
    try {
      await attemptWrite();
    } catch (e2) {
      try { await transport.disconnect(); } catch (_) {}
      // Surface a recovery message instead of just rethrowing the raw error.
      // The ROM bootloader survives a half-written flash, so a retry can still reach it.
      const recoveryMsg = willWriteBootOrPart
        ? `\n\n⚠️  The board may be in an unbootable state. To recover:\n` +
          `   1. Reconnect via the Flasher and try again\n` +
          `   2. If it cannot connect: ${bootloaderAdvice(hwVersion)}\n` +
          `   3. If the board still does not flash, contact support.`
        : '';
      throw new Error(`Flash write failed after retry: ${e2.message}${recoveryMsg}`);
    }
  }

  // ── Step 5: Reset into firmware ────────────────────────────────
  onLog('Resetting board into firmware…');
  onStatus('Resetting…');
  onProgress(totalBytes, totalBytes);

  // esptool-js has renamed this across versions and the vendored 0.4.x copy has NEITHER spelling,
  // so this used to silently do nothing. Harmless in the normal flow — app.js closes the port and
  // BoardConnection.reconnect() reopens it, which toggles DTR/RTS and resets the board out of the
  // download stub — but the reset belongs here for anyone driving flashFirmware directly.
  // Try every known spelling, then fall back to a manual DTR/RTS pulse via the transport.
  const afterFlashFn = loader.afterFlash ?? loader.after_flash ?? loader.hardReset ?? loader.hard_reset;
  let didReset = false;
  try {
    if (typeof afterFlashFn === 'function') { await afterFlashFn.call(loader, 'hard_reset'); didReset = true; }
  } catch (_) {}
  if (!didReset) {
    // Manual hard reset: assert RESET (RTS) with the bootstrap pin released, then let go.
    try {
      await transport.setDTR(false);
      await transport.setRTS(true);
      await new Promise(r => setTimeout(r, 100));
      await transport.setRTS(false);
      didReset = true;
    } catch (_) {}
  }
  if (!didReset) onLog('⚠ Could not hard-reset the board; it will reset when the port is reopened.');
  try { await transport.disconnect(); }                                     catch (_) {}

  onLog('Flash complete — board rebooting');
  onStatus('Flash complete!');
}
