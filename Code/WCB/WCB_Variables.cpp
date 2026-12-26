#include "WCB_RemoteTerm.h"   // must be first — redirects Serial -> WCBDebugSerial
#include "WCB_Variables.h"
#include "WCB_Fault.h"    // ?DEBUG,FAULT,VARNVS test knob
#include <Preferences.h>

extern char        LocalFunctionIdentifier;
extern char        CommandCharacter;
extern bool        debugEnabled;   // ?DEBUG,ON — gates the runtime ;V set-confirmation echo

// Dedicated NVS handle for variables. Using our OWN Preferences object (rather
// than the shared global) means our begin()/end() can never collide with a
// shared object that some other module left "started" -- Arduino's
// Preferences::begin() silently fails (returns false, no-op) if the object is
// already started, which would send our read/write to the wrong namespace.
static Preferences varPrefs;

// ---------------------------------------------------------------------------
//  RAM mirror. Sparse array indexed by slot; `used` marks live entries.
//  Persisted to NVS as a single newline-delimited "name=value" blob under
//  key "blob" in namespace "wcb_vars" (simple, no NVS iteration needed).
// ---------------------------------------------------------------------------
struct WcbVar {
  char    name[WCB_VAR_NAME_MAX + 1];
  int32_t value;
  bool    used;
  bool    persist;   // false = RAM-only (e.g. live Maestro telemetry) — never written to NVS
};
static WcbVar vars[WCB_MAX_VARIABLES];
static int    varCount = 0;

// ---- small helpers ------------------------------------------------------
static int findVarSlot(const String &name) {            // case-sensitive exact match
  for (int i = 0; i < WCB_MAX_VARIABLES; i++)
    if (vars[i].used && name.equals(vars[i].name)) return i;
  return -1;
}
static int findFreeSlot() {
  for (int i = 0; i < WCB_MAX_VARIABLES; i++) if (!vars[i].used) return i;
  return -1;
}
// Reclaim one RAM-only (telemetry) slot so a new variable can be created. Persistent vars
// are NEVER evicted — this stops accumulated Maestro get-telemetry from starving persistent
// ;V / ?VAR vars (and config-restore) out of the shared fixed table.
static int evictOneRamSlot() {
  for (int i = 0; i < WCB_MAX_VARIABLES; i++)
    if (vars[i].used && !vars[i].persist) { vars[i].used = false; varCount--; return i; }
  return -1;
}

// Comma-separated field, 0-based, trimmed; "" if absent.
static String vField(const String &s, int idx) {
  int start = 0;
  for (int i = 0; i < idx; i++) {
    int c = s.indexOf(',', start);
    if (c < 0) return "";
    start = c + 1;
  }
  int end = s.indexOf(',', start);
  String v = (end < 0) ? s.substring(start) : s.substring(start, end);
  v.trim();
  return v;
}

// Reserved because ?VAR,CLEAR,<this> means 'clear everything'. Kept OUT of
// isValidVariableName on purpose: loadVariables() runs that over NVS at boot, and rejecting
// there would silently drop a legacy variable actually named 'all' - along with any chance of
// clearing it. New ones simply cannot be created.
bool isReservedVariableName(const String &name) {
  String u = name; u.toUpperCase();
  return u == "ALL";
}

bool isValidVariableName(const String &name) {
  int n = name.length();
  if (n < 1 || n > WCB_VAR_NAME_MAX) return false;
  for (int i = 0; i < n; i++) {
    char c = name[i];
    bool ok = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
              (c >= '0' && c <= '9') || (c == '_');
    if (!ok) return false;
  }
  return true;
}

