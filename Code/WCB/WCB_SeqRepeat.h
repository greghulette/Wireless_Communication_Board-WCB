#pragma once
// ════════════════════════════════════════════════════════════════════════════
//  WCB Sequence Repeat — ;R: run a stored sequence again and again
//
//    ;R<key>,<ms>,<max>[,UNTIL,<condition>]   start (or restart) repeating <key>
//    ;R<key>,STOP                             stop repeating <key>
//    ;R,STOP                                  stop every repeat
//    ;R                                       list the repeats running
//
//  A PASS is a fresh top-level local run of <key>, exactly what ;C<key>,L does
//  (recallSequenceTop, from loop() outside any dispatch, so a new lineage). That is
//  the point: IF is decided when a chain is read (docs/VARIABLES_DESIGN.md §3), so
//  only a fresh run sees the variables as they are NOW. The first pass runs at
//  once, then one every <ms>. UNTIL is checked before each pass, with the same
//  evaluator and syntax as IF (the right side an integer, or true/false as ;V reads
//  them); when it holds, the repeat ends. A malformed one is refused at the start,
//  where IF only skips its command. <max> is required,
//  so nothing repeats for ever. A repeat runs on the board that got the command:
//  unlike ;C it never fans out (route it with ;W<n>, to start one elsewhere).
//
//  Why not a self-recall: a ;t-paced ;C of a sequence from its own body is refused
//  by the cycle guard (docs/SEQUENCE_INVENTORY.md §3c), and on purpose - it once
//  ran away. And not the timer chain: one runs per board, so a repeat riding it
//  would replace the caller's chain or be replaced by it. So repeats have slots of
//  their own, served by seqRepeatService() in loop().
//
//  Rules, all enforced here:
//   - Nothing a pass runs can start or restart a repeat - its sequence, one it
//     calls, a ;t group of either - and no sequence can repeat itself (its key on
//     the lineage): either would let two repeats re-arm each other for ever. The
//     pass marks its lineage (SeqPath::fromRepeat), so this holds after the repeat
//     has ended too: in its last pass, after a ;R<self>,STOP, in a late ;t group.
//     STOP is allowed.
//   - Starting a key that is repeating restarts it (a second press of "retract").
//   - Held while the radio is on another channel (CLAUDE.md rule 18: loop() skips
//     the service) and while a restart is pending (rule 11: the queue must go quiet).
//     A held or late pass is not made up: the next one is <ms> after it runs.
//   - A due pass waits until the command queue has room for its whole body (as
//     counted at its last try) plus SEQ_QUEUE_RESERVE, capped at the queue's
//     length. It is not counted while it waits, and `;R` lists it as waiting. A
//     pass that cannot run (the sequence is gone, or longer than the whole queue)
//     ends the repeat, and says so.
//   - Ends at <max> as its last pass is queued: UNTIL is not checked after that.
//   - ?STOP ends every repeat as well as the timer chain (seqRepeatOnStop, from all
//     three of its paths: a typed line, the dispatcher, a ?STOP group) - except a
//     ?STOP a pass runs, which clears only the chain: clearing what the previous
//     pass left is the usual reason a repeated sequence holds one. ;R<key>,STOP and
//     ;R,STOP end repeats only, not a chain a pass started.
//   - RAM only: a reboot ends every repeat. Loop task only (seqRepeatOnStop excepted).
// ════════════════════════════════════════════════════════════════════════════
#include <Arduino.h>

#define SEQ_REPEAT_SLOTS       4          // repeats running at once
#define SEQ_REPEAT_MIN_MS      100        // the shortest interval: each pass mounts the sequence store (~12 ms, more
                                          // for every ;C its body calls) on the loop task
#define SEQ_REPEAT_MAX_MS      1800000UL  // 30 minutes, the longest ;t delay too
#define SEQ_REPEAT_MAX_PASSES  10000

struct SeqPath;   // WCB_Storage.h

void     seqRepeatCommand(const String &message, int sourceID);   // the ;R verb: message is "R..." (no command char)
void     seqRepeatService();                                      // loop(): run the passes that are due
unsigned seqRepeatCount();                                        // repeats running now
// ?STOP: end every repeat, unless `from` (the ?STOP's lineage) began at a repeat's pass. Any task: off the loop task
// (serialCommandTask reads a typed ?STOP) it asks the next seqRepeatService() to, before that runs any pass.
void     seqRepeatOnStop(const SeqPath &from);
