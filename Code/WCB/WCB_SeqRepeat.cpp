#include "WCB_RemoteTerm.h"  // Must be first — redirects Serial → WCBDebugSerial
#include "WCB_SeqRepeat.h"
#include "WCB_Storage.h"     // SEQ_KEY_MAX_LEN, seqKeyReserved, seqKeyHash, seqCurPath, recallSequenceTop, queue room
#include "WCB_SeqStore.h"    // seqStoreGet / seqStoreError
#include "WCB_Variables.h"   // evaluateIfCondition: UNTIL is IF's syntax
#include "WCB_PWM.h"         // pwmRebootPending
#include <new>               // std::nothrow

extern volatile bool rebootPending;     // WCB.ino: a restart waits for the queue to go quiet (CLAUDE.md rule 11)
extern volatile bool restartImminent;   // WCB.ino: ... and once it is imminent nothing new is queued

namespace {

struct Repeat {
  bool     used = false;
  char     key[SEQ_KEY_MAX_LEN + 1] = {0};
  uint32_t hash = 0;       // seqKeyHash(key): what a pass's commands carry as the root of their lineage
  uint32_t everyMs = 0;
  uint32_t max = 0;
  uint32_t left = 0;       // passes still to run
  uint32_t done = 0;       // passes run
  uint32_t nextAt = 0;     // millis() of the next pass
  String   until;          // the UNTIL condition, empty for none
  int      sourceID = 0;   // the ;R's source, which every pass runs as
  unsigned need = 0;       // queue slots the body took at its last try (0: not known yet, or a timed body)
  bool     waiting = false;   // a due pass is waiting for that much room
};
// The slots live on the heap from the first ;R that needs one until the last repeat ends (releaseIfIdle): held
// statically they were 288 B of RAM gone on every board, repeating or not - storage-8mb's static RAM grew 506 B, and a
// 250-token one-line restore dropped a command on 'Out of memory' once (HIL run 20261221-084901). An empty range until
// then, so every loop below walks nothing. Loop task only, like the rest of this file.
struct Slots {
  Repeat *p = nullptr;
  Repeat *begin() const { return p; }
  Repeat *end() const { return p ? p + SEQ_REPEAT_SLOTS : p; }
};
Slots reps;

void releaseIfIdle() {   // never from inside a loop over reps
  if (!reps.p) return;
  for (const Repeat &r : reps)
    if (r.used) return;
  delete[] reps.p;
  reps.p = nullptr;
}
volatile bool stopAllAsked = false;   // a ?STOP read off the loop task (seqRepeatOnStop), for the next service

const char *USAGE = "[REPEAT] Use ;R<key>,<ms>,<max>[,UNTIL,<condition>] to repeat a stored sequence, ;R<key>,STOP or "
                    ";R,STOP to stop, ;R to list.";

void endRepeat(Repeat &r, const char *why) {
  Serial.printf("[REPEAT] '%s' ended after %lu pass(es): %s.\n", r.key, (unsigned long)r.done, why);
  r.used = false;
  r.until = String();
}

void endAllForStop() {   // quiet when none runs: ?STOP has its own line
  for (Repeat &r : reps)
    if (r.used) endRepeat(r, "stopped (?STOP)");
}

Repeat *findRepeat(const String &key) {
  for (Repeat &r : reps)
    if (r.used && key.equals(r.key)) return &r;
  return nullptr;
}

// The lineage of the command being dispatched (seqCurPath, restored by loop()'s drain): does it hold h, and did it
// begin at a repeat's pass - i.e. is this ;R inside a pass, or inside a sequence a pass called? The pass marks its
// lineage (SeqPath::fromRepeat) rather than this asking whether its repeat is still running: a repeat's slot is freed
// as its last pass is queued, before the drain runs that pass, and it can be stopped (;R<self>,STOP) earlier in the
// same body or end before a ;t group of its pass fires. Read from the running repeats, any of those let ping's last
// pass start pong, and the two then restarted each other for good.
bool onLineage(uint32_t h) {
  for (uint8_t i = 0; i < seqCurPath.depth; i++)
    if (seqCurPath.key[i] == h) return true;
  return false;
}
bool inRepeatPass() { return seqCurPath.depth && seqCurPath.fromRepeat; }
const Repeat *rootRepeat() {   // the repeat this pass belongs to, while it still runs (for the line it prints)
  if (!inRepeatPass()) return nullptr;
  for (const Repeat &r : reps)
    if (r.used && r.hash == seqCurPath.key[0]) return &r;
  return nullptr;
}

// Queue room a due pass waits for: its whole body plus the reserve a nested ;C in it needs - but never more than an
// idle queue has, or a body that fits an empty queue would wait for ever.
unsigned roomWanted(const Repeat &r) {
  const unsigned want = r.need + SEQ_QUEUE_RESERVE;
  return want > COMMAND_QUEUE_SLOTS ? COMMAND_QUEUE_SLOTS : want;
}

bool parseCount(const String &s, uint32_t &out) {   // digits only, at most 9 of them
  if (!s.length() || s.length() > 9) return false;
  uint32_t v = 0;
  for (unsigned i = 0; i < s.length(); i++) {
    if (!isDigit((unsigned char)s[i])) return false;
    v = v * 10 + (uint32_t)(s[i] - '0');
  }
  out = v;
  return true;
}

void listRepeats() {
  unsigned n = 0;
  const uint32_t now = millis();
  for (const Repeat &r : reps) {
    if (!r.used) continue;
    n++;
    int32_t dueIn = (int32_t)(r.nextAt - now);
    if (dueIn < 0) dueIn = 0;
    Serial.printf("[REPEAT] '%s': every %lu ms, %lu of %lu passes run, ", r.key, (unsigned long)r.everyMs,
                  (unsigned long)r.done, (unsigned long)r.max);
    if (r.waiting)
      Serial.printf("the next waiting for %u free slots in the command queue (%u now)", roomWanted(r),
                    commandQueueSpaces());
    else
      Serial.printf("the next in %ld ms", (long)dueIn);
    Serial.printf("%s%s\n", r.until.length() ? ", until " : "", r.until.c_str());
  }
  if (!n) Serial.println("[REPEAT] No repeats running.");
}

}  // namespace