// ---- NVS persistence ----------------------------------------------------
// True when NVS now holds what RAM holds. putString returns the bytes written, 0 on a failed write - and 0 for an empty
// blob too, so an empty store removes the key instead (a remove needs no free space, so the last clear works on a full
// NVS). Callers that report success check this: ?VAR,SET's '[persistent]' line is the Wizard's push ACK, and it used to
// print after a write a full NVS had refused, so the value was gone at the next boot (WCB coverage re-scan #13).
static bool saveVarsToNVS() {
  String blob;
  for (int i = 0; i < WCB_MAX_VARIABLES; i++) {
    if (!vars[i].used || !vars[i].persist) continue;   // RAM-only vars never touch flash
    blob += vars[i].name;
    blob += '=';
    blob += String((long)vars[i].value);
    blob += '\n';
  }
  if (faultVarNvs.take() || !varPrefs.begin("wcb_vars", false)) {   // ?DEBUG,FAULT,VARNVS: this open fails, once
    Serial.println("[VAR] ERROR: could not open NVS (wcb_vars) to save");
    return false;
  }
  bool ok = blob.length() ? varPrefs.putString("blob", blob) == blob.length()
                          : (!varPrefs.isKey("blob") || varPrefs.remove("blob"));
  varPrefs.end();
  if (!ok)
    Serial.println("[VAR] ERROR: NVS write failed (see ?NVS) -- variables NOT saved");
  return ok;
}

void loadVariables() {
  for (int i = 0; i < WCB_MAX_VARIABLES; i++) vars[i].used = false;
  varCount = 0;

  // begin() read-only returns false if the namespace has never been written
  // (no variables saved yet) -- that's a normal first boot, not an error.
  if (!varPrefs.begin("wcb_vars", true)) {
    return;
  }
  String blob = varPrefs.getString("blob", "");
  varPrefs.end();

  int start = 0;
  while (start < (int)blob.length()) {
    int nl = blob.indexOf('\n', start);
    String line = (nl < 0) ? blob.substring(start) : blob.substring(start, nl);
    line.trim();
    if (line.length()) {
      int eq = line.indexOf('=');
      if (eq > 0) {
        String nm = line.substring(0, eq); nm.trim();
        int32_t v = (int32_t)line.substring(eq + 1).toInt();
        int slot = findFreeSlot();
        if (slot >= 0 && isValidVariableName(nm)) {
          strncpy(vars[slot].name, nm.c_str(), WCB_VAR_NAME_MAX);
          vars[slot].name[WCB_VAR_NAME_MAX] = '\0';
          vars[slot].value   = v;
          vars[slot].used    = true;
          vars[slot].persist = true;   // anything loaded from NVS is persistent
          varCount++;
        }
      }
    }
    if (nl < 0) break;
    start = nl + 1;
  }
  if (varCount) Serial.printf("[VAR] Loaded %d variable(s)\n", varCount);
}

// ---- core store ---------------------------------------------------------
static bool setVariableImpl(const String &name, int32_t value, bool persist) {
  if (!isValidVariableName(name)) return false;
  int idx = findVarSlot(name);
  const bool created = (idx < 0);
  if (idx < 0) {
    idx = findFreeSlot();
    if (idx < 0) idx = evictOneRamSlot();   // table full → recycle a RAM/telemetry slot so a
                                            // persistent var (or fresh telemetry) is never starved
    if (idx < 0) {
      Serial.printf("[VAR] table full (%d persistent vars) — cannot create '%s'\n",
                    WCB_MAX_VARIABLES, name.c_str());
      return false;
    }
    strncpy(vars[idx].name, name.c_str(), WCB_VAR_NAME_MAX);
    vars[idx].name[WCB_VAR_NAME_MAX] = '\0';
    vars[idx].used = true;
    varCount++;
  } else if (!persist && vars[idx].persist) {
    // A RAM-only set must NEVER demote an existing PERSISTENT variable to RAM-only — that
    // would drop it from NVS on the next save and from backups. Refuse (e.g. live Maestro
    // telemetry whose name collides with a user ;V variable): keep the persistent var intact.
    return false;
  } else if (vars[idx].value == value && vars[idx].persist == persist) {
    // Unchanged (value AND persistence) — skip the NVS commit entirely. Every save
    // rewrites the whole variable blob to flash (loop() stalls ms per write +
    // erase-cycle wear on the 20 KB NVS partition), so repeated identical sets from
    // sequences (or live telemetry polls) must not touch flash. RAM mirror is already
    // correct.
    return true;
  }
  const int32_t oldValue   = vars[idx].value;
  const bool    oldPersist = vars[idx].persist;
  vars[idx].value   = value;
  vars[idx].persist = persist;
  if (persist && !saveVarsToNVS()) {   // RAM-only sets never write flash
    // Not saved: put RAM back to what the next boot would load, so the variable reads what it will be.
    if (created) {
      vars[idx].used = false;
      varCount--;
    } else {
      vars[idx].value   = oldValue;
      vars[idx].persist = oldPersist;
    }
    return false;
  }
  return true;
}

