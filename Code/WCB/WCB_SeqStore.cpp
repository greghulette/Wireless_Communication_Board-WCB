#include "WCB_RemoteTerm.h"  // Must be first — redirects Serial → WCBDebugSerial
#include "WCB_SeqStore.h"
#include "WCB_Storage.h"     // SEQ_KEY_MAX_LEN, seqKeyReserved
#include "WCB_Fault.h"       // ?DEBUG,FAULT,SEQREAD / SEQLIST test knobs
#include <Preferences.h>
#include <nvs.h>             // nvsRead: a string through the heap
#include <vector>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <sys/stat.h>
#include "esp_heap_caps.h"
#include "esp_partition.h"
#include "esp_random.h"      // esp_random: the large store's stamp
#include "esp_system.h"      // esp_reset_reason
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "esp_littlefs.h"

extern Preferences preferences;

// The partitions, where the store is mounted, and its files. "spiffs" is min_spiffs's 128 KB data partition at 0x3D0000,
// on every board (Code/bin/build.sh compiles every target with PartitionScheme=min_spiffs). "wcbfs" is the 4 MB above
// 0x400000 that only the 8 MB table has (Code/bin/partitions_8MB.csv). The store is on wcbfs when this boot can open it,
// else on spiffs; the other one is mounted at SEQ_OLD_BASE only to move what it holds in (moveSmallStoreIn). Driven
// through the IDF calls, not the Arduino LittleFS object: they say WHY a mount failed (no partition, no memory, not a
// file system yet), and a POSIX file needs no stdio buffer.
#define SEQ_PARTITION_SMALL "spiffs"
#define SEQ_PARTITION_LARGE "wcbfs"
#define SEQ_BASE            "/seqfs"
#define SEQ_PATH            SEQ_BASE "/seqs"
#define SEQ_TMP_PATH        SEQ_BASE "/seqs.tmp"
#define SEQ_OLD_BASE        "/seqold"
#define SEQ_OLD_PATH        SEQ_OLD_BASE "/seqs"
#define SEQ_OLD_TMP_PATH    SEQ_OLD_BASE "/seqs.tmp"
#define SEQ_STAMP_PATH      SEQ_BASE "/seqstamp"      // the large store's stamp (stampLargeStore), beside its file
#define SEQ_STAMP_TMP_PATH  SEQ_BASE "/seqstamp.tmp"
#define SEQ_STAMP_KEY       "seq_big_gen"             // ... and its NVS copy, in SEQ_NVS_NS (seqKeyReserved)
#define SEQ_NVS_NS          "stored_cmds"
#define SEQ_MIN_FREE_HEAP   6144     // refuse to mount below this much free heap

// RTC words, kept over every reset but a power-on (like the boot counter in WCB.ino). The core builds LittleFS with
// its asserts on, so a damaged file system can abort() inside a mount - and every later boot would mount it and crash
// the same way. seqMountGuard holds SEQ_GUARD_MOUNTING while a mount runs; a boot that finds it still set after a crash
// runs on the NVS fallback instead of mounting again. seqForceNvs is ?DEBUG,SEQNVS. SEQ_GUARD_MOUNTING_OLD is the small
// store opened beside the large one to move it in: a crash there starts THAT partition over and keeps the large store.
#define SEQ_GUARD_MOUNTING      0x5E0F11A7u
#define SEQ_GUARD_MOUNTING_OLD  0x5E0F11A8u
#define SEQ_FORCE_NVS           0x5E0F0A55u
RTC_NOINIT_ATTR static uint32_t seqMountGuard;
RTC_NOINIT_ATTR static uint32_t seqForceNvs;

static SemaphoreHandle_t seqMutex   = nullptr;
static bool        onFile           = false;   // the file backs the store this boot (else NVS)
static bool        mounted          = false;
static bool        partitionMissing = false;   // no "spiffs" partition: nothing to format or clear
static const char *fallbackWhy      = "the store was never started";
static const char *seqPart          = SEQ_PARTITION_SMALL;   // the partition this boot's store is on
static bool        largeStore       = false;                 // ... and it is wcbfs
static uint32_t    bigStamp         = 0;                     // the large store's stamp this boot (0: none written)
static size_t      fileMax          = SEQ_FILE_MAX;          // its caps (WCB_SeqStore.h)
static unsigned    countMax         = 0;                     // 0: no count cap
static int         lockDepth        = 0;       // SeqLock nesting: the outermost one unmounts
static unsigned    walkDamaged      = 0;       // damaged lines the last walk skipped
static bool        walkEndedClean   = true;    // the last walk to the end found the file ending in a newline

static int errnoCode() {
  switch (errno) {
    case ENOSPC: return SEQ_E_FULL;
    case ENOMEM: return SEQ_E_NOMEM;
    default:     return SEQ_E_IO;
  }
}

static void unmountLocked();

namespace {

// Every entry point holds the store (recursively: a ForEach callback may read it again), and the outermost one
// unmounts it on the way out: a mount's 1.7 KB of heap is held for one call, never between calls (WCB_SeqStore.h).
struct SeqLock {
  SeqLock() {
    if (seqMutex) xSemaphoreTakeRecursive(seqMutex, portMAX_DELAY);
    lockDepth++;
  }
  ~SeqLock() {
    if (--lockDepth == 0) unmountLocked();
    if (seqMutex) xSemaphoreGiveRecursive(seqMutex);
  }
};

// Reads /seqs a record at a time, with no Stream timeouts (Stream::readString waits a whole second at the end of a
// file). A damaged line - no comma, or an empty key or one longer than SEQ_KEY_MAX_LEN - is skipped and counted: no
// save writes one, and a record no key can address cannot be kept. A rewrite drops them.
class SeqReader {
public:
  explicit SeqReader(int fd) : fd_(fd) {}
  // The next record's key into key[SEQ_KEY_MAX_LEN + 1]. 1: a key, and value() or skipValue() must follow;
  // 0: the end of the file; -1: a read error.
  int nextKey(char *key) {
    size_t n = 0;
    bool bad = false;
    for (;;) {
      const int c = get();
      if (c == -2) return -1;
      if (c == -1) {                  // the end: a last line with no comma is damaged
        if (n || bad) damaged_++;
        return 0;
      }
      if (c == '\n') {                // a line with no comma
        damaged_++;
        n = 0;
        bad = false;
        continue;
      }
      if (c == ',') {
        if (n == 0 || bad) {          // an empty or over-long key: skip the line
          damaged_++;
          if (!skipValue()) return -1;
          n = 0;
          bad = false;
          continue;
        }
        key[n] = '\0';
        return 1;
      }
      if (n < SEQ_KEY_MAX_LEN) key[n++] = (char)c;
      else bad = true;
    }
  }
  // The current record's value, a piece at a time - fn(p, n) - up to the end of its line. false on a read error.
  template <typename F> bool value(F fn) {
    for (;;) {
      if (pos_ >= len_ && !fill()) return !err_;
      const char *p = buf_ + pos_;
      const size_t avail = len_ - pos_;
      const char *nl = (const char *)memchr(p, '\n', avail);
      const size_t take = nl ? (size_t)(nl - p) : avail;
      if (take) fn(p, take);
      pos_ += take;
      if (nl) {
        pos_++;
        return true;
      }
    }
  }
  bool skipValue() { return value([](const char *, size_t) {}); }
  unsigned damaged() const { return damaged_; }
  bool endsWithNewline() const { return last_ == 0 || last_ == '\n'; }   // valid once the end is reached
  size_t tell() const { return base_ + pos_; }   // the file offset of the next byte; after nextKey(), the value's

private:
  bool fill() {
    if (eof_) return false;
    const ssize_t r = ::read(fd_, buf_, sizeof(buf_));
    if (r <= 0) {
      eof_ = true;
      err_ = r < 0;
      return false;
    }
    base_ += len_;
    len_ = (size_t)r;
    pos_ = 0;
    last_ = buf_[r - 1];
    return true;
  }
  int get() {
    if (pos_ >= len_ && !fill()) return err_ ? -2 : -1;
    return (uint8_t)buf_[pos_++];
  }
  int fd_;
  char buf_[256];
  size_t base_ = 0;                   // the file offset of buf_[0]
  size_t len_ = 0, pos_ = 0;
  bool eof_ = false, err_ = false;
  char last_ = 0;                     // the last byte read: at the end, the file's last byte (0 for an empty file)
  unsigned damaged_ = 0;
};

// Writes to an open file and keeps the first failure. LittleFS commits a file only at close, and not at all once a
// write to it failed, so a failed write leaves the file as it was.
struct SeqWriter {
  explicit SeqWriter(int fd) : fd_(fd) {}
  void put(const char *p, size_t n) {
    while (code == SEQ_OK && n) {
      const ssize_t w = ::write(fd_, p, n);
      if (w <= 0) {
        code = w < 0 ? errnoCode() : SEQ_E_IO;
        return;
      }
      p += w;
      n -= (size_t)w;
    }
  }
  void put(const char *s) { put(s, strlen(s)); }
  void put(const String &s) { put(s.c_str(), s.length()); }
  void ch(char c) { put(&c, 1); }
  int code = SEQ_OK;

private:
  int fd_;
};

}  // namespace

