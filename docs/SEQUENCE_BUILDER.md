# Sequence Builder

The Wizard's timeline editor for one stored sequence. A user drags commands from the command library onto a timeline,
places each one to the millisecond, and Apply writes the result back into the sequence's row. From there SAVE/UPDATE,
TEST and a push send it exactly as they send typed text, so the builder adds no wire path of its own. Every row also
shows a timing strip: when each of its commands fires, coloured by device.

| File | What |
|---|---|
| `Wizard/seq-builder.js` | The builder: a pure core (parse, compile, analyze, routes, library decode) that also loads under Node, and the UI |
| `Wizard/seq-builder.css` | Its styles, built on the Wizard's theme tokens |
| `Wizard/cmdlib/droidnet/` | The DroidNet command library: a copy of NaviCore's vendored snapshot (see its `NOTICE.md`) |
| `Wizard/cmdlib/wcb/` | WCB boards the snapshot lacks: Maestro at the firmware's ranges, DFPlayer, variables, PWM, serial text, repeats (`;R`) |
| `Wizard/app.js` | Three hooks: the TIMELINE button and timing strip in `appendSequenceRow`, the strip's refresh in `updateSeqValCount` |
| `Wizard/index.html` | The stylesheet, the script (after `app.js`), and the **+ Timeline** button in the Stored Sequences header |

---

## 1. How a timeline becomes a sequence

The firmware has no notion of absolute time in a sequence. A sequence is one delimited chain. A `;T<ms>` token starts a
new group, which fires `<ms>` after the group before it fired, and the commands between two delays run together
(`parseCommandGroups`, `command_timer.cpp:98`). So each step on the timeline carries an absolute time, and `sbCompile`
turns those times into gaps:

- Steps sort by time. Steps at the same time keep their order, which the inspector can change (↑ ↓). That order is the
  order the board queues them.
- One `;T` per distinct time carries the gap from the previous time. A sequence that starts late opens with one.
- A gap over 30 minutes is written as several delays. The board caps each delay at 30 minutes
  (`parsedDelayLimit`, `command_timer.cpp:198`) and adds consecutive delays together (`:215`).
- A step's **IF** is written *after* its delay, immediately before its command. Written before the delay, a false
  condition would skip the delay as well (`ifGateConsumeToken` drops a gated pure delay, `WCB_Variables.cpp:477`), so
  every later step would run early. The timeline can't draw a delay that exists only sometimes, so it never writes one.
- A step's note rides inline (`cmd***note`). A note on the timeline itself (a marker) stands on its own (`^^***text`).
  Those are the forms the Wizard's text editor writes (`seqTextareaToValue` / `seqValueToLines`), so Apply's text gives
  the builder's value back exactly. The firmware drops every comment before running a recalled body
  (`WCB_Storage.cpp`, the strip before `:752`).

`sbParse` is the inverse, and mirrors `parseCommandGroups`: times accumulate over delay tokens (`;T` and `;t` alike,
including `;t<ms>,<cmd>`), an IF attaches to the next command, and comments follow the text editor's rules. A comment
first or after `^^` becomes a marker; after a single `^` it becomes the previous step's note. A marker remembers whether
steps at its time came before it, so it is written back on the same side of them.

The core round trip holds for anything the builder writes: `compile(parse(v)) === v`, and
`seqTextareaToValue(seqValueToLines(v)) === v`. The unit tests check both, the second against the functions in
`app.js` themselves.

### What opening a sequence can change

A sequence the builder did not write opens as it would run, and parsing records anything the timeline draws
differently. Those notes appear as a toast on opening and under the timeline:

| Read | Shown as | Written back as |
|---|---|---|
| `IF,c^;T500^cmd` | `cmd` at +500 ms, with IF `c` | `;T500^IF,c^cmd`. On the board a false `c` no longer also skips the 500 ms |
| `;T2000000` | 30:00 | `;T1800000`, which is what the board ran |
| `;T-500` | the board refuses the whole chain (`command_timer.cpp:189`); flagged as an error | nothing until it is fixed |
| An IF with nothing after it | dropped, with a note | dropped |