// Persistent set (?VAR,SET, backup restore, and the ;VP promote path): RAM mirror + NVS.
// Promotes an existing volatile variable to persistent.
bool setVariable(const String &name, int32_t value) {
  return setVariableImpl(name, value, true);
}

// RAM-only set (live Maestro get-replies): readable by IF/;V, never persisted, gone on
// reboot. Safe to poll at any rate — no flash wear. See WCB_Maestro get-query handling.
bool setVariableRAM(const String &name, int32_t value) {
  return setVariableImpl(name, value, false);
}

int32_t getVariable(const String &name, int32_t defVal) {
  int idx = findVarSlot(name);
  return (idx < 0) ? defVal : vars[idx].value;
}

bool variableExists(const String &name) { return findVarSlot(name) >= 0; }

bool clearVariable(const String &name) {
  int idx = findVarSlot(name);
  if (idx < 0) return false;
  vars[idx].used = false;
  varCount--;
  if (vars[idx].persist && !saveVarsToNVS()) {   // a RAM-only variable has nothing in NVS to rewrite
    vars[idx].used = true;                        // NVS still holds it and a boot would bring it back: keep it
    varCount++;
    return false;
  }
  return true;
}

void clearAllVariables() {
  for (int i = 0; i < WCB_MAX_VARIABLES; i++) vars[i].used = false;
  varCount = 0;
  saveVarsToNVS();
}