// ── Mounting ──────────────────────────────────────────────────────────────────
static esp_err_t registerAt(const char *label, const char *base, uint32_t guard) {
  esp_vfs_littlefs_conf_t conf = {};
  conf.base_path = base;
  conf.partition_label = label;
  conf.format_if_mount_failed = false;   // only seqStoreBegin() formats, and says so
  conf.grow_on_mount = true;
  seqMountGuard = guard;
  const esp_err_t err = esp_vfs_littlefs_register(&conf);
  seqMountGuard = 0;
  return err;
}
static esp_err_t registerFs() { return registerAt(seqPart, SEQ_BASE, SEQ_GUARD_MOUNTING); }

static int mountLocked() {
  if (mounted) return SEQ_OK;
  if (heap_caps_get_free_size(MALLOC_CAP_8BIT) < SEQ_MIN_FREE_HEAP) return SEQ_E_NOMEM;
  const esp_err_t err = registerFs();
  if (err == ESP_ERR_NO_MEM) return SEQ_E_NOMEM;
  if (err != ESP_OK) return SEQ_E_IO;
  mounted = true;
  return SEQ_OK;
}

static void unmountLocked() {
  if (!mounted) return;
  esp_vfs_littlefs_unregister(seqPart);
  mounted = false;
}

// A format writes only the superblock pair (lfs_format; esp_littlefs_format_partition calls no erase of its own - read
// from the core 3.3.4 library), so the 4 MB wcbfs formats as fast as the 128 KB spiffs. The core's own
// LittleFS.format() holds core 0's task watchdog off for it, and so does this.
static esp_err_t formatPartition(const char *label) {
  const bool wdt = disableCore0WDT();
  const esp_err_t err = esp_littlefs_format(label);
  if (wdt) enableCore0WDT();
  return err;
}
static esp_err_t formatStore() { return formatPartition(seqPart); }

// Does the partition hold a LittleFS at all? Its superblock carries "littlefs" 8 bytes into block 0 or 1. Only picks
// the words of the boot message when a mount fails: a first use, or a store that could not be read.
static bool partitionHasLittlefs(const char *label) {
  const esp_partition_t *p = esp_partition_find_first(ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_ANY, label);
  if (!p) return false;
  char head[16];
  for (uint32_t off = 0; off <= 4096 && off + sizeof(head) <= p->size; off += 4096)
    if (esp_partition_read(p, off, head, sizeof(head)) == ESP_OK && memcmp(head + 8, "littlefs", 8) == 0) return true;
  return false;
}

// ── The file ──────────────────────────────────────────────────────────────────
// fn(key, reader) for each record of path (/seqs unless said). fn consumes the value (value() or skipValue()) and
// returns 0 to go on, 1 to stop, or a SEQ_E_* code. No file is an empty store.
template <typename F> static int walkPath(const char *path, F fn) {
  walkDamaged = 0;
  walkEndedClean = true;
  const int fd = ::open(path, O_RDONLY);
  if (fd < 0) return errno == ENOENT ? SEQ_OK : errnoCode();
  SeqReader r(fd);
  char key[SEQ_KEY_MAX_LEN + 1];
  int rc = SEQ_OK;
  for (;;) {
    const int n = r.nextKey(key);
    if (n < 0) {
      rc = SEQ_E_IO;
      break;
    }
    if (n == 0) {
      walkEndedClean = r.endsWithNewline();
      break;
    }
    const int s = fn(key, r);
    if (s != 0) {
      if (s < 0) rc = s;
      break;
    }
  }
  walkDamaged = r.damaged();
  ::close(fd);
  return rc;
}
template <typename F> static int walkFile(F fn) { return walkPath(SEQ_PATH, fn); }

static size_t pathSize(const char *path) {
  struct stat st;
  return ::stat(path, &st) == 0 ? (size_t)st.st_size : 0;
}
static size_t fileSize() { return pathSize(SEQ_PATH); }

static int countRecords(const char *path, unsigned &n) {
  n = 0;
  return walkPath(path, [&n](const char *, SeqReader &r) -> int {
    n++;
    return r.skipValue() ? 0 : SEQ_E_IO;
  });
}

static int fileGet(const char *key, String &value) {
  int result = SEQ_NOTFOUND;
  const int rc = walkFile([&](const char *k, SeqReader &r) -> int {
    if (strcmp(k, key) != 0) return r.skipValue() ? 0 : SEQ_E_IO;
    bool ok = true;
    if (!r.value([&](const char *p, size_t n) { if (ok) ok = value.concat(p, n); })) return SEQ_E_IO;
    result = ok ? SEQ_OK : SEQ_E_NOMEM;
    return 1;
  });
  if (rc != SEQ_OK) result = rc;
  if (result != SEQ_OK) value = String();
  return result;
}

// A value as bytes, without a copy of it: a ?SEQ,SAVE's value is read in place from its command line
// (seqStorePut(key, p, n)), and a String's is its c_str() and length().
struct SeqVal {
  const char *p;
  size_t      n;
};

// Where key is, how long its value is, and whether that value equals *compare. count: the records before it - every
// record, when it is not there.
struct SeqFound {
  bool found = false;
  bool same = false;
  size_t oldLen = 0;
  unsigned count = 0;
};

static int fileFind(const char *key, const SeqVal *compare, SeqFound &f) {
  return walkFile([&](const char *k, SeqReader &r) -> int {
    if (strcmp(k, key) != 0) {
      f.count++;
      return r.skipValue() ? 0 : SEQ_E_IO;
    }
    f.found = true;
    const char *cv = compare ? compare->p : "";
    const size_t cl = compare ? compare->n : 0;
    size_t pos = 0;
    bool eq = compare != nullptr;
    if (!r.value([&](const char *p, size_t n) {
          if (eq && (pos + n > cl || memcmp(cv + pos, p, n) != 0)) eq = false;
          pos += n;
        }))
      return SEQ_E_IO;
    f.oldLen = pos;
    f.same = eq && pos == cl;
    return 1;
  });
}

static int fileAppend(const String &key, SeqVal value, bool newlineFirst) {
  const int fd = ::open(SEQ_PATH, O_WRONLY | O_CREAT | O_APPEND, 0666);
  if (fd < 0) return errnoCode();
  SeqWriter w(fd);
  if (newlineFirst) w.ch('\n');       // a file that does not end in one (never written so, but never glue two lines)
  w.put(key);
  w.ch(',');
  w.put(value.p, value.n);
  w.ch('\n');
  const int c = ::close(fd);
  if (w.code != SEQ_OK) return w.code;
  return c == 0 ? SEQ_OK : errnoCode();
}

// Writes /seqs to /seqs.tmp - key's record replaced by newValue, or left out when newValue is null, and any damaged
// line or second record for key dropped - then renames it over /seqs.
static int fileRewrite(const char *key, const SeqVal *newValue) {
  const int in = ::open(SEQ_PATH, O_RDONLY);
  if (in < 0) return errno == ENOENT ? SEQ_NOTFOUND : errnoCode();
  const int out = ::open(SEQ_TMP_PATH, O_WRONLY | O_CREAT | O_TRUNC, 0666);
  if (out < 0) {
    const int e = errnoCode();
    ::close(in);
    return e;
  }
  SeqReader r(in);
  SeqWriter w(out);
  char k[SEQ_KEY_MAX_LEN + 1];
  bool hit = false;
  int rc = SEQ_OK;
  for (;;) {
    const int n = r.nextKey(k);
    if (n < 0) {
      rc = SEQ_E_IO;
      break;
    }
    if (n == 0) break;
    if (strcmp(k, key) == 0) {
      if (!r.skipValue()) {
        rc = SEQ_E_IO;
        break;
      }
      if (newValue && !hit) {
        w.put(k);
        w.ch(',');
        w.put(newValue->p, newValue->n);
        w.ch('\n');
      }
      hit = true;
    } else {
      w.put(k);
      w.ch(',');
      if (!r.value([&](const char *p, size_t len) { w.put(p, len); })) {
        rc = SEQ_E_IO;
        break;
      }
      w.ch('\n');
    }
    if (w.code != SEQ_OK) break;
  }
  ::close(in);
  if (rc == SEQ_OK) rc = w.code;
  const int c = ::close(out);
  if (rc == SEQ_OK && c != 0) rc = errnoCode();
  if (rc == SEQ_OK && !hit) rc = SEQ_NOTFOUND;
  if (rc == SEQ_OK && ::rename(SEQ_TMP_PATH, SEQ_PATH) != 0) rc = errnoCode();
  if (rc != SEQ_OK) ::unlink(SEQ_TMP_PATH);
  return rc;
}

