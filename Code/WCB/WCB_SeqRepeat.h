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
//  evaluator and syntax as IF; when it holds, the repeat ends. <max> is required,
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
//   - A repeat's sequence cannot start or restart a repeat (its lineage's root is a
//     running repeat), and no sequence can repeat itself (its key on the lineage):
//     either would let two repeats re-arm each other for ever. STOP is allowed.
//   - Starting a key that is repeating restarts it (a second press of "retract").
//   - Held while the radio is on another channel (CLAUDE.md rule 18: loop() skips
//     the service) and while a restart is pending (rule 11: the queue must go quiet).
//     A held or late pass is not made up: the next one is <ms> after it runs.
//   - A pass waits while the command queue has fewer than SEQ_QUEUE_RESERVE slots
//     free. A pass that does not run (the sequence is gone, or too big for the
//     queue) ends the repeat, and says so.
//   - RAM only: a reboot ends every repeat. Loop task only.
// ════════════════════════════════════════════════════════════════════════════
#include <Arduino.h>

#define SEQ_REPEAT_SLOTS       4          // repeats running at once
#define SEQ_REPEAT_MIN_MS      100        // the shortest interval: each pass mounts the sequence store (~12 ms, more
                                          // for every ;C its body calls) on the loop task
#define SEQ_REPEAT_MAX_MS      1800000UL  // 30 minutes, the longest ;t delay too
#define SEQ_REPEAT_MAX_PASSES  10000

void     seqRepeatCommand(const String &message, int sourceID);   // the ;R verb: message is "R..." (no command char)
void     seqRepeatService();                                      // loop(): run the passes that are due
unsigned seqRepeatCount();                                        // repeats running now