unsigned seqRepeatCount() {
  unsigned n = 0;
  for (const Repeat &r : reps) n += r.used;
  return n;
}

void seqRepeatCommand(const String &message, int sourceID) {
  // Every command is dispatched by loop()'s drain, and seqCurPath (the lineage the rules below read) is loop-task only.
  if (!seqOnLoopTask()) {
    Serial.println("[REPEAT] ;R runs from the command queue only - not started.");
    return;
  }
  String rest = message.substring(1);   // past the R
  rest.trim();
  if (!rest.length()) {
    listRepeats();
    return;
  }
  const int c = rest.indexOf(',');
  String key = c < 0 ? rest : rest.substring(0, c);
  key.trim();
  String args = c < 0 ? String() : rest.substring(c + 1);
  args.trim();

  if (args.equalsIgnoreCase("STOP")) {   // STOP is allowed from anywhere, a repeat's own sequence included
    if (!key.length()) {
      unsigned n = 0;
      for (Repeat &r : reps)
        if (r.used) {
          endRepeat(r, "stopped (;R,STOP)");
          n++;
        }
      if (!n) Serial.println("[REPEAT] No repeats running.");
    } else if (Repeat *r = findRepeat(key)) {
      endRepeat(*r, "stopped");
    } else {
      Serial.printf("[REPEAT] '%s' is not repeating.\n", key.c_str());
    }
    return;
  }
  if (!key.length() || !args.length()) {
    Serial.println(USAGE);
    return;
  }
  if (key.length() > SEQ_KEY_MAX_LEN || seqKeyReserved(key)) {
    Serial.printf("No command stored under key: '%s'\n", key.c_str());
    return;
  }

  // <ms>,<max>[,UNTIL,<condition>] - the condition is the rest, commas and all (a=1,AND,b=2).
  const int c1 = args.indexOf(',');
  if (c1 < 0) {
    Serial.println(USAGE);
    return;
  }
  String msText = args.substring(0, c1);
  msText.trim();
  String tail = args.substring(c1 + 1);
  const int c2 = tail.indexOf(',');
  String maxText = c2 < 0 ? tail : tail.substring(0, c2);
  maxText.trim();
  String cond;
  if (c2 >= 0) {
    String more = tail.substring(c2 + 1);
    more.trim();
    const int c3 = more.indexOf(',');
    String word = c3 < 0 ? more : more.substring(0, c3);
    word.trim();
    if (c3 >= 0) cond = more.substring(c3 + 1);
    cond.trim();
    if (!word.equalsIgnoreCase("UNTIL") || !cond.length()) {
      Serial.println(USAGE);
      return;
    }
  }
  uint32_t everyMs = 0, maxPasses = 0;
  if (!parseCount(msText, everyMs) || everyMs < SEQ_REPEAT_MIN_MS || everyMs > SEQ_REPEAT_MAX_MS) {
    Serial.printf("[REPEAT] The interval is %u to %lu ms, not '%s' - '%s' not started.\n", (unsigned)SEQ_REPEAT_MIN_MS,
                  (unsigned long)SEQ_REPEAT_MAX_MS, msText.c_str(), key.c_str());
    return;
  }
  if (!parseCount(maxText, maxPasses) || maxPasses < 1 || maxPasses > SEQ_REPEAT_MAX_PASSES) {
    Serial.printf("[REPEAT] The most passes is 1 to %u, not '%s' - '%s' not started.\n", (unsigned)SEQ_REPEAT_MAX_PASSES,
                  maxText.c_str(), key.c_str());
    return;
  }

  // Two repeats that re-arm each other would never end: no sequence repeats itself, and nothing a repeat's pass runs
  // (its sequence, one it calls, a ;t group of either) starts one - even after that repeat has ended.
  const uint32_t h = seqKeyHash(key);
  if (onLineage(h)) {
    Serial.printf("[REPEAT] '%s' cannot repeat itself from inside its own run - not started.\n", key.c_str());
    return;
  }
  if (inRepeatPass()) {
    if (const Repeat *root = rootRepeat())
      Serial.printf("[REPEAT] '%s' is repeating, and a repeated sequence cannot start a repeat - '%s' not started.\n",
                    root->key, key.c_str());
    else
      Serial.printf("[REPEAT] This ;R comes from a repeat's pass, and a repeated sequence cannot start a repeat - '%s' "
                    "not started.\n", key.c_str());
    return;
  }

  // The sequence must exist now; a pass that later finds it gone ends the repeat.
  bool timed = false;
  {
    String value;
    const int got = seqStoreGet(key, value);
    if (got < 0) {
      Serial.printf("[REPEAT] Could not read sequence '%s' (%s) - not started.\n", key.c_str(), seqStoreError(got));
      return;
    }
    if (got == SEQ_NOTFOUND || value.isEmpty()) {
      Serial.printf("No command stored under key: '%s'\n", key.c_str());
      return;
    }
    timed = chainHasTimerToken(value) && !chainCarriesValueVerb(value);
  }

  Repeat *r = findRepeat(key);
  if (cond.length()) {
    bool bad = false;
    const bool holds = evaluateIfCondition(cond, bad);
    if (bad) {   // evaluateIfCondition said why, on the line above
      Serial.printf("[REPEAT] UNTIL %s is not a condition - '%s' not started.\n", cond.c_str(), key.c_str());
      return;
    }
    if (holds) {
      if (r) endRepeat(*r, "restarted with an UNTIL that already holds");
      Serial.printf("[REPEAT] '%s': UNTIL %s already holds - no passes.\n", key.c_str(), cond.c_str());
      return;
    }
  }
  const bool restart = r != nullptr;
  if (!r && !reps.p) {
    reps.p = new (std::nothrow) Repeat[SEQ_REPEAT_SLOTS];
    if (!reps.p) {
      Serial.printf("[REPEAT] Not enough memory for the repeat slots - '%s' not started.\n", key.c_str());
      return;
    }
  }
  if (!r)
    for (Repeat &s : reps)
      if (!s.used) {
        r = &s;
        break;
      }
  if (!r) {
    Serial.printf("[REPEAT] %u repeats are running already; stop one first (;R<key>,STOP) - '%s' not started.\n",
                  (unsigned)SEQ_REPEAT_SLOTS, key.c_str());
    return;
  }
  r->used = true;
  strncpy(r->key, key.c_str(), SEQ_KEY_MAX_LEN);
  r->key[SEQ_KEY_MAX_LEN] = '\0';
  r->hash = h;
  r->everyMs = everyMs;
  r->max = maxPasses;
  r->left = maxPasses;
  r->done = 0;
  r->until = cond;
  r->sourceID = sourceID;
  r->need = 0;
  r->waiting = false;
  r->nextAt = millis();   // the first pass at the next service, this loop()
  Serial.printf("[REPEAT] '%s' %s: every %lu ms, at most %lu passes%s%s.\n", r->key, restart ? "restarted" : "started",
                (unsigned long)everyMs, (unsigned long)maxPasses, cond.length() ? ", until " : "", cond.c_str());
  if (timed)
    Serial.printf("[REPEAT] '%s' has delays of its own (;t): the board runs one timed chain at a time, so each pass "
                  "replaces the one running then.\n", r->key);
}