static int filePut(const String &key, SeqVal value) {
  SeqFound f;
  const int rc = fileFind(key.c_str(), &value, f);
  if (rc != SEQ_OK) return rc;
  if (f.found && f.same) return SEQ_OK;   // a re-pushed config: nothing to write
  const size_t size = fileSize();
  const size_t grown = f.found ? size - f.oldLen + value.n : size + key.length() + value.n + 2;
  if (grown > fileMax) return SEQ_E_FULL;
  if (countMax) {                                   // the large store: the config pull's bound (WCB_SeqStore.h)
    if (!f.found && f.count + 1 > countMax) return SEQ_E_FULL;
    if (f.found && grown > size) {                  // a replace that grows, on a store moved in over the count
      unsigned n = 0;
      const int crc = countRecords(SEQ_PATH, n);
      if (crc != SEQ_OK) return crc;
      if (n > countMax) return SEQ_E_FULL;
    }
  }
  if (f.found) return fileRewrite(key.c_str(), &value);
  return fileAppend(key, value, !walkEndedClean);   // the find walked to the end: walkEndedClean is this file's
}

static void clearSmallStoreFile();

static int fileClear() {
  ::unlink(SEQ_TMP_PATH);
  int rc = SEQ_OK;
  if (::unlink(SEQ_PATH) != 0 && errno != ENOENT) {
    // It would not go: start the store over.
    unmountLocked();
    rc = formatStore() == ESP_OK ? SEQ_OK : SEQ_E_IO;
  }
  if (largeStore) clearSmallStoreFile();            // what a move left behind would come back at the next boot
  return rc;
}

static void fnv(uint32_t &h, const char *p, size_t n) {
  for (size_t i = 0; i < n; i++) {
    h ^= (uint8_t)p[i];
    h *= 16777619u;
  }
}
static void fnvSep(uint32_t &h) {   // record separator - "ab"+"c" != "a"+"bc"
  h ^= 0xFF;
  h *= 16777619u;
}

static int fileHash(uint32_t &h) {
  h = 2166136261u;
  const int rc = walkFile([&](const char *k, SeqReader &r) -> int {   // the key list, "k1,k2,...,", as NVS kept it
    fnv(h, k, strlen(k));
    fnv(h, ",", 1);
    return r.skipValue() ? 0 : SEQ_E_IO;
  });
  if (rc != SEQ_OK) return rc;
  fnvSep(h);
  return walkFile([&](const char *, SeqReader &r) -> int {            // then every value, in the same order
    if (!r.value([&](const char *p, size_t n) { fnv(h, p, n); })) return SEQ_E_IO;
    fnvSep(h);
    return 0;
  });
}

// ── The NVS fallback: the layout every firmware before the file store used ────
bool seqListHas(const String &list, const String &key) {
  if (key.length() == 0) return false;
  const String entry = key + ",";
  return list.startsWith(entry) || list.indexOf("," + entry) != -1;
}

// One stored_cmds string into out: SEQ_OK (an empty string is OK too), SEQ_NOTFOUND, SEQ_E_NOMEM or SEQ_E_IO. Read
// through the heap, not Preferences::getString: that copies a value through a stack array its own length (up to 4 KB),
// and the boot move reads these from inside a file walk, from setup() - an overflow there would boot-loop the board,
// and the mount guard would not see it.
static int nvsRead(const char *key, String &out) {
  out = String();
  nvs_handle_t h;
  if (nvs_open(SEQ_NVS_NS, NVS_READONLY, &h) != ESP_OK) return SEQ_NOTFOUND;   // no namespace yet
  size_t len = 0;
  int rc = SEQ_NOTFOUND;
  if (nvs_get_str(h, key, nullptr, &len) == ESP_OK) {
    rc = SEQ_OK;
    if (len > 1) {
      char *buf = (char *)malloc(len);
      if (!buf) rc = SEQ_E_NOMEM;
      else if (nvs_get_str(h, key, buf, &len) != ESP_OK) rc = SEQ_E_IO;
      else if (!out.concat(buf, strlen(buf))) rc = SEQ_E_NOMEM;
      free(buf);
      if (rc != SEQ_OK) out = String();
    }
  }
  nvs_close(h);
  return rc;
}

static int nvsKeyList(String &list) {
  const int rc = nvsRead("key_list", list);
  return rc == SEQ_NOTFOUND ? SEQ_OK : rc;         // no list: no sequences
}

static int nvsGet(const String &key, String &value) { return nvsRead(key.c_str(), value); }

// The value of the NVS entry for key, or an empty String when there is none or it could not be held.
static String nvsValue(const String &key) {
  String v;
  nvsRead(key.c_str(), v);
  return v;
}

static int nvsPut(const String &key, const String &value) {
  // The list first, so a list that cannot be read or grown changes nothing.
  String keys;
  const int lrc = nvsKeyList(keys);
  if (lrc != SEQ_OK) return lrc;
  const bool listed = seqListHas(keys, key);
  if (!listed && !(keys.concat(key) && keys.concat(','))) return SEQ_E_NOMEM;
  preferences.begin(SEQ_NVS_NS, false);
  if (!preferences.putString(key.c_str(), value)) {
    preferences.end();
    return SEQ_E_FULL;
  }
  // Checked (HIL_TEST_AUDIT.md F9): on a full NVS this write fails, and the value just stored would be a sequence no
  // list names - never shown by ?SEQ,NAMES or ?backup, never cleared, and holding NVS space for good. Take the value
  // back out (an erase needs no free space).
  if (!listed && preferences.putString("key_list", keys) != keys.length()) {
    preferences.remove(key.c_str());
    preferences.end();
    return SEQ_E_LIST;
  }
  preferences.end();
  return SEQ_OK;
}

static int nvsRemove(const String &name) {
  String existing;
  const int lrc = nvsKeyList(existing);
  preferences.begin(SEQ_NVS_NS, false);
  // Never by a key longer than SEQ_KEY_MAX_LEN: NVS compares only its first 15 characters, so the remove would delete
  // the shorter key's sequence. The key_list rewrite below still runs: firmware before d83042e listed an over-long key
  // it had failed to store, and erasing by that name is the only way to drop the phantom from the list.
  const bool removed = name.length() <= SEQ_KEY_MAX_LEN && preferences.remove(name.c_str());
  if (lrc != SEQ_OK) {                              // the list could not be read: the value alone went
    preferences.end();
    return removed ? SEQ_E_LIST : lrc;
  }
  existing.trim();
  String updated = "";
  int start = 0;
  while (start < (int)existing.length()) {
    const int comma = existing.indexOf(',', start);
    if (comma == -1) break;
    const String k = existing.substring(start, comma);
    if (k != name) {
      updated += k;
      updated += ',';
    }
    start = comma + 1;
  }
  // Checked (F9). The value goes first on purpose: on a full NVS, removing it is what frees the room this rewrite
  // needs. If the rewrite still fails, the name stays listed with no value (SEQ_E_LIST, said so by the caller).
  const bool listed = updated != existing;
  const bool listOk = !listed || (!faultSeqList.take() &&   // ?DEBUG,FAULT,SEQLIST: this rewrite fails, once
                                  (updated.length() ? preferences.putString("key_list", updated) == updated.length()
                                                    : preferences.remove("key_list")));
  preferences.end();
  if (!listOk) return SEQ_E_LIST;
  return removed ? SEQ_OK : SEQ_NOTFOUND;
}

// Every sequence NVS holds, and the key list with them. seq_mig_done is stamped again: clear() takes it too, and
// without it the legacy migration re-armed and re-imported CMD1..CMD80 from "stored_commands" on the next boot,
// resurrecting what was just deleted - and a boot with the file but no marker takes the file for a factory reset.
static int nvsClear() {
  preferences.begin(SEQ_NVS_NS, false);
  const bool ok = preferences.clear();
  preferences.putBool("seq_mig_done", true);
  preferences.end();
  return ok ? SEQ_OK : SEQ_E_IO;
}

static int nvsForEach(const std::function<bool(const char *key, const String &value)> &fn) {
  String keys;
  const int rc = nvsKeyList(keys);
  if (rc != SEQ_OK) return rc;
  int start = 0;
  while (start < (int)keys.length()) {
    int ci = keys.indexOf(',', start);
    if (ci == -1) ci = keys.length();
    String k = keys.substring(start, ci);
    start = ci + 1;
    if (k.c_str() == nullptr) {       // a key that could not be held: lost, as its value would be
      if (!fn("", String())) break;
      continue;
    }
    k.trim();
    if (k.length() == 0) continue;
    if (!fn(k.c_str(), nvsValue(k))) break;
  }
  return SEQ_OK;
}