// ---- ;V,<name>,<value|verb>[,<amount>]  /  ;VP,<name>,...  ---------------
//  ;V  = VOLATILE (RAM-only, the default): no flash write on value churn, gone on
//        reboot. Safe to hammer from a sequence/feed at any rate.
//  ;VP = PERSISTENT (saved to NVS): survives reboot, in ?backup.
//  The comma after V / VP is REQUIRED — the old no-comma ";Vname" shorthand is gone.
void processSetVariable(const String &message) {
  String m = message; m.trim();

  // Persistence comes from the COMMAND, not a field: "VP," -> persistent, "V," -> volatile.
  bool cmdPersist;
  String body;
  if (m.length() >= 3 && (m[1] == 'P' || m[1] == 'p') && m[2] == ',') {
    cmdPersist = true;  body = m.substring(3);
  } else if (m.length() >= 2 && m[1] == ',') {
    cmdPersist = false; body = m.substring(2);
  } else {
    Serial.printf("[VAR] usage: %cV,<name>,<value>  (volatile)  |  %cVP,<name>,<value>  (persistent)\n",
                  CommandCharacter, CommandCharacter);
    return;
  }
  body.trim();

  String name = vField(body, 0);
  String f1   = vField(body, 1);
  String f2   = vField(body, 2);
  const char *verb = cmdPersist ? "VP" : "V";

  if (!isValidVariableName(name)) {
    Serial.printf("[VAR] Invalid name '%s' — 1-%d chars, letters/digits/underscore only\n",
                  name.c_str(), WCB_VAR_NAME_MAX);
    return;
  }
  if (isReservedVariableName(name)) {
    Serial.printf("[VAR] '%s' is reserved: %cVAR,CLEAR,ALL clears the whole table\n",
                  name.c_str(), LocalFunctionIdentifier);
    return;
  }
  if (f1.length() == 0) {
    Serial.printf("[VAR] %c%s needs a value: %c%s,%s,<int|true|false|TOGGLE|INC[,n]|DEC[,n]>\n",
                  CommandCharacter, verb, CommandCharacter, verb, name.c_str());
    return;
  }

  String f1U = f1; f1U.toUpperCase();
  int32_t cur = getVariable(name, 0);
  int32_t newVal;

  if (f1U == "TOGGLE")      newVal = (cur != 0) ? 0 : 1;
  else if (f1U == "TRUE")   newVal = 1;
  else if (f1U == "FALSE")  newVal = 0;
  else if (f1U == "INC" || f1U == "DEC") {
    int32_t amt = (f2.length()) ? (int32_t)f2.toInt() : 1;
    newVal = (f1U == "INC") ? (cur + amt) : (cur - amt);
  } else {
    newVal = (int32_t)f1.toInt();   // integer literal (non-numeric -> 0)
  }

  // Persistence rule: ;VP forces persistent (creating OR promoting a volatile var).
  // ;V keeps an EXISTING variable's current persistence and makes NEW ones volatile —
  // so a plain ;V never silently drops a persistent variable's NVS backing, and the
  // unaware "counter in a tight loop" case stays RAM-only and never wears the flash.
  int slot = findVarSlot(name);
  bool effPersist = cmdPersist ? true : (slot >= 0 ? vars[slot].persist : false);

  // The ;V/;VP set-confirmation echo is DEBUG-ONLY (?DEBUG,ON). ;V is a routine runtime
  // command — a controller (NaviCore) re-broadcasting ;V,MODE,{mode} every 60 s would
  // otherwise print a line a minute forever, and it isn't debug the user asked for. Off
  // by default (silent); enable debugging to watch variables change. (setVariableImpl is
  // still called unconditionally — only the echo is gated.)
  if (setVariableImpl(name, newVal, effPersist) && debugEnabled)
    Serial.printf("[VAR] %s = %ld  [%s]\n", name.c_str(), (long)newVal,
                  effPersist ? "persistent" : "volatile");
}

// ---- ?VAR,...  (args = text after "VAR") --------------------------------
static void listVariables() {
  Serial.println("---- Variables ----");
  if (varCount == 0) { Serial.println("  (none)"); return; }
  for (int i = 0; i < WCB_MAX_VARIABLES; i++)
    if (vars[i].used) Serial.printf("  %s = %ld  [%s]\n", vars[i].name, (long)vars[i].value,
                                    vars[i].persist ? "persistent" : "volatile");
  Serial.printf("  %d/%d used\n", varCount, WCB_MAX_VARIABLES);
}

