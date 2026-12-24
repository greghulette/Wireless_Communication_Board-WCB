#include <sys/_types.h>
#ifndef WCB_STORAGE_H
#define WCB_STORAGE_H

#include <Arduino.h>
#include <Preferences.h>
#include "command_timer_queue.h"
#include "WCB_SeqNamesWire.h"   // the sequence-names reply's split and header (buildSequenceNamesReply)

// =============== WCB System Constants ===============
// Guard allows WCB.ino to also define these without conflict
#ifndef MAX_WCB_COUNT
#define MAX_WCB_COUNT        20
#define WCB_TARGET_BROADCAST  0
#define WCB_TARGET_RAW_SERIAL 97
#define WCB_TARGET_KYBER      98
#endif

// ESP-NOW mesh channel. The whole mesh AND every WCB_Client device must share this
// channel — the ESP32 has one radio, so a board on a different channel is silently
// unreachable. 1–11 under the default region ("01", world safe); 12–13 only under a
// ?REGION that allows them (and they aren't US-legal), else esp_wifi_set_channel
// rejects them - chanSyncApplyRegionAtBoot checks a saved one (WCB_ChanSync.h).
// Default 1; runtime-settable via ?WCBCH / the Wizard and persisted in NVS (wcb_config);
// channel sync moves the running mesh and saves it too.
// Own guard so both WCB.ino and WCB_Storage.cpp see it.
#ifndef WCB_MESH_CHANNEL_DEFAULT
#define WCB_MESH_CHANNEL_DEFAULT 1
#endif

// =============== Global Variables ===============
extern Preferences preferences;

// These are declared elsewhere in the main code, but we need them here as externs
extern uint8_t umac_oct2;
extern uint8_t umac_oct3;
extern int WCB_Number;
extern uint8_t meshChannel;       // ESP-NOW mesh channel (1–13, region permitting); loaded from NVS, default WCB_MESH_CHANNEL_DEFAULT
extern String wcb_alias;          // Per-WCB friendly name (e.g. "Body"); ≤24 chars; "" = unset
extern int Default_WCB_Quantity;
extern bool specialPeerEnabled;
extern uint8_t WCB_SPECIAL_PEER_ID;   // special peer ID (NaviCore), default 20, runtime-configurable
extern char espnowPassword[40];
extern bool debugEnabled;
extern bool serialBroadcastEnabled[5];
extern bool broadcastToS0;   // echo broadcast output to S0/USB (opt-in, persisted)
extern unsigned long baudRates[5];
extern char CommandCharacter;
extern char commandDelimiter;
extern char LocalFunctionIdentifier;
extern int wcb_hw_version;
extern bool Maestro_Remote;
extern bool Kyber_Local;
extern int  kyberLocalPort;   // serial port Kyber is physically on (0 = not configured)
extern String Kyber_Location;
extern String serialPortLabels[5];
String getSerialLabel(int port);
extern bool blockBroadcastFrom[5];
extern bool serialMonitorEnabled[5];
extern bool etmChecksumEnabled;

// ETM Settings
extern bool etmEnabled;
extern int etmBootHeartbeatSec;
extern int etmHeartbeatSec;
extern int etmMissedHeartbeats;
extern int etmTimeoutMs;
extern int etmCharMessageCount;
extern int etmCharDelayMs;

// For stored commands
#define MAX_STORED_COMMANDS 80
#define MAX_SERIAL_MONITOR_MAPPINGS 5  // One per input port

extern String storedCommands[MAX_STORED_COMMANDS];

// Signature must match WCB.ino's definition exactly, defaults included — a second declaration
// without the defaults makes every two-argument call ambiguous.
extern void enqueueCommand(const String &cmd, int sourceID,
                           int originEspnow = -1, int originSeqBody = -1);
// originEspnow/originSeqBody: pass 0 or 1 to state the origin explicitly instead of relying on the
// cross-task globals (see enqueueCommand above). -1 = use the globals.
extern void parseCommandsAndEnqueue(const String &data, int sourceID,
                                    int originEspnow = -1, int originSeqBody = -1);

struct SerialMonitorOutput {
    uint8_t wcbNumber;    // 0 = local, 1-9 = remote WCB
    uint8_t serialPort;   // 0 = USB, 1-5 = Serial ports
};