static int nvsHash(uint32_t &h) {
  String keys;
  const int rc = nvsKeyList(keys);
  if (rc != SEQ_OK) return rc;
  h = 2166136261u;
  fnv(h, keys.c_str(), keys.length());
  fnvSep(h);
  int start = 0;
  while (start < (int)keys.length()) {
    int ci = keys.indexOf(',', start);
    if (ci == -1) ci = keys.length();
    String k = keys.substring(start, ci);
    start = ci + 1;
    if (k.c_str() == nullptr) return SEQ_E_NOMEM;
    k.trim();
    if (k.length() == 0) continue;
    String v;
    const int vrc = (k.length() <= SEQ_KEY_MAX_LEN) ? nvsRead(k.c_str(), v) : SEQ_NOTFOUND;
    if (vrc < 0) return vrc;          // never hash (and cache) a value that could not be read
    fnv(h, v.c_str(), v.length());
    fnvSep(h);
  }
  return SEQ_OK;
}

// ── Moving NVS sequences into the file (every boot that mounts) ───────────────
static bool valueFitsFile(SeqVal v) {
  return v.n > 0 && v.n <= SEQ_VALUE_MAX && !memchr(v.p, '\n', v.n) && !memchr(v.p, '\r', v.n);
}
static bool valueFitsFile(const String &v) { return valueFitsFile(SeqVal{v.c_str(), v.length()}); }

// One rewrite of /seqs with every sequence NVS lists: a key the file has takes NVS's value in its place, the rest go
// last in NVS order. Each moved key is read back from the file before NVS lets go of it, so a reset anywhere in here
// loses nothing - the next boot moves again. A listed name with no value (a phantom F9 could leave) is dropped.
static void moveNvsSequences() {
  String keys;
  if (nvsKeyList(keys) != SEQ_OK || keys.length() == 0) return;

  struct Moving {
    String key;
    bool phantom = false;    // listed with no value, or a name no sequence can have: dropped from the list
    bool written = false;    // in the new file
    bool verified = false;   // read back from it
  };
  std::vector<Moving> mv;
  int start = 0;
  while (start < (int)keys.length()) {
    int ci = keys.indexOf(',', start);
    if (ci == -1) ci = keys.length();
    String k = keys.substring(start, ci);
    start = ci + 1;
    k.trim();
    if (k.length() == 0) continue;
    bool dup = false;
    for (const Moving &m : mv) dup |= (m.key == k);
    if (dup) continue;
    Moving m;
    m.key = k;
    m.phantom = k.length() > SEQ_KEY_MAX_LEN || seqKeyReserved(k) || k.indexOf('\n') >= 0 || k.indexOf('\r') >= 0;
    mv.push_back(m);
  }
  auto indexOf = [&mv](const char *k) -> int {
    for (size_t i = 0; i < mv.size(); i++)
      if (mv[i].key.equals(k)) return (int)i;
    return -1;
  };

  // The new file: the old one's records, then what NVS adds.
  const int in = ::open(SEQ_PATH, O_RDONLY);
  if (in < 0 && errno != ENOENT) {
    Serial.printf("[SEQ] Could not read the sequence store (%s): %u sequence(s) stay in the settings store, unused "
                  "this boot.\n", seqStoreError(errnoCode()), (unsigned)mv.size());
    return;
  }
  const int out = ::open(SEQ_TMP_PATH, O_WRONLY | O_CREAT | O_TRUNC, 0666);
  if (out < 0) {
    const int e = errnoCode();
    if (in >= 0) ::close(in);
    Serial.printf("[SEQ] Could not write the sequence store (%s): %u sequence(s) stay in the settings store, unused "
                  "this boot.\n", seqStoreError(e), (unsigned)mv.size());
    return;
  }
  SeqWriter w(out);
  size_t size = 0;
  unsigned count = 0;                            // records in the new file: the large store's count cap
  int rc = SEQ_OK;
  if (in >= 0) {
    SeqReader r(in);
    char k[SEQ_KEY_MAX_LEN + 1];
    for (;;) {
      const int n = r.nextKey(k);
      if (n < 0) rc = SEQ_E_IO;
      if (n <= 0) break;
      const int i = indexOf(k);
      String nv;
      if (i >= 0 && !mv[i].written && !mv[i].phantom) {
        nv = nvsValue(mv[i].key);
        if (!valueFitsFile(nv)) nv = String();   // NVS's copy cannot go in: the file's stays (NVS's is dealt with below)
      }
      if (i >= 0 && mv[i].written) {             // a second record for a key already written: drop it
        if (!r.skipValue()) rc = SEQ_E_IO;
      } else if (nv.length()) {                  // NVS wins: its value in this record's place
        if (!r.skipValue()) rc = SEQ_E_IO;
        w.put(k);
        w.ch(',');
        w.put(nv);
        w.ch('\n');
        size += strlen(k) + nv.length() + 2;
        count++;
        mv[i].written = true;
      } else {
        size_t len = 0;
        w.put(k);
        w.ch(',');
        if (!r.value([&](const char *p, size_t n2) {
              w.put(p, n2);
              len += n2;
            }))
          rc = SEQ_E_IO;
        w.ch('\n');
        size += strlen(k) + len + 2;
        count++;
      }
      if (rc != SEQ_OK || w.code != SEQ_OK) break;
    }
    ::close(in);
  }
  unsigned dropped = 0, stayed = 0;
  for (Moving &m : mv) {
    if (rc != SEQ_OK || w.code != SEQ_OK) break;
    if (m.written || m.phantom) continue;
    const String nv = nvsValue(m.key);
    if (nv.length() == 0) {                      // listed with no value
      m.phantom = true;
      continue;
    }
    if (!valueFitsFile(nv)) {
      Serial.printf("[SEQ] '%s' cannot move into the sequence store (%s): it stays in the settings store, unused.\n",
                    m.key.c_str(), nv.length() > SEQ_VALUE_MAX ? "over 3999 characters" : "it holds a line break");
      stayed++;
      continue;
    }
    if (size + m.key.length() + nv.length() + 2 > fileMax || (countMax && count + 1 > countMax)) {
      Serial.printf("[SEQ] '%s' does not fit in the sequence store: it stays in the settings store, unused.\n",
                    m.key.c_str());
      stayed++;
      continue;
    }
    w.put(m.key);
    w.ch(',');
    w.put(nv);
    w.ch('\n');
    size += m.key.length() + nv.length() + 2;
    count++;
    m.written = true;
  }
  if (rc == SEQ_OK) rc = w.code;
  const int c = ::close(out);
  if (rc == SEQ_OK && c != 0) rc = errnoCode();
  if (rc == SEQ_OK && ::rename(SEQ_TMP_PATH, SEQ_PATH) != 0) rc = errnoCode();
  if (rc != SEQ_OK) {
    ::unlink(SEQ_TMP_PATH);
    Serial.printf("[SEQ] Could not move the settings store's sequences into the sequence store (%s): they stay there, "
                  "unused this boot, and move at the next boot.\n", seqStoreError(rc));
    return;
  }

  // Read each one back before NVS lets go of it.
  walkFile([&](const char *k, SeqReader &r) -> int {
    const int i = indexOf(k);
    if (i < 0 || !mv[i].written || mv[i].verified) return r.skipValue() ? 0 : SEQ_E_IO;
    const String nv = nvsValue(mv[i].key);
    size_t pos = 0;
    bool eq = nv.length() > 0;
    if (!r.value([&](const char *p, size_t n) {
          if (eq && (pos + n > nv.length() || memcmp(nv.c_str() + pos, p, n) != 0)) eq = false;
          pos += n;
        }))
      return SEQ_E_IO;
    mv[i].verified = eq && pos == nv.length();
    return 0;
  });

  // NVS keeps what did not move (still listed); the rest goes.
  String keep = "";
  unsigned moved = 0;
  preferences.begin(SEQ_NVS_NS, false);
  for (const Moving &m : mv) {
    if (m.verified) {
      preferences.remove(m.key.c_str());
      moved++;
    } else if (m.phantom) {
      dropped++;
      Serial.printf("[SEQ] '%s' was listed with no sequence stored under it: dropped from the list.\n", m.key.c_str());
    } else {
      keep += m.key;
      keep += ',';
    }
  }
  if (keep.length()) preferences.putString("key_list", keep);
  else preferences.remove("key_list");
  preferences.end();
  const unsigned unverified = (unsigned)mv.size() - moved - dropped - stayed;
  Serial.printf("[SEQ] Moved %u sequence(s) from the settings store into the sequence store", moved);
  if (unverified) Serial.printf("; %u did not read back and stay in the settings store, unused", unverified);
  Serial.println(".");
}