void processVarConfig(const String &args) {
  String a = args; a.trim();
  // tolerate a leading comma (?VAR,LIST -> ",LIST")
  if (a.length() && a[0] == ',') a = a.substring(1);
  a.trim();
  String aU = a; aU.toUpperCase();

  if (a.length() == 0 || aU == "LIST") { listVariables(); return; }

  // ?VAR,SET,<name>,<value>  — create/update with an absolute value.
  // (Runtime ;V also creates; this gives the ?VAR family a create/edit verb,
  //  and is what the Tools-page variable manager uses. Absolute only — no
  //  TOGGLE/INC/DEC here; those are runtime mutations via ;V.)
  if (aU.startsWith("SET")) {
    String name = vField(a, 1);
    String vStr = vField(a, 2);
    if (!isValidVariableName(name)) {
      Serial.printf("[VAR] Invalid name '%s' — 1-%d chars, letters/digits/underscore only\n",
                    name.c_str(), WCB_VAR_NAME_MAX);
      return;
    }
    if (isReservedVariableName(name)) {
      Serial.printf("[VAR] '%s' is reserved: %cVAR,CLEAR,ALL clears the whole table\n",
                    name.c_str(), LocalFunctionIdentifier);
      return;
    }
    if (!vStr.length()) {
      Serial.printf("[VAR] Usage: %cVAR,SET,<name>,<value>\n", LocalFunctionIdentifier);
      return;
    }
    String vU = vStr; vU.toUpperCase();
    int32_t v = (vU == "TRUE") ? 1 : (vU == "FALSE") ? 0 : (int32_t)vStr.toInt();
    // ?VAR,SET is a deliberate config/tool command (not the mesh ;V spam path), and this
    // echo is the Wizard's push-ack line (sendAndAwaitIdle waits for it), so it ALWAYS
    // prints — do not gate it behind debug.
    if (setVariable(name, v)) Serial.printf("[VAR] %s = %ld  [persistent]\n", name.c_str(), (long)v);
    return;
  }

  if (aU.startsWith("GET")) {
    String name = vField(a, 1);
    if (!name.length()) { Serial.printf("[VAR] Usage: %cVAR,GET,<name>\n", LocalFunctionIdentifier); return; }
    if (!variableExists(name)) { Serial.printf("[VAR] '%s' is not set (reads as 0)\n", name.c_str()); return; }
    Serial.printf("[VAR] %s = %ld\n", name.c_str(), (long)getVariable(name, 0));
    return;
  }

  if (aU.startsWith("CLEAR")) {
    String target = vField(a, 1);
    String targetU = target; targetU.toUpperCase();
    // An existing variable of that exact name wins: a board carrying a legacy 'all' (created
    // before the name was reserved) must still be able to clear it rather than wipe the table.
    if (targetU == "ALL" && findVarSlot(target) < 0) {
      clearAllVariables(); Serial.println("[VAR] All variables cleared"); return;
    }
    if (!target.length()) { Serial.printf("[VAR] Usage: %cVAR,CLEAR,<name|ALL>\n", LocalFunctionIdentifier); return; }
    if (!variableExists(target)) Serial.printf("[VAR] '%s' not found\n", target.c_str());
    else if (clearVariable(target)) Serial.printf("[VAR] Cleared '%s'\n", target.c_str());
    // else saveVarsToNVS printed why, and the variable is still set
    return;
  }

  Serial.printf("[VAR] Unknown. Use: %cVAR,LIST | SET,<name>,<value> | GET,<name> | CLEAR,<name|ALL>\n",
                LocalFunctionIdentifier);
}

// ---- IF evaluator -------------------------------------------------------
// The right side of a condition: an integer (an optional sign, then 1-10 digits, within int32), or TRUE / FALSE in any
// case, which ;V stores as 1 and 0. Anything else is malformed. It used to go through toInt(), which reads what it
// cannot parse as 0: UNTIL,lift==1 tested lift == 0 (the first = is the operator, "=1" read as 0), and so did lift=true,
// though ;V,lift,true stores 1.
static bool parseConditionValue(const String &s, int32_t &out) {
  String u = s; u.toUpperCase();
  if (u == "TRUE")  { out = 1; return true; }
  if (u == "FALSE") { out = 0; return true; }
  unsigned i = 0;
  bool neg = false;
  if (i < s.length() && (s[i] == '+' || s[i] == '-')) neg = s[i++] == '-';
  if (i == s.length() || s.length() - i > 10) return false;
  int64_t v = 0;
  for (; i < s.length(); i++) {
    if (!isDigit((unsigned char)s[i])) return false;
    v = v * 10 + (s[i] - '0');
  }
  if (neg) v = -v;
  if (v < INT32_MIN || v > INT32_MAX) return false;
  out = (int32_t)v;
  return true;
}