// struct SerialMonitorMapping {
//     bool active;
//     uint8_t inputPort;    // 1-5 (which local serial port to monitor)
//     uint8_t outputCount;
//     SerialMonitorOutput outputs[10];  // Up to 10 output destinations
// };
struct SerialMonitorMapping {
    bool active;
    uint8_t inputPort;
    uint8_t outputCount;
    SerialMonitorOutput outputs[10];
    bool rawMode;
    // What the port's broadcast flags were BEFORE this mapping claimed it. Creating a mapping
    // auto-disables both; removing it used to force them back to ON/unblocked whatever the user
    // had set, and ?backup then reported a state the board was not in. Defaults match that old
    // behaviour, so a mapping saved by earlier firmware restores exactly as it always did.
    bool prevBroadcastOut;   // serialBroadcastEnabled[port-1] before the mapping
    bool prevBlockIn;        // blockBroadcastFrom[port-1]     before the mapping
};

// Kyber target structure
struct KyberTarget {
  uint8_t maestroID;    // Which Maestro (for reference/documentation)
  uint8_t targetWCB;    // Which WCB to send to (0 = broadcast to all)
  uint8_t targetPort;   // Which serial port on that WCB (0 = S1 default)
  bool enabled;         // Is this target active
};

#define MAX_KYBER_TARGETS 9  // Can target up to 9 Maestros

extern KyberTarget kyberTargets[MAX_KYBER_TARGETS];
extern bool kyberUseTargeting;  // True = use targets, False = broadcast to all S1

extern SerialMonitorMapping serialMonitorMappings[MAX_SERIAL_MONITOR_MAPPINGS];

// =============== Function Declarations ===============
void saveHWversion(int wcb_hw_version_f);
void loadHWversion();
void printHWversion();
const char *ledPinRefusal(int pin);   // why this chip cannot drive the LED on `pin`, or nullptr
String ledPinRefusedList();           // the GPIOs 0-48 ledPinRefusal refuses, as ranges
void saveStatusLEDPin(int pin);
void loadStatusLEDPin();
void saveMACPreferences();
void loadMACPreferences();

void loadWCBNumberFromPreferences();
void saveWCBNumberToPreferences(int wcb_number_f);
void loadWCBAlias();
void saveWCBAlias(const String &alias);
void loadWCBQuantitiesFromPreferences();
void saveWCBQuantityPreferences(int quantity);
void loadMeshChannelFromPreferences();
void saveMeshChannelToPreferences(uint8_t channel);
void loadSpecialPeerPreferences();
void saveSpecialPeerPreferences(bool enabled);
void loadSpecialPeerIDFromPreferences();
void saveSpecialPeerIDToPreferences(uint8_t id);

void updateBaudRate(int port, int baud);
void loadBaudRatesFromPreferences();
void resetBroadcastSettingsNamespace();
void printBaudRates();
bool isTimerCommand(const String &input);
// Defined in WCB.ino: true when a chain carries a verb whose value may contain the delimiter
// (?SEQ,SAVE / ?CS / ?MGMT,), which must keep it away from the timer splitter.
bool chainCarriesValueVerb(const String &data);
// Defined in WCB.ino: true when a delimited token of the chain is a timer token (;T<digit> / ;t<digit>).
bool chainHasTimerToken(const String &data);

// A stored-sequence key is at most this long: the ESP32 NVS key limit. NVS also compares only this many characters
// of a lookup, so every path that reads, recalls or erases by a user-given key must refuse a longer one — otherwise
// "HILABCDEFGHIJKLM" reads, runs or erases the sequence stored under "HILABCDEFGHIJKL". The sequence store's file
// (WCB_SeqStore.h) keeps the same limit, so a sequence can move between it and NVS.
#define SEQ_KEY_MAX_LEN 15

// The sequence namespace ("stored_cmds") keeps its own records under these two names: the key list and the legacy-
// migration flag. A user key by either name corrupted the list (SAVE), orphaned every sequence or re-armed the
// migration (CLEAR), or ran the list as a command (recall), so all three refuse them (WCB coverage re-scan #14).
// Sequences live in a file now (WCB_SeqStore.h), but its NVS fallback and every older firmware keep that layout, and
// seq_mig_done is also the marker a factory reset clears - so both names stay reserved. seq_big_gen is the large
// store's stamp in that namespace (stampLargeStore, WCB_SeqStore.cpp): a fallback boot's sequence by that name would
// write over it.
inline bool seqKeyReserved(const String &key) {
  return key == "key_list" || key == "seq_mig_done" || key == "seq_big_gen";
}