// ── Moving the small store into the large one (every boot on wcbfs) ───────────
// The small store (spiffs) is mounted at SEQ_OLD_BASE only while this runs, or clearSmallStoreFile: a second mount
// holds another ~1.7 KB of heap. false when there is nothing to open - no partition, or one never formatted.
static bool mountOld() {
  if (!esp_partition_find_first(ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_ANY, SEQ_PARTITION_SMALL)) return false;
  if (!partitionHasLittlefs(SEQ_PARTITION_SMALL)) return false;
  if (heap_caps_get_free_size(MALLOC_CAP_8BIT) < SEQ_MIN_FREE_HEAP) return false;
  return registerAt(SEQ_PARTITION_SMALL, SEQ_OLD_BASE, SEQ_GUARD_MOUNTING_OLD) == ESP_OK;
}
static void unmountOld() { esp_vfs_littlefs_unregister(SEQ_PARTITION_SMALL); }

// The small store's file, gone: a clear, or a factory reset, on a board whose store is wcbfs. Left there it would be
// moved back in at the next boot.
static void clearSmallStoreFile() {
  if (!mountOld()) return;
  ::unlink(SEQ_OLD_TMP_PATH);
  const bool stuck = ::unlink(SEQ_OLD_PATH) != 0 && errno != ENOENT;
  unmountOld();
  if (stuck) formatPartition(SEQ_PARTITION_SMALL);
}

// ── The large store's stamp ───────────────────────────────────────────────────
// A random non-zero word kept twice: in NVS (SEQ_NVS_NS / SEQ_STAMP_KEY) and in a file beside the sequences on wcbfs.
// Every clear of the sequence namespace takes the NVS copy with it - a factory reset, ?ERASE,NVS, and ?SEQ,CLEAR,ALL on
// any firmware, the 7.1.2 release included (its nvsClear runs preferences.clear() too). That is the point. A board put
// back on the 4 MB table (an older flasher, an IDE upload) or an OTA to firmware without wcbfs cannot see wcbfs, so a
// clear made there reaches only spiffs and NVS, and both stamp seq_mig_done again. At the next boot on wcbfs, a file
// stamp NVS no longer holds says the sequences were cleared since: the large file goes too, before the small store's
// (the newer) moves in. A file with no stamp - written before stamps, or after a stamp write that failed - is adopted,
// never cleared. A single ?SEQ,CLEAR,<key> made without wcbfs leaves NVS's copy, so it still does not reach wcbfs.
static bool readStamp(uint32_t &stamp) {
  stamp = 0;
  const int fd = ::open(SEQ_STAMP_PATH, O_RDONLY);
  if (fd < 0) return false;
  const bool ok = ::read(fd, &stamp, sizeof(stamp)) == (ssize_t)sizeof(stamp);
  ::close(fd);
  return ok && stamp;
}

// Writes stamp (a new one when 0) to NVS first, then to the file: a reset between the two leaves a file without one,
// which the next boot adopts. If NVS refuses it (a full settings store) the file's goes, so a later boot adopts the
// large store instead of reading the missing NVS copy as a clear. The store must be mounted.
static void stampLargeStore(uint32_t stamp) {
  while (!stamp) stamp = esp_random();
  preferences.begin(SEQ_NVS_NS, false);
  const bool saved = preferences.getUInt(SEQ_STAMP_KEY, 0) == stamp ||
                     preferences.putUInt(SEQ_STAMP_KEY, stamp) == sizeof(uint32_t);
  preferences.end();
  if (!saved) {
    ::unlink(SEQ_STAMP_PATH);
    bigStamp = 0;
    return;
  }
  bigStamp = stamp;
  uint32_t onFile = 0;
  if (readStamp(onFile) && onFile == stamp) return;
  const int fd = ::open(SEQ_STAMP_TMP_PATH, O_WRONLY | O_CREAT | O_TRUNC, 0666);
  if (fd < 0) return;
  const bool wrote = ::write(fd, &stamp, sizeof(stamp)) == (ssize_t)sizeof(stamp);
  if (::close(fd) == 0 && wrote && ::rename(SEQ_STAMP_TMP_PATH, SEQ_STAMP_PATH) == 0) return;
  ::unlink(SEQ_STAMP_TMP_PATH);
}

// Every boot on wcbfs: clears the large file when the stamps say the sequences were cleared without it, then makes sure
// both stamps are written.
static void checkLargeStoreStamp() {
  uint32_t onFile = 0;
  const bool stamped = readStamp(onFile);
  preferences.begin(SEQ_NVS_NS, true);
  const uint32_t inNvs = preferences.getUInt(SEQ_STAMP_KEY, 0);
  preferences.end();
  struct stat st;
  if (stamped && onFile != inNvs && ::stat(SEQ_PATH, &st) == 0) {
    ::unlink(SEQ_PATH);
    Serial.println("[SEQ] The sequences were cleared since this board last ran on wcbfs (a factory reset, or "
                   "?SEQ,CLEAR,ALL on firmware or a partition table without it): cleared its copy on wcbfs too.");
  }
  stampLargeStore(inNvs);
}

// Up to n bytes of fd into buf, short only at the end of the file. -1 on a read error.
static ssize_t readFull(int fd, char *buf, size_t n) {
  size_t got = 0;
  while (got < n) {
    const ssize_t r = ::read(fd, buf + got, n - got);
    if (r < 0) return -1;
    if (r == 0) break;
    got += (size_t)r;
  }
  return (ssize_t)got;
}

static bool pathsEqual(const char *a, const char *b) {
  const int fa = ::open(a, O_RDONLY);
  if (fa < 0) return false;
  const int fb = ::open(b, O_RDONLY);
  if (fb < 0) {
    ::close(fa);
    return false;
  }
  char ba[128], bb[128];
  bool eq = true;
  for (;;) {
    const ssize_t ra = readFull(fa, ba, sizeof(ba));
    const ssize_t rb = readFull(fb, bb, sizeof(bb));
    if (ra < 0 || rb < 0 || ra != rb || memcmp(ba, bb, (size_t)ra) != 0) eq = false;
    if (!eq || ra == 0) break;
  }
  ::close(fa);
  ::close(fb);
  return eq;
}

// from, byte for byte, written to tmp and renamed over to: a reset leaves to as it was or whole.
static int copyPath(const char *from, const char *tmp, const char *to) {
  const int in = ::open(from, O_RDONLY);
  if (in < 0) return errnoCode();
  const int out = ::open(tmp, O_WRONLY | O_CREAT | O_TRUNC, 0666);
  if (out < 0) {
    const int e = errnoCode();
    ::close(in);
    return e;
  }
  SeqWriter w(out);
  char buf[256];
  int rc = SEQ_OK;
  for (;;) {
    const ssize_t r = ::read(in, buf, sizeof(buf));
    if (r < 0) rc = SEQ_E_IO;
    if (r <= 0) break;
    w.put(buf, (size_t)r);
    if (w.code != SEQ_OK) break;
  }
  ::close(in);
  if (rc == SEQ_OK) rc = w.code;
  const int c = ::close(out);
  if (rc == SEQ_OK && c != 0) rc = errnoCode();
  if (rc == SEQ_OK && ::rename(tmp, to) != 0) rc = errnoCode();
  if (rc != SEQ_OK) ::unlink(tmp);
  return rc;
}

// One record of the small store's file, found by a walk: its key, where its value starts and how long it is, and what
// the merge does with it.
struct OldRec {
  char     key[SEQ_KEY_MAX_LEN + 1];
  uint32_t off, len;
  uint8_t  action;     // OLD_*
  bool     inLarge;    // the large file holds this key too
  bool     verified;   // read back from the large file
};
enum : uint8_t { OLD_STAYS = 0, OLD_REPLACES, OLD_APPENDS, OLD_DROP };

// Streams old's value (the small store's file, open as fd) to w. false on a read error.
static bool putOldValue(int fd, const OldRec &o, SeqWriter &w) {
  if (::lseek(fd, (off_t)o.off, SEEK_SET) < 0) return false;
  char buf[128];
  size_t left = o.len;
  while (left) {
    const ssize_t r = readFull(fd, buf, left < sizeof(buf) ? left : sizeof(buf));
    if (r <= 0) return false;
    w.put(buf, (size_t)r);
    left -= (size_t)r;
  }
  return true;
}