// One condition: "<name><op><value>", op = =  !=  <  >  <=  >=, value as parseConditionValue reads it.
// bad=true means the TERM was malformed, which is not the same as evaluating false. The caller
// must fail the whole expression: folding a malformed term in as plain false let
// `IF,junk,OR,x=1` run the gated command, the opposite of the fail-safe WCB_Variables.h promises.
static bool evalOneCondition(const String &cond, bool &bad) {
  int p = -1; String op;
  for (int i = 0; i < (int)cond.length(); i++) {
    char c  = cond[i];
    char c2 = (i + 1 < (int)cond.length()) ? cond[i + 1] : 0;
    if (c == '<' && c2 == '=') { op = "<="; p = i; break; }
    if (c == '>' && c2 == '=') { op = ">="; p = i; break; }
    if (c == '!' && c2 == '=') { op = "!="; p = i; break; }
    if (c == '=')              { op = "=";  p = i; break; }
    if (c == '<')              { op = "<";  p = i; break; }
    if (c == '>')              { op = ">";  p = i; break; }
  }
  if (p < 0) { Serial.printf("[VAR] IF: no operator in '%s'\n", cond.c_str()); bad = true; return false; }

  String name = cond.substring(0, p);            name.trim();
  String vStr = cond.substring(p + op.length()); vStr.trim();
  if (!name.length()) { Serial.printf("[VAR] IF: missing variable in '%s'\n", cond.c_str()); bad = true; return false; }

  int32_t rhs = 0;
  if (!parseConditionValue(vStr, rhs)) {
    Serial.printf("[VAR] IF: '%s' in '%s' is not a number or true/false\n", vStr.c_str(), cond.c_str());
    bad = true;
    return false;
  }
  int32_t lhs = getVariable(name, 0);
  if (op == "=")  return lhs == rhs;
  if (op == "!=") return lhs != rhs;
  if (op == "<")  return lhs <  rhs;
  if (op == ">")  return lhs >  rhs;
  if (op == "<=") return lhs <= rhs;
  if (op == ">=") return lhs >= rhs;
  return false;
}

// True if a TRIMMED token is "IF,<...>" (any case). Used by the two chain
// splitters to resolve gating at invoke time — see WCB_Variables.h notes.
bool isIfChainToken(const String &trimmedTok) {
  return trimmedTok.length() >= 3 &&
         (trimmedTok[0] == 'I' || trimmedTok[0] == 'i') &&
         (trimmedTok[1] == 'F' || trimmedTok[1] == 'f') &&
         trimmedTok[2] == ',';
}

// ── Shared IF-gate token processor ────────────────────────────────────────
// THE single place that owns IF-gating semantics for one chain token. Both
// chain walkers (parseCommandsAndEnqueue in WCB.ino and parseCommandGroups in
// command_timer.cpp) call this with each TRIMMED token before enqueueing /
// pushing it, so the two walks can never drift apart again (the previous
// duplicated logic diverged on ;t and comment handling).
//
// Returns true  -> token CONSUMED by the gate (IF tokens themselves, and the
//                  tokens a false IF skips) — the walker must NOT execute it.
//         false -> process the token normally.
//
// Rules (the contract in WCB_Variables.h):
//   * IF token: evaluate now; true → drop just the IF; false → start gating.
//     Consecutive IF tokens AND together: "IF,a=1^IF,b=2^cmd" runs cmd only
//     when a=1 AND b=2 (each IF gates the rest; equivalent to the compound
//     "IF,a=1,AND,b=2"). When an earlier IF already failed (we're gating),
//     a following IF is just one more skipped token.
//   * Comment tokens ("***...") never consume the gate — they're annotations.
//   * Pure delay tokens (";t500") under a false IF are dropped and gating
//     CONTINUES (the wait belonged to the gated command).
//   * ";t500,cmd" carries the gated action inline → dropped, gate consumed.
//   * Any other token under a false IF → dropped, gate consumed.
extern String commentDelimiter;
bool ifGateConsumeToken(const String &trimmedTok, bool &ifSkipping) {
  if (isIfChainToken(trimmedTok)) {
    if (ifSkipping) {
      // Already skipping (an earlier condition in this chain was false) — this
      // chained IF and everything it would gate stay skipped. Net effect: the
      // conditions AND together.
      Serial.printf("[IF] skipped (earlier condition false): %s\n", trimmedTok.c_str());
      return true;
    }
    String cond = trimmedTok.substring(3);
    bool pass = evaluateIfCondition(cond);
    Serial.printf("[IF] %s -> %s\n", cond.c_str(),
                  pass ? "true" : "false (skipping next command)");
    ifSkipping = !pass;
    return true;
  }
  if (!ifSkipping) return false;
  if (trimmedTok.startsWith(commentDelimiter)) return false;  // annotation — walker handles it
  if (trimmedTok.length() >= 2 && trimmedTok[0] == CommandCharacter &&
      (trimmedTok[1] == 't' || trimmedTok[1] == 'T')) {
    int comma = trimmedTok.indexOf(',');
    bool hasInlineCmd = (comma != -1) && (comma + 1 < (int)trimmedTok.length());
    if (!hasInlineCmd) {
      Serial.printf("[IF] skipped delay: %s\n", trimmedTok.c_str());
      return true;  // pure delay: drop, KEEP gating
    }
  }
  ifSkipping = false;
  Serial.printf("[IF] skipped: %s\n", trimmedTok.c_str());
  return true;
}