// Sequence recall lineage - the cycle guard's call stack (recallStoredCommand, WCB.ino). Each queued command
// carries the keys whose expansion produced it (FNV-1a 32 of the EXACT key, outermost first), so a recall is
// refused only when its key is on its OWN lineage (A->A, A->B->A), never because a sibling call to the same
// sub-sequence ran earlier (tracker #47). depth is the nesting depth; SEQ_MAX_NESTING caps it.
// fromRepeat: the lineage began at a repeat's pass (;R, WCB_SeqRepeat.cpp), so nothing it runs may start a repeat. It
// rides with the lineage (the queue item, the timer chain) and outlives the repeat: a ;R in the last pass, or in a ;t
// group that fires after its repeat ended, is still refused. Meaningful only while depth > 0.
#define SEQ_MAX_NESTING 8
struct SeqPath { uint8_t depth; bool fromRepeat; uint32_t key[SEQ_MAX_NESTING]; };
extern SeqPath seqCurPath;                // WCB.ino - LOOP TASK ONLY
bool     seqOnLoopTask();                 // WCB.ino - true on the Arduino loop task (setup()/loop())
uint32_t seqKeyHash(const String &key);   // WCB_Storage.cpp
// Free commandQueue slots right now (WCB.ino). A NESTED expansion must leave SEQ_QUEUE_RESERVE of them free for
// console/mesh commands, or recallCommandSlot refuses it whole (see there).
unsigned commandQueueSpaces();
#define COMMAND_QUEUE_SLOTS 200   // the command queue's length (WCB.ino setup())
// What serial input may hold in the queue, in heap bytes (each command is its own allocation). The slots alone let 200
// commands of any length wait, and with the loop held 40 typed lines of ~120 characters took ~5.5 KB - W1's lowest
// point with a WebSocket client on its access point, 2,288 bytes free (heap probe, 2026-12-23). Past this the serial
// reader waits for the loop, as it already does for a slot: the bytes wait in the UART's own ring (8 KB on USB),
// which is allocated anyway. Other sources do not wait and are not held to it.
#define COMMAND_QUEUE_SERIAL_BYTES   2048
#define COMMAND_QUEUE_SERIAL_WAIT_MS 30000   // after this with no room the command is discarded, as for a full queue
uint32_t commandQueueSerialWaits();         // WCB.ino: times serial input waited for COMMAND_QUEUE_SERIAL_BYTES
#define SEQ_QUEUE_RESERVE 16

// What recallSequenceTop did. SEQ_RECALL_NOROOM comes back only to a caller that asked for the body's size (need): a
// top-level body the command queue cannot take whole right now, refused WITHOUT a line - that caller (a repeat's pass)
// waits for room and says why itself. Every other caller gets SEQ_RECALL_FAILED and the line, as before.
enum SeqRecall : uint8_t { SEQ_RECALL_RAN, SEQ_RECALL_FAILED, SEQ_RECALL_NOROOM };

void recallCommandSlot(const String &key, int sourceID);
// The same, saying what it did. need, when given, gets the queue slots the body takes (0 for a timed body, which goes
// to the timer engine a group at a time).
SeqRecall recallSequenceTop(const String &key, int sourceID, unsigned *need = nullptr);
// void loadStoredCommandsFromPreferences();
bool saveStoredCommandsToPreferences(const String &message);   // true when stored
// The same from "<key>,<value>" characters, the value read in place: ?SEQ,SAVE's path (handleSingleCommand), so a
// 3,999-character value saves on a classic board hosting its access point.
bool saveSequenceChars(const char *msg, size_t len);
void listStoredCommands();

// ── Stored-sequence INVENTORY (names only, no values) ──────────────────────
// The full ?SEQ,LIST print and the config-pull chain both carry sequence VALUES,
// which blows past the 16-chunk (2912 char) relay ceiling on a board with a real
// sequence set. A consumer that only needs to know WHAT exists (NaviCore's command
// picker, a web UI) wants names alone — ~16 bytes per entry instead of hundreds.
//
// Both readers walk the keys with seqStoreForEachKey and the same cached hash, so
// ?SEQ,NAMES (console) and the mesh reply can never disagree. Format:
//
//     <hash8hex>,<count>[,<key1>,<key2>,...]
//
// Comma separation is safe: saveStoredCommandsToPreferences() takes the key as
// everything BEFORE the first comma, so a stored key can never contain one.
// The empty case is "811C9DC5,0" — the FNV offset basis and a zero count, so a
// parser needs no special case for "board has no sequences".
//
// Over the mesh a list longer than one reply (2912 characters, about 180 names) goes
// in pages, one per request, to a requester that asks for them (WCB_SeqNamesWire.h,
// docs/SEQUENCE_INVENTORY.md §3).
enum SeqNamesResult : int {
    SEQN_REPLY  = 0,   // `reply` is filled: send it as packet type `type` (14 the whole list, 29 one page)
    SEQN_UNREAD = 1,   // the store could not be read right now (or the heap could not hold the reply): no answer
    SEQN_NOFIT  = 2,   // an old one-reply request (page < 0) for a list that does not fit one reply: the [ERROR] text
};
struct SeqNamesInfo { unsigned count, keyBytes, pages; };   // the list's, for messages
// The reply to a names request: page >= 0 for a page request (28), page < 0 for an old one (13).
int      buildSequenceNamesReply(int page, String &reply, uint8_t &type, SeqNamesInfo &info);
// ?SEQ,NAMES: "[MGMT:SEQ,<n>]<hash>,<count>[,<key>...]" and a newline. False when the store could not be read right now
// (nothing printed).
bool     printSequenceNames();