// The small store's file into the large one's, when both hold one and they differ. The small store's is the newer
// (WCB_SeqStore.h), so its value replaces the large one's for every key both hold, and its other records go last, in its
// order - each while the large store's caps allow, as a save would. Only what then reads back from the large file is
// taken out of the small one; the rest stays there, unused, and is tried again at the next boot. Two passes over the
// large file - one to size the result, one to write it - and the small one's records indexed in a heap array (28 bytes
// each: a typical store's few hundred take a few KB at boot); a store too big to index is left as it is, and said so.
static void mergeOld() {
  unsigned n = 0;
  if (countRecords(SEQ_OLD_PATH, n) != SEQ_OK || n == 0) return;
  OldRec *recs = (OldRec *)calloc(n, sizeof(OldRec));
  if (!recs) {
    Serial.printf("[SEQ] No memory to merge the 128 KB store's %u sequence(s) into wcbfs: they stay there, unused, and "
                  "are tried again at the next boot.\n", n);
    return;
  }
  unsigned got = 0;
  auto findOld = [&](const char *k) -> int {
    for (unsigned i = 0; i < got; i++)
      if (recs[i].action != OLD_DROP && strcmp(recs[i].key, k) == 0) return (int)i;
    return -1;
  };
  int rc = walkPath(SEQ_OLD_PATH, [&](const char *k, SeqReader &r) -> int {
    if (got >= n) return 1;
    OldRec &o = recs[got];
    o.action = findOld(k) >= 0 ? OLD_DROP : OLD_STAYS;    // a second record for a key: dropped, as a rewrite drops it
    strncpy(o.key, k, SEQ_KEY_MAX_LEN);
    o.off = (uint32_t)r.tell();
    size_t len = 0;
    if (!r.value([&len](const char *, size_t m) { len += m; })) return SEQ_E_IO;
    o.len = (uint32_t)len;
    got++;
    return 0;
  });

  // Pass 1: what fits. Every key both hold first, in the large file's order, then the small one's others.
  size_t size = fileSize();
  unsigned count = 0;
  if (rc == SEQ_OK) {
    rc = walkFile([&](const char *k, SeqReader &r) -> int {
      size_t len = 0;
      if (!r.value([&len](const char *, size_t m) { len += m; })) return SEQ_E_IO;
      count++;
      const int i = findOld(k);
      if (i < 0 || recs[i].inLarge) return 0;   // not the small file's, or a second record for a key
      recs[i].inLarge = true;
      if (size - len + recs[i].len <= fileMax) {
        size = size - len + recs[i].len;
        recs[i].action = OLD_REPLACES;
      }
      return 0;                                 // (a replacement that does not fit stays)
    });
  }
  for (unsigned i = 0; rc == SEQ_OK && i < got; i++) {
    OldRec &o = recs[i];
    if (o.action != OLD_STAYS || o.inLarge) continue;
    const size_t add = strlen(o.key) + o.len + 2;
    if (size + add <= fileMax && (!countMax || count + 1 <= countMax)) {
      size += add;
      count++;
      o.action = OLD_APPENDS;
    }
  }

  // Pass 2: write it.
  const int oldFd = rc == SEQ_OK ? ::open(SEQ_OLD_PATH, O_RDONLY) : -1;
  const int in = oldFd >= 0 ? ::open(SEQ_PATH, O_RDONLY) : -1;
  const int out = in >= 0 ? ::open(SEQ_TMP_PATH, O_WRONLY | O_CREAT | O_TRUNC, 0666) : -1;
  if (rc == SEQ_OK && out < 0) rc = errnoCode();
  if (out >= 0) {
    SeqWriter w(out);
    SeqReader r(in);
    char k[SEQ_KEY_MAX_LEN + 1];
    for (;;) {
      const int nk = r.nextKey(k);
      if (nk < 0) rc = SEQ_E_IO;
      if (nk <= 0) break;
      const int i = findOld(k);
      w.put(k);
      w.ch(',');
      if (i >= 0 && recs[i].action == OLD_REPLACES && recs[i].inLarge) {
        recs[i].inLarge = false;                // the key's first record only: inLarge is done with after pass 1
        if (!r.skipValue() || !putOldValue(oldFd, recs[i], w)) rc = SEQ_E_IO;
      } else if (!r.value([&](const char *p, size_t len) { w.put(p, len); })) {
        rc = SEQ_E_IO;
      }
      w.ch('\n');
      if (rc != SEQ_OK || w.code != SEQ_OK) break;
    }
    for (unsigned i = 0; rc == SEQ_OK && w.code == SEQ_OK && i < got; i++) {
      if (recs[i].action != OLD_APPENDS) continue;
      w.put(recs[i].key);
      w.ch(',');
      if (!putOldValue(oldFd, recs[i], w)) rc = SEQ_E_IO;
      w.ch('\n');
    }
    if (rc == SEQ_OK) rc = w.code;
    const int c = ::close(out);
    if (rc == SEQ_OK && c != 0) rc = errnoCode();
    if (rc == SEQ_OK && ::rename(SEQ_TMP_PATH, SEQ_PATH) != 0) rc = errnoCode();
    if (rc != SEQ_OK) ::unlink(SEQ_TMP_PATH);
  }
  if (in >= 0) ::close(in);

  // Read back what moved, against the small store's file.
  unsigned replaced = 0, added = 0;
  if (rc == SEQ_OK) {
    walkFile([&](const char *k, SeqReader &r) -> int {
      const int i = findOld(k);
      if (i < 0 || recs[i].verified || (recs[i].action != OLD_REPLACES && recs[i].action != OLD_APPENDS))
        return r.skipValue() ? 0 : SEQ_E_IO;
      OldRec &o = recs[i];
      bool eq = ::lseek(oldFd, (off_t)o.off, SEEK_SET) >= 0;
      size_t pos = 0;
      char buf[128];
      if (!r.value([&](const char *p, size_t m) {
            while (eq && m) {
              const size_t take = m < sizeof(buf) ? m : sizeof(buf);
              if (pos + take > o.len || readFull(oldFd, buf, take) != (ssize_t)take || memcmp(buf, p, take) != 0) {
                eq = false;
                break;
              }
              pos += take;
              p += take;
              m -= take;
            }
          }))
        return SEQ_E_IO;
      o.verified = eq && pos == o.len;
      if (o.verified) (o.action == OLD_REPLACES ? replaced : added)++;
      return 0;
    });
  }

  // The small store keeps what did not move.
  unsigned stayed = 0;
  for (unsigned i = 0; i < got; i++)
    if (recs[i].action != OLD_DROP && !recs[i].verified) stayed++;
  if (rc == SEQ_OK && oldFd >= 0) {
    if (stayed == 0) {
      ::close(oldFd);
      ::unlink(SEQ_OLD_PATH);
    } else {
      const int keep = ::open(SEQ_OLD_TMP_PATH, O_WRONLY | O_CREAT | O_TRUNC, 0666);
      int krc = keep < 0 ? errnoCode() : SEQ_OK;
      if (keep >= 0) {
        SeqWriter w(keep);
        for (unsigned i = 0; krc == SEQ_OK && i < got; i++) {
          if (recs[i].action == OLD_DROP || recs[i].verified) continue;
          w.put(recs[i].key);
          w.ch(',');
          if (!putOldValue(oldFd, recs[i], w)) krc = SEQ_E_IO;
          w.ch('\n');
        }
        if (krc == SEQ_OK) krc = w.code;
        const int c = ::close(keep);
        if (krc == SEQ_OK && c != 0) krc = errnoCode();
      }
      ::close(oldFd);
      if (krc == SEQ_OK && ::rename(SEQ_OLD_TMP_PATH, SEQ_OLD_PATH) != 0) krc = errnoCode();
      if (krc != SEQ_OK) ::unlink(SEQ_OLD_TMP_PATH);   // the whole small file stays: its moved keys are tried again
    }
  } else if (oldFd >= 0) {
    ::close(oldFd);
  }
  free(recs);
  if (rc != SEQ_OK) {
    Serial.printf("[SEQ] Could not merge the 128 KB store's sequences into wcbfs (%s): they stay there, unused, and are "
                  "tried again at the next boot.\n", seqStoreError(rc));
    return;
  }
  Serial.printf("[SEQ] Merged the 128 KB store's sequences into wcbfs: %u replaced (they were newer), %u added", replaced,
                added);
  if (stayed) Serial.printf("; %u did not fit or did not read back and stay there, unused", stayed);
  Serial.println(".");
}