// Full expression: "<cond>[,AND|OR,<cond> ...]"  (left-to-right, no precedence).
bool evaluateIfCondition(const String &expr) {
  bool bad = false;
  return evaluateIfCondition(expr, bad);
}

bool evaluateIfCondition(const String &expr, bool &bad) {
  bad = true;                         // every early return below is a malformed expression; cleared at the end
  String e = expr; e.trim();
  if (!e.length()) { Serial.println("[VAR] IF: empty condition"); return false; }

  bool   result    = false;
  bool   haveFirst = false;
  String pendingOp = "";   // "AND"/"OR" awaiting the next condition

  int start = 0;
  while (true) {
    int comma = e.indexOf(',', start);
    String tok = (comma < 0) ? e.substring(start) : e.substring(start, comma);
    tok.trim();
    String tokU = tok; tokU.toUpperCase();

    if (tokU == "AND" || tokU == "OR") {
      if (!haveFirst || pendingOp.length()) {
        Serial.printf("[VAR] IF: misplaced %s\n", tokU.c_str()); return false;
      }
      pendingOp = tokU;
    } else if (tok.length()) {
      bool termBad = false;
      bool c = evalOneCondition(tok, termBad);
      if (termBad) return false;   // malformed term: fail the expression, do not fold it in as false
      if (!haveFirst) { result = c; haveFirst = true; }
      else if (pendingOp == "AND") { result = result && c; pendingOp = ""; }
      else if (pendingOp == "OR")  { result = result || c; pendingOp = ""; }
      else {
        Serial.println("[VAR] IF: two conditions without AND/OR between them");
        return false;
      }
    }
    if (comma < 0) break;
    start = comma + 1;
  }

  if (pendingOp.length()) { Serial.printf("[VAR] IF: trailing %s\n", pendingOp.c_str()); return false; }
  if (!haveFirst)         { Serial.println("[VAR] IF: no condition"); return false; }
  bad = false;
  return result;
}

// ---- Backup -------------------------------------------------------------
void emitVariablesBackup(const std::function<void(const String &)> &emit) {
  for (int i = 0; i < WCB_MAX_VARIABLES; i++) {
    if (!vars[i].used || !vars[i].persist) continue;   // RAM-only vars (live telemetry) are not backed up
    // Emit as a CONFIG command (?VAR,SET,name,value), not runtime ";V":
    //  - flows through the Wizard's '^?' chain grammar and per-line parser
    //  - restores via processVarConfig exactly like every other ? entry
    // (";V" remains the runtime set/mutate command; backups are config.)
    String suffix = "VAR,SET," + String(vars[i].name) + "," + String((long)vars[i].value);
    emit(suffix);
  }
}
