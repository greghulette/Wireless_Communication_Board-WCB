#pragma once
// ════════════════════════════════════════════════════════════════════════════
//  WCB Sequence Store — where stored sequences (?SEQ,SAVE) live
//
//  ONE FILE, not NVS. The sequences are the lines of /seqs ("<key>,<value>\n", in
//  save order) in a LittleFS on a data partition nothing else on a WCB uses. In NVS
//  they shared the 20 KB settings store with every other setting (about 50 typical
//  sequences fitted).
//
//  TWO PARTITIONS, ONE STORE. A board flashed with the 8 MB table
//  (Code/bin/partitions_8MB.csv, which only the Wizard's flasher writes, on a chip
//  of 8 MB or more) has "wcbfs", 4 MB above 0x400000: the LARGE store, up to
//  SEQ_FILE_MAX_LARGE bytes and SEQ_COUNT_MAX_LARGE sequences. Every other board -
//  min_spiffs, from an OTA, the Arduino IDE, an older Wizard or Intellex - keeps
//  the SMALL store on min_spiffs's 128 KB "spiffs", up to SEQ_FILE_MAX bytes. The
//  first boot that opens wcbfs moves the small store's file into it and deletes
//  the old one once it reads back the same (moveSmallStoreIn). A small-store file
//  found beside a large one again (a board flashed back to min_spiffs and up
//  again, or a boot that could not open wcbfs) is newer, so it wins every key both
//  hold.
//
//  ONE FILE on purpose. A save of a NEW key appends one line (LittleFS commits a
//  write only at close, so a reset mid-append leaves the file as it was). Replacing
//  or removing a sequence writes the whole file to /seqs.tmp and renames it over
//  /seqs, so a reset leaves the old store or the new one, never half of each. That
//  copy needs room for a second file - one reason SEQ_FILE_MAX is under half the
//  small partition: a full store can still remove a sequence. The same copy is why
//  a replace on a full large store takes several times as long as on a full small
//  one: it writes up to 120 KB, not 32. A recall, a ?backup walk and
//  the inventory hash are each one sequential read. The key list keeps the old
//  key_list format ("k1,k2,...,") and order, so the inventory hash peers compare is
//  byte-identical across the move from NVS.
//
//  MOUNTED FOR EACH CALL, NOT BETWEEN CALLS. A mount holds ~1.7 KB of heap and an
//  open file ~0.7 KB more: on a classic ESP32 hosting its access point that is a
//  tenth of what is free (CLAUDE.md rule 14). Each call mounts (~12 ms) and unmounts
//  as it returns. Held mounted for 3 s after a call, the store cost a 250-token
//  one-line restore four tokens to "Out of memory while enqueuing command!" (HIL
//  backup.one_line_restore, run 20260929-194057): the ?backup just before it had
//  mounted the store. Below SEQ_MIN_FREE_HEAP free it refuses to mount
//  (SEQ_E_NOMEM): the radio's buffers come first (rule 16). Call it from task
//  context only - never the ESP-NOW receive callback (rule 11).
//
//  THE SETTINGS STORE STILL DECIDES WHEN SEQUENCES ARE ERASED. A factory reset that
//  blanks only NVS (the Wizard's) takes stored_cmds/seq_mig_done with it, and a boot
//  that finds the file but not that marker clears the file too. ?ERASE,NVS and
//  ?SEQ,CLEAR,ALL clear both.
//
//  NVS FALLBACK. If the partition will not mount at boot (no "spiffs" partition, the
//  last boot crashed while mounting it, or ?DEBUG,SEQNVS asked for it), the store
//  runs on the old NVS layout ("stored_cmds": key_list + one string per key) for that
//  boot. Every boot that mounts moves whatever NVS still lists into the file (NVS
//  wins a key both hold: it only holds one while the file exists when a fallback
//  boot or an older firmware saved it, which is newer), and removes it from NVS once
//  read back from the file.
// ════════════════════════════════════════════════════════════════════════════
#include <Arduino.h>
#include <functional>

enum : int {
  SEQ_OK        = 0,
  SEQ_NOTFOUND  = 1,
  SEQ_E_FULL    = -1,   // no room: the file would pass its byte or count cap or the partition is full, or NVS refused it
  SEQ_E_IO      = -2,   // a read or write failed, or the store will not mount
  SEQ_E_NOMEM   = -3,   // the heap could not hold the mount or a value
  SEQ_E_TOOBIG  = -4,   // a value over SEQ_VALUE_MAX
  SEQ_E_BADVAL  = -5,   // an empty value, or a line break in the key or value (the file is one sequence per line)
  SEQ_E_LIST    = -6,   // NVS fallback only: the value was removed but the key list could not be rewritten
};