// The small store's file into the large store, when this board's store is wcbfs and spiffs still holds one.
static void moveSmallStoreIn() {
  if (!mountOld()) return;
  ::unlink(SEQ_OLD_TMP_PATH);
  struct stat st;
  if (::stat(SEQ_OLD_PATH, &st) == 0) {
    if (::stat(SEQ_PATH, &st) != 0) {          // the usual case: the first boot on wcbfs
      const int rc = copyPath(SEQ_OLD_PATH, SEQ_TMP_PATH, SEQ_PATH);
      unsigned n = 0;
      countRecords(SEQ_PATH, n);
      if (rc != SEQ_OK) {
        Serial.printf("[SEQ] Could not move the 128 KB store into wcbfs (%s): its sequences stay there, unused, and "
                      "move at the next boot.\n", seqStoreError(rc));
      } else if (pathsEqual(SEQ_OLD_PATH, SEQ_PATH)) {
        ::unlink(SEQ_OLD_PATH);
        Serial.printf("[SEQ] Moved %u sequence(s) (%u bytes) from the 128 KB store into wcbfs.\n", n,
                      (unsigned)fileSize());
      } else {                                 // kept: the next boot finds both, and the old one wins every key
        Serial.printf("[SEQ] The %u sequence(s) moved into wcbfs did not read back the same: the 128 KB store keeps "
                      "its copy, merged in again at the next boot.\n", n);
      }
    } else if (pathsEqual(SEQ_OLD_PATH, SEQ_PATH)) {
      ::unlink(SEQ_OLD_PATH);                  // a reset between a move's copy and its delete
    } else {
      mergeOld();
    }
  }
  unmountOld();
}

// ── Public ────────────────────────────────────────────────────────────────────
static void useNvs(const char *why) {
  onFile = false;
  fallbackWhy = why;
  Serial.printf("[SEQ] Stored sequences are kept in the settings store this boot: %s.\n", why);
}

void seqStoreBegin() {
  if (!seqMutex) seqMutex = xSemaphoreCreateRecursiveMutex();
  SeqLock lock;
  const esp_reset_reason_t why = esp_reset_reason();
  const bool crashed = why == ESP_RST_PANIC || why == ESP_RST_INT_WDT || why == ESP_RST_TASK_WDT || why == ESP_RST_WDT;
  const bool diedMounting = crashed && seqMountGuard == SEQ_GUARD_MOUNTING;
  const bool diedMountingOld = crashed && seqMountGuard == SEQ_GUARD_MOUNTING_OLD;
  const bool forced = seqForceNvs == SEQ_FORCE_NVS;
  seqMountGuard = 0;
  seqForceNvs = 0;
  if (diedMounting) {
    useNvs("the board crashed while opening the sequence store last boot. ?SEQ,CLEAR,ALL starts it over (its "
           "sequences are lost; restore them from a backup)");
    return;
  }
  if (forced) {
    useNvs("?DEBUG,SEQNVS asked for it (a test knob); the next boot uses the sequence store again");
    return;
  }

  // Opens seqPart at SEQ_BASE, formatting a partition that holds no file system yet or one that cannot be read.
  auto openStore = [](const char *what) -> esp_err_t {
    esp_err_t e = registerFs();
    if (e == ESP_FAIL) {                  // no file system there yet, or one that cannot be read
      if (partitionHasLittlefs(seqPart))
        Serial.printf("[SEQ] The %s could not be read - starting it over. Its sequences are lost.\n", what);
      else
        Serial.printf("[SEQ] Setting up the %s (first use)...\n", what);
      if (formatStore() == ESP_OK) e = registerFs();
    }
    return e;
  };

  // The large store, when this board's table has wcbfs. Its flash is always readable here: the bootloader checks every
  // row of the table against the flash size its own header declares - the size the app reads too, the core being built
  // without CONFIG_SPI_FLASH_SIZE_OVERRIDE - and refuses the whole table at the first row past it ("partition 6
  // invalid ... exceeds flash chip size", then "load partition table error!" and a reset, every boot). So the 8 MB
  // table with a bootloader declaring 4 MB never reaches this code: it reset-loops. The Wizard writes this table only
  // with a bootloader declaring 8 MB or more, and puts the matching one back on a board found with less (flasher.js).
  if (esp_partition_find_first(ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_ANY, SEQ_PARTITION_LARGE)) {
    seqPart = SEQ_PARTITION_LARGE;
    const esp_err_t e = openStore("large sequence store on wcbfs");
    if (e == ESP_OK) {
      largeStore = true;
      fileMax = SEQ_FILE_MAX_LARGE;
      countMax = SEQ_COUNT_MAX_LARGE;
    } else {
      seqPart = SEQ_PARTITION_SMALL;
      Serial.printf("[SEQ] The large sequence store (wcbfs) would not open (%s): the sequences stay in the 128 KB "
                    "store this boot.\n", esp_err_to_name(e));
    }
  }
  if (!largeStore) {
    if (diedMountingOld) {                // the 128 KB store crashed a mount last boot, and is all there is this one
      useNvs("the board crashed while opening the sequence store last boot. ?SEQ,CLEAR,ALL starts it over (its "
             "sequences are lost; restore them from a backup)");
      return;
    }
    const esp_err_t err = openStore("sequence store");
    if (err != ESP_OK) {
      partitionMissing = (err == ESP_ERR_NOT_FOUND);
      useNvs(partitionMissing        ? "this firmware was built without a \"spiffs\" partition"
             : err == ESP_ERR_NO_MEM ? "out of memory"
                                     : "the sequence store would not open");
      return;
    }
  }
  mounted = true;
  onFile = true;
  ::unlink(SEQ_TMP_PATH);                 // a replace or remove cut short by a reset

  // A factory reset that blanks only NVS (the Wizard's) takes seq_mig_done with it; sequences go with the settings -
  // from both stores, or the small one's would move back in.
  preferences.begin(SEQ_NVS_NS, true);
  const bool marker = preferences.isKey("seq_mig_done");
  preferences.end();
  struct stat st;
  if (!marker) {
    if (::stat(SEQ_PATH, &st) == 0) {
      ::unlink(SEQ_PATH);
      Serial.println("[SEQ] The settings store was erased since these sequences were saved (a factory reset): "
                     "cleared them too.");
    }
    if (largeStore) clearSmallStoreFile();
  }
  if (largeStore) {
    checkLargeStoreStamp();               // a clear made while the board ran without wcbfs reaches it now
    if (diedMountingOld) {                // a damaged 128 KB store crashed its mount beside wcbfs: never again
      formatPartition(SEQ_PARTITION_SMALL);
      Serial.println("[SEQ] The board crashed opening the 128 KB sequence store last boot: started it over. Anything "
                     "not yet moved into wcbfs is lost.");
    } else {
      moveSmallStoreIn();
    }
  }
  moveNvsSequences();

  int count = 0;
  walkFile([&count](const char *, SeqReader &r) -> int {
    count++;
    return r.skipValue() ? 0 : SEQ_E_IO;
  });
  if (largeStore)
    Serial.printf("[SEQ] %d stored sequence(s) in the sequence store (%u of %u bytes, at most %u sequences, on %s)\n",
                  count, (unsigned)fileSize(), (unsigned)fileMax, countMax, seqPart);
  else
    Serial.printf("[SEQ] %d stored sequence(s) in the sequence store (%u of %u bytes)\n", count, (unsigned)fileSize(),
                  (unsigned)fileMax);
}

size_t seqStoreMaxBytes() { return onFile ? fileMax : 0; }
unsigned seqStoreMaxCount() { return onFile ? countMax : 0; }

void seqStoreVersionLine() {
  if (!onFile)
    Serial.println("Sequence store: the settings store this boot");
  else if (countMax)
    Serial.printf("Sequence store: %u bytes, %u sequences (partition %s)\n", (unsigned)fileMax, countMax, seqPart);
  else
    Serial.printf("Sequence store: %u bytes (partition %s)\n", (unsigned)fileMax, seqPart);
}

bool seqStoreOnFile() { return onFile; }

int seqStoreKeyList(String &list) {
  list = "";
  if (faultSeqRead.take()) return SEQ_E_IO;   // ?DEBUG,FAULT,SEQREAD: this read fails, once (WCB_Fault.h)
  SeqLock lock;
  if (!onFile) return nvsKeyList(list);
  int rc = mountLocked();
  if (rc != SEQ_OK) return rc;
  bool ok = true;
  rc = walkFile([&](const char *k, SeqReader &r) -> int {
    if (ok) ok = list.concat(k) && list.concat(',');
    return r.skipValue() ? 0 : SEQ_E_IO;
  });
  if (rc == SEQ_OK && !ok) rc = SEQ_E_NOMEM;
  if (rc != SEQ_OK) list = String();
  return rc;
}

