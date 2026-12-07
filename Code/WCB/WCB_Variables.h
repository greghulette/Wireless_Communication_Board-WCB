#ifndef WCB_VARIABLES_H
#define WCB_VARIABLES_H

#include <Arduino.h>
#include <functional>

// ---------------------------------------------------------------------------
// WCB user variables + conditional execution.  See docs/VARIABLES_DESIGN.md.
//
//   Set/mutate (runtime):
//     ;V,<name>,<int|true|false|TOGGLE|INC[,n]|DEC[,n]>   volatile — RAM-only, DEFAULT
//     ;VP,<name>,<...same verbs...>                        persistent — saved to NVS
//   Manage (config):       ?VAR,LIST | ?VAR,GET,<name> | ?VAR,SET,<name>,<v> (persistent)
//                          | ?VAR,CLEAR,<name|ALL>
//   Conditional (runtime): IF,<name><op><v>[,AND|OR,<name><op><v> ...]
//                          op = =  !=  <  >  <=  >=   (gates the next ^ command)
//                          v  = an integer, or true/false (1/0). Anything else is
//                               malformed, and a malformed IF skips its command.
//
//   - signed 32-bit int values; "boolean" is just 0 / non-zero.
//   - names 1-15 chars, case-sensitive, [A-Za-z0-9_] only.
//   - undefined variable reads as 0.
//   - VOLATILE (;V): RAM-only — no flash wear, gone on reboot, absent from ?backup.
//     PERSISTENT (;VP / ?VAR,SET): RAM-mirrored + saved to NVS (namespace wcb_vars),
//     included in ?backup. A name is ONE variable; ;VP promotes an existing volatile
//     one, ;V never demotes a persistent one (demote = ?VAR,CLEAR + recreate). Use
//     volatile for fast-changing values (counters, live feeds) to spare the flash.
// ---------------------------------------------------------------------------

#define WCB_MAX_VARIABLES   100
#define WCB_VAR_NAME_MAX     15    // NVS key length limit

// ---- Lifecycle ----------------------------------------------------------
void loadVariables();             // call once in setup(): build RAM mirror from NVS

// ---- Core store (RAM-mirrored, NVS-backed) ------------------------------
bool    setVariable(const String &name, int32_t value);   // false on bad name / table full
bool    setVariableRAM(const String &name, int32_t value);// RAM-only (not persisted; no flash wear)
int32_t getVariable(const String &name, int32_t defVal = 0);
bool    variableExists(const String &name);
bool    clearVariable(const String &name);                 // false if not found
void    clearAllVariables();
bool    isValidVariableName(const String &name);           // 1-15 chars, [A-Za-z0-9_]

// ---- Command handlers ---------------------------------------------------
// ;V,<name>,<value-or-verb>[,<amount>]  (volatile) or ;VP,... (persistent).
// `message` includes the leading V/VP; the comma after V/VP is REQUIRED (the old
// no-comma ";Vname" shorthand was removed).
void processSetVariable(const String &message);

// ?VAR,...   (args = everything after "VAR")
void processVarConfig(const String &args);

// IF condition evaluator. expr = the text after "IF," (e.g. "a=1,AND,b>3").
// Returns true  -> condition holds, run the next command.
//         false -> skip the next command.
// On a malformed expression it returns false (fail-safe: skip) and prints why.
bool evaluateIfCondition(const String &expr);
// The same, and bad says the expression was malformed (no operator, no name, a misplaced AND/OR) rather than false -
// so a ;R UNTIL can be refused when the repeat starts, not run to its maximum on a typo. A variable that does not
// exist yet reads 0 and is not malformed.
bool evaluateIfCondition(const String &expr, bool &bad);

// True if a TRIMMED chain token is an IF token ("IF," any case). IF gating is
// resolved at INVOKE time inside the two canonical chain splitters
// (parseCommandsAndEnqueue / parseCommandGroups) with local walk state — there
// is deliberately NO global skip flag (cross-source/timer-boundary races).
// Semantics: IF gates the next actionable command in its own chain; pure
// delay tokens (;t500) between the IF and the command are dropped with it on
// false and preserved on true; comment tokens never consume the gate;
// consecutive IF tokens AND together (IF,a=1^IF,b=2^cmd == IF,a=1,AND,b=2^cmd).
// NOTE: IF evaluates when the chain is INVOKED — a ;V earlier in the SAME
// chain has not executed yet, so set and test must be separate invocations.
bool isIfChainToken(const String &trimmedTok);

// The single shared IF-gate token processor — BOTH walkers must route every
// trimmed token through this before enqueueing/pushing it, so gating
// semantics cannot drift between the timer and non-timer paths.
// Returns true if the token was consumed by the gate (do not execute it).
bool ifGateConsumeToken(const String &trimmedTok, bool &ifSkipping);

// ---- Backup -------------------------------------------------------------
// Emits variables as "?VAR,SET,<name>,<value>" config-altitude commands (NOT
// runtime ";V" lines) so the Wizard's '^?' grammar and per-line parser see
// them. Yields each body through `emit`, unprefixed (see WCB_HCR.h).
void emitVariablesBackup(const std::function<void(const String &)> &emit);

#endif // WCB_VARIABLES_H