void seqRepeatOnStop(const SeqPath &from) {
  if (from.depth && from.fromRepeat) return;   // a pass's own ?STOP: the chain only
  if (!seqOnLoopTask()) {
    stopAllAsked = true;
    return;
  }
  stopAllAsked = false;
  endAllForStop();
}

void seqRepeatService() {
  if (stopAllAsked) {   // a typed ?STOP, before any pass runs
    stopAllAsked = false;
    endAllForStop();
  }
  // A restart waits for a quiet queue (CLAUDE.md rule 11): no new passes while one is pending. They end with it.
  if (rebootPending || pwmRebootPending || restartImminent) return;
  for (Repeat &r : reps) {
    if (!r.used || (int32_t)(millis() - r.nextAt) < 0) continue;
    if (r.until.length() && evaluateIfCondition(r.until)) {
      const String why = "UNTIL " + r.until + " holds";
      endRepeat(r, why.c_str());
      continue;
    }
    // A busy queue: this pass waits, and is not counted. Room for the whole body, known from the last try - other work
    // queued at this moment (another repeat's pass, a ;t group, a paste the serial task is still queuing) must not
    // end a repeat whose body fits an idle queue.
    if (commandQueueSpaces() < roomWanted(r)) {
      r.waiting = true;
      continue;
    }
    // A top-level run with a fresh lineage (outside a dispatch the depth is 0 already: loop()'s drain), marked as a
    // pass so nothing it runs can start a repeat.
    seqCurPath = SeqPath{};
    seqCurPath.fromRepeat = true;
    unsigned need = 0;
    const SeqRecall got = recallSequenceTop(String(r.key), r.sourceID, &need);
    seqCurPath = SeqPath{};
    if (got == SEQ_RECALL_NOROOM) {
      if (need > COMMAND_QUEUE_SLOTS) {   // it can never fit
        Serial.printf("[REPEAT] '%s' has %u commands and the command queue holds %u. Split it with ;T, or into smaller "
                      "sequences.\n", r.key, need, (unsigned)COMMAND_QUEUE_SLOTS);
        endRepeat(r, "its sequence is too big for the command queue");
      } else {
        r.need = need;
        r.waiting = true;
      }
      continue;
    }
    if (got != SEQ_RECALL_RAN) {
      endRepeat(r, "a pass did not run (the line above says why)");
      continue;
    }
    r.need = need;
    r.waiting = false;
    r.done++;
    if (--r.left == 0) {
      endRepeat(r, "its most passes");
      continue;
    }
    r.nextAt += r.everyMs;
    if ((int32_t)(millis() - r.nextAt) >= 0) r.nextAt = millis() + r.everyMs;   // late or held: no catching up
  }
  releaseIfIdle();
}