Apply on a sequence that was not changed leaves its row untouched, so nothing is re-saved that the user did not edit
(the Wizard's W-10 rule, `_seqRowValue`).

### Sequences it will not open

A chain carrying `?SEQ,SAVE`, `?CS` or `?MGMT,` never reaches the timer engine: the board runs it without any of its
delays (`chainCarriesValueVerb`, `WCB.ino:2732`). The builder refuses to open such a sequence and says to edit it as
text. It reports adding such a command to a timed sequence as an error.

## 2. What it warns about

`sbAnalyze` reports where the board would not run the sequence as drawn. Errors block Apply.

| Level | When | Why (firmware) |
|---|---|---|
| error | A command contains the delimiter | It would split into separate commands |
| error | A command is a delay or an IF | Time comes from the timeline, conditions from the IF field |
| error | A step runs this sequence itself | Refused by the cycle guard (docs/SEQUENCE_INVENTORY.md §3c) |
| error | A repeat (`;R`) that is not `;R<sequence>,<ms>,<most runs>[,UNTIL,<condition>]`, runs more often than every 100 ms or less often than every 30 minutes, at most 0 or over 10,000 times, has a malformed `UNTIL`, or repeats this sequence itself | Each refused when the repeat starts (`WCB_SeqRepeat.cpp` `seqRepeatCommand`, docs/SEQUENCE_INVENTORY.md §3e) |
| error | A step's IF condition is malformed: a term with no operator or no variable, a right side that is not an integer or `true`/`false` (`lift==1`, `lift=on`), AND/OR misplaced or missing (`sbCondProblem`) | The board skips a step whose IF is malformed (`evaluateIfCondition`, docs/VARIABLES_DESIGN.md §2) |
| error | A field is out of its declared range, or a required one is empty | The library's `params` |
| error | Over 3,999 characters | The store's limit (docs/SEQUENCE_INVENTORY.md §3d) |
| warn | A step runs a sequence that has delays of its own, and steps follow it | One timed chain runs at a time: starting the second replaces the first, and this sequence's remaining steps never run (`command_timer.cpp:105`) |
| warn | A step runs a sequence this board does not have | A recall inside a body runs this board's copy only (`WCB.ino:8471`) |
| warn | A step repeats a sequence this board does not have | The board refuses to start the repeat |
| warn | A step repeats a sequence that has delays of its own | Each run of the repeat starts a timed chain and replaces the one running then, this sequence's own included when steps follow the repeat |
| warn | Over 2,400 characters, for a board that does not say it takes 3,999 | A classic ESP32 on firmware before 2026-10-24 runs short of heap saving more (docs/SEQUENCE_INVENTORY.md §3b); one on later firmware says `mgmt.rx24`, and an ESP32-S3 always took it (app.js `boardTakesLongSave`) |
| warn | A device command went to a port by default | No board has a port labelled for that device |
| info | IF in a timed sequence | Conditions are evaluated when the chain is read, at the start, not when their step fires |
| info | A gap over 30 minutes | Written as several delays |

Timing on the board drifts by about 1 ms per command in a group: `processCommandGroups` yields 1 ms after queueing each
one (`command_timer.cpp:274`), and the next gap is measured from the end of that. The builder does not compensate for
it; the preview says "give or take".

## 3. Where a command goes

Each step has a **Send to**, from its command's mode (`sbModeOf`, NaviCore's `_cmdlibDestMode` rule):

- **A WCB verb or setting** (the template starts with `;` or `?`: `;A`, `;M`, `;H`, `;L`, `;V`, `?…`). Its default is
  Auto: the command as is, which the board routes to wherever that device lives. "Run it on WCB n" wraps it as
  `;W<n>,<cmd>`. WLED commands find their WLED by id, so they stay on Auto.