// What NVS held (4000 bytes with the NUL). Kept, so nothing downstream - a recall's queue reserve, a relayed
// SEQVAL, the Wizard - ever sees a longer sequence than it did.
#define SEQ_VALUE_MAX 3999
// The most the SMALL store's file may hold. Two limits meet here. Replacing or removing a sequence writes a second copy
// of the file, so it must stay under half the 128 KB partition. And a config pull carries at most 64 parts of 2880 bytes
// (184,320 characters, CFGP_MAX_PARTS in WCB_ConfigParts.h), with every sequence riding it as a ^?SEQ,SAVE token (its
// line + 10) beside every other setting: a full store of the shortest sequences (6,572 of them) makes 98,488 characters
// of config, which the 16 parts the pull carried until 2026-10-23 (46,080) did not. Raise one, re-derive the other
// (docs/MGMT_RELAY.md §10). A few hundred typical sequences - NVS held about 50.
#define SEQ_FILE_MAX  (32 * 1024)

// The LARGE store (wcbfs, 4 MB). The partition is no limit here; the config pull is. A full config must still pull in
// 64 parts (184,320): a store of B bytes and N sequences rides it as B + 10*N characters, beside variables (3,700) and
// every other setting (under 40,000). So it is capped on BOTH: 122,880 + 10,000 + 43,700 = 176,580, 7,740 to spare. A
// byte cap alone could not hold that bound - the shortest lines are 5 bytes and 15 characters in the pull - so the
// count cap is what lets the bytes go this high: about four times the small store, some 580 sequences of 200
// characters. A store moved in over the count (more than 1000 of the shortest, so at most 32 KB) refuses every save
// that would grow it until removals bring it under. Raise either, or CFGP_MAX_PARTS, and re-derive this.
#define SEQ_FILE_MAX_LARGE  (120 * 1024)
#define SEQ_COUNT_MAX_LARGE 1000

void   seqStoreBegin();          // setup(), before migrateOldStoredCommands(): mount, move NVS sequences in, report
bool   seqStoreOnFile();         // false when NVS backs the store this boot
// This boot's caps: SEQ_FILE_MAX_LARGE / SEQ_COUNT_MAX_LARGE on wcbfs, SEQ_FILE_MAX / 0 (no count cap) on spiffs, 0 / 0
// on the NVS fallback. ?version prints them (seqStoreVersionLine), which is how the Wizard knows which store it is.
size_t   seqStoreMaxBytes();
unsigned seqStoreMaxCount();
void     seqStoreVersionLine();  // "Sequence store: <bytes> bytes[, <count> sequences] (partition <label>)", or the fallback
int    seqStoreKeyList(String &list);                        // "k1,k2,...," in save order
// fn(key, len) for every sequence's key in save order, no value read and no list held: the names reply and ?SEQ,NAMES
// (a few hundred keys are more text than a classic board can copy twice). Return false to stop. SEQ_OK when the walk
// reached the end (or fn stopped it), else SEQ_E_*. ?DEBUG,FAULT,SEQREAD fails it, once.
int    seqStoreForEachKey(const std::function<bool(const char *key, size_t len)> &fn);
int    seqStoreGet(const String &key, String &value);        // SEQ_OK / SEQ_NOTFOUND / SEQ_E_*
int    seqStorePut(const String &key, const String &value);  // a new key goes last; an existing one keeps its place
int    seqStorePut(const String &key, const char *value, size_t len);   // the same, the value read in place: no copy
int    seqStoreRemove(const String &key);                    // SEQ_OK / SEQ_NOTFOUND / SEQ_E_*
int    seqStoreClear();          // every sequence, in the file and in NVS
// fn(key, value) for every sequence in save order; return false to stop. value is empty when it could not be held in
// memory (a stored value never is): that one is lost to the caller. Returns SEQ_OK when the walk reached the end (or
// fn stopped it), else SEQ_E_* - and what fn did not see is lost too. fn must not change the store.
int    seqStoreForEach(const std::function<bool(const char *key, const String &value)> &fn);
// FNV-1a 32 over the key list, then each value, each followed by a 0xFF separator (sequenceInventoryHash).
int    seqStoreHash(uint32_t &hash);
bool   seqListHas(const String &list, const String &key);   // is key an entry of a "k1,k2,...," list
void   seqStoreReport();         // ?NVS: one "Sequences: ..." line
void   seqStoreForceNvsNextBoot();          // ?DEBUG,SEQNVS: the next boot runs on the NVS fallback (a test knob)
int    seqStoreAppendDamaged(char kind);    // ?DEBUG,FAULT,SEQDAMAGE: a raw damaged record at the end (a test knob)
const char *seqStoreError(int code);        // a short reason for a SEQ_E_* code, for messages