int seqStoreForEachKey(const std::function<bool(const char *key, size_t len)> &fn) {
  if (faultSeqRead.take()) return SEQ_E_IO;   // ?DEBUG,FAULT,SEQREAD: this read fails, once (WCB_Fault.h)
  SeqLock lock;
  if (!onFile) {
    // The NVS layout's key_list, as nvsForEach walks it: an empty entry (a legacy erase) is no key, and one longer than
    // SEQ_KEY_MAX_LEN (listed by firmware before d83042e, never stored) is one no call can address.
    String keys;
    const int rc = nvsKeyList(keys);
    if (rc != SEQ_OK) return rc;
    const char *p = keys.c_str();
    if (!p) return SEQ_E_NOMEM;
    while (*p) {
      const char *e = strchr(p, ',');
      const size_t n = e ? (size_t)(e - p) : strlen(p);
      size_t a = 0, b = n;                       // trimmed, as nvsForEach trims
      while (a < b && isspace((unsigned char)p[a])) a++;
      while (b > a && isspace((unsigned char)p[b - 1])) b--;
      if (b > a && b - a <= SEQ_KEY_MAX_LEN) {
        char k[SEQ_KEY_MAX_LEN + 1];
        memcpy(k, p + a, b - a);
        k[b - a] = '\0';
        if (!fn(k, b - a)) break;
      }
      if (!e) break;
      p = e + 1;
    }
    return SEQ_OK;
  }
  int rc = mountLocked();
  if (rc != SEQ_OK) return rc;
  return walkFile([&](const char *k, SeqReader &r) -> int {
    if (!r.skipValue()) return SEQ_E_IO;
    return fn(k, strlen(k)) ? 0 : 1;
  });
}

int seqStoreGet(const String &key, String &value) {
  value = String();
  if (key.length() == 0 || key.length() > SEQ_KEY_MAX_LEN || seqKeyReserved(key)) return SEQ_NOTFOUND;
  if (faultSeqRead.take()) return SEQ_E_IO;   // ?DEBUG,FAULT,SEQREAD: this read fails, once (WCB_Fault.h)
  SeqLock lock;
  if (!onFile) return nvsGet(key, value);
  const int rc = mountLocked();
  if (rc != SEQ_OK) return rc;
  return fileGet(key.c_str(), value);
}

int seqStorePut(const String &key, const String &value) { return seqStorePut(key, value.c_str(), value.length()); }

int seqStorePut(const String &key, const char *value, size_t len) {
  if (key.length() == 0 || key.length() > SEQ_KEY_MAX_LEN || seqKeyReserved(key) || key.indexOf(',') >= 0 ||
      key.indexOf('\n') >= 0 || key.indexOf('\r') >= 0)
    return SEQ_E_BADVAL;
  if (len > SEQ_VALUE_MAX) return SEQ_E_TOOBIG;
  const SeqVal v = {value, len};
  if (!valueFitsFile(v)) return SEQ_E_BADVAL;
  SeqLock lock;
  if (!onFile) {                          // the NVS fallback: Preferences takes a string, so this boot copies it once
    const String copy(value, (unsigned)len);
    if (copy.length() != len) return SEQ_E_NOMEM;
    return nvsPut(key, copy);
  }
  const int rc = mountLocked();
  if (rc != SEQ_OK) return rc;
  return filePut(key, v);
}

int seqStoreRemove(const String &key) {
  if (key.length() == 0 || seqKeyReserved(key)) return SEQ_NOTFOUND;
  SeqLock lock;
  if (!onFile) return nvsRemove(key);
  if (key.length() > SEQ_KEY_MAX_LEN) return SEQ_NOTFOUND;
  int rc = mountLocked();
  if (rc != SEQ_OK) return rc;
  SeqFound f;
  rc = fileFind(key.c_str(), nullptr, f);
  if (rc != SEQ_OK) return rc;
  if (!f.found) return SEQ_NOTFOUND;
  return fileRewrite(key.c_str(), nullptr);
}

int seqStoreClear() {
  SeqLock lock;
  int rc = SEQ_OK;
  if (onFile) {
    rc = mountLocked();
    if (rc == SEQ_OK) rc = fileClear();
  } else {
    // NVS backs the store this boot, and a file would be back at the next boot that mounts it: start both stores over
    // too. A format needs no mount, which is what may be failing.
    unmountLocked();
    if (!partitionMissing && formatPartition(SEQ_PARTITION_SMALL) != ESP_OK) rc = SEQ_E_IO;
    if (esp_partition_find_first(ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_ANY, SEQ_PARTITION_LARGE) &&
        formatPartition(SEQ_PARTITION_LARGE) != ESP_OK)
      rc = SEQ_E_IO;
  }
  const int nrc = nvsClear();             // what a fallback boot or an older firmware left in NVS
  // The clear took the large store's stamp from NVS with everything else; this board's own clear must not read as
  // one made without wcbfs at the next boot (stampLargeStore).
  if (onFile && largeStore && mountLocked() == SEQ_OK) stampLargeStore(bigStamp);
  return rc != SEQ_OK ? rc : nrc;
}

int seqStoreForEach(const std::function<bool(const char *key, const String &value)> &fn) {
  SeqLock lock;
  if (!onFile) return nvsForEach(fn);
  const int rc = mountLocked();
  if (rc != SEQ_OK) return rc;
  return walkFile([&](const char *k, SeqReader &r) -> int {
    String v;
    bool ok = true;
    if (!r.value([&](const char *p, size_t n) { if (ok) ok = v.concat(p, n); })) return SEQ_E_IO;
    if (!ok) v = String();                // could not be held: fn sees it empty, which it counts as lost
    return fn(k, v) ? 0 : 1;
  });
}

int seqStoreHash(uint32_t &hash) {
  SeqLock lock;
  if (!onFile) return nvsHash(hash);
  const int rc = mountLocked();
  if (rc != SEQ_OK) return rc;
  return fileHash(hash);
}

void seqStoreReport() {
  SeqLock lock;
  if (!onFile) {
    Serial.printf("Sequences: kept in the settings store this boot (%s)\n", fallbackWhy);
    return;
  }
  const int rc = mountLocked();
  if (rc != SEQ_OK) {
    Serial.printf("Sequences: the sequence store could not be opened (%s)\n", seqStoreError(rc));
    return;
  }
  int count = 0;
  const int wrc = walkFile([&count](const char *, SeqReader &r) -> int {
    count++;
    return r.skipValue() ? 0 : SEQ_E_IO;
  });
  size_t total = 0, used = 0;
  esp_littlefs_info(seqPart, &total, &used);
  char most[32] = "";
  if (countMax) snprintf(most, sizeof(most), ", at most %u sequences", countMax);
  Serial.printf("Sequences: %d in the sequence store, %u of %u bytes%s (partition %s: %u of %u bytes used)%s%s\n", count,
                (unsigned)fileSize(), (unsigned)fileMax, most, seqPart, (unsigned)used, (unsigned)total,
                wrc != SEQ_OK ? " - READ ERROR" : "", walkDamaged ? " - damaged lines skipped" : "");
}

void seqStoreForceNvsNextBoot() { seqForceNvs = SEQ_FORCE_NVS; }

// ?DEBUG,FAULT,SEQDAMAGE (a test knob, WCB.ino debugFaultCommand): one raw damaged record at the end of /seqs - what no
// save can write (LittleFS commits a file only at close, and a failed write leaves it as it was) - so the walks'
// skip-and-count, ?NVS's 'damaged lines skipped', a rewrite dropping it and an append starting a new line first can
// be driven on the bench. kind: 'C' a line with no comma, 'E' an empty key, 'L' a key over SEQ_KEY_MAX_LEN, 'N' a
// line with no comma and no final newline. The next rewrite (a replace or a remove) drops it.
int seqStoreAppendDamaged(char kind) {
  SeqLock lock;
  if (!onFile) return SEQ_E_IO;
  const int rc = mountLocked();
  if (rc != SEQ_OK) return rc;
  const char *line = kind == 'E' ? ",HILDAMAGED\n"
                   : kind == 'L' ? "HILDAMAGEDLONGKEY,1\n"   // 17 characters of key
                   : kind == 'N' ? "HILDAMAGEDNONL"
                                 : "HILDAMAGEDNOCOMMA\n";
  const int fd = ::open(SEQ_PATH, O_WRONLY | O_CREAT | O_APPEND, 0666);
  if (fd < 0) return errnoCode();
  SeqWriter w(fd);
  w.put(line);
  const int c = ::close(fd);
  if (w.code != SEQ_OK) return w.code;
  return c == 0 ? SEQ_OK : errnoCode();
}

const char *seqStoreError(int code) {
  switch (code) {
    case SEQ_E_FULL:   return onFile ? "the sequence store is full - see ?NVS" : "NVS write rejected";
    case SEQ_E_IO:     return onFile ? "the sequence store could not be read or written" : "NVS could not be read";
    case SEQ_E_NOMEM:  return "out of memory";
    case SEQ_E_TOOBIG: return "over 3999 characters";
    case SEQ_E_BADVAL: return "a sequence is one line, not empty, and a key has no comma";
    case SEQ_E_LIST:   return "NVS could not update the sequence list";
    default:           return "no error";
  }
}