- **A device's own string** (FlthyHPs, PSI Pro, Magic Panels, raw HCR `<…>`, serial text). It goes out a serial port:
  `;S<p><text>` on this board, `;W<n>,;S<p><text>` on another. "Broadcast" writes it bare, which the board sends to every
  port and the mesh, or `;W<n>,<text>` for every port on board n. A device that is a **mesh node of its own** (a WDP
  client: an Uppity Spinner, a Leia projector) takes its text by unicast, `;W<n>,<text>`: Send to lists each client the
  Wizard has read in a `?WDP,DUMP` under **Mesh devices**, and its lane is named for it. Every board's Serial 0, its USB
  port, is offered too: `;S0<text>` prints the line on USB (`processSerialMessage`, `WCB.ino:8207`).

  A new step goes to the first of (`sbDefaultDest`):
  1. a port the command names itself (`defaultPort`, §4: DroidNet's `@A<name>` on S0);
  2. **where that device was put last time** (`sbHomeOf`), while that place still exists - a loaded board's port, or a
     client still in the mesh;
  3. **the device on the mesh**: a client whose WDP alias is one of the board's device labels or a custom board's
     `aliasMatch` (`sbMeshDeviceDest`; NaviCore's `_cmdlibAliasDest` makes the same match);
  4. a custom board's fixed home (`deliver: "wcb"`, `dest.target`);
  5. the first port, on any loaded board, whose label (or configured device) matches the device (`SB_DEVICE_LABELS`, a
     copy of NaviCore's `NC_BOARD_DEVICE_LABELS`);
  6. this board's Serial 1, with a warning.

  **A picked place is remembered per device** (library board) when Send to is changed in the composer or the inspector,
  in `localStorage` `wcb_device_home_v1` as `{ <board id>: { to, at } }`. Only a place is kept - `W<w>S<p>` or a
  client's `W<n>`, never a broadcast. NaviCore's config tool reads and writes the same key (both are served from one
  origin), so a device placed in either is placed in both; its own aux ports (`S3`-`S5`) are ignored here.

The comma form `;W<n>,` is written for every board number because it is valid for 1-20; the one-digit form is valid
only for 1-9 (`processWCBMessage`, `WCB.ino:8256`). Both forms are read. `;S<p>` strips one comma after the port digit
(`processSerialMessage`, `WCB.ino:8207`), so a body that starts with a comma is written with a second one. A route to
the board running the sequence needs no `;W`. The alias form (`;wdome,…`) is read and kept, not decoded.

A command that already exists is never rewritten until its fields or Send to change: the step keeps its text as typed.

## 4. The command library

The library is the one NaviCore's config tool presents (NaviCore `docs/CONFIG_TOOL.md` §6). The picker matches it: the
same groups (WCB pinned first, AstroPixels), collapsed sections with counts, and a search that opens every section with a
match. A command opens in a composer with its fields and a live preview of the command, plus Send to and **Add at the
playhead**. The composer's preview, or any command in the list, can also be dragged onto the timeline. Adding goes
back to the list as it was (the search, the open sections, the scroll): the new step is selected, and the inspector
has the same fields to finish it with.

**Where it comes from: one library, kept in NaviCore.** Both folders under `Wizard/cmdlib/` are byte-for-byte copies
of NaviCore's `config_tool/cmdlib/`, so the WCB Wizard, NaviCore's config tool and Intellex (which bundles that tool)
present the same library:

- `droidnet/`: the vendored DroidNet snapshot, NaviCore's local modifications included.
- `wcb/`: the WCB's own boards. Maestro at the firmware's ranges, DFPlayer, variables, PWM, serial text and repeats
  (`;R`: *Repeat a sequence*, *…until a condition holds*, and the two stops, in *WCB · Actions* under *Repeat*), plus
  DroidNet's trigger for a Maestro sequence it holds by name, `@A<name>`, which DroidNet reads on the WCB's Serial 0
  (USB). That trigger is a device string, so it is written `;S0@A<name>`, or `;W<n>,;S0@A<name>` for DroidNet on
  another board. It is recognised in either case (`@a…` too).

Change them in NaviCore and copy NaviCore's folders over these: `tests/wizard/unit/seq_builder.test.js` fails while
they differ, wherever NaviCore is checked out beside this repo (`Wizard/cmdlib/README.md`; `cmdlib/wcb/NOTICE.md` says
the same from NaviCore's side). A few command fields are tool hints that DroidNet's schema does not have, and a
consumer that does not know them ignores them: `defaultPort` (the port a new step goes to), `caseInsensitive` (the
fixed text matches in either case), and `laneName` and `shortName` (the step's lane name and what its steps are
called on the timeline). Both load at page start through `sbLoadManifest` (same-origin `fetch`, so the Wizard has to be
served over http; under `file://` the panel says so). "Check online for a newer library" runs the same loader against
DroidNet's GitHub manifest, for this session only. **Import…** adds a DroidNet board file and keeps it in this browser
(`wcbWizard.cmdlibCustom`). Boards a user imported into NaviCore's tool are read too (`nc_cmdlib_custom_v1`). Both tools
are served from the same origin and share localStorage; the Wizard reads that key and never writes it.

**Normalized** (`sbNormalizeLibrary`):

| Rule | Boards / commands | Why |
|---|---|---|
| Hidden | `wcb-native` | Setup verbs, not actions (NaviCore hides it too) |
| Hidden | `maestro-native` | NaviCore firmware verbs as text (`setTarget,0,6000`); a Maestro on a WCB port doesn't understand them. `wcb-maestro`'s `;M<id>,setTarget` is the WCB form |
| Hidden | a custom board with `local` | An action on the NaviCore itself |
| Superseded | `maestro` → `wcb-maestro` | The snapshot's ranges are narrower than `WcbMaestro.cpp`'s (subroutine 0-127) |
| Hidden commands | `wcb.seqSave`, `seqList`, `seqClearAll`, `seqClear` | They manage sequences rather than run in one |
| Moved | the six sequence verbs, out of `wcb-native` when `wcb-sequences` is present | Upstream still ships them there; a fetch would list them twice |
| Not listed | a command with no `template` (rseries-logic's custom encoder) | It encodes to nothing |

Hidden boards still **decode**, so a step holding one of their commands (`?ETM,ON`) keeps its name. Decoding builds a
regex per template, as NaviCore's `_ncCommandPattern` does, and takes the most specific match. A visible board beats a
hidden one, then the most literal characters, then the fewest free-text fields. That is how `;V,x,TOGGLE` reads as
"Toggle a variable" and not as "Set x to TOGGLE". A template that is only one free-text field (serial text) never
decodes, since it would match anything. A device string no board knows becomes a serial-text step, with its text
editable. A body with a `|<n>` suffix decodes against the boards that declare a duration suffix (FlthyHPs, PSI Pro),
and the number becomes the step's "Runs for".

The library is written in the factory characters (`;`, `?`). A board configured with others has the first character of
each WCB verb translated both ways (`sbToCanon` / `sbFromCanon`). Device strings are left alone.

## 5. On the page

- **Lanes.** Each lane is the device a command reaches (`sbLaneOf`): a Maestro id, the MP3 Trigger, a WLED id,
  Sequences (a run, `;C`, and a repeat, `;R`), Variables, and so on. A device string the library knows is its device's lane, named by the device with
  the port underneath ("FlthyHPs Holoprojectors / This board · S1"), so two devices on one port are two lanes. Only a
  string the library does not know shares a lane by port. A lane per port put every unlabelled device in one "S1" lane
  in one colour. Steps too close to label at the current zoom stack into rows, and past three rows they shrink to
  markers (tooltip only). A step that starts a timed sequence, or carries a duration suffix, draws a hatched bar for
  how long it runs.
- **Colour is the device.** There are eight categorical colours: the dataviz skill's reference palette, in its fixed
  order, validated with its `validate_palette.js` on the timeline's own surfaces (dark `#0d0f12`, light `#f0f2f5`).
  Every check passes. Four light-mode slots sit under 3:1 contrast, so identity never rests on colour: every lane and
  step is labelled. Each library board has a home colour (`SB_BOARD_SLOT`; a board the table does not list hashes its
  id to one). The WCB devices used together most (Maestro, MP3, HCR, WLED, sequences) sit on different colours, and
  the two HCR boards share one. The library shows each board in its colour on edges only (a row edge and swatch; an edge
  on each command; no wash behind the row), and that device's lane wears it on the timeline, again on its label's
  edge and swatch, with the barest wash along its track. A lane takes its
  board's home colour unless another lane on screen holds it; then it takes the first free one, so lanes on screen
  never share a colour (`sbColorOf`). Lanes are assigned in order of first appearance in time, which is also the row
  strip's order, so a sequence opens in the colours its strip shows. NaviCore's action timeline (⏱ on a button tap or
  switch position) draws its actions the same way, with this palette and these home slots (NaviCore
  `docs/CONFIG_TOOL.md` §7b, `AT_BOARD_SLOT`), so a device wears one colour in both tools; the unit tests hold the two
  equal. There, a lane with a home colour picks before one without, so a port lane cannot take Maestro's colour by
  appearing first. A lane keeps its colour while the builder is
  open, so a lane that comes or goes repaints no other. A ninth lane is grey. A step is outlined in its lane's colour
  (a 2px border, a light wash inside), and its text stays in the theme's ink. A solid fill was tried and made the
  labels harder to read. Reference steps are dashed and fainter. A
  library group (WCB, AstroPixels) has no colour of its own: its edge is striped in its members' colours, with their
  swatches beside its name.
- **A step fires at its dot.** Each step has a dot in its colour exactly at the time it fires (`.sb-ev::before`;
  a reference step's is hollow), and its box, which is only its label, stands apart from it, `SB_EV_GAP` (10 px)
  to the right: a command fires at an instant, and a box starting at that time read as how long it runs. The
  step's `left` is still its time (dragging writes it); the box's `margin-left` makes the gap, and `sbStack` counts
  the dot and the gap when it stacks steps into rows. Grabbing the dot drags the step; selection rings the box only,
  so the two never touch. A marker (`.compact`) has no gap. Time 0 is drawn 8 px after the label column
  (`SB_GUTTER` 192, the tracks' `margin-left`), so a step at 0 shows its whole dot.
- **Lining up with other sequences.** "Line up with…" lists the other sequences on every loaded board and draws the
  ones picked as reference tracks above this sequence's lanes. Each is one line, its steps in their devices'
  colours, read only. A reference starts where this sequence runs it (a `;C`/`;SEQ` step for that key, unrouted, on
  this board), or else with this sequence. Dragging its line, or a start time in its inspector, overrides that, and
  "Start with its step" goes back. A selected reference draws its step times as guide lines through every lane. While
  you drag a step (or drop one from the library, or move the playhead), it sticks to a step, a reference step, a note
  or the playhead within 8 px, and a dashed line shows what it stuck to (`sbPlace`). Alt places it to the ms. Which
  references a sequence had is kept in this browser per board and key (`wcbWizard.seqBuilderRefs`). References are
  never written into anything.
- **Moving steps.** Drag a step to move it, snapped to the grid (Alt for 1 ms); Shift-click adds to the selection; the
  arrow keys nudge (10 ms, Shift 100, Alt 1). The inspector takes an exact time in ms, with ±1/10/100 buttons. A
  multi-selection moves by an amount, or so its first step sits at the playhead. With two or more selected, Align
  puts them all at the time of the first, of the last, or of the playhead (`sbAlignSel`); with three or more, Space
  evenly keeps the first and last and spaces the ones between equally (`sbSpreadSel`). Each is one undo step. Steps at
  one time run in the order they sit in the timeline's list, so an aligned set goes into it, earliest first, where its
  first step was: it runs in the order it was laid out. Insert gap and Close gap shift everything after the playhead.
- **Zoom** runs from 5 px per ms (`SB_PPS_MAX`) out until the visible track spans 30 minutes, the longest one delay
  can be, or the whole sequence and the playhead, with room after them for the last label (`SB_FIT_TAIL`, 220 px),
  if that is longer (`sbPpsMin`). Delays add up,
  so the board limits each delay, not how long a sequence runs, and the builder sets no limit either: **Fit** fits a
  sequence of any length. The ruler's steps run from 1 ms to 12 h, labelled `1.5 s`, `2:30` and `1:30:00`.
- **Theme.** The builder follows the Wizard's theme, which is its own toggle (the `light` class on `<html>`), not the
  system's. The overlay sets `color-scheme` from it, so native dropdown lists, number spinners and scrollbars match.
- **Preview** runs the playhead in real time in the browser and flashes each step, references' included, as it passes.
  **Save & Test** applies the timeline, then runs the row's own `updateSequence` and `playSequence` (TEST, this board
  only), and starts the preview alongside the board.
- **Undo/redo** keep one step per discrete change, and one per field edit.
- **Timing strip.** `renderRowThumb` parses the row's current value. It is re-drawn 150 ms after the text changes, and
  again once the library has loaded. Commands at one moment stack as parts of one tick. Clicking it opens the
  builder.

## 6. Shipping it

The builder is on branch `seq-builder` (preview: `dev/seq-builder/Wizard/` on Pages). Releasing it touches more than
this repo:

- **Intellex bundles the Wizard from a fixed file list** (`Intellex/tools/fetch_webui.py`, `WCB_FILES`), which
  must gain `seq-builder.js`, `seq-builder.css` and the manifests under `cmdlib/` once production has them. Until it
  does, Intellex's Wizard has no builder: the TIMELINE and + Timeline buttons call `window.SeqBuilder?.…` and do
  nothing rather than throw.
- **NaviCore** loads `cmdlib/wcb/` from its own copy; Intellex fetches NaviCore's library folders from
  `CMDLIB_VENDORS`, which lists `wcb`.
- **The wiki** (`Sequence-Builder.md`, linked from the sidebar, Stored Commands and Config Tool) is written and
  waits, committed and unpushed, for the release.

## 7. Tests

| Test | Covers |
|---|---|
| `tests/wizard/unit/seq_builder.test.js` (`npm run unit`, CI) | compile, parse and both round trips; the firmware rules above; routes and recall keys; `sbAnalyze`; the real `cmdlib/` files: normalization, decode specificity, encode/decode inverse for every visible command; with NaviCore beside this repo, its `cmdlib/` copies and its action timeline's palette and home slots |
| `tests/wizard/specs/seq_builder_fake.spec.js` (CI; HIL `wizard.seq_builder_*`) | in the real page against a fake board: opening a sequence as is (its strip and timeline in the same colours), editing and dragging, the composer and drag-and-drop from the library, label routing, a new sequence, the warnings, Save & Test's wire, device lanes on one port, lining up with another sequence (start, drag, sticking, remembered), the DroidNet trigger, Align and Space evenly. `SB_SHOTS=<dir>` saves a screenshot at each step, in the light theme with `SB_THEME=light` |

## Revision log

Newest first. One row per change that altered what this document describes.

| Date | Commit | Change | Why |
|---|---|---|---|
| 2026-12-06 | branch `storage-8mb` | §2: a malformed IF or `UNTIL` condition is an error (`sbCondProblem`, the firmware's parse in JavaScript); `seq_big_gen` is a reserved key. | The firmware now reads a condition's right side strictly - an integer or `true`/`false` - where `toInt()` had read `lift==1` and `lift=true` as `lift == 0` (Travis's review of the branch). |
| 2026-12-06 | branch `storage-8mb` | §4: `cmdlib/wcb` (NaviCore's, copied byte for byte) offers the repeats in *WCB · Actions → Repeat*: *Repeat a sequence*, *…until a condition holds* (a stored-sequence picker, the interval and count as ranged fields, the condition as text), and the two stops. The STOP forms come before the start forms, and the UNTIL form before the plain one, so a first-match decoder names them right. | Greg: build `;R` into the builder's picker, not only **+ Custom**. Its home is NaviCore's library, so NaviCore's action editor gets it too. |
| 2026-12-06 | branch `storage-8mb` | §2, §5: a repeat (`;R`) is a step in the Sequences lane (`sbLaneOf`), read by `sbRepeatOf`; `sbAnalyze` flags what the board refuses when it starts one, a repeat of a missing sequence, and one of a timed sequence. The command library is unchanged: it is NaviCore's, byte for byte. | The firmware's new `;R` (docs/SEQUENCE_INVENTORY.md §3e). Without this it drew in "Other commands" with no checks. |
| 2026-12-30 | (this commit) | §3: a device that is a mesh node of its own is a Send to choice (Mesh devices) and a new step's default when its alias matches; the place picked for a device is remembered, shared with NaviCore's tool | Greg: "there is now an uppity spinner that is part of the wcb mesh. I want to autoroute to that when i select a uppity command"; "remembering a location for a device after I choose it the first time" |
| 2026-11-05 | (this commit) | Zoom out goes until the view spans 30 minutes or the whole sequence, whichever is longer (`sbPpsMin`), in place of a fixed 10 px/s; ruler steps to 12 h, `h:mm:ss` labels | Greg: zoom out "looks like its capped at 3:30 ... the timer can support much longer" |
| 2026-10-25 | `88e0531` | §5 and §7: NaviCore's action timeline (button taps, switch positions) uses this palette and these home slots, held equal by a unit test | Greg: "i kind of like that [the timeline] and want to implement it on the navicore as well" |
| 2026-10-21 | `f733e1a` | A step's box stands apart from its dot, `SB_EV_GAP` (10 px) to the right; the dot alone sits at the time | Greg: "move the text off to the right slightly of the dot. not connected" |
| 2026-10-21 | `a44875d` | Align (to first, last, playhead) and Space evenly for a multi-selection; a dot marks each step's firing time in place of the thick left edge, and time 0 moves 8 px off the label column so its dot shows; the builder sets `color-scheme` from the Wizard's theme | Greg: "an align button if i choose more than 2 commands"; "a dot/star on each command to represent the trigger ... someone could potentially think the command takes the whole box duration"; "formatting isn't following light mode vs dark mode" |
| 2026-10-20 | `0f625d5` | One library: `cmdlib/wcb/` moves to NaviCore beside the DroidNet snapshot, both Wizard folders become copies of NaviCore's, held to them by a test; DroidNet's `@A` trigger is case-insensitive (`caseInsensitive`); a template with no fixed text decodes only if nothing in it is free text; §6 Shipping it | Greg: "make it case insensitive"; "navicore should get the droidnet trigger too. isn't the purpose of the command library so they all stay in sync?" |
| 2026-10-20 | `6b85763` | No colour wash behind library rows or lane labels: colour on their edges and swatches only; lane bands fainter | Greg, on the library: "still colored in?" |
| 2026-10-20 | `5f31672` | Steps outlined in their colour instead of filled; library groups get an edge striped in their members' colours | Greg: the filled boxes were harder to see; WCB and AstroPixels had no colour |
| 2026-10-20 | `e2d2b09` | Colour follows the device: a home colour per library board, shown in the library and worn by that device's lane; steps filled solid with a legible ink; the composer goes back to the list after Add; the DroidNet trigger listed under "Stop the script" | Greg: "still super monotone", the library too; "does it make sense to go back to the main list after you select something?" |
| 2026-10-20 | `b9d0f88` | Lanes per device rather than per port; a categorical colour per lane (validated palette) on lanes, steps and strips; reference tracks ("Line up with…") and sticking to their steps; every board's Serial 0 in Send to; DroidNet's `@A<name>` Maestro trigger and the `defaultPort`/`laneName`/`shortName` hints | Greg, on the first preview: unlabelled devices shared one "S1" lane in one colour beside a lone Maestro lane; "kind of busy and monotone"; a way to line sequences up; DroidNet triggers Maestro sequences by name on S0 |
| 2026-10-20 | `bdd8c87` | Page written with the feature: timeline ↔ chain rules, warnings, routing, the vendored library and its normalization | Greg: build sequences from the command library on a timeline adjustable to the ms, and show sequences graphically |