// FNV-1a over the key list ("k1,k2,...," in save order - NVS's key_list format, which
// the sequence store keeps) AND every stored value. Cheap content fingerprint of
// "what sequences this board has" — NOT security, and order-sensitive, which is what
// we want: it answers "did MY inventory change", not "do two boards match".
//
// It covers VALUES, not just names, because editing a sequence in place never
// touches the key list — a keys-only hash would leave every peer holding a stale copy
// while believing it current. That is the whole point of the fingerprint.
//
// Advertised as WDP_TLV_SEQHASH, so a peer re-pulls only when something actually
// changed. CACHED: the WDP dirty-check rebuilds the advert twice a second, and
// hashing values uncached would mean a walk of the whole store at 2 Hz forever. Every
// write path must call invalidateSequenceInventoryHash(). A store that could not be read is tried again every 5 s
// (for the 2 Hz check); now = true tries at once - an explicit request (?SEQ,NAMES, a peer's names request), which
// answered "try again" for up to 5 s after the background check met a store it could not mount (ncmesh.seq_pull_paged,
// run 20261023-213338: right after a burst of saves).
uint32_t sequenceInventoryHash(bool now = false);
void     invalidateSequenceInventoryHash();
void eraseStoredCommandByName(const String &name);

bool clearAllStoredCommands();   // the store and NVS; says so and returns false on a failure
void migrateOldStoredCommands();

void storeKyberSettings(const String &message);
void loadKyberSettings();
void printKyberSettings();
void saveKyberTargets();
void loadKyberTargets();
bool kyberModeReservesPort(int port);   // the one port a Kyber mode takes from devices/PWM (WCB_Storage.cpp)
// Add-only reconcile: give every configured Maestro that lacks one an enabled
// kyberTargets[] entry, WITHOUT disturbing existing entries (or their documented
// remote ports). Used when WDP auto-learns a remote Maestro so a Kyber-LOCAL host
// begins forwarding to it with no manual ?KYBER,LOCAL re-issue. Returns # added.
void printKyberList();


void saveBroadcastSettingsToPreferences();
void loadBroadcastSettingsFromPreferences();

void loadLocalFunctionIdentifierAndCommandCharacter();
void saveLocalFunctionIdentifierAndCommandCharacter();

void loadESPNowPasswordFromPreferences();
void setESPNowPassword(const char *password);

void setCommandDelimiter(char delimiter);
void loadCommandDelimiter();

void eraseNVSFlash();
void printNvsUsage();          // ?NVS - read-only storage usage by namespace

extern bool isSerialPortUsedForPWMInput(int port);
extern bool isSerialPortPWMOutput(int port);
extern bool isSerialPortUsedForMP3(int port);

void loadSerialLabelsFromPreferences();
void saveSerialLabelToPreferences(int port, const String &label);
void clearSerialLabel(int port);

// Serial monitoring
extern bool serialMonitorEnabled[5];
extern bool mirrorToUSB;
extern bool mirrorToKyber;

// Broadcast blocking
extern bool blockBroadcastFrom[5];

void loadSerialMonitorSettings();
void saveSerialMonitorSettings();
void loadBroadcastBlockSettings();
void saveBroadcastBlockSettings();

void addSerialMonitorMapping(const String &message);
void removeSerialMonitorMapping(const String &portStr);
void clearAllSerialMonitorMappings();
void listSerialMonitorMappings();
void saveSerialMonitorMappings();
void loadSerialMonitorMappings();
bool isSerialPortMonitored(int port); 

bool isSerialPortRawMapped(int port);
void setSerialMappingRawMode(int inputPort, bool raw);

// Maestro configuration storage
void saveMaestroSettings();
void loadMaestroSettings();
void normalizeMaestroSelfSlots();   // repair legacy remote-to-self slots (call after WCB_Number is loaded)
void printMaestroSettings();
void saveETMSettings();
void loadETMSettings();

#endif