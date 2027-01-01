
/*
____    __    ____  __  .______       _______  __       _______      _______.     _______.                                           
\   \  /  \  /   / |  | |   _  \     |   ____||  |     |   ____|    /       |    /       |                                           
 \   \/    \/   /  |  | |  |_)  |    |  |__   |  |     |  |__      |   (----`   |   (----`                                           
  \            /   |  | |      /     |   __|  |  |     |   __|      \   \        \   \                                               
   \    /\    /    |  | |  |\  \----.|  |____ |  `----.|  |____ .----)   |   .----)   |                                              
    \__/  \__/     |__| | _| `._____||_______||_______||_______||_______/    |_______/                                               
                                                                                                                                     
  ______   ______   .___  ___. .___  ___.  __    __  .__   __.  __    ______      ___      .___________. __    ______   .__   __.    
 /      | /  __  \  |   \/   | |   \/   | |  |  |  | |  \ |  | |  |  /      |    /   \     |           ||  |  /  __  \  |  \ |  |    
|  ,----'|  |  |  | |  \  /  | |  \  /  | |  |  |  | |   \|  | |  | |  ,----'   /  ^  \    `---|  |----`|  | |  |  |  | |   \|  |    
|  |     |  |  |  | |  |\/|  | |  |\/|  | |  |  |  | |  . `  | |  | |  |       /  /_\  \       |  |     |  | |  |  |  | |  . `  |    
|  `----.|  `--'  | |  |  |  | |  |  |  | |  `--'  | |  |\   | |  | |  `----. /  _____  \      |  |     |  | |  `--'  | |  |\   |    
 \______| \______/  |__|  |__| |__|  |__|  \______/  |__| \__| |__|  \______|/__/     \__\     |__|     |__|  \______/  |__| \__|    
                                                                                                                                     
.______     ______        ___      .______       _______          _______    __    ____   ______ .______   ___                       
|   _  \   /  __  \      /   \     |   _  \     |       \        /  /\   \  /  \  /   /  /      ||   _  \  \  \                      
|  |_)  | |  |  |  |    /  ^  \    |  |_)  |    |  .--.  |      |  |  \   \/    \/   /  |  ,----'|  |_)  |  |  |                     
|   _  <  |  |  |  |   /  /_\  \   |      /     |  |  |  |      |  |   \            /   |  |     |   _  <   |  |                     
|  |_)  | |  `--'  |  /  _____  \  |  |\  \----.|  '--'  |      |  |    \    /\    /    |  `----.|  |_)  |  |  |                     
|______/   \______/  /__/     \__\ | _| `._____||_______/       |  |     \__/  \__/      \______||______/   |  |                     
                                                                 \__\                                      /__/                                                  
*/                                                                                                 
                                                                                                                 
/////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
///*****                                                                                                         *****////
///*****                                          Created by Greg Hulette.                                      *****////
///*****                                          Version 7.2.1_011731RJAN2027                                  *****////
///*****                                                                                                        *****////
///*****                                 So exactly what does this all do.....?                                 *****////
///*****                       - Receives commands via Serial or ESP-NOW                                        *****////
///*****                       - Sends Serial commands to other locally connected devices                       *****////
///*****                       - Sends Serial commands to other remotely connected devices                      *****////
///*****                       - Serial Commands sent ends with a Carriage Return "\r"                          *****////     
///*****                       - Controls Maestro Servo Controller via Serial Commands                          *****////  
///*****                       - Serial Commands sent ends with a Carriage Return "\r"                          *****////
///*****                       - Controls Maestro Servo Controller via Kyber                                    *****//// 
///*****                       - Store commands and recall them for later processing                            *****////
///*****                       - Servo passthrough from RC Receiver to remote servo                             *****////
///*****                       - PWM Passthrough natively with PWM Mapping Commands                             *****////
///*****                       - Complete Control of broadcast messages                                         *****////
///*****                                                                                                        *****////
///*****                            Full command syntax and description can be found at                         *****////
///*****                      https://github.com/greghulette/Wireless_Communication_Board-WCB/wiki              *****////
///*****                                                                                                        *****////
/////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////


/*
▄▄▄▄  ▄▄▄  ▄▄▄▄   ▄▄▄▄   ▄▄▄▄▄▄▄   ▄▄▄    ▄▄▄ ▄▄▄▄▄ ▄▄▄    ▄▄▄  ▄▄▄▄▄▄▄      ▄▄▄  ▄▄▄  ▄▄▄▄▄▄▄  ▄▄▄▄▄▄▄      ▄▄▄▄▄▄▄  ▄▄▄▄▄▄▄ ▄▄▄▄▄▄▄   ▄▄▄▄▄▄▄  ▄▄▄▄▄▄▄  
▀███  ███  ███▀ ▄██▀▀██▄ ███▀▀███▄ ████▄  ███  ███  ████▄  ███ ███▀▀▀▀▀      ███  ███ █████▀▀▀ ███▀▀▀▀▀     ███▀▀▀▀▀ █████▀▀▀ ███▀▀███▄ ▀▀▀▀████ ▀▀▀▀████ 
 ███  ███  ███  ███  ███ ███▄▄███▀ ███▀██▄███  ███  ███▀██▄███ ███           ███  ███  ▀████▄  ███▄▄        ███▄▄     ▀████▄  ███▄▄███▀   ▄▄██▀     ▄██▀  
 ███▄▄███▄▄███  ███▀▀███ ███▀▀██▄  ███  ▀████  ███  ███  ▀████ ███  ███▀     ███▄▄███    ▀████ ███          ███         ▀████ ███▀▀▀▀       ███▄  ▄███▄▄▄ 
  ▀████▀████▀   ███  ███ ███  ▀███ ███    ███ ▄███▄ ███    ███ ▀██████▀      ▀██████▀ ███████▀ ▀███████     ▀███████ ███████▀ ███       ███████▀ ████████ 
                                                                                                                                                         
▄▄▄▄▄▄▄     ▄▄▄▄▄     ▄▄▄▄   ▄▄▄▄▄▄▄   ▄▄▄▄▄▄       ▄▄▄▄▄▄▄     ▄▄▄▄    ▄▄▄▄▄▄▄ ▄▄▄   ▄▄▄   ▄▄▄▄    ▄▄▄▄▄▄▄   ▄▄▄▄▄▄▄                                     
███▀▀███▄ ▄███████▄ ▄██▀▀██▄ ███▀▀███▄ ███▀▀██▄     ███▀▀███▄ ▄██▀▀██▄ ███▀▀▀▀▀ ███ ▄███▀ ▄██▀▀██▄ ███▀▀▀▀▀  ███▀▀▀▀▀                                     
███▄▄███▀ ███   ███ ███  ███ ███▄▄███▀ ███  ███     ███▄▄███▀ ███  ███ ███      ███████   ███  ███ ███       ███▄▄                                        
███  ███▄ ███▄▄▄███ ███▀▀███ ███▀▀██▄  ███  ███     ███▀▀▀▀   ███▀▀███ ███      ███▀███▄  ███▀▀███ ███  ███▀ ███                                          
████████▀  ▀█████▀  ███  ███ ███  ▀███ ██████▀      ███       ███  ███ ▀███████ ███  ▀███ ███  ███ ▀██████▀  ▀███████                                     
                                                                                                                                                          
▄▄▄▄▄▄▄     ▄▄▄▄▄▄▄     ▄▄▄  ▄▄▄         ▄▄▄▄▄   ▄▄▄    ▄▄▄ ▄▄▄      ▄▄▄   ▄▄▄                                                                            
▀▀▀▀████    ▀▀▀▀████    ███  ███       ▄███████▄ ████▄  ███ ███      ███   ███                                                                            
  ▄▄██▀       ▄▄██▀     ███▄▄███       ███   ███ ███▀██▄███ ███      ▀███▄███▀                                                                            
    ███▄        ███▄     ▀▀▀████       ███▄▄▄███ ███  ▀████ ███        ▀███▀                                                                              
███████▀ ██ ███████▀ ██     ████        ▀█████▀  ███    ███ ████████    ███                                                                               
*/

// ============================= Librarires  =============================
// WCB_RemoteTerm.h MUST be first: it redefines Serial → WCBDebugSerial
// so every subsequent header and source file sees the redirection.
#include "WCB_RemoteTerm.h"

//You must install these into your Arduino IDE
#include "src/EspSoftwareSerial/SoftwareSerial.h"   // EspSoftwareSerial 8.1.0, vendored + level-RX patch (tracker #78) - no install
#include "WCB_SoftSerial.h"                 // S3-S5: library RX + RMT hardware-timed TX (tracker #16)
#include <Adafruit_NeoPixel.h>              // Adafruit NeoPixel library by Adafruit V1.15.3

//  All of these librarires are included in the ESP32 by Espressif board library V3.3.4
#include <Arduino.h>
#include <functional>                       // std::function — shared config emitter (collectConfigCommands)
#include <esp_wifi.h>
#include <esp_now.h> 
#include <WiFi.h>
#include <HardwareSerial.h>
#include "WCB_Storage.h"
#include "WCB_SeqStore.h"   // stored sequences: their own store, not NVS
#include "WCB_SeqRepeat.h"  // ;R: repeat a stored sequence (slots served from loop())
#include <WcbCmd.h>          // shared ;M/;A/;L/;H/;D → native-byte translators (WCBCMD_VERSION); the SAME lib NaviCore compiles
#include "WCB_Maestro.h"
#include "WCB_MP3.h"
#include "WCB_DFP.h"
#include "WCB_HCR.h"
#include "WCB_WLED.h"
#include "WCB_WDP.h"
#include "WCB_WiFi.h"
#include "WCB_WS.h"
#include "WCB_ChanSync.h"   // channel sync: the mesh on one channel, MOVE / PROBE / REPLY (docs/CHANNEL_SYNC.md)
#include "WCB_LoopWatch.h"
#include "WCB_Variables.h"
#include "wcb_pin_map.h"
#include "command_timer_queue.h"
#include "esp_task_wdt.h"
#include "esp_system.h"
#include "esp_heap_caps.h" // ?STATS Heap line: byte-addressable heap (MALLOC_CAP_8BIT)
#include "esp_timer.h"   // one-shot boot-guard timer (cold-boot auto-recovery)
#include "esp_ota_ops.h" // esp_ota_get_bootloader_description (boot banner)
#include "rom/rtc.h"     // rtc_get_reset_reason (low-level per-core boot telemetry)
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include "WCB_PWM.h"
#include "WCB_Help.h"
#include "WCB_OTA.h"   // ESP-NOW relay OTA (P1: local ?OTALOCAL,* USB driver + write core)
#include "WCB_EspNow.h"   // wcbEspNowSend: every ESP-NOW send is paced to the radio (CLAUDE.md rule 16)
#include "WCB_ConfigParts.h"  // mesh config pull: parts split/framing arithmetic (pure; tests/config_parts_test.cpp)
#include "WCB_ResultWire.h"   // STATS / ETM / SEQGET results in parts (pure; tests/result_parts_test.cpp; shared with WCB_Client)
#include "WCB_Fault.h"         // ?DEBUG,FAULT,<NAME> test knobs (debugFaultCommand)
#include "driver/gpio.h"  // clearStaleGpioInterrupts (boot): gpio_intr_disable / gpio_set_intr_type
#include "hal/gpio_ll.h"  // ...and the GPIO register block it inspects

/////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
///*****                                                                                                        *****////
///*****                                    DO NOT CHANGE ANYTHING IN THIS FILE                                 *****////
///*****                             All variables should be changed via the command line                       *****////
///*****                                                                                                        *****////
/////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////



// ============================= WCB System Constants =============================
// Defined here and also in WCB_Storage.h (with #ifndef guard) for .cpp file visibility
#ifndef MAX_WCB_COUNT
#define MAX_WCB_COUNT        20   // Maximum number of WCB peers (limited by ESP-NOW unicast peer count)
#define WCB_TARGET_BROADCAST  0   // Target ID: broadcast to all WCBs
#define WCB_TARGET_RAW_SERIAL 97  // Target ID: raw serial port mapping packets (formerly 8)
#define WCB_TARGET_KYBER      98  // Target ID: Kyber bridge packets (formerly 9)
#endif

// Special peer ID (NaviCore) — runtime-configurable via ?SPECIAL,ON,<id> (default 20).
// Kept OUTSIDE the #ifndef guard above: that guard is skipped whenever MAX_WCB_COUNT is
// already defined (via WCB_Storage.h), which would drop this definition and break linking.
uint8_t WCB_SPECIAL_PEER_ID = 20;

// ============================= Global Variables =============================
// Number of WCB boards in the system
int WCB_Number = 1;                                                 // Default to WCB1.  Change to match your setup here or via command line
String wcb_alias = "";                                              // Friendly per-WCB name (e.g. "Body"); set via ?ALIAS,<text>; ≤24 chars; "" = unset
int Default_WCB_Quantity = 1;                                       // Default setting.  Change to match your setup here or via command line

// Special peer: when enabled, WCB_SPECIAL_PEER_ID is always registered as a peer
// regardless of Default_WCB_Quantity (for future use)
bool specialPeerEnabled = false;  // Controlled via ?SPECIAL,ON/OFF — saved to preferences
void enableControllerPeer(uint8_t id);   // enable + persist + live-register the controller (special) peer

// MAC Octets
uint8_t umac_oct2 = 0x00;                                           // Default setting.  Change to match your setup here or via command line
uint8_t umac_oct3 = 0x00;                                           // Default setting.  Change to match your setup here or via command line
uint8_t meshChannel = WCB_MESH_CHANNEL_DEFAULT;                     // ESP-NOW mesh channel (1–11; 12-13 under a ?REGION that allows them); loaded from NVS. All WCBs + clients must match.  ?WCBCH / Wizard to change; channel sync moves it with the mesh

// User-defined ESP-NOW password
char espnowPassword[40] = "change_me_or_risk_takeover";      // Default setting. Change to match your setup here or via command line.  Lower case characters only!

// Delimiter character (default '^')
char commandDelimiter = '^';                                        // Default setting.  Change to match your setup here or via command line
String commentDelimiter = "***";                                  // Default setting.  Change to match your setup here or via command line

// Characters for local functions and commands
char LocalFunctionIdentifier = '?';                                 // Default setting.  Change to match your setup here or via command line
char CommandCharacter = ';';                                        // Default setting.  Change to match your setup here or via command line

bool maestroEnabled = false;
bool Kyber_Local = false;    // this tracks if the Kyber is plugged into this board directly
bool Maestro_Remote = false;  // board hosts a Maestro driven remotely (Kyber/NaviCore elsewhere): accepts Pololu/Maestro packets over the ESP-NOW mesh and relays to the local Maestro. Set by ?MAESTRO,REMOTE (alias: ?KYBER,REMOTE).
String Kyber_Location;
int kyberLocalPort = 0;      // serial port number Kyber is physically connected to; 0 whenever Kyber_Local is false (?KYBER,CLEAR/REMOTE and loadKyberSettings zero it) - KyberLocalTask and maestroPortOwnedByKyberBridge gate on it alone
// Which Kyber bridge tasks setup() created. They are never deleted, and ?KYBER / ?MAESTRO / WDP change
// the mode flags above at runtime, so "is a task reading this port" is these AND the live flags - see
// maestroPortOwnedByKyberBridge(). Written once in setup() before any task starts, read-only after.
bool kyberLocalTaskStarted  = false;
bool kyberRemoteTaskStarted = false;

// Flag to track if last received message was via ESP-NOW
bool lastReceivedViaESPNOW = false;

// True while the command currently being dispatched is a command from INSIDE a stored
// sequence body (as opposed to a top-level command typed at a console or arrived over the
// mesh). Snapshotted per queue item at enqueue and restored at drain, exactly like
// espnowOrigin/lastReceivedViaESPNOW. Used so that a top-level `;C`/`;SEQ` recall fans the
// trigger out to the mesh, but a NESTED `;C` inside a running sequence body does not.
bool inSequenceBody = false;

// Lineage of the command being dispatched (see SeqPath, WCB_Storage.h). Restored per item at drain like
// inSequenceBody, but read and written ONLY on the loop task, so serialCommandTask cannot clobber it the way it
// can inSequenceBody (it resets that flag while loop() may be mid-way through a sequence item).
SeqPath seqCurPath = {};
static TaskHandle_t seqLoopTask = nullptr;   // captured first thing in setup(): setup() and loop() share the loop task
bool seqOnLoopTask() { return seqLoopTask && xTaskGetCurrentTaskHandle() == seqLoopTask; }

// Debugging flag (default: off)
bool debugEnabled = false; 
bool debugMaestro = false;
bool debugPWMEnabled = false;
bool debugPWMPassthrough = false;  // Debug flag for PWM passthrough operations
// WCB Board HW and SW version Variables
int wcb_hw_version = 0;  // Default = 0, Version 1.0 = 1 Version 2.1 = 21, Version 2.3 = 23, Version 2.4 = 24, Version 3.1 = 31, Version 3.2 = 32
String SoftwareVersion = "7.2.1_011731RJAN2027";

// ESP-NOW Statistics
unsigned long espnowSendAttempts = 0;
unsigned long espnowSendSuccess = 0;
unsigned long espnowSendFailed = 0;

// Regular command messages
unsigned long espnowCommandAttempts = 0;
unsigned long espnowCommandSuccess = 0;
unsigned long espnowCommandFailed = 0;

// PWM passthrough messages
unsigned long espnowPWMAttempts = 0;
unsigned long espnowPWMSuccess = 0;
unsigned long espnowPWMFailed = 0;

// Raw data (Kyber)
unsigned long espnowRawAttempts = 0;
unsigned long espnowRawSuccess = 0;
unsigned long espnowRawFailed = 0;
// ============================= ETM - Ensured Transmission Mode =============================
// ETM Structs
typedef struct __attribute__((packed)) {
  char structPassword[40];
  char structSenderID[4];
  char structTargetID[4];
  uint8_t structCommandIncluded;
  char structCommand[200];
  uint8_t structPacketType;
  uint16_t structSequenceNumber;
} espnow_struct_message_etm;

// ETM Packet Types
// Longest command that still fits alongside the ETM checksum suffix.
// structCommand is char[200] and the copies into it are strncpy(..., sizeof-1) = 199 chars.
// The suffix "|CRC" + 8 hex digits is 12 chars, so 199 - 12 = 187.
//
// Over this length the CRC was sliced off in transit, and the receiver then rejected the packet
// at the "missing CRC" / "CRC mismatch" branches — AFTER it had already sent the ACK. The sender
// therefore recorded a successful delivery, ETM never retried, and ?STATS showed 100%. Silent
// data loss that actively reported success.
#define ETM_MAX_CMD_WITH_CRC  187

// Max DATA bytes in one WCB_TARGET_RAW_SERIAL chunk. The sender and the receive-side bound must
// agree: the receiver rejects a larger chunk outright, so a sender using a bigger figure loses
// those bytes silently. Kept as one constant so the two cannot drift apart again.
#define RAW_SERIAL_MAX_CHUNK  177

#define PACKET_TYPE_COMMAND   0
#define PACKET_TYPE_ACK       1
#define PACKET_TYPE_HEARTBEAT 2
#define PACKET_TYPE_ETM_BOOT  11  // one-shot "I just (re)booted" announce — shares the
                                  // espnow_struct_message_etm wire size as HEARTBEAT so it
                                  // routes to the ETM handler; lets a relay print "came
                                  // ONLINE" after a fast reboot that never crossed offline.
#define PACKET_TYPE_WDP       12  // WDP discovery advert — rides the espnow_struct_message_etm
                                  // wire size (like HEARTBEAT/ETM_BOOT); TLV identity/capability
                                  // payload in structCommand[200]. See WCB_WDP.{h,cpp}.
#define PACKET_TYPE_WDP_DA    17  // WDP-DA device-list frame: the devices announcing on this
                                  // board's serial ports, same struct as the advert. Its own type
                                  // on purpose: released firmware and WCB_Client drop an ETM
                                  // packet type they don't know (the fall-through return at the
                                  // end of the ETM receive path), whereas on type 12 an older
                                  // board would decode it as an empty advert and blank the sender.
// Remote Management Packet Types
#define PACKET_TYPE_MGMT_FRAG   3   // config chunk from relay → target (wizard origin)
#define PACKET_TYPE_MGMT_ACK    4   // execution ACK from target → relay
#define PACKET_TYPE_MGMT_FRAG_UNICAST 5  // chunk sent DIRECTLY by a WCB_Client
                                         // (1.3.1+) — reassembled command keeps
                                         // unicast semantics (no re-broadcast)
#define PACKET_TYPE_CONFIG_REQ  5   // relay → target: request current config
#define PACKET_TYPE_CONFIG_FRAG 6   // target → relay: config response fragment
#define PACKET_TYPE_STATS_REQ   7   // relay → target: request ESP-NOW stats
#define PACKET_TYPE_ETM_REQ     8   // relay → target: request ETM characterization
#define PACKET_TYPE_STATS_FRAG  9   // target → relay: ?STATS response fragment
#define PACKET_TYPE_ETM_FRAG    10  // target → relay: ?ETM,CHAR response fragment
// 11 = ETM_BOOT, 12 = WDP, 17 = WDP_DA (declared above with the ETM-struct types), 18/19 = config
// parts (below), 20+ = OTA.
#define PACKET_TYPE_SEQ_REQ     13  // relay → target: request stored-sequence NAMES
#define PACKET_TYPE_SEQ_FRAG    14  // target → relay: sequence-name response fragment
                                    // Names only — deliberately NOT the values. The
                                    // config pull already carries values and a real
                                    // sequence set pushes it against the 16-chunk
                                    // ceiling; an inventory is ~16 bytes per entry.
#define PACKET_TYPE_SEQVAL_REQ  15  // relay → target: request ONE sequence by key
#define PACKET_TYPE_SEQVAL_FRAG 16  // target → relay: that sequence's value
                                    // One at a time, by key. A single value is bounded
                                    // (~1800 chars ≈ 10 of 16 chunks) whereas the whole
                                    // set is not — a consumer walks the name list and
                                    // pulls each key, which has no aggregate ceiling and
                                    // resumes cleanly if a board drops mid-walk.
#define PACKET_TYPE_CONFIG_PART      18  // target → relay: one part of a config over 2912 chars,
                                         // or a pull error (WCB_ConfigParts.h). Its own type on
                                         // purpose: every older relay drops a 230-byte frame whose
                                         // type it does not know, while type 6 it prints as
                                         // [MGMT:CONFIG,n] - which every Wizard before F13 stores
                                         // as the board's config, with no checksum test.
#define PACKET_TYPE_CONFIG_REQ_PARTS 19  // relay → target: CONFIG_REQ (same 43-byte struct) from a
                                         // requester that accepts parts. Older targets drop it at
                                         // the receive filter and answer the type-5 copies behind it.
// 20-24 = OTA, 25-27 = channel sync (ETM struct).
#define PACKET_TYPE_SEQ_PAGE_REQ     28  // relay → target: ONE PAGE of the sequence names (59-byte struct,
                                         // espnow_struct_seqpage_req). Sent ahead of type-13 copies: an older
                                         // target drops it at the 59-byte filter and answers those.
#define PACKET_TYPE_SEQ_PAGE         29  // target → relay: that page (230-byte frags). Only a list that does not
                                         // fit one type-14 reply is paged, and only to a requester that asked
                                         // with type 28 (WCB_SeqNamesWire.h, docs/SEQUENCE_INVENTORY.md §3).
static_assert(PACKET_TYPE_SEQ_REQ == seqn::PT_SEQ_REQ && PACKET_TYPE_SEQ_FRAG == seqn::PT_SEQ_FRAG &&
              PACKET_TYPE_SEQ_PAGE_REQ == seqn::PT_PAGE_REQ && PACKET_TYPE_SEQ_PAGE == seqn::PT_PAGE,
              "WCB_SeqNamesWire.h packet types != WCB.ino's");
// A ?MGMT,STATS / ETM,CHAR / SEQGET result too long for one reply, in parts (WCB_ResultWire.h, docs/MGMT_RELAY.md §10).
// Sent ahead of the old request (7 / 8 / 15): an older target drops the 59-byte frame at its receive filter and answers
// the old one; a newer one answers the first new one and takes the old one for a copy. Parts go only to a requester that
// asked with one of these, and only for a result that does not fit one reply.
#define PACKET_TYPE_RESULT_REQ       30  // relay → target (59 B): start a STATS / ETM result in parts, or ask one part
#define PACKET_TYPE_SEQVAL_PART_REQ  31  // relay → target (59 B): one part of a stored sequence, by key
#define PACKET_TYPE_STATS_PART       32  // target → relay (230-byte frags): one part of a ?STATS
#define PACKET_TYPE_ETM_PART         33  // target → relay: one part of an ETM characterization result
#define PACKET_TYPE_SEQVAL_PART      34  // target → relay: one part of "<key>,OK,<value>"
static_assert(PACKET_TYPE_RESULT_REQ == rparts::PT_RESULT_REQ && PACKET_TYPE_SEQVAL_PART_REQ == rparts::PT_SEQVAL_PART_REQ &&
              PACKET_TYPE_STATS_PART == rparts::PT_STATS_PART && PACKET_TYPE_ETM_PART == rparts::PT_ETM_PART &&
              PACKET_TYPE_SEQVAL_PART == rparts::PT_SEQVAL_PART && PACKET_TYPE_STATS_REQ == rparts::PT_STATS_REQ &&
              PACKET_TYPE_ETM_REQ == rparts::PT_ETM_REQ && PACKET_TYPE_STATS_FRAG == rparts::PT_STATS_FRAG &&
              PACKET_TYPE_ETM_FRAG == rparts::PT_ETM_FRAG && PACKET_TYPE_SEQVAL_REQ == rparts::PT_SEQVAL_REQ &&
              PACKET_TYPE_SEQVAL_FRAG == rparts::PT_SEQVAL_FRAG, "WCB_ResultWire.h packet types != WCB.ino's");

#define CONFIG_PAYLOAD_SIZE       183  // sizeof(espnow_struct_config_frag) = 230 — distinct from 226, 249, 252
#define CONFIG_SESSION_TIMEOUT_MS 10000


bool debugMGMT = false;         // remote management protocol — off by default
bool debugRawSerial = false;    // raw serial mapping — logs byte-level traffic in/out
// debugRaw consolidated into debugMaestro

bool debugHCR = false;          // HCR command/status debug — off by default

// ETM Settings (NVS stored)
bool debugETM = false;
bool etmEnabled = true;   // NVS default is also true — overwritten at boot by loadETMSettings()
int etmBootHeartbeatSec = 2;
int etmHeartbeatSec = 10;
int etmMissedHeartbeats = 5;   // (etmHeartbeatSec+1)*5 = 55s offline window — widened from 3/33s so a few lost broadcast heartbeats on a busy mesh don't flap a live board (mirrors WCBClient _missedBeforeOffline)
int etmTimeoutMs = 500;
int etmCharMessageCount = 20;
int etmCharDelayMs = 100;
bool etmChecksumEnabled = true;    // ETM packet checksum verification (on by default)
bool etmCharDebugWasSaved = false;   // was debugETM on before char test started

// ── RC-Controller JSON-relay subscription ────────────────────────────────────
// rc_telemetry.h on the RC broadcasts JSON heartbeats / channels / triggers
// over the WCB network.  This bridge forwards them to USB Serial so a
// browser-side config tool can read them via Web Serial.  But broadcasting
// to USB unconditionally spams anyone tethered to the bridge for OTHER
// reasons (Direct USB to a different prop, ?CS configuration, etc).
//
// Solution: only relay JSON when a host is actively using this bridge as a
// WCB transport.  Receiving any ";w<id>,<cmd>" from USB pushes this timer
// 20 s into the future; the JSON passthrough only fires while now < this
// deadline.  Config tool's Via-WCB keep-alive PING (every 10 s) keeps it
// hot; Direct-USB users never send ;w so they never see relay output.
//
// Sentinel: 0 means "never subscribed".  This matters because of millis()
// wraparound — if the deadline is left at 0 and millis() exceeds INT32_MAX
// (24.85 days uptime), the signed-cast comparison below would
// spuriously flip true and start relaying without a host.  Always guard
// the comparison with a `!= 0` check.
//
// volatile: written on Core 1 (processWCBMessage in serialCommandTask) and
// read on Core 0 (rcJsonRelaySubscribed() in the ESP-NOW receive callback).
// Aligned 32-bit access is atomic on Xtensa, so volatile (no caching/hoist)
// is sufficient — no queue/mutex needed for this single scalar.
volatile uint32_t rcJsonRelaySubscribedUntilMs = 0;

// Helper for the "relay is currently subscribed" check.  Uses the signed-
// difference trick so it survives millis() wraparound CORRECTLY: while
// a real subscription is active (`deadline != 0`), the cast-compare
// detects the negative delta as "deadline still in the future".  When
// `deadline == 0` we short-circuit to false — see comment above.
static inline bool rcJsonRelaySubscribed() {
  if (rcJsonRelaySubscribedUntilMs == 0) return false;
  return (int32_t)(millis() - rcJsonRelaySubscribedUntilMs) < 0;
}

// ── JSON relay queue (cross-core Serial output serialization) ────────────────
// RC-Controller broadcasts arrive in the ESP-NOW receive callback, which
// runs on the WiFi task (Core 0).  The main loop on Core 1 also writes to
// Serial (boot logs, "Sending Unicast..." debug, etc).  ESP32's Serial
// (HWCDC or UART) is NOT atomic across cores — concurrent writes can
// interleave at byte granularity, producing garbled JSON that the config
// tool's web-serial parser can't process.  Observed symptom: occasional
// `<{"type":"rc_ch"...}Sending Unicast...` concatenated lines.
//
// Fix: never call Serial.println(etmCmd) from the WiFi-task callback.
// Instead, push the JSON line into a FreeRTOS queue, and drain the queue
// from the main loop (Core 1) where it can write without contention.
//
// Sized to comfortably exceed a 40-fragment GET_CONFIG burst PLUS the RC's
// concurrent rc_hb / rc_ch telemetry that may interleave with it.
// 64 × 220 = ~14 KB heap — acceptable on the ESP32, and the extra headroom
// over the bare 40-fragment burst is what keeps a config pull from dropping
// a fragment if loop() stalls briefly (e.g. on an NVS commit).
constexpr size_t RC_JSON_QUEUE_SLOTS = 64;
constexpr size_t RC_JSON_MAX_LEN     = 220;
struct RcJsonRelaySlot {
  char buf[RC_JSON_MAX_LEN];
};
QueueHandle_t rcJsonRelayQueue = nullptr;
// Diagnostic: counts JSON lines dropped because the relay queue was full.
// A silent drop makes a browser config-pull time out with no explanation;
// surfacing the count turns that into a diagnosable event.
volatile uint32_t rcJsonRelayDrops = 0;
// Guards the increment above. Reached from the WiFi task and from otaRelayPrint(), so a bare
// `++` on the volatile is a non-atomic read-modify-write (and a deprecation warning besides).
static portMUX_TYPE rcJsonDropMux = portMUX_INITIALIZER_UNLOCKED;

// While this board is actively relaying an OTA stream to a target, the per-chunk
// [OTA:ACK,...] line (the browser's flow-control token) shares the relay queue
// above. A chatty controller on the mesh — e.g. NaviCore broadcasting rc_hb /
// rc_ch JSON continuously — can otherwise flood that 64-slot queue and get an
// OTA ACK DROPPED on overflow; a single lost ACK stalls the transfer until the
// target's session timeout (looked like a hang at ~70%). So pause the RC-JSON /
// ETM passthrough for the duration of a transfer. Refreshed on every ?OTA
// command; expires a few seconds after the stream ends.
volatile uint32_t otaRelayForwardUntilMs = 0;
static inline bool otaRelayForwarding() {
  return otaRelayForwardUntilMs != 0 && (int32_t)(millis() - otaRelayForwardUntilMs) < 0;
}

// Drains the relay queue to Serial.  Safe to call frequently from the main
// loop; runs in bounded time (drains whatever fits in one swing, returns
// immediately if empty).
static inline void drainRcJsonRelay() {
  if (!rcJsonRelayQueue) return;
  RcJsonRelaySlot slot;
  while (xQueueReceive(rcJsonRelayQueue, &slot, 0) == pdTRUE) {
    Serial.println(slot.buf);
  }
}

// Pushes a JSON line into the relay queue from the ESP-NOW callback.
// Non-blocking (0 timeout) — if the queue is full, the line is dropped
// rather than blocking the WiFi task.  Dropping is preferable to blocking
// because the WiFi task can't service incoming packets while blocked.
static inline void enqueueRcJsonRelay(const String& jsonLine) {
  if (!rcJsonRelayQueue) return;
  RcJsonRelaySlot slot;
  strncpy(slot.buf, jsonLine.c_str(), sizeof(slot.buf) - 1);
  slot.buf[sizeof(slot.buf) - 1] = '\0';
  // Non-blocking (0 timeout): a full queue drops the line rather than
  // blocking the WiFi task.  But count + log the drop — a dropped CONFIG
  // fragment silently fails the browser's reassembly, so we never want this
  // to be invisible.  (Serial.printf is safe here: drops are rare and this
  // is the exceptional path, not the per-packet hot path.)
  if (xQueueSend(rcJsonRelayQueue, &slot, 0) != pdTRUE) {
    // Not `rcJsonRelayDrops++`: that is a non-atomic read-modify-write on a volatile, which the
    // compiler also deprecation-warns about. enqueueRcJsonRelay is reached from the WiFi task AND
    // from otaRelayPrint(), so two increments could interleave and lose a count — on the one
    // diagnostic whose entire purpose is that drops must never be invisible.
    portENTER_CRITICAL(&rcJsonDropMux);
    uint32_t dropCount = ++rcJsonRelayDrops;
    portEXIT_CRITICAL(&rcJsonDropMux);
    Serial.printf("[RCBRG] relay queue FULL — dropped a JSON line (total drops=%lu)\n",
                  (unsigned long)dropCount);
  }
}

// Non-static bridge so WCB_OTA.cpp's relay ACK handler can defer its Serial
// output to loop() too (it runs in the ESP-NOW callback / WiFi task, where a
// direct Serial write can interleave with Core-1 output and garble the
// browser's [OTA:ACK,...] flow-control token). Reuses the relay queue above.
void otaRelayPrint(const char *line) { enqueueRcJsonRelay(String(line)); }

// ── Pending-timer-chain queue ─────────────────────────────────────────────
// parseCommandGroups() writes the commandGroups std::vector AND mutates
// currentGroupIndex / commandTimerModeEnabled / waitingForNextGroup. It
// must NOT be called from the ESP-NOW WiFi-task callback because loop()
// concurrently iterates the same vector via processCommandGroups() — a
// vector resize concurrent with iteration is undefined behavior.
//
// Same pattern as rcJsonRelayQueue above: the callback enqueues the raw
// chain string; loop() drains and calls parseCommandGroups() for each.
//
// SEQ playback keeps calling parseCommandGroups() directly because it really does run inside
// loop() (recallCommandSlot ← recallStoredCommand ← processCommandCharcter ← handleSingleCommand
// ← loop()). The LOCAL-SERIAL path does NOT: processIncomingSerial runs on serialCommandTask
// (WCB.ino:7439), so its calls at :6431/:6490 are cross-task mutations of the same vector.
// That is handled on the consumer side instead — processCommandGroups() copies each group out
// before it yields and re-checks commandGroupsGeneration afterwards (command_timer.cpp), which
// is cheaper than routing the serial path through this queue and also covers stopTimerSequence().
// An earlier version of this comment claimed the serial path ran inside loop(); it never did.
//
// Slot size 220 covers the 200-byte ESP-NOW structCommand plus any CRC
// suffix that's already been stripped; a longer chain (FRAG reassembly, up to
// MGMT_MAX_CHUNKS x MGMT_PAYLOAD_SIZE) rides slot.longBuf. 8 slots ≈ 1.8 KB heap.
constexpr size_t TIMER_CHAIN_QUEUE_SLOTS = 8;
constexpr size_t TIMER_CHAIN_MAX_LEN     = 220;
struct PendingTimerChainSlot {
  char buf[TIMER_CHAIN_MAX_LEN];
  char *longBuf;       // a chain too long for buf - a multi-chunk FRAG or a WCB_Client fragmented unicast carries up
                       // to a few KB - malloc'd by the enqueuer, freed by the drain; nullptr otherwise
  bool espnowOrigin;   // origin captured at enqueue; restored before parseCommandGroups so
                       // the deferred timer group keeps the right ESP-NOW semantics.
  bool sequenceBody;   // sequence-body flag captured at enqueue; restored before parse so a
                       // nested recall inside a TIMER sequence body is not re-fanned out.
};
QueueHandle_t pendingTimerChainQueue = nullptr;
// Chains a receive path could not queue: counted where it happens (the WiFi task, which must not print - CLAUDE.md
// rule 11) and reported by the drain in loop(). Both losses were silent: a chain of TIMER_CHAIN_MAX_LEN characters or
// more was cut mid-token and run, and a full queue dropped it (WCB coverage re-scan #22). A long chain now rides a
// heap buffer, so what is left is a failed allocation (the heap is small: CLAUDE.md rule 14) or a full queue.
volatile uint32_t timerChainsNoMemory = 0;
volatile uint32_t timerChainsDropped = 0;

// Drain on loop() context only. Each parseCommandGroups() call clobbers
// the previous chain's state (same as before the queue) — if you want
// multiple chains in flight you'd need a different scheduler.
static inline void drainPendingTimerChains() {
  if (!pendingTimerChainQueue) return;
  static uint32_t reportedNoMem = 0, reportedDropped = 0;
  const uint32_t noMem = timerChainsNoMemory, dropped = timerChainsDropped;
  if (noMem != reportedNoMem) {
    Serial.printf("[TIMER] %lu received timer chain(s) not run: no memory for the chain\n",
                  (unsigned long)(noMem - reportedNoMem));
    reportedNoMem = noMem;
  }
  if (dropped != reportedDropped) {
    Serial.printf("[TIMER] %lu received timer chain(s) not run: %u already waiting\n",
                  (unsigned long)(dropped - reportedDropped), (unsigned)TIMER_CHAIN_QUEUE_SLOTS);
    reportedDropped = dropped;
  }
  PendingTimerChainSlot slot;
  while (xQueueReceive(pendingTimerChainQueue, &slot, 0) == pdTRUE) {
    // parseCommandGroups snapshots the current globals into commandGroupsEspnowOrigin /
    // commandGroupsSequenceBody for the deferred fire — set them to this chain's captured
    // origin + body-flag first.
    bool _savedEspNowOrigin = lastReceivedViaESPNOW;
    bool _savedSeqBody       = inSequenceBody;
    lastReceivedViaESPNOW = slot.espnowOrigin;
    inSequenceBody        = slot.sequenceBody;
    parseCommandGroups(String(slot.longBuf ? slot.longBuf : slot.buf));
    free(slot.longBuf);                   // nullptr for a chain that fit the slot
    lastReceivedViaESPNOW = _savedEspNowOrigin;
    inSequenceBody        = _savedSeqBody;
  }
}

// originEspnow / originSeqBody: -1 snapshots the globals (a caller on the loop task, where they describe the command
// being run); 0/1 says it outright. The ESP-NOW receive callback always says it: it runs on the WiFi task, and writing
// the globals there raced the loop task's broadcasts (WCB coverage re-scan #3).
static inline void enqueuePendingTimerChain(const String& chain, int originEspnow = -1, int originSeqBody = -1) {
  if (!pendingTimerChainQueue) return;
  PendingTimerChainSlot slot;
  slot.longBuf = nullptr;
  if (chain.length() >= sizeof(slot.buf)) {   // was cut to the slot and run (re-scan #22)
    slot.longBuf = faultTimerMem.take() ? nullptr   // ?DEBUG,FAULT,TIMERMEM: this copy fails, once (WCB_Fault.h)
                                        : (char *)malloc(chain.length() + 1);
    if (!slot.longBuf) {
      timerChainsNoMemory++;
      return;
    }
    memcpy(slot.longBuf, chain.c_str(), chain.length() + 1);
    slot.buf[0] = '\0';
  } else {
    strncpy(slot.buf, chain.c_str(), sizeof(slot.buf) - 1);
    slot.buf[sizeof(slot.buf) - 1] = '\0';
  }
  slot.espnowOrigin = (originEspnow >= 0) ? (originEspnow != 0) : lastReceivedViaESPNOW;   // for the deferred fire
  slot.sequenceBody = (originSeqBody >= 0) ? (originSeqBody != 0) : inSequenceBody;        // ...and body-or-not
  if (xQueueSend(pendingTimerChainQueue, &slot, 0) != pdTRUE) {
    free(slot.longBuf);
    timerChainsDropped++;
  }
}
// ETM Board Status Table
struct BoardStatus {
  bool online;
  unsigned long lastSeenMs;
  unsigned long messagesSent;
  unsigned long messagesAckd;
  unsigned long totalRetries;
  unsigned long totalFailed;
};
BoardStatus boardTable[MAX_WCB_COUNT];  // sized to max, indexed by (wcbNumber-1)

// boardTable[].online / .lastSeenMs are written from TWO cores: espNowReceiveCallback (WiFi task,
// core 0) marks a sender present, and loop() (core 1) sweeps it offline, evicts it, or clears it.
// Unlocked, the sweep could land between the callback's two stores, read online==true with the
// stale lastSeenMs, print a false "went OFFLINE" at the very moment the packet arrived, and leave a
// live peer offline until its next packet — which silently drops ETM ACK tracking to it (HIL #80).
// Merely reordering the stores isn't enough: the sweep's check-and-clear can still overwrite a
// concurrent online=true (lost update), and `millis() - lastSeenMs` wraps to ~49 days when
// lastSeenMs is stored after millis() was read. So every read-modify-write of the pair goes
// through these helpers, which hold boardTableMux. Rules: millis() is read BEFORE the lock (no
// call nests inside it), ages use a signed difference, and nothing prints or blocks inside it.
static portMUX_TYPE boardTableMux = portMUX_INITIALIZER_UNLOCKED;

// Signed age: a lastSeenMs stamped after `now` was read counts as 0 ms, never as a wrap.
static inline unsigned long boardAgeMs(unsigned long now, unsigned long seen) {
  long d = (long)(now - seen);
  return d > 0 ? (unsigned long)d : 0UL;
}

// A valid packet from board idx arrived: mark it present. Returns true on the offline->online edge.
static inline bool boardMarkSeen(int idx) {
  unsigned long now = millis();
  portENTER_CRITICAL(&boardTableMux);
  bool wasOffline = !boardTable[idx].online;
  boardTable[idx].lastSeenMs = now;
  boardTable[idx].online     = true;
  portEXIT_CRITICAL(&boardTableMux);
  return wasOffline;
}

// Offline sweep for one board: clears online iff it is online and silent past thrMs.
// Returns true when it cleared it (the caller prints, outside the lock).
static inline bool boardSweepOffline(int idx, unsigned long thrMs) {
  unsigned long now = millis();
  bool went = false;
  portENTER_CRITICAL(&boardTableMux);
  if (boardTable[idx].online && boardAgeMs(now, boardTable[idx].lastSeenMs) > thrMs) {
    boardTable[idx].online = false;
    went = true;
  }
  portEXIT_CRITICAL(&boardTableMux);
  return went;
}

static inline void boardMarkOffline(int idx) {
  portENTER_CRITICAL(&boardTableMux);
  boardTable[idx].online = false;
  portEXIT_CRITICAL(&boardTableMux);
}

// Stamp lastSeenMs without touching online (temporary-peer adoption).
static inline void boardStampSeen(int idx) {
  unsigned long now = millis();
  portENTER_CRITICAL(&boardTableMux);
  boardTable[idx].lastSeenMs = now;
  portEXIT_CRITICAL(&boardTableMux);
}

// Consistent snapshot of one board's presence. *ageMs = ms since its last packet (0 if never seen);
// *everSeen = lastSeenMs != 0. Returns online.
static inline bool boardPresence(int idx, unsigned long *ageMs, bool *everSeen = nullptr) {
  unsigned long now = millis();
  portENTER_CRITICAL(&boardTableMux);
  bool          on   = boardTable[idx].online;
  unsigned long seen = boardTable[idx].lastSeenMs;
  portEXIT_CRITICAL(&boardTableMux);
  if (ageMs)    *ageMs    = seen ? boardAgeMs(now, seen) : 0UL;
  if (everSeen) *everSeen = (seen != 0);
  return on;
}

// ── Dynamic peer membership ──────────────────────────────────────────────────
// The set of boards this WCB treats as mesh peers. Historically this was exactly
// the contiguous range 1..Default_WCB_Quantity; it is now an explicit membership
// set so peers can also be LEARNED from WDP adverts at runtime, no reboot and no
// need to re-provision every board. Indexed by (wcbNumber-1). The special/
// controller peer (specialPeerEnabled / WCB_SPECIAL_PEER_ID) is still tracked
// separately and is NOT reflected in these arrays.
//   wcbPeerLearned[] — discovered via WDP auto-join (persisted; survives a WCBQ
//                      change and, once Stage-3 persistence lands, a reboot)
//   wcbPeerActive[]  — the live union {1..Default_WCB_Quantity floor} ∪ learned,
//                      minus self. THIS is what every ETM loop iterates.
// When auto-join is off, wcbPeerLearned[] stays empty so wcbPeerActive[] == the
// WCBQ floor == today's behavior exactly.
bool wcbPeerActive[MAX_WCB_COUNT]  = { false };
bool wcbPeerLearned[MAX_WCB_COUNT] = { false };
// TEMPORARY peers: registered LIVE so the mesh can reach them, but NEVER
// persisted (not in learned_peers) and evicted after TEMPORARY_PEER_TTL_MS of silence.
// A device that advertises the WDP "temporary" flag (WDP_ADVFLAG_TEMPORARY) — e.g. an
// occasional management relay — is reachable while active, gone on reboot, and
// self-cleans when it goes quiet, keeping the 20-slot ESP-NOW peer table lean.
bool wcbPeerTemporary[MAX_WCB_COUNT] = { false };
#define TEMPORARY_PEER_TTL_MS 50000UL    // silence before a temporary peer is dropped (~50 s =
                                         // ~3 missed 15 s temp adverts). MATCHES WCB_Client's
                                         // WCB_WDP_TEMP_NEIGHBOR_TTL_MS so a powered-off temp
                                         // device (e.g. a mgmt relay) clears from the WCB peer
                                         // table / ?WDP view as promptly as from a NaviCore roster.
// millis() when a learned peer was first heard vs. last confirmed; drives the
// "confirmed reciprocating" gate and stale eviction (Stages 3-4).
uint8_t wcbPeerAdvertCount[MAX_WCB_COUNT] = { 0 };  // WDP adverts heard (caps at 255)
bool    wcbPeerReciprocated[MAX_WCB_COUNT] = { false };  // has this learned peer ever ACKed us?

// Learned-peer persistence (NVS namespace "learned_peers"): membership survives
// reboot so the fleet doesn't re-discover from scratch. A learned peer is
// PERMANENT — once heard, it is always expected to be on and ready; membership
// never self-evicts (a bench-tested board must not forget its powered-off
// fleet). Cleanup is the operator's call: ?WDP,FORGET,<id> / ?WDP,CLEAR.
// Writes are debounced and happen ONLY on a membership change (never
// per-advert) to spare flash.
#define LEARNED_FLUSH_DEBOUNCE_MS 5000UL     // coalesce a burst of changes into one write
bool          learnedPeersDirty   = false;
unsigned long learnedPeersFlushMs = 0;
// Set by ?ERASE,NVS (eraseNVSFlash): until the restart nothing may write the table back into the erased store.
bool          learnedPeersFrozen  = false;

// ETM Heartbeat timing
unsigned long etmNextHeartbeatMs = 0;  // when to send next heartbeat
bool etmBootHeartbeatSent = false;
uint16_t etmSequenceNumber = 0;        // global sequence counter, Layer 3 uses this

// Boot-announce: a few PACKET_TYPE_ETM_BOOT broadcasts right after startup so
// relays re-mark this board ONLINE even after a reboot too fast to cross their
// offline window (e.g. an OTA). Lets the wizard auto-re-establish a relay session.
uint8_t       etmBootAnnouncesLeft  = 0;
unsigned long etmNextBootAnnounceMs = 0;

// ETM - Pending Message Table
#define ETM_PENDING_MAX 10
struct PendingMessage {
  bool active;
  uint16_t sequenceNumber;
  char command[200];
  unsigned long lastSentMs;
  int targetWCB;  // 0 = broadcast, 1-MAX_WCB_COUNT = unicast target
  bool expectAckFrom[MAX_WCB_COUNT];
  bool receivedAckFrom[MAX_WCB_COUNT];
  uint8_t retryCount[MAX_WCB_COUNT];
};
PendingMessage etmPendingTable[ETM_PENDING_MAX];

// ETM - Sequence counter
uint16_t etmSequenceCounter = 0;
// The next ETM command sequence number. A receiver's duplicate ring uses 0 for an empty slot, so 0 is never sent: the
// counter used to wrap to it after 65,535 sends (JSON broadcasts count), and a seq-0 command reaching a ring that
// still had an empty slot for its sender was ACKed and never run (WCB coverage re-scan #19).
static inline uint16_t nextEtmSeq() {
  if (++etmSequenceCounter == 0) ++etmSequenceCounter;
  return etmSequenceCounter;
}

// ETM - Per-board stats (boardTable already has online/lastSeen from Layer 2)
unsigned long etmStatsSent[MAX_WCB_COUNT]    = {0};
unsigned long etmStatsAckd[MAX_WCB_COUNT]    = {0};
unsigned long etmStatsRetries[MAX_WCB_COUNT] = {0};
unsigned long etmStatsFailed[MAX_WCB_COUNT]  = {0};

// ── Reported stats (?STATS,RPT) ─────────────────────────────────────────────
// Delivery counters OTHER nodes report about THEMSELVES. Each node measures its
// own links and pushes its own row here; this board never computes them and
// never forwards them on. Indexed by the reporting node's id - 1.
//
// Deliberately arrives as a LOCAL "?" command, not a ";" one: "?" is handled by
// processLocalCommand and returns (WCB.ino ≈3964), so a report can never fall
// through to processBroadcastCommand and get sprayed out this board's serial
// ports or re-broadcast to the mesh. A ";" verb would have to be excluded from
// those paths by hand; "?" is that exclusion by construction.
//
// RAM-only and never persisted — a reboot clears them, which is intended: these
// describe the reporters' current session, and a stale row surviving a reboot
// would read as live data. `used` distinguishes "reported zero" from "never
// reported"; lastMs ages a row so a dead reporter is visibly stale, not silently
// frozen at its last good numbers.
struct ReportedStats {
  bool          used;
  unsigned long sent, ackd, retries, failed, unguaranteed, bcast, recv;
  unsigned long lastMs;      // millis() when this row last updated
};
ReportedStats reportedStats[MAX_WCB_COUNT] = {};

// ETM - Duplicate detection. A per-sender RING of recently-seen seqs, not a single
// slot: retries reuse the original seq and can arrive AFTER a newer seq from the
// same sender advanced a single-slot record, so a single slot let the old seq's
// retry re-execute (double-fire). Remembering the last ETM_SEQ_HISTORY seqs catches
// out-of-order retries within that window. Seq 0 is never sent, so 0 = empty slot.
//
// The ring MUST outlast every seq the sender can still retry, which is why it is sized from
// ETM_PENDING_MAX rather than picked. It used to be a flat 8 against a pending table of 10: a
// 9th in-flight seq evicted the 1st, that one's retry read as new and ran again, and since each
// retry re-inserted its own seq the ring stayed one short and every round re-executed every
// command (bench: 9 commands executed 4x each, the 8-command control exactly once).
static const int ETM_SEQ_HISTORY = ETM_PENDING_MAX + 6;
static_assert(ETM_SEQ_HISTORY > ETM_PENDING_MAX,
              "dedup ring must outlast every retryable in-flight seq, or retries re-execute");
uint16_t etmSeqHistory[MAX_WCB_COUNT][ETM_SEQ_HISTORY] = {{0}};
bool espNowInitialized = false;   // true once esp_now_init() succeeds in setup(); WCB_PWM.cpp gates remote sends on it
uint8_t  etmSeqHistoryIdx[MAX_WCB_COUNT] = {0};
unsigned long etmBootClearMs[MAX_WCB_COUNT] = {0};   // millis() of each sender's last boot-announce ring clear (0 = never)
// ETM Characterization state
bool etmCharRunning = false;
int etmCharPhase = 0;
int etmCharTargetWCB = 0;  // 0 = not set

// Per-phase, per-board tracking
struct ETMCharBoardResult {
    int sent;
    int acked;
    unsigned long latencyMin;
    unsigned long latencyMax;
    unsigned long latencyAccum;
};

// etmCharBoardResults[phase 0-2][board index 0-(MAX_WCB_COUNT-1)] lives in EtmCharTables, below.

// Hard cap on messages PER PHASE. This is the row length of etmCharPhaseSentTimes below, and
// processETMChar() clamps totalMessages to it — do not raise one without the other.
//
// Why the clamp exists: totalMessages is etmCharMessageCount * peerCount. ?ETM,COUNT accepts up
// to 200 and peerCount can reach MAX_WCB_COUNT-1, so the index can reach 3800 against a 200-entry
// row. Phases 1 and 2 (rows 0/1) would silently clobber the OTHER phases' timestamps; phase 3
// (row 2) runs off the end of the object entirely — millis()-valued stores into whatever the
// linker placed next in .bss. A 3-board mesh with ?ETM,COUNT,200 is already enough.
//
// The clamp also fixes a second, quieter bug: both readers below discard idx >= this cap, so an
// unclamped run could never satisfy `totalAcked >= totalMessages` and EVERY phase ran to its full
// timeout (count 200 / 2 peers ≈ 11.6 minutes of dead wall-clock).
#define ETM_CHAR_MAX_MSGS 200

// A run's per-board results and send times (3.6 KB): allocated when a run starts (startETMChar) and freed once its
// results text is built (printETMCharResults) or it is abandoned - static until 2026-10-22, when that much of W1's
// AP-mode heap was the difference between ?backup building every line and not (HIL run 20261022-132202, tracker
// #110). Every access is on the loop task - etmProcessAck runs there, fed by the ACK ring - and each one is behind
// etmCharRunning (processETMChar, processETMCharAck, the ACK hook) or inside printETMCharResults before the free,
// so nothing reads them after they are gone.
struct EtmCharTables {
    ETMCharBoardResult results[3][MAX_WCB_COUNT];        // [phase][board index]
    unsigned long      sentTimes[3][ETM_CHAR_MAX_MSGS];  // [phase][msgIndex]
};
static EtmCharTables *etmCharTables = nullptr;
#define etmCharBoardResults   (etmCharTables->results)
#define etmCharPhaseSentTimes (etmCharTables->sentTimes)
static void etmCharFreeTables() { free(etmCharTables); etmCharTables = nullptr; }
int etmCharPhaseMessageIndex = 0;
bool etmCharClampWarned = false;   // one-shot notice per run when the sample had to be reduced
unsigned long etmCharPhaseStartTime = 0;
unsigned long etmCharLastSendTime = 0;

// ETM Load test (phase 3 - received ETMLOAD command)
bool etmLoadRunning = false;
unsigned long etmLoadStartTime = 0;
unsigned long etmLoadLastSendTime = 0;
int etmLoadRoundRobinIndex = 0;
// Set by either receive path (WiFi task) on ETMLOAD; processETMLoad (loop) takes it and starts the run, so the run's
// state and its start line belong to the loop task alone.
volatile bool etmLoadRequested = false;
int etmLoadSent = 0;   // frames this run sent, for its closing line
static const unsigned long ETM_LOAD_RUN_MS = 10000;   // how long a peer's generator runs (processETMLoad)

// Delivery confirmation tracking
unsigned long espnowCommandDelivered = 0;

// Serial port monitoring/mirroring
bool serialMonitorEnabled[5] = {false, false, false, false, false};  // Which ports to monitor
bool mirrorToUSB = true;      // Mirror monitored ports to USB Serial
bool mirrorToKyber = false;   // Mirror monitored ports to Kyber serial

// Broadcast blocking
bool blockBroadcastFrom[5] = {false, false, false, false, false};  // Block broadcasts from these ports

Preferences preferences;  // Allows you to store information that persists after reboot and after reloading of sketch

// // Serial port pin assignments
int SERIAL1_TX_PIN;         //  // Serial 1 Tx Pin
int SERIAL1_RX_PIN;         //  // Serial 1 Rx Pin
int SERIAL2_TX_PIN;         //  // Serial 2 Tx Pin
int SERIAL2_RX_PIN;	        //  // Serial 2 Rx Pin
int SERIAL3_TX_PIN;         //  // Serial 3 Tx Pin
int SERIAL3_RX_PIN;         //  // Serial 3 Rx Pin
int SERIAL4_TX_PIN;         //  // Serial 4 Tx Pin 
int SERIAL4_RX_PIN;         //  // Serial 4 Rx Pin
int SERIAL5_TX_PIN;	        //  // Serial 5 Tx Pin
int SERIAL5_RX_PIN;	        //  // Serial 5 Rx Pin
int ONBOARD_LED;            //  // Pin for the onboard LED on version 1.0
int STATUS_LED_PIN;         //  // Pin for the onboard NeoPixel LED on version 2.x boards

TaskHandle_t identifyTaskHandle = NULL;  // Prevents overlapping ?IDENTIFY runs
  
// Default baud rates

#define SERIAL1_DEFAULT_BAUD_RATE 9600
#define SERIAL2_DEFAULT_BAUD_RATE 9600
#define SERIAL3_DEFAULT_BAUD_RATE 9600
#define SERIAL4_DEFAULT_BAUD_RATE 9600
#define SERIAL5_DEFAULT_BAUD_RATE 9600

// Broadcast enabled settings for each serial port (modifiable)
bool serialBroadcastEnabled[5] = {true, true, true, true, true};
bool broadcastToS0 = false;   // opt-in: also echo broadcast output to S0/USB (incl. when it arrived on S0). Persisted.
String serialPortLabels[5] = {"", "", "", "", ""};

// Current baud rates (modifiable)
unsigned long baudRates[5] = {
  SERIAL1_DEFAULT_BAUD_RATE,
  SERIAL2_DEFAULT_BAUD_RATE,
  SERIAL3_DEFAULT_BAUD_RATE,
  SERIAL4_DEFAULT_BAUD_RATE,
  SERIAL5_DEFAULT_BAUD_RATE
};


extern bool serialMonitorEnabled[5];

#define STATUS_LED_COUNT 1

const uint32_t red     = 0xFF0000;
const uint32_t orange  = 0xFF8000;
const uint32_t yellow  = 0xFFFF00;
const uint32_t green   = 0x00FF00;
const uint32_t cyan    = 0x00FFFF;
const uint32_t blue    = 0x0000FF;
const uint32_t magenta = 0xFF00FF;
const uint32_t white   = 0xFFFFFF;
const uint32_t off     = 0x000000;

const uint32_t basicColors[9] = {off, red, yellow, green, cyan, blue, magenta, orange, white};
Adafruit_NeoPixel* statusLED = nullptr;

void colorWipeStatus(String statusled1, uint32_t c, int brightness) {
  if (wcb_hw_version == 21 || wcb_hw_version == 23 || wcb_hw_version == 24 || wcb_hw_version == 31 || wcb_hw_version == 32){
    // Add this nullptr check:
    if (statusLED == nullptr) {
      if (debugEnabled) Serial.println("⚠️ statusLED is nullptr, skipping LED operation");
      return;
    }
    if (statusled1 == "ES"){
      statusLED->setBrightness(brightness);
      for (int i = 0; i<STATUS_LED_COUNT; i++){
        statusLED->setPixelColor(i, c);
        statusLED->show();
      } 
    } 
    else {
      if (debugEnabled){ }
      Serial.printf("No LED was chosen \n");
    };
  };
}

void turnOnLEDESPNOW(){
if (wcb_hw_version == 1){
  digitalWrite(ONBOARD_LED, HIGH); 
   }else if (wcb_hw_version == 21 ||  wcb_hw_version == 23 || wcb_hw_version == 24 || wcb_hw_version == 32 || wcb_hw_version ==31){
    if (statusLED != nullptr) {  // ADD THIS CHECK
    colorWipeStatus("ES", green, 255);
    }
  }
}  


void   turnOnLEDforBoot(){
if (wcb_hw_version == 1){
  digitalWrite(ONBOARD_LED, HIGH); 
   } else if (wcb_hw_version == 21 ||  wcb_hw_version == 23 || wcb_hw_version == 24 ||wcb_hw_version == 31 || wcb_hw_version == 32){
    if (statusLED != nullptr) {  // ADD THIS CHECK
      colorWipeStatus("ES", red, 255);
    }
  } else {
    Serial.println("No LED yet defined");
  }
};

void turnOnLEDSerial(){
  if (wcb_hw_version == 21 ||  wcb_hw_version == 23 || wcb_hw_version == 24 || wcb_hw_version == 32 || wcb_hw_version ==31){
    if (statusLED != nullptr) {  // ADD THIS CHECK
    colorWipeStatus("ES", red, 255);
    }
  }
}  

void turnOnLEDSerialOut(){
  if (wcb_hw_version == 21 ||  wcb_hw_version == 23 || wcb_hw_version == 24 || wcb_hw_version == 32 || wcb_hw_version ==31){
    if (statusLED != nullptr) {  // ADD THIS CHECK
    colorWipeStatus("ES", orange, 255);
    }
  }
}  

void turnOffLED(){
  if (wcb_hw_version == 1 ){
    digitalWrite(ONBOARD_LED, LOW);   // Turns off the onboard Green LED
   }else if (wcb_hw_version == 21 ||  wcb_hw_version == 23 || wcb_hw_version == 24 || wcb_hw_version == 32 || wcb_hw_version ==31){
    colorWipeStatus("ES", blue, 10);

  }
}

// Blinks red/green (NeoPixel) or on/off (v1 onboard LED) for 5 s so a board can
// be physically identified.  Runs as a short-lived FreeRTOS task so it is
// non-blocking.  identifyTaskHandle is cleared on exit to allow re-triggering.
void identifyTask(void *parameter) {
  const unsigned long DURATION_MS = 5000;
  const int           INTERVAL_MS = 500;
  unsigned long startTime = millis();
  bool phase = false;
  while (millis() - startTime < DURATION_MS) {
    if (wcb_hw_version == 1) {
      digitalWrite(ONBOARD_LED, phase ? HIGH : LOW);
    } else if (statusLED != nullptr) {
      colorWipeStatus("ES", phase ? red : green, 50);
    }
    phase = !phase;
    vTaskDelay(INTERVAL_MS / portTICK_PERIOD_MS);
  }
  turnOffLED();
  identifyTaskHandle = NULL;
  vTaskDelete(NULL);
}

// Serial RX overflow counter. An overflow drops a contiguous RUN of bytes out
// of the MIDDLE of whatever line is arriving. For a ?OTA,DATA line that is not
// merely lossy, it is CORRUPTING: if the dropped run falls inside the base64
// field and the terminating newline survives, what is left is still valid
// base64 and still decodes with rc == 0 — to a shorter, re-phased byte string
// that the relay forwards as a normal fragment at the offset the sender named.
// The target writes it, advances its cursor, and nothing notices until the
// SHA-256 at 100%. Counted here so it stops being invisible; see the OTA relay
// DATA handler in WCB_OTA.cpp, which reports it alongside a CRC rejection.
volatile uint32_t serialRxOverflows = 0;
// When the last one happened: the OTA drop line names an overflow as the cause only if it is recent. The count is
// cumulative since boot, so one test's deliberate overflow made every later CRC drop claim it (tracker #106).
volatile uint32_t serialRxOverflowLastMs = 0;

// CRC32 calculation for verification: reflected CRC-32, poly 0xEDB88320, init and final XOR 0xFFFFFFFF.
// crc32Update() is the running form, for data that is never held in one buffer - the ?backup chains are
// printed a token at a time (printBackupConfig). Start at CRC32_INIT, feed every byte in order, finish
// with ~crc: the result equals calculateCRC32() of the concatenation.
static const uint32_t CRC32_INIT = 0xFFFFFFFFu;
uint32_t crc32Update(uint32_t crc, const uint8_t *bytes, size_t length) {
    for (size_t i = 0; i < length; i++) {
        crc ^= bytes[i];
        for (int j = 0; j < 8; j++) {
            crc = (crc >> 1) ^ (0xEDB88320 & -(crc & 1));
        }
    }
    return crc;
}

uint32_t calculateCRC32(const String &data) {
    return ~crc32Update(CRC32_INIT, (const uint8_t *)data.c_str(), data.length());
}
// Reboot helper. Deferred, never inline - CLAUDE.md rule 11. An ETM-received ?reboot is ACKed on
// the WiFi task before loop() ever dequeues it, and the old delay(2000) + ESP.restart() ran on
// core 1 while core 0 kept accepting, ACKing and dedup-recording commands that the restart then
// threw away. The sender saw "fully acknowledged" and never retried. loop() takes the restart once
// the command queue is empty and quiet (PWM_REBOOT_QUIET_MS), which is also what a config push
// needs: it is ACK-paced, so the queue is briefly empty between every pair of commands.
// One validator for all four prefix setters (?FUNCCHAR, ?CMDCHAR and the legacy ?LFx / ?CCx).
// isFunc: true when setting the function identifier, false for the command character. Rejecting
// the collision matters because handleSingleCommand tests the function identifier FIRST, so the
// two being equal swallows the entire command family - and it persists to NVS, so the board
// comes back broken. Recovery is the other setter, which is why neither character is reserved:
// only the COLLISION is refused.
static bool prefixCharOk(char nc, bool isFunc) {
  const char other = isFunc ? CommandCharacter : LocalFunctionIdentifier;
  if (nc == other) {
    // Wording kept from the original ?FUNCCHAR message (em dash included): tests and users match it.
    Serial.printf("'%c' is already the %s — the entire '%c' command family would stop working. "
                  "Pick a different %s.\n",
                  nc, isFunc ? "command character" : "function identifier", nc,
                  isFunc ? "function identifier" : "command character");
    return false;
  }
  // The delimiter splits every chain before anything reads it, so a prefix equal to it split each command at its own
  // first character: only an erase-flash got the board back (WCB coverage re-scan #7).
  if (nc == commandDelimiter) {
    Serial.printf("'%c' is the command delimiter — every chain would split at it. Pick a different %s.\n",
                  nc, isFunc ? "function identifier" : "command character");
    return false;
  }
  if (nc <= ' ' || nc == 0x7F) {
    Serial.println("Prefix characters must be printable, non-space characters.");
    return false;
  }
  return true;
}

// ?DELIM and the legacy ?D<x>. The delimiter may not be either prefix: on a board whose function identifier is '!',
// '!DELIM,!' - or ?DELIM,<c> after ?FUNCCHAR,<c> - split every config line at its own prefix, the setter that would undo
// it included, and only an erase-flash recovered the board. Nor the comma that separates every command's arguments,
// which split ?DELIM,^ itself (WCB coverage re-scan #7). The opposite order is safe without a check: a whole line is
// split on the live delimiter before any setter reads it, so ?FUNCCHAR,<delimiter> arrives as ?FUNCCHAR, and is refused.
static bool delimCharOk(char nc) {
  if (nc == LocalFunctionIdentifier || nc == CommandCharacter) {
    Serial.printf("'%c' is the %s — every command would split at its own prefix. Pick a different delimiter.\n",
                  nc, nc == LocalFunctionIdentifier ? "function identifier" : "command character");
    return false;
  }
  if (nc == ',') {
    Serial.println("',' separates every command's arguments. Pick a different delimiter.");
    return false;
  }
  if (nc <= ' ' || nc == 0x7F) {
    Serial.println("The delimiter must be a printable, non-space character.");
    return false;
  }
  // A letter or digit splits ordinary words: the legacy ?D<x> takes any 2-character line, so the typo ?DE made 'E' the
  // delimiter and cut ?DEBUG,ON in half (re-scan #8).
  if (isalnum((unsigned char)nc)) {
    Serial.printf("'%c' would split ordinary words. Pick a punctuation character for the delimiter.\n", nc);
    return false;
  }
  return true;
}

volatile bool rebootPending = false;
void reboot(){
  Serial.println("Reboot queued - restarting once the command queue is quiet");
  wcbEspNowForgetWedgeReboots();   // a restart asked for: not one of the transmit wedge's automatic ones in a row
  rebootPending = true;
}

// Define WCB MAC addresses
uint8_t WCBMacAddresses[MAX_WCB_COUNT][6];
uint8_t broadcastMACAddress[1][6]; // Will be updated dynamically

// ESP-NOW message struct
typedef struct __attribute__((packed)) {
  char structPassword[40];
  char structSenderID[4];
  char structTargetID[4];
  uint8_t structCommandIncluded;
  char structCommand[200];
} espnow_struct_message;

// Remote Management push struct (226 bytes — distinct size from normal 249 and ETM 252)
typedef struct __attribute__((packed)) {
  char     structPassword[40];
  uint8_t  packetType;    // PACKET_TYPE_MGMT_FRAG or PACKET_TYPE_MGMT_ACK
  uint8_t  targetWCB;     // board this packet is addressed to
  uint16_t sessionId;     // random ID that ties all chunks of one push together
  uint8_t  chunkIdx;      // 0-based chunk index
  uint8_t  totalChunks;   // total chunks in this session
  char     payload[180];  // config command string fragment
} espnow_struct_mgmt;

// Config pull request: relay → target (43 bytes)
typedef struct __attribute__((packed)) {
  char    structPassword[40];
  uint8_t packetType;      // PACKET_TYPE_CONFIG_REQ
  uint8_t targetWCB;       // which WCB to pull config from
  uint8_t requesterWCB;    // which WCB is asking (relay)
} espnow_struct_config_req;

// Single-sequence request: relay → target (59 bytes)
//
// A separate struct from espnow_struct_config_req because it must carry the KEY,
// and the 43-byte request has no room. It cannot instead be sent as an ordinary
// `?SEQ,GET,<key>` command: a command arriving over ESP-NOW does not carry its
// sender into the handler (sourceID is a SERIAL PORT — 0=USB, 1-5 — and the
// ESP-NOW origin is only the `lastReceivedViaESPNOW` bool), so the target would
// have no idea which board to answer.
//
// 59 bytes is deliberately distinct from every other packet size (43/55/226/230/
// 243/249/252) — the receive path routes BY SIZE first. The static_assert in
// espNowReceiveCallback pins it.
typedef struct __attribute__((packed)) {
  char    structPassword[40];
  uint8_t packetType;      // PACKET_TYPE_SEQVAL_REQ
  uint8_t targetWCB;       // which WCB holds the sequence
  uint8_t requesterWCB;    // which WCB is asking
  char    key[16];         // sequence key, NUL-terminated (15 chars = the NVS key limit)
} espnow_struct_seqval_req;

// One page of the sequence names: relay → target (59 bytes, the size of the request above, on purpose).
//
// The 43-byte request has no spare byte (password[40] + three), and a page request must reach the
// same deferred handler queue a released target already takes 59 bytes on. A released target drops
// a 59-byte frame of any type but SEQVAL_REQ at its receive filter, so a requester sends this ahead
// of the old type-13 request and an older target answers that instead (WCB_SeqNamesWire.h).
typedef struct __attribute__((packed)) {
  char    structPassword[40];
  uint8_t packetType;      // PACKET_TYPE_SEQ_PAGE_REQ
  uint8_t targetWCB;       // which WCB to list
  uint8_t requesterWCB;    // which WCB is asking
  uint8_t page;            // 0-based
  uint8_t reserved[15];    // zero
} espnow_struct_seqpage_req;
static_assert(sizeof(espnow_struct_seqpage_req) == sizeof(espnow_struct_seqval_req) &&
              sizeof(espnow_struct_seqpage_req) == seqn::PAGE_REQ_LEN &&
              offsetof(espnow_struct_seqpage_req, page) == seqn::PAGE_REQ_PAGE_AT,
              "the page request must be the 59-byte request (WCB_SeqNamesWire.h)");

// A STATS or ETM result in parts: relay → target (59 bytes, WCB_ResultWire.h). id 0 starts one (the requester takes
// parts); any other id asks part `part` of the result the target holds under it (from that result's part 0).
typedef struct __attribute__((packed)) {
  char     structPassword[40];
  uint8_t  packetType;      // PACKET_TYPE_RESULT_REQ
  uint8_t  targetWCB;
  uint8_t  requesterWCB;
  uint8_t  kind;            // rparts::KIND_STATS / KIND_ETM
  uint8_t  part;            // 0-based
  uint16_t id;              // 0 = start
  uint8_t  reserved[12];    // zero
} espnow_struct_result_req;
// One part of a stored sequence: relay → target (59 bytes). The target reads the value again for every part; part 0
// is the first request. key is NUL-padded and has no NUL when it is 15 characters long.
typedef struct __attribute__((packed)) {
  char    structPassword[40];
  uint8_t packetType;       // PACKET_TYPE_SEQVAL_PART_REQ
  uint8_t targetWCB;
  uint8_t requesterWCB;
  uint8_t part;             // 0-based
  char    key[15];
} espnow_struct_seqvalpart_req;
static_assert(sizeof(espnow_struct_result_req) == rparts::REQ_LEN &&
              offsetof(espnow_struct_result_req, kind) == rparts::REQ_KIND_AT &&
              offsetof(espnow_struct_result_req, part) == rparts::REQ_PART_AT &&
              offsetof(espnow_struct_result_req, id) == rparts::REQ_ID_AT &&
              sizeof(espnow_struct_seqvalpart_req) == rparts::REQ_LEN &&
              offsetof(espnow_struct_seqvalpart_req, part) == rparts::SEQ_PART_AT &&
              offsetof(espnow_struct_seqvalpart_req, key) == rparts::SEQ_KEY_AT &&
              sizeof(espnow_struct_seqvalpart_req) == sizeof(espnow_struct_seqval_req),
              "the result requests must be the 59-byte request (WCB_ResultWire.h)");

// Config pull response fragment: target → relay (230 bytes)
typedef struct __attribute__((packed)) {
  char     structPassword[40];
  uint8_t  packetType;      // PACKET_TYPE_CONFIG_FRAG
  uint8_t  sourceWCB;       // which WCB is sending (target)
  uint8_t  requesterWCB;    // which WCB to deliver to (relay)
  uint16_t sessionId;
  uint8_t  chunkIdx;
  uint8_t  totalChunks;
  char     payload[CONFIG_PAYLOAD_SIZE];
} espnow_struct_config_frag;

// Remote Management reassembly state (one session at a time)
#define MGMT_MAX_CHUNKS         16
#define MGMT_PAYLOAD_SIZE       180
#define MGMT_SESSION_TIMEOUT_MS 15000
// A ?MGMT,FRAG push session (relay → target, 179 characters a chunk). A relay forwards a session of up to
// MGMT_FWD_MAX_CHUNKS chunks; a target reassembles one of up to MGMT_RX_MAX_CHUNKS (docs/MGMT_RELAY.md §10). The
// longest command a board can be pushed is a ?SEQ,SAVE of a 15-character key and a 3,999-character value: 10 + 15 + 1 +
// 3999 = 4025 characters, 23 chunks, and both chips take it. A classic ESP32 took 16 (2864) until 2026-10-24: a
// ?SEQ,SAVE cost about 7 times its length in heap through the dispatcher and it stopped at about 2,400 characters, so
// longer was never runnable there. A save now goes to the store from its queued line (handleSingleCommand,
// saveSequenceChars), which a classic board hosting its access point holds for the whole 3,999, for 8 more chunks of
// .bss (1,448 bytes; rule 14). A relay or target from before this forwards or takes 16 at most: the Wizard sends more
// only to firmware that says it takes them (wcbOwnCapTags).
#define MGMT_FWD_MAX_CHUNKS     24
#define MGMT_RX_MAX_CHUNKS      24
static_assert(MGMT_RX_MAX_CHUNKS <= MGMT_FWD_MAX_CHUNKS && MGMT_FWD_MAX_CHUNKS <= 32, "the receive mask is 32-bit");

// What this board says about those two limits in its own WDP advert: capability tags (TLV 0x0D CAPTAGS, which WCBs
// only read until 2026-10-23), also its ?WDP,DUMP self row. "mgmt.fwd<N>": as a relay it forwards a push session of up
// to N chunks; "mgmt.rx<N>": as a target it reassembles one of up to N, and - since a board forwards at least what it
// takes (the static_assert above) - forwards N as a relay too. A tag is sent only past the 16 every released relay and
// target take, so both chips send "mgmt.rx24" (11 bytes of the 200-byte advert, ahead of the port labels); a classic
// ESP32 sent "mgmt.fwd24" until 2026-10-24, when it took 16 as a target. Both tags only if a build ever forwarded more
// than it takes. The Wizard sends one
// command longer than a session as one long session only when the target's rx and the relay's fwd (or rx) both cover
// it (WCBParser.relayLongChunks); a board whose tags it has not seen gets one session at most. A literal, so it costs
// flash, not RAM (docs/WDP_DESIGN.md §3).
#define WCB_CAPTAG_STR_(x) #x
#define WCB_CAPTAG_STR(x)  WCB_CAPTAG_STR_(x)
const char *wcbOwnCapTags() {
#if MGMT_RX_MAX_CHUNKS > MGMT_MAX_CHUNKS && MGMT_FWD_MAX_CHUNKS > MGMT_RX_MAX_CHUNKS
  return "mgmt.fwd" WCB_CAPTAG_STR(MGMT_FWD_MAX_CHUNKS) " mgmt.rx" WCB_CAPTAG_STR(MGMT_RX_MAX_CHUNKS);
#elif MGMT_RX_MAX_CHUNKS > MGMT_MAX_CHUNKS
  return "mgmt.rx" WCB_CAPTAG_STR(MGMT_RX_MAX_CHUNKS);
#elif MGMT_FWD_MAX_CHUNKS > MGMT_MAX_CHUNKS
  return "mgmt.fwd" WCB_CAPTAG_STR(MGMT_FWD_MAX_CHUNKS);
#else
  return "";
#endif
}

struct MgmtSession {
  bool     active;
  bool     unicastOrigin;   // true = FRAG_UNICAST (WCB_Client): keep the
                            // reassembled command target-local (no re-broadcast)
  uint16_t sessionId;
  uint8_t  totalChunks;
  uint32_t receivedMask;    // bitmask — bit N set when chunk N received
  char     chunks[MGMT_RX_MAX_CHUNKS][MGMT_PAYLOAD_SIZE + 1];
  unsigned long lastActivityMs;
};
MgmtSession mgmtSession = {};

// Ring buffer of recently-completed MGMT sessionIds.
// handleMgmtFrag() writes here when a session finishes executing so that
// retransmitted copies of the same single-fragment command (sent by the
// tools page to compensate for ESP-NOW broadcast drops) are silently
// discarded instead of being executed a second or third time.
#define MGMT_RECENT_COUNT 8
static uint16_t mgmtRecentIds[MGMT_RECENT_COUNT];
static uint8_t  mgmtRecentHead = 0;
static bool     mgmtRecentInit = false;

// Config pull reassembly state on relay (incoming from target)
struct ConfigPullSession {
  bool     active;
  uint8_t  sourceWCB;
  uint16_t sessionId;
  uint8_t  totalChunks;
  uint8_t  packetType;      // pullSession only: 6 (whole config) or 18 (part/error) - part of its key
  uint16_t receivedMask;
  char     chunks[MGMT_MAX_CHUNKS][CONFIG_PAYLOAD_SIZE + 1];
  unsigned long lastActivityMs;
};
ConfigPullSession pullSession      = {};  // relay-side reassembly for remote config pull
ConfigPullSession statsRelaySession = {};  // relay-side reassembly for remote ?STATS
ConfigPullSession etmRelaySession   = {};  // relay-side reassembly for remote ?ETM,CHAR
ConfigPullSession seqRelaySession    = {};  // relay-side reassembly for remote ?SEQ,NAMES (types 14 and 29)
// ?MGMT,SEQ,<n> is a pull: the names of a list too long for one reply come a page per request (WCB_SeqNamesWire.h).
// The WiFi task reads seqPullActive / seqPullTarget to take only pages this board asked for, hands a whole page to
// loop() in seqRelaySession under seqPageReady, and notes a one-reply answer in seqWholeFrom. The rest is loop()'s
// (serviceSeqNamesPull).
static volatile bool     seqPullActive  = false;
static volatile uint8_t  seqPullTarget  = 0;
static volatile uint32_t seqPullHeardMs = 0;    // last page frag heard from the target (WiFi task)
static volatile bool     seqPageReady   = false;
static volatile uint8_t  seqWholeFrom   = 0;
static portMUX_TYPE      seqPageMux     = portMUX_INITIALIZER_UNLOCKED;
ConfigPullSession seqValRelaySession = {};  // relay-side reassembly for remote ?SEQ,GET,<key>
uint8_t etmCharRelayRequesterWCB    = 0;   // non-zero when ETM char was relay-triggered
bool    etmCharRelayParts           = false;   // ...and that requester takes its result in parts (WCB_ResultWire.h)
// A relayed run's result waits until the load the run started on its peers is off the air (HIL_FIX_TRACKER #109): sent
// at once, its broadcast frags met the peers' generators, and one lost frag lost the whole reply (ncmesh.mgmt_etm_char,
// runs 20260929-025701 and 20261006-122850). A peer starts its generator when ETMLOAD reaches it, retries included,
// so the margin covers a late start.
static const unsigned long ETM_LOAD_SETTLE_MS = 1500;
unsigned long etmCharLoadTriggeredMs = 0;   // when this run's phase 3 sent ETMLOAD; 0 = no load yet this run
String        etmCharHeldResult;            // the result held for the requester below
uint8_t       etmCharHeldFor        = 0;    // 0 = nothing held
bool          etmCharHeldParts      = false;   // that requester takes parts (etmCharRelayParts at the run's end)
unsigned long etmCharHeldUntilMs    = 0;

// ESP-NOW messages
espnow_struct_message commandsToSend[10]; // Includes 1-9 and broadcast
espnow_struct_message commandsToReceive[10];

// SoftwareSerial objects
// Pins are passed at begin() (the pin map is only known at runtime) - see WCB_SoftSerial.h.
WcbSoftSerial Serial3(3);
WcbSoftSerial Serial4(4);
WcbSoftSerial Serial5(5);

// ============================= FreeRTOS Queue Setup =============================
typedef struct {
  char *cmd;          // Dynamically allocated
  int sourceID;       // 1..5 for serial, or 0 if we want to designate ESP-NOW or WCBX
  bool espnowOrigin;  // snapshot of lastReceivedViaESPNOW at enqueue time; restored at
                      // dispatch so a command's ESP-NOW re-broadcast decision reflects
                      // THIS command's true origin, not whatever the global held when the
                      // queue happened to be drained (the global races across queue
                      // boundaries — see the IF-gating note in handleSingleCommand).
  bool sequenceBody;  // snapshot of inSequenceBody at enqueue; restored at dispatch so a
                      // nested `;C`/`;SEQ` recall inside a sequence body is not re-fanned
                      // out to the mesh (only the top-level trigger fans out).
  uint8_t seqDepth;   // entries in this command's sequence lineage (0 = top-level). The lineage itself -
                      // seqDepth uint32_t hashes - sits IN FRONT of cmd in the same allocation, so whatever
                      // dequeues an item frees commandItemBlock(), NEVER item.cmd.
  bool seqRepeat;     // the lineage's SeqPath::fromRepeat: it began at a repeat's pass (;R, WCB_SeqRepeat.cpp)
} CommandQueueItem;
static_assert(sizeof(CommandQueueItem) <= 12, "commandQueue has 200 slots - every byte here costs 200");
// Start of an item's allocation: the lineage hashes sit IN FRONT of cmd (enqueueCommand). Plain parameters, not
// CommandQueueItem& - the .ino prototype generator would emit a prototype above this typedef and fail to compile.
static inline char *commandItemBlock(char *cmd, uint8_t depth) { return cmd - (size_t)depth * sizeof(uint32_t); }

static QueueHandle_t commandQueue = nullptr;
// Heap the queued commands hold, by heap_caps_get_allocated_size of each item's block: added before the send, taken
// off at the dequeue (or a failed send). Signed: the loop can dequeue an item before its sender has added it.
static volatile int32_t commandQueueBytes = 0;
static volatile uint32_t serialQueueWaits = 0;
uint32_t commandQueueSerialWaits() { return serialQueueWaits; }

// Whether the command queue can take every command a received ETM payload holds: one slot per delimiter-separated
// token, an upper bound (a ;T chain goes to its own queue and needs none). Read on the WiFi task before the ACK, so a
// full queue refuses the command unacknowledged instead of ACKing it and then discarding it (tracker #108).
// `cmd` need not be terminated: a fixed field is scanned to its end.
static bool commandQueueCanTake(const char *cmd, size_t maxLen) {
  if (!commandQueue) return true;
  UBaseType_t tokens = 1;
  for (size_t i = 0; i < maxLen && cmd[i]; i++)
    if (cmd[i] == commandDelimiter) tokens++;
  return uxQueueSpacesAvailable(commandQueue) >= tokens;
}
// ETM commands refused for a full command queue (the WiFi task counts; loop() reports, reportEtmQueueRefusals).
static volatile uint32_t etmQueueFullRefused = 0;
// Quiet window for a deferred restart (PWM mapping). A Wizard push is ACK-paced, so the
// command queue empties briefly between every pair of commands — restarting on "queue is
// empty" alone would still land mid-push. 4 s comfortably outlasts the pacing gap.
static const unsigned long PWM_REBOOT_QUIET_MS = 4000;
static unsigned long lastCommandProcessedMs = 0;
// Set by a handler whose command changes nothing, so it must not restart that window: a store-only ?STATS,RPT, and a
// ?RTERM,START that re-arms the session already running to the same relay. loop() clears it before every queue item.
// Every item used to count: Intellex, through NaviCore, re-arms W1's terminal about once a second, and that held a
// queued ?reboot and a PWM reboot off for good (HIL run 20260924-213158; tracker #93, HIL_TEST_AUDIT.md F21).
static bool quietWindowExempt = false;
// Backstop: a deferred restart goes this long after it was asked for even if commands never stop arriving (a client
// nobody exempted, or two clients re-arming a terminal to different relays). It must not cut a push the quiet window
// would let finish. The commands that ask for a restart come last in a push - the Wizard's buildCommandString
// (parser.js) and the ?backup chain (collectConfigCommands) both end with the PWM outputs and then the mappings - so at
// most 4 mappings follow the first one (one mapping per input port, 5 ports), then the Wizard's own ?reboot. Each of
// the 4 has to arrive within the 4 s window of the one before, or the window restarts the board anyway, and takes up
// to ~0.6 s to run (a PWM mapping waits 50 ms per remote output), so the last one starts under 4 x 4.6 = 18.4 s after
// the request. A relay push is one MGMT session, queued whole and drained in a single loop() pass, so no restart lands
// inside it. 20 s, then, not the ~15 s first proposed, which a slow-answering push could still reach.
static const unsigned long RESTART_MAX_DEFER_MS = 20000;
// Set just before the restart line. The ETM receive path (WiFi task) ACKs a command before anything queues it,
// so a command that lands in the last ~150 ms before ESP.restart() would be ACKed and then thrown away - rule 11's
// failure. The cap makes that likely, because it fires exactly while commands are still arriving. Once this is
// set a command is neither ACKed nor queued, and its sender retries after the reboot.
volatile bool restartImminent = false;
static bool restartWaitStarted = false;           // a restart is pending and restartWaitSinceMs holds when loop() saw it
static unsigned long restartWaitSinceMs = 0;

// ============================= Stored Commands =============================
#define MAX_STORED_COMMANDS 80
// String storedCommands[MAX_STORED_COMMANDS];
 
// ============================= Forward Declarations =============================
void writeSerialString(Stream &serialPort, const String &stringData);
void sendESPNowMessage(uint8_t target, const char *message, bool useETM = true);
// Defaults live in WCB_Storage.h (included above) — C++ allows them in only one declaration.
void enqueueCommand(const String &cmd, int sourceID, int originEspnow, int originSeqBody);
void enqueueCommand(const char *cmd, size_t len, int sourceID, int originEspnow, int originSeqBody);
void checkConfigPullTimeout();
static void statusQueueOut(const char *fmt, ...);   // a short line for loop() to print, from the WiFi task (rule 11)
// frozenPeersLive >= 0: emit PEERSLIVE with that value instead of the live count (a config pull job's
// snapshot, so its walks agree). ?backup passes nothing and keeps the live value.
void collectConfigCommands(const std::function<void(const String &cmd, bool includeInLive)> &emit,
                           int frozenPeersLive = -1);
void processPWMPassthrough();
void addPWMOutputPort(int port, uint8_t wdpAutoSrc);  // default (0) lives in WCB_PWM.h; match arity here
bool removePWMOutputPort(int port);
bool isSerialPortPWMOutput(int port);
void initStatusLEDWithRetry(int maxRetries = 10, int delayBetweenMs = 100);
void processIncomingSerial(Stream &serial, int sourceID); 
void etmSendAck(int senderWCB, uint16_t seqNum);
void etmProcessAck(int senderWCB, uint16_t seqNum, unsigned long recvMs);
int etmAddToPendingTable(uint16_t seqNum, const char* cmd);




void sendETMHeartbeat() {
  espnow_struct_message_etm hb;
  memset(&hb, 0, sizeof(hb));
  strncpy(hb.structPassword, espnowPassword, sizeof(hb.structPassword) - 1);
  snprintf(hb.structSenderID, sizeof(hb.structSenderID), "%d", WCB_Number);
  snprintf(hb.structTargetID, sizeof(hb.structTargetID), "0");  // broadcast
  hb.structCommandIncluded = false;
  hb.structPacketType = PACKET_TYPE_HEARTBEAT;
  hb.structSequenceNumber = 0;

  wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&hb, sizeof(hb));
  if (debugETM) {
    Serial.printf("[ETM] Heartbeat sent (WCB%d)\n", WCB_Number);
  }
}

// Announce "(re)booted" to the mesh. Same wire struct as a heartbeat (so it
// routes to the ETM handler) but PACKET_TYPE_ETM_BOOT, which makes receivers
// force a "came ONLINE" edge even if they still thought we were online.
void sendETMBootAnnounce() {
  espnow_struct_message_etm bp;
  memset(&bp, 0, sizeof(bp));
  strncpy(bp.structPassword, espnowPassword, sizeof(bp.structPassword) - 1);
  snprintf(bp.structSenderID, sizeof(bp.structSenderID), "%d", WCB_Number);
  snprintf(bp.structTargetID, sizeof(bp.structTargetID), "0");  // broadcast
  bp.structCommandIncluded = false;
  bp.structPacketType      = PACKET_TYPE_ETM_BOOT;
  bp.structSequenceNumber  = 0;

  wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&bp, sizeof(bp));
  if (debugETM) Serial.printf("[ETM] Boot announce sent (WCB%d)\n", WCB_Number);
}

// ─── WDP (Wireless Discovery Protocol) transport ─────────────────────────────
// WCB_WDP owns the neighbor table + TLV payload + commands; the ETM wire struct
// lives here, so the envelope build/broadcast and the deferred RX decode do too.
struct WdpPktSlot { espnow_struct_message_etm pkt; };
static QueueHandle_t wdpPktQueue = nullptr;

// Wrap a WDP payload in the ETM envelope and broadcast it: an advert (called by wdpTick) or,
// on PACKET_TYPE_WDP_DA, one frame of the WDP-DA device list.
static void wdpBroadcastAs(const uint8_t *payload, int len, uint8_t packetType) {
  espnow_struct_message_etm bp;
  memset(&bp, 0, sizeof(bp));
  strncpy(bp.structPassword, espnowPassword, sizeof(bp.structPassword) - 1);
  snprintf(bp.structSenderID, sizeof(bp.structSenderID), "%d", WCB_Number);
  snprintf(bp.structTargetID, sizeof(bp.structTargetID), "0");   // broadcast
  bp.structCommandIncluded = 1;
  if (len < 0) len = 0;
  if (len > (int)sizeof(bp.structCommand)) len = sizeof(bp.structCommand);
  memcpy(bp.structCommand, payload, len);
  bp.structPacketType     = packetType;
  bp.structSequenceNumber = 0;
  wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&bp, sizeof(bp));
}
void wdpBroadcast(const uint8_t *payload, int len)   { wdpBroadcastAs(payload, len, PACKET_TYPE_WDP); }
void wdpDaBroadcast(const uint8_t *payload, int len) { wdpBroadcastAs(payload, len, PACKET_TYPE_WDP_DA); }

// ─── Channel sync transport (WCB_ChanSync.{h,cpp}) ──────────────────────────
// MOVE / PROBE / PROBE_REPLY (chansync::PT_*, ETM packet types 25-27) ride the same envelope as WDP. Not commands, so
// nothing here reads lastReceivedViaESPNOW (only sendESPNowMessage does, CLAUDE.md rule 3): a frame channel sync sends
// from loop() goes out whatever command ran last.
void chanSyncBroadcastFrame(uint8_t packetType, const uint8_t *payload, int len) {
  wdpBroadcastAs(payload, len, packetType);
}
bool chanSyncRestartPending() { return rebootPending || pwmRebootPending; }

// Asked before channel sync takes the radio off the mesh channel. Every case is something a channel switch would cut
// in half: an OTA session or a config pull with a peer on this channel, and a restart that is already pending (a push
// is usually still arriving). forSearch adds what a 1.5 s absence would cost: commands still queued or arriving, ETM
// commands awaiting an ACK (their retries would go out on the wrong channel), an ETM characterization - and RC
// passthrough in use: PWM (;P) and raw Kyber / raw-serial frames are unacknowledged and PWM is sent only on a change,
// so one lost to a hop leaves a servo where the frame before it put it until the stick moves again.
static const unsigned long CHSYNC_QUIET_MS    = 1000;   // no command processed for this long counts as quiet
static const unsigned long CHSYNC_RC_QUIET_MS = 5000;   // no RC passthrough sent or heard for this long: not in use
// The receive callback stamps an RC passthrough frame it hears (WiFi task: one store, nothing more); the counters
// count the ones this board sends (PWMTask, the Kyber and raw-serial tasks). loop() compares them here.
static volatile uint32_t chanSyncRcRxMs = 0;
static bool chanSyncRcInUse() {
  static unsigned long lastCount = 0, changedMs = 0;
  const unsigned long now   = millis();
  const unsigned long count = espnowPWMAttempts + espnowRawAttempts;
  if (count != lastCount) { lastCount = count; changedMs = now | 1; }
  const uint32_t rx = chanSyncRcRxMs;
  return (changedMs && now - changedMs < CHSYNC_RC_QUIET_MS) || (rx && now - rx < CHSYNC_RC_QUIET_MS);
}
bool configPullJobActive();                          // defined with the config pull job, below
bool resultPullBusy();                               // results in parts: a relay pull that pages (defined below)
bool chanSyncHostBusy(bool forSearch, const char **why) {
  const char *w = nullptr;
  if (otaActiveSession())                       w = "an OTA session";
  else if (configPullJobActive())               w = "a config pull";
  else if (rebootPending || pwmRebootPending)   w = "a pending restart";
  else if (forSearch) {
    if (etmCharRunning || etmLoadRunning)       w = "an ETM characterization";
    else if (seqPullActive)                     w = "a sequence-names pull";
    else if (resultPullBusy())                  w = "a mesh result pull (?MGMT,STATS / ETM,CHAR / SEQGET)";
    else if (commandQueue && uxQueueMessagesWaiting(commandQueue)) w = "queued commands";
    else if (millis() - lastCommandProcessedMs < CHSYNC_QUIET_MS)  w = "commands still arriving";
    else if (chanSyncRcInUse())                 w = "RC passthrough (PWM / Kyber / raw serial) in use";
    else {
      for (int i = 0; i < ETM_PENDING_MAX; i++)
        if (etmPendingTable[i].active) { w = "ETM commands awaiting an ACK"; break; }
    }
  }
  if (why) *why = w;
  return w != nullptr;
}

// Callback-side (WiFi task, Core 0): copy the raw advert into a queue. The TLV
// decode + neighbor-table write happen in loop() (drainWdpPackets), never inline
// — same rule as OTA/MGMT to keep the ESP-NOW receive path fast.
void enqueueWdpPacket(const uint8_t *raw) {
  if (!wdpPktQueue) return;
  WdpPktSlot slot;
  memcpy(&slot.pkt, raw, sizeof(slot.pkt));
  xQueueSend(wdpPktQueue, &slot, 0);   // drop-if-full — periodic re-adverts recover
}

// Loop-side: decode queued adverts into the WCB_WDP neighbor table, and device-list frames
// into its per-neighbor WDP-DA lists.
void drainWdpPackets() {
  if (!wdpPktQueue) return;
  WdpPktSlot slot;
  while (xQueueReceive(wdpPktQueue, &slot, 0) == pdTRUE) {
    slot.pkt.structSenderID[sizeof(slot.pkt.structSenderID) - 1] = '\0';
    int senderWCB = atoi(slot.pkt.structSenderID);
    if (slot.pkt.structPacketType == PACKET_TYPE_WDP_DA)
      wdpDaOnFrameReceived(senderWCB, (const uint8_t *)slot.pkt.structCommand);
    else
      wdpOnAdvertReceived(senderWCB, (const uint8_t *)slot.pkt.structCommand);
  }
}

void scheduleNextHeartbeat(bool isBoot) {
  unsigned long intervalMs;
  if (isBoot) {
    // Random 1000ms to etmBootHeartbeatSec*1000ms at millisecond resolution
    intervalMs = (unsigned long)random(1000, etmBootHeartbeatSec * 1000UL);
  } else {
    // Random (etmHeartbeatSec-1)*1000 to (etmHeartbeatSec+1)*1000 at millisecond resolution.
    // Clamp defensively: at etmHeartbeatSec <= 0 the low bound went negative, random() returned
    // a negative long, and the (unsigned long) cast wrapped it so etmNextHeartbeatMs landed in
    // the PAST — the heartbeat then re-fired immediately, settling at ~4 Hz of unacked 252-byte
    // broadcasts instead of one per 10 s. The setters below validate too; this is belt-and-braces
    // for a value restored from an NVS blob written by older firmware.
    long hb = (long)etmHeartbeatSec;
    if (hb < 1) hb = 1;
    intervalMs = (unsigned long)random((hb - 1) * 1000L, (hb + 1) * 1000L);
  }
  etmNextHeartbeatMs = millis() + intervalMs;
  if (debugETM) {
    Serial.printf("[ETM] Next heartbeat in %lums\n", intervalMs);
  }
}

void processETMHeartbeats() {
  if (!etmEnabled) return;

  // Boot announce: a few spaced PACKET_TYPE_ETM_BOOT broadcasts in the first
  // seconds after startup so relays print "[ETM] WCBn came ONLINE" even when
  // this board reboots fast enough (e.g. after an OTA) to never cross their
  // offline threshold — which is what the wizard listens for to re-establish
  // the relay session. Sent redundantly because broadcast is unacknowledged.
  if (etmBootAnnouncesLeft > 0 && millis() >= etmNextBootAnnounceMs) {
    sendETMBootAnnounce();
    etmBootAnnouncesLeft--;
    etmNextBootAnnounceMs = millis() + 1200;
  }

  // Send heartbeat when timer fires
  if (millis() >= etmNextHeartbeatMs) {
    sendETMHeartbeat();
    scheduleNextHeartbeat(false);
  }

  // Check for boards that have gone offline
  unsigned long offlineThresholdMs = (unsigned long)(etmHeartbeatSec + 1) * etmMissedHeartbeats * 1000UL;
  for (int i = 0; i < MAX_WCB_COUNT; i++) {
    if (!wcbPeerActive[i]) continue;    // only sweep boards we treat as peers
    if (i + 1 == WCB_Number) continue;  // skip ourselves
    // Check-and-clear under boardTableMux: the receive callback sets online on core 0 (#80).
    if (boardSweepOffline(i, offlineThresholdMs)) {
      Serial.printf("[ETM] WCB%d went OFFLINE (no heartbeat for %lus)\n",
                    i + 1, offlineThresholdMs / 1000UL);
    }
  }

  // Also track the special peer (ID 20) when enabled
  if (specialPeerEnabled && WCB_SPECIAL_PEER_ID != WCB_Number) {
    int spIdx = WCB_SPECIAL_PEER_ID - 1;
    if (boardSweepOffline(spIdx, offlineThresholdMs)) {
      Serial.printf("[ETM] WCB%d (special peer) went OFFLINE (no heartbeat for %lus)\n",
                    WCB_SPECIAL_PEER_ID, offlineThresholdMs / 1000UL);
    }
  }

  // Evict TEMPORARY peers that have gone silent past their TTL: del_peer +
  // drop membership so the ESP-NOW table doesn't hold a slot for a device that stopped
  // advertising (e.g. a management relay whose session ended). Temporary peers are
  // RAM-only + never persisted, so this (plus reboot) is their only cleanup. A much
  // longer TTL than the ETM offline threshold so a WDP-only device advertising on the
  // ~60 s cadence isn't dropped between adverts. lastSeenMs is refreshed by ANY packet.
  for (int i = 0; i < MAX_WCB_COUNT; i++) {
    if (!wcbPeerTemporary[i]) continue;
    unsigned long silentMs;
    bool          everSeen;
    boardPresence(i, &silentMs, &everSeen);   // locked snapshot: an unlocked read can wrap and evict a live peer (#80)
    if (!everSeen) continue;
    if (silentMs > TEMPORARY_PEER_TTL_MS) {
      uint8_t id = i + 1;
      Serial.printf("[PEER] temporary WCB%d evicted — silent for %lus\n",
                    id, silentMs / 1000UL);
      wcbPeerTemporary[i]    = false;
      wcbPeerAdvertCount[i]  = 0;      // re-vet (>=2 adverts) if it returns
      wcbPeerReciprocated[i] = false;
      wdpForgetNeighbor(id);          // also drop its WDP neighbor row so ?WDP,DUMP (and the
                                      // Wizard) stop showing this ephemeral peer once it's gone
      rebuildActivePeers();
      if (!wcbPeerActive[i] && esp_now_is_peer_exist(WCBMacAddresses[i])) {
        esp_now_del_peer(WCBMacAddresses[i]);
        boardMarkOffline(i);
        etmClearPeerFromPending(i);
      }
    }
  }
}


void etmInitPendingTable() {
  for (int i = 0; i < ETM_PENDING_MAX; i++) {
    etmPendingTable[i].active = false;
  }
}

// ── Deferred-ACK queue: keep etmPendingTable single-threaded ─────────────────
// The pending table is scanned + rewritten by the LOOP task (etmAddToPendingTable
// / processETMAcksAndRetries), but incoming ACKs arrive on the WiFi RECV-CALLBACK
// task. Mutating the table from both, unsynchronized, corrupts it (shift-eviction
// racing a held entry reference → dropped/duplicated entries, lost ACKs, retry
// wedges). So the callback ENQUEUES the ACK here (tiny critical section, no table
// touch) and loop() drains it into etmProcessAck() — all table access stays on the
// loop task. SPSC ring: WiFi task produces, loop consumes; the mux makes push/pop
// mutually exclusive.
struct EtmAckEvent { int sender; uint16_t seq; unsigned long recvMs; };
static const int ETM_ACK_QUEUE_MAX = 24;
static volatile EtmAckEvent etmAckQueue[ETM_ACK_QUEUE_MAX];
static volatile uint8_t etmAckQHead = 0;   // consumer (loop) index
static volatile uint8_t etmAckQTail = 0;   // producer (callback) index
static portMUX_TYPE etmAckQMux = portMUX_INITIALIZER_UNLOCKED;

void etmEnqueueAck(int sender, uint16_t seq) {   // WiFi callback task
  // Capture the ACK arrival time HERE (on the recv-callback task) so ETM
  // characterization RTT stays accurate — the loop-drain happens later, so
  // millis() at drain time would inflate the measured latency.
  unsigned long recvMs = millis();
  portENTER_CRITICAL(&etmAckQMux);
  uint8_t next = (uint8_t)((etmAckQTail + 1) % ETM_ACK_QUEUE_MAX);
  if (next != etmAckQHead) {                      // drop if full — a retry will re-ACK
    etmAckQueue[etmAckQTail].sender = sender;
    etmAckQueue[etmAckQTail].seq    = seq;
    etmAckQueue[etmAckQTail].recvMs = recvMs;
    etmAckQTail = next;
  }
  portEXIT_CRITICAL(&etmAckQMux);
}

// loop(): one line a second while ETM commands are being refused for a full command queue (etmQueueFullRefused).
// The senders retry them; a line here with no "[ETM] ... FAILED" on the sender means the retries got through.
void reportEtmQueueRefusals() {
  static uint32_t reported = 0, lastMs = 0;
  const uint32_t n = etmQueueFullRefused;
  if (n < reported) reported = n;                 // ?STATS,RESET cleared the count
  if (n == reported) return;
  const uint32_t now = millis();
  if (lastMs && (uint32_t)(now - lastMs) < 1000) return;
  Serial.printf("[ETM] %lu command(s) refused unacknowledged: the command queue was full (the senders retry)\n",
                (unsigned long)(n - reported));
  reported = n;
  lastMs = now;
}

void etmDrainAckQueue() {                         // loop task, before the retry scan
  for (;;) {
    int sender; uint16_t seq; unsigned long recvMs;
    portENTER_CRITICAL(&etmAckQMux);
    if (etmAckQHead == etmAckQTail) { portEXIT_CRITICAL(&etmAckQMux); break; }
    sender = etmAckQueue[etmAckQHead].sender;
    seq    = etmAckQueue[etmAckQHead].seq;
    recvMs = etmAckQueue[etmAckQHead].recvMs;
    etmAckQHead = (uint8_t)((etmAckQHead + 1) % ETM_ACK_QUEUE_MAX);
    portEXIT_CRITICAL(&etmAckQMux);
    etmProcessAck(sender, seq, recvMs);           // now runs only on the loop task
  }
}

int etmAddToPendingTable(uint16_t seqNum, const char* cmd, int targetWCB) {
  // Find oldest active slot if full
  int slot = -1;
  for (int i = 0; i < ETM_PENDING_MAX; i++) {
    if (!etmPendingTable[i].active) {
      slot = i;
      break;
    }
  }
  if (slot == -1) {
    if (debugETM) Serial.println("[ETM] Pending table full, evicting oldest entry");
    slot = 0;
    // Tally by the evicted entry's own expected-ACK bitset (the snapshot taken
    // at send time), NOT live membership — iterate the full range on the bit.
    for (int b = 0; b < MAX_WCB_COUNT; b++) {
      if (etmPendingTable[slot].expectAckFrom[b] && !etmPendingTable[slot].receivedAckFrom[b]) {
        etmStatsFailed[b]++;
      }
    }
    for (int i = 0; i < ETM_PENDING_MAX - 1; i++) {
      etmPendingTable[i] = etmPendingTable[i + 1];
    }
    etmPendingTable[ETM_PENDING_MAX - 1].active = false;
    slot = ETM_PENDING_MAX - 1;
  }

  PendingMessage &entry = etmPendingTable[slot];
  entry.sequenceNumber = seqNum;
  strncpy(entry.command, cmd, sizeof(entry.command) - 1);
  entry.command[sizeof(entry.command) - 1] = '\0';
  entry.lastSentMs = millis();
  entry.active = true;
  entry.targetWCB = targetWCB;  // store target for retry logic

  for (int b = 0; b < MAX_WCB_COUNT; b++) {
    entry.expectAckFrom[b]   = false;
    entry.receivedAckFrom[b] = false;
    entry.retryCount[b]      = 0;
  }

  for (int b = 0; b < MAX_WCB_COUNT; b++) {
    // The controller / special peer (NaviCore) is deliberately never wcbPeerActive[] —
    // addActivePeer rejects it, since it doesn't consume a WCB slot — but it IS a
    // registered unicast target and it ACKs every COMMAND packet it receives. Without
    // an exception here its slot is never added to expectAckFrom, so a ;w20 route or a
    // remote-Maestro forward to it is one best-effort send with no ETM retry, despite
    // the callers asking for ensured delivery.
    //
    // SCOPED TO UNICAST ADDRESSED TO IT — deliberately. Expecting its ACK on BROADCASTS
    // too costs one extra ACK plus a potential unicast retry burst on EVERY broadcast
    // the mesh sends, and holds each broadcast's pending slot open longer waiting for
    // it. That is fleet-wide overhead paid during bulk transfers (config pull, OTA)
    // which are exactly when the mesh is least able to absorb it. Every send this
    // exception exists for — ;w20, remote-Maestro forwards — is unicast anyway.
    bool isSpecialPeerSlot = (specialPeerEnabled && (b + 1) == WCB_SPECIAL_PEER_ID &&
                              targetWCB == WCB_SPECIAL_PEER_ID);
    if (!wcbPeerActive[b] && !isSpecialPeerSlot) continue;   // snapshot the expected-ACK set from active members
    int wcbNum = b + 1;
    if (wcbNum == WCB_Number) continue;
    if (!boardTable[b].online) continue;

    // For unicast, only expect ACK from the target board
    if (targetWCB != 0 && wcbNum != targetWCB) continue;

    // Mixed-fleet guard: a learned peer that has never ACKed us does NOT block
    // broadcast completion (it may be a phantom or run non-reciprocating fw).
    // Unicast still expects its ACK so first-contact retries work normally.
    if (targetWCB == 0 && wcbPeerLearned[b] && !wcbPeerReciprocated[b]) continue;

    entry.expectAckFrom[b] = true;
    etmStatsSent[b]++;
  }

  return slot;
}


void etmProcessAck(int senderWCB, uint16_t seqNum, unsigned long recvMs) {
  if (senderWCB < 1 || senderWCB > MAX_WCB_COUNT) return;
  int boardIdx = senderWCB - 1;
  // A learned peer that ACKs has proven it reciprocates ETM - from now on it may count toward broadcast completion
  // (see etmAddToPendingTable). Before the pending lookup, not inside it: a broadcast does not expect an unproven
  // learned peer, so the configured boards' ACKs usually resolve the entry first, and the peer's ACK then finds no
  // entry. Promoted only there, a peer that is only ever broadcast to was never promoted, and so never retried
  // (tracker #96).
  if (wcbPeerLearned[boardIdx]) wcbPeerReciprocated[boardIdx] = true;
  for (int i = 0; i < ETM_PENDING_MAX; i++) {
    if (!etmPendingTable[i].active) continue;
    if (etmPendingTable[i].sequenceNumber != seqNum) continue;

    if (!etmPendingTable[i].receivedAckFrom[boardIdx]) {
      etmPendingTable[i].receivedAckFrom[boardIdx] = true;
      // Only an ACK this send ASKED for counts as delivered. A WCB_Client controller ACKs every
      // broadcast even though expectAckFrom never included it (see etmAddToPendingTable), so the
      // unguarded counter pushed Delivered above Attempts and the success rate above 100%.
      // receivedAckFrom and the reciprocation promotion (above the loop) stay OUTSIDE the gate: both are
      // reachability facts, and an unexpected ACK still proves the peer is alive and answering.
      if (etmPendingTable[i].expectAckFrom[boardIdx]) etmStatsAckd[boardIdx]++;
      if (debugETM) {
        Serial.printf("[ETM] ACK received from WCB%d for seq %d\n", senderWCB, seqNum);
      }
      
      // Notify characterization layer if running
      if (etmCharRunning) {
        String originalCmd = String(etmPendingTable[i].command);
        if (originalCmd.startsWith("ETMCHAR_")) {
          int phase = -1;
          if (originalCmd.startsWith("ETMCHAR_P1")) phase = 0;
          else if (originalCmd.startsWith("ETMCHAR_P2")) phase = 1;
          else if (originalCmd.startsWith("ETMCHAR_P3")) phase = 2;

          int mIdx = originalCmd.substring(originalCmd.lastIndexOf('M') + 1).toInt();
          if (phase >= 0 && mIdx >= 0 && mIdx < ETM_CHAR_MAX_MSGS) {
            processETMCharAck(senderWCB, originalCmd, etmCharPhaseSentTimes[phase][mIdx], recvMs);
          }
        }
      }
    }

    // Check if all expected ACKs received — evaluate the per-entry bitset over
    // the full range so a peer learned/removed mid-flight can't race this.
    bool allDone = true;
    for (int b = 0; b < MAX_WCB_COUNT; b++) {
      if (etmPendingTable[i].expectAckFrom[b] && !etmPendingTable[i].receivedAckFrom[b]) {
        allDone = false;
        break;
      }
    }
    if (allDone) {
      etmPendingTable[i].active = false;
      if (debugETM) Serial.printf("[ETM] Seq %d fully acknowledged\n", seqNum);
    }
    return;
  }
  if (debugETM) Serial.printf("[ETM] ACK for unknown seq %d from WCB%d (already cleared?)\n", seqNum, senderWCB);
}

void processETMAcksAndRetries() {
  if (!etmEnabled) return;

  for (int i = 0; i < ETM_PENDING_MAX; i++) {
    if (!etmPendingTable[i].active) continue;

    PendingMessage &entry = etmPendingTable[i];
    if (millis() - entry.lastSentMs < (unsigned long)etmTimeoutMs) continue;

    bool anyStillPending = false;

    // Retry off the per-entry expected-ACK bitset (its send-time snapshot), so
    // membership changes during the retry window can't add/drop targets here.
    for (int b = 0; b < MAX_WCB_COUNT; b++) {
      if (!entry.expectAckFrom[b]) continue;
      if (entry.receivedAckFrom[b]) continue;

      // This board hasn't ACKd yet — cancel immediately if it went offline
      if (!boardTable[b].online) {
        etmStatsFailed[b]++;
        entry.expectAckFrom[b] = false;
        Serial.printf("[ETM] WCB%d offline, canceling retry for seq %d\n",
                      b + 1, entry.sequenceNumber);
        continue;
      }

      if (entry.retryCount[b] < 3) {
        // Send unicast retry
        int wcbNum = b + 1;
        espnow_struct_message_etm retry;
        memset(&retry, 0, sizeof(retry));

        strncpy(retry.structPassword, espnowPassword, sizeof(retry.structPassword) - 1);
        snprintf(retry.structSenderID, sizeof(retry.structSenderID), "%d", WCB_Number);
        snprintf(retry.structTargetID, sizeof(retry.structTargetID), "%d", wcbNum);
        retry.structCommandIncluded = 1;
        if (etmChecksumEnabled) {
            uint32_t crc = calculateCRC32(String(entry.command));
            char withCRC[210];
            snprintf(withCRC, sizeof(withCRC), "%s|CRC%08X", entry.command, crc);
            strncpy(retry.structCommand, withCRC, sizeof(retry.structCommand) - 1);
        } else {
            strncpy(retry.structCommand, entry.command, sizeof(retry.structCommand) - 1);
        }
        retry.structCommand[sizeof(retry.structCommand) - 1] = '\0';        
        retry.structPacketType = PACKET_TYPE_COMMAND;
        retry.structSequenceNumber = entry.sequenceNumber;

        uint8_t *mac = WCBMacAddresses[b];
        // The unicast peer may have been evicted from the ESP-NOW table (~20 cap)
        // while still appearing online via broadcasts — esp_now_send would then
        // fail every retry and burn the whole budget. Re-register on demand so the
        // retry can actually go out.
        if (!esp_now_is_peer_exist(mac)) {
          esp_now_peer_info_t p = {};
          memcpy(p.peer_addr, mac, 6);
          p.channel = 0; p.encrypt = false;
          esp_now_add_peer(&p);   // best-effort; if the table is truly full the send just fails as before
        }
        wcbEspNowSend(mac, (uint8_t *)&retry, sizeof(retry));

        entry.retryCount[b]++;
        etmStatsRetries[b]++;
        anyStillPending = true;

        if (debugETM) {
          Serial.printf("[ETM] Retry %d to WCB%d for seq %d: %s\n",
                        entry.retryCount[b], wcbNum, entry.sequenceNumber, entry.command);
        }
      } else {
        // Exhausted retries for this board
        etmStatsFailed[b]++;
        entry.expectAckFrom[b] = false; // stop retrying this board
        Serial.printf("[ETM] WCB%d failed to ACK seq %d after 3 retries: %s\n",
                      b + 1, entry.sequenceNumber, entry.command);
      }
    }

    entry.lastSentMs = millis(); // reset timer for next retry window

    // Check if all resolved — per-entry bitset over the full range.
    bool allResolved = true;
    for (int b = 0; b < MAX_WCB_COUNT; b++) {
      if (entry.expectAckFrom[b] && !entry.receivedAckFrom[b]) {
        allResolved = false;
        break;
      }
    }
    if (allResolved) {
      entry.active = false;
      if (debugETM) Serial.printf("[ETM] Seq %d resolved\n", entry.sequenceNumber);
    }
  }
}

// Clear a peer from every in-flight pending entry's expected-ACK set. Called
// when a peer is removed from membership so a departing board can't leave a
// broadcast waiting forever. Counts one failure per still-open expectation.
void etmClearPeerFromPending(int boardIdx) {
  if (boardIdx < 0 || boardIdx >= MAX_WCB_COUNT) return;
  for (int i = 0; i < ETM_PENDING_MAX; i++) {
    if (!etmPendingTable[i].active) continue;
    if (etmPendingTable[i].expectAckFrom[boardIdx] &&
        !etmPendingTable[i].receivedAckFrom[boardIdx]) {
      etmStatsFailed[boardIdx]++;
    }
    etmPendingTable[i].expectAckFrom[boardIdx] = false;
  }
}

void etmSendAck(int senderWCB, uint16_t seqNum) {
  if (senderWCB < 1 || senderWCB > MAX_WCB_COUNT) return;
  espnow_struct_message_etm ack;
  memset(&ack, 0, sizeof(ack));

  strncpy(ack.structPassword, espnowPassword, sizeof(ack.structPassword) - 1);
  snprintf(ack.structSenderID, sizeof(ack.structSenderID), "%d", WCB_Number);
  snprintf(ack.structTargetID, sizeof(ack.structTargetID), "%d", senderWCB);
  ack.structCommandIncluded = 0;
  ack.structPacketType = PACKET_TYPE_ACK;
  ack.structSequenceNumber = seqNum;

  uint8_t *mac = WCBMacAddresses[senderWCB - 1];
  // Register the sender on demand. A board can legitimately send us an ensured command without
  // being in our own peer table — a high-numbered relay above our WCBQ floor, or a peer evicted
  // from the ~20-slot ESP-NOW table. esp_now_send then fails ESP_ERR_ESPNOW_NOT_FOUND and the ACK
  // is silently dropped, so the sender burns all 3 retries and reports "[ETM] WCBn FAILED" for a
  // command we actually executed. Mirrors the on-demand registration the retry path already does. Not while a wedge
  // remedy restarts ESP-NOW from loop() (this runs on the WiFi task): the send below is refused then anyway.
  if (!wcbEspNowRestarting() && !esp_now_is_peer_exist(mac)) {
    esp_now_peer_info_t p = {};
    memcpy(p.peer_addr, mac, 6);
    p.channel = 0; p.encrypt = false;
    esp_now_add_peer(&p);   // best-effort; a truly full table fails the send as before
  }
  esp_err_t result = wcbEspNowSend(mac, (uint8_t *)&ack, sizeof(ack));
  if (debugETM) {
    Serial.printf("[ETM] Sent ACK seq %d to WCB%d, result: %d\n", seqNum, senderWCB, result);
  }
}



// Broadcast that this board ORIGINATES from loop() - the ETM characterisation and its load
// generator. They run outside any command snapshot, so sendESPNowMessage's loop-prevention gate
// would read whatever lastReceivedViaESPNOW the last received command left behind. Phase 3 is
// exactly when peers send commands back (LOAD_* unicasts), so the characterisation's own
// broadcast third was dropped and reported as a 30% miss. Local origin for this one send only.
static void sendOwnBroadcast(const char *message, bool useETM) {
    bool saved = lastReceivedViaESPNOW;
    lastReceivedViaESPNOW = false;
    sendESPNowMessage(0, message, useETM);
    lastReceivedViaESPNOW = saved;
}

// Returns nullptr once the run has started, else why not (also printed). A relayed request needs the reason: it has
// latched its requester, who is told and released (handleETMReqPacket).
const char *startETMChar() {
    // A second start mid-run re-saved the ALREADY-suppressed debugETM as the state to restore, so the run ended
    // without turning ?DEBUG,ETM back on (WCB coverage re-scan #17). The relay path had this check; the two local
    // entry points did not.
    if (etmCharRunning) {
        Serial.println("ETM characterization is already running.");
        return "already running";
    }
    if (!etmEnabled) {
        Serial.println("ETM is not enabled. Use ?ETMON first.");
        return "ETM is not enabled";
    }
    if (Default_WCB_Quantity < 2) {
        Serial.println("ETM Char requires at least 2 WCBs in the network (?WCBQ).");
        return "fewer than 2 WCBs in the network (?WCBQ)";
    }

    // Save and suppress ETM debug for accurate timing
    // Save and suppress ETM debug for accurate timing
    etmCharDebugWasSaved = debugETM;      // ← GLOBAL variable, persists across loop() calls
    if (debugETM) {                       
        debugETM = false;                 
        Serial.println("[ETM CHAR] Temporarily disabling ETM debug for accurate timing measurements.");  
    }  

    sendHeldETMCharResult(true);   // a result still held for the previous run's requester goes first
    if (!etmCharTables) etmCharTables = (EtmCharTables *)malloc(sizeof(EtmCharTables));
    if (!etmCharTables) {
        Serial.printf("[ETM CHAR] Not enough memory to run: it needs %u bytes in one block, the largest free is %u.\n",
                      (unsigned)sizeof(EtmCharTables), (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT));
        if (etmCharDebugWasSaved) { debugETM = true; etmCharDebugWasSaved = false; }
        return "not enough memory";
    }
    etmCharLoadTriggeredMs = 0;
    etmCharRunning = true;
    etmCharPhase = 1;
    etmCharPhaseMessageIndex = 0;
    etmCharClampWarned = false;   // re-arm the reduced-sample notice for this run
    etmCharPhaseStartTime = millis();
    etmCharLastSendTime = 0;
    memset(etmCharBoardResults, 0, sizeof(etmCharBoardResults));

    // Init min latency to large value so first real reading wins
    for (int p = 0; p < 3; p++)
        for (int b = 0; b < MAX_WCB_COUNT; b++)
            etmCharBoardResults[p][b].latencyMin = 999999;

    Serial.println("\n---------- ETM Network Characterization ----------");
    Serial.printf("Messages per board per phase: %d\n", etmCharMessageCount);
    Serial.printf("Phase 1 - Individual Baseline (unicast, no load)...\n");
    return nullptr;
}

void processETMChar() {
    if (!etmCharRunning) return;

    unsigned long now = millis();

    int peers[MAX_WCB_COUNT];
    int peerCount = 0;
    for (int i = 1; i <= MAX_WCB_COUNT; i++) {
        if (wcbPeerActive[i - 1] && boardTable[i - 1].online) peers[peerCount++] = i;
    }
    if (peerCount == 0) {
        Serial.println("[ETM] Characterization aborted: no online peers.");
        etmCharRunning = false;
        etmCharFreeTables();
        // printETMCharResults() is the only place that unwinds the rest of the run's state, and
        // this early return skips it. Unwind here too, or: debugETM stays suppressed for the rest
        // of the session, and etmCharRelayRequesterWCB stays latched so the NEXT — possibly
        // purely local — ?ETM,CHAR frag-sends its results to a board that never asked for them.
        if (etmCharDebugWasSaved) { debugETM = true; etmCharDebugWasSaved = false; }
        if (etmCharRelayRequesterWCB != 0) {
            Serial.printf("[ETM] Notifying requesting WCB%d that characterization could not run.\n",
                          etmCharRelayRequesterWCB);
            sendResultFrags("ETM characterization aborted: no online peers.",
                            etmCharRelayRequesterWCB, PACKET_TYPE_ETM_FRAG);
            etmCharRelayRequesterWCB = 0;
            etmCharRelayParts        = false;
        }
        return;
    }

    // Clamp PER BOARD so the phase index can never leave etmCharPhaseSentTimes (see
    // ETM_CHAR_MAX_MSGS). Clamping per-board rather than truncating the total keeps every peer
    // equally sampled — truncating the total would starve the boards at the end of peers[].
    // peerCount <= MAX_WCB_COUNT and ETM_CHAR_MAX_MSGS is 200, so perBoard is always >= 10,
    // which is also etmCharMessageCount's own floor (constrain at ?ETM,COUNT) — it can never be 0.
    int perBoard = etmCharMessageCount;
    if (perBoard * peerCount > ETM_CHAR_MAX_MSGS) perBoard = ETM_CHAR_MAX_MSGS / peerCount;
    int totalMessages = perBoard * peerCount;   // provably <= ETM_CHAR_MAX_MSGS
    if (perBoard < etmCharMessageCount && !etmCharClampWarned) {
        etmCharClampWarned = true;
        Serial.printf("[ETM CHAR] %d online peers x %d messages exceeds the %d-message phase cap — "
                      "sampling %d per board instead.\n",
                      peerCount, etmCharMessageCount, ETM_CHAR_MAX_MSGS, perBoard);
    }

    if (etmCharPhase == 1 || etmCharPhase == 2) {
        unsigned long interDelay = (etmCharPhase == 1) ? 20UL : (unsigned long)etmCharDelayMs;

        if (etmCharPhaseMessageIndex < totalMessages) {
            if (now - etmCharLastSendTime >= interDelay) {
                int peerIdx = etmCharPhaseMessageIndex % peerCount;
                int targetWCB = peers[peerIdx];
                int boardIdx = targetWCB - 1;

                String payload = "ETMCHAR_P" + String(etmCharPhase) + 
                                 "_M" + String(etmCharPhaseMessageIndex);

                etmCharPhaseSentTimes[etmCharPhase - 1][etmCharPhaseMessageIndex] = now;
                etmCharBoardResults[etmCharPhase - 1][boardIdx].sent++;

                sendESPNowMessage(targetWCB, payload.c_str(), true);
                etmCharPhaseMessageIndex++;
                etmCharLastSendTime = now;
            }
        }

        int totalAcked = 0;
        for (int b = 0; b < MAX_WCB_COUNT; b++)
            totalAcked += etmCharBoardResults[etmCharPhase - 1][b].acked;

        unsigned long phaseTimeout = (unsigned long)totalMessages *
                                     (max((unsigned long)etmCharDelayMs, 20UL) + etmTimeoutMs) + 3000;
        bool allDone = (etmCharPhaseMessageIndex >= totalMessages && totalAcked >= totalMessages);
        bool timedOut = (now - etmCharPhaseStartTime > phaseTimeout);

        if (allDone || timedOut) {
            advanceETMCharPhase(peers, peerCount);
        }

    } else if (etmCharPhase == 3) {
        if (etmCharPhaseMessageIndex == 0) {
            Serial.println("Triggering network load on all peers...");
            // Under ETM: the only frame an ETM peer takes. Its ETM receive path starts the peer's 10 s generator
            // (etmLoadRequested -> processETMLoad), which sends untracked ETM frames. Until WCB coverage re-scan #4
            // that path ACKed ETMLOAD and did nothing, and the generator sent plain frames the peers dropped, so
            // phase 3 "Loaded Network" measured an idle mesh.
            sendOwnBroadcast("ETMLOAD", true);
            etmCharLoadTriggeredMs = millis();
        }

        if (etmCharPhaseMessageIndex < totalMessages) {
            if (now - etmCharLastSendTime >= (unsigned long)etmCharDelayMs) {
                int msgIdx = etmCharPhaseMessageIndex;
                bool sendBroadcast = (msgIdx % 3 == 2);

                String payload = "ETMCHAR_P3_M" + String(msgIdx);

                if (sendBroadcast) {
                    etmCharPhaseSentTimes[2][msgIdx] = now;
                    for (int b = 0; b < peerCount; b++)
                        etmCharBoardResults[2][peers[b] - 1].sent++;
                    sendOwnBroadcast(payload.c_str(), true);
                } else {
                    int peerIdx = msgIdx % peerCount;
                    int targetWCB = peers[peerIdx];
                    etmCharPhaseSentTimes[2][msgIdx] = now;
                    etmCharBoardResults[2][targetWCB - 1].sent++;
                    sendESPNowMessage(targetWCB, payload.c_str(), true);
                }

                etmCharPhaseMessageIndex++;
                etmCharLastSendTime = now;
            }
        }

        int totalSent = 0, totalAcked = 0;
        for (int b = 0; b < MAX_WCB_COUNT; b++) {
            totalSent += etmCharBoardResults[2][b].sent;
            totalAcked += etmCharBoardResults[2][b].acked;
        }

        unsigned long phaseTimeout = (unsigned long)totalMessages *
                                     ((unsigned long)etmCharDelayMs + etmTimeoutMs) + 5000;
        bool allDone = (etmCharPhaseMessageIndex >= totalMessages && totalAcked >= totalSent);
        bool timedOut = (now - etmCharPhaseStartTime > phaseTimeout);

        if (allDone || timedOut) {
            etmCharRunning = false;
            printETMCharResults(peers, peerCount);
        }
    }
}
void advanceETMCharPhase(int* peers, int peerCount) {
    etmCharPhase++;
    etmCharPhaseMessageIndex = 0;
    etmCharPhaseStartTime = millis();
    etmCharLastSendTime = 0;

    if (etmCharPhase == 2) {
        // Phase 2 sends UNICAST with a wider gap — phase 3 is the only phase that broadcasts.
        // The old "Broadcast" label meant the results table reported unicast latencies under a
        // broadcast heading, so nobody could tell the mesh had never been measured broadcasting.
        Serial.printf("Phase 2 - Unicast, spaced (no load)...\n");
        // Phase 2 is actually broadcast to all — re-init results for phase 2
        // We'll send to broadcast but track per-board via ACKs
    } else if (etmCharPhase == 3) {
        Serial.printf("Phase 3 - Loaded Network (all boards transmitting)...\n");
    }
}

void processETMCharAck(int senderWCB, const String &originalCmd, unsigned long sentTime, unsigned long recvMs) {
    if (!etmCharRunning) return;
    if (!originalCmd.startsWith("ETMCHAR_")) return;

    int boardIdx = senderWCB - 1;
    if (boardIdx < 0 || boardIdx >= MAX_WCB_COUNT) return;

    int phase = -1;
    if (originalCmd.startsWith("ETMCHAR_P1")) phase = 0;
    else if (originalCmd.startsWith("ETMCHAR_P2")) phase = 1;
    else if (originalCmd.startsWith("ETMCHAR_P3")) phase = 2;
    if (phase < 0) return;

    // Only a board this phase sent to is being characterised. A WCB_Client controller (NaviCore, WCB20) ACKs every
    // broadcast without being asked (see the ACK loop's expectAckFrom note), and phase 3 broadcasts every third
    // message: its 13 ACKs went into etmCharBoardResults[2][19], the phase's completion sum (totalAcked >= totalSent)
    // counted them, and the phase ended as soon as its last message went out - that message's ACK, and sometimes the
    // one before, never counted. W3 (peers[1], which gets the last unicast) showed 4% or 7% missed in every run while
    // its console logged an ACK for every phase 3 message (etm.char_loaded, HIL run 20261009-182550).
    if (etmCharBoardResults[phase][boardIdx].sent == 0) return;

    int mIdx = originalCmd.substring(originalCmd.lastIndexOf('M') + 1).toInt();
    if (mIdx < 0 || mIdx >= ETM_CHAR_MAX_MSGS) return;  // guard against out-of-bounds sentTime read

    unsigned long latency = recvMs - sentTime;   // recvMs = true ACK arrival (WiFi task), not loop-drain time
    
    if (debugETM) {
      Serial.printf("[CHAR DEBUG] ACK: cmd=%s phase=%d board=%d latency=%lums sentTime=%lu now=%lu\n",
                    originalCmd.c_str(), phase, senderWCB, latency, sentTime, millis());
    }

    ETMCharBoardResult &r = etmCharBoardResults[phase][boardIdx];
    r.acked++;
    r.latencyAccum += latency;
    if (latency < r.latencyMin) r.latencyMin = latency;
    if (latency > r.latencyMax) r.latencyMax = latency;
}

static void sendEtmCommandUntracked(uint8_t target, const char *message);

void processETMLoad() {
    if (etmLoadRequested) {
        etmLoadRequested = false;
        etmLoadStartTime = millis();
        etmLoadLastSendTime = 0;
        etmLoadRoundRobinIndex = 0;
        etmLoadSent = 0;
        etmLoadRunning = true;
        // Ungated, like the closing line: once per ?ETM,CHAR on each peer, and the only sign the load ran.
        Serial.println("ETM load test started by remote board.");
    }
    if (!etmLoadRunning) return;

    unsigned long now = millis();

    // Run for ETM_LOAD_RUN_MS (10 s)
    if (now - etmLoadStartTime > ETM_LOAD_RUN_MS) {
        etmLoadRunning = false;
        Serial.printf("ETM load test complete: %d frame(s) sent.\n", etmLoadSent);
        return;
    }

    if (now - etmLoadLastSendTime >= (unsigned long)etmCharDelayMs) {
        // Alternate broadcast and unicast round-robin
        static int loadMsgCount = 0;
        bool sendBcast = (loadMsgCount % 3 == 2);

        // Payloads of varying length. Untracked ETM frames (the characterisation needs ETM on, and an ETM peer drops a
        // plain frame at its mismatch gate), each starting ETMCHAR_: the receiver ACKs it and drops it unrun, so the
        // load is airtime and ACKs, never text on a peer's ports.
        const char* payloads[] = {
            "ETMCHAR_LOAD_SHORT",
            "ETMCHAR_LOAD_MEDIUM_PAYLOAD",
            "ETMCHAR_LOAD_THIS_IS_A_LONGER_MESSAGE",
            "ETMCHAR_LOAD_S2",
            "ETMCHAR_LOAD_MED_SIZE_MSG",
            "ETMCHAR_LOAD_FILLER_DATA_123"
        };
        const char *payload = payloads[loadMsgCount % 6];

        if (sendBcast) {
            sendEtmCommandUntracked(0, payload);   // broadcast
            etmLoadSent++;
        } else {
            // Round-robin unicast across the active member peers. Walk the
            // membership set by index (not raw id arithmetic) so a sparse /
            // learned peer set never targets a non-existent id.
            int nPeers = activePeerCount();
            if (nPeers > 0) {
                int want = etmLoadRoundRobinIndex % nPeers;
                int seen = 0, target = 0;
                for (int i = 0; i < MAX_WCB_COUNT; i++) {
                    if (!wcbPeerActive[i]) continue;
                    if (seen == want) { target = i + 1; break; }
                    seen++;
                }
                etmLoadRoundRobinIndex = (etmLoadRoundRobinIndex + 1) % nPeers;
                if (target != 0) {
                    sendEtmCommandUntracked((uint8_t)target, payload);
                    etmLoadSent++;
                }
            }
        }

        loadMsgCount++;
        etmLoadLastSendTime = now;
    }
}

// Build ESP-NOW stats as a String (used by printESPNowStats and relay response)
String buildStatsString() {
  char buf[192];
  String out = "\n--- WCB";
  out += String(WCB_Number);
  out += " ESP-NOW Statistics (Since Last Reboot) ---\n";
  if (etmEnabled) {
    unsigned long totalSent = 0, totalAckd = 0, totalRetries = 0, totalFailed = 0;
    for (int b = 0; b < MAX_WCB_COUNT; b++) {
      if (!wcbPeerActive[b]) continue;   // active member peers (incl. learned)
      totalSent    += etmStatsSent[b];    totalAckd    += etmStatsAckd[b];
      totalRetries += etmStatsRetries[b]; totalFailed  += etmStatsFailed[b];
    }
    if (specialPeerEnabled && WCB_SPECIAL_PEER_ID != WCB_Number) {
      int spIdx = WCB_SPECIAL_PEER_ID - 1;
      totalSent    += etmStatsSent[spIdx];    totalAckd    += etmStatsAckd[spIdx];
      totalRetries += etmStatsRetries[spIdx]; totalFailed  += etmStatsFailed[spIdx];
    }
    out += "Unicast Command Messages:\n";
    snprintf(buf, sizeof(buf), "  Transmission Attempts: %lu, Delivered: %lu, Failed: %lu\n",
             totalSent, totalAckd, totalFailed);
    out += buf;
    if (totalSent > 0) {
      snprintf(buf, sizeof(buf), "  Delivery Success Rate: %.2f%%\n",
               (float)totalAckd / totalSent * 100.0);
      out += buf;
    }
  } else {
    out += "Unicast Command Messages:\n";
    snprintf(buf, sizeof(buf), "  Transmission Attempts: %lu, Delivered: %lu, Failed: %lu\n",
             espnowCommandAttempts, espnowCommandSuccess, espnowCommandFailed);
    out += buf;
    if (espnowCommandAttempts > 0) {
      snprintf(buf, sizeof(buf), "  Delivery Success Rate: %.2f%%\n",
               (float)espnowCommandSuccess / espnowCommandAttempts * 100.0);
      out += buf;
    }
  }
  if (espnowPWMAttempts > 0) {
    out += "PWM Passthrough:\n";
    snprintf(buf, sizeof(buf), "  Attempts: %lu, Success: %lu, Failed: %lu\n",
             espnowPWMAttempts, espnowPWMSuccess, espnowPWMFailed);
    out += buf;
  }
  if (espnowRawAttempts > 0) {
    out += "Raw Data (Kyber Bridging):\n";
    snprintf(buf, sizeof(buf), "  Attempts: %lu, Success: %lu, Failed: %lu\n",
             espnowRawAttempts, espnowRawSuccess, espnowRawFailed);
    out += buf;
  }
  // Heap: the LARGEST free block is what decides whether a long command can be copied at all - an
  // Arduino String whose allocation fails becomes EMPTY rather than erroring, so a big ?SEQ,SAVE
  // on a fragmented heap reports "cannot be empty" instead of "out of memory".
  // Byte-addressable (MALLOC_CAP_8BIT) heap only - the only kind malloc/String can use. ESP.getFreeHeap()
  // and friends measure MALLOC_CAP_INTERNAL, which on the classic ESP32 also counts the ~39 KB
  // 32-bit-only IRAM heap: they reported a constant "largest block 38900" that no String could ever
  // get, which hid tracker #58's real cause.
  snprintf(buf, sizeof(buf), "Heap: %u free, largest block %u, min free since boot %u\n",
           (unsigned)heap_caps_get_free_size(MALLOC_CAP_8BIT),
           (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT),
           (unsigned)heap_caps_get_minimum_free_size(MALLOC_CAP_8BIT));
  out += buf;
  if (commandQueueSerialWaits() > 0) {
    // Printed only when non-zero, like the lines below: serial input that found the queue holding its byte budget.
    snprintf(buf, sizeof(buf), "Command queue: serial input waited %lu time(s) for its %u-byte budget\n",
             (unsigned long)commandQueueSerialWaits(), (unsigned)COMMAND_QUEUE_SERIAL_BYTES);
    out += buf;
  }
  if (wcbEspNowDropped() > 0) {
    // Frames wcbEspNowSend gave up: the radio's queue stayed full for its whole wait (WCB_EspNow.h).
    // Printed only when non-zero, like the overflow line below.
    snprintf(buf, sizeof(buf), "ESP-NOW: %lu frame(s) not sent - the radio's queue stayed full\n",
             (unsigned long)wcbEspNowDropped());
    out += buf;
  }
  if (wcbEspNowLostFrames() > 0 || wcbEspNowWedges() > 0) {
    // Since boot, not since a stats reset: frames the radio accepted and never completed - each one a TX buffer the WiFi
    // driver lost (tracker #112, WCB_EspNow.h) - and the transmit wedges they led to.
    snprintf(buf, sizeof(buf), "ESP-NOW since boot: %lu frame(s) accepted and never completed; transmit wedged %lu "
             "time(s), %lu cleared without a reboot\n", (unsigned long)wcbEspNowLostFrames(),
             (unsigned long)wcbEspNowWedges(), (unsigned long)wcbEspNowWedgesCleared());
    out += buf;
  }
  if (etmQueueFullRefused > 0) {
    // ETM commands refused unacknowledged because the command queue could not take them (tracker #108): their
    // senders retried, and report a failure if every retry met a full queue too.
    snprintf(buf, sizeof(buf), "ETM: %lu command(s) refused unacknowledged - the command queue was full\n",
             (unsigned long)etmQueueFullRefused);
    out += buf;
  }
  if (serialRxOverflows > 0) {
    // Counted by the onReceiveError hook in setup(): bytes the USB/S0 input lost to a full FIFO or
    // ring. Printed only when non-zero - a lost byte mid-command otherwise corrupts silently.
    snprintf(buf, sizeof(buf), "USB/S0 input: %lu RX overflow(s) - bytes were lost\n",
             (unsigned long)serialRxOverflows);
    out += buf;
  }
  if (etmEnabled) {
    out += "\n--------------- ETM Per-Board Statistics ---------------\n";
    for (int b = 0; b < MAX_WCB_COUNT; b++) {
      if (!wcbPeerActive[b]) continue;   // active member peers (incl. learned)
      int wcbNum = b + 1;
      if (wcbNum == WCB_Number) continue;
      unsigned long ago;
      bool on = boardPresence(b, &ago);   // locked snapshot (#80)
      ago /= 1000;
      snprintf(buf, sizeof(buf), "WCB%d: Sent: %lu, ACKd: %lu, Retries: %lu, Failed: %lu, ",
               wcbNum, etmStatsSent[b], etmStatsAckd[b], etmStatsRetries[b], etmStatsFailed[b]);
      out += buf;
      out += on
        ? ("Online (last seen " + String(ago) + "s ago)\n")
        : "OFFLINE\n";
    }
    if (specialPeerEnabled && WCB_SPECIAL_PEER_ID != WCB_Number) {
      int spIdx = WCB_SPECIAL_PEER_ID - 1;
      unsigned long ago;
      bool on = boardPresence(spIdx, &ago);
      ago /= 1000;
      snprintf(buf, sizeof(buf), "WCB%d (special): Sent: %lu, ACKd: %lu, Retries: %lu, Failed: %lu, ",
               WCB_SPECIAL_PEER_ID, etmStatsSent[spIdx], etmStatsAckd[spIdx],
               etmStatsRetries[spIdx], etmStatsFailed[spIdx]);
      out += buf;
      out += on
        ? ("Online (last seen " + String(ago) + "s ago)\n")
        : "OFFLINE\n";
    }
    out += "--------------------------------------------------------\n";
  }
  // Rows other nodes reported about THEMSELVES (?STATS,RPT). Kept visually apart
  // from this board's own numbers above — they are measured elsewhere, by a node
  // that may be reporting a totally different view of the same link, and reading
  // them as ours would be badly misleading.
  {
    bool any = false;
    for (int b = 0; b < MAX_WCB_COUNT; b++) if (reportedStats[b].used) { any = true; break; }
    if (any) {
      out += "\n------------- Reported by Other Nodes -------------\n";
      for (int b = 0; b < MAX_WCB_COUNT; b++) {
        const ReportedStats& r = reportedStats[b];
        if (!r.used) continue;
        unsigned long ageS = (millis() - r.lastMs) / 1000;
        snprintf(buf, sizeof(buf),
                 "WCB%d: Sent: %lu, ACKd: %lu, Retries: %lu, Failed: %lu, Unguaranteed: %lu, "
                 "Bcast: %lu, Recv: %lu  (%lus ago)\n",
                 b + 1, r.sent, r.ackd, r.retries, r.failed, r.unguaranteed, r.bcast, r.recv, ageS);
        out += buf;
      }
      out += "---------------------------------------------------\n";
    }
  }
  out += "--- End of ESP-NOW Statistics ---\n";
  return out;
}

// Parse and store one "?STATS,RPT,<from>,<sent>,<ackd>,<retries>,<failed>,<unguaranteed>,<bcast>,<recv>"
// report. `rest` is everything after "RPT", i.e. starting at the comma before <from>.
//
// The reporter's id travels IN THE PAYLOAD because processLocalCommand() takes no
// sourceID — "?" commands are dispatched without it (WCB.ino ≈3965). Threading it
// through would touch every local command; one field costs nothing.
//
// Strict: a row is stored only if ALL eight fields are present. A short report is
// dropped whole rather than written partially, so a truncated packet can never
// leave a row that looks like real data with zeros in the missing columns.
void storeReportedStats(const String& rest) {
  unsigned long v[8] = {0};
  int found = 0, start = 0;
  // rest starts with the comma before <from>; skip it, then split on commas.
  if (rest.length() && rest[0] == ',') start = 1;
  for (int i = 0; i < 8 && start <= (int)rest.length(); i++) {
    int c = rest.indexOf(',', start);
    String f = (c < 0) ? rest.substring(start) : rest.substring(start, c);
    f.trim();
    if (!f.length()) break;
    // strtoul, not toInt(): these are unsigned-long counters. toInt() returns a
    // signed long and saturates above 2^31, so a large sent/recv count would be
    // mis-stored (and could read back negative-wrapped) in the "Reported by Other
    // Nodes" display.
    v[i] = strtoul(f.c_str(), nullptr, 10);
    found++;
    if (c < 0) break;
    start = c + 1;
  }
  if (found < 8) {
    Serial.printf("[STATS] RPT ignored — need 8 fields (from,sent,ackd,retries,failed,unguaranteed,bcast,recv), got %d\n",
                  found);
    return;
  }
  int from = (int)v[0];
  if (from < 1 || from > MAX_WCB_COUNT) {
    Serial.printf("[STATS] RPT ignored — reporter id %d out of range (1-%d)\n", from, MAX_WCB_COUNT);
    return;
  }
  ReportedStats& r = reportedStats[from - 1];
  r.used = true;
  r.sent = v[1]; r.ackd = v[2]; r.retries = v[3]; r.failed = v[4];
  r.unguaranteed = v[5]; r.bcast = v[6]; r.recv = v[7];
  r.lastMs = millis();
  // ?STATS,RPT is high-rate internal telemetry (every board reports periodically),
  // so its console echo rides ?DEBUG,MGMT with the rest of the relay/mgmt chatter —
  // NOT general ?DEBUG,ON, where it floods the terminal. (The "Processing ETM input"
  // mirror in espNowReceiveCallback is gated the same way.)
  if (debugMGMT)
    Serial.printf("[STATS] RPT from WCB%d: sent=%lu ackd=%lu retries=%lu failed=%lu unguaranteed=%lu bcast=%lu recv=%lu\n",
                  from, r.sent, r.ackd, r.retries, r.failed, r.unguaranteed, r.bcast, r.recv);
}

// Build ETM characterization results as a String (used by printETMCharResults and relay response)
String buildETMCharResultsString(int* peers, int peerCount) {
  char buf[256];
  String out = "\n------------ WCB";
  out += String(WCB_Number);
  out += " ETM Network Characterization ------------\n";
  const char* phaseNames[] = {
    "Individual Baseline (unicast, no load)",
    "Unicast, spaced (no load)",   // phase 2 is unicast; only phase 3 broadcasts
    "Loaded Network (all boards transmitting)"
  };
  unsigned long worstMaxLatency = 0, worstAvgLatency = 0;
  float worstMissedPct = 0.0f;
  for (int p = 0; p < 3; p++) {
    snprintf(buf, sizeof(buf), " Phase %d - %s:\n", p + 1, phaseNames[p]);
    out += buf;
    for (int i = 0; i < peerCount; i++) {
      int b = peers[i] - 1;
      ETMCharBoardResult &r = etmCharBoardResults[p][b];
      if (r.sent == 0) continue;
      int effectiveAcked = min(r.acked, r.sent);
      float missedPct = (float)(r.sent - effectiveAcked) / r.sent * 100.0f;
      unsigned long avgLatency = (effectiveAcked > 0) ? r.latencyAccum / effectiveAcked : 0;
      unsigned long minLat     = (effectiveAcked > 0) ? r.latencyMin : 0;
      bool hadRetries = r.latencyMax > (unsigned long)(etmTimeoutMs * 0.9);
      snprintf(buf, sizeof(buf), "   WCB%d: Min: %lums, Max: %lums, Avg: %lums, Missed: %.0f%%%s\n",
               peers[i], minLat, r.latencyMax, avgLatency, missedPct,
               hadRetries ? " (retries detected)" : "");
      out += buf;
      if (r.latencyMax > worstMaxLatency) worstMaxLatency = r.latencyMax;
      if (avgLatency > worstAvgLatency)   worstAvgLatency = avgLatency;
      if (missedPct > worstMissedPct)     worstMissedPct  = missedPct;
    }
  }
  unsigned long recommendedTimeout = ((worstAvgLatency * 5) / 50 + 1) * 50;
  if (recommendedTimeout < 150) recommendedTimeout = 150;
  snprintf(buf, sizeof(buf), "\n Recommended ETM timeout: %lums\n", recommendedTimeout);
  out += buf;
  snprintf(buf, sizeof(buf), " Apply with: ?ETM,TIMEOUT,%lu\n", recommendedTimeout);
  out += buf;
  snprintf(buf, sizeof(buf), " (Based on worst avg latency: %lums, worst max: %lums)\n",
           worstAvgLatency, worstMaxLatency);
  out += buf;
  if (worstMissedPct > 5.0f)
    out += " Warning: >5% packet loss detected. Check RF environment.\n";
  out += "------------------------------------------------------------\n";
  return out;
}

void printETMCharResults(int* peers, int peerCount) {
    String results = buildETMCharResultsString(peers, peerCount);
    etmCharFreeTables();           // the text holds the run now
    Serial.print(results);

    // Restore ETM debug state
    if (etmCharDebugWasSaved) {
        debugETM = true;
        Serial.println("[ETM CHAR] ETM debug re-enabled.");
    }
    etmCharDebugWasSaved = false;

    // If this run was triggered via relay, send results back via ESP-NOW fragments - once the load this run started on
    // its peers is off the air (sendHeldETMCharResult, from loop()).
    if (etmCharRelayRequesterWCB != 0) {
        etmCharHeldResult  = results;
        etmCharHeldFor     = etmCharRelayRequesterWCB;
        etmCharHeldParts   = etmCharRelayParts;
        etmCharRelayParts  = false;
        etmCharHeldUntilMs = etmCharLoadTriggeredMs ? etmCharLoadTriggeredMs + ETM_LOAD_RUN_MS + ETM_LOAD_SETTLE_MS
                                                    : millis();
        etmCharRelayRequesterWCB = 0;
        if (debugMGMT && (long)(etmCharHeldUntilMs - millis()) > 0)
            Serial.printf("[MGMT] ETM char results held %lu ms, until the peers' load is off the air\n",
                          (unsigned long)(etmCharHeldUntilMs - millis()));
        sendHeldETMCharResult(false);
    }
}

static void sendResultWholeOrHold(uint8_t kind, String &result, uint8_t requester, bool parts);   // results in parts

// Gives a String's heap buffer back. `s = String()` does not: arduino-esp32 3.x moves an empty String into one that has
// a buffer by keeping the buffer (String::move: its capacity is >= 0), so a dropped held ?STATS result stayed ~4 KB of
// W2's heap, and a sent ETM characterization result ~1 KB, until the next one (ncmesh.mgmt_stats_parts and
// mgmt_etm_char, run 20261023-213338: with the OTA queue, 8 KB of a classic board's ~19 KB). A null C string frees it
// (copy -> invalidate), and "" then fits the String's own small buffer, so nothing is taken back.
static inline void stringRelease(String &s) {
  s = (const char *)nullptr;
  s = "";
}

// Sends a relayed run's held result once etmCharHeldUntilMs has passed, or at once with `force` (a new run is starting).
// Called from loop() beside processETMChar().
void sendHeldETMCharResult(bool force) {
    if (etmCharHeldFor == 0) return;
    if (!force && (long)(millis() - etmCharHeldUntilMs) < 0) return;
    const uint8_t to = etmCharHeldFor;
    etmCharHeldFor = 0;
    // Whole when it fits one reply (or the requester predates parts: the [ERROR] text past one reply, as before); else
    // held for the requester to page through (sendResultWholeOrHold takes the String), part 0 now.
    sendResultWholeOrHold(rparts::KIND_ETM, etmCharHeldResult, to, etmCharHeldParts);
    stringRelease(etmCharHeldResult);
    etmCharHeldParts  = false;
    if (debugMGMT) Serial.printf("[MGMT] ETM char results sent to WCB%d via relay\n", to);
}


// String getSerialLabel(int port);
// Write a string + `\r` to a given Stream
// Write one line (plus the trailing CR) to a serial port as a SINGLE bulk write.
//
// This used to loop `serialPort.write(completeString[i])` one byte at a time. Every byte was
// an independent write() call, which is the widest possible interleave window: any other
// task writing the same port could land its bytes BETWEEN two characters of this string.
// That is a real topology here, not a theoretical one — RawSerialForwardingTask,
// KyberLocalTask, KyberRemoteTask and PWMTask all do outputSerial.write(buffer, len) from
// their own FreeRTOS tasks, while this path runs on the loop task. A device parsing framed
// commands (e.g. the HCR’s <...> strings) then sees a spliced frame and acts on the wrong
// value, intermittently and with nothing wrong upstream to find.
//
// One bulk write closes that window on S1/S2: HardwareSerial::write(buf,len) goes through
// uartWriteBuf under the UART mutex (HAL locks are enabled in this core build), so the whole
// string lands atomically. It also drops the per-byte lock/unlock overhead.
//
// S3-S5 are WcbSoftSerial: write() sends on an RMT channel under a per-port mutex, so one bulk
// write is atomic there too (WCB_SoftSerial.cpp). The exception is a port that got no RMT channel
// and fell back to bit-banged EspSoftwareSerial, which takes no mutex — two tasks writing that
// port can still splice, and the fix there is to not share the port.
void writeSerialString(Stream &serialPort, const String &stringData) {
  String completeString = stringData + '\r';
  serialPort.write((const uint8_t *)completeString.c_str(), completeString.length());
}

Stream &getSerialStream(int port) {
  switch (port) {
    case 1: return Serial1;
    case 2: return Serial2;
    case 3: return Serial3;
    case 4: return Serial4;
    case 5: return Serial5;
    default: return Serial; // fallback
  }
}

// ── Soft-serial TX timing (S3-S5) ────────────────────────────────────────────
// EspSoftwareSerial bit-bangs TX in software and busy-waits each bit period against a
// running anchor (writePeriod/preciseDelay). Its default is m_intTxEnabled = true, which
// means it NEVER takes a critical section — so an interrupt landing mid-byte pushes the
// accumulator behind, the remaining bits compress, and the receiver mis-frames. On this
// board the interrupt is the ESP-NOW radio, and the symptom is a command cut short in
// flight: an H-CR fed "<CA1021>" plays 0001/0010, i.e. a PREFIX of what was sent, at up
// to a 45% failure rate under mesh load. Measured on a WCB1 by a user, not theoretical.
//
// enableIntTx(false) makes the library wrap each byte in taskENTER_CRITICAL instead.
// The window is ONE BYTE, not one line: lazyDelay() explicitly restores interrupts at
// every stop bit ("to avoid other tasks piling up" — SoftwareSerial.cpp:265-283), so the
// worst case is ~0.94 ms at 9600. It costs no throughput — the bit-bang takes its time
// from the baud rate either way, and today a preempted byte takes LONGER than nominal.
//
// WHY THIS IS GATED. The library’s interrupt mux is STATIC — one spinlock shared by S3,
// S4 and S5 — and a port with intTx still enabled never touches it. So this is only safe
// on a port that no CORE 0 task ever writes; otherwise core 0 would spin on the mux (and
// sit interrupt-disabled) inside the WiFi task. Core-0 writers on this board are PWMTask
// (pinned to core 0) and espNowReceiveCallback itself, which writes raw mesh data straight
// to a Maestro port, the Kyber port, and raw-serial-mapping targets. Exclude all of those.
//
// A raw-serial mapping on a REMOTE board can target a port this board believes is idle, and that
// is not locally knowable — so espNowReceiveCallback writes no soft port at all: meshSerialWrite()
// (after applyLiveBaud) queues every S3-S5 chunk for MeshSerialOutTask, on core 1. A core-0 writer
// is not merely delayed by the mux: lazyDelay() re-anchors the bit clock BEFORE disableInterrupts()
// waits for it (SoftwareSerial.cpp:265-292), so the waiting port's next start bit comes out short by
// the wait and the receiver mis-frames — on BOTH ports, the loop task's as well. Measured on the HIL
// bench (input.softserial_core0_contention): 0 of 10 raw blocks to S3 arrived exact, and the ;S4
// lines written alongside them corrupted too.
//
// So the exclusions below no longer guard against a core-0 writer — there is none left, PWMTask
// writes no serial port — they keep the interrupt blackout off the ports carrying continuous device
// traffic. Every soft-serial writer that remains (loop, serialCommandTask, the Kyber tasks,
// RawSerialForwardingTask, MeshSerialOutTask) is on core 1, where taskENTER_CRITICAL cannot spin:
// holding the mux disables that core's interrupts, so no other task on it can run meanwhile.
static bool softSerialLoopTaskOnly(int port) {
  if (port < 3 || port > 5) return false;                 // S1/S2 are real UARTs — N/A
  if (isSerialPortUsedForPWMInput(port) ||
      isSerialPortPWMOutput(port))        return false;   // PWMTask is pinned to core 0
  if (kyberLocalPort == port)             return false;   // RX callback echoes Kyber here
  if (isSerialPortRawMapped(port))        return false;   // raw-mapping traffic
  for (int i = 0; i < MAX_MAESTROS_PER_WCB; i++)          // RX callback forwards Maestro here
    if (maestroConfigs[i].configured && maestroConfigs[i].remoteWCB == 0 &&
        maestroConfigs[i].serialPort == port) return false;
  return true;
}

// Apply the above to one soft port. Call after EVERY begin() — begin() constructs fresh
// state, so the setting does not survive a re-begin (which applyLiveBaud does per baud change).
static void applySoftSerialIntTx(int port) {
  // Receive side, reported first (tracker #78): on the classic ESP32 the vendored EspSoftwareSerial receives on a
  // level interrupt whose polarity its ISR flips (erratum GPIO-3.14 loses EDGE interrupts on GPIO0-31); the S3, and
  // any port above ~74880 baud, stays edge-triggered. HIL input.softserial_tx_rmt pins these strings.
  if (debugEnabled && port >= 3 && port <= 5) {
    WcbSoftSerial &ss = (port == 3) ? Serial3 : (port == 4) ? Serial4 : Serial5;
    Serial.printf("[SOFTSERIAL] S%d RX: %s\n", port,
                  !ss.isListening()      ? "off"
                  : ss.rxLevelTriggered() ? "level-triggered GPIO interrupt (ESP32 erratum GPIO-3.14)"
                                          : "edge-triggered GPIO interrupt");
  }
  // RMT-driven TX (the normal case, WCB_SoftSerial.h) never masks an interrupt, so there is
  // nothing to protect - and nothing here may turn masking on for it. Only a port that fell back
  // to the bit-banged library TX (no free RMT channel) still needs the decision below.
  const bool rmt = (port == 3) ? Serial3.rmtTx() : (port == 4) ? Serial4.rmtTx()
                 : (port == 5) ? Serial5.rmtTx() : false;
  if (rmt) {
    if (debugEnabled) Serial.printf("[SOFTSERIAL] S%d TX: RMT (hardware-timed)\n", port);
    return;
  }
  const bool loopOnly = softSerialLoopTaskOnly(port);
  switch (port) {
    case 3: Serial3.enableIntTx(!loopOnly); break;
    case 4: Serial4.enableIntTx(!loopOnly); break;
    case 5: Serial5.enableIntTx(!loopOnly); break;
    default: return;
  }
  if (debugEnabled)
    Serial.printf("[SOFTSERIAL] S%d bit-bang TX: %s\n", port,
                  loopOnly ? "interrupt-protected (loop-task only)"
                           : "unprotected (a core-0 task can write this port)");
}

// Apply a new baud rate to a LIVE serial port without requiring a reboot.
//   S1/S2 (hardware UART): updateBaudRate() just reprograms the clock divisor.
//   S3-S5 (EspSoftwareSerial): the software UART must be torn down and
//   re-begun with the SAME signature setup() uses, otherwise the change only
//   takes effect on the next boot. PWM-reserved ports are skipped (mirrors
//   the guards in setup()). Called from updateBaudRate() in WCB_Storage.cpp.
// Set to the port number while that port is being torn down and re-begun below. Every task that
// drains a serial port checks this and skips the port for the duration.
//
// Without it, SoftwareSerial::end() frees the RX buffer while serialCommandTask (5 ms poll),
// RawSerialForwardingTask or a Kyber bridge task (KyberLocalTask / KyberRemoteTask, 1 ms) is inside
// available()/read() on the same object — a read against a freed buffer. This is reachable from an
// ordinary ?BAUD,Sx change and from any config push that alters a baud rate; it needs no raw mapping.
// The Kyber drains did not check it until tracker #105: KyberRemoteTask read S3's freed queue while
// ?BAUD re-began it (a LoadProhibited panic in rxBits, HIL maestro.get_off_s1_ports).
volatile int serialReconfigPort = 0;

// A soft port's new rate. The receiver is stopped, not ended: end() frees its two queues (~3.9 KB) and begin() then
// allocated them again, and with the access point up and a WebSocket client taking output the heap may not have
// 3.9 KB in one piece at that moment - a throwing operator new abort()ed the board (HIL ws.drop_reports, run
// 20261014-021636: ?BAUD,S3,600 with a client on W1's access point). UARTBase::beginRx keeps queues of the same size
// (the EspSoftwareSerial patch), so a baud change allocates nothing; a receiver that still cannot start says so.
static void rebaudSoftPort(WcbSoftSerial &s, int port, uint32_t baud, int8_t rxPin, int8_t txPin) {
  s.enableRx(false);
  s.begin(baud, SWSERIAL_8N1, rxPin, txPin, false, 95);
  applySoftSerialIntTx(port);
  if (!s.isListening())
    Serial.printf("[SOFTSERIAL] S%d: not enough memory to start its receiver at %lu baud - S%d receives nothing "
                  "until ?BAUD,S%d is sent again\n", port, (unsigned long)baud, port, port);
}

void applyLiveBaud(int port, uint32_t baud) {
  serialReconfigPort = port;
  // Give any task already inside a drain a chance to finish its pass before the teardown.
  // serialCommandTask polls every 5 ms and RawSerialForwardingTask every 2 ms.
  vTaskDelay(pdMS_TO_TICKS(12));
  switch (port) {
    // Drain queued TX first (;S no longer flushes), so a ";S2...^?BAUD,S2,..." chain's bytes go out at the old rate.
    case 1: Serial1.flush(); Serial1.updateBaudRate(baud); break;
    case 2: Serial2.flush(); Serial2.updateBaudRate(baud); break;
    case 3:
      if (!isSerialPortUsedForPWMInput(3) && !isSerialPortPWMOutput(3)) {
        rebaudSoftPort(Serial3, 3, baud, SERIAL3_RX_PIN, SERIAL3_TX_PIN);
      }
      break;
    case 4:
      if (!isSerialPortUsedForPWMInput(4) && !isSerialPortPWMOutput(4)) {
        rebaudSoftPort(Serial4, 4, baud, SERIAL4_RX_PIN, SERIAL4_TX_PIN);
      }
      break;
    case 5:
      if (!isSerialPortUsedForPWMInput(5) && !isSerialPortPWMOutput(5)) {
        rebaudSoftPort(Serial5, 5, baud, SERIAL5_RX_PIN, SERIAL5_TX_PIN);
      }
      break;
  }
  serialReconfigPort = 0;
}

// ── Mesh bytes for a local port (espNowReceiveCallback, WiFi task) ──────────────────────────
// The callback writes Maestro and Kyber passthrough and raw-serial-mapping chunks to local ports.
// S1/S2 it writes in place. S3-S5 it never writes: a bit-banged byte takes ~1 ms and the library
// holds the shared TX mux for nearly all of it (lazyDelay frees it only for the stop bit, and
// optimistic_yield is a no-op on ESP32), so a core-0 write either stalls the WiFi task for a whole
// chunk (~200 ms at 9600) or collides with core 1's soft-serial writes and mis-frames both ports
// (see softSerialLoopTaskOnly). Those chunks are queued here for MeshSerialOutTask instead.
constexpr size_t MESH_SERIAL_OUT_SLOTS = 16;
constexpr size_t MESH_SERIAL_OUT_MAX   = 196;   // the largest callback chunk (targeted Kyber)
struct MeshSerialOutSlot {
  uint8_t port;
  uint8_t len;
  uint8_t data[MESH_SERIAL_OUT_MAX];
};
QueueHandle_t meshSerialOutQueue = nullptr;
volatile uint32_t meshSerialOutDrops = 0;   // written only by the WiFi task, the queue's one producer

static void meshSerialWrite(int port, const uint8_t *data, size_t len) {
  if (port < 3 || port > 5 || !meshSerialOutQueue) {   // a hardware UART, or the queue never came up
    getSerialStream(port).write(data, len);
    return;
  }
  if (len == 0 || len > MESH_SERIAL_OUT_MAX) return;   // callers bound their chunks below this
  MeshSerialOutSlot slot;
  slot.port = (uint8_t)port;
  slot.len  = (uint8_t)len;
  memcpy(slot.data, data, len);
  // Non-blocking: a full queue drops the chunk rather than block the WiFi task, which services no
  // incoming frame while blocked. The drop is counted and MeshSerialOutTask reports it.
  if (xQueueSend(meshSerialOutQueue, &slot, 0) != pdTRUE)
    meshSerialOutDrops = meshSerialOutDrops + 1;
}

// Core 1, beside the Kyber and raw-forwarding tasks: bit-bangs what the callback queued. Not done
// in loop(), because a 196-byte chunk holds the port for ~200 ms and loop() paces ETM retries, the
// command queue and the device polls.
void MeshSerialOutTask(void *parameter) {
  uint32_t reportedDrops = 0;
  for (;;) {
    MeshSerialOutSlot slot;
    if (xQueuePeek(meshSerialOutQueue, &slot, portMAX_DELAY) != pdTRUE) continue;
    if (serialReconfigPort == slot.port) {        // being torn down and re-begun: hold the chunk
      vTaskDelay(pdMS_TO_TICKS(5));
      continue;
    }
    xQueueReceive(meshSerialOutQueue, &slot, 0);  // ours alone: this task is the only consumer
    getSerialStream(slot.port).write(slot.data, slot.len);
    const uint32_t drops = meshSerialOutDrops;
    if (drops != reportedDrops) {
      Serial.printf("[SOFTSERIAL] mesh-to-port queue full: dropped %lu chunk(s), %lu in total\n",
                    (unsigned long)(drops - reportedDrops), (unsigned long)drops);
      reportedDrops = drops;
    }
  }
}

// Enqueue commands for asynchronous processing
// originEspnow / originSeqBody: pass 0 or 1 to state this command's origin EXPLICITLY; leave at
// the -1 default to fall back to the globals.
//
// The globals are unsynchronised shared mutable state written by three tasks across two cores —
// the WiFi receive callback (Core 0), serialCommandTask and the loop task (Core 1) — so a write
// from one can land between another task setting them and this snapshot reading them, staging the
// wrong origin for a command. Callers that already know the answer should say so rather than
// routing it through a global that a concurrent packet can clobber.
// Set in setup(): enqueueCommand lets this task, and only this one, wait for queue room.
static TaskHandle_t serialCommandTaskHandle = nullptr;

void enqueueCommand(const String &cmd, int sourceID, int originEspnow, int originSeqBody) {
  enqueueCommand(cmd.c_str(), cmd.length(), sourceID, originEspnow, originSeqBody);
}

// The same from characters, so a caller holding the command inside a longer line (a ?SEQ,SAVE token in a chain) does
// not copy it first: the queue item is the one copy.
void enqueueCommand(const char *cmd, size_t cmdLen, int sourceID, int originEspnow, int originSeqBody) {
  if (!commandQueue) return;

  CommandQueueItem item;
  item.sourceID = sourceID;
  // Explicit origin wins; otherwise snapshot the global NOW (at enqueue), while it still reflects
  // the source that produced this command. Restored just before dispatch so forwarding decisions
  // are per-command instead of riding the global.
  item.espnowOrigin = (originEspnow >= 0) ? (originEspnow != 0) : lastReceivedViaESPNOW;
  // Same idea for the sequence-body flag, so a nested recall's mesh-fanout suppression
  // survives the async queue (see recallStoredCommand / inSequenceBody).
  item.sequenceBody = (originSeqBody >= 0) ? (originSeqBody != 0) : inSequenceBody;

  // Lineage (recallStoredCommand's cycle guard). Only the loop task expands sequences, so a command enqueued by
  // serialCommandTask or the WiFi callback is top-level by construction - never read seqCurPath there. A caller
  // stating originSeqBody=0 is top-level too.
  const uint8_t depth = (originSeqBody != 0 && seqOnLoopTask()) ? seqCurPath.depth : 0;
  const size_t pathBytes = (size_t)depth * sizeof(uint32_t);

  // One allocation: the lineage hashes, then the command (including null terminator). A top-level command
  // (depth 0) costs exactly what it did before.
  const size_t length = cmdLen + 1;
  char *block = (char *)malloc(pathBytes + length);
  if (!block) {
    Serial.println("Out of memory while enqueuing command!");
    return;
  }
  if (pathBytes) memcpy(block, seqCurPath.key, pathBytes);
  item.seqDepth = depth;
  item.seqRepeat = depth && seqCurPath.fromRepeat;
  item.cmd = block + pathBytes;

  memcpy(item.cmd, cmd, cmdLen);
  item.cmd[cmdLen] = '\0';

  // Attempt to enqueue. Only the serial reader may wait for room: it is its own task, and a pasted ?backup of more
  // than 200 tokens lost everything past the queue's capacity, one "queue is full" line per token (WCB coverage
  // re-scan #24). The loop task drains this queue, so it never waits on it, and the WiFi task never blocks (rule 11).
  const bool serialReader = serialCommandTaskHandle && xTaskGetCurrentTaskHandle() == serialCommandTaskHandle;
  const TickType_t wait = serialReader ? pdMS_TO_TICKS(2000) : 0;
  const int32_t held = (int32_t)heap_caps_get_allocated_size(block);
  // The serial reader also waits while the queue holds COMMAND_QUEUE_SERIAL_BYTES of heap (WCB_Storage.h) - unless it
  // is empty, so a single command longer than that still goes in.
  if (serialReader && commandQueueBytes > 0 && commandQueueBytes + held > COMMAND_QUEUE_SERIAL_BYTES) {
    serialQueueWaits++;
    const uint32_t start = millis();
    while (commandQueueBytes > 0 && commandQueueBytes + held > COMMAND_QUEUE_SERIAL_BYTES &&
           millis() - start < COMMAND_QUEUE_SERIAL_WAIT_MS)
      vTaskDelay(pdMS_TO_TICKS(5));
    if (commandQueueBytes > 0 && commandQueueBytes + held > COMMAND_QUEUE_SERIAL_BYTES) {
      Serial.println("Command queue is full! Discarding command.");
      free(block);
      return;
    }
  }
  __atomic_add_fetch(&commandQueueBytes, held, __ATOMIC_RELAXED);
  if (xQueueSend(commandQueue, &item, wait) != pdTRUE) {
    // If queue is full, free memory - the block, not item.cmd (it points past the lineage)
    __atomic_sub_fetch(&commandQueueBytes, held, __ATOMIC_RELAXED);
    Serial.println("Command queue is full! Discarding command.");
    free(block);
  }
}

// recallCommandSlot's nested-expansion reserve check (WCB_Storage.h, SEQ_QUEUE_RESERVE).
unsigned commandQueueSpaces() { return commandQueue ? (unsigned)uxQueueSpacesAvailable(commandQueue) : 0; }


// Does `tok` at offset `at` begin with `func` followed by `verbUpper` (case-insensitive on the
// verb, EXACT on the func char)?
//
// The func char is NOT case-normalisable: ?FUNCCHAR accepts any printable non-space character
// except the command character (WCB.ino, the FUNCCHAR setter), so a lowercase letter such as
// 'x' is a legal identifier. The old tests uppercased the whole token and compared it against a
// RAW func char — so on a board whose identifier was a lowercase letter, "xSEQ,SAVE," never
// matched "XSEQ,SAVE," and the whole-token branches silently stopped firing, splitting a
// sequence value on every delimiter inside it. Compare the two halves separately.
static bool tokenHasVerb(const String &tok, int at, char func, const char *verbUpper) {
  if (at < 0 || at >= (int)tok.length()) return false;
  if (tok.charAt(at) != func) return false;
  const int n = (int)strlen(verbUpper);
  if (at + 1 + n > (int)tok.length()) return false;
  for (int k = 0; k < n; k++)
    if (toupper((unsigned char)tok.charAt(at + 1 + k)) != verbUpper[k]) return false;
  return true;
}

// True when this chain carries a token whose VALUE may itself contain the delimiter and a ';t' -
// ?SEQ,SAVE, ?CS and ?MGMT,. Those values are closed only by delimiter+funcChar, which
// parseCommandsNoChecksum understands and parseCommandGroups does not, so such a chain must never
// reach the timer splitter. The test this replaced looked at the FIRST CHARACTER of the whole
// line, so a chain merely STARTING with something else still went to the naive walker and had its
// stored value cut at the first ;t, with the tail executed as live commands.
bool chainCarriesValueVerb(const String &data) {
  const char func = LocalFunctionIdentifier;
  for (int i = 0; i <= (int)data.length(); ) {
    if (tokenHasVerb(data, i, func, "SEQ,SAVE,") ||
        tokenHasVerb(data, i, func, "CS")        ||
        tokenHasVerb(data, i, func, "MGMT,")) {
      return true;
    }
    const int nxt = data.indexOf(commandDelimiter, i);
    if (nxt < 0) break;
    i = nxt + 1;
  }
  return false;
}

// True when some delimited token is a timer token: <cmdChar>T or t at the token's start, then (after any spaces) a digit
// or a minus sign - ;T800, ;t300,<cmd>, and ;T-500, which the timer engine refuses whole (a negative delay, F6) and
// therefore must reach. With checksumBars, a checksum token (<funcChar>CHK / ?CHK) makes it false: a verified chain
// goes through the checksum gate, which the timer path skips. Walked in place: a config restore is a ?-first chain of a
// few KB and this runs for every line.
static bool chainTimerTokenScan(const String &data, bool checksumBars) {
  bool timed = false;
  const int n = data.length();
  for (int i = 0; i <= n; ) {
    int end = data.indexOf(commandDelimiter, i);
    if (end < 0) end = n;
    int k = i;
    while (k < end && data[k] == ' ') k++;
    if (end - k >= 3 && data[k] == CommandCharacter && (data[k + 1] == 'T' || data[k + 1] == 't')) {
      int v = k + 2;
      while (v < end && data[v] == ' ') v++;
      if (v < end && (isdigit((unsigned char)data[v]) || data[v] == '-')) timed = true;
    }
    if (checksumBars && end - k >= 4 && (data[k] == LocalFunctionIdentifier || data[k] == '?') &&
        toupper((unsigned char)data[k + 1]) == 'C' && toupper((unsigned char)data[k + 2]) == 'H' &&
        toupper((unsigned char)data[k + 3]) == 'K')
      return false;
    i = end + 1;
  }
  return timed;
}

// A chain starting with the function identifier: a timer token and no checksum token.
static bool funcFirstChainIsTimed(const String &data) { return chainTimerTokenScan(data, true); }

// Any other chain, and a recalled sequence body: a delimited token that IS a timer token. The test this replaced
// (isTimerCommand) matched ';t' or ';T' anywhere in the line, so a plain ;S1 whose payload held ';t' (';S1set;temp')
// went to the timer engine, and that replaced a timer chain already running, dropping its remaining groups (coverage
// re-scan 2026-10-12, timer.loose_semicolon_t_detect).
bool chainHasTimerToken(const String &data) { return chainTimerTokenScan(data, false); }

// Does this chain belong to the timer engine (parseCommandGroups) rather than the plain splitter, which has no ;T - a
// ;T there printed 'Invalid Serial Command' and the rest of the chain ran at once? Every path that takes a chain asks
// this one question: the console and WebSocket reader, both ESP-NOW receive paths and the FRAG reassembly. A chain
// carrying a value verb (?SEQ,SAVE / ?CS / ?MGMT) never does - a ;T in a value is stored, not run. Any other chain
// needs a real timer token: a ;-first one a delimited ;T<digit> token (until 2026-10-12 ';t' anywhere in the line was
// enough, chainHasTimerToken), and one starting with the function identifier no checksum as well; that one used to be
// refused outright, so ?VERSION^;S1a^;T800^;S1b ran both writes together (WCB coverage re-scan #10), as did a
// multi-chunk FRAG or fragmented client unicast, which skipped the gate altogether.
bool isTimerChain(const String &data) {
  if (chainCarriesValueVerb(data)) return false;
  if (data.length() == 0 || data[0] != LocalFunctionIdentifier) return chainHasTimerToken(data);
  return funcFirstChainIsTimed(data);
}

// If tok is "<curFunc>FUNCCHAR,<c>", return <c> — the character every LATER token in this
// chain will carry. printBackupConfig flips mid-chain on purpose (WCB.ino, defaultFunc), and
// the flip has to be mirrored by the splitter or the whole-token branches stop matching.
static char chainFuncCharAfter(const String &tok, char curFunc) {
  static const char kVerb[] = "FUNCCHAR,";
  if (!tokenHasVerb(tok, 0, curFunc, kVerb)) return curFunc;
  String rest = tok.substring(1 + sizeof(kVerb) - 1); rest.trim();
  return rest.length() == 1 ? rest.charAt(0) : curFunc;
}

// Everything AFTER the checksum gate. Split out so the verified-chain path can hand off
// WITHOUT recursing into parseCommandsAndEnqueue: the recursion re-entered the ?CHK branch,
// so a chain whose payload legitimately contains an earlier "^?CHK" (a legacy sequence value
// recovered by migrateOldStoredCommands, or one stored while ?DELIM was non-default) failed
// the second verification and aborted the whole restore. It also dropped originEspnow /
// originSeqBody, silently reverting every checksummed chain to the racy global snapshot.
// Not static: the legacy ?C checksum branch in processSerialCommandHelper hands off to it too.
void parseCommandsNoChecksum(const String &data, int sourceID, int originEspnow, int originSeqBody);

void parseCommandsAndEnqueue(const String &data, int sourceID, int originEspnow, int originSeqBody) {
  // Check if this is a restore with checksum
  int firstDelim = data.indexOf(commandDelimiter);
  if (firstDelim != -1) {
    // Look for the ?CHK command in the chain. Use lastIndexOf: the real checksum
    // is the FINAL token, and a stored sequence value can legitimately contain an
    // earlier "^?CHK" — matching the first occurrence truncated the chain and
    // aborted the whole restore.
    // Match the LIVE function identifier, not a hard-coded '?'. printBackupConfig emits the
    // live chain's checksum as <funcChar>CHK (:2802-ish), so on a board with a custom FUNCCHAR
    // the token never matched and the integrity check was silently skipped — a corrupted restore
    // applied without complaint. '?' is still accepted so a factory-reset chain (which always
    // uses '?') verifies on a board that has since changed its funcChar.
    const String lfiChk = String(commandDelimiter) + String(LocalFunctionIdentifier);
    int chkPos = data.lastIndexOf(lfiChk + "CHK");
    if (chkPos == -1) chkPos = data.lastIndexOf(lfiChk + "chk");
    if (chkPos == -1) chkPos = data.lastIndexOf(String(commandDelimiter) + "?CHK");
    if (chkPos == -1) chkPos = data.lastIndexOf(String(commandDelimiter) + "?chk");
    
    if (chkPos != -1) {
      // Extract checksum command
      int chkStart = chkPos + 1; // Skip the delimiter
      int chkEnd = data.indexOf(commandDelimiter, chkStart);
      if (chkEnd == -1) chkEnd = data.length();
      
      String checksumCmd = data.substring(chkStart, chkEnd);
      String providedChecksum = checksumCmd.substring(4); // Skip "?CHK"
      providedChecksum.toUpperCase();
      providedChecksum.trim();
      // LEGACY COMPAT: backups written by firmware <= 6.0.x used String(crc,HEX),
      // which strips leading zeros (~1 in 16 backups are shorter than 8 chars).
      // Left-pad to 8 so those backups still verify against the %08X form below.
      while (providedChecksum.length() < 8) providedChecksum = "0" + providedChecksum;

      // Get data without checksum for verification.
      // Format as zero-padded 8 hex chars (%08X) — must match printBackupConfig's
      // writer (WCB.ino:~4707) and the legacy verifier at WCB.ino:5121.
      // The old String(x,HEX) form stripped leading zeros, so any CRC with a
      // leading zero nibble failed verification.
      String dataWithoutChecksum = data.substring(0, chkPos);
      uint32_t calculatedChecksum = calculateCRC32(dataWithoutChecksum);
      char calcCrcBuf[9];
      snprintf(calcCrcBuf, sizeof(calcCrcBuf), "%08X", calculatedChecksum);
      String calculatedChecksumStr = String(calcCrcBuf);
      
      if (providedChecksum.equals(calculatedChecksumStr)) {
        Serial.println("✓ Command checksum VERIFIED - Configuration is intact");
        Serial.println("  Provided:   " + providedChecksum);
        Serial.println("  Calculated: " + calculatedChecksumStr);
        // Hand off to the worker, NOT back into this function: re-entering the ?CHK branch
        // would abort a chain whose payload legitimately contains an earlier "^?CHK".
        // Origin flags must be carried through too, or the chain reverts to the racy global.
        parseCommandsNoChecksum(dataWithoutChecksum, sourceID, originEspnow, originSeqBody);
        return;
      } else {
        Serial.println("✗ Command checksum FAILED - Configuration may be corrupted!");
        Serial.println("  Provided:   " + providedChecksum);
        Serial.println("  Calculated: " + calculatedChecksumStr);
        Serial.println("  Aborting restore to prevent corruption.");
        return;
      }
    }
  }
  
  // No checksum token in this chain — parse it as-is.
  parseCommandsNoChecksum(data, sourceID, originEspnow, originSeqBody);
}

void parseCommandsNoChecksum(const String &data, int sourceID, int originEspnow, int originSeqBody) {
  // Normal parsing with special handling for ?CS commands.
  //
  // IF gating (chain-local, resolved at invoke time): when a standalone
  // "IF,<cond>" token evaluates false, the NEXT actionable token in THIS
  // chain is consumed instead of enqueued. State lives on the stack — it
  // cannot race across sources, queue drains, or timer groups the way the
  // old global flag did. Note: IF tokens inside a ?SEQ,SAVE value never
  // reach this logic (the SEQ,SAVE branch swallows its whole value), so
  // stored sequences keep their IFs verbatim and evaluate them at recall.
  bool ifSkipping = false;
  // Chain-local function identifier, for the same reason ifSkipping is chain-local.
  // printBackupConfig’s factory-reset chain deliberately flips the func char partway
  // through (?FUNCCHAR,<new>), so every token AFTER that point carries the NEW char while
  // the receiving board is still on its own. Matching the three whole-token branches below
  // against the board’s live LocalFunctionIdentifier therefore missed them: a ?SEQ,SAVE was
  // split on every "^" inside its value and its tail commands were enqueued as separate
  // (garbage) commands. Track the emitter’s flip instead. Costs nothing on the common path,
  // where curFunc never changes.
  char curFunc = LocalFunctionIdentifier;
  int startIdx = 0;
  while (startIdx < data.length()) {
    // Check if we're at the start of a ?CS command
    // tokenHasVerb rather than a substring+startsWith: this ran once per token, and each call
    // copied the ENTIRE remaining chain (~2.9 KB on a config restore) just to test 3 characters —
    // O(n²) String churn on the restore path. It also only matched "CS"/"cs", not "Cs"/"cS".
    bool isCSCommand = tokenHasVerb(data, startIdx, curFunc, "CS");
    
    if (isCSCommand) {
      // The value ends at delimiter+funcChar - the SAME boundary ?SEQ,SAVE uses below, and the
      // one printBackupConfig and the Wizard's parser both assume. Ending it only at '^?CS'
      // meant a value containing '^?' (e.g. "?CSkey,a^?VERSION") was stored WHOLE here but cut
      // at '^?' on the backup/restore path, so the same input round-tripped to different bytes.
      int nextCSPos = data.indexOf(String(commandDelimiter) + String(curFunc), startIdx + 1);
      
      // Extract the entire ?CS command including all its sub-commands
      int endPos = (nextCSPos == -1) ? data.length() : nextCSPos;
      String csCommand = data.substring(startIdx, endPos);
      csCommand.trim();
      
      if (!csCommand.isEmpty() && !csCommand.startsWith(commentDelimiter)) {
        if (!ifGateConsumeToken(csCommand, ifSkipping)) {
          enqueueCommand(csCommand, sourceID, originEspnow, originSeqBody);
        }
      }

      // Move past this command
      startIdx = endPos;
      if (startIdx < data.length() && data.charAt(startIdx) == commandDelimiter) {
        startIdx++; // skip the delimiter
      }
      continue;
    }
    
    // Special handling for ?SEQ,SAVE: the sequence VALUE uses the delimiter
    // internally to chain device commands (both broadcast "^word" and unicast
    // "^;portcmd" forms), so we must NOT split on bare "^" or "^;" within it.
    // The only real config-chain boundary after a ?SEQ,SAVE command is
    // delimiter+funcChar (e.g. "^?"), which begins the NEXT config-level command.
    // "^;" belongs to the sequence value itself — do NOT treat it as a boundary.
    {
      if (tokenHasVerb(data, startIdx, curFunc, "SEQ,SAVE,")) {
        // Only split at delimiter+funcChar (e.g. "^?") — the start of the next
        // config command.  "^;" inside the value is a unicast command prefix and
        // must be preserved as part of the stored sequence.
        String nextFuncBoundary = String(commandDelimiter) + String(curFunc);

        int nextFuncPos = data.indexOf(nextFuncBoundary, startIdx + 1);

        int endPos = (int)data.length();
        if (nextFuncPos != -1 && nextFuncPos < endPos) endPos = nextFuncPos;

        // The token as a slice of data, trimmed in place and queued from there: a copy of a long value here was one
        // more of the copies a classic board could not hold (handleSingleCommand's ?SEQ,SAVE path). A token under a
        // false IF is dropped as ifGateConsumeToken drops it, which takes its copy only then.
        int tokS = startIdx, tokE = endPos;
        while (tokS < tokE && isspace((unsigned char)data[tokS])) tokS++;
        while (tokE > tokS && isspace((unsigned char)data[tokE - 1])) tokE--;
        if (tokE > tokS && strncmp(data.c_str() + tokS, commentDelimiter.c_str(), commentDelimiter.length()) != 0) {
          if (ifSkipping) {
            const String tok = data.substring(tokS, tokE);
            ifGateConsumeToken(tok, ifSkipping);
          } else {
            enqueueCommand(data.c_str() + tokS, (size_t)(tokE - tokS), sourceID, originEspnow, originSeqBody);
          }
        }
        startIdx = endPos;
        if (startIdx < (int)data.length() && data.charAt(startIdx) == commandDelimiter) {
          startIdx++;
        }
        continue;
      }
    }

    // Special handling for ?MGMT,...: always the final command in the line and
    // must NOT be split on ^ (FRAG payloads contain ^ as config delimiters).
    {
      if (tokenHasVerb(data, startIdx, curFunc, "MGMT,")) {
        String mgmtCmd = data.substring(startIdx);
        mgmtCmd.trim();
        if (!mgmtCmd.isEmpty() && !mgmtCmd.startsWith(commentDelimiter)) {
          if (!ifGateConsumeToken(mgmtCmd, ifSkipping)) {
            enqueueCommand(mgmtCmd, sourceID, originEspnow, originSeqBody);
          }
        }
        break;  // ?MGMT,... is always the final command in a serial line
      }
    }

    // Normal command processing (not ?CS, ?SEQ,SAVE, or ?MGMT,...)
    int delimPos = data.indexOf(commandDelimiter, startIdx);
    {
      String singleCmd = (delimPos == -1) ? data.substring(startIdx)
                                          : data.substring(startIdx, delimPos);
      singleCmd.trim();
      if (!singleCmd.isEmpty()) {
        if (singleCmd.startsWith(commentDelimiter)) {
          Serial.printf("Ignored chain command: %s\n", singleCmd.c_str());
        } else if (ifGateConsumeToken(singleCmd, ifSkipping)) {
          // Consumed by the IF gate (the IF itself, a gated command, or a
          // pure ;t delay belonging to a gated command). Shared semantics
          // live in ifGateConsumeToken — see WCB_Variables.cpp.
        } else {
          enqueueCommand(singleCmd, sourceID, originEspnow, originSeqBody);
        }
        // Mirror an in-chain func-char change for the REST of this walk. Placed after the
        // gate so a FUNCCHAR skipped by a false IF does not shift the rest of the chain.
        if (!ifSkipping) curFunc = chainFuncCharAfter(singleCmd, curFunc);
      }
      if (delimPos == -1) break;
      startIdx = delimPos + 1;
    }
  }
}

String getBoardHostname() {
  return "Wireless Communication Board " + String(WCB_Number) + " (W" + String(WCB_Number) + ")";
}

// Print all config info
void printConfigInfo() {
  String hostname = getBoardHostname();
  Serial.println("\n-------------------------------------------------------");
  Serial.printf("Configuration: %s\n", hostname.c_str());
  printHWversion();
  Serial.printf("Software Version: %s\n", SoftwareVersion.c_str());
  Serial.printf("Number of WCBs in the system: %d\n", Default_WCB_Quantity);

  // ---- Serial Settings ----
  Serial.println("-------------------------------------------------------");
  // The RAM tables, not a fresh read of NVS: every setter keeps them current, so a reload changed nothing - except
  // after a write NVS refused (full), when it swapped the rate the port runs at for the saved one (re-scan #20).
  printBaudRates();

  // Broadcast blocking & monitoring
  Serial.println("  Broadcast Blocking:");
  bool anyBlocking = false;
  for (int i = 0; i < 5; i++) {
    if (blockBroadcastFrom[i]) {
      Serial.printf("    Serial%d input blocked", i + 1);
      if (serialPortLabels[i].length() > 0) Serial.printf(" (%s)", serialPortLabels[i].c_str());
      Serial.println();
      anyBlocking = true;
    }
  }
  if (!anyBlocking) Serial.println("    None");

  Serial.println("  Serial Monitoring:");
  bool anyMonitoring = false;
  for (int i = 0; i < 5; i++) {
    if (serialMonitorEnabled[i]) {
      Serial.printf("    Serial%d enabled", i + 1);
      if (serialPortLabels[i].length() > 0) Serial.printf(" (%s)", serialPortLabels[i].c_str());
      Serial.println();
      anyMonitoring = true;
    }
  }
  if (!anyMonitoring) Serial.println("    None");
  if (anyMonitoring) {
    Serial.printf("    Mirror to USB: %s\n",   mirrorToUSB   ? "Yes" : "No");
    Serial.printf("    Mirror to Kyber: %s\n", mirrorToKyber ? "Yes" : "No");
  }

  // ---- ESP-NOW Settings ----
  Serial.println("------ESP_NOW Settings---------------------------------");
  Serial.printf("Password: %s\n", espnowPassword);
  uint8_t baseMac[6];
  esp_wifi_get_mac(WIFI_IF_STA, baseMac);
  Serial.printf("This board MAC: %02X:%02X:%02X:%02X:%02X:%02X\n",
                baseMac[0], baseMac[1], baseMac[2], baseMac[3], baseMac[4], baseMac[5]);
  Serial.printf("Broadcast MAC:  %02X:%02X:%02X:%02X:%02X:%02X\n",
                broadcastMACAddress[0][0], broadcastMACAddress[0][1], broadcastMACAddress[0][2],
                broadcastMACAddress[0][3], broadcastMACAddress[0][4], broadcastMACAddress[0][5]);
  Serial.println("Peers:");
  for (int i = 0; i < MAX_WCB_COUNT; i++) {
    if (!wcbPeerActive[i] && (i + 1) != WCB_Number) continue;  // members + self
    unsigned long secsAgo = 0;
    if (i + 1 == WCB_Number) {
      Serial.printf("  WCB%d: %02X:%02X:%02X:%02X:%02X:%02X  (this board)\n",
                    i + 1,
                    WCBMacAddresses[i][0], WCBMacAddresses[i][1], WCBMacAddresses[i][2],
                    WCBMacAddresses[i][3], WCBMacAddresses[i][4], WCBMacAddresses[i][5]);
    } else if (etmEnabled && boardPresence(i, &secsAgo)) {   // locked snapshot (#80)
      secsAgo /= 1000UL;
      Serial.printf("  WCB%d: %02X:%02X:%02X:%02X:%02X:%02X  Online (last seen %lus ago)\n",
                    i + 1,
                    WCBMacAddresses[i][0], WCBMacAddresses[i][1], WCBMacAddresses[i][2],
                    WCBMacAddresses[i][3], WCBMacAddresses[i][4], WCBMacAddresses[i][5],
                    secsAgo);
    } else {
      Serial.printf("  WCB%d: %02X:%02X:%02X:%02X:%02X:%02X  %s\n",
                    i + 1,
                    WCBMacAddresses[i][0], WCBMacAddresses[i][1], WCBMacAddresses[i][2],
                    WCBMacAddresses[i][3], WCBMacAddresses[i][4], WCBMacAddresses[i][5],
                    etmEnabled ? "Not yet seen" : "");
    }
  }
  if (specialPeerEnabled) {
    int spIdx = WCB_SPECIAL_PEER_ID - 1;
    unsigned long ago;
    bool on = boardPresence(spIdx, &ago);   // locked snapshot (#80)
    ago /= 1000UL;
    Serial.printf("  WCB%d (controller): %02X:%02X:%02X:%02X:%02X:%02X  %s\n",
                  WCB_SPECIAL_PEER_ID,
                  WCBMacAddresses[spIdx][0], WCBMacAddresses[spIdx][1], WCBMacAddresses[spIdx][2],
                  WCBMacAddresses[spIdx][3], WCBMacAddresses[spIdx][4], WCBMacAddresses[spIdx][5],
                  on ? ("Online (last seen " + String(ago) + "s ago)").c_str() : "Not yet seen");
  }

  // ---- Mappings ----
  Serial.println("----- Mappings -----------------------------------------");
  Serial.println("Serial Mappings");
  listSerialMonitorMappings();
  listPWMMappings();

  // ---- Command Settings ----
  Serial.println("------ Command Settings --------------------------------");
  Serial.printf("Delimiter Character:      %c\n", commandDelimiter);
  Serial.printf("Local Function Identifier: %c\n", LocalFunctionIdentifier);
  Serial.printf("Command Character:         %c\n", CommandCharacter);
  if (specialPeerEnabled) Serial.printf("Controller Peer:          ENABLED (ID %d)\n", WCB_SPECIAL_PEER_ID);

  // Stored sequences
  Serial.println("Stored Sequences:");
  {
    int n = 0;
    const int rc = seqStoreForEach([&n](const char *key, const String &value) {
      n++;
      if (value.length()) Serial.printf("  %s = %s\n", key, value.c_str());
      else                Serial.printf("  %s = (its value could not be read)\n", key);
      return true;
    });
    if (rc != SEQ_OK) Serial.printf("  (the sequence store could not be read: %s)\n", seqStoreError(rc));
    else if (n == 0)  Serial.println("  None");
  }

  // ---- ETM Settings ----
  Serial.println("------ ETM Settings ------------------------------------");
  Serial.printf("ETM:                  %s\n", etmEnabled ? "ENABLED" : "Disabled");
  Serial.printf("Checksum:             %s\n", etmChecksumEnabled ? "ON" : "OFF");
  if (etmEnabled) {
    Serial.printf("Heartbeat interval:   %d sec (+/- 1)\n", etmHeartbeatSec);
    Serial.printf("Boot heartbeat:       1-%d sec\n", etmBootHeartbeatSec);
    Serial.printf("Offline after:        %d missed heartbeats (%d sec max)\n",
                  etmMissedHeartbeats, (etmHeartbeatSec + 1) * etmMissedHeartbeats);
    Serial.printf("Retry timeout:        %d ms\n", etmTimeoutMs);
    Serial.printf("Char message count:   %d  delay: %d ms\n", etmCharMessageCount, etmCharDelayMs);
  }

  // ---- Kyber + Maestro ----
  printKyberSettings();

  Serial.println("-------------------------------------------------------");
}

void printESPNowStats() {
  Serial.print(buildStatsString());
}
//*******************************
/// ESP-NOW Functions
//*******************************
// Send an ESP-NOW message (unicast or broadcast)
void sendESPNowMessage(uint8_t target, const char *message, bool useETM) {
  if (!message || !*message) return;   // an out-of-memory String's c_str() is NULL (tracker #58)
  // Skip broadcast if last was from ESP-NOW (loop prevention)
  if (target == 0 && lastReceivedViaESPNOW) return;

  // Check if this is a PWM message (starts with ";P") - MUST BE FIRST
  bool isPWMMessage = (message[0] == ';' && (message[1] == 'P' || message[1] == 'p'));

  // ---- ETM SEND PATH ----
  if (etmEnabled && useETM && !isPWMMessage) {
    espnow_struct_message_etm etmMsg;
    memset(&etmMsg, 0, sizeof(etmMsg));

    strncpy(etmMsg.structPassword, espnowPassword, sizeof(etmMsg.structPassword) - 1);
    snprintf(etmMsg.structSenderID, sizeof(etmMsg.structSenderID), "%d", WCB_Number);
    if (target == 0) {
      snprintf(etmMsg.structTargetID, sizeof(etmMsg.structTargetID), "0");
    } else {
      snprintf(etmMsg.structTargetID, sizeof(etmMsg.structTargetID), "%d", target);
    }
    etmMsg.structCommandIncluded = 1;
    // Build command string, optionally appending CRC
    if (etmChecksumEnabled) {
        // Refuse rather than emit a frame whose CRC will be truncated off in transit. The
        // receiver would ACK it (etmSendAck fires before CRC verification) and then silently
        // discard it, so the caller would see a clean delivery for a command that never ran.
        // Failing here is loud, ungated, and — unlike the old behaviour — actually visible.
        if (strlen(message) > ETM_MAX_CMD_WITH_CRC) {
            Serial.printf("[ETM] Command %u chars exceeds the %d-char limit under ?ETM,CHKSM "
                          "— NOT SENT (the checksum would be truncated and the target would "
                          "ACK-then-discard it)\n",
                          (unsigned)strlen(message), ETM_MAX_CMD_WITH_CRC);
            return;
        }
        uint32_t crc = calculateCRC32(String(message));
        char withCRC[210];
        snprintf(withCRC, sizeof(withCRC), "%s|CRC%08X", message, crc);
        strncpy(etmMsg.structCommand, withCRC, sizeof(etmMsg.structCommand) - 1);
    } else {
        strncpy(etmMsg.structCommand, message, sizeof(etmMsg.structCommand) - 1);
    }
    etmMsg.structCommand[sizeof(etmMsg.structCommand) - 1] = '\0';
    etmMsg.structPacketType = PACKET_TYPE_COMMAND;
    etmMsg.structSequenceNumber = nextEtmSeq();

    // Best-effort JSON telemetry broadcasts (rc_hb / rc_ch etc.) are never ACKed,
    // so tracking them for retries just burns the retry budget and can evict
    // genuine ensured commands from the small pending table. Send, but don't track.
    bool bestEffortTelemetry = (target == 0 && message[0] == '{');
    if (!bestEffortTelemetry)
      etmAddToPendingTable(etmMsg.structSequenceNumber, message, target);

    uint8_t *mac = (target == 0) ? broadcastMACAddress[0] : WCBMacAddresses[target - 1];

    espnowCommandAttempts++;
    esp_err_t result = wcbEspNowSend(mac, (uint8_t *)&etmMsg, sizeof(etmMsg));
    if (result == ESP_OK) {
      espnowCommandSuccess++;
      espnowCommandDelivered++;
      if (debugETM) Serial.printf("[ETM] Sent seq %d: %s\n", etmMsg.structSequenceNumber, message);
    } else {
      espnowCommandFailed++;
      Serial.printf("[ETM] Send failed seq %d, error: %d\n", etmMsg.structSequenceNumber, result);
    }
    return;
  }
  // ---- END ETM SEND PATH ----

  // ---- NORMAL SEND PATH ----
  espnow_struct_message msg;
  memset(&msg, 0, sizeof(msg));

  strncpy(msg.structPassword, espnowPassword, sizeof(msg.structPassword) - 1);
  msg.structPassword[sizeof(msg.structPassword) - 1] = '\0';
  snprintf(msg.structSenderID, sizeof(msg.structSenderID), "%d", WCB_Number);
  if (target == 0) {
    snprintf(msg.structTargetID, sizeof(msg.structTargetID), "0");
  } else {
    snprintf(msg.structTargetID, sizeof(msg.structTargetID), "%d", target);
  }
  msg.structCommandIncluded = true;
  strncpy(msg.structCommand, message, sizeof(msg.structCommand) - 1);
  msg.structCommand[sizeof(msg.structCommand) - 1] = '\0';

  uint8_t *mac = (target == 0) ? broadcastMACAddress[0] : WCBMacAddresses[target - 1];

  if (isPWMMessage) {
    espnowPWMAttempts++;
  } else {
    espnowCommandAttempts++;
  }

  esp_err_t result = wcbEspNowSend(mac, (uint8_t *)&msg, sizeof(msg));
  if (result == ESP_OK) {
    if (isPWMMessage) {
      espnowPWMSuccess++;
    } else {
      espnowCommandSuccess++;
      if (debugEnabled) Serial.println("ESP-NOW message sent successfully!");
    }
  } else {
    if (isPWMMessage) {
      espnowPWMFailed++;
    } else {
      espnowCommandFailed++;
    }
    Serial.printf("ESP-NOW send failed! Error code: %d\n", result);
  }
}

// Send an ETM COMMAND frame to one peer WITHOUT registering it for ACK/retry.
//
// Why this exists: a reply built inside espNowReceiveCallback runs on the WiFi task, and
// sendESPNowMessage(..., true) would call etmAddToPendingTable() there — the pending table
// is loop-task-only (see the comment at its declaration; the shift-eviction racing loop()'s
// retry scan corrupts it). But sending the reply UNTRACKED as a plain 249-byte packet is not
// an option either: a peer running ETM only ingests the 252-byte ETM frame, and routes the
// short one to its raw hook, so the reply is silently never delivered.
//
// This is the same carve-out the ETM path already makes for best-effort JSON telemetry
// (bestEffortTelemetry above), applied to a unicast: correct wire format, no pending-table
// touch. The peer ACKs it and the ACK finds no pending slot, which is harmless. Kept as a
// dedicated helper rather than widening bestEffortTelemetry, so ordinary unicast senders
// keep their delivery guarantee.
//
// Callers must be idempotent-tolerant: nothing retries this, and the shared sequence counter
// is incremented off two tasks, so a rare collision can cost one frame to peer-side dedup.
// target 0 = broadcast (the ETM load generator); every receiver ACKs, and nothing here waits for it.
static void sendEtmCommandUntracked(uint8_t target, const char *message) {
  if (target > MAX_WCB_COUNT) return;
  espnow_struct_message_etm etmMsg;
  memset(&etmMsg, 0, sizeof(etmMsg));
  strncpy(etmMsg.structPassword, espnowPassword, sizeof(etmMsg.structPassword) - 1);
  snprintf(etmMsg.structSenderID, sizeof(etmMsg.structSenderID), "%d", WCB_Number);
  snprintf(etmMsg.structTargetID, sizeof(etmMsg.structTargetID), "%d", (int)target);
  etmMsg.structCommandIncluded = 1;
  if (etmChecksumEnabled) {
    // Same refusal as the tracked path — a truncated CRC would be ACKed then discarded.
    if (strlen(message) > ETM_MAX_CMD_WITH_CRC) return;
    uint32_t crc = calculateCRC32(String(message));
    char withCRC[210];
    snprintf(withCRC, sizeof(withCRC), "%s|CRC%08X", message, crc);
    strncpy(etmMsg.structCommand, withCRC, sizeof(etmMsg.structCommand) - 1);
  } else {
    strncpy(etmMsg.structCommand, message, sizeof(etmMsg.structCommand) - 1);
  }
  etmMsg.structCommand[sizeof(etmMsg.structCommand) - 1] = '\0';   // escaped: it was a raw NUL byte in the source
  etmMsg.structPacketType = PACKET_TYPE_COMMAND;
  etmMsg.structSequenceNumber = nextEtmSeq();
  espnowCommandAttempts++;
  uint8_t *mac = (target == 0) ? broadcastMACAddress[0] : WCBMacAddresses[target - 1];
  if (wcbEspNowSend(mac, (uint8_t *)&etmMsg, sizeof(etmMsg)) == ESP_OK) {
    espnowCommandSuccess++;
    espnowCommandDelivered++;
  } else {
    espnowCommandFailed++;
  }
}


void sendESPNowRaw(const uint8_t *data, size_t len) {
    size_t offset = 0;
    while (offset < len) {
        size_t chunkSize = len - offset;
        if (chunkSize > 180) chunkSize = 180; // Prevent overflow in structCommand

        // Prepare ESP-NOW message
        espnow_struct_message msg;
        memset(&msg, 0, sizeof(msg));

        strncpy(msg.structPassword, espnowPassword, sizeof(msg.structPassword) - 1);
        msg.structPassword[sizeof(msg.structPassword) - 1] = '\0';
        
        // Mark sender ID as this WCB number
        snprintf(msg.structSenderID, sizeof(msg.structSenderID), "%d", WCB_Number);
        
        // Set Target ID to WCB_TARGET_KYBER -> Means Kyber bridging data
        snprintf(msg.structTargetID, sizeof(msg.structTargetID), "%d", WCB_TARGET_KYBER);

        msg.structCommandIncluded = true;

        // **Store chunk length in first 2 bytes**
        msg.structCommand[0] = (uint8_t)(chunkSize & 0xFF);
        msg.structCommand[1] = (uint8_t)((chunkSize >> 8) & 0xFF);

        // Copy the chunk into structCommand
        memcpy(msg.structCommand + 2, data + offset, chunkSize);

        // Send via ESP-NOW broadcast
        uint8_t *mac = broadcastMACAddress[0];
        espnowRawAttempts++;

        esp_err_t result = wcbEspNowSend(mac, (uint8_t*)&msg, sizeof(msg));
        if (result == ESP_OK) {
            espnowRawSuccess++;
            if (debugEnabled) {
                // Serial.printf("Sent chunk of %d bytes via ESP-NOW\n", (int)chunkSize);
            }
        } else {
            espnowRawFailed++;
            Serial.printf("ESP-NOW send failed! Error code: %d\n", result);
        }
        offset += chunkSize;
    }
}
esp_err_t sendESPNowRawToSpecificWCB(const uint8_t *data, size_t len, uint8_t targetWCB) {
  size_t offset = 0;
  esp_err_t lastResult = ESP_OK;
  
  while (offset < len) {
    size_t chunkSize = len - offset;
    if (chunkSize > 180) chunkSize = 180;

    espnow_struct_message msg;
    memset(&msg, 0, sizeof(msg));

    strncpy(msg.structPassword, espnowPassword, sizeof(msg.structPassword) - 1);
    msg.structPassword[sizeof(msg.structPassword) - 1] = '\0';
    
    snprintf(msg.structSenderID, sizeof(msg.structSenderID), "%d", WCB_Number);
    snprintf(msg.structTargetID, sizeof(msg.structTargetID), "%d", targetWCB);

    msg.structCommandIncluded = true;

    // Store chunk length in first 2 bytes
    msg.structCommand[0] = (uint8_t)(chunkSize & 0xFF);
    msg.structCommand[1] = (uint8_t)((chunkSize >> 8) & 0xFF);

    // Copy chunk
    memcpy(msg.structCommand + 2, data + offset, chunkSize);

    // Send to specific WCB (not broadcast)
    uint8_t *mac = WCBMacAddresses[targetWCB - 1];

    lastResult = wcbEspNowSend(mac, (uint8_t*)&msg, sizeof(msg));
    
    offset += chunkSize;
  }
  
  return lastResult;
}

void sendESPNowRawToPort(const uint8_t *data, size_t len, uint8_t targetWCB, uint8_t targetPort) {
  size_t offset = 0;
  while (offset < len) {
    size_t chunkSize = len - offset;
    if (chunkSize > 180) chunkSize = 180;

    espnow_struct_message msg;
    memset(&msg, 0, sizeof(msg));

    strncpy(msg.structPassword, espnowPassword, sizeof(msg.structPassword) - 1);
    msg.structPassword[sizeof(msg.structPassword) - 1] = '\0';
    
    snprintf(msg.structSenderID, sizeof(msg.structSenderID), "%d", WCB_Number);
    
    // Target ID encodes: K for Kyber with port info
    snprintf(msg.structTargetID, sizeof(msg.structTargetID), "K");

    msg.structCommandIncluded = true;

    // Store: [target_wcb][target_port][chunk_len_low][chunk_len_high][data...]
    msg.structCommand[0] = targetWCB;
    msg.structCommand[1] = targetPort;
    msg.structCommand[2] = (uint8_t)(chunkSize & 0xFF);
    msg.structCommand[3] = (uint8_t)((chunkSize >> 8) & 0xFF);

    memcpy(msg.structCommand + 4, data + offset, chunkSize);

    // Send to specific WCB
    esp_err_t result = wcbEspNowSend(WCBMacAddresses[targetWCB - 1], 
                                    (uint8_t*)&msg, sizeof(msg));
    
    if (debugEnabled && result != ESP_OK) {
      Serial.printf("Kyber targeted send to WCB%d failed\n", targetWCB);
    }

    offset += chunkSize;
  }
}

void sendESPNowRawSerial(const uint8_t *data, size_t len, uint8_t targetWCB, uint8_t targetPort) {
    size_t offset = 0;
    while (offset < len) {
        size_t chunkSize = len - offset;
        // 177, NOT 180 — the receiver rejects anything larger (see the WCB_TARGET_RAW_SERIAL
        // branch in espNowReceiveCallback). At 180 a chunk of 178-180 bytes was transmitted and
        // then silently dropped at the far end, with the only diagnostic behind debugMaestro.
        // Today RawSerialForwardingTask never exceeds its own 64-byte buffer, so this is latent
        // for WCB-to-WCB traffic, but a WCB_Client or hand-crafted sender can reach it.
        if (chunkSize > RAW_SERIAL_MAX_CHUNK) chunkSize = RAW_SERIAL_MAX_CHUNK;

        espnow_struct_message msg;
        memset(&msg, 0, sizeof(msg));

        strncpy(msg.structPassword, espnowPassword, sizeof(msg.structPassword) - 1);
        msg.structPassword[sizeof(msg.structPassword) - 1] = '\0';
        
        snprintf(msg.structSenderID, sizeof(msg.structSenderID), "%d", WCB_Number);
        snprintf(msg.structTargetID, sizeof(msg.structTargetID), "%d", WCB_TARGET_RAW_SERIAL);  // Target ID = raw serial mapping

        msg.structCommandIncluded = true;

        // First byte = target serial port
        msg.structCommand[0] = targetPort;
        // Next 2 bytes = chunk length
        msg.structCommand[1] = (uint8_t)(chunkSize & 0xFF);
        msg.structCommand[2] = (uint8_t)((chunkSize >> 8) & 0xFF);
        // Copy data
        memcpy(msg.structCommand + 3, data + offset, chunkSize);

        uint8_t *mac = (targetWCB == 0) ? broadcastMACAddress[0] : WCBMacAddresses[targetWCB - 1];

        esp_err_t result = wcbEspNowSend(mac, (uint8_t*)&msg, sizeof(msg));
        if (result != ESP_OK) {
            if (debugEnabled) Serial.printf("ESP-NOW raw serial send failed! Error: %d\n", result);
            if (result == ESP_ERR_ESPNOW_NO_MEM) {
                // Queue full — yield so the WiFi stack can drain it before retrying
                vTaskDelay(pdMS_TO_TICKS(2));
            }
        }

        offset += chunkSize;
    }
}

// ─── Remote Management ────────────────────────────────────────────

// Called on relay board: parse ?MGMT,FRAG,... and forward via ESP-NOW
void handleMgmtForward(const String &args) {
  // args = "FRAG,<targetWCB>,<sessionId hex>,<chunkIdx>,<totalChunks>,<payload...>"
  int c1 = args.indexOf(',');
  if (c1 < 0) { if (debugMGMT) Serial.println("[MGMT] Invalid format"); return; }
  String type = args.substring(0, c1); type.toUpperCase();
  if (type == "PULL") {
    handleMgmtPullRequest(args.substring(c1 + 1));
    return;
  }
  if (type == "STATS") {
    handleMgmtStatsRequest(args.substring(c1 + 1));
    return;
  }
  if (type == "SEQ") {
    handleMgmtSeqRequest(args.substring(c1 + 1));
    return;
  }
  if (type == "SEQGET") {
    handleMgmtSeqValRequest(args.substring(c1 + 1));   // "<wcb>,<key>"
    return;
  }
  if (type == "ETM") {
    // Expect ?MGMT,ETM,CHAR,<targetWCB>
    String etmArgs = args.substring(c1 + 1);  // "CHAR,3"
    int c2 = etmArgs.indexOf(',');
    if (c2 < 0) { if (debugMGMT) Serial.println("[MGMT] ETM: expected ?MGMT,ETM,CHAR,<target>"); return; }
    String etmSub = etmArgs.substring(0, c2); etmSub.toUpperCase();
    if (etmSub != "CHAR") { if (debugMGMT) Serial.printf("[MGMT] ETM: unknown subcommand '%s'\n", etmSub.c_str()); return; }
    handleMgmtETMRequest(etmArgs.substring(c2 + 1));  // "3"
    return;
  }
  if (type != "FRAG") { if (debugMGMT) Serial.println("[MGMT] Unknown MGMT subcommand"); return; }

  int c2 = args.indexOf(',', c1 + 1);
  int c3 = args.indexOf(',', c2 + 1);
  int c4 = args.indexOf(',', c3 + 1);
  int c5 = args.indexOf(',', c4 + 1);
  if (c2 < 0 || c3 < 0 || c4 < 0 || c5 < 0) {
    if (debugMGMT) Serial.println("[MGMT] Malformed FRAG — expected FRAG,target,sessionId,chunkIdx,total,payload");
    return;
  }

  uint8_t  targetWCB   = (uint8_t)args.substring(c1 + 1, c2).toInt();
  uint16_t sessionId   = (uint16_t)strtoul(args.substring(c2 + 1, c3).c_str(), NULL, 16);
  uint8_t  chunkIdx    = (uint8_t)args.substring(c3 + 1, c4).toInt();
  uint8_t  totalChunks = (uint8_t)args.substring(c4 + 1, c5).toInt();
  String   payload     = args.substring(c5 + 1);

  // Up to MGMT_FWD_MAX_CHUNKS: the relay holds nothing of a session, so it forwards one longer than it could take itself
  // (the longest ?SEQ,SAVE an ESP32-S3 target runs, MGMT_RX_MAX_CHUNKS); a target reassembles what it can.
  if (targetWCB < 1 || targetWCB > MAX_WCB_COUNT || totalChunks == 0 || totalChunks > MGMT_FWD_MAX_CHUNKS) {
    if (debugMGMT) Serial.println("[MGMT] Invalid parameters");
    return;
  }

  // ── Single-chunk commands: deliver via ETM (unicast + ACK/retry) ─────────
  // ETM structCommand is 200 bytes; single-chunk MGMT payloads are ≤ 180 bytes.
  // This gives reliable delivery without any app-side retries or ring-buffer
  // dedup on the target — ETM's built-in ACK/retry handles it transparently.
  //
  // '\x01' (SOH) wizard-origin marker is prepended so the target board can
  // distinguish wizard-relayed commands from board-to-board ETM and reset
  // lastReceivedViaESPNOW = false, allowing the command to broadcast via
  // ESP-NOW normally (plain-text commands must be able to propagate to peers).
  // 198 = 200 - 1 (SOH marker) - 1 (null). Under ?ETM,CHKSM the frame must ALSO carry the
  // 12-char "|CRC########" suffix, so the ceiling drops to ETM_MAX_CMD_WITH_CRC minus the marker.
  // Without this the shortcut handed sendESPNowMessage a string it now (correctly) refuses,
  // turning a silently-corrupted delivery into a silently-dropped one — so fall through to the
  // fragmented path instead, which has no such limit.
  const unsigned singleChunkMax = etmChecksumEnabled ? (unsigned)(ETM_MAX_CMD_WITH_CRC - 1) : 198u;
  if (totalChunks == 1 && payload.length() <= singleChunkMax) {
    String markedPayload = String("\x01") + payload;
    sendESPNowMessage(targetWCB, markedPayload.c_str(), true);
    if (debugMGMT)
      Serial.printf("[MGMT] Single-chunk cmd → ETM unicast to WCB%d session %04X: %s\n",
                    targetWCB, sessionId, payload.c_str());
    return;
  }

  // ── Multi-chunk commands (push config): broadcast each fragment ───────────
  // Push config payloads exceed the 200-byte ETM limit and are reassembled
  // chunk-by-chunk on the target side via handleMgmtPacket().
  //
  // REJECT an over-long fragment rather than silently truncating it. pkt.payload is
  // char[180] and the strncpy below carries sizeof-1 = 179 data chars, so a 180-char
  // fragment used to lose its last character — corrupting whichever command straddled
  // the chunk boundary while the sender still reported success. WCB_Client already
  // documents the correct value (WCB_MGMT_CHUNK_LEN 179, "payload[180] minus NUL");
  // the Wizard now matches. This guard is deliberately UNGATED (not behind debugMGMT)
  // so any future sender that gets the arithmetic wrong fails loudly instead of
  // writing quietly-corrupted config into the target's NVS.
  if (payload.length() > MGMT_PAYLOAD_SIZE - 1) {
    Serial.printf("[MGMT] FRAG payload %u > %u chars — REJECTED (sender must fragment at %u)\n",
                  (unsigned)payload.length(), (unsigned)(MGMT_PAYLOAD_SIZE - 1),
                  (unsigned)(MGMT_PAYLOAD_SIZE - 1));
    return;
  }

  espnow_struct_mgmt pkt;
  memset(&pkt, 0, sizeof(pkt));
  strncpy(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword) - 1);
  pkt.packetType   = PACKET_TYPE_MGMT_FRAG;
  pkt.targetWCB    = targetWCB;
  pkt.sessionId    = sessionId;
  pkt.chunkIdx     = chunkIdx;
  pkt.totalChunks  = totalChunks;
  strncpy(pkt.payload, payload.c_str(), sizeof(pkt.payload) - 1);
  pkt.payload[sizeof(pkt.payload) - 1] = '\0';

  esp_err_t result = wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&pkt, sizeof(pkt));
  if (debugMGMT) {
    if (result == ESP_OK)
      Serial.printf("[MGMT] Broadcast chunk %d/%d for WCB%d session %04X\n",
                    chunkIdx + 1, totalChunks, targetWCB, sessionId);
    else
      Serial.printf("[MGMT] Broadcast failed, error: %d\n", result);
  }
}

// Called on target board: receive and reassemble config chunks, execute when complete
void handleMgmtPacket(const uint8_t *data) {
  espnow_struct_mgmt pkt;
  memcpy(&pkt, data, sizeof(pkt));
  pkt.structPassword[sizeof(pkt.structPassword) - 1] = '\0';

  // Dispatch by packetType (the size-based router can't): FRAG (3) = wizard-
  // relay origin, FRAG_UNICAST (5) = WCB_Client direct unicast. Anything else
  // sharing this struct size (e.g. a future MGMT_ACK) must NOT be consumed as
  // a chunk — it would clobber an in-progress session.
  if (pkt.packetType != PACKET_TYPE_MGMT_FRAG &&
      pkt.packetType != PACKET_TYPE_MGMT_FRAG_UNICAST) return;

  if (strncmp(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword)) != 0) return;
  if (pkt.targetWCB != WCB_Number) return;
  if (pkt.totalChunks == 0 || pkt.totalChunks > MGMT_RX_MAX_CHUNKS) return;   // longer than this board can take
  if (pkt.chunkIdx >= MGMT_RX_MAX_CHUNKS || pkt.chunkIdx >= pkt.totalChunks) return;

  // Initialise the recent-session ring buffer on first use (avoids false matches
  // against the zero-initialised array for the rare sessionId of 0x0000).
  if (!mgmtRecentInit) {
    memset(mgmtRecentIds, 0xFF, sizeof(mgmtRecentIds));
    mgmtRecentInit = true;
  }

  // Reject retransmitted copies of sessions that already completed.
  // The ring buffer holds the last MGMT_RECENT_COUNT sessionIds that were
  // fully executed; any incoming packet whose sessionId matches one of them
  // is a duplicate and can be silently discarded.
  for (int i = 0; i < MGMT_RECENT_COUNT; i++) {
    if (mgmtRecentIds[i] == pkt.sessionId) {
      if (debugMGMT) Serial.printf("[MGMT] Duplicate session %04X — discarding\n", pkt.sessionId);
      return;
    }
  }

  // Start a new session if needed.
  // BUSY GUARD: a different sessionId may only take over when the active
  // session has gone stale (>2 s without a chunk). Without this, two
  // concurrent fragmented senders (e.g. a WCB_Client sketch + a Wizard push)
  // memset each other's progress chunk-by-chunk and BOTH commands die
  // silently. With the guard, the first session completes (chunks arrive ms
  // apart) and the loser's chunks are rejected with a log.
  if (!mgmtSession.active || mgmtSession.sessionId != pkt.sessionId) {
    if (mgmtSession.active &&
        (millis() - mgmtSession.lastActivityMs) < 2000UL) {
      if (debugMGMT) Serial.printf("[MGMT] Session %04X busy — rejecting chunk from session %04X\n",
                                   mgmtSession.sessionId, pkt.sessionId);
      return;
    }
    memset(&mgmtSession, 0, sizeof(mgmtSession));
    mgmtSession.sessionId      = pkt.sessionId;
    mgmtSession.totalChunks    = pkt.totalChunks;
    mgmtSession.unicastOrigin  = (pkt.packetType == PACKET_TYPE_MGMT_FRAG_UNICAST);
    mgmtSession.lastActivityMs = millis();   // stamp BEFORE active=true so checkMgmtTimeout() never sees active+zero timestamp
    mgmtSession.active         = true;       // "go live" flag — set last
    if (debugMGMT) Serial.printf("[MGMT] New session %04X — expecting %d chunk(s)%s\n",
                                 pkt.sessionId, pkt.totalChunks,
                                 mgmtSession.unicastOrigin ? " (client unicast)" : "");
  }

  // Store chunk if not already received
  if (!(mgmtSession.receivedMask & (1UL << pkt.chunkIdx))) {
    strncpy(mgmtSession.chunks[pkt.chunkIdx], pkt.payload, MGMT_PAYLOAD_SIZE);
    mgmtSession.chunks[pkt.chunkIdx][MGMT_PAYLOAD_SIZE] = '\0';
    mgmtSession.receivedMask |= (1UL << pkt.chunkIdx);
    if (debugMGMT) Serial.printf("[MGMT] Chunk %d/%d received (session %04X)\n",
                                 pkt.chunkIdx + 1, pkt.totalChunks, pkt.sessionId);
  }
  mgmtSession.lastActivityMs = millis();

  // Check if all chunks are in
  const uint32_t expectedMask = (pkt.totalChunks >= 32) ? 0xFFFFFFFFUL : ((1UL << pkt.totalChunks) - 1);
  if (mgmtSession.receivedMask == expectedMask) {
    // Reassemble - whole or not at all. A String append that fails leaves the String unchanged (rule 14), so the
    // old `fullCmd += chunk` ran a command with a chunk missing from its middle: a ?SEQ,SAVE stored a wrong value
    // under a right key. Reserved once at its exact length and every append checked; a command the heap cannot hold
    // is dropped whole, and loop() says so (statusQueueOut: this is the WiFi task, which must not print, rule 11).
    size_t total = 0;
    for (int i = 0; i < pkt.totalChunks; i++) total += strnlen(mgmtSession.chunks[i], MGMT_PAYLOAD_SIZE);
    String fullCmd;
    bool whole = fullCmd.reserve(total);
    for (int i = 0; whole && i < pkt.totalChunks; i++) whole = fullCmd.concat(mgmtSession.chunks[i]);
    if (!whole || fullCmd.length() != total) {
      statusQueueOut("[MGMT] No memory for a %u-char pushed command - not run", (unsigned)total);
      mgmtRecentIds[mgmtRecentHead] = pkt.sessionId;   // its second copies are not a new command either
      mgmtRecentHead = (mgmtRecentHead + 1) % MGMT_RECENT_COUNT;
      memset(&mgmtSession, 0, sizeof(mgmtSession));
      return;
    }
    if (debugMGMT) Serial.printf("[MGMT] Session %04X complete — executing %d chars\n",
                                 pkt.sessionId, fullCmd.length());

    // Record sessionId in the ring buffer BEFORE clearing the session struct
    // so that retransmitted copies arriving after teardown are rejected above.
    mgmtRecentIds[mgmtRecentHead] = pkt.sessionId;
    mgmtRecentHead = (mgmtRecentHead + 1) % MGMT_RECENT_COUNT;

    bool unicastOrigin = mgmtSession.unicastOrigin;  // capture before the memset
    memset(&mgmtSession, 0, sizeof(mgmtSession));   // clear before executing (reboot-safe)
    // Origin decides re-broadcast semantics:
    //  - Wizard-relay sessions (FRAG, type 3): the command originates from the
    //    config tool, not an ESP-NOW forwarding loop — reset the flag so the
    //    command can broadcast to peers normally (unchanged behavior).
    //  - Client unicast sessions (FRAG_UNICAST, type 5): the sender addressed
    //    THIS board. Keep the flag set so broadcastable tokens stay local —
    //    otherwise a WCB_Client unicast would silently become a network-wide
    //    broadcast the moment the command crossed the fragmentation threshold.
    // Stated at the enqueue, not written into the globals: this runs on the WiFi task (espNowReceiveCallback),
    // and the globals describe the command the loop task is running (WCB coverage re-scan #3).
    // Use parseCommandsAndEnqueue (not enqueueCommand) so that a chained config string
    // like "?SEQ,SAVE,a,val^?SEQ,SAVE,b,val^..." is correctly split into individual
    // commands.  enqueueCommand would hand the whole string to processLocalCommand,
    // which only parses the first command and silently drops everything after it.
    if (isTimerChain(fullCmd)) {
      // A ;T chain in a multi-chunk FRAG or fragmented client unicast: the timer engine, deferred to loop() like every
      // receive path. It went straight to the splitter and lost its delays (WCB coverage re-scan #10).
      enqueuePendingTimerChain(fullCmd, unicastOrigin ? 1 : 0, 0);
    } else {
      parseCommandsAndEnqueue(fullCmd, 0, unicastOrigin ? 1 : 0, 0);
    }
  }
}

// Call from loop() to discard incomplete sessions that stall
void checkMgmtTimeout() {
  if (mgmtSession.active &&
      (millis() - mgmtSession.lastActivityMs > MGMT_SESSION_TIMEOUT_MS)) {
    if (debugMGMT) Serial.printf("[MGMT] Session %04X timed out — discarding\n", mgmtSession.sessionId);
    memset(&mgmtSession, 0, sizeof(mgmtSession));
  }
}

// ─── Config Pull ──────────────────────────────────────────────────────────────

// Build a complete config string in the standard '?'^' format, suitable for
// transmission to the webpage via the config pull mechanism.
// ───────────────────────────────────────────────────────────────────────────
// collectConfigCommands — SINGLE SOURCE OF TRUTH for the WCB config command list.
//
// Walks every persisted setting in canonical order and hands each command BODY
// (e.g. "HW,24", "SPECIAL,ON,20") to `emit`. `includeInLive` is false for the two
// commands (DELIM, FUNCCHAR) that must NOT appear in the live/configured restore
// chain — see printBackupConfig for the rationale. The Maestro/MP3/DFP/HCR/WLED/variable
// sub-emitters yield their bodies through the same `emit`, at the spot where they
// belong, so every caller prefixes and separates them exactly like the rest.
//
// BOTH printBackupConfig() (serial backup) and configPullWalk() (ESP-NOW relay
// pull) drive this, so a setting added here is emitted by both automatically — no
// more "works on serial, missing on relay" drift (the bug that dropped SPECIAL).
//
// A LINE IT COULD NOT BUILD IS EMITTED EMPTY, never truncated and never skipped. The heap is small
// (CLAUDE.md rule 14): a String whose allocation fails comes back empty (c_str() nullptr), and a
// failed in-place append leaves the line cut short - a mapping or a Kyber line missing destinations,
// well-formed, restored as the wrong config - while a failed read of key_list or of a key skipped
// sequences with no trace (docs/HIL_TEST_AUDIT.md F19). An empty token is what both callers count as
// lost: the pull walk answers ERROR NOMEM, and ?backup prints a WARNING. So each composed line checks
// its appends (concat's bool), and a read that returns an invalidated String is emitted as lost.
// ───────────────────────────────────────────────────────────────────────────
// ?DEBUG,PULLFAULT,LINE (test knob, RAM only, never saved): for CFG_LINE_FAULT_MS every walk loses its WCBCH
// line as if that String had failed, so the harness can drive both callers' lost-line paths - ?backup's
// WARNING and a pull's NOMEM - which no bench board reaches on its own. ?DEBUG,PULLFAULT,OFF disarms it.
static const uint32_t CFG_LINE_FAULT_MS = 60000;
static uint32_t s_cfgLineFaultArmMs = 0;   // 0 = off
void configLineFaultArm(bool on) { s_cfgLineFaultArmMs = on ? (millis() | 1) : 0; }
static bool configLineFaultActive() {
  return s_cfgLineFaultArmMs && (millis() - s_cfgLineFaultArmMs) < CFG_LINE_FAULT_MS;
}

void collectConfigCommands(const std::function<void(const String &cmd, bool includeInLive)> &emit,
                           int frozenPeersLive) {
  String cmd;
  char   hexBuffer[3];

  // Hardware version (clean number; "0" if unset — the caller warns separately)
  String hwSuffix;
  if      (wcb_hw_version == 1)  hwSuffix = "1";
  else if (wcb_hw_version == 21) hwSuffix = "21";
  else if (wcb_hw_version == 23) hwSuffix = "23";
  else if (wcb_hw_version == 24) hwSuffix = "24";
  else if (wcb_hw_version == 31) hwSuffix = "31";
  else if (wcb_hw_version == 32) hwSuffix = "32";
  else                            hwSuffix = "0";
  emit("HW," + hwSuffix, true);

  // LED pin (HW 3.1/3.2 only — always include so config pull captures current value)
  if (wcb_hw_version == 31 || wcb_hw_version == 32)
    emit("LED,PIN," + String(STATUS_LED_PIN), true);

  // Network identity
  sprintf(hexBuffer, "%02X", umac_oct2); emit("MAC,2," + String(hexBuffer), true);
  sprintf(hexBuffer, "%02X", umac_oct3); emit("MAC,3," + String(hexBuffer), true);
  emit("WCB,"  + String(WCB_Number), true);
  if (wcb_alias.length() > 0) emit("ALIAS," + wcb_alias, true);
  emit("WCBQ," + String(Default_WCB_Quantity), true);
  // The region BEFORE the channel: ?WCBCH checks the channel against the region, and against 13 when ?REGION has just
  // saved another one (chanSyncWcbchLimit), so a chain restoring a board onto channel 12 or 13 works in this order only.
  emit("REGION," + String(chanSyncSavedRegion()), true);
  if (configLineFaultActive()) emit(String(), true);           // the test knob's lost line (above)
  else emit("WCBCH," + String(meshChannel), true);   // ESP-NOW mesh channel (1-11, 12-13 under a region allowing them)
  // WiFi (?WIFI). Emitted so a backup captures it and a restore replays it. The
  // password rides along because a restore that brought the AP back WITHOUT its
  // passphrase would silently fail closed at boot — the board would come up with
  // no AP and nothing saying why. OFF is emitted too, so restoring a backup taken
  // with WiFi off actively turns it off rather than leaving whatever was there.
  // The WebSocket token goes first, when one is set: a restore then has it before ?WIFI,JOIN, which warns without one,
  // and before the reboot that starts JOIN, which refuses to without one (docs/WIFI_DESIGN.md §7). A chain from a board
  // with none leaves the target's token as it is.
  if (wcbWifiToken[0]) emit("WIFI,TOKEN," + String(wcbWifiToken), true);
  if (wcbWifiMode == WCB_WIFI_AP)
    emit("WIFI,AP," + wcbWifiApSsid + "," + wcbWifiApPass, true);
  else if (wcbWifiMode == WCB_WIFI_JOIN)
    emit("WIFI,JOIN," + wcbWifiJoinSsid + "," + wcbWifiJoinPass, true);
  else
    emit("WIFI,OFF", true);
  // Derived live membership count (WCBQ floor ∪ WDP-learned peers). When
  // auto-join is on this can exceed WCBQ; the Wizard shows it read-only so the
  // operator sees what the board actually talks to, not just what they typed.
  // includeInLive=false: it's board-derived telemetry, NOT restorable config —
  // keep it out of the backup chain (like DELIM/FUNCCHAR) so a restore never
  // dispatches ?PEERSLIVE,<n>. A config pull job passes its own snapshot (frozenPeersLive): the count
  // changes with no command, and the job walks this list once per message and compares the CRCs.
  emit("PEERSLIVE," + String(frozenPeersLive >= 0 ? frozenPeersLive : activePeerCount()), false);
  emit("EPASS," + String(espnowPassword), true);

  // Command characters — DELIM/FUNCCHAR are factory-chain-only (includeInLive=false)
  if (commandDelimiter != '^')        emit("DELIM,"    + String(commandDelimiter), false);
  if (LocalFunctionIdentifier != '?') emit("FUNCCHAR," + String(LocalFunctionIdentifier), false);
  emit("CMDCHAR," + String(CommandCharacter), true);

  // Kyber release FIRST, ahead of BAUD/BCAST: every way out of Kyber LOCAL (?KYBER,CLEAR, ?MAESTRO,REMOTE, a
  // ?KYBER,LOCAL port move) puts the port it gives up back to 9600 with broadcasts on (kyberReleasePort,
  // WCB_Storage.cpp). Replayed onto a board whose Kyber sits elsewhere, a later release would undo this chain's
  // own BAUD/BCAST lines for that port. A backup can't see the target board's Kyber port, so a Kyber_Local board
  // releases too and claims again with KYBER,LOCAL after the sub-emitters - as the Wizard's full push does (#73 D5/D9).
  emit(Maestro_Remote ? "MAESTRO,REMOTE" : "KYBER,CLEAR", true);

  // Baud rates and labels
  for (int i = 0; i < 5; i++) emit("BAUD,S" + String(i + 1) + "," + String(baudRates[i]), true);
  for (int i = 0; i < 5; i++)
    if (serialPortLabels[i].length() > 0)
      emit("LABEL,S" + String(i + 1) + "," + serialPortLabels[i], true);

  // Broadcast settings
  for (int i = 0; i < 5; i++)
    emit("BCAST,OUT,S" + String(i + 1) + "," + (serialBroadcastEnabled[i] ? "ON" : "OFF"), true);
  emit("BCAST,OUT,S0," + String(broadcastToS0 ? "ON" : "OFF"), true);   // S0/USB output (opt-in)
  for (int i = 0; i < 5; i++)
    emit("BCAST,IN,S"  + String(i + 1) + "," + (blockBroadcastFrom[i]    ? "OFF" : "ON"), true);

  // Serial monitor mappings (a line whose appends failed is emitted empty: see above)
  for (int i = 0; i < MAX_SERIAL_MONITOR_MAPPINGS; i++) {
    if (!serialMonitorMappings[i].active) continue;
    cmd = "MAP,SERIAL,S" + String(serialMonitorMappings[i].inputPort);
    bool ok = cmd.length() > 0;
    if (serialMonitorMappings[i].rawMode) ok &= cmd.concat(",R");
    for (int j = 0; j < serialMonitorMappings[i].outputCount; j++) {
      ok &= cmd.concat(',');
      if (serialMonitorMappings[i].outputs[j].wcbNumber == 0)
        ok &= cmd.concat("S" + String(serialMonitorMappings[i].outputs[j].serialPort));
      else
        ok &= cmd.concat("W" + String(serialMonitorMappings[i].outputs[j].wcbNumber) +
                         "S" + String(serialMonitorMappings[i].outputs[j].serialPort));
    }
    if (ok) emit(cmd, true); else emit(String(), true);
  }

  // Kyber LOCAL: claim late (the release is emitted before the BAUD lines). A Kyber_Local board's
  // KYBER,LOCAL line goes out AFTER the sub-emitters (the Maestro/MP3/HCR/DFP/WLED lines). ?KYBER,LOCAL
  // refuses a port that hosts a local Maestro, and ?MAESTRO refuses the current Kyber port, so a
  // restore that moves the two must place the Maestros first (tracker #28 follow-up).
  String kyberCmd;
  bool   kyberOk = true;
  if (Kyber_Local) {
    preferences.begin("kyber_settings", true);
    int kPort = preferences.getInt("K_Port", 2);
    preferences.end();
    kyberCmd = "KYBER,LOCAL,S" + String(kPort);
    kyberOk  = kyberCmd.length() > 0;
    // Append all enabled Kyber targets so the backup fully restores the routing table
    for (int i = 0; i < MAX_KYBER_TARGETS; i++) {
      if (!kyberTargets[i].enabled) continue;
      // Look up baud from the target's own Maestro slot - keyed (id, port) here or (id, board) remote, as the
      // slots are (rule 5): by id alone a second board's Maestro of the same id took the first one's baud - then
      // any slot of that id, then the port's current baud rate
      uint32_t baud = 9600;
      const bool here = kyberTargets[i].targetWCB == (uint8_t)WCB_Number;
      int8_t slot = findSlotByMaestroIDPortTarget(kyberTargets[i].maestroID, here ? kyberTargets[i].targetPort : 0,
                                                  here ? 0 : kyberTargets[i].targetWCB);
      if (slot < 0) slot = findSlotByMaestroID(kyberTargets[i].maestroID);
      if (slot >= 0 && maestroConfigs[slot].baudRate > 0) {
        baud = maestroConfigs[slot].baudRate;
      } else if (kyberTargets[i].targetWCB == (uint8_t)WCB_Number &&
                 kyberTargets[i].targetPort >= 1 && kyberTargets[i].targetPort <= 5) {
        baud = baudRates[kyberTargets[i].targetPort - 1];
      }
      kyberOk &= kyberCmd.concat(",M" + String(kyberTargets[i].maestroID) +
                                 ":W" + String(kyberTargets[i].targetWCB) +
                                 "S" + String(kyberTargets[i].targetPort) +
                                 ":" + String(baud));
    }
  }

  // Maestro / MP3 / DFP / HCR / WLED / variable sub-emitters, here after Kyber's release and before ETM
  {
    const auto sub = [&emit](const String &c) { emit(c, true); };
    emitMaestroBackup(sub);
    emitMP3Backup(sub);
    emitDFPBackup(sub);
    emitHCRBackup(sub);
    emitWLEDBackup(sub);
    emitVariablesBackup(sub);   // user variables - config form ?VAR,SET, never the runtime ;V
  }
  if (Kyber_Local) {                              // claimed after the Maestros (see above)
    if (kyberOk) emit(kyberCmd, true); else emit(String(), true);
  }

  // ETM settings
  emit(etmEnabled ? "ETM,ON" : "ETM,OFF", true);
  emit("ETM,TIMEOUT," + String(etmTimeoutMs), true);
  emit("ETM,HB,"      + String(etmHeartbeatSec), true);
  emit("ETM,MISS,"    + String(etmMissedHeartbeats), true);
  emit("ETM,BOOT,"    + String(etmBootHeartbeatSec), true);
  emit("ETM,COUNT,"   + String(etmCharMessageCount), true);
  emit("ETM,DELAY,"   + String(etmCharDelayMs), true);
  emit("ETM,CHKSM,"   + String(etmChecksumEnabled ? "ON" : "OFF"), true);

  // Controller peer (default NaviCore, ID 20) — only when enabled. Canonical token
  // is CONTROLLER now; firmware + Wizard still accept the legacy SPECIAL on input.
  if (specialPeerEnabled) {
    emit("CONTROLLER,ON," + String(WCB_SPECIAL_PEER_ID), true);
  } else if (WCB_SPECIAL_PEER_ID != 20) {
    // Preserve a CUSTOM controller id even while the controller is disabled — set
    // it then turn it back off — so a restore doesn't silently revert it to the
    // default 20. (Default id + disabled needs nothing.)
    emit("CONTROLLER,ON," + String(WCB_SPECIAL_PEER_ID), true);
    emit("CONTROLLER,OFF", true);
  }

  // WDP settings — both default ON, so only the OFF states need to ride the
  // config chain (otherwise a restore silently reverts a deliberate ?WDP,OFF /
  // ?WDP,AUTOJOIN,OFF back to ON on the replacement board). Learned-peer
  // membership itself is board-derived (NVS, MAC-fingerprinted) and is NOT part
  // of a portable config, so it is intentionally not emitted here.
  if (!wdpEnabled)  emit("WDP,OFF", true);
  if (!wdpAutoJoin) emit("WDP,AUTOJOIN,OFF", true);
  // Channel sync, both ways: a restore must turn a deliberate OFF back on as surely as it keeps it off.
  emit(chanSyncEnabled() ? "CHSYNC,ON" : "CHSYNC,OFF", true);

  // Stored sequences (WCB_SeqStore.h). A value that could not be held, or a SEQ,SAVE line that could not be built,
  // is a lost token; a store that could not be read, or a walk that broke off, is one more - never a shorter list
  // that reads as whole.
  {
    const int rc = seqStoreForEach([&emit](const char *key, const String &value) {
      String line = "SEQ,SAVE,";
      const bool ok = value.length() && line.concat(key) && line.concat(',') && line.concat(value);
      emit(ok ? line : String(), true);
      return true;
    });
    if (rc != SEQ_OK) emit(String(), true);
  }

  // PWM output ports + mappings (mappings LAST — restore triggers a reboot)
  for (int i = 0; i < pwmOutputCount; i++)
    emit("MAP,PWM,OUT,S" + String(pwmOutputPorts[i]), true);
  for (int i = 0; i < MAX_PWM_MAPPINGS; i++) {
    if (!pwmMappings[i].active) continue;
    cmd = "MAP,PWM,S" + String(pwmMappings[i].inputPort);
    bool ok = cmd.length() > 0;
    for (int j = 0; j < pwmMappings[i].outputCount; j++) {
      ok &= cmd.concat(',');
      if (pwmMappings[i].outputs[j].wcbNumber == 0)
        ok &= cmd.concat("S" + String(pwmMappings[i].outputs[j].serialPort));
      else
        ok &= cmd.concat("W" + String(pwmMappings[i].outputs[j].wcbNumber) +
                         "S" + String(pwmMappings[i].outputs[j].serialPort));
    }
    if (ok) emit(cmd, true); else emit(String(), true);
  }
}

// Streams the reply the ESP-NOW relay pull sends (the Wizard reads it) through `w` without ever
// building it: "[VER:<fw>]" + the always-'?' config body + "^?CHK<8 hex>". The software version
// leads so the Wizard can read it from remote (MGMT) pulls; it strips the [VER:...] prefix before
// parsing. Drives collectConfigCommands so it can never drift from the serial backup
// (printBackupConfig). DELIM/FUNCCHAR are emitted in the always-'?' form here regardless of
// includeInLive — the Wizard parses '?'-prefixed tokens. The bytes are exactly what
// buildConfigString() made before F13, so a reply of 2912 characters or less still goes out
// byte-identical (tests/config_parts_test.cpp pins the framing against a frozen copy of it).
//
// frozenPeers is the job's PEERSLIVE snapshot. PEERSLIVE counts live peers, which changes with no
// command at all (WDP auto-join, temporary-peer eviction); unfrozen, two walks of one job would
// disagree and the job would start over as "config changed".
//
// Every token is a String built for this walk. One whose allocation fails comes back invalidated
// (c_str() nullptr, length 0) rather than failing, and cfgpReplyToken counts it in w.lostTokens
// instead of feeding it: the caller must check that before trusting w.len or w.crc, which describe a
// reply without that line.
static void configPullWalk(CfgpWalk &w, int frozenPeers) {
  cfgpReplyBegin(w, SoftwareVersion.c_str(), SoftwareVersion.length());
  collectConfigCommands([&w](const String &c, bool /*includeInLive*/) {
    cfgpReplyToken(w, c.c_str(), c.length());
  }, frozenPeers);
  cfgpReplyEnd(w);
}

// ── Config pull job (target side) ────────────────────────────────────────────
// A CONFIG_REQ (type 5), or a CONFIG_REQ_PARTS (type 19) from a requester that can take parts,
// starts ONE job, which serviceConfigPullJob() advances from loop() a step per call: a walk (the
// measure walk and the first message's go together), or one frag. The handler before F13 sent the
// whole reply inline with delay(20) per frag, up to 640 ms of loop() per pull. That fits one
// 2912-character reply, not K parts: the ETM ACK ring (24) and the request queue (8) would fill, and
// ETM retries would stall, for K x 640 ms plus K walks.
//
// A job sends messages, each its own relay session (a fresh sessionId, both passes, then the next):
//   legacy   L <= 2912             the reply, type 6, no framing: byte-identical to before F13
//   parts    L > 2912, type 19     P<id>,<k>,<K>:<data>~ for k = 1..K, type 18 (WCB_ConfigParts.h)
//   error                          E<CODE>,<detail>, type 18, one chunk. NOMEM on a legacy-size reply
//                                  is followed by the EMPTY type-6 reply sent before F13, so an old
//                                  Wizard still says "empty config response" instead of timing out.
// Nothing a job sends reaches any Wizard as a non-empty [MGMT:CONFIG,n] that is not the whole config:
// older relays drop type 18 outright, newer ones print it under their own tags. Parts go only to a
// type-19 request, which only a newer relay sends, and only for ?MGMT,PULL,<n>,P - a plain request
// for an over-limit config gets ERROR NOPARTS, never parts. So does a ,P request whose three type-19
// copies were all lost while a type-5 copy got through, which is why NOPARTS is retryable.
//
// Memory: never more than one message (<= 2912 bytes), malloc'd for it and freed after its second
// pass. Each message re-walks collectConfigCommands and copies only its own window; the same walk
// re-checks the length and the body CRC against the measure walk, so a config that changed between
// walks (a command, an auto-learned device) is caught before a byte of that message goes out. The job
// then starts over with a new parts id, at most twice, and after that sends ERROR CHANGED. The measure
// walk and the first message's walk run in ONE step, as configStringLength() and buildConfigString()
// ran in one handler call before F13: unless the build has to wait out a failed allocation, no command
// or WDP advert is processed between them, so none can turn a legacy reply into ERROR CHANGED. The
// buffer is not a static array: .bss comes out of the same DRAM as the heap, which is ~19 KB with the
// WiFi AP up. Not a String either: one whose allocation fails comes back EMPTY instead of failing
// (tracker #90), and assigning to one never gives its buffer back. The walks' own tokens are still
// Strings, so a walk that lost one (configPullWalk) counts as out of memory exactly like a failed
// buffer malloc: never CHANGED, and never a reply shipped without that line.
//
// Every refusal and failure prints one ungated line on this console, like the size refusal before it:
// behind debugMGMT the requester only saw its pull time out, and nobody could say why.
enum : uint8_t { CPJ_IDLE = 0, CPJ_MEASURE, CPJ_BUILD, CPJ_SEND };
enum : uint8_t { CPM_REPLY = 0, CPM_ERROR, CPM_EMPTY };

static const uint32_t CPJ_FRAG_GAP_MS   = 20;      // between two frags - the old per-frag delay(20)
static const uint32_t CPJ_DEDUP_MS      = 1500;    // a requester accepted this recently: a burst copy
static const uint32_t CPJ_PARK_MAX_MS   = 5000;    // a parked request older than this is dropped; its
                                                   // requester retries on its own
static const uint32_t CPJ_OOM_RETRY_MS  = 200;     // buffer malloc failed: try again this much later...
static const uint32_t CPJ_OOM_GIVEUP_MS = 1000;    // ...for this long, then ERROR NOMEM
static const uint8_t  CPJ_NOMEM_TRIES   = 10;      // esp_now_send ESP_ERR_ESPNOW_NO_MEM resends per frag
static const uint8_t  CPJ_MAX_RESTARTS  = 2;       // "config changed" restarts before ERROR CHANGED
static const uint32_t CPJ_FAULT_ARM_MS  = 60000;   // ?DEBUG,PULLFAULT,OOM disarms itself after this

static struct {
  uint8_t  state;          // CPJ_*
  uint8_t  requester;
  bool     partsOk;        // the request was type 19
  bool     faultOom;       // ?DEBUG,PULLFAULT,OOM fired on this job: every buffer malloc "fails"
  uint8_t  restarts;
  int      peers;          // frozen PEERSLIVE
  uint16_t D;              // part data size for this job
  uint32_t L;              // reply length, from the measure walk
  uint32_t crc;            // body CRC, from the measure walk
  uint16_t id;             // parts id, new for every measure walk
  uint8_t  K;              // 0 = one legacy reply, else the number of parts
  uint8_t  part;           // the next part to build (1-based; the legacy reply is part 1 of 1)
  uint8_t  back[CFGP_MAX_PARTS];   // the split points' back-offs (cfgpSplit / cfgpSplitAt)
  uint8_t  err;            // CFGP_E_* to send
  uint32_t errA, errB, errC;
  bool     emptyAfterErr;  // NOMEM on a legacy-size reply: send the empty type-6 reply after it
  bool     oomWaiting;
  uint32_t oomSinceMs, oomNextMs;
  // the message on the air
  uint8_t  msgKind;        // CPM_*
  uint8_t *buf;            // CPM_REPLY only, malloc'd
  uint16_t msgLen;
  uint8_t  pktType;        // PACKET_TYPE_CONFIG_FRAG (6) or PACKET_TYPE_CONFIG_PART (18)
  uint16_t session;
  uint8_t  chunks, pass, chunk, tries;
  uint16_t failMask;       // chunks whose pass-1 send failed; failing again in pass 2 ends the job
} s_cpj = {};

static uint16_t s_cpjLastSession = 0;      // the last sessionId this target put on the air for a pull
static uint32_t s_cpjLastFragMs  = 0;
static uint32_t s_cpjSendErrors  = 0;      // esp_now_send failures on config frags since boot

// Requests seen, per requester: slot r for WCB r, slot 0 for a requester numbered above MAX_WCB_COUNT
// (a WCB_Client relay may use any id). The dedup stamp is taken when a request is ACCEPTED, i.e. its
// job starts - the start-anchored window of the old handler, now one per requester, so a copy from W1
// landing between two of W3's copies is not served twice.
static_assert(MAX_WCB_COUNT < 32, "the config pull masks are 32-bit");
static uint32_t s_cpjAcceptMs[MAX_WCB_COUNT + 1];
static uint32_t s_cpjAcceptMask = 0;
static uint8_t  s_cpjAccept0Who = 0;
// Requests parked behind a running job, served oldest first when it ends.
static uint32_t s_cpjParkMs[MAX_WCB_COUNT + 1];
static uint32_t s_cpjParkMask = 0, s_cpjParkPartsMask = 0;
static uint8_t  s_cpjPark0Who = 0;

// Test knobs (RAM only, never saved, not in ?backup): ?DEBUG,PULLPART / ?DEBUG,PULLFAULT.
static uint16_t s_pullPartD       = 0;     // 0 = CFGP_PART_DATA
static bool     s_pullFaultArmed  = false;
static uint32_t s_pullFaultArmMs  = 0;

void configPullFaultArm(bool on) {
  s_pullFaultArmed = on;
  s_pullFaultArmMs = millis();
}
void configPullSetPartSize(uint16_t d) { s_pullPartD = d; }

bool configPullJobActive() { return s_cpj.state != CPJ_IDLE; }

static uint8_t cpjSlot(uint8_t requester) {
  return (requester >= 1 && requester <= MAX_WCB_COUNT) ? requester : 0;
}

static void cpjFreeBuf() {
  if (s_cpj.buf) {
    free(s_cpj.buf);
    s_cpj.buf = nullptr;
  }
}

static void cpjStart(uint8_t requester, bool partsOk) {
  cpjFreeBuf();
  memset(&s_cpj, 0, sizeof(s_cpj));
  s_cpj.state     = CPJ_MEASURE;
  s_cpj.requester = requester;
  s_cpj.partsOk   = partsOk;
  s_cpj.D         = s_pullPartD ? s_pullPartD : (uint16_t)CFGP_PART_DATA;
  s_cpj.peers     = activePeerCount();
  if (s_pullFaultArmed) {                  // one-shot: fires on this job, or lapses unfired
    s_cpj.faultOom   = (millis() - s_pullFaultArmMs < CPJ_FAULT_ARM_MS);
    s_pullFaultArmed = false;
  }
  const uint8_t slot = cpjSlot(requester);
  s_cpjAcceptMs[slot] = millis();
  s_cpjAcceptMask    |= (1UL << slot);
  if (!slot) s_cpjAccept0Who = requester;
  if (debugMGMT) Serial.printf("[MGMT] Config request from WCB%d%s\n", requester,
                               partsOk ? " (parts accepted)" : "");
}

// The job is over (sent, refused, or abandoned): release it and serve the oldest parked request.
static void cpjEnd() {
  cpjFreeBuf();
  s_cpj.state = CPJ_IDLE;
  const uint32_t now  = millis();
  int            best = -1;
  uint32_t       age  = 0;
  for (int i = 0; i <= MAX_WCB_COUNT; i++) {
    const uint32_t bit = 1UL << i;
    if (!(s_cpjParkMask & bit)) continue;
    const uint32_t a = now - s_cpjParkMs[i];
    if (a >= CPJ_PARK_MAX_MS) {            // its requester has moved on to its own retry
      s_cpjParkMask &= ~bit;
      s_cpjParkPartsMask &= ~bit;
      continue;
    }
    if (best < 0 || a > age) { best = i; age = a; }
  }
  if (best < 0) return;
  const uint32_t bit   = 1UL << best;
  const bool     parts = (s_cpjParkPartsMask & bit) != 0;
  s_cpjParkMask      &= ~bit;
  s_cpjParkPartsMask &= ~bit;
  cpjStart(best ? (uint8_t)best : s_cpjPark0Who, parts);
}

// Frees a running job - called by otaBegin(): the flash erase is about to hold loop() for seconds,
// and the reply buffer is heap the update may want. Parked requests go too (they would only start
// here and now); their requesters retry.
void configPullJobAbort(const char *why) {
  s_cpjParkMask = s_cpjParkPartsMask = 0;
  if (s_cpj.state == CPJ_IDLE) return;
  Serial.printf("[MGMT] Config pull for WCB%d abandoned: %s.\n", s_cpj.requester, why);
  cpjFreeBuf();
  s_cpj.state = CPJ_IDLE;
}

static void cpjBeginMessage(uint8_t kind) {
  s_cpj.msgKind  = kind;
  s_cpj.pktType  = (kind == CPM_EMPTY || (kind == CPM_REPLY && s_cpj.K == 0)) ? PACKET_TYPE_CONFIG_FRAG
                                                                              : PACKET_TYPE_CONFIG_PART;
  s_cpj.chunks   = (kind == CPM_REPLY) ? (uint8_t)cfgpChunkCount(s_cpj.msgLen) : 1;
  s_cpj.session  = cfgpSessionId(esp_random(), s_cpjLastSession);
  s_cpj.pass     = 0;
  s_cpj.chunk    = 0;
  s_cpj.tries    = 0;
  s_cpj.failMask = 0;
  s_cpj.state    = CPJ_SEND;
}

// Refuse or give up with an error message. It carries numbers only, never config text.
static void cpjFail(uint8_t code, uint32_t a, uint32_t b, uint32_t c) {
  cpjFreeBuf();
  s_cpj.err           = code;
  s_cpj.errA          = a;
  s_cpj.errB          = b;
  s_cpj.errC          = c;
  // A legacy-size reply's NOMEM is followed by the empty reply an old Wizard understands. After a
  // measure walk that lost a line, L is only a lower bound; an empty reply is still the truth then.
  s_cpj.emptyAfterErr = (code == CFGP_E_NOMEM && s_cpj.K == 0 && s_cpj.L <= CFGP_LEGACY_MAX);
  const int r = s_cpj.requester;
  switch (code) {
    case CFGP_E_NOPARTS:   // wording kept up to the ')': tests and users match the pre-F13 refusal.
      // The rest names both causes: a current requester gets here only when every ,P copy was lost.
      Serial.printf("[MGMT] Config pull from WCB%d: the config is too large to relay (%lu chars, max %lu). "
                    "No request for parts arrived: every ,P copy was lost, or the Wizard or relay is too old "
                    "to ask. Ask again with ?MGMT,PULL,%d,P, or read it over USB with ?backup.\n",
                    r, (unsigned long)a, (unsigned long)b, WCB_Number);
      break;
    case CFGP_E_TOOBIG:
      Serial.printf("[MGMT] Config pull from WCB%d: the config is too large to relay even in parts (%lu chars, "
                    "max %lu in %lu parts). Read it over USB with ?backup.\n",
                    r, (unsigned long)a, (unsigned long)b, (unsigned long)c);
      break;
    case CFGP_E_NOMEM:
      if (a)
        Serial.printf("[MGMT] Config pull from WCB%d: out of memory for a %lu-byte reply buffer for %lu ms (free "
                      "%lu, largest block %lu). Sending an error%s.\n", r, (unsigned long)a,
                      (unsigned long)CPJ_OOM_GIVEUP_MS, (unsigned long)b, (unsigned long)c,
                      s_cpj.emptyAfterErr ? " and an empty reply" : "");
      else
        Serial.printf("[MGMT] Config pull from WCB%d: out of memory for a config line's text for %lu ms (free "
                      "%lu, largest block %lu). Sending an error%s.\n", r,
                      (unsigned long)CPJ_OOM_GIVEUP_MS, (unsigned long)b, (unsigned long)c,
                      s_cpj.emptyAfterErr ? " and an empty reply" : "");
      break;
    case CFGP_E_CHANGED:
      Serial.printf("[MGMT] Config pull from WCB%d: the config changed on every walk (%lu tries). "
                    "Sending an error; the requester can retry.\n", r, (unsigned long)a);
      break;
    default: break;
  }
  cpjBeginMessage(CPM_ERROR);
}

// Out of memory in this step - the reply buffer's malloc (need = its size), or a String in a walk
// (need = 0: its size is not known). The job stays in its state and tries the step again every
// CPJ_OOM_RETRY_MS (it waits; loop() does not), and after CPJ_OOM_GIVEUP_MS of failing sends ERROR
// NOMEM. The caller has freed anything it held.
static void cpjOutOfMemory(uint32_t now, uint32_t need) {
  if (!s_cpj.oomWaiting) {
    s_cpj.oomWaiting = true;
    s_cpj.oomSinceMs = now;
  }
  if (now - s_cpj.oomSinceMs >= CPJ_OOM_GIVEUP_MS) {
    s_cpj.oomWaiting = false;
    cpjFail(CFGP_E_NOMEM, need, (uint32_t)heap_caps_get_free_size(MALLOC_CAP_8BIT),
            (uint32_t)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT));
  } else {
    s_cpj.oomNextMs = now + CPJ_OOM_RETRY_MS;
  }
}

static void cpjBuild();

// Walk 1: the reply's length and body CRC, and the bytes around every split point. Holds nothing.
// The first message's walk follows in this same step (see the job's header).
static void cpjMeasure() {
  const uint32_t now = millis();
  if (s_cpj.oomWaiting && (int32_t)(now - s_cpj.oomNextMs) < 0) return;

  CfgpWalk w;
  cfgpWalkBegin(w, s_cpj.D, nullptr, 0, 0);
  configPullWalk(w, s_cpj.peers);
  s_cpj.K    = 0;
  s_cpj.part = 1;
  s_cpj.L    = (uint32_t)w.len;   // after a lost line, a lower bound: it only picks cpjFail's empty reply
  if (w.lostTokens) {
    cpjOutOfMemory(now, 0);
    return;
  }
  s_cpj.oomWaiting = false;
  s_cpj.crc = w.crc;
  const uint16_t prevId = s_cpj.id;
  do { s_cpj.id = (uint16_t)esp_random(); } while (s_cpj.id == prevId);   // a restart must look new
  switch (cfgpPlan(w.len, s_cpj.partsOk, s_cpj.D)) {
    case CFGP_PLAN_LEGACY:
      s_cpj.state = CPJ_BUILD;
      cpjBuild();
      break;
    case CFGP_PLAN_PARTS:
      s_cpj.K     = (uint8_t)cfgpSplit(w.len, s_cpj.D, w.grid, s_cpj.back);
      s_cpj.state = CPJ_BUILD;
      if (debugMGMT) Serial.printf("[MGMT] Config pull to WCB%d: %lu chars in %u parts (id %04X)\n",
                                   s_cpj.requester, (unsigned long)s_cpj.L, (unsigned)s_cpj.K, s_cpj.id);
      cpjBuild();
      break;
    case CFGP_PLAN_NOPARTS:
      cpjFail(CFGP_E_NOPARTS, s_cpj.L, (uint32_t)CFGP_LEGACY_MAX, 0);
      break;
    default:   // CFGP_PLAN_TOOBIG
      cpjFail(CFGP_E_TOOBIG, s_cpj.L, (uint32_t)(CFGP_MAX_PARTS * s_cpj.D), CFGP_MAX_PARTS);
      break;
  }
}

// Walk k+1: build the next message - the legacy reply, or part `part` with its framing.
static void cpjBuild() {
  const uint32_t now = millis();
  if (s_cpj.oomWaiting && (int32_t)(now - s_cpj.oomNextMs) < 0) return;

  const bool   legacy = (s_cpj.K == 0);
  const size_t lo     = legacy ? 0 : cfgpSplitAt(s_cpj.part - 1, s_cpj.K, s_cpj.L, s_cpj.D, s_cpj.back);
  const size_t hi     = legacy ? s_cpj.L : cfgpSplitAt(s_cpj.part, s_cpj.K, s_cpj.L, s_cpj.D, s_cpj.back);
  char         hdr[CFGP_PART_HDR_MAX + 1] = "";
  const size_t hdrLen = legacy ? 0 : cfgpPartHeader(hdr, sizeof(hdr), s_cpj.id, s_cpj.part, s_cpj.K);
  const size_t msgLen = hdrLen + (hi - lo) + (legacy ? 0 : 1);   // + the closing '~'

  // ?DEBUG,PULLFAULT,OOM is injected HERE, at the malloc, so what runs is the real NOMEM branch.
  uint8_t *buf = s_cpj.faultOom ? nullptr : (uint8_t *)malloc(msgLen ? msgLen : 1);
  if (!buf) {
    cpjOutOfMemory(now, (uint32_t)msgLen);
    return;
  }

  memcpy(buf, hdr, hdrLen);
  CfgpWalk w;
  cfgpWalkBegin(w, 0, buf + hdrLen, lo, hi);
  configPullWalk(w, s_cpj.peers);
  // A lost line first: this walk runs with the buffer held, so it has less heap than the measure
  // walk had, and its short CRC would otherwise read as "config changed" on every try.
  if (w.lostTokens) {
    free(buf);
    cpjOutOfMemory(now, 0);
    return;
  }
  s_cpj.oomWaiting = false;
  if (w.len != s_cpj.L || w.crc != s_cpj.crc) {
    free(buf);
    if (s_cpj.restarts < CPJ_MAX_RESTARTS) {
      s_cpj.restarts++;
      s_cpj.state = CPJ_MEASURE;            // new id: the requester drops any parts it holds
      if (debugMGMT) Serial.printf("[MGMT] Config pull to WCB%d: the config changed between walks - "
                                   "starting over\n", s_cpj.requester);
      return;
    }
    cpjFail(CFGP_E_CHANGED, (uint32_t)s_cpj.restarts + 1, 0, 0);
    return;
  }
  if (!legacy) buf[msgLen - 1] = '~';
  s_cpj.buf    = buf;
  s_cpj.msgLen = (uint16_t)msgLen;
  cpjBeginMessage(CPM_REPLY);
}

static void cpjMessageDone() {
  cpjFreeBuf();
  switch (s_cpj.msgKind) {
    case CPM_REPLY:
      if (s_cpj.K == 0 || ++s_cpj.part > s_cpj.K) {
        if (debugMGMT) Serial.printf("[MGMT] Config pull to WCB%d sent (%lu chars)\n",
                                     s_cpj.requester, (unsigned long)s_cpj.L);
        cpjEnd();
      } else {
        s_cpj.state = CPJ_BUILD;
      }
      return;
    case CPM_ERROR:
      if (s_cpj.emptyAfterErr) {
        s_cpj.msgLen = 0;
        cpjBeginMessage(CPM_EMPTY);
      } else {
        cpjEnd();
      }
      return;
    default:
      cpjEnd();
      return;
  }
}

// One frag, at least CPJ_FRAG_GAP_MS after the previous one. All chunks of a message, then all of
// them again (pass 2: the relay dedups by chunkIdx, so a frame lost in one pass is recovered by the
// other), then the next message.
static void cpjSendOne() {
  if (millis() - s_cpjLastFragMs < CPJ_FRAG_GAP_MS) return;

  espnow_struct_config_frag frag;
  memset(&frag, 0, sizeof(frag));
  strncpy(frag.structPassword, espnowPassword, sizeof(frag.structPassword) - 1);
  frag.packetType   = s_cpj.pktType;
  frag.sourceWCB    = WCB_Number;
  frag.requesterWCB = s_cpj.requester;
  frag.sessionId    = s_cpj.session;
  frag.chunkIdx     = s_cpj.chunk;
  frag.totalChunks  = s_cpj.chunks;
  if (s_cpj.msgKind == CPM_REPLY) {
    // Straight from the buffer: memset already zeroed the struct, so payload[n] is '\0'.
    const size_t start = (size_t)s_cpj.chunk * CFGP_CHUNK_BYTES;
    const size_t left  = s_cpj.msgLen > start ? s_cpj.msgLen - start : 0;
    const size_t n     = left < CFGP_CHUNK_BYTES ? left : CFGP_CHUNK_BYTES;
    if (n) memcpy(frag.payload, s_cpj.buf + start, n);
  } else if (s_cpj.msgKind == CPM_ERROR) {
    cfgpErrorText(frag.payload, sizeof(frag.payload), s_cpj.err, s_cpj.errA, s_cpj.errB, s_cpj.errC);
  }                                          // CPM_EMPTY: one frag, empty payload - as before F13

  const esp_err_t r = wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&frag, sizeof(frag));
  s_cpjLastFragMs = millis();
  // NO_MEM is the driver's TX queue being full: nothing went on the air, so the same frag goes again
  // on a later call (>= 20 ms, as esp_now.h advises) without advancing.
  if (r == ESP_ERR_ESPNOW_NO_MEM && ++s_cpj.tries < CPJ_NOMEM_TRIES) return;
  if (r == ESP_OK) {
    s_cpjLastSession = s_cpj.session;
  } else {
    // Counted and passed over: pass 2 is this frag's second chance. A frag that fails in both
    // passes can never complete the session, so the job ends here with no ERROR - the requester
    // times out and asks again, which beats sending the rest of a message nobody can assemble.
    s_cpjSendErrors++;
    const uint16_t bit = (uint16_t)(1u << s_cpj.chunk);
    if (s_cpj.pass == 1 && (s_cpj.failMask & bit)) {
      Serial.printf("[MGMT] Config pull to WCB%d abandoned: frag %u/%u of session %04X failed to send in "
                    "both passes (err 0x%X, %lu send failures since boot). The requester will retry.\n",
                    s_cpj.requester, (unsigned)s_cpj.chunk + 1, (unsigned)s_cpj.chunks, s_cpj.session,
                    (unsigned)r, (unsigned long)s_cpjSendErrors);
      cpjEnd();
      return;
    }
    s_cpj.failMask |= bit;
  }
  if (debugMGMT) {
    if (s_cpj.msgKind == CPM_REPLY && s_cpj.K == 0)
      Serial.printf("[MGMT] Sent config frag %d/%d session %04X (pass %d)\n",
                    s_cpj.chunk + 1, s_cpj.chunks, s_cpj.session, s_cpj.pass + 1);
    else if (s_cpj.msgKind == CPM_REPLY)
      Serial.printf("[MGMT] Sent config part %u/%u frag %d/%d session %04X (pass %d)\n",
                    (unsigned)s_cpj.part, (unsigned)s_cpj.K, s_cpj.chunk + 1, s_cpj.chunks, s_cpj.session,
                    s_cpj.pass + 1);
    else
      Serial.printf("[MGMT] Sent config %s session %04X (pass %d)\n",
                    s_cpj.msgKind == CPM_ERROR ? cfgpErrName(s_cpj.err) : "empty reply", s_cpj.session,
                    s_cpj.pass + 1);
  }
  s_cpj.tries = 0;
  if (++s_cpj.chunk < s_cpj.chunks) return;
  s_cpj.chunk = 0;
  if (++s_cpj.pass < 2) return;
  cpjMessageDone();
}

// Called from loop(): advance the running job by one step. Never waits.
void serviceConfigPullJob() {
  switch (s_cpj.state) {
    case CPJ_MEASURE: cpjMeasure(); break;
    case CPJ_BUILD:   cpjBuild();   break;
    case CPJ_SEND:    cpjSendOne(); break;
    default:          break;
  }
}

// Target side: a CONFIG_REQ (partsOk false) or CONFIG_REQ_PARTS (partsOk true), from loop() via
// drainMgmtReqs. Starts a job, parks the request behind the running one, or drops a copy.
void handleConfigReqPacket(const uint8_t *data, bool partsOk) {
  espnow_struct_config_req pkt;
  memcpy(&pkt, data, sizeof(pkt));
  pkt.structPassword[sizeof(pkt.structPassword) - 1] = '\0';

  if (pkt.packetType != (partsOk ? PACKET_TYPE_CONFIG_REQ_PARTS : PACKET_TYPE_CONFIG_REQ)) return;
  if (pkt.targetWCB != WCB_Number) return;
  // The fixed fields, not String(a) != String(b): on an exhausted heap both Strings come back empty
  // and compare EQUAL, so that check passes any password.
  if (strncmp(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword)) != 0) return;

  // The relay sends each request 3 times (6 for ,P) to survive broadcast loss; answer only the first
  // of a burst. The window is shorter than the Wizard's retry interval, so a genuine retry is served.
  const uint8_t  r    = pkt.requesterWCB;
  const uint8_t  slot = cpjSlot(r);
  const uint32_t bit  = 1UL << slot;
  const uint32_t now  = millis();
  if ((s_cpjAcceptMask & bit) && (slot || s_cpjAccept0Who == r) && now - s_cpjAcceptMs[slot] < CPJ_DEDUP_MS) {
    if (debugMGMT) Serial.printf("[MGMT] Duplicate config request from WCB%d ignored\n", r);
    return;
  }
  if (s_cpj.state != CPJ_IDLE) {
    if (s_cpj.requester == r) {   // its reply is on the air already; a retry would only restart it
      if (debugMGMT) Serial.printf("[MGMT] Config request from WCB%d ignored: reply in progress\n", r);
      return;
    }
    // Another requester: park it and serve it when this job ends, as the old blocking handler did by
    // dequeuing it afterwards. A copy keeps its place in line unless it is a retry (older than the
    // dedup window), and a type-19 copy upgrades a parked type-5 one (19s are sent first).
    const bool fresh = !(s_cpjParkMask & bit) || (!slot && s_cpjPark0Who != r);
    if (fresh) {
      s_cpjParkMs[slot]   = now;
      s_cpjParkPartsMask &= ~bit;
    } else if (now - s_cpjParkMs[slot] >= CPJ_DEDUP_MS) {
      s_cpjParkMs[slot] = now;   // a retry, not a burst copy: its CPJ_PARK_MAX_MS starts over
    }
    s_cpjParkMask |= bit;
    if (partsOk) s_cpjParkPartsMask |= bit;
    if (!slot) s_cpjPark0Who = r;
    if (debugMGMT) Serial.printf("[MGMT] Config request from WCB%d parked behind WCB%d's reply\n",
                                 r, s_cpj.requester);
    return;
  }
  cpjStart(r, partsOk);
}

// ── Deferred MGMT output ────────────────────────────────────────────────────
// The five *FragPacket handlers all run on the WiFi task (espNowReceiveCallback dispatches
// them inline), and each ends by printing the reassembled result — up to 2912 bytes. UART0
// has no TX buffer (setTxBufferSize is only called for Serial1/Serial2), so Serial.printf does not return
// until every byte is on the wire: ~235 ms for a real 2.7 KB config. HAL locks are enabled,
// so the WiFi task holds the UART0 mutex for that whole window and any Serial.* from loop()
// on core 1 blocks behind it too. That is exactly what WCB_RemoteTerm.cpp:14-16 warns about
// ("caused the WiFi watchdog to fire and restart the board") — this was the one path still
// doing it. Reassembly stays here (it is cheap); only the delivery is handed to loop().
//
// SPSC ring: producer is the WiFi callback (all five handlers), consumer is drainMgmtOut() in
// loop(). Three slots — the Wizard serializes its pulls, so one would do in practice, but a
// stats reply landing on top of a config reply must not cost a line.
#define MGMT_OUT_SLOTS 3
#define MGMT_OUT_BUFSZ (MGMT_MAX_CHUNKS * (CONFIG_PAYLOAD_SIZE - 1) + 48)   // 2960
static char s_mgmtOut[MGMT_OUT_SLOTS][MGMT_OUT_BUFSZ];
// WCB_ConfigParts.h restates these as plain numbers so the host test can use it; pin them together.
static_assert(CFGP_CHUNK_BYTES == CONFIG_PAYLOAD_SIZE - 1, "WCB_ConfigParts.h chunk size != CONFIG_PAYLOAD_SIZE - 1");
static_assert(CFGP_MAX_CHUNKS == MGMT_MAX_CHUNKS, "WCB_ConfigParts.h chunk limit != MGMT_MAX_CHUNKS");
static_assert(sizeof("[MGMT:CFGPART,255]") - 1 + CFGP_MSG_MAX + 3 <= MGMT_OUT_BUFSZ,
              "a whole part line (tag + 2912 + CRLF + NUL) must fit one output slot");
static volatile uint8_t s_mgmtOutHead = 0;   // written by the WiFi task
static volatile uint8_t s_mgmtOutTail = 0;   // written by loop()
// Mux over the INDICES only, matching the etmAckQ ring above ("the mux makes push/pop
// mutually exclusive"). volatile alone orders the compiler, not the two cores. The slot
// payload is deliberately written and read OUTSIDE the lock: the producer owns its slot
// until it publishes head, the consumer owns its slot until it advances tail, and holding
// a spinlock across either a 2.9 KB snprintf or a blocking UART write would be far worse
// than the race it closes.
static portMUX_TYPE s_mgmtOutMux = portMUX_INITIALIZER_UNLOCKED;

// Every queued line carries its own CRLF, and drainMgmtOut() prints it with ONE write. On the UART
// that is atomic: HAL locks hold UART0 for a whole write, so another task's print can land between two
// lines but never inside one or between a line and its end - where Serial.println's second write used
// to leave room for, say, the WiFi task's "[ETM] WCBn came ONLINE" right after a part's closing '~'.
// Same bytes. The guarantee covers the UART ONLY: WCBSerial::write then tees the line into the
// WebSocket sink and the RTERM relay buffer a byte at a time, outside that lock (WCB_RemoteTerm.cpp),
// so on those transports another task's print can still land inside a line and cost the requester
// that line (a part fails its strict parse and is asked for again). Room for the CRLF and the NUL is
// kept whatever the body does.
static const size_t MGMT_OUT_TEXT_MAX = MGMT_OUT_BUFSZ - 3;

static bool mgmtOutReserve(uint8_t &head, uint8_t &next) {
  portENTER_CRITICAL(&s_mgmtOutMux);
  head = s_mgmtOutHead;
  next = (uint8_t)((head + 1) % MGMT_OUT_SLOTS);
  const bool full = (next == s_mgmtOutTail);
  portEXIT_CRITICAL(&s_mgmtOutMux);
  return !full;
}

static void mgmtOutPublish(uint8_t head, uint8_t next, size_t len) {
  char *slot = s_mgmtOut[head];
  if (len > MGMT_OUT_TEXT_MAX) len = MGMT_OUT_TEXT_MAX;
  slot[len]     = '\r';
  slot[len + 1] = '\n';
  slot[len + 2] = '\0';
  portENTER_CRITICAL(&s_mgmtOutMux);
  s_mgmtOutHead = next;              // publish only after the slot is fully written
  portEXIT_CRITICAL(&s_mgmtOutMux);
}

// Queue one already-reassembled MGMT line for loop() to print. Safe from the WiFi task.
static void mgmtQueueOut(const char *tag, uint8_t srcWCB, const char *body) {
  uint8_t head, next;
  if (!mgmtOutReserve(head, next)) return;   // loop() is behind — drop rather than block here

  const int n = snprintf(s_mgmtOut[head], MGMT_OUT_TEXT_MAX + 1, "[MGMT:%s,%d]%s", tag, (int)srcWCB, body);
  mgmtOutPublish(head, next, n < 0 ? 0 : (size_t)n);
}

// Queue "[MGMT:<tag>,<src>]" + the reassembled chunks straight from a relay session's chunk array:
// no String and no heap on the WiFi task. A heap-starved relay used to concatenate a String whose
// failed appends dropped chunks silently, and printed what was left as a well-formed line. `skip`
// leaves out the first bytes of chunk 0 (the 'E' of a pull error). The chunks are n NUL-padded rows
// of `stride` bytes (a flat pointer: a sketch-defined array type in the signature would break the
// .ino prototype generator). Returns the body length, or -1 when the ring is full and the line was
// dropped.
static int mgmtQueueOutChunks(const char *tag, uint8_t srcWCB, const char *chunks, size_t stride,
                              uint8_t n, size_t skip) {
  uint8_t head, next;
  if (!mgmtOutReserve(head, next)) return -1;

  char *slot = s_mgmtOut[head];
  int t = snprintf(slot, MGMT_OUT_TEXT_MAX + 1, "[MGMT:%s,%d]", tag, (int)srcWCB);
  size_t pos = t < 0 ? 0 : ((size_t)t > MGMT_OUT_TEXT_MAX ? MGMT_OUT_TEXT_MAX : (size_t)t);
  const size_t bodyStart = pos;
  for (uint8_t i = 0; i < n; i++) {
    const char *c   = chunks + (size_t)i * stride;
    size_t      len = strnlen(c, stride - 1);
    if (i == 0) { const size_t k = skip < len ? skip : len; c += k; len -= k; }
    if (len > MGMT_OUT_TEXT_MAX - pos) len = MGMT_OUT_TEXT_MAX - pos;
    memcpy(slot + pos, c, len);
    pos += len;
  }
  mgmtOutPublish(head, next, pos);
  return (int)(pos - bodyStart);
}

// Print any queued MGMT results. Called from loop(), where a blocking UART write is fine.
void drainMgmtOut() {
  for (;;) {
    portENTER_CRITICAL(&s_mgmtOutMux);
    const uint8_t tail  = s_mgmtOutTail;
    const bool    empty = (tail == s_mgmtOutHead);
    portEXIT_CRITICAL(&s_mgmtOutMux);
    if (empty) break;

    // Outside the lock — this is the blocking part. ONE write: the line and its CRLF together.
    Serial.write((const uint8_t *)s_mgmtOut[tail], strlen(s_mgmtOut[tail]));

    portENTER_CRITICAL(&s_mgmtOutMux);
    s_mgmtOutTail = (uint8_t)((tail + 1) % MGMT_OUT_SLOTS);   // free the slot only now
    portEXIT_CRITICAL(&s_mgmtOutMux);
  }
}

// ── Deferred status lines from the WiFi task ────────────────────────────────
// "[ETM] WCBn came ONLINE" is decided where the packet arrives, in espNowReceiveCallback on the WiFi
// task, and printed there it broke rule 11: on the UART it landed between the two writes of any
// Serial.println in loop() - between a ?backup section header and its chain, and between the harness's
// ;S0 echo and its CRLF - and the WebSocket and RTERM tees copy a line a byte at a time, so there it
// could land inside a chain or a pull part (docs/HIL_TEST_AUDIT.md F18). The callback queues the line;
// loop() prints it with ONE write, beside drainMgmtOut(). Its own ring, not the MGMT one: that holds
// three config-sized slots and drops when full, and a fleet powering up sends a burst of these. Same
// SPSC scheme as the MGMT ring (the mux guards the indices; a slot is written before head moves on).
// .bss comes out of the heap's DRAM (rule 14), so the slots are sized to the longest line: "[ETM] WCB255 came
// ONLINE (boot) (src MAC: 02:05:4B:00:00:FF)" is 60 characters, 63 with CRLF and NUL. Six slots: loop() drains them
// every pass, so they fill only while it is busy (a ?backup, a blocking soft-port write) and peers boot together.
#define STATUS_OUT_SLOTS 6
#define STATUS_OUT_BUFSZ 64
static char s_statusOut[STATUS_OUT_SLOTS][STATUS_OUT_BUFSZ];
static volatile uint8_t  s_statusOutHead  = 0;   // written by the WiFi task
static volatile uint8_t  s_statusOutTail  = 0;   // written by loop()
static volatile uint32_t s_statusOutDrops = 0;   // lines the full ring could not take; reported by loop()
static portMUX_TYPE s_statusOutMux = portMUX_INITIALIZER_UNLOCKED;

// Queue one printf-formatted status line (no newline: it gets CRLF) for loop(). Safe from the WiFi
// task: no heap (integer and string formats only), no print, and a full ring drops the line and
// counts it instead of waiting.
static void statusQueueOut(const char *fmt, ...) {
  portENTER_CRITICAL(&s_statusOutMux);
  const uint8_t head = s_statusOutHead;
  const uint8_t next = (uint8_t)((head + 1) % STATUS_OUT_SLOTS);
  const bool    full = (next == s_statusOutTail);
  if (full) s_statusOutDrops++;
  portEXIT_CRITICAL(&s_statusOutMux);
  if (full) return;
  char *slot = s_statusOut[head];
  va_list ap;
  va_start(ap, fmt);
  const int n = vsnprintf(slot, STATUS_OUT_BUFSZ - 2, fmt, ap);   // room kept for the CRLF
  va_end(ap);
  size_t len = n < 0 ? 0 : (size_t)n;
  if (len > STATUS_OUT_BUFSZ - 3) len = STATUS_OUT_BUFSZ - 3;
  slot[len]     = '\r';
  slot[len + 1] = '\n';
  slot[len + 2] = '\0';
  portENTER_CRITICAL(&s_statusOutMux);
  s_statusOutHead = next;              // publish only after the slot is fully written
  portEXIT_CRITICAL(&s_statusOutMux);
}

// Print any queued status lines, each line and its CRLF in one write. Called from loop().
void drainStatusOut() {
  for (;;) {
    portENTER_CRITICAL(&s_statusOutMux);
    const uint8_t tail  = s_statusOutTail;
    const bool    empty = (tail == s_statusOutHead);
    portEXIT_CRITICAL(&s_statusOutMux);
    if (empty) break;
    Serial.write((const uint8_t *)s_statusOut[tail], strlen(s_statusOut[tail]));
    portENTER_CRITICAL(&s_statusOutMux);
    s_statusOutTail = (uint8_t)((tail + 1) % STATUS_OUT_SLOTS);
    portEXIT_CRITICAL(&s_statusOutMux);
  }
  if (s_statusOutDrops) {
    portENTER_CRITICAL(&s_statusOutMux);
    const uint32_t n = s_statusOutDrops;
    s_statusOutDrops = 0;
    portEXIT_CRITICAL(&s_statusOutMux);
    Serial.printf("[ETM] %lu status line(s) dropped - more peers came online at once than the queue holds\n",
                  (unsigned long)n);
  }
}

// Relay side: a CONFIG_FRAG (type 6, a whole config) or CONFIG_PART (type 18, one part or a pull
// error) frag. Reassemble, and queue the line for loop() when the session is complete. Runs on the
// WiFi task, so the type-18 path prints nothing and touches no heap; the type-6 debug lines are the
// old ones, behind debugMGMT.
//
// ONE session, keyed on (sessionId, packetType, sourceWCB). A frag that differs in any of the three
// starts a new session - except a type-18 frag while a type-6 reply is live (a frag within the last
// CONFIG_PART_YIELD_MS): that part frag is dropped. A legacy reply always wins: an older Wizard can
// complete it and cannot use a part, while the newer Wizard asks for the lost part again. Keyed on
// the sessionId alone, two replies meeting here could be spliced, and part text could come out under
// [MGMT:CONFIG,n] - which every Wizard before F13 stores as the board's config, unchecked.
#define CONFIG_PART_YIELD_MS 200

void handleConfigFragPacket(const uint8_t *data) {
  espnow_struct_config_frag pkt;
  memcpy(&pkt, data, sizeof(pkt));
  pkt.structPassword[sizeof(pkt.structPassword) - 1] = '\0';

  // The fixed fields, not String(a) != String(b): on an exhausted heap both Strings come back empty
  // and compare EQUAL, so that check passes any password.
  if (strncmp(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword)) != 0) return;
  if (pkt.requesterWCB != WCB_Number) return;
  if (pkt.totalChunks == 0 || pkt.totalChunks > MGMT_MAX_CHUNKS) return;  // forged/corrupt: keep expectedMask sane
  if (pkt.chunkIdx >= MGMT_MAX_CHUNKS || pkt.chunkIdx >= pkt.totalChunks) return;
  const bool part = (pkt.packetType == PACKET_TYPE_CONFIG_PART);

  // The target sends every message in two passes for loss resilience. Once a session has been
  // fully reassembled and delivered, ignore any leftover frags bearing that same sessionId (the
  // second pass) so we don't deliver it twice or start a stray never-completing session. (0 means
  // "none".) One value is enough: a target never sends the same sessionId twice in a row
  // (cfgpSessionId), so each part - its own session - gets through.
  static uint16_t lastDeliveredSession = 0;
  if (lastDeliveredSession != 0 && pkt.sessionId == lastDeliveredSession) return;

  // Start or continue pull session
  const bool same = pullSession.active && pullSession.sessionId == pkt.sessionId &&
                    pullSession.packetType == pkt.packetType && pullSession.sourceWCB == pkt.sourceWCB;
  if (!same) {
    if (part && pullSession.active && pullSession.packetType != PACKET_TYPE_CONFIG_PART &&
        millis() - pullSession.lastActivityMs < CONFIG_PART_YIELD_MS)
      return;                                  // a live legacy reply wins; the part is asked for again
    memset(&pullSession, 0, sizeof(pullSession));
    pullSession.sourceWCB      = pkt.sourceWCB;
    pullSession.sessionId      = pkt.sessionId;
    pullSession.totalChunks    = pkt.totalChunks;
    pullSession.packetType     = pkt.packetType;
    pullSession.lastActivityMs = millis();
    pullSession.active         = true;
    if (debugMGMT && !part) Serial.printf("[MGMT] Config pull session %04X from WCB%d (%d chunks)\n",
                                          pkt.sessionId, pkt.sourceWCB, pkt.totalChunks);
  }

  if (!(pullSession.receivedMask & (1 << pkt.chunkIdx))) {
    strncpy(pullSession.chunks[pkt.chunkIdx], pkt.payload, CONFIG_PAYLOAD_SIZE);
    pullSession.chunks[pkt.chunkIdx][CONFIG_PAYLOAD_SIZE] = '\0';
    pullSession.receivedMask |= (1 << pkt.chunkIdx);
    if (debugMGMT && !part) Serial.printf("[MGMT] Config frag %d/%d received (session %04X)\n",
                                          pkt.chunkIdx + 1, pkt.totalChunks, pkt.sessionId);
  }
  pullSession.lastActivityMs = millis();

  // Reassemble and deliver when all chunks are in - straight from the chunk array into the output
  // slot (mgmtQueueOutChunks), before the session is wiped. Printed by drainMgmtOut() in loop(),
  // always, regardless of debugMGMT.
  uint16_t expectedMask = (uint16_t)((1 << pkt.totalChunks) - 1);
  if (pullSession.receivedMask == expectedMask) {
    const uint8_t srcWCB = pullSession.sourceWCB;
    lastDeliveredSession = pkt.sessionId;   // suppress the redundant second pass
    int len = -1;
    if (!part) {
      len = mgmtQueueOutChunks("CONFIG", srcWCB, (const char *)pullSession.chunks, sizeof(pullSession.chunks[0]),
                               pkt.totalChunks, 0);
    } else if (pullSession.chunks[0][0] == 'P') {
      len = mgmtQueueOutChunks("CFGPART", srcWCB, (const char *)pullSession.chunks, sizeof(pullSession.chunks[0]),
                               pkt.totalChunks, 0);
    } else if (pullSession.chunks[0][0] == 'E') {
      len = mgmtQueueOutChunks("CFGERR", srcWCB, (const char *)pullSession.chunks, sizeof(pullSession.chunks[0]),
                               pkt.totalChunks, 1);
    }                                       // any other type-18 body: not ours to print - dropped
    memset(&pullSession, 0, sizeof(pullSession));
    if (debugMGMT && !part) Serial.printf("[MGMT] Config pull complete for WCB%d (%d chars)\n", srcWCB, len);
  }
}

// ── Shared helper: fragment a result and send it back via ESP-NOW ─────────────
static const uint32_t RESULT_PASS_GAP_MS = 100;   // between sendResultFrags' two passes

// `len` bytes of one reply, produced a chunk at a time by fill(at, n, out) - so a reply built of pieces (a part header
// and a window of a held result, or a sequence's key and its value) is never copied into one buffer first. At most
// MGMT_MAX_CHUNKS chunks: the callers check (sendResultFrags, sendResultPart).
static void sendResultFragsFill(size_t len, const std::function<void(size_t at, size_t n, char *out)> &fill,
                                uint8_t requesterWCB, uint8_t fragPacketType) {
  const size_t chunkStride = CONFIG_PAYLOAD_SIZE - 1;  // 182 usable bytes per chunk
  const int    totalChunks = len ? (int)((len + chunkStride - 1) / chunkStride) : 1;
  if (totalChunks > MGMT_MAX_CHUNKS) return;
  uint16_t sessionId = (uint16_t)random(1, 0xFFFF);   // [1..0xFFFE] — avoid both frag-dedup sentinels (0 = "no session", 0xFFFF = ring-buffer init)
  // Two passes, as a config pull's reply has (HIL_FIX_TRACKER #109): the frags are unacknowledged broadcasts, and one
  // lost frag lost the whole STATS, ETM,CHAR or sequence reply (inv.dedup, ncmesh.mgmt_etm_char). A relay fills a gap
  // from the second pass and drops the rest of it once the session is delivered (handle*FragPacket, WcbMgmt's
  // lastDeliveredSession); RESULT_PASS_GAP_MS keeps one burst of interference from taking both copies of a frag.
  for (int pass = 0; pass < 2; pass++) {
    if (pass) delay(RESULT_PASS_GAP_MS);
    for (int i = 0; i < totalChunks; i++) {
      espnow_struct_config_frag frag;
      memset(&frag, 0, sizeof(frag));
      strncpy(frag.structPassword, espnowPassword, sizeof(frag.structPassword) - 1);
      frag.packetType   = fragPacketType;
      frag.sourceWCB    = WCB_Number;
      frag.requesterWCB = requesterWCB;
      frag.sessionId    = sessionId;
      frag.chunkIdx     = (uint8_t)i;
      frag.totalChunks  = (uint8_t)totalChunks;
      const size_t at = (size_t)i * chunkStride;
      const size_t n  = len - at < chunkStride ? len - at : chunkStride;
      if (n) fill(at, n, frag.payload);    // memset left the rest of the payload NUL
      wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&frag, sizeof(frag));
      delay(20);
    }
  }
  if (debugMGMT) Serial.printf("[MGMT] Sent result frags (%d chunks, type %d) to WCB%d\n",
                                totalChunks, fragPacketType, requesterWCB);
}

void sendResultFrags(const String &data, uint8_t requesterWCB, uint8_t fragPacketType) {
  const int chunkStride = CONFIG_PAYLOAD_SIZE - 1;  // 182 usable bytes per chunk
  int totalLen    = data.length();
  int totalChunks = max(1, (totalLen + chunkStride - 1) / chunkStride);
  if (totalChunks > MGMT_MAX_CHUNKS) {
    // UNGATED. This used to be behind debugMGMT (off by default), so an oversized result — a
    // ?MGMT,STATS or ?MGMT,ETM on a large fleet, or a config with many stored variables — simply
    // produced nothing at all, and the requesting end waited out its timeout with no clue why.
    // Send a short in-band error instead of silence so the operator sees the cause. Only a requester that
    // predates results in parts gets here now (WCB_ResultWire.h): it gets what it always got (Greg, 2026-10-23).
    Serial.printf("[MGMT] Result too large to relay: %d chars needs %d chunks, max %d (%d chars).\n",
                  totalLen, totalChunks, MGMT_MAX_CHUNKS, MGMT_MAX_CHUNKS * chunkStride);
    String err = "[ERROR] Result too large to relay (" + String(totalLen) + " chars, max " +
                 String(MGMT_MAX_CHUNKS * chunkStride) + "). Reduce stored variables/sequences "
                 "or query this board directly.";
    // Recurse ONCE with a message that provably fits, so the requester gets a real answer.
    if (err.length() <= (unsigned)(MGMT_MAX_CHUNKS * chunkStride))
      sendResultFrags(err, requesterWCB, fragPacketType);
    return;
  }
  const char *p = data.c_str();
  sendResultFragsFill((size_t)totalLen, [p](size_t at, size_t n, char *out) { memcpy(out, p + at, n); },
                      requesterWCB, fragPacketType);
}

// ── Results in parts: the target (WCB_ResultWire.h, docs/MGMT_RELAY.md §10) ─────
// A ?MGMT,STATS or ?MGMT,ETM,CHAR result that does not fit one reply goes, to a requester that asked for parts, a part
// per request. A STATS or ETM result is a moment's numbers: built again for every part, the parts would not agree, so
// it is HELD, as built (the String the old reply was sent from), for the requester to page through, and dropped once
// nobody asked for a part of it for JOB_IDLE_MS (serviceResultJobs). One per kind, so a STATS pull never costs an ETM
// pull its result. A stored sequence is not held: it is read from the store again for every part, and the CRC in every
// header says when it changed. The bound: a held ?STATS is at most 6,587 bytes (19 peers, a special peer and 20
// reported rows, every counter at 2^32-1), an ETM result at most 5,212 (19 peers in 3 phases, 5-digit latencies) - the
// String the old reply was built in too, now held for the few seconds the requester pages through it.
static uint16_t s_resultPartD = 0;      // ?DEBUG,RESULTPART (RAM only): part data size; 0 = rparts::PART_DATA
void resultSetPartSize(uint16_t d) { s_resultPartD = d; }
static size_t resultPartData() { return s_resultPartD ? s_resultPartD : rparts::PART_DATA; }

struct ResultJob {
  String   text;          // the result, as built
  uint8_t  requester;
  uint16_t id;            // 0 = nothing held
  uint8_t  parts;
  uint32_t crc;
  uint32_t lastMs;        // the last part sent
  int      lastPart;      // ...and which, for the dedup
};
static ResultJob s_rjob[2];   // [0] ?STATS, [1] ETM characterization
// An index, not a ResultJob&: the .ino prototype generator would emit a prototype naming the struct above it.
static int resultJobOf(uint8_t kind) { return kind == rparts::KIND_ETM ? 1 : 0; }
static const char *resultKindName(uint8_t kind) {
  return kind == rparts::KIND_STATS ? "Stats" : kind == rparts::KIND_ETM ? "ETM characterization" : "Sequence";
}

static void resultJobDrop(int i) {
  ResultJob &j = s_rjob[i];
  stringRelease(j.text);  // gives the buffer back (j.text = String() did not)
  j.id = 0;
  j.parts = 0;
}

// loop(): drop a held result nobody asked a part of for JOB_IDLE_MS.
void serviceResultJobs() {
  for (int i = 0; i < 2; i++) {
    const ResultJob &j = s_rjob[i];
    if (j.id && millis() - j.lastMs > rparts::JOB_IDLE_MS) {
      if (debugMGMT) Serial.printf("[MGMT] Held result %04X for WCB%d dropped: no part asked for %lu s\n", j.id,
                                   j.requester, (unsigned long)(rparts::JOB_IDLE_MS / 1000));
      resultJobDrop(i);
    }
  }
}

// Part `part` of t, under its header, as one reply of `type`.
static bool sendResultPart(const rparts::Text &t, bool lines, uint16_t id, unsigned parts, uint32_t crc, unsigned part,
                           uint8_t requester, uint8_t type) {
  size_t lo = 0, hi = 0;
  if (!rparts::partRange(t, resultPartData(), lines, part, lo, hi)) return false;
  const rparts::Header h = { id, part, parts, (unsigned)t.len(), crc };
  char hdr[rparts::HEADER_MAX + 1];
  const int hn = rparts::formatHeader(hdr, sizeof(hdr), h);
  if (hn < 0) return false;
  const size_t hl = (size_t)hn;
  sendResultFragsFill(hl + (hi - lo), [&](size_t at, size_t n, char *out) {
    if (at < hl) {                                  // the header's tail, then the data
      const size_t k = hl - at < n ? hl - at : n;
      memcpy(out, hdr + at, k);
      out += k;
      n -= k;
      at = hl;
    }
    if (n) t.copy(lo + (at - hl), n, out);
  }, requester, type);
  if (debugMGMT) Serial.printf("[MGMT] %s part %u of %u (%u bytes) sent to WCB%d\n",
                               type == PACKET_TYPE_SEQVAL_PART ? "Sequence"
                               : type == PACKET_TYPE_ETM_PART ? "ETM characterization" : "Stats",
                               part + 1, parts, (unsigned)(hi - lo), requester);
  return true;
}

// A STATS or ETM result for `requester`: whole when it fits one reply or the requester cannot take parts (the old
// reply: sendResultFrags, the [ERROR] text past one reply); else held, and part 0 sent.
static void sendResultWholeOrHold(uint8_t kind, String &result, uint8_t requester, bool parts) {
  const uint8_t whole = rparts::wholeType(kind);
  const size_t  D     = resultPartData();
  if (!parts || rparts::fitsOneReply(result.length(), D)) {
    sendResultFrags(result, requester, whole);
    return;
  }
  ResultJob &j = s_rjob[resultJobOf(kind)];
  resultJobDrop(resultJobOf(kind));                 // a newer result replaces a held one
  const unsigned n = rparts::partCount(rparts::Text(result.c_str(), result.length()), D, true);
  if (n == 0 || result.length() > rparts::LEN_MAX) {   // past what a requester takes: no result is near it
    sendResultFrags(result, requester, whole);
    return;
  }
  j.text      = std::move(result);
  j.requester = requester;
  do { j.id = (uint16_t)esp_random(); } while (j.id == 0);
  j.parts     = (uint8_t)n;
  j.crc       = rparts::Text(j.text.c_str(), j.text.length()).crc();
  if (debugMGMT) Serial.printf("[MGMT] %s result for WCB%d: %u chars in %u parts (id %04X)\n", resultKindName(kind),
                               requester, (unsigned)j.text.length(), n, j.id);
  sendResultPart(rparts::Text(j.text.c_str(), j.text.length()), true, j.id, j.parts, j.crc, 0, requester,
                 rparts::partType(kind));
  j.lastPart = 0;
  j.lastMs   = millis();
}

// ── Target side: STATS_REQ (7, one reply) and RESULT_REQ (30, parts) → ?STATS ──
// A requester sends the parts request three times and the old one once behind it (handleMgmtStatsRequest, WcbMgmt): a
// repeat from the same requester within DEDUP_MS of the END of the answer is a copy, whichever kind it is. An old
// relay sends one 7, which this answers as it always did.
static void answerStats(uint8_t requester, bool parts) {
  static uint32_t lastMs   = 0;
  static uint8_t  lastFrom = 0;
  if (requester == lastFrom && millis() - lastMs < rparts::DEDUP_MS) {
    if (debugMGMT) Serial.printf("[MGMT] Duplicate stats request from WCB%d ignored\n", requester);
    return;
  }
  lastFrom = requester;
  lastMs   = millis();
  if (debugMGMT) Serial.printf("[MGMT] Stats request from WCB%d\n", requester);
  String result = buildStatsString();
  sendResultWholeOrHold(rparts::KIND_STATS, result, requester, parts);
  lastMs = millis();   // the window runs from the end of the answer
}

void handleStatsReqPacket(const uint8_t *data) {
  espnow_struct_config_req pkt;
  memcpy(&pkt, data, sizeof(pkt));
  pkt.structPassword[sizeof(pkt.structPassword) - 1] = '\0';
  if (strncmp(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword)) != 0) return;
  if (pkt.targetWCB != WCB_Number) return;
  answerStats(pkt.requesterWCB, false);
}

void handleETMReqFrom(uint8_t requester, bool parts);   // with handleETMReqPacket, below

// Part `part` of the result held under `id`. A request for a result no longer held (dropped idle, or replaced by a newer
// one) gets no answer: the requester asks again, and then says the part never came.
static void answerResultPart(uint8_t requester, uint8_t kind, uint16_t id, unsigned part) {
  ResultJob &j = s_rjob[resultJobOf(kind)];
  if (!j.id || j.id != id || j.requester != requester || part >= j.parts) {
    if (debugMGMT) Serial.printf("[MGMT] %s part %u of %04X for WCB%d: not held here - not answered\n",
                                 resultKindName(kind), part + 1, id, requester);
    return;
  }
  if ((int)part == j.lastPart && millis() - j.lastMs < rparts::DEDUP_MS) {
    if (debugMGMT) Serial.printf("[MGMT] Duplicate %s part request from WCB%d ignored\n", resultKindName(kind),
                                 requester);
    return;
  }
  if (debugMGMT) Serial.printf("[MGMT] %s request from WCB%d (part %u)\n", resultKindName(kind), requester, part + 1);
  sendResultPart(rparts::Text(j.text.c_str(), j.text.length()), true, j.id, j.parts, j.crc, part, requester,
                 rparts::partType(kind));
  j.lastPart = (int)part;
  j.lastMs   = millis();
}

void handleResultReqPacket(const uint8_t *data) {
  espnow_struct_result_req pkt;
  memcpy(&pkt, data, sizeof(pkt));
  pkt.structPassword[sizeof(pkt.structPassword) - 1] = '\0';
  if (strncmp(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword)) != 0) return;
  if (pkt.targetWCB != WCB_Number) return;
  if (pkt.kind != rparts::KIND_STATS && pkt.kind != rparts::KIND_ETM) return;
  if (pkt.id == 0) {
    if (pkt.part != 0) return;
    if (pkt.kind == rparts::KIND_STATS) answerStats(pkt.requesterWCB, true);
    else                                handleETMReqFrom(pkt.requesterWCB, true);
    return;
  }
  answerResultPart(pkt.requesterWCB, pkt.kind, pkt.id, pkt.part);
}

// ── Target side: SEQ_REQ / SEQ_PAGE_REQ → send this board's sequence NAMES back ──────
// Walks the sequence store's keys (names only) and fragments the reply back to the requester
// (buildSequenceNamesReply): the whole list as type 14 when it fits one reply, else the page asked
// for as type 29 to a page request, and nothing to an old request (13). Deferred out of the WiFi
// callback via enqueueMgmtReq like its peers. `page` < 0: an old request.
static void answerSeqNames(uint8_t requester, int page) {
  // The requester sends each request 3x (handleMgmtSeqRequest; a page-0 request also sends three
  // type-13 copies behind its three type-28 ones, for an older target) because a first broadcast frame
  // is routinely dropped on a busy mesh. Without a dedup window that would fire several full
  // fragmented responses. Keyed on (requester, page), an old request counting as page 0, so a
  // requester walking the pages back to back is never mistaken for a retry of the page before; and
  // timed from the END of the answer, so the copies queued while it was sent (a full page takes
  // ~0.75 s, two passes) are still copies. Shorter than any sane retry interval, so a genuine retry is
  // still answered.
  static uint32_t lastSeqReqMs   = 0;
  static uint8_t  lastSeqReqFrom = 0;
  static int      lastSeqReqPage = 0;
  const int key = page < 0 ? 0 : page;
  uint32_t nowMs = millis();
  if (requester == lastSeqReqFrom && key == lastSeqReqPage && (nowMs - lastSeqReqMs) < 1500) {
    if (debugMGMT) Serial.printf("[MGMT] Duplicate seq request from WCB%d ignored\n", requester);
    return;
  }
  lastSeqReqFrom = requester;
  lastSeqReqPage = key;
  lastSeqReqMs   = nowMs;

  if (debugMGMT) {
    if (page > 0) Serial.printf("[MGMT] Sequence-names request from WCB%d (page %d)\n", requester, page);
    else          Serial.printf("[MGMT] Sequence-names request from WCB%d\n", requester);
  }
  String       reply;
  uint8_t      type = 0;
  SeqNamesInfo info;
  const int rc = buildSequenceNamesReply(page, reply, type, info);
  if (rc == SEQN_UNREAD) {
    // The store could not be read right now (it will not mount on a low heap). No answer rather than a wrong one
    // (a WCB_Client reads any reply as an inventory): clearing the dedup lets the requester's retry be answered.
    Serial.printf("[MGMT] Could not read the sequence store for WCB%d's request - not answered\n", requester);
    lastSeqReqFrom = 0;
    return;
  }
  if (rc == SEQN_NOFIT) {
    // An old requester (WCB firmware before paged names, WCB_Client up to 1.18.1) cannot page, so it gets what it always
    // got for a list this long: sendResultFrags' "[ERROR] Result too large to relay" text, which a WCB relay prints for
    // the operator (Greg, 2026-10-23: keep the error). A WCB_Client that old reads it as an empty list; 1.19.0 drops it.
    const unsigned whole = seqn::wholeLen(info.count, info.keyBytes);
    const unsigned cap   = MGMT_MAX_CHUNKS * (CONFIG_PAYLOAD_SIZE - 1);
    Serial.printf("[MGMT] Result too large to relay: %u chars needs %u chunks, max %d (%u chars). WCB%d asked for the "
                  "sequence names in one reply; a requester that predates paged names cannot read %u names.\n", whole,
                  (whole + CONFIG_PAYLOAD_SIZE - 2) / (CONFIG_PAYLOAD_SIZE - 1), MGMT_MAX_CHUNKS, cap, requester,
                  info.count);
    sendResultFrags("[ERROR] Result too large to relay (" + String(whole) + " chars, max " + String(cap) +
                    "). Reduce stored variables/sequences or query this board directly.", requester, PACKET_TYPE_SEQ_FRAG);
    lastSeqReqMs = millis();
    return;
  }
  sendResultFrags(reply, requester, type);
  lastSeqReqMs = millis();   // the window runs from the end of the answer (above)
}

void handleSeqReqPacket(const uint8_t *data) {
  espnow_struct_config_req pkt;
  memcpy(&pkt, data, sizeof(pkt));
  pkt.structPassword[sizeof(pkt.structPassword) - 1] = '\0';
  if (strncmp(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword)) != 0) return;
  if (pkt.targetWCB != WCB_Number) return;
  answerSeqNames(pkt.requesterWCB, -1);
}

void handleSeqPageReqPacket(const uint8_t *data) {
  espnow_struct_seqpage_req pkt;
  memcpy(&pkt, data, sizeof(pkt));
  pkt.structPassword[sizeof(pkt.structPassword) - 1] = '\0';
  if (strncmp(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword)) != 0) return;
  if (pkt.targetWCB != WCB_Number) return;
  answerSeqNames(pkt.requesterWCB, pkt.page);
}

// ── Target side: SEQVAL_REQ (15) and SEQVAL_PART_REQ (31) → ONE sequence's value back ──
// The reply is always "<key>,<status>,<value>", so the requester can match the answer to its request and tell the
// outcomes apart:
//   OK       — value follows
//   NOTFOUND — no such key (value empty)
//   TOOBIG   — the value does not fit one reply, and the requester cannot take parts (value empty)
//
// TOOBIG is reported EXPLICITLY rather than dropped. Silent overflow is precisely what made the config-pull path
// unusable for sequences, and reintroducing it here would recreate the bug this whole feature exists to route around.
// A requester that asks with SEQVAL_PART_REQ (WCB_ResultWire.h) never gets it: a value that does not fit one reply goes
// to it a part per request, type 34, each read from the store again (nothing held between parts; the CRC in every
// header says when the value changed under the pull). `part` < 0: an old request.
static void answerSeqVal(uint8_t requester, const String &key, int part) {
  // Dedup a repeat of the SAME (key, part) from the SAME requester, matching the burst the requester sends (an old
  // request counts as part 0, so the 15s sent behind the 31s are copies). Keyed on the key too, so a consumer walking a
  // name list back to back (get "wave", then "park") is never mistaken for a retry of the previous one. Timed from the
  // request, as it always was: the longest answer (16 frags, two passes) takes about 0.75 s, so the copies queued
  // behind it are still inside the window when they are read.
  static uint32_t lastSeqValMs   = 0;
  static uint8_t  lastSeqValFrom = 0;
  static int      lastSeqValPart = 0;
  static String   lastSeqValKey  = "";
  const int slot = part < 0 ? 0 : part;
  if (requester == lastSeqValFrom && slot == lastSeqValPart && key == lastSeqValKey &&
      (millis() - lastSeqValMs) < rparts::DEDUP_MS) {
    if (debugMGMT) Serial.printf("[MGMT] Duplicate seq-value request '%s' from WCB%d ignored\n", key.c_str(), requester);
    return;
  }
  lastSeqValFrom = requester;
  lastSeqValKey  = key;
  lastSeqValPart = slot;
  lastSeqValMs   = millis();

  // seqStoreGet answers NOTFOUND for a key longer than SEQ_KEY_MAX_LEN (never stored; NVS would match its first
  // 15 characters) and for the NVS layout's own records. A store it could not read makes no answer: a WCB_Client
  // reads any status it does not know as NOTFOUND, and clearing the dedup lets the requester's retry be answered.
  String value;
  const int got = seqStoreGet(key, value);
  if (got < 0) {
    Serial.printf("[MGMT] Could not read sequence '%s' for WCB%d (%s) - not answered\n", key.c_str(), requester,
                  seqStoreError(got));
    lastSeqValFrom = 0;
    return;
  }

  String reply;
  if (got == SEQ_NOTFOUND) {
    reply = key + ",NOTFOUND,";
  } else {
    const String head = key + ",OK,";
    const rparts::Text t(head.c_str(), head.length(), value.c_str(), value.length());
    const size_t D = resultPartData();
    if (part >= 0 && !rparts::fitsOneReply(t.len(), D)) {
      // Parts. A part past the last (the value shrank since part 0) is answered with part 0 of what is stored now: its
      // CRC differs, so the requester starts over.
      const unsigned n = rparts::partCount(t, D, false);
      if (n == 0) return;                           // past 99 parts: no value is near it (3,999 characters at most)
      if (debugMGMT) Serial.printf("[MGMT] Sequence-value request '%s' from WCB%d (part %d of %u)\n", key.c_str(),
                                   requester, part + 1, n);
      sendResultPart(t, false, 0, n, t.crc(), (unsigned)part < n ? (unsigned)part : 0, requester,
                     PACKET_TYPE_SEQVAL_PART);
      return;
    }
    // One reply: budget check BEFORE sending, since sendResultFrags refuses anything over MGMT_MAX_CHUNKS. Only an old
    // request (or the test part size) can be over it here.
    const int maxPayload = MGMT_MAX_CHUNKS * (CONFIG_PAYLOAD_SIZE - 1);
    if ((int)t.len() > maxPayload) {
      Serial.printf("[MGMT] Sequence '%s' is %d chars — too large to relay (max %d)\n",
                    key.c_str(), value.length(), maxPayload - (int)key.length() - 4);
      reply = key + ",TOOBIG,";
    } else {
      reply = head + value;
    }
  }

  if (debugMGMT) Serial.printf("[MGMT] Sequence-value request '%s' from WCB%d (%d chars)\n",
                               key.c_str(), requester, reply.length());
  sendResultFrags(reply, requester, PACKET_TYPE_SEQVAL_FRAG);
}

void handleSeqValReqPacket(const uint8_t *data) {
  espnow_struct_seqval_req pkt;
  memcpy(&pkt, data, sizeof(pkt));
  pkt.structPassword[sizeof(pkt.structPassword) - 1] = '\0';
  pkt.key[sizeof(pkt.key) - 1] = '\0';
  if (strncmp(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword)) != 0) return;
  if (pkt.targetWCB != WCB_Number) return;
  String key = String(pkt.key);
  key.trim();
  if (key.length() == 0) return;
  answerSeqVal(pkt.requesterWCB, key, -1);
}

void handleSeqValPartReqPacket(const uint8_t *data) {
  espnow_struct_seqvalpart_req pkt;
  memcpy(&pkt, data, sizeof(pkt));
  pkt.structPassword[sizeof(pkt.structPassword) - 1] = '\0';
  if (strncmp(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword)) != 0) return;
  if (pkt.targetWCB != WCB_Number) return;
  char k[sizeof(pkt.key) + 1];
  memcpy(k, pkt.key, sizeof(pkt.key));
  k[sizeof(pkt.key)] = '\0';                        // a 15-character key fills the field with no NUL
  String key = String(k);
  key.trim();
  if (key.length() == 0) return;
  answerSeqVal(pkt.requesterWCB, key, pkt.part);
}

// ── Target side: ETM_REQ (8) / RESULT_REQ kind ETM (30) → start ETM char, results sent in printETMCharResults ──
// The requester sends the parts request three times and the old one once behind it; the copies reach a run that is
// already going for the same requester and are dropped quietly. A parts request among them marks the run's result for
// parts (the first copy may have been an old one): sendHeldETMCharResult sends it whole or held for parts.
void handleETMReqFrom(uint8_t requester, bool parts) {
  // A copy: the run this requester started is going, or was refused a moment ago (answering every copy of a refused
  // one sent the requester the refusal four times).
  static uint32_t refusedMs   = 0;
  static uint8_t  refusedFrom = 0;
  if ((etmCharRunning && requester == etmCharRelayRequesterWCB) ||
      (requester == refusedFrom && millis() - refusedMs < rparts::DEDUP_MS)) {
    if (etmCharRunning && parts) etmCharRelayParts = true;
    if (debugMGMT) Serial.printf("[MGMT] Duplicate ETM char request from WCB%d ignored\n", requester);
    return;
  }
  if (debugMGMT) Serial.printf("[MGMT] ETM char request from WCB%d\n", requester);
  if (etmCharRunning) {
    if (debugMGMT) Serial.println("[MGMT] ETM char already running — ignoring relay request");
    return;
  }
  etmCharRelayRequesterWCB = requester;
  etmCharRelayParts        = parts;
  if (const char *why = startETMChar()) {
    // No run means no results to send: tell the requester now and release the latch. Left latched, the requester
    // waited for nothing, and this board's next LOCAL run sent its results to it (WCB coverage re-scan #18).
    sendResultFrags(String("ETM characterization could not run on WCB") + String(WCB_Number) + ": " + why,
                    requester, PACKET_TYPE_ETM_FRAG);
    etmCharRelayRequesterWCB = 0;
    etmCharRelayParts        = false;
    refusedFrom = requester;
    refusedMs   = millis();
  }
}

void handleETMReqPacket(const uint8_t *data) {
  espnow_struct_config_req pkt;
  memcpy(&pkt, data, sizeof(pkt));
  pkt.structPassword[sizeof(pkt.structPassword) - 1] = '\0';
  if (strncmp(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword)) != 0) return;
  if (pkt.targetWCB != WCB_Number) return;
  handleETMReqFrom(pkt.requesterWCB, false);
}

// ── Defer mgmt request responses out of the WiFi receive callback ───────────
// STATS_REQ / ETM_REQ each generate a FRAGMENTED response with a delay(20) per
// fragment, and CONFIG_REQ / CONFIG_REQ_PARTS start the config-pull job, whose walks
// re-read NVS (configPullWalk) — hundreds of ms of work. Running that in the ESP-NOW receive callback (WiFi
// task) stalls ESP-NOW and drops other inbound packets (heartbeats, OTA frags,
// RC telemetry). So the callback only ENQUEUES the 43-byte request here, and
// drainMgmtReqs() runs the heavy handler in loop() context — same pattern as the
// OTA packet queue. Auth (password + targetWCB) is (re)validated inside each
// handler, so queuing unauthenticated junk is harmless.
//
// The slot is sized to the LARGEST request that rides this queue, not to
// espnow_struct_config_req: SEQVAL_REQ is 59 bytes because it carries a key.
// `len` is stored so each handler is handed exactly the bytes that arrived — a
// blind memcpy of the slot size would read past a 43-byte packet's buffer.
struct MgmtReqSlot {
  uint8_t len;
  uint8_t raw[sizeof(espnow_struct_seqval_req)];   // the widest request on this queue
};
static QueueHandle_t mgmtReqQueue = nullptr;

void enqueueMgmtReq(const uint8_t *raw, int len) {
  if (!mgmtReqQueue) return;
  if (len <= 0 || len > (int)sizeof(((MgmtReqSlot*)0)->raw)) return;
  MgmtReqSlot slot;
  memset(&slot, 0, sizeof(slot));
  slot.len = (uint8_t)len;
  memcpy(slot.raw, raw, len);
  xQueueSend(mgmtReqQueue, &slot, 0);   // drop if full → the requester retries (3x REQ + browser retry)
}

void drainMgmtReqs() {
  if (!mgmtReqQueue) return;
  MgmtReqSlot slot;
  while (xQueueReceive(mgmtReqQueue, &slot, 0) == pdTRUE) {
    const uint8_t *p = slot.raw;
    // packetType sits at the same offset in every request struct on this queue
    // (immediately after structPassword[40]), so one peek routes them all.
    uint8_t ptype = slot.raw[40];
    switch (ptype) {
      case PACKET_TYPE_CONFIG_REQ:       handleConfigReqPacket(p, false); break;
      case PACKET_TYPE_CONFIG_REQ_PARTS: handleConfigReqPacket(p, true);  break;
      case PACKET_TYPE_STATS_REQ:  handleStatsReqPacket(p);  break;
      case PACKET_TYPE_ETM_REQ:    handleETMReqPacket(p);    break;
      case PACKET_TYPE_SEQ_REQ:    handleSeqReqPacket(p);    break;
      case PACKET_TYPE_SEQVAL_REQ:
        if (slot.len >= (int)sizeof(espnow_struct_seqval_req)) handleSeqValReqPacket(p);
        break;
      case PACKET_TYPE_SEQ_PAGE_REQ:
        if (slot.len >= (int)sizeof(espnow_struct_seqpage_req)) handleSeqPageReqPacket(p);
        break;
      case PACKET_TYPE_RESULT_REQ:
        if (slot.len >= (int)sizeof(espnow_struct_result_req)) handleResultReqPacket(p);
        break;
      case PACKET_TYPE_SEQVAL_PART_REQ:
        if (slot.len >= (int)sizeof(espnow_struct_seqvalpart_req)) handleSeqValPartReqPacket(p);
        break;
      default: break;
    }
  }
}

// ── Results in parts: the relay (?MGMT,STATS / ETM,CHAR / SEQGET; WCB_ResultWire.h, docs/MGMT_RELAY.md §10) ──
// A kind's whole reply (9 / 10 / 16) and its part (32 / 33 / 34) share that kind's reassembly session. A whole reply
// is printed as it always was, whoever asked - [MGMT:STATS|ETM|SEQVAL,<n>]<text>, queued for loop() straight from the
// chunks, no String on the WiFi task. A part is taken only while this board's own pull of that kind runs, from that
// target: it is handed to loop() in the session (rpReady), which this task then leaves alone until loop() has taken it.
//
// The pull (serviceResultPulls, loop): part 0 is asked with the new request x3 and the old one behind it; part k is
// taken and k+1 asked. A STATS or ETM part is printed as it comes - part 0 behind the tag, the next ones as they are,
// the last with the line end, one write each - so what comes out is byte for byte the one-reply form, and nothing is
// held. A sequence's parts are joined in one buffer of its exact length (4,038 bytes at most) and printed with one write.
// A part with no progress is asked again; a pull that cannot finish says why, untagged, and a [MGMT:SEQVAL,<n>] line
// from this board is always whole. One pull of each kind at a time: a second one replaces the first.
enum : uint8_t { RK_STATS = 0, RK_ETM = 1, RK_SEQVAL = 2, RK_COUNT = 3 };
static ConfigPullSession *const rpSession[RK_COUNT] = { &statsRelaySession, &etmRelaySession, &seqValRelaySession };
static const char *rpTagOf(int k) { return k == RK_STATS ? "STATS" : k == RK_ETM ? "ETM" : "SEQVAL"; }
static int rpIndex(uint8_t kind) {
  return kind == rparts::KIND_STATS ? RK_STATS : kind == rparts::KIND_ETM ? RK_ETM : RK_SEQVAL;
}
static uint8_t rpKind(int k) {
  return k == RK_STATS ? rparts::KIND_STATS : k == RK_ETM ? rparts::KIND_ETM : rparts::KIND_SEQVAL;
}

struct ResultPull {
  rparts::Clock    clock;
  rparts::Assembly as;
  uint16_t askId;         // STATS / ETM: the held result's id (0 = start one)
  bool     printed;       // STATS / ETM: part 0 is out on the console
};
static ResultPull s_rp[RK_COUNT];
static struct {           // SEQGET only
  char   key[16];
  char  *buf;             // "[MGMT:SEQVAL,<n>]" + the reply + CRLF, sized at part 0
  size_t cap, tagLen;
} s_rq = {};
// The WiFi task reads rpActive / rpTarget and writes rpHeardMs, rpReady (to true) and rpWholeFrom; loop() the rest.
static volatile bool     rpActive[RK_COUNT]    = {};
static volatile uint8_t  rpTarget[RK_COUNT]    = {};
static volatile uint32_t rpHeardMs[RK_COUNT]   = {};
static volatile bool     rpReady[RK_COUNT]     = {};
static volatile uint8_t  rpWholeFrom[RK_COUNT] = {};
static volatile uint16_t rpSeenId[RK_COUNT]    = {};   // a part 0 frag 0 was heard: the target pages, under this id
static volatile bool     rpSeen[RK_COUNT]      = {};
static portMUX_TYPE      rpMux = portMUX_INITIALIZER_UNLOCKED;

// ?DEBUG,ONEREPLY (test knob, RAM only): ?MGMT,STATS / ETM,CHAR / SEQGET ask for one reply only, as every relay before
// results in parts did - what the bench uses to see the old requester's answers (the [ERROR] text, TOOBIG).
static bool s_oneReply = false;
void resultSetOneReply(bool on) { s_oneReply = on; }

// A pull that must stay on the mesh channel to be heard (chanSyncHostBusy): an ETM characterization is waited for
// minutes before its first part, as the old one-reply request was, unheld; once it pages it is held like the rest.
bool resultPullBusy() {
  for (int k = 0; k < RK_COUNT; k++)
    if (rpActive[k] && (k != RK_ETM || s_rp[k].clock.paging)) return true;
  return false;
}

void handleResultFragPacket(const uint8_t *data) {
  espnow_struct_config_frag pkt;
  memcpy(&pkt, data, sizeof(pkt));
  pkt.structPassword[sizeof(pkt.structPassword) - 1] = '\0';
  if (strncmp(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword)) != 0) return;
  if (pkt.requesterWCB != WCB_Number) return;
  if (pkt.totalChunks == 0 || pkt.totalChunks > MGMT_MAX_CHUNKS) return;  // forged/corrupt: keep expectedMask sane
  if (pkt.chunkIdx >= MGMT_MAX_CHUNKS || pkt.chunkIdx >= pkt.totalChunks) return;
  bool part = false;
  const uint8_t kind = rparts::kindOfType(pkt.packetType, part);
  if (!kind) return;
  const int k = rpIndex(kind);
  ConfigPullSession &s = *rpSession[k];
  // The target sends two passes (sendResultFrags): once a session is delivered, the rest of it is dropped here
  // instead of starting a session that would print the reply twice.
  static uint16_t lastDelivered[RK_COUNT] = {};
  if (lastDelivered[k] != 0 && pkt.sessionId == lastDelivered[k]) return;
  if (part && !(rpActive[k] && pkt.sourceWCB == rpTarget[k])) return;   // a part this board did not ask for
  portENTER_CRITICAL(&rpMux);
  const bool held = rpReady[k];
  portEXIT_CRITICAL(&rpMux);
  if (held) return;   // loop() has a part in the session: one more pass of it, or lost and asked for again
  if (!s.active || s.sessionId != pkt.sessionId || s.packetType != pkt.packetType || s.sourceWCB != pkt.sourceWCB) {
    memset(&s, 0, sizeof(s));
    s.sourceWCB      = pkt.sourceWCB;
    s.sessionId      = pkt.sessionId;
    s.totalChunks    = pkt.totalChunks;
    s.packetType     = pkt.packetType;
    s.lastActivityMs = millis();
    s.active         = true;
  }
  if (!(s.receivedMask & (1u << pkt.chunkIdx))) {
    strncpy(s.chunks[pkt.chunkIdx], pkt.payload, CONFIG_PAYLOAD_SIZE);
    s.chunks[pkt.chunkIdx][CONFIG_PAYLOAD_SIZE] = '\0';
    s.receivedMask |= (1u << pkt.chunkIdx);
  }
  s.lastActivityMs = millis();
  if (part) {
    rpHeardMs[k] = millis();
    // The target pages. Its part 0 can still be lost in both passes - then it is asked again, by the id its first frag
    // carries (a STATS or ETM result is held under it; asked with id 0 the target would build or run a new one).
    rparts::Header h;
    size_t at = 0;
    if (pkt.chunkIdx == 0 && !rpSeen[k] &&
        rparts::parseHeader(pkt.payload, strnlen(pkt.payload, CONFIG_PAYLOAD_SIZE), h, at) && h.part == 0) {
      rpSeenId[k] = h.id;
      rpSeen[k]   = true;
    }
  }
  const uint16_t expectedMask = (uint16_t)((1u << pkt.totalChunks) - 1);
  if (s.receivedMask != expectedMask) return;
  lastDelivered[k] = pkt.sessionId;
  if (part) {
    portENTER_CRITICAL(&rpMux);
    rpReady[k] = true;                  // the session is loop()'s now (serviceResultPulls)
    portEXIT_CRITICAL(&rpMux);
    return;
  }
  const uint8_t srcWCB = s.sourceWCB;
  const int len = mgmtQueueOutChunks(rpTagOf(k), srcWCB, (const char *)s.chunks, sizeof(s.chunks[0]), pkt.totalChunks, 0);
  memset(&s, 0, sizeof(s));
  rpWholeFrom[k] = srcWCB;              // a pull of that board is answered in one reply
  if (debugMGMT) Serial.printf("[MGMT] %s relay complete for WCB%d (%d chars)\n",
                               k == RK_STATS ? "Stats" : k == RK_ETM ? "ETM" : "Sequence-value", srcWCB, len);
}

static void rpRelease(int k) {
  memset(rpSession[k], 0, sizeof(ConfigPullSession));
  portENTER_CRITICAL(&rpMux);
  rpReady[k] = false;
  portEXIT_CRITICAL(&rpMux);
}

static void rpEnd(int k) {
  ResultPull &r = s_rp[k];
  rpActive[k] = false;
  rpTarget[k] = 0;
  r.clock.stop();
  r.as.reset();
  if (k == RK_SEQVAL) {
    free(s_rq.buf);
    s_rq.buf = nullptr;
    s_rq.cap = s_rq.tagLen = 0;
  }
  r.askId = 0;
  r.printed = false;
  rpSeen[k] = false;
  rpSeenId[k] = 0;
  if (rpReady[k]) rpRelease(k);
}

// The request for `part`: part 0 with id 0 starts a STATS / ETM result, a later part names the result by part 0's id;
// a sequence's part names its key. `first`: the old one-reply request goes behind, for a target before parts. Each 3x,
// for the reason the config pull's is (a board often drops the first broadcast frame it is sent); the target takes the
// rest for copies.
static void rpSend(int k, uint8_t target, unsigned part, bool first) {
  ResultPull &r = s_rp[k];
  if (k == RK_SEQVAL) {
    espnow_struct_seqvalpart_req pr;
    memset(&pr, 0, sizeof(pr));
    strncpy(pr.structPassword, espnowPassword, sizeof(pr.structPassword) - 1);
    pr.packetType   = PACKET_TYPE_SEQVAL_PART_REQ;
    pr.targetWCB    = target;
    pr.requesterWCB = WCB_Number;
    pr.part         = (uint8_t)part;
    memcpy(pr.key, s_rq.key, strnlen(s_rq.key, sizeof(pr.key)));
    for (int i = 0; i < 3; i++) {
      wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&pr, sizeof(pr));
      delay(15);
    }
    if (first) {
      espnow_struct_seqval_req pkt;
      memset(&pkt, 0, sizeof(pkt));
      strncpy(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword) - 1);
      pkt.packetType   = PACKET_TYPE_SEQVAL_REQ;
      pkt.targetWCB    = target;
      pkt.requesterWCB = WCB_Number;
      strncpy(pkt.key, s_rq.key, sizeof(pkt.key) - 1);
      for (int i = 0; i < 3; i++) {
        wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&pkt, sizeof(pkt));
        delay(15);
      }
    }
    if (debugMGMT) {
      if (first) Serial.printf("[MGMT] Sequence-value request '%s' sent to WCB%d (x3)\n", s_rq.key, target);
      else       Serial.printf("[MGMT] Sequence-value request '%s' sent to WCB%d (part %u, x3)\n", s_rq.key, target,
                               part + 1);
    }
    return;
  }
  espnow_struct_result_req pr;
  memset(&pr, 0, sizeof(pr));
  strncpy(pr.structPassword, espnowPassword, sizeof(pr.structPassword) - 1);
  pr.packetType   = PACKET_TYPE_RESULT_REQ;
  pr.targetWCB    = target;
  pr.requesterWCB = WCB_Number;
  pr.kind         = rpKind(k);
  pr.part         = (uint8_t)part;
  pr.id           = r.askId;
  for (int i = 0; i < 3; i++) {
    wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&pr, sizeof(pr));
    delay(15);
  }
  if (first) {
    espnow_struct_config_req pkt;
    memset(&pkt, 0, sizeof(pkt));
    strncpy(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword) - 1);
    pkt.packetType   = k == RK_STATS ? PACKET_TYPE_STATS_REQ : PACKET_TYPE_ETM_REQ;
    pkt.targetWCB    = target;
    pkt.requesterWCB = WCB_Number;
    wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&pkt, sizeof(pkt));
  }
  if (debugMGMT) {
    if (first) Serial.printf("[MGMT] %s request sent to WCB%d\n", k == RK_STATS ? "Stats" : "ETM char", target);
    else       Serial.printf("[MGMT] %s request sent to WCB%d (part %u of %u)\n", k == RK_STATS ? "Stats" : "ETM char",
                             target, part + 1, r.as.first.parts);
  }
}

// What a failure line calls the result: "Stats from WCB2", "Sequence 'wave' from WCB3".
static void rpSay(int k, const char *fmt, ...) {
  char why[160];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(why, sizeof(why), fmt, ap);
  va_end(ap);
  if (k == RK_SEQVAL) Serial.printf("[MGMT] Sequence '%s' from WCB%d: %s\n", s_rq.key, rpTarget[k], why);
  else                Serial.printf("[MGMT] %s from WCB%d: %s\n", k == RK_STATS ? "Stats" : "ETM characterization results",
                                    rpTarget[k], why);
}

// The result changed under the pull. A sequence starts over, a few times. A STATS or ETM result is held as built, so
// another one is a result replaced on the target - and part of it is out on the console already: say so.
static void rpRestart(int k) {
  ResultPull &r = s_rp[k];
  if (k != RK_SEQVAL) {
    rpSay(k, "the result changed after part %u of %u was printed - the rest is not printed. Ask again.",
          r.as.next, r.as.first.parts);
    rpEnd(k);
    return;
  }
  if (r.clock.restarts >= rparts::RESTARTS_MAX) {
    rpSay(k, "it changed %u times while it was read - not printed. Ask again.", (unsigned)r.clock.restarts + 1);
    rpEnd(k);
    return;
  }
  r.clock.restarts++;
  free(s_rq.buf);
  s_rq.buf = nullptr;
  s_rq.cap = s_rq.tagLen = 0;
  r.as.reset();
  rpSeen[k] = false;
  if (debugMGMT) Serial.printf("[MGMT] Sequence '%s' from WCB%d changed mid-pull - starting over\n", s_rq.key, rpTarget[k]);
  r.clock.asked(millis());
  rpSend(k, rpTarget[k], 0, false);   // it pages, so it is new enough for a 31
}

// The part in the kind's session (rpReady): check it, print or join it, ask for the next.
static void rpTakePart(int k) {
  ResultPull &r = s_rp[k];
  ConfigPullSession &s = *rpSession[k];
  const uint8_t target = rpTarget[k];
  const size_t c0 = strnlen(s.chunks[0], CONFIG_PAYLOAD_SIZE);
  rparts::Header h;
  size_t at = 0;
  if (s.sourceWCB != target || !rparts::parseHeader(s.chunks[0], c0, h, at)) {
    if (debugMGMT) Serial.printf("[MGMT] A %s part from WCB%d did not parse - ignored\n", rpTagOf(k), s.sourceWCB);
    rpRelease(k);
    return;
  }
  const rparts::Step chk = r.as.check(h);
  if (chk == rparts::STEP_STALE || chk == rparts::STEP_BAD) {
    if (debugMGMT) Serial.printf("[MGMT] %s part %u from WCB%d %s - ignored\n", rpTagOf(k), h.part + 1, target,
                                 chk == rparts::STEP_STALE ? "was not the one asked for" : "is out of bounds");
    rpRelease(k);
    return;
  }
  if (chk == rparts::STEP_RESTART) {
    rpRelease(k);
    rpRestart(k);
    return;
  }
  const uint32_t now = millis();
  if (h.part == 0) {
    if (k == RK_SEQVAL) {
      // The reply of THIS key: a late part 0 of an earlier pull of another key is not.
      const size_t kl = strnlen(s_rq.key, sizeof(s_rq.key));
      if (c0 < at + kl + 1 || memcmp(s.chunks[0] + at, s_rq.key, kl) != 0 || s.chunks[0][at + kl] != ',') {
        rpRelease(k);
        return;
      }
      char tag[24];
      const int tn = snprintf(tag, sizeof(tag), "[MGMT:SEQVAL,%d]", (int)target);
      const size_t cap = (size_t)tn + h.len + 3;   // and CRLF + NUL
      char *b = (char *)malloc(cap);
      if (!b) {
        rpRelease(k);
        rpSay(k, "%u characters need %u bytes, more than the heap has free in one piece (%u) - not printed.", h.len,
              (unsigned)cap, (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT));
        rpEnd(k);
        return;
      }
      memcpy(b, tag, (size_t)tn);
      s_rq.buf = b;
      s_rq.cap = cap;
      s_rq.tagLen = (size_t)tn;
    }
    r.as.start(h);
    r.askId = h.id;
    r.clock.startPaging(now);
  }

  if (k == RK_SEQVAL) {
    // The part's data, straight from the chunks into its place in the reply.
    char *dst = s_rq.buf + s_rq.tagLen + r.as.got;
    const size_t room = s_rq.cap - 3 - s_rq.tagLen - r.as.got;
    size_t n = 0;
    bool fits = true;
    for (uint8_t i = 0; i < s.totalChunks && fits; i++) {
      const char *c  = s.chunks[i];
      size_t      cl = strnlen(c, CONFIG_PAYLOAD_SIZE);
      if (i == 0) { c += at; cl -= at; }
      if (n + cl > room) { fits = false; break; }
      memcpy(dst + n, c, cl);
      n += cl;
    }
    rpRelease(k);
    const rparts::Step st = fits ? r.as.take(dst, n) : rparts::STEP_RESTART;
    if (st == rparts::STEP_BAD) return;   // asked again on the retry timer
    if (st == rparts::STEP_RESTART) { rpRestart(k); return; }
    if (st == rparts::STEP_NEXT) {
      r.clock.asked(now);
      rpSend(k, target, r.as.next, false);
      return;
    }
    // STEP_DONE: one line, one write, as drainMgmtOut prints (a print from another task lands between lines, not in one).
    size_t end = s_rq.tagLen + r.as.got;
    s_rq.buf[end++] = '\r';
    s_rq.buf[end++] = '\n';
    Serial.write((const uint8_t *)s_rq.buf, end);
    if (debugMGMT) Serial.printf("[MGMT] Sequence-value relay complete for WCB%d (%u chars in %u parts)\n", target,
                                 h.len, h.parts);
    rpEnd(k);
    return;
  }

  // STATS / ETM: print it now, in one write, from the session itself. The rows are compacted in place (each holds at
  // most 183 characters in 184 bytes, so the text moved down never reaches a row not yet read), the tag goes into the
  // tail of the header in front of the data (a header is at least 20 characters, a tag at most 15), and the line end
  // after the data (a reply is at most 2912 bytes in the 2944 of the rows).
  char  *base = (char *)s.chunks;
  size_t len  = 0;
  for (uint8_t i = 0; i < s.totalChunks; i++) {
    const size_t cl = strnlen(s.chunks[i], CONFIG_PAYLOAD_SIZE);
    memmove(base + len, s.chunks[i], cl);
    len += cl;
  }
  const char  *dataP = base + at;
  const size_t dataN = len - at;
  const rparts::Step st = r.as.take(dataP, dataN);
  if (st == rparts::STEP_BAD) { rpRelease(k); return; }       // asked again on the retry timer
  if (st == rparts::STEP_RESTART) {
    rpRelease(k);
    rpSay(k, "part %u of %u does not match the result's checksum - the rest is not printed. Ask again.",
          h.part + 1, h.parts);
    rpEnd(k);
    return;
  }
  size_t from = at, to = len;
  if (h.part == 0) {
    char tag[24];
    const int tn = snprintf(tag, sizeof(tag), "[MGMT:%s,%d]", rpTagOf(k), (int)target);
    if (tn > 0 && (size_t)tn <= at) {
      from = at - (size_t)tn;
      memcpy(base + from, tag, (size_t)tn);
    }
  }
  if (st == rparts::STEP_DONE) {
    base[to++] = '\r';
    base[to++] = '\n';
  }
  Serial.write((const uint8_t *)(base + from), to - from);
  rpRelease(k);
  r.printed = true;
  if (st == rparts::STEP_NEXT) {
    r.clock.asked(now);
    rpSend(k, target, r.as.next, false);
    return;
  }
  if (debugMGMT) Serial.printf("[MGMT] %s relay complete for WCB%d (%u chars in %u parts)\n",
                               k == RK_STATS ? "Stats" : "ETM", target, h.len, h.parts);
  rpEnd(k);
}

static void serviceResultPull(int k) {
  ResultPull &r = s_rp[k];
  if (!rpActive[k]) {
    if (rpReady[k]) rpRelease(k);        // a part that came in as the pull ended
    rpWholeFrom[k] = 0;
    return;
  }
  const uint8_t whole = rpWholeFrom[k];
  rpWholeFrom[k] = 0;
  if (whole == rpTarget[k]) {            // answered in one reply (printed by drainMgmtOut)
    rpEnd(k);
    return;
  }
  if (rpReady[k]) rpTakePart(k);
  if (!rpActive[k]) return;
  const uint32_t now = millis();
  if (!r.clock.paging && rpSeen[k]) {    // part 0 is on its way: from here a lost one is asked again
    if (k != RK_SEQVAL) r.askId = rpSeenId[k];
    r.clock.startPaging(now);
  }
  r.clock.heard(rpHeardMs[k]);
  switch (r.clock.tick(now)) {
    case rparts::Clock::T_SILENT:        // no answer: a board that is not there, as the one-reply request always was
      if (debugMGMT) Serial.printf("[MGMT] No %s reply from WCB%d\n", rpTagOf(k), rpTarget[k]);
      rpEnd(k);
      break;
    case rparts::Clock::T_NEVER:
      rpSay(k, "part %u of %u never came (asked %u times) - %s. Ask again.", r.as.next + 1, r.as.first.parts,
            (unsigned)r.clock.tries, k == RK_SEQVAL ? "not printed" : "the rest is not printed");
      rpEnd(k);
      break;
    case rparts::Clock::T_TIMEOUT:
      rpSay(k, "did not finish in %u s - %s. Ask again.", (unsigned)(rparts::PULL_MAX_MS / 1000),
            k == RK_SEQVAL ? "not printed" : "the rest is not printed");
      rpEnd(k);
      break;
    case rparts::Clock::T_ASK:
      r.clock.again(now);
      rpSend(k, rpTarget[k], r.as.next, false);
      break;
    default:
      break;
  }
}

// loop(): carry each result pull forward. Held while the radio is away (rule 18), like every sender in loop().
void serviceResultPulls() {
  for (int k = 0; k < RK_COUNT; k++) serviceResultPull(k);
}

// Start a pull of `kind` from `target` (a second one of a kind replaces the first).
static void rpStart(int k, uint8_t target, const char *key) {
  ResultPull &r = s_rp[k];
  if (rpActive[k] && r.printed)
    rpSay(k, "stopped after part %u of %u for a new request.", r.as.next, r.as.first.parts);
  rpEnd(k);
  if (k == RK_SEQVAL) {
    memset(s_rq.key, 0, sizeof(s_rq.key));
    if (key) strncpy(s_rq.key, key, sizeof(s_rq.key) - 1);
  }
  r.clock.begin(rpKind(k), target, millis());
  rpHeardMs[k] = 0;
  rpTarget[k]  = target;
  rpActive[k]  = true;                   // before the send: a quick answer must find it
  rpSend(k, target, 0, true);
}

// ── Relay side: reassemble sequence-name frags ──────────────────────────────────
// Type 14, the whole list in one reply → [MGMT:SEQ,N]<hash>,<count>,... queued for loop() to print, straight from the
// chunks (no String on the WiFi task), whoever asked: it is printed as it comes, as it always was. Type 29, one page,
// only while this board's own pull of that board runs: handed whole to serviceSeqNamesPull() in seqRelaySession,
// which this task then leaves alone until loop() has taken it (seqPageReady).
void handleSeqFragPacket(const uint8_t *data) {
  espnow_struct_config_frag pkt;
  memcpy(&pkt, data, sizeof(pkt));
  pkt.structPassword[sizeof(pkt.structPassword) - 1] = '\0';
  if (strncmp(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword)) != 0) return;
  if (pkt.requesterWCB != WCB_Number) return;
  if (pkt.totalChunks == 0 || pkt.totalChunks > MGMT_MAX_CHUNKS) return;  // forged/corrupt: keep expectedMask sane
  if (pkt.chunkIdx >= MGMT_MAX_CHUNKS || pkt.chunkIdx >= pkt.totalChunks) return;
  // The target sends two passes (sendResultFrags): once a session is delivered, the rest of it is dropped here
  // instead of starting a session that would print the reply twice.
  static uint16_t lastDelivered = 0;
  if (lastDelivered != 0 && pkt.sessionId == lastDelivered) return;
  const bool page = pkt.packetType == PACKET_TYPE_SEQ_PAGE;
  if (page && !(seqPullActive && pkt.sourceWCB == seqPullTarget)) return;   // a page this board did not ask for
  portENTER_CRITICAL(&seqPageMux);
  const bool held = seqPageReady;
  portEXIT_CRITICAL(&seqPageMux);
  if (held) return;   // loop() has a page in the session: one more pass of it, or lost and asked for again
  if (!seqRelaySession.active || seqRelaySession.sessionId != pkt.sessionId ||
      seqRelaySession.packetType != pkt.packetType || seqRelaySession.sourceWCB != pkt.sourceWCB) {
    memset(&seqRelaySession, 0, sizeof(seqRelaySession));
    seqRelaySession.sourceWCB      = pkt.sourceWCB;
    seqRelaySession.sessionId      = pkt.sessionId;
    seqRelaySession.totalChunks    = pkt.totalChunks;
    seqRelaySession.packetType     = pkt.packetType;
    seqRelaySession.lastActivityMs = millis();
    seqRelaySession.active         = true;
  }
  if (!(seqRelaySession.receivedMask & (1 << pkt.chunkIdx))) {
    strncpy(seqRelaySession.chunks[pkt.chunkIdx], pkt.payload, CONFIG_PAYLOAD_SIZE);
    seqRelaySession.chunks[pkt.chunkIdx][CONFIG_PAYLOAD_SIZE] = '\0';
    seqRelaySession.receivedMask |= (1 << pkt.chunkIdx);
  }
  seqRelaySession.lastActivityMs = millis();
  if (page) seqPullHeardMs = millis();
  uint16_t expectedMask = (uint16_t)((1 << pkt.totalChunks) - 1);
  if (seqRelaySession.receivedMask == expectedMask) {
    const uint8_t srcWCB = seqRelaySession.sourceWCB;
    lastDelivered = pkt.sessionId;
    if (page) {
      portENTER_CRITICAL(&seqPageMux);
      seqPageReady = true;            // the session is loop()'s now (serviceSeqNamesPull)
      portEXIT_CRITICAL(&seqPageMux);
      return;
    }
    const int len = mgmtQueueOutChunks("SEQ", srcWCB, (const char *)seqRelaySession.chunks,
                                       sizeof(seqRelaySession.chunks[0]), pkt.totalChunks, 0);
    memset(&seqRelaySession, 0, sizeof(seqRelaySession));
    seqWholeFrom = srcWCB;            // a pull of that board is answered (serviceSeqNamesPull)
    if (debugMGMT) Serial.printf("[MGMT] Sequence-names relay complete for WCB%d (%d chars)\n", srcWCB, len);
  }
}

// ── Relay side: handle ?MGMT,STATS,<n> and ?MGMT,ETM,<n> ────────────────────
// A pull (serviceResultPulls): a result too long for one reply comes in parts and is printed as the one reply it
// always was. With ?DEBUG,ONEREPLY on, the one request a relay before parts sent, and nothing else.
static void oneReplyRequest(uint8_t targetWCB, uint8_t type) {
  espnow_struct_config_req pkt;
  memset(&pkt, 0, sizeof(pkt));
  strncpy(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword) - 1);
  pkt.packetType   = type;
  pkt.targetWCB    = targetWCB;
  pkt.requesterWCB = WCB_Number;
  wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&pkt, sizeof(pkt));
  if (debugMGMT) Serial.printf("[MGMT] %s request sent to WCB%d\n", type == PACKET_TYPE_STATS_REQ ? "Stats" : "ETM char",
                               targetWCB);
}

void handleMgmtStatsRequest(const String &targetStr) {
  uint8_t targetWCB = (uint8_t)targetStr.toInt();
  if (targetWCB < 1 || targetWCB > MAX_WCB_COUNT) return;
  if (s_oneReply) oneReplyRequest(targetWCB, PACKET_TYPE_STATS_REQ);
  else            rpStart(RK_STATS, targetWCB, nullptr);
}

// ── Relay side: handle ?MGMT,SEQ,<n> — ask a board for its sequence NAMES ────
// A pull (WCB_SeqNamesWire.h). Page 0 is asked as SEQ_PAGE_REQ x3, then the old SEQ_REQ x3: an older target drops the
// 59-byte request at its receive filter and answers a 13; a newer one answers the first 28 and takes the 13s for
// copies (answerSeqNames). A list that fits one reply comes back as type 14 and is printed as it always was
// (handleSeqFragPacket). A longer one comes back a page at a time: each is joined into one buffer here, the next asked
// for, and the whole list printed as ONE [MGMT:SEQ,<n>] line, the same shape, with one write. Only page 0 goes
// unanswered silently (a board that is not there, as before); a later page is asked again, and a pull that cannot
// finish says why, untagged, so a [MGMT:SEQ,<n>] line from this board is always a whole list (or the target's text).
struct SeqNamesPull {
  uint8_t        target;
  seqn::Assembly as;
  char          *buf;          // "[MGMT:SEQ,<n>]" + the joined list + CRLF, once page 0 is in
  size_t         cap, tagLen;
  uint8_t        tries;        // requests of the page asked for
  uint8_t        restarts;
  uint32_t       startMs, askedMs;
};
static SeqNamesPull seqPull;

static void seqPullSend(uint8_t target, unsigned page, bool withOld) {
  espnow_struct_seqpage_req pr;
  memset(&pr, 0, sizeof(pr));
  strncpy(pr.structPassword, espnowPassword, sizeof(pr.structPassword) - 1);
  pr.packetType   = PACKET_TYPE_SEQ_PAGE_REQ;
  pr.targetWCB    = target;
  pr.requesterWCB = WCB_Number;
  pr.page         = (uint8_t)page;
  // Each 3x, for the same reason the config pull is (the first broadcast frame to a board is frequently dropped on a
  // busy mesh). answerSeqNames dedups (requester, page) within 1.5 s, so this still produces one response.
  for (int i = 0; i < 3; i++) {
    wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&pr, sizeof(pr));
    delay(15);
  }
  if (withOld) {
    espnow_struct_config_req pkt;
    memset(&pkt, 0, sizeof(pkt));
    strncpy(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword) - 1);
    pkt.packetType   = PACKET_TYPE_SEQ_REQ;
    pkt.targetWCB    = target;
    pkt.requesterWCB = WCB_Number;
    for (int i = 0; i < 3; i++) {
      wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&pkt, sizeof(pkt));
      delay(15);
    }
  }
  if (debugMGMT) Serial.printf("[MGMT] Sequence-names request sent to WCB%d (page %u, x3%s)\n", target, page,
                               withOld ? ", then the one-reply request x3" : "");
}

// Give back a page loop() was handed and no longer wants.
static void seqPageRelease() {
  memset(&seqRelaySession, 0, sizeof(seqRelaySession));
  portENTER_CRITICAL(&seqPageMux);
  seqPageReady = false;
  portEXIT_CRITICAL(&seqPageMux);
}

static void seqPullEnd() {
  seqPullActive = false;
  seqPullTarget = 0;
  free(seqPull.buf);
  seqPull.buf = nullptr;
  seqPull.cap = seqPull.tagLen = 0;
  seqPull.as.reset();
  if (seqPageReady) seqPageRelease();
}

static void seqPullAsk(unsigned page, bool withOld) {
  seqPull.tries   = 1;
  seqPull.askedMs = millis();
  seqPullSend(seqPull.target, page, withOld);
}

// The list changed under the pull (a page built from another one): start over, a few times.
static void seqPullRestart() {
  if (seqPull.restarts >= seqn::RESTARTS_MAX) {
    Serial.printf("[MGMT] Sequence names from WCB%d changed %u times while they were read - not printed. Ask again.\n",
                  seqPull.target, (unsigned)seqPull.restarts + 1);
    seqPullEnd();
    return;
  }
  seqPull.restarts++;
  free(seqPull.buf);
  seqPull.buf = nullptr;
  seqPull.cap = seqPull.tagLen = 0;
  seqPull.as.reset();
  if (debugMGMT) Serial.printf("[MGMT] Sequence names from WCB%d changed mid-pull - starting over\n", seqPull.target);
  seqPullAsk(0, false);   // it pages, so it is new enough for a 28
}

// The page in seqRelaySession (seqPageReady): check it, join it, ask for the next or print the list.
static void seqPullTakePage() {
  const ConfigPullSession &s = seqRelaySession;
  const uint8_t total = s.totalChunks;
  char head[seqn::HEADER_MAX + 2];
  const size_t c0 = strnlen(s.chunks[0], CONFIG_PAYLOAD_SIZE);
  const size_t hn = c0 < sizeof(head) - 1 ? c0 : sizeof(head) - 1;
  memcpy(head, s.chunks[0], hn);
  head[hn] = '\0';
  seqn::PageHeader h;
  size_t keysAt = 0;
  if (s.sourceWCB != seqPull.target || !seqn::parsePageHeader(head, hn, h, keysAt) || keysAt > c0) {
    if (debugMGMT) Serial.printf("[MGMT] A sequence-names page from WCB%d did not parse - ignored\n", s.sourceWCB);
    seqPageRelease();
    return;
  }
  const seqn::Step chk = seqPull.as.check(h);
  if (chk == seqn::STEP_STALE || chk == seqn::STEP_BAD) {
    if (debugMGMT) Serial.printf("[MGMT] Sequence-names page %u from WCB%d %s - ignored\n", h.page, s.sourceWCB,
                                 chk == seqn::STEP_STALE ? "was not the one asked for" : "is out of bounds");
    seqPageRelease();
    return;
  }
  if (chk == seqn::STEP_RESTART) {
    seqPageRelease();
    seqPullRestart();
    return;
  }
  if (h.page == 0) {
    char tag[24];
    const int tn = snprintf(tag, sizeof(tag), "[MGMT:SEQ,%d]", (int)seqPull.target);
    const size_t cap = (size_t)tn + seqn::wholeLen(h.count, h.keyBytes) + 3;   // and CRLF + NUL
    char *b = (char *)malloc(cap);
    if (!b) {
      Serial.printf("[MGMT] Sequence names from WCB%d: %u names (%u characters) need %u bytes, more than the heap has "
                    "free in one piece (%u) - not printed.\n", seqPull.target, h.count,
                    seqn::wholeLen(h.count, h.keyBytes), (unsigned)cap,
                    (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT));
      seqPullEnd();
      return;
    }
    memcpy(b, tag, (size_t)tn);
    seqPull.buf = b;
    seqPull.cap = cap;
    seqPull.tagLen = (size_t)tn;
    if (!seqPull.as.start(h, b + tn, cap - (size_t)tn - 2)) {   // keep room for the CRLF
      seqPageRelease();
      seqPullEnd();
      return;
    }
  }
  // The page's key text, straight from the chunks into its place in the list.
  char *list = seqPull.buf + seqPull.tagLen;
  const size_t listCap = seqPull.cap - seqPull.tagLen - 2;
  size_t at = seqPull.as.len, n = 0;
  bool fits = true;
  for (uint8_t i = 0; i < total && fits; i++) {
    const char  *c = s.chunks[i];
    size_t       cl = strnlen(c, CONFIG_PAYLOAD_SIZE);
    if (i == 0) { c += keysAt; cl -= keysAt; }
    if (at + n + cl + 1 > listCap) { fits = false; break; }
    memcpy(list + at + n, c, cl);
    n += cl;
  }
  seqPageRelease();
  const seqn::Step st = fits ? seqPull.as.commit(list, n, listCap) : seqn::STEP_RESTART;
  if (st == seqn::STEP_BAD) {
    if (debugMGMT) Serial.printf("[MGMT] Sequence-names page %u from WCB%d is malformed - ignored\n", h.page,
                                 seqPull.target);
    return;   // asked again on the retry timer
  }
  if (st == seqn::STEP_RESTART) {
    seqPullRestart();
    return;
  }
  if (st == seqn::STEP_NEXT) {
    seqPullAsk(seqPull.as.next, false);
    return;
  }
  // STEP_DONE: one line, one write, as drainMgmtOut prints (a print from another task lands between lines, not in one).
  size_t end = seqPull.tagLen + seqPull.as.len;
  seqPull.buf[end++] = '\r';
  seqPull.buf[end++] = '\n';
  Serial.write((const uint8_t *)seqPull.buf, end);
  if (debugMGMT) Serial.printf("[MGMT] Sequence-names relay complete for WCB%d (%u names in %u pages)\n",
                               seqPull.target, h.count, h.pages);
  seqPullEnd();
}

// loop(): carry a names pull forward. Held while the radio is away (rule 18), like every sender in loop().
void serviceSeqNamesPull() {
  if (!seqPullActive) {
    if (seqPageReady) seqPageRelease();   // a page that came in as the pull ended
    seqWholeFrom = 0;
    return;
  }
  const uint8_t whole = seqWholeFrom;
  seqWholeFrom = 0;
  if (whole == seqPull.target) {           // answered in one reply (printed by drainMgmtOut)
    seqPullEnd();
    return;
  }
  if (seqPageReady) seqPullTakePage();
  if (!seqPullActive) return;
  const uint32_t now = millis();
  if (now - seqPull.startMs > seqn::PULL_MAX_MS) {
    Serial.printf("[MGMT] Sequence names from WCB%d did not finish in %u s - not printed. Ask again.\n",
                  seqPull.target, (unsigned)(seqn::PULL_MAX_MS / 1000));
    seqPullEnd();
    return;
  }
  const uint32_t heard = seqPullHeardMs;
  const uint32_t last  = (int32_t)(heard - seqPull.askedMs) > 0 ? heard : seqPull.askedMs;
  // Page 0 of a first pull is asked once, as the names always were: silence is a board that is not there. Once the
  // board has paged (a later page, or page 0 again after the list changed), a page is asked again.
  if (seqPull.as.next == 0 && seqPull.restarts == 0) {
    if (now - last >= seqn::WAIT_FIRST_MS) {
      if (debugMGMT) Serial.printf("[MGMT] No sequence names from WCB%d\n", seqPull.target);
      seqPullEnd();
    }
    return;
  }
  if (now - last >= seqn::RETRY_MS) {
    if (seqPull.tries >= seqn::PAGE_TRIES) {
      Serial.printf("[MGMT] Sequence names from WCB%d: page %u never came (asked %u times) - not printed. Ask "
                    "again.\n", seqPull.target, seqPull.as.next + 1, (unsigned)seqPull.tries);
      seqPullEnd();
      return;
    }
    seqPull.tries++;
    seqPull.askedMs = now;
    seqPullSend(seqPull.target, seqPull.as.next, false);
  }
}

void handleMgmtSeqRequest(const String &targetStr) {
  uint8_t targetWCB = (uint8_t)targetStr.toInt();
  if (targetWCB < 1 || targetWCB > MAX_WCB_COUNT) {
    if (debugMGMT) Serial.println("[MGMT] SEQ: invalid targetWCB");
    return;
  }
  // One pull at a time: the newest wins. A pull of the same board asks again (its target takes a copy inside 1.5 s for
  // a copy), and a one-reply answer to the old one is still printed as it comes.
  if (seqPullActive && seqPull.as.next > 0 && seqPull.target != targetWCB)
    Serial.printf("[MGMT] The paged pull of WCB%d's sequence names stops here, for WCB%d's\n", seqPull.target,
                  targetWCB);
  seqPullEnd();
  seqPull.target   = targetWCB;
  seqPull.restarts = 0;
  seqPull.startMs  = millis();
  seqPullHeardMs   = 0;
  seqPullTarget    = targetWCB;
  seqPullActive    = true;                 // before the send: a quick answer must find it
  seqPullAsk(0, true);
}

// ── Relay side: handle ?MGMT,SEQGET,<n>,<key> — pull ONE sequence from a board ──
// A pull (serviceResultPulls): SEQVAL_PART_REQ x3 for part 0, then the old SEQVAL_REQ x3 behind it. A value that fits
// one reply comes back as it always did; a longer one a part per request, joined and printed as the one line.
void handleMgmtSeqValRequest(const String &args) {
  int c = args.indexOf(',');
  if (c < 0) {
    if (debugMGMT) Serial.println("[MGMT] SEQGET: expected ?MGMT,SEQGET,<wcb>,<key>");
    return;
  }
  uint8_t targetWCB = (uint8_t)args.substring(0, c).toInt();
  String  key       = args.substring(c + 1);
  key.trim();
  if (targetWCB < 1 || targetWCB > MAX_WCB_COUNT) {
    if (debugMGMT) Serial.println("[MGMT] SEQGET: invalid targetWCB");
    return;
  }
  if (key.length() == 0 || key.length() > 15) {   // 15 = the NVS key limit
    Serial.println("[MGMT] SEQGET: key must be 1-15 chars");
    return;
  }
  if (!s_oneReply) {
    rpStart(RK_SEQVAL, targetWCB, key.c_str());
    return;
  }

  espnow_struct_seqval_req pkt;
  memset(&pkt, 0, sizeof(pkt));
  strncpy(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword) - 1);
  pkt.packetType   = PACKET_TYPE_SEQVAL_REQ;
  pkt.targetWCB    = targetWCB;
  pkt.requesterWCB = WCB_Number;
  strncpy(pkt.key, key.c_str(), sizeof(pkt.key) - 1);

  // 3x for the same reason as the config pull; the target dedups on
  // (requester, key) within 1.5 s so this still produces one response.
  for (int i = 0; i < 3; i++) {
    wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&pkt, sizeof(pkt));
    delay(15);
  }
  if (debugMGMT) Serial.printf("[MGMT] Sequence-value request '%s' sent to WCB%d (x3)\n",
                               key.c_str(), targetWCB);
}

void handleMgmtETMRequest(const String &targetStr) {
  uint8_t targetWCB = (uint8_t)targetStr.toInt();
  if (targetWCB < 1 || targetWCB > MAX_WCB_COUNT) return;
  if (s_oneReply) oneReplyRequest(targetWCB, PACKET_TYPE_ETM_REQ);
  else            rpStart(RK_ETM, targetWCB, nullptr);
}

// Relay side: handle ?MGMT,PULL,<targetWCB>[,P] — send a config pull request
//
// ,P: the requester (a Wizard or harness that reassembles parts) accepts a config over 2912
// characters as [MGMT:CFGPART,n] lines. Sent as CONFIG_REQ_PARTS (19) x3 first, then the usual
// CONFIG_REQ (5) x3: an older target drops 19 at its receive filter and answers the 5s as it always
// has; a newer one takes the first 19 and ignores the 5s as copies of a request it is serving. Older
// relays read "<n>,P" with toInt/atoi as <n> and send only type 5, so the ,P form is safe to send
// through any relay.
void handleMgmtPullRequest(const String &targetStr) {
  uint8_t targetWCB = (uint8_t)targetStr.toInt();
  if (targetWCB < 1 || targetWCB > MAX_WCB_COUNT) {   // mesh supports up to MAX_WCB_COUNT boards, not 8
    if (debugMGMT) Serial.println("[MGMT] PULL: invalid targetWCB");
    return;
  }
  const int optAt = targetStr.indexOf(',');
  String opt = optAt < 0 ? String() : targetStr.substring(optAt + 1);
  opt.trim();
  opt.toUpperCase();
  const bool parts = (opt == "P");

  espnow_struct_config_req pkt;
  memset(&pkt, 0, sizeof(pkt));
  strncpy(pkt.structPassword, espnowPassword, sizeof(pkt.structPassword) - 1);
  pkt.targetWCB    = targetWCB;
  pkt.requesterWCB = WCB_Number;

  // Send the request redundantly. ESP-NOW broadcast is unacknowledged and the
  // first frame to a board is frequently dropped on a busy mesh — which used to
  // cost the wizard a full pull-timeout before it retried ("works on the 2nd
  // try"). The target dedups repeats within a short window (handleConfigReqPacket),
  // so these 3 sends still produce exactly one config response.
  esp_err_t result = ESP_OK;
  for (int round = parts ? 0 : 1; round < 2; round++) {
    pkt.packetType = round == 0 ? PACKET_TYPE_CONFIG_REQ_PARTS : PACKET_TYPE_CONFIG_REQ;
    for (int i = 0; i < 3; i++) {
      esp_err_t r = wcbEspNowSend(broadcastMACAddress[0], (uint8_t *)&pkt, sizeof(pkt));
      if (r != ESP_OK) result = r;
      delay(15);
    }
  }
  if (debugMGMT) {
    if (result == ESP_OK)
      Serial.printf("[MGMT] Config pull request sent for WCB%d (x3%s)\n", targetWCB, parts ? ", parts accepted" : "");
    else
      Serial.printf("[MGMT] Config pull request failed, error: %d\n", result);
  }
}

// Discard stalled pull sessions
void checkConfigPullTimeout() {
  if (pullSession.active &&
      (millis() - pullSession.lastActivityMs > CONFIG_SESSION_TIMEOUT_MS)) {
    if (debugMGMT) Serial.printf("[MGMT] Config pull session %04X timed out\n", pullSession.sessionId);
    memset(&pullSession, 0, sizeof(pullSession));
  }
  // Same reaping for the sequence-name session. Without it a half-received
  // inventory (target rebooted mid-send) stays "active" until a new sessionId
  // happens along, and its stale chunks would prefix the next reassembly.
  if (seqRelaySession.active && !seqPageReady &&   // a page handed to serviceSeqNamesPull is loop()'s to release
      (millis() - seqRelaySession.lastActivityMs > CONFIG_SESSION_TIMEOUT_MS)) {
    if (debugMGMT) Serial.printf("[MGMT] Sequence-names session %04X timed out\n", seqRelaySession.sessionId);
    memset(&seqRelaySession, 0, sizeof(seqRelaySession));
  }
  // And the STATS / ETM / sequence-value sessions, but never one holding a part handed to loop() (rpReady).
  for (int k = 0; k < RK_COUNT; k++) {
    ConfigPullSession &s = *rpSession[k];
    if (s.active && !rpReady[k] && (millis() - s.lastActivityMs > CONFIG_SESSION_TIMEOUT_MS)) {
      if (debugMGMT) Serial.printf("[MGMT] %s session %04X timed out\n",
                                   k == RK_STATS ? "Stats" : k == RK_ETM ? "ETM" : "Sequence-value", s.sessionId);
      memset(&s, 0, sizeof(s));
    }
  }
}

void espNowReceiveCallback(const esp_now_recv_info_t *info, const uint8_t *incomingData, int len) {
  wcbEspNowNoteWifiTask();   // before anything here sends: a send from this task must never wait (WCB_EspNow.h)

  // Reject packets from boards outside this MAC group (octets 2 & 3 must match).
  // This applies to ALL packet types — MGMT, CONFIG, ETM, and normal forwarding.
  // Previously MGMT/CONFIG packets skipped this check, allowing boards with
  // mismatched MAC octets (i.e. from a different installation) to send commands
  // as long as they knew the password.  Consistent enforcement here means the
  // MAC octets and the password together gate ALL communication, not just the
  // data plane.
  if (info->src_addr[1] != umac_oct2 || info->src_addr[2] != umac_oct3) return;

  // Channel sync: while the radio visits another channel (a search hop, a pull, a JOIN full-band scan) nothing heard
  // there is this mesh's business but channel-sync frames, which ride the ETM struct (handled below). WCB_ChanSync.h.
  if (chanSyncRadioAway() && len != sizeof(espnow_struct_message_etm)) return;

  // OTA struct sizes must stay distinct from every other ESP-NOW packet — the
  // router below dispatches by size. WCB_OTA.cpp pins them to 55/243; assert no
  // clash so a future field edit can't silently route OTA into another handler.
  static_assert(
    sizeof(espnow_struct_ota_ctrl) != sizeof(espnow_struct_mgmt) &&
    sizeof(espnow_struct_ota_ctrl) != sizeof(espnow_struct_config_req) &&
    sizeof(espnow_struct_ota_ctrl) != sizeof(espnow_struct_config_frag) &&
    sizeof(espnow_struct_ota_ctrl) != sizeof(espnow_struct_remote_term) &&
    sizeof(espnow_struct_ota_ctrl) != sizeof(espnow_struct_message_etm) &&
    sizeof(espnow_struct_ota_ctrl) != sizeof(espnow_struct_message) &&
    sizeof(espnow_struct_ota_data) != sizeof(espnow_struct_mgmt) &&
    sizeof(espnow_struct_ota_data) != sizeof(espnow_struct_config_req) &&
    sizeof(espnow_struct_ota_data) != sizeof(espnow_struct_config_frag) &&
    sizeof(espnow_struct_ota_data) != sizeof(espnow_struct_remote_term) &&
    sizeof(espnow_struct_ota_data) != sizeof(espnow_struct_message_etm) &&
    sizeof(espnow_struct_ota_data) != sizeof(espnow_struct_message),
    "OTA ESP-NOW struct size collides with an existing packet — adjust OTA padding");

  // Same rule for the single-sequence request: it exists as its own struct only
  // because it must carry a 16-byte key, and it is routed purely by its size.
  static_assert(
    sizeof(espnow_struct_seqval_req) != sizeof(espnow_struct_mgmt) &&
    sizeof(espnow_struct_seqval_req) != sizeof(espnow_struct_config_req) &&
    sizeof(espnow_struct_seqval_req) != sizeof(espnow_struct_config_frag) &&
    sizeof(espnow_struct_seqval_req) != sizeof(espnow_struct_remote_term) &&
    sizeof(espnow_struct_seqval_req) != sizeof(espnow_struct_message_etm) &&
    sizeof(espnow_struct_seqval_req) != sizeof(espnow_struct_message) &&
    sizeof(espnow_struct_seqval_req) != sizeof(espnow_struct_ota_ctrl) &&
    sizeof(espnow_struct_seqval_req) != sizeof(espnow_struct_ota_data),
    "espnow_struct_seqval_req size collides with an existing packet — adjust key[] padding");

  // Handle known packet sizes
  if (len == sizeof(espnow_struct_mgmt)) {
    handleMgmtPacket(incomingData);
    return;
  }
  if (len == sizeof(espnow_struct_config_req)) {
    // CONFIG/STATS/ETM_REQ generate a blocking fragmented response (delay(20)/frag
    // + NVS) — DEFER to loop() (drainMgmtReqs) so we don't stall the WiFi task,
    // exactly like the OTA packets below. (STATS_REQ and ETM_REQ share this size.)
    uint8_t ptype = ((const espnow_struct_config_req*)incomingData)->packetType;
    if (ptype == PACKET_TYPE_CONFIG_REQ || ptype == PACKET_TYPE_CONFIG_REQ_PARTS ||
        ptype == PACKET_TYPE_STATS_REQ  || ptype == PACKET_TYPE_ETM_REQ || ptype == PACKET_TYPE_SEQ_REQ) {
      enqueueMgmtReq(incomingData, len);
    }
    return;
  }
  if (len == sizeof(espnow_struct_seqval_req)) {
    // Reads the sequence store and fragments a reply — deferred to loop() like its siblings. The names page
    // request and the results-in-parts requests share the size (espnow_struct_seqpage_req, _result_req,
    // _seqvalpart_req).
    uint8_t ptype = ((const espnow_struct_seqval_req*)incomingData)->packetType;
    if (ptype == PACKET_TYPE_SEQVAL_REQ || ptype == PACKET_TYPE_SEQ_PAGE_REQ || ptype == PACKET_TYPE_RESULT_REQ ||
        ptype == PACKET_TYPE_SEQVAL_PART_REQ)
      enqueueMgmtReq(incomingData, len);
    return;
  }
  if (len == sizeof(espnow_struct_config_frag)) {
    // Dispatch by packetType — STATS_FRAG and ETM_FRAG share the same struct size. CONFIG_PART
    // shares the config reassembly: its session key includes the type (handleConfigFragPacket).
    uint8_t ptype = ((const espnow_struct_config_frag*)incomingData)->packetType;
    if      (ptype == PACKET_TYPE_CONFIG_FRAG ||
             ptype == PACKET_TYPE_CONFIG_PART)  handleConfigFragPacket(incomingData);
    else if (ptype == PACKET_TYPE_SEQ_FRAG ||
             ptype == PACKET_TYPE_SEQ_PAGE)    handleSeqFragPacket(incomingData);
    else if (ptype == PACKET_TYPE_STATS_FRAG  || ptype == PACKET_TYPE_STATS_PART ||
             ptype == PACKET_TYPE_ETM_FRAG    || ptype == PACKET_TYPE_ETM_PART ||
             ptype == PACKET_TYPE_SEQVAL_FRAG || ptype == PACKET_TYPE_SEQVAL_PART)
      handleResultFragPacket(incomingData);   // a whole STATS / ETM / SEQVAL reply, or one part of one
    return;
  }
  // OTA over ESP-NOW (P2). ACK is relay-side + lightweight → handle inline here.
  // BEGIN/DATA/END/ABORT do BLOCKING flash work on the target → never in the WiFi
  // callback; enqueue and let drainOtaPackets() run them in loop() context.
  if (len == sizeof(espnow_struct_ota_ctrl)) {
    uint8_t ptype = ((const espnow_struct_ota_ctrl*)incomingData)->packetType;
    if (ptype == PACKET_TYPE_OTA_ACK) handleOtaAckRelay(incomingData);     // relay side, inline
    else                              enqueueOtaPacket(incomingData, len);  // target side, deferred
    return;
  }
  if (len == sizeof(espnow_struct_ota_data)) {
    enqueueOtaPacket(incomingData, len);   // target side, deferred to loop()
    return;
  }
  // Remote terminal output from a target board → print [TERM:N] to USB
  if (len == sizeof(espnow_struct_remote_term)) {
    rtermRelayHandlePacket(incomingData);
    return;
  }
  bool isETMPacket = false;
  if (len == sizeof(espnow_struct_message_etm)) {
    isETMPacket = true;
  } else if (len != sizeof(espnow_struct_message)) {
    return; // Unknown size - ignore
  }

  // ETM/non-ETM mismatch guards
  if (isETMPacket && !etmEnabled) {
    if (debugETM) Serial.println("[ETM] Received ETM packet but ETM disabled locally, ignoring.");
    return;
  }
  if (!isETMPacket && etmEnabled) {
    espnow_struct_message peek;
    memcpy(&peek, incomingData, sizeof(peek));
    int peekTarget = atoi(peek.structTargetID);
    bool isRawPacket = (peekTarget == WCB_TARGET_RAW_SERIAL || peekTarget == WCB_TARGET_KYBER || peek.structTargetID[0] == 'K');
    bool isPWMPacket     = (peek.structCommand[0] == ';' &&
                           (peek.structCommand[1] == 'P' || peek.structCommand[1] == 'p'));
    // Maestro script triggers are intentionally sent without ETM (fire-and-forget).
    // Allow them through regardless of local ETM mode.
    // <cmdChar>M, not any payload whose SECOND byte is M: '?M...' or 'xM...' passed the ETM-mismatch gate too (re-scan
    // #21). ';' as well, like the PWM test above, for a sender on the default.
    bool isMaestroPacket = ((peek.structCommand[0] == ';' || peek.structCommand[0] == CommandCharacter) &&
                            (peek.structCommand[1] == 'M' || peek.structCommand[1] == 'm'));
    // RC-Controller JSON bridge — RC firmware's rcTelemetry::tick() and
    // emit* helpers broadcast JSON over WCBClient WITHOUT ETM wrapping;
    // they're fire-and-forget telemetry (rc_hb / rc_ch / rc_trig / rc_mode)
    // that the config tool reads via the bridge.  Whitelist '{'-prefixed
    // payloads so they reach the normal RECEIVE PATH's JSON passthrough
    // below instead of being dropped by the ETM-mismatch filter.
    bool isRcJsonPacket  = (peek.structCommand[0] == '{');

    if (!isRawPacket && !isPWMPacket && !isMaestroPacket && !isRcJsonPacket) {
      if (debugEnabled || debugETM)
        Serial.println("[ETM] ⚠️  Dropped non-ETM packet — ETM is ON here but sender has ETM OFF. Enable ETM on all boards.");
      return;
    }
    // Fall through to normal receive path for raw, PWM, Maestro, and RC JSON.
  }

  // ---- ETM RECEIVE PATH ----
  if (isETMPacket) {
    espnow_struct_message_etm etmReceived;
    memcpy(&etmReceived, incomingData, sizeof(etmReceived));
    etmReceived.structPassword[sizeof(etmReceived.structPassword) - 1] = '\0';

    // strncmp at every password gate, never String(a) != String(b): a failed String allocation comes back empty and two
    // empties compare equal, so the gate passed on a starved heap (CLAUDE.md rule 14; WCB coverage re-scan #26).
    if (strncmp(etmReceived.structPassword, espnowPassword, sizeof(etmReceived.structPassword)) != 0) return;
    // MAC-octet check was redundant here — already enforced at the top of
    // espNowReceiveCallback (line ~2600).  Removed to avoid duplicate work.

    int senderWCB = atoi(etmReceived.structSenderID);
    int targetWCB = atoi(etmReceived.structTargetID);

    // ── Validate sender ONCE for all packet types ────────────────────────
    // Previously the bounds check only existed in the COMMAND branch (and
    // ran AFTER etmSendAck), so:
    //   • ACK path could index pendingAck / etmStats*[] with a noise-/
    //     attacker-supplied senderWCB
    //   • COMMAND path sent a spurious ACK to a non-existent peer before
    //     dropping the packet
    // Validate up-front so every downstream branch is safe. We allow
    // WCB_SPECIAL_PEER_ID for HEARTBEAT only; ACK/COMMAND are gated by
    // their own logic later.
    bool isSpecialPeer = (specialPeerEnabled && senderWCB == WCB_SPECIAL_PEER_ID);
    int  senderIdx     = senderWCB - 1;
    bool senderValid   = (senderWCB >= 1 && senderWCB <= MAX_WCB_COUNT &&
                          senderIdx  >= 0 && senderIdx  <  MAX_WCB_COUNT &&
                          senderWCB != WCB_Number);
    if (!senderValid) {
      if (debugETM) Serial.printf("[ETM] Dropped packet from invalid senderWCB=%d\n", senderWCB);
      return;
    }

    // ── Bind the claimed sender id to the sender's real MAC ──────────────────
    // Every WCB and every WCB_Client forces its STA MAC to the derived address
    // 02:oct2:oct3:00:00:<id>, so the LAST MAC octet IS the board number. A
    // packet whose structSenderID disagrees with its source MAC is either
    // spoofed (a rogue in-group node claiming another id) or a misconfigured
    // board; drop it before it can touch boardTable / ACK state / auto-join.
    // This closes ghost-ACK (a rogue satisfying an ACK the real board never
    // sent), phantom-online, and controller-alias spoofing. Safe as a hard rule
    // because no board on the mesh runs a non-derived MAC.
    if (info->src_addr[5] != senderWCB) {
      if (debugETM) Serial.printf("[ETM] Dropped id-spoof: senderWCB=%d but src MAC .%u\n",
                                  senderWCB, info->src_addr[5]);
      return;
    }

    // Channel-sync frames (MOVE / PROBE / PROBE_REPLY, ETM types 25-27): copied for loop() (chanSyncTick) and nothing
    // more - no decision, print or send here (rule 11), and no presence refresh: a PROBE or a pull comes from a board
    // visiting from another channel and gone 150 ms later, and marking it online would clear the very "board missing"
    // that its group's leader searches on. Firmware without channel sync drops these types at the fall-through return
    // at the end of this branch, after only the presence refresh below.
    if (etmReceived.structPacketType == chansync::PT_MOVE ||
        etmReceived.structPacketType == chansync::PT_PROBE ||
        etmReceived.structPacketType == chansync::PT_PROBE_REPLY) {
      chanSyncOnFrame(etmReceived.structPacketType, senderWCB, (const uint8_t *)etmReceived.structCommand);
      return;
    }
    // Visiting another channel: its heartbeats, adverts, ACKs and commands are not this mesh's (see the top gate).
    if (chanSyncRadioAway()) return;

    // Refresh the sender's online presence on EVERY valid received ETM
    // packet (not just heartbeats). Otherwise if heartbeats are dropped
    // but commands flow, etmAddToPendingTable would skip the peer for
    // ACK-pending tracking, leaving our unicast sends to it un-retried.
    bool isBootAnnounce = (etmReceived.structPacketType == PACKET_TYPE_ETM_BOOT);
    if (wcbPeerActive[senderIdx] || isSpecialPeer) {
      // WiFi task, core 0: the loop() sweep clears the same pair on core 1, so both stores and
      // the edge test go through boardTableMux (boardMarkSeen); the print stays outside it (#80).
      bool wasOffline     = boardMarkSeen(senderIdx);
      // A boot announce always re-prints "came ONLINE" (even if we still thought
      // the board was up) so the wizard re-establishes the relay session after a
      // reboot too fast to have crossed our offline threshold (e.g. an OTA).
      if (wasOffline || isBootAnnounce) {
        // Queued, not printed: this is the WiFi task (rule 11, F18); loop() prints it (drainStatusOut).
        statusQueueOut("[ETM] WCB%d came ONLINE%s (src MAC: %02X:%02X:%02X:%02X:%02X:%02X)",
                       senderWCB, isBootAnnounce ? " (boot)" : "",
                       info->src_addr[0], info->src_addr[1], info->src_addr[2],
                       info->src_addr[3], info->src_addr[4], info->src_addr[5]);
      }
    }

    // A rebooted sender restarts its sequence counter at 1, but our duplicate ring still holds
    // the seqs it used before the reboot — so its first commands matched a "already seen" entry
    // and were ACKed and then silently NOT executed. Clear this sender's history on a boot
    // announce so the reused low seqs are treated as new.
    // Whether or not we count the sender as a peer right now: its commands are deduplicated (and run) either way, and
    // a temporary client re-joining under the same id is re-adopted only when its WDP advert is digested, which can
    // land after all three of its announces. Gated on the peer, W1 kept a re-joined probe's old seqs and dropped two of
    // its first four commands (client_mesh.rejoin_seq_reuse, run 20261007-090301). The password and the id-to-MAC
    // binding above already vouch for the sender, and this runs on the WiFi task like the ring's other users.
    // Once per boot: a board sends three announces ~1.2 s apart, and clearing on each one would let the retry of a
    // command it sent between them (ACK lost) run a second time. Later announces within 4 s are presence only.
    if (isBootAnnounce && (etmBootClearMs[senderIdx] == 0 || millis() - etmBootClearMs[senderIdx] > 4000)) {
      for (int h = 0; h < ETM_SEQ_HISTORY; h++) etmSeqHistory[senderIdx][h] = 0;
      etmSeqHistoryIdx[senderIdx] = 0;
      etmBootClearMs[senderIdx] = millis() | 1;
    }

    // WDP discovery advert, or a WDP-DA device-list frame — presence already refreshed
    // above; decode off the WiFi task (loop(), drainWdpPackets).
    if (etmReceived.structPacketType == PACKET_TYPE_WDP ||
        etmReceived.structPacketType == PACKET_TYPE_WDP_DA) {
      enqueueWdpPacket(incomingData);
      return;
    }

    if (etmReceived.structPacketType == PACKET_TYPE_HEARTBEAT ||
        etmReceived.structPacketType == PACKET_TYPE_ETM_BOOT) {
      if (debugETM) Serial.printf("[ETM] %s from WCB%d\n",
                    etmReceived.structPacketType == PACKET_TYPE_ETM_BOOT ? "Boot announce" : "Heartbeat",
                    senderWCB);
      return;
    }

    if (etmReceived.structPacketType == PACKET_TYPE_ACK) {
      if (targetWCB == WCB_Number) {
        // Defer to loop() — never mutate the pending table from the WiFi task.
        etmEnqueueAck(senderWCB, etmReceived.structSequenceNumber);
      }
      return;
    }

    if (etmReceived.structPacketType == PACKET_TYPE_COMMAND) {
        if (targetWCB != 0 && targetWCB != WCB_Number) return;

        // ACK - even duplicates (so an ensured sender stops retrying). Safe now
        // because senderWCB was validated above.
        //
        // EXCEPTION: best-effort JSON telemetry broadcasts (a chatty controller
        // such as NaviCore streaming rc_hb / rc_ch at up to 5 Hz, sent with
        // ensured=false to targetWCB 0) must NOT be ACKed. The sender never tracks
        // these, so a per-frame unicast ACK back to it is pure waste — worse, the
        // failing-ACK stream (the controller is busy transmitting and often won't
        // MAC-ACK them) saturates OUR ESP-NOW TX queue and starves our own
        // heartbeats/adverts until the mesh marks US offline. Ensured unicast
        // commands (targetWCB == WCB_Number) and ;-command broadcasts (payload is
        // not bare JSON) still ACK exactly as before.
        bool bestEffortTelemetry =
            (targetWCB == 0 && etmReceived.structCommand[0] == '{');
        if (restartImminent) return;          // not ACKed, not queued: the sender retries after the reboot
        // Nor when the command queue cannot take it. The ACK tells the sender it arrived, and a full queue then
        // discarded it (tracker #108: seven times during etm.seq_wrap's console flood). Unacknowledged, the sender
        // retries, and by then the queue has usually drained; if it has not, the sender reports the failure. The
        // window between this check and the enqueue below stays open to another task filling the queue meanwhile.
        if (!bestEffortTelemetry &&
            !commandQueueCanTake(etmReceived.structCommand, sizeof(etmReceived.structCommand))) {
          etmQueueFullRefused++;
          return;
        }
        if (!bestEffortTelemetry)
            etmSendAck(senderWCB, etmReceived.structSequenceNumber);

        // Duplicate detection over a per-sender window (senderIdx validated above).
        // Checking the last ETM_SEQ_HISTORY seqs (not just the previous one) catches
        // a retry of an OLDER seq that arrives after a newer seq — which a single
        // slot missed, re-executing the command.
        uint16_t rxSeq = etmReceived.structSequenceNumber;
        bool isDuplicate = false;
        for (int h = 0; h < ETM_SEQ_HISTORY; h++) {
            if (etmSeqHistory[senderIdx][h] == rxSeq) { isDuplicate = true; break; }
        }
        // Don't let best-effort telemetry (never retried) churn the ring — otherwise
        // a chatty sender's telemetry evicts a real command's seq before its retry
        // arrives, and the retry re-executes. Telemetry needs no dedup anyway.
        if (!isDuplicate && !bestEffortTelemetry) {
            etmSeqHistory[senderIdx][etmSeqHistoryIdx[senderIdx]] = rxSeq;
            etmSeqHistoryIdx[senderIdx] =
                (uint8_t)((etmSeqHistoryIdx[senderIdx] + 1) % ETM_SEQ_HISTORY);
        }

        if (isDuplicate) {
            if (debugETM) {
                Serial.printf("[ETM] Duplicate seq %d from WCB%d - ACKd but not executed\n",
                            etmReceived.structSequenceNumber, senderWCB);
            }
            colorWipeStatus("ES", blue, 10);
            return;
        }

        // No guaranteed terminator in a fixed 200-byte field: force one, as the plain path does (re-scan #25).
        etmReceived.structCommand[sizeof(etmReceived.structCommand) - 1] = '\0';
        String etmCmd = String(etmReceived.structCommand);

        // CRC verification if enabled — strip "|CRC<hex>" suffix before further processing
        if (etmChecksumEnabled) {
            int crcIdx = etmCmd.lastIndexOf("|CRC");
            if (crcIdx == -1) {
                if (debugETM) Serial.printf("[ETM] seq %d rejected: missing CRC\n",
                                            etmReceived.structSequenceNumber);
                colorWipeStatus("ES", blue, 10);
                return;
            }
            String payload    = etmCmd.substring(0, crcIdx);
            String crcStr     = etmCmd.substring(crcIdx + 4);
            uint32_t rxCRC    = strtoul(crcStr.c_str(), NULL, 16);
            uint32_t calcCRC  = calculateCRC32(payload);
            if (rxCRC != calcCRC) {
                if (debugETM) Serial.printf("[ETM] seq %d rejected: CRC mismatch (rx %08X calc %08X)\n",
                                            etmReceived.structSequenceNumber, rxCRC, calcCRC);
                colorWipeStatus("ES", blue, 10);
                return;
            }
            etmCmd = payload;  // strip CRC suffix before executing
        }

        // Wizard-origin marker: MGMT relay prepends '\x01' (SOH) to single-chunk payloads
        // routed via ETM. This tells the target not to set lastReceivedViaESPNOW, so the
        // command is allowed to broadcast via ESP-NOW (loop prevention must not apply to
        // wizard-issued commands). Board-to-board ETM never adds this marker, so normal
        // loop prevention stays intact.
        bool wizardOrigin = (etmCmd.length() > 0 && (uint8_t)etmCmd[0] == 0x01);
        if (wizardOrigin) etmCmd = etmCmd.substring(1);  // strip marker before executing
        // The origin flags (lastReceivedViaESPNOW, inSequenceBody) are NOT written here. This is the WiFi task, and
        // the flags describe the command the LOOP task is running: set from here, a received command landed while
        // processBroadcastCommand wrote a typed broadcast to the local ports and dropped its mesh copy, silently -
        // the ports still printed it (WCB coverage re-scan #3). Before that, JSON telemetry at 5 Hz did the same
        // (input.bcast_fanout). Every command from here is enqueued with its origin stated instead (below).
        colorWipeStatus("ES", green, 200);

        if (debugETM) {
            Serial.printf("[ETM] Received seq %d from WCB%d%s: %s\n",
                        etmReceived.structSequenceNumber, senderWCB,
                        wizardOrigin ? " [wizard]" : "", etmCmd.c_str());
        }

        if (etmCmd.startsWith("ETMLOAD")) etmLoadRequested = true;   // ?ETM,CHAR phase 3 (re-scan #4)
        if (!etmCmd.startsWith("ETMCHAR_") && !etmCmd.startsWith("ETMLOAD")) {
            // ── RC-Controller bridge (JSON passthrough) ─────────────────────
            // RC-Controller firmware (rc_telemetry.h) broadcasts JSON
            // telemetry (rc_hb / rc_ch / rc_trig / rc_mode / PONG) over the
            // ESP-NOW network so config_tool/index.html running in a browser
            // can manage remote RCs through this USB-tethered WCB.  Any
            // payload that starts with '{' is JSON and must NOT go through
            // the WCB ;-command parser — just print it to USB Serial so the
            // config tool's Web Serial reader picks it up.  Outbound
            // (config tool → WCB → RC) rides the existing ;<rcId>,<json>
            // syntax which the standard command path already relays.
            if (etmCmd.length() > 0 && etmCmd[0] == '{') {
                // Only relay if a USB host has been actively using us as a
                // WCB bridge within the last ~20 s (see rcJsonRelay...
                // declaration above).  Without this gate, the RC's 0.5 Hz
                // rc_hb spams the serial port of anyone tethered for any
                // other reason — confusing and wasteful.  We still consume
                // the packet (no fall-through to the WCB command parser);
                // we just don't echo it to USB.
                //
                // Note: we push to the relay queue rather than calling
                // Serial.println here directly — we're on the WiFi task
                // (Core 0) and Serial isn't atomic across cores.  The
                // main loop drains the queue safely on Core 1.
                // Relay ALL RC JSON telemetry (rc_hb / rc_ch / rc_trig / rc_mode) to a
                // subscribed host. rc_ch (the high-rate channel/stick stream) USED to be
                // dropped here ("nothing consumes it, floods USB") — but the NaviCore
                // config tool's live channel monitor now consumes it over Via-WCB. And
                // the RC only broadcasts rc_ch while a host is actively subscribed to IT
                // (its own 15s ;w20 gate), so relaying it here can't flood an idle link:
                // no config tool subscribed ⇒ no rc_ch on the mesh ⇒ nothing to relay.
                if (rcJsonRelaySubscribed() && !otaRelayForwarding()) {
                    enqueueRcJsonRelay(etmCmd);
                    // NB: do NOT renew the subscription here. The window is
                    // driven SOLELY by explicit host activity — a ;w command or
                    // the Wizard's bare-;w keep-alive. Self-renewing on the
                    // controller's own 0.5 Hz rc_hb made the subscription
                    // immortal, so a single ;w left USB streaming forever.
                }
                colorWipeStatus("ES", blue, 10);
                return;
            }

            // General-debug visibility: mirror what processIncomingSerial prints
            // for locally-typed commands, so ?DEBUG,ON shows ETM-received
            // commands without needing the more verbose ?DEBUG,ETM,ON.
            // Exceptions, which ride ?DEBUG,MGMT with the rest of the relay traffic:
            // ?STATS,RPT telemetry is high-rate internal chatter (every board reports
            // its delivery counters periodically), matching storeReportedStats(); and
            // ?RTERM,* is the Wizard's remote-terminal plumbing - it re-arms every
            // managed board's session every 12 s (app.js RTERM_KEEPALIVE_MS), so under
            // ?DEBUG,ON a board printed "Processing ETM input from WCB20: ?RTERM,START,20"
            // every 12 s between the commands being debugged (Greg, 2026-10-15: "if
            // anything its a mgmt debug thing").
            {
                String etmUp = etmCmd; etmUp.toUpperCase();
                const String lfi(LocalFunctionIdentifier);
                const bool mgmtChatter = etmUp.startsWith(lfi + "STATS,RPT") || etmUp.startsWith(lfi + "RTERM,");
                if (mgmtChatter ? debugMGMT : debugEnabled)
                    Serial.printf("Processing ETM input from WCB%d: %s\n", senderWCB, etmCmd.c_str());
            }

            // Mirror the local-serial dispatch (WCB.ino:4863) so ETM-received
            // chains behave identically to locally-typed ones:
            //   - Timer chains ("...^;t<ms>^..." / "...^;t<ms>,cmd^...") must
            //     go through parseCommandGroups so ;t segments become inter-
            //     group delays rather than being enqueued as bogus commands
            //     (which previously surfaced as "Invalid Serial Command").
            //     The !startsWith(LFI) guard matches the local-serial path:
            //     ? config commands are never timer-parsed.
            //   - Non-timer payloads still go through parseCommandsAndEnqueue,
            //     which properly splits on the command delimiter and handles
            //     ?CS / ?SEQ,SAVE / ?MGMT boundaries (the reason this branch
            //     used parseCommandsAndEnqueue instead of enqueueCommand to
            //     begin with — see history below).
            //   Reference: WCB_Storage.cpp:476 SEQ playback uses the same
            //   gate, and is the canonical pattern.
            //
            // Historical: parseCommandsAndEnqueue replaced a raw enqueueCommand
            // here so wizard-relayed payloads like "?LABEL,S2,x^?BCAST,OUT,S2,OFF^..."
            // would split on the delimiter (otherwise LABEL saved the whole
            // tail "x^?BCAST,..." verbatim to NVS). That fix is preserved by
            // the else branch below.
            //
            // RC alias query: a peer (NaviCore, device 20) sends "?WHOAMI" to
            // learn who we are. Reply with our board number + friendly alias
            // over the mesh so it can label us in its monitor. Sent back as a
            // normal COMMAND packet (the only type NaviCore's WCB_Client
            // ingests). Handled here, where senderWCB is known, rather than the
            // generic command queue — a single short unicast, no relay/enqueue.
            if (etmCmd.equalsIgnoreCase("?WHOAMI")) {
                // Reply as JSON so NaviCore's rcTelemetry::handle() ingests it
                // via its normal type-dispatch (it only parses commands that
                // start with '{'). Escape the alias for safe embedding.
                String esc = wcb_alias;
                esc.replace("\\", "\\\\");
                esc.replace("\"", "\\\"");
                String reply = "{\"type\":\"wcb_alias\",\"id\":" + String(WCB_Number) +
                               ",\"alias\":\"" + esc + "\"}";
                // This runs on the WiFi recv-callback task, so it must NOT go through
                // sendESPNowMessage(..., true) — that would insert into the loop-task-only
                // pending table. But a plain non-ETM send is not deliverable either: a peer
                // running ETM ingests only the 252-byte frame and routes the 249-byte one to
                // its raw hook, so every reply was silently dropped and the ?WHOAMI fallback
                // was dead (the alias still arrived via WDP TLV 0x01, but up to 60 s later —
                // and never at all for a board running ETM with ?WDP,OFF). Send a correctly
                // shaped ETM frame WITHOUT tracking it; nothing needs the retry, since the
                // querier re-asks up to 4 times per online session.
                if (etmEnabled) sendEtmCommandUntracked((uint8_t)senderWCB, reply.c_str());
                else            sendESPNowMessage((uint8_t)senderWCB, reply.c_str(), false);
                colorWipeStatus("ES", blue, 10);
                return;
            }
            // A native Maestro read received over the mesh must reply to the SENDER —
            // rewrite ;M<dev>,getX → ;MG<dev>,<sender>,getX so the get-query path routes
            // the reply home (:MQR to a controller like NaviCore, ;M! to a peer WCB).
            maestroRewriteInboundGet(etmCmd, senderWCB);
            if (isTimerChain(etmCmd)) {
                // parseCommandGroups mutates a std::vector iterated by loop();
                // defer to loop() via the pendingTimerChainQueue (see comment
                // at the queue's declaration). Origin stated, as for the queue below.
                enqueuePendingTimerChain(etmCmd, wizardOrigin ? 0 : 1, 0);
            } else {
                // Explicit origin: a wizard-relayed command is NOT mesh-origin (so it may
                // re-broadcast), anything else on this path is. Passing it beats reading the
                // global, which serialCommandTask or the loop drain can overwrite in between.
                parseCommandsAndEnqueue(etmCmd, 0, wizardOrigin ? 0 : 1, 0);
            }
        }
        colorWipeStatus("ES", blue, 10);
    }
    return;
  }
  // ---- END ETM RECEIVE PATH ----

  // ---- NORMAL RECEIVE PATH ----
  espnow_struct_message received;
  memcpy(&received, incomingData, sizeof(received));
  received.structPassword[sizeof(received.structPassword) - 1] = '\0';

  if (strncmp(received.structPassword, espnowPassword, sizeof(received.structPassword)) != 0) return;

  int senderWCB = atoi(received.structSenderID);
  int targetWCB = atoi(received.structTargetID);

  bool isPWMCommand = (received.structCommand[0] == ';' &&
                       (received.structCommand[1] == 'P' || received.structCommand[1] == 'p'));

  if (debugEnabled && targetWCB != WCB_TARGET_KYBER && !isPWMCommand && received.structTargetID[0] != 'K' && targetWCB != WCB_TARGET_RAW_SERIAL) {
    Serial.printf("Sender ID: WCB%d, Target ID: WCB%d\n", senderWCB, targetWCB);
  }

  if (info->src_addr[1] != umac_oct2 || info->src_addr[2] != umac_oct3) {
    if (debugEnabled) { Serial.println("Received message from an unrelated WCB group, ignoring."); }
    return;
  }

  // RC passthrough heard: this board is in use, and channel sync does not take its radio off the channel meanwhile
  // (chanSyncRcInUse). One store; everything else about the frame is decided below, as before.
  if (isPWMCommand || received.structTargetID[0] == 'K' || targetWCB == WCB_TARGET_KYBER ||
      targetWCB == WCB_TARGET_RAW_SERIAL)
    chanSyncRcRxMs = millis() | 1;

  // Kyber targeted forwarding
  if (received.structTargetID[0] == 'K') {
    uint8_t destWCB  = received.structCommand[0];
    uint8_t destPort = received.structCommand[1];
    size_t chunkLen  = (uint8_t)received.structCommand[2] | ((uint8_t)received.structCommand[3] << 8);

    // Bounds check the wire-supplied length BEFORE any read/write past
    // structCommand+4. structCommand is 200 bytes; data starts at +4, so the
    // max valid chunkLen is 196. The Kyber-broadcast (just below) and
    // raw-serial paths have their own equivalent guards (180 / 177). Without
    // this check, a malformed packet with chunkLen >= 197 reads past the
    // local struct copy into adjacent stack memory.
    if (chunkLen == 0 || chunkLen > 196) {
      if (debugMaestro || debugEnabled)
        Serial.printf("[MAESTRO] Targeted Kyber rejected from WCB%d: bad chunkLen=%u\n",
                      senderWCB, (unsigned)chunkLen);
      return;
    }
    if (destPort < 1 || destPort > 5) {
      if (debugMaestro || debugEnabled)
        Serial.printf("[MAESTRO] Targeted Kyber rejected from WCB%d: bad destPort=%u\n",
                      senderWCB, (unsigned)destPort);
      return;
    }

    if (debugMaestro) {
      uint8_t *dataPtr = (uint8_t *)(received.structCommand + 4);
      Serial.printf("[MAESTRO] WCB%d → WCB%d Serial%d  %d byte%s: ",
                    senderWCB, destWCB, destPort, (int)chunkLen, chunkLen == 1 ? "" : "s");
      for (int i = 0; i < (int)chunkLen; i++) {
        Serial.printf("%02X ", dataPtr[i]);
      }
      Serial.println();
    }

    if (destWCB == WCB_Number) {
      meshSerialWrite(destPort, (uint8_t *)(received.structCommand + 4), chunkLen);
      // No flush() — we're in the ESP-NOW receive callback (WiFi task). write()
      // queues into the UART TX buffer and it drains async; flush() would block
      // the WiFi task until the FIFO empties (~200ms on a SW UART), dropping
      // inbound ESP-NOW frames. Mirrors WCB_Maestro's deliberate no-flush sends.
    }
    return;
  }

  // Kyber broadcast
  if (targetWCB == WCB_TARGET_KYBER) {
    size_t chunkLen = (uint8_t)received.structCommand[0] | ((uint8_t)received.structCommand[1] << 8);
    if (chunkLen > 180 || chunkLen == 0) {
      if (debugEnabled) Serial.printf("Invalid bridging chunk length: %d, Ignoring.\n", (int)chunkLen);
      return;
    }

    if (debugMaestro) {
      uint8_t *dataPtr = (uint8_t *)(received.structCommand + 2);
      Serial.printf("[MAESTRO] WCB%d broadcast  %d byte%s: ",
                    senderWCB, (int)chunkLen, chunkLen == 1 ? "" : "s");
      for (int i = 0; i < (int)chunkLen; i++) {
        Serial.printf("%02X ", dataPtr[i]);
      }
      Serial.println();
    }

    const uint8_t *dataPtr = (uint8_t *)(received.structCommand + 2);
    // Once per local PORT, not per Maestro slot: daisy-chained Maestros share one serial line, so two local ids on it
    // got every chunk twice and each frame arrived as garbage. The send side has the same mask (sentLocalPorts, in the
    // Kyber forwarders); this side lacked it (WCB coverage re-scan #11).
    uint8_t wrotePorts = 0;
    auto writeOncePerPort = [&](int port) {
      if (port < 1 || port > 5 || (wrotePorts & (1 << port))) return;
      wrotePorts |= (uint8_t)(1 << port);
      meshSerialWrite(port, dataPtr, chunkLen);
    };
    if (Kyber_Local) {
      // Write to every locally configured Maestro port
      for (int i = 0; i < MAX_MAESTROS_PER_WCB; i++) {
        if (maestroConfigs[i].configured && maestroConfigs[i].remoteWCB == 0 && maestroConfigs[i].serialPort > 0) {
          writeOncePerPort(maestroConfigs[i].serialPort);
        }
      }
      // Also echo back to the local Kyber port
      if (kyberLocalPort > 0) writeOncePerPort(kyberLocalPort);
    } else if (Maestro_Remote) {
      // Write to every locally configured Maestro port
      for (int i = 0; i < MAX_MAESTROS_PER_WCB; i++) {
        if (maestroConfigs[i].configured && maestroConfigs[i].remoteWCB == 0 && maestroConfigs[i].serialPort > 0) {
          writeOncePerPort(maestroConfigs[i].serialPort);
        }
      }
      const bool wroteAny = (wrotePorts != 0);
      // Backward-compat fallback: if no local Maestro configs exist yet,
      // write to Serial1 (the legacy hardcoded port) so boards that haven't
      // been reconfigured still work.
      if (!wroteAny) Serial1.write(dataPtr, chunkLen);
    }
    return;
  }

  // Raw serial mapping
  if (targetWCB == WCB_TARGET_RAW_SERIAL) {
    uint8_t targetPort = (uint8_t)received.structCommand[0];
    size_t chunkLen    = (uint8_t)received.structCommand[1] | ((uint8_t)received.structCommand[2] << 8);
    if (chunkLen > RAW_SERIAL_MAX_CHUNK || chunkLen == 0 || targetPort < 1 || targetPort > 5) {
      if (debugMaestro)
        Serial.printf("[MAESTRO] Invalid chunk from WCB%d: port=%d, len=%d — rejected\n",
                      senderWCB, targetPort, (int)chunkLen);
      return;
    }
    meshSerialWrite(targetPort, (uint8_t *)(received.structCommand + 3), chunkLen);
    // No flush() — same reason as the targeted-Kyber path above: flushing here
    // blocks the WiFi task (ESP-NOW) until the UART drains. write() drains async.
    if (debugMaestro) {
      Serial.printf("[MAESTRO] WCB%d → Serial%d  %d byte%s: ",
                    senderWCB, targetPort, (int)chunkLen, chunkLen == 1 ? "" : "s");
      const uint8_t* dataPtr = (const uint8_t*)(received.structCommand + 3);
      for (size_t i = 0; i < chunkLen; i++) {
        if (dataPtr[i] < 0x10) Serial.print("0");
        Serial.print(dataPtr[i], HEX);
        if (i < chunkLen - 1) Serial.print(" ");
      }
      Serial.println();
    }
    if (debugRawSerial) {
      Serial.printf("[RAW] W%d → S%d (ESP-NOW)  %d byte%s: ",
                    senderWCB, targetPort, (int)chunkLen, chunkLen == 1 ? "" : "s");
      const uint8_t* dataPtr = (const uint8_t*)(received.structCommand + 3);
      for (size_t i = 0; i < chunkLen; i++) {
        if (dataPtr[i] < 0x10) Serial.print("0");
        Serial.print(dataPtr[i], HEX);
        if (i < chunkLen - 1) Serial.print(" ");
      }
      Serial.println();
    }
    return;
  }

  // Normal command for this board. The origin flags are not written on the WiFi task (see the ETM branch
  // above); the command is enqueued below with its origin stated.
  colorWipeStatus("ES", green, 200);

  if (targetWCB != 0 && targetWCB != WCB_Number) {
    if (debugEnabled) Serial.println("Message not for this WCB, ignoring.");
    colorWipeStatus("ES", blue, 10);
    return;
  }

  // structCommand is a fixed-size field with no guaranteed NUL terminator (a
  // malicious/garbled in-group packet can fill all 200 bytes). Force a terminator
  // so String()'s strlen can't run off the end of the received stack struct.
  received.structCommand[sizeof(received.structCommand) - 1] = '\0';
  String receivedCmd = String(received.structCommand);

  // Strip the wizard-origin SOH marker here too. handleMgmtForward prepends '\x01' to every
  // single-chunk relayed command and sends it with useETM=true — but sendESPNowMessage only takes
  // the ETM path when ETM is ENABLED, so with ?ETM,OFF the marked payload arrived as an ordinary
  // 249-byte packet down this path, where nothing removed it. The leading 0x01 then broke every
  // prefix test (trim() does not strip it) and the command was silently discarded as unknown —
  // while multi-chunk config push still worked, making the relay look healthy.
  // Mirrors the ETM branch: a wizard-origin command is NOT mesh-origin, so it may re-broadcast.
  bool wizardOriginPlain = (receivedCmd.length() > 0 && (uint8_t)receivedCmd[0] == 0x01);
  if (wizardOriginPlain) {
    receivedCmd = receivedCmd.substring(1);
  }

  if (receivedCmd.startsWith("ETMLOAD")) {
    etmLoadRequested = true;   // processETMLoad starts it on the loop task
    return;
  }
  if (receivedCmd.startsWith("ETMCHAR_")) {
    return;
  }

  // ── RC-Controller bridge (JSON passthrough, non-ETM path) ───────────────
  // Mirror of the bridge code in the ETM RECEIVE PATH above — see the
  // comment there for rationale.  RC-Controllers emit JSON ({"type":"rc_hb",
  // ...}, {"type":"rc_ch", ...}, etc.); just relay to USB Serial so the
  // config tool's Web Serial reader sees it, bypassing the WCB ;-command
  // parser which doesn't understand JSON.  Gated on
  // rcJsonRelaySubscribedUntilMs so we only spam USB when a host is
  // actively using us as a WCB bridge (see declaration near top of file).
  // Uses the relay queue + main-loop drain pattern for cross-core safety.
  if (receivedCmd.length() > 0 && receivedCmd[0] == '{') {
    // Relay ALL RC JSON telemetry (rc_hb / rc_ch / rc_trig / rc_mode) to a subscribed
    // host. rc_ch was previously dropped here as "unconsumed / floods USB", but the
    // config tool's live channel monitor now consumes it, and the RC only broadcasts
    // rc_ch while a host is subscribed to it (15s ;w20 gate) — so it can't flood an
    // idle link (no subscriber ⇒ no rc_ch on the mesh ⇒ nothing to relay).
    if (rcJsonRelaySubscribed() && !otaRelayForwarding()) {
      enqueueRcJsonRelay(receivedCmd);
      // Do NOT renew here — the subscription is host-driven only (see the
      // matching note in the ETM passthrough path above). Self-renewing on
      // rc_hb made the relay perpetual after a single ;w.
    }
    colorWipeStatus("ES", blue, 10);
    return;
  }

  // Non-ETM fallback path in the same callback. Use the same timer-aware /
  // delimiter-aware dispatch as the local-serial entry point (WCB.ino:4863)
  // and the ETM-tracked branch above, so ANY ESP-NOW-delivered payload —
  // including chained commands and timer chains — behaves identically to a
  // command typed at the local serial terminal. A raw enqueueCommand here
  // would queue the whole chain as one item and break ;t<ms> + ^ chains.
  if (debugEnabled)
      Serial.printf("Processing ESP-NOW input: %s\n", receivedCmd.c_str());
  // Native Maestro read over the mesh → reply to the SENDER (see the ETM branch above).
  maestroRewriteInboundGet(receivedCmd, senderWCB);
  if (isTimerChain(receivedCmd)) {
    // Same race-avoidance as the ETM branch above: defer parseCommandGroups
    // to loop() via the queue (see pendingTimerChainQueue comment), origin stated.
    enqueuePendingTimerChain(receivedCmd, wizardOriginPlain ? 0 : 1, 0);
  } else {
    // Same explicit origin as the ETM branch — see the note there.
    parseCommandsAndEnqueue(receivedCmd, 0, wizardOriginPlain ? 0 : 1, 0);
  }
  colorWipeStatus("ES", blue, 10);
}
void espNowSendCallback(const wifi_tx_info_t *tx_info, esp_now_send_status_t status) {
    wcbEspNowSendDone();   // one frame fewer in flight: a paced sender may go on (WCB_EspNow.h)
    if (status != ESP_NOW_SEND_SUCCESS) {
        if (debugETM || debugEnabled) {
            Serial.printf("[SEND CB] MAC-layer FAILED to: %02X:%02X:%02X:%02X:%02X:%02X\n",
                tx_info->des_addr[0], tx_info->des_addr[1], tx_info->des_addr[2],
                tx_info->des_addr[3], tx_info->des_addr[4], tx_info->des_addr[5]);
        }
    }
}

// ── The ESP-NOW transmit wedge's remedies (tracker #112; the why and the ladder: WCB_EspNow.h) ─────────────────────
// WCB_EspNow.cpp decides when; this file holds what a restart has to put back - the callbacks, the peers and, for a
// WiFi driver restart, everything setup() gave the radio before esp_now_init(). Run from loop() only (rule 11), never
// while the radio is away on another channel or a restart is pending (rule 18: the remedy puts the radio on the home
// channel, and a pending restart clears the wedge anyway).

// Why the WiFi driver may not be restarted on this board now, or nullptr. An access point or a joined network is never
// torn down under its clients and sockets (docs/WIFI_DESIGN.md §4); an OTA session is left to finish.
static const char *espNowWifiRestartRefusal() {
  if (!wcbWifiBootedOff()) return "this board runs WiFi - its access point or network join would go down with it";
  if (otaActiveSession())  return "an OTA session is running";
  return nullptr;
}

// Every peer setup() and the membership code registered, from RAM: the WCBQ floor, the learned and temporary members
// (wcbPeerActive), the controller peer, the broadcast address. On-demand peers (an OTA or remote-terminal partner, an
// ETM ACK target) are added again by their own send paths. Returns how many the driver took.
static int espNowRegisterPeersAgain() {
  int n = 0;
  auto add = [&n](const uint8_t *mac) {
    if (esp_now_is_peer_exist(mac)) return;
    esp_now_peer_info_t p = {};
    memcpy(p.peer_addr, mac, 6);
    p.channel = 0;
    p.encrypt = false;
    if (esp_now_add_peer(&p) == ESP_OK) n++;
  };
  for (int i = 0; i < MAX_WCB_COUNT; i++) {
    if (i + 1 == WCB_Number) continue;
    const bool special = specialPeerEnabled && (i + 1) == WCB_SPECIAL_PEER_ID;
    if (wcbPeerActive[i] || special) add(WCBMacAddresses[i]);
  }
  add(broadcastMACAddress[0]);
  return n;
}

// Remedy 1: ESP-NOW from scratch. Remedy 2 (wifiToo): the WiFi driver too - esp_wifi_stop/deinit/init/start through
// WiFi.mode(), the only cure the upstream reports found (esp-idf #18682, #19269) - then the radio as setup() leaves it:
// power save off, the region, the home channel (channel sync's, which a live MOVE may have changed), the mesh MAC.
static void espNowRestartForWedge(bool wifiToo) {
  wcbEspNowRestartBegin(wifiToo);      // from here every send returns NOT_INIT, and the peer-add paths stand aside
  espNowInitialized = false;
  // A sender that read the gate just before it closed - the WiFi task's ACK in a receive callback, another task's
  // send - is through the driver call in microseconds; let it finish before the driver's state goes.
  delay(20);
  esp_now_deinit();
  esp_err_t e = ESP_OK;
  if (wifiToo) {
    WiFi.mode(WIFI_OFF);
    WiFi.setSleep(false);              // before the mode, as in setup(): the core's STA_START handler applies it
    if (!WiFi.mode(WIFI_STA)) e = ESP_ERR_WIFI_NOT_INIT;
    if (e == ESP_OK) {
      esp_wifi_set_ps(WIFI_PS_NONE);
      chanSyncReapplyRegion();
      const esp_err_t ce = esp_wifi_set_channel(chanSyncHomeChannel(), WIFI_SECOND_CHAN_NONE);
      const esp_err_t me = esp_wifi_set_mac(WIFI_IF_STA, WCBMacAddresses[WCB_Number - 1]);
      // Either one failed leaves the board off the mesh with ESP-NOW running: said, ungated, so the next line's
      // "restarted" is not read as a recovery.
      if (ce != ESP_OK || me != ESP_OK)
        Serial.printf("[MESH] ESP-NOW transmit wedged: after the WiFi driver restart the channel (%s) or the mesh MAC "
                      "(%s) did not go back - ?reboot\n", esp_err_to_name(ce), esp_err_to_name(me));
    }
  }
  if (e == ESP_OK) e = esp_now_init();
  int peers = 0;
  if (e == ESP_OK) {
    espNowInitialized = true;
    esp_now_register_send_cb(espNowSendCallback);   // first, as in setup(): a frame sent before it holds its slot
    esp_now_register_recv_cb(espNowReceiveCallback);
    peers = espNowRegisterPeersAgain();
  }
  wcbEspNowRestartEnd(wifiToo ? 2 : 1, e, peers);
}

// loop(): ESP-NOW's drop and stall reports, and the wedge watch with its remedies.
static void espNowTxService() {
  const bool hold = chanSyncRadioAway() || rebootPending || pwmRebootPending;
  const uint8_t remedy = wcbEspNowService(hold, espNowWifiRestartRefusal());
  if (remedy == 3) rebootPending = true;          // out of remedies: the deferred restart (its line is printed)
  else if (remedy) espNowRestartForWedge(remedy == 2);
}

//*******************************
/// Kyber Serial Forwarding Commands
//*******************************
void forwardDataFromKyber() {
  if (kyberLocalPort == 0) return;  // Kyber port not configured
  if (kyberLocalPort == serialReconfigPort) return;   // being torn down and re-begun (applyLiveBaud, tracker #105)

  // Drain the entire RX buffer in one pass.
  // Local UART targets get each byte immediately (hardware handles it).
  // Remote ESP-NOW targets are batched into one packet per call — sending one
  // ESP-NOW frame per byte would flood the radio queue and stall all comms.
  static uint8_t remoteBuf[64];
  int remoteLen = 0;

  Stream &kyberSerial = getSerialStream(kyberLocalPort);

  // Ports an HCR/MP3/DFP/WLED or a PWM output owns (one bit per port 1-5), once per drain; only the targeted branch reads it.
  // A local Kyber target normally follows its Maestro slot (tracker #73 D7), but one can still exist without a
  // slot - kyberTargets saved in NVS before D7, or an explicit ?KYBER,LOCAL target list with all slots full,
  // which adds the target and no slot. Since #73 D4 the other hardware port of a Kyber LOCAL board can host a
  // device or PWM, so such a target would otherwise write the sabre stream into it.
  // Return early on an empty buffer and build the mask unconditionally after it: gating the mask on its own
  // available() check left a byte landing between that check and the drain loop's to go out with an empty mask.
  if (kyberSerial.available() <= 0) return;
  uint8_t deviceOwnedPorts = 0;
  for (int p = 1; p <= 5; p++) {
    if (isSerialPortUsedForHCR(p) || isSerialPortUsedForMP3(p) || isSerialPortUsedForDFP(p) ||
        isSerialPortUsedForWLED(p) || isSerialPortPWMOutput(p))
      deviceOwnedPorts |= (1 << p);
  }

  while (kyberSerial.available() > 0) {
    if (kyberLocalPort == serialReconfigPort) break;   // applyLiveBaud began tearing it down mid-drain
    uint8_t b = (uint8_t)kyberSerial.read();

    if (kyberUseTargeting) {
      // Each byte goes to local targets immediately; remote targets share one
      // broadcast packet, so only queue the byte ONCE regardless of how many
      // remote targets are configured.
      bool addedToRemote = false;
      // One bit per local port 1-5, scoped to THIS BYTE. Two enabled targets that resolve to the
      // same physical port (legitimate — Maestros daisy-chain on one serial line, so the same
      // port legitimately carries several device ids) each wrote the byte, so the chain received
      // every byte twice and every command frame was garbage.
      // Deliberately declared inside the per-byte loop: hoisting it out of the drain would make
      // each port receive only the FIRST byte of the burst, which is far worse.
      uint8_t sentLocalPorts = 0;
      for (int i = 0; i < MAX_KYBER_TARGETS; i++) {
        if (!kyberTargets[i].enabled) continue;
        if (kyberTargets[i].targetWCB == WCB_Number) {
          // Local — write immediately, byte by byte. Guard the port so a corrupt
          // targetPort of 0 doesn't fall through to the debug Serial console.
          uint8_t tp = kyberTargets[i].targetPort;
          if (tp >= 1 && tp <= 5 && !(sentLocalPorts & (1 << tp)) && !(deviceOwnedPorts & (1 << tp))) {
            sentLocalPorts |= (1 << tp);
            getSerialStream(tp).write(b);
          }
        } else {
          // Remote — accumulate once; broadcast reaches all remote boards. If the
          // buffer is full, FLUSH and keep going — don't silently drop bytes past
          // 64, which truncated a large Maestro burst into a corrupt frame.
          if (!addedToRemote) {
            if (remoteLen >= (int)sizeof(remoteBuf)) { sendESPNowRaw(remoteBuf, remoteLen); remoteLen = 0; }
            remoteBuf[remoteLen++] = b;
            addedToRemote = true;
          }
        }
      }
    } else {
      // No targeting: write to every locally configured Maestro PORT — once each.
      // Several Maestro ids share one serial line when daisy-chained, so without the
      // per-port mask each shared port received the byte once per configured id.
      // Per-byte scope, for the same reason as the targeted branch above.
      uint8_t sentLocalPorts = 0;
      for (int i = 0; i < MAX_MAESTROS_PER_WCB; i++) {
        if (maestroConfigs[i].configured && maestroConfigs[i].remoteWCB == 0 && maestroConfigs[i].serialPort > 0) {
          uint8_t sp = maestroConfigs[i].serialPort;
          if (sp <= 5 && !(sentLocalPorts & (1 << sp))) {
            sentLocalPorts |= (1 << sp);
            getSerialStream(sp).write(b);
          }
        }
      }
      // Broadcast remote — accumulate; flush a full buffer instead of dropping.
      if (remoteLen >= (int)sizeof(remoteBuf)) { sendESPNowRaw(remoteBuf, remoteLen); remoteLen = 0; }
      remoteBuf[remoteLen++] = b;
    }
  }

  // Broadcast all remote bytes in one ESP-NOW packet — one send reaches every
  // board, no per-target unicast loops, no peer-online checks needed.
  if (remoteLen > 0) {
    if (debugMaestro) {
      Serial.printf("[MAESTRO] S%d → broadcast  %d byte%s: ",
                    kyberLocalPort, remoteLen, remoteLen == 1 ? "" : "s");
      for (int i = 0; i < remoteLen; i++) Serial.printf("%02X ", remoteBuf[i]);
      Serial.println();
    }
    sendESPNowRaw(remoteBuf, remoteLen);
  }
}

void forwardMaestroDataToLocalKyber() {
  if (kyberLocalPort == 0) return;  // Kyber port not configured
  if (kyberLocalPort == serialReconfigPort) return;   // being torn down and re-begun (applyLiveBaud, tracker #105)
  Stream &kyberSerial = getSerialStream(kyberLocalPort);

  static uint8_t remoteBuf[64];
  int remoteLen = 0;

  // Read from every locally configured Maestro port and forward to Kyber
  for (int i = 0; i < MAX_MAESTROS_PER_WCB; i++) {
    if (!maestroConfigs[i].configured || maestroConfigs[i].remoteWCB != 0 || maestroConfigs[i].serialPort == 0) continue;
    if (maestroConfigs[i].serialPort == maestroQueryPort) continue;   // a get-query owns this port's reply bytes
    if (maestroConfigs[i].serialPort == serialReconfigPort) continue; // being torn down and re-begun (tracker #105)
    Stream &maestroSerial = getSerialStream(maestroConfigs[i].serialPort);
    while (maestroSerial.available() > 0) {
      if (maestroConfigs[i].serialPort == maestroQueryPort) break;   // a get-query claimed this port mid-drain
      if (maestroConfigs[i].serialPort == serialReconfigPort) break; // applyLiveBaud began tearing it down
      uint8_t b = (uint8_t)maestroSerial.read();
      kyberSerial.write(b);
      if (Maestro_Remote && remoteLen < (int)sizeof(remoteBuf)) remoteBuf[remoteLen++] = b;
    }
  }

  if (Maestro_Remote && remoteLen > 0) sendESPNowRaw(remoteBuf, remoteLen);
}

void forwardMaestroDataToRemoteKyber() {
  // KyberRemoteTask is boot-only and never deleted. When NEITHER Kyber mode is live (after
  // ?KYBER,CLEAR), serialCommandTask's normal-mode branch reads S1/S2 again, so draining here too
  // split every line between the parser and the mesh (HIL kyber.clear_warns_reboot_single_reader).
  // Not gated on Maestro_Remote alone: a runtime ?KYBER,LOCAL clears it while the parser still skips
  // S1/S2 until reboot, and this task must keep bridging through that window (kyber.local_mode_s2).
  // maestroPortOwnedByKyberBridge() mirrors this condition - keep them identical.
  if (!Maestro_Remote && !Kyber_Local) return;
  static uint8_t remoteBuf[64];
  int remoteLen = 0;

  // Read from every locally configured Maestro port and batch for ESP-NOW
  for (int i = 0; i < MAX_MAESTROS_PER_WCB; i++) {
    if (!maestroConfigs[i].configured || maestroConfigs[i].remoteWCB != 0 || maestroConfigs[i].serialPort == 0) continue;
    if (maestroConfigs[i].serialPort == maestroQueryPort) continue;   // a get-query owns this port's reply bytes
    if (maestroConfigs[i].serialPort == serialReconfigPort) continue; // being torn down and re-begun (tracker #105)
    Stream &maestroSerial = getSerialStream(maestroConfigs[i].serialPort);
    while (maestroSerial.available() > 0) {
      if (maestroConfigs[i].serialPort == maestroQueryPort) break;   // a get-query claimed this port mid-drain
      if (maestroConfigs[i].serialPort == serialReconfigPort) break; // applyLiveBaud began tearing it down
      uint8_t b = (uint8_t)maestroSerial.read();
      // FLUSH a full buffer and keep going, rather than reading the byte and throwing it away.
      // The old `if (remoteLen < sizeof(remoteBuf))` consumed bytes past 64 and discarded them,
      // truncating any Maestro burst longer than the buffer into a corrupt frame — the exact
      // drop the sibling forwardDataFromKyber() was already fixed to stop doing.
      if (remoteLen >= (int)sizeof(remoteBuf)) { sendESPNowRaw(remoteBuf, remoteLen); remoteLen = 0; }
      remoteBuf[remoteLen++] = b;
    }
  }

  if (remoteLen > 0) sendESPNowRaw(remoteBuf, remoteLen);
}



//*******************************
/// Processing Input Functions
//*******************************
// By const reference: a by-value String was one more full-length copy of every command, and a
// ?SEQ,SAVE line already costs ~7x its length in heap while it runs (tracker #58).
void handleSingleCommand(const String &cmd, int sourceID) {
    // Serial.printf("handleSingleCommand called with: [%s] from source %d\n", cmd.c_str(), sourceID);

    // IF gating is resolved at INVOKE time inside the chain splitters
    // (parseCommandsAndEnqueue / parseCommandGroups) with chain-local state —
    // there is deliberately no global skip flag here (a global raced across
    // sources, queue-drain boundaries, and timer groups). If an IF token
    // still reaches the executor (a direct enqueue path), drop it so the raw
    // "IF,..." text is never broadcast out the serial ports as data.
    //
    // ?SEQ,SAVE first, straight to the store, its value read in place from this command's own text. Through the
    // dispatcher a long value was copied at nearly every layer (the IF check's trimmed copy just below,
    // cmd.substring(1), args, argsUpper, seqArgs, the save's own), about 7 times its length in heap, and a classic board
    // hosting its access point (~19 KB) refused anything past ~2,400 characters, under the store's 3,999 (run
    // 20261024-053854: "largest free block 692 bytes" for 2,784). The checks and replies are processLocalCommand's
    // ?SEQ,SAVE's (saveSequenceChars); a bare "?SEQ,SAVE," still goes there and says "Invalid format". It is not an IF
    // token, so the IF check has nothing to drop.
    if (cmd.length() > 10 && cmd[0] == LocalFunctionIdentifier && strncasecmp(cmd.c_str() + 1, "SEQ,SAVE,", 9) == 0) {
        saveSequenceChars(cmd.c_str() + 10, cmd.length() - 10);
        return;
    }
    {
        String u = cmd; u.trim();
        if (isIfChainToken(u)) {
            Serial.printf("[IF] '%s' reached the executor with nothing to gate — dropped\n", u.c_str());
            return;
        }
    }

    // 0) Fixed webtool bootstrap command — always recognised regardless of
    //    configured LocalFunctionIdentifier.  Allows the config web tool to
    //    pull a backup even when it doesn't know the board's current funcChar.
    if (cmd == "WCB_WEBTOOL_CONFIG_PULL") {
        printBackupConfig();
        return;
    }

    // 1) LocalFunctionIdentifier-based commands (e.g., `?commands`)
    if (cmd.startsWith(String(LocalFunctionIdentifier))) {
        processLocalCommand(cmd.substring(1)); // Process local function
    }
    // 2) CommandCharacter-based commands (e.g., `;commands`)
    else if (cmd.startsWith(String(CommandCharacter))) {
        processCommandCharcter(cmd.substring(1), sourceID); // Process serial-specific command
    } 
    // 3) Default to broadcasting if not a recognized prefix
    else {
        processBroadcastCommand(cmd, sourceID);
    }
}


// The legacy ?S<port><0|1> / ?S<port><baud> forms (updateSerialSettings): S, a port 1-5, then digits only. The
// legacy 'S' branch took ANY unmatched ?S... - ?STAT, ?SBAUDS1,9600, ?S69600 - and dropped it with no 'Unknown
// command' (WCB coverage re-scan #8).
static bool isLegacySerialSetting(const String &m) {
  if (m.length() < 3 || (m[0] != 's' && m[0] != 'S') || m[1] < '1' || m[1] > '5') return false;
  for (unsigned i = 2; i < m.length(); i++)
    if (!isdigit((unsigned char)m[i])) return false;
  return true;
}

// ── ?DEBUG,FAULT,<NAME>[,arg] - test knobs (WCB_Fault.h) ──────────────────────────────────────────────────────────
// Each drives one failure branch no bench board reaches on its own, so the HIL harness can assert what the firmware
// does there. The RAM knobs fire once (JOINNOIP holds until it fires) and lapse unfired after WCB_FAULT_ARM_MS;
// ?DEBUG,FAULT,OFF and a reboot clear them. BAUD0, HWOTHER and SEQDAMAGE write saved state on purpose - a state only
// older firmware or a damaged flash leaves, which no command can make - and the test that uses one puts it back.
WcbFault faultTimerMem, faultSeqRead, faultSeqList, faultVarNvs, faultEspNowDown, faultJoinChan, faultJoinNoIp,
         faultChanDrift;

static void debugFaultCommand(const String &f) {   // f: what follows "FAULT," in upper case
  struct Knob { const char *name; WcbFault *k; const char *what; };
  static const Knob knobs[] = {
    {"TIMERMEM",   &faultTimerMem,   "the next received timer chain too long for a queue slot fails its heap copy"},
    {"SEQREAD",    &faultSeqRead,    "the next sequence-store read (a key list or one value) fails as unreadable"},
    {"SEQLIST",    &faultSeqList,    "the next NVS-layout sequence clear fails its list rewrite after the value went"},
    {"VARNVS",     &faultVarNvs,     "the next persistent variable save cannot open NVS"},
    {"ESPNOWDOWN", &faultEspNowDown, "the next remote PWM configuration finds ESP-NOW not running"},
    {"JOINCHAN",   &faultJoinChan,   "the next JOIN association check reads its AP off the mesh channel"},
    {"JOINNOIP",   &faultJoinNoIp,   "the next JOIN association gets no address (a joined board rejoins now)"},
    {"CHANDRIFT",  &faultChanDrift,  "the next WiFi drift check runs with the radio moved off the mesh channel"},
  };
  if (f == "OFF") {
    for (const Knob &k : knobs) k.k->arm(false);
    configPullFaultArm(false);
    configLineFaultArm(false);
    wcbEspNowSimulateWedge(0);
    Serial.println("[FAULT] All fault knobs disarmed");
    return;
  }
  for (const Knob &k : knobs) {
    if (f != k.name) continue;
    k.k->arm(true);
    if (k.k == &faultJoinNoIp) wcbWifiFaultRejoin();
    Serial.printf("[FAULT] %s armed: %s (once; lapses in %lu s)\n", k.name, k.what,
                  (unsigned long)(WCB_FAULT_ARM_MS / 1000));
    return;
  }
  if (f == "TXWEDGE" || f.startsWith("TXWEDGE,")) {   // the ESP-NOW transmit wedge, simulated (tracker #112, WCB_EspNow.h)
    // Not a one-shot WcbFault: a wedge holds until the remedy it names clears it, as the driver's does.
    const String arg = f.length() > 8 ? f.substring(8) : String("1");
    const int level = arg.toInt();
    if (level < 1 || level > 3 || arg != String(level)) {
      Serial.println("[FAULT] TXWEDGE takes 1, 2 or 3: ?DEBUG,FAULT,TXWEDGE[,<1-3>]");
      return;
    }
    wcbEspNowSimulateWedge((uint8_t)level);
    Serial.printf("[FAULT] TXWEDGE armed: from now every ESP-NOW frame is lost as a wedged driver loses it (the first "
                  "8 accepted and never completed, then each refused) until %s\n",
                  level == 1 ? "the next ESP-NOW restart" : level == 2 ? "the next WiFi driver restart"
                                                          : "?DEBUG,FAULT,OFF or a reboot");
    return;
  }
  if (f.startsWith("BAUD0,")) {                    // ?DEBUG,FAULT,BAUD0,S<n>: a saved baud of 0, as 483b4d8..f5d758f left
    String p = f.substring(6);
    if (p.startsWith("S")) p = p.substring(1);
    const int port = p.toInt();
    if (port < 1 || port > 5 || p != String(port)) {
      Serial.println("[FAULT] BAUD0 needs a port: ?DEBUG,FAULT,BAUD0,S<1-5>");
      return;
    }
    const String key = "Serial" + String(port);
    bool ok = preferences.begin("serial_baud", false);
    if (ok) {
      ok = preferences.putInt(key.c_str(), 0) == sizeof(int32_t);
      preferences.end();
    }
    if (ok) Serial.printf("[FAULT] BAUD0: saved a baud of 0 for Serial%d straight to NVS; it runs at %lu until the next "
                          "boot, which repairs it to 9600\n", port, baudRates[port - 1]);
    else    Serial.printf("[FAULT] BAUD0: NVS refused the write for Serial%d - nothing changed\n", port);
    return;
  }
  if (f.startsWith("LOOPSTALL")) {                 // ?DEBUG,FAULT,LOOPSTALL[,<s>]: loop() stops, as W1's did (WCB_LoopWatch.h)
    const int secs = f.length() > 10 ? f.substring(10).toInt() : 20;
    if (secs < 1 || secs > 60) {
      Serial.println("[FAULT] LOOPSTALL takes 1-60 seconds: ?DEBUG,FAULT,LOOPSTALL,<s>");
      return;
    }
    Serial.printf("[FAULT] LOOPSTALL: loop() stops for %d s now - no command runs, no heartbeat goes out\n", secs);
    Serial.flush();
    delay((uint32_t)secs * 1000UL);  // blocked, on this command: what the watch must name (step, verb, task state)
    Serial.println("[FAULT] LOOPSTALL: loop() runs again");
    return;
  }
  if (f == "HWOTHER") {                            // a HW version saved for the other chip, as older firmware allowed
#if CONFIG_IDF_TARGET_ESP32S3
    const int other = 24;
#else
    const int other = 32;
#endif
    bool ok = preferences.begin("hw_version", false);
    if (ok) {
      ok = preferences.putInt("hw_version", other) == sizeof(int32_t);
      preferences.end();
    }
    if (ok) Serial.printf("[FAULT] HWOTHER: saved HW version %d (the other chip's) straight to NVS; the next boot "
                          "ignores it and runs with no pin map until ?HW,%d and a reboot\n", other, wcb_hw_version);
    else    Serial.println("[FAULT] HWOTHER: NVS refused the write - nothing changed");
    return;
  }
  if (f == "SEQDAMAGE" || f.startsWith("SEQDAMAGE,")) {   // one raw damaged record at the end of /seqs
    const String kind = f.length() > 10 ? f.substring(10) : String("NOCOMMA");
    const char k = kind == "NOCOMMA" ? 'C' : kind == "EMPTYKEY" ? 'E' : kind == "LONGKEY" ? 'L' : kind == "NONL" ? 'N' : 0;
    if (!k) {
      Serial.println("[FAULT] SEQDAMAGE kinds: NOCOMMA (default), EMPTYKEY, LONGKEY, NONL");
      return;
    }
    const int rc = seqStoreAppendDamaged(k);
    if (rc == SEQ_OK) Serial.printf("[FAULT] SEQDAMAGE: appended a damaged line (%s) to the sequence store\n",
                                    kind.c_str());
    else              Serial.printf("[FAULT] SEQDAMAGE: nothing appended (%s)\n",
                                    seqStoreOnFile() ? seqStoreError(rc) : "the store is in NVS this boot");
    return;
  }
  Serial.println("Invalid FAULT knob. Use: ?DEBUG,FAULT,<TIMERMEM|SEQREAD|SEQLIST|VARNVS|ESPNOWDOWN|JOINCHAN|"
                 "JOINNOIP|CHANDRIFT|LOOPSTALL[,s]|TXWEDGE[,1-3]|BAUD0,S<n>|HWOTHER|SEQDAMAGE[,kind]|OFF> - see ?DEBUG?");
}

void processLocalCommand(const String &message) {

    // ---- Help: bare ? or HELP ----
  if (message.isEmpty() || message.equals("?") || message.equalsIgnoreCase("HELP")) {
        printCommandHelp("");
        return;
    }

    // ---- Data-bearing verbs are exempt from the trailing-'?' help shortcut ----
    // The shortcut below turns ANY command ending in '?' into a help request. That is fine for
    // hand-typed verbs, but MGMT/SEQ payloads carry arbitrary user data that can legitimately end
    // in '?': a config chain is a run of '?'-prefixed commands joined by '^', so a fragment
    // boundary landing just after a '?' produces a FRAG line whose last character is '?'. The
    // whole fragment was then swallowed as "help for MGMT,FRAG,…", never forwarded, and the push
    // died silently at the 15 s MGMT_SESSION_TIMEOUT_MS. Same hazard for a stored sequence whose
    // text ends in a question mark.
    //
    // Checked BEFORE the shortcut, and deliberately only for verbs whose tail is opaque data —
    // everything else keeps the convenient "?VERB?" help form.
    // Matched in any case, as the dispatcher matches every verb (rootUpper below): with only the two all-one-case
    // spellings, '?Wifi,AP,R2,letmein?' or '?Mgmt,FRAG,...?' was still eaten as a help request (tracker #95).
    String verbHead = message.substring(0, 9);   // "FUNCCHAR," is the longest verb here
    verbHead.toUpperCase();
    bool dataBearingVerb = verbHead.startsWith("MGMT,") ||
                           verbHead.startsWith("SEQ,") ||
                           // FUNCCHAR/CMDCHAR take a literal character as their argument, and that
                           // character can be '?'. Without this exemption "set the function char
                           // back to ?" was unexpressible — the command was eaten as a help
                           // request whatever prefix carried it — so a board moved to a custom
                           // funcChar could never be returned to the default except by ?ERASE,NVS.
                           verbHead.startsWith("FUNCCHAR,") ||
                           verbHead.startsWith("CMDCHAR,") ||
                           // DELIM likewise: '?DELIM,?' printed the whole help page, so it never reached the setter's
                           // refusal (delimCharOk); '?DELIM?' still asks for help.
                           verbHead.startsWith("DELIM,") ||
                           // WIFI carries an SSID and a WPA2 passphrase, both of which may
                           // legally end in '?' (ASCII 32-126 is all valid). Without this,
                           // "?WIFI,AP,R2,letmein?" is eaten as a help request: the operator
                           // gets a help dump, saveWifiSettings() is never reached, and the
                           // board reboots with no AP and nothing saying why.
                           verbHead.startsWith("WIFI,");

    if (!dataBearingVerb && message.endsWith("?")) {  // no space required
        String cmd = message.substring(0, message.length() - 1);
        cmd.trim();
        printCommandHelp(cmd);
        return;
    }

    // ---- Split on first comma to get root command and args ----
    int firstComma = message.indexOf(',');
    String rootCmd = (firstComma == -1) ? message : message.substring(0, firstComma);
    String rootUpper = rootCmd;
    rootUpper.toUpperCase();
    String args = (firstComma == -1) ? "" : message.substring(firstComma + 1);
    String argsUpper = args;
    argsUpper.toUpperCase();

    // ========================================
    // NEW FORMAT COMMANDS
    // ========================================

    // --- ?STOP --- stops the running timer chain, and ends every repeat (;R) unless a repeat's own pass runs it
    // (seqRepeatOnStop reads this command's lineage). A typed whole line is caught before the queue
    // (processSerialCommandHelper) and a ?STOP group by the timer engine, but one from the mesh, a FRAG or a plain chain
    // lands here - and fell into the legacy 's' catch-all below, ACKed and ignored (WCB coverage re-scan #9).
    if (rootUpper == "STOP" && args.length() == 0) {
        seqRepeatOnStop(seqCurPath);
        stopTimerSequence();
        return;
    }

    // --- ?AUTH --- a WebSocket session's sign-in, answered by the session layer (WCB_WS.cpp wsAdmit) and never queued.
    // Here it came from USB or the mesh, where there is nothing to sign in to: a no-op, never "Unknown command".
    if (rootUpper == "AUTH") return;

    // --- ?DEBUG,... ---
    if (rootUpper == "DEBUG") {
        if (argsUpper == "ON") {
            debugEnabled = true;
            Serial.println("Debugging enabled");
        } else if (argsUpper == "OFF") {
            debugEnabled = false;
            Serial.println("Debugging disabled");
        } else if (argsUpper == "MAESTRO,ON" || argsUpper == "KYBER,ON") {
            debugMaestro = true;
            Serial.println("Maestro debugging enabled");
        } else if (argsUpper == "MAESTRO,OFF" || argsUpper == "KYBER,OFF") {
            debugMaestro = false;
            Serial.println("Maestro debugging disabled");
        } else if (argsUpper == "PWM,ON") {
            debugPWMPassthrough = true;
            Serial.println("PWM debugging enabled");
        } else if (argsUpper == "PWM,OFF") {
            debugPWMPassthrough = false;
            Serial.println("PWM debugging disabled");
        } else if (argsUpper == "ETM,ON") {
            debugETM = true;
            Serial.println("ETM debugging enabled");
        } else if (argsUpper == "ETM,OFF") {
            debugETM = false;
            Serial.println("ETM debugging disabled");
        } else if (argsUpper == "HCR,ON") {
            debugHCR = true;
            Serial.println("HCR debugging enabled");
        } else if (argsUpper == "HCR,OFF") {
            debugHCR = false;
            Serial.println("HCR debugging disabled");
        } else if (argsUpper == "MGMT,ON") {
            debugMGMT = true;
            Serial.println("MGMT debugging enabled");
        } else if (argsUpper == "MGMT,OFF") {
            debugMGMT = false;
            Serial.println("MGMT debugging disabled");
        } else if (argsUpper == "RAW,ON") {
            debugRawSerial = true;
            Serial.println("Raw serial debugging enabled");
        } else if (argsUpper == "RAW,OFF") {
            debugRawSerial = false;
            Serial.println("Raw serial debugging disabled");
        } else if (argsUpper == "PULLFAULT,OOM") {
            // Test knob (RAM only, never saved, not in ?backup): the HIL harness uses it to drive the
            // real out-of-memory branch of a mesh config pull, which no bench board reaches on its own.
            configPullFaultArm(true);
            Serial.println("Config pull fault armed: the next accepted config request fails its reply "
                           "buffer allocation (one-shot; disarms after firing or in 60 s)");
        } else if (argsUpper == "PULLFAULT,LINE") {
            // Test knob (RAM only): for 60 s every config walk loses its WCBCH line as if out of memory (F19),
            // so ?backup's WARNING and a pull's NOMEM for a lost line can be driven on the bench.
            configLineFaultArm(true);
            Serial.println("Config line fault armed: for 60 s every config walk (?backup, a config pull) loses its "
                           "WCBCH line as if out of memory");
        } else if (argsUpper == "PULLFAULT,OFF") {
            configPullFaultArm(false);
            configLineFaultArm(false);
            Serial.println("Config pull fault disarmed");
        } else if (argsUpper == "FAULT" || argsUpper.startsWith("FAULT,")) {
            debugFaultCommand(argsUpper.substring(argsUpper.length() > 5 ? 6 : 5));
        } else if (argsUpper == "SEQNVS") {
            // Test knob (RTC memory, never saved): the next boot keeps stored sequences in NVS - the sequence store's
            // fallback - so the HIL harness can run the NVS layout (F9's full-NVS paths, the fill that makes NVS full)
            // and the move back into the file at the boot after (WCB_SeqStore.h).
            seqStoreForceNvsNextBoot();
            Serial.println("The next boot keeps stored sequences in NVS (once). Reboot to apply.");
        } else if (argsUpper.startsWith("PULLPART,")) {
            // Test knob (RAM only): a smaller part size, so a bench config splits into 3+ parts.
            String v = argsUpper.substring(9);
            v.trim();
            const long   req = (v == "OFF") ? 0 : v.toInt();
            const size_t d   = (v == "OFF" || v == String(req)) ? cfgpPartDataSize(req) : 0;
            if (d) {
                configPullSetPartSize(req == 0 ? 0 : (uint16_t)d);
                Serial.printf("Config pull part size: %u bytes%s\n", (unsigned)d,
                              req == 0 ? " (default)" : " (test value, until reboot)");
            } else {
                Serial.printf("Invalid PULLPART size. Use %u-%u, or 0/OFF for the default (%u)\n",
                              (unsigned)CFGP_PART_DATA_MIN, (unsigned)CFGP_PART_DATA, (unsigned)CFGP_PART_DATA);
            }
        } else if (argsUpper.startsWith("RESULTPART,")) {
            // Test knob (RAM only): this board, as the target, sends a ?MGMT,STATS / ETM,CHAR / SEQGET result longer
            // than <n> bytes in parts of <n> to a requester that takes parts, so a bench result splits (WCB_ResultWire.h).
            String v = argsUpper.substring(11);
            v.trim();
            const long req = (v == "OFF") ? 0 : v.toInt();
            const bool ok  = (v == "OFF" || v == String(req)) &&
                             (req == 0 || (req >= (long)rparts::PART_DATA_MIN && req <= (long)rparts::PART_DATA));
            if (ok) {
                resultSetPartSize((uint16_t)req);
                Serial.printf("Result part size: %u bytes%s\n", req ? (unsigned)req : rparts::PART_DATA,
                              req == 0 ? " (default)" : " (test value, until reboot)");
            } else {
                Serial.printf("Invalid RESULTPART size. Use %u-%u, or 0/OFF for the default (%u)\n",
                              rparts::PART_DATA_MIN, rparts::PART_DATA, rparts::PART_DATA);
            }
        } else if (argsUpper == "ONEREPLY,ON" || argsUpper == "ONEREPLY,OFF") {
            // Test knob (RAM only): this board, as the relay, asks for ?MGMT,STATS / ETM,CHAR / SEQGET results the way a
            // relay before results in parts did - one reply - so the bench can see an old requester's answers.
            const bool on = argsUpper == "ONEREPLY,ON";
            resultSetOneReply(on);
            Serial.println(on ? "One-reply requests on: ?MGMT,STATS / ETM,CHAR / SEQGET ask for one reply only (until reboot)"
                              : "One-reply requests off: results too long for one reply come in parts");
        } else {
            Serial.println("Invalid DEBUG command. Use: ?DEBUG ?");
        }
        return;
    }

    // --- ?MAP,... ---
    if (rootUpper == "MAP") {
        int secondComma = args.indexOf(',');
        String mapType = (secondComma == -1) ? args : args.substring(0, secondComma);
        String mapTypeUpper = mapType;
        mapTypeUpper.toUpperCase();
        String mapArgs = (secondComma == -1) ? "" : args.substring(secondComma + 1);
        String mapArgsUpper = mapArgs;
        mapArgsUpper.toUpperCase();

        if (mapTypeUpper == "SERIAL") {
            if (mapArgsUpper == "LIST") {
                listSerialMonitorMappings();
            } else if (mapArgsUpper == "CLEAR,ALL") {
                clearAllSerialMonitorMappings();
            } else if (mapArgsUpper.startsWith("CLEAR,S")) {
                String portPart = mapArgs.substring(mapArgs.indexOf(',') + 1);
                removeSerialMonitorMapping(portPart);
            } else {
                int thirdComma = mapArgs.indexOf(',');
                if (thirdComma == -1) {
                    Serial.println("Invalid format. Use: ?MAP,SERIAL,Sx,dest  or  ?MAP,SERIAL,Sx,R,dest");
                    return;
                }
                String portStr = mapArgs.substring(0, thirdComma);
                String remainder = mapArgs.substring(thirdComma + 1);
                String remainderUpper = remainder;
                remainderUpper.toUpperCase();

                String legacyStr;
                if (remainderUpper == "R") {
                    // Bare 'R' with no destination. This used to build "S2R," and create a raw
                    // mapping with an empty destination list: serialCommandTask then stopped
                    // reading the port, so it stopped executing commands, with no error shown.
                    Serial.println("Invalid format. Use: ?MAP,SERIAL,Sx,R,dest - raw mode needs a destination");
                    return;
                }
                if (remainderUpper.startsWith("R,")) {
                    String dest = remainder.substring(2);
                    legacyStr = portStr + "R," + dest;
                } else {
                    legacyStr = portStr + "," + remainder;
                }
                addSerialMonitorMapping(legacyStr);
            }
        } else if (mapTypeUpper == "PWM") {
            if (mapArgsUpper == "LIST") {
                listPWMMappings();
            } else if (mapArgsUpper == "CLEAR,ALL") {
                clearAllPWMMappings();
            } else if (mapArgsUpper.startsWith("CLEAR,OUT,S")) {
                // Remove a PWM output-only port declaration (e.g. sent by tool page when a remote dest is deleted)
                String afterClear = mapArgs.substring(mapArgs.indexOf(',') + 1); // "OUT,S5"
                String portPart   = afterClear.substring(afterClear.indexOf(',') + 1); // "S5"
                int port = portPart.substring(1).toInt();
                // Deferred, never inline. This command arrives mid-chain - the Wizard sends one
                // CLEAR,OUT per removed destination back to back, and removePWMMapping does the same
                // over the mesh - so restarting here destroys every command still queued behind it
                // while the sender counts them ACKed (CLAUDE.md rule 11). loop() takes the restart
                // once the queue is empty and quiet. Nothing removed means nothing to apply: no reboot.
                if (removePWMOutputPort(port)) {
                  pwmRebootPending = true;
                  Serial.println("PWM output cleared - rebooting once the command queue is quiet...");
                }
            } else if (mapArgsUpper.startsWith("CLEAR,S")) {
                String portPart = mapArgs.substring(mapArgs.indexOf(',') + 1);
                int port = portPart.substring(1).toInt();
                removePWMMapping(port);
            } else if (mapArgsUpper.startsWith("OUT,S")) {
                String portPart = mapArgs.substring(mapArgs.indexOf(',') + 1);
                int port = portPart.substring(1).toInt();
                addPWMOutputPort(port);
            } else {
                int thirdComma = mapArgs.indexOf(',');
                if (thirdComma == -1) {
                    Serial.println("Invalid format. Use: ?MAP,PWM,Sx,dest");
                    return;
                }
                String portStr = mapArgs.substring(0, thirdComma);
                int port = portStr.substring(1).toInt();
                String dest = mapArgs.substring(thirdComma + 1);
                String pwmConfig = "PMS" + String(port) + "," + dest;
                addPWMMapping(pwmConfig);
            }
        } else if (mapTypeUpper == "CLEAR" && mapArgsUpper == "ALL") {
            clearAllSerialMonitorMappings();
            clearAllPWMMappings();
            Serial.println("All serial and PWM mappings cleared");
        } else {
            Serial.println("Invalid MAP command. Use: ?MAP ?");
        }
        return;
    }

    // --- ?BAUD,Sx,rate ---
    if (rootUpper == "BAUD") {
        int secondComma = args.indexOf(',');
        if (secondComma == -1) {
            Serial.println("Invalid format. Use: ?BAUD,Sx,rate");
            return;
        }
        String portStr = args.substring(0, secondComma);
        portStr.toUpperCase();
        int port = portStr.substring(1).toInt();
        int baud = args.substring(secondComma + 1).toInt();
        updateBaudRate(port, baud);
        return;
    }

    // --- ?LABEL,Sx,text  /  ?LABEL,CLEAR,Sx  /  ?LABEL,CLEAR,ALL ---
    if (rootUpper == "LABEL") {
        int secondComma = args.indexOf(',');
        String labelArg1 = (secondComma == -1) ? args : args.substring(0, secondComma);
        String labelArg1Upper = labelArg1;
        labelArg1Upper.toUpperCase();

        if (labelArg1Upper == "CLEAR") {
            String target = (secondComma == -1) ? "" : args.substring(secondComma + 1);
            target.toUpperCase();
            if (target == "ALL") {
                for (int i = 1; i <= 5; i++) clearSerialLabel(i);
                Serial.println("All serial labels cleared");
            } else if (target.startsWith("S")) {
                // A port outside 1-5 was ignored with no reply (HIL_TEST_AUDIT.md F7); ?BAUD names it.
                int port = target.substring(1).toInt();
                if (port < 1 || port > 5) Serial.printf("Invalid serial port %d (must be 1-5)\n", port);
                else clearSerialLabel(port);
            } else {
                Serial.println("Invalid format. Use: ?LABEL,CLEAR,Sx or ?LABEL,CLEAR,ALL");
            }
        } else if (labelArg1Upper.startsWith("S")) {
            int port = labelArg1.substring(1).toInt();
            if (secondComma == -1) {
                Serial.println("Invalid format. Use: ?LABEL,Sx,text");
                return;
            }
            if (port < 1 || port > 5) {
                Serial.printf("Invalid serial port %d (must be 1-5)\n", port);   // was ignored silently (F7)
                return;
            }
            String label = args.substring(secondComma + 1);
            label.trim();
            if (label.length() > 30) {   // the legacy ?SLS, the help and the Wizard all cap it (re-scan #27)
                Serial.println("Label too long. Maximum 30 characters.");
                return;
            }
            saveSerialLabelToPreferences(port, label);
        } else {
            Serial.println("Invalid LABEL command. Use: ?LABEL ?");
        }
        return;
    }

    // --- ?BCAST,IN/OUT,Sx,ON/OFF  /  ?BCAST,RESET ---
    if (rootUpper == "BCAST") {
        if (argsUpper == "RESET") {
            resetBroadcastSettingsNamespace();
        } else {
            int secondComma = args.indexOf(',');
            int thirdComma = (secondComma == -1) ? -1 : args.indexOf(',', secondComma + 1);
            if (secondComma == -1 || thirdComma == -1) {
                Serial.println("Invalid format. Use: ?BCAST,IN/OUT,Sx,ON/OFF");
                return;
            }
            String direction = args.substring(0, secondComma);
            direction.toUpperCase();
            String portStr = args.substring(secondComma + 1, thirdComma);
            portStr.toUpperCase();
            String state = args.substring(thirdComma + 1);
            state.toUpperCase();
            bool enable = (state == "ON");

            // S0/USB is an OUTPUT-only target (echoes even when the broadcast came in on S0).
            if (direction == "OUT" && portStr == "S0") {
                broadcastToS0 = enable;
                saveBroadcastSettingsToPreferences();
                Serial.printf("Broadcast OUTPUT on S0 (USB): %s\n", enable ? "Enabled" : "Disabled");
                return;
            }

            int port = portStr.substring(1).toInt();
            if (port < 1 || port > 5) {
                Serial.println("Invalid port. Must be S1-S5 (S0 = OUT only)");
                return;
            }

            if (direction == "IN") {
                blockBroadcastFrom[port - 1] = !enable;
                saveBroadcastBlockSettings();
                Serial.printf("Broadcast INPUT on S%d: %s\n", port, enable ? "Enabled" : "Disabled");
            } else if (direction == "OUT") {
                serialBroadcastEnabled[port - 1] = enable;
                saveBroadcastSettingsToPreferences();
                Serial.printf("Broadcast OUTPUT on S%d: %s\n", port, enable ? "Enabled" : "Disabled");
            } else {
                Serial.println("Invalid direction. Use IN or OUT");
            }
        }
        return;
    }

    // --- ?KYBER,LOCAL/REMOTE/CLEAR/LIST ---
    if (rootUpper == "KYBER") {
        if (argsUpper == "LIST") {
            printKyberList();
        } else if (argsUpper.startsWith("LOCAL") || argsUpper.startsWith("REMOTE") || argsUpper.startsWith("CLEAR")) {
            storeKyberSettings(args);
            printKyberSettings();
        } else {
            Serial.println("Invalid KYBER command. Use: ?KYBER ?");
        }
        return;
    }

    // --- ?ETM,... ---
    if (rootUpper == "ETM") {
        int secondComma = args.indexOf(',');
        String etmCmd = (secondComma == -1) ? args : args.substring(0, secondComma);
        String etmCmdUpper = etmCmd;
        etmCmdUpper.toUpperCase();
        String etmVal = (secondComma == -1) ? "" : args.substring(secondComma + 1);

        if (etmCmdUpper == "ON") {
            etmEnabled = true;
            saveETMSettings();
            Serial.println("ETM enabled");
        } else if (etmCmdUpper == "OFF") {
            etmEnabled = false;
            saveETMSettings();
            Serial.println("ETM disabled");
        } else if (etmCmdUpper == "TIMEOUT") {
            // Same trap the ?ETM,HB comment below describes: a bare ?ETM,TIMEOUT is the natural
            // way to ASK, toInt() on "" gives 0, and 0 went straight to NVS.
            if (etmVal.length() == 0) {
                Serial.printf("ETM timeout is %d ms\n", etmTimeoutMs);
            } else {
                int v = etmVal.toInt();
                if (v < 50 || v > 10000) {
                    Serial.printf("Invalid ETM timeout '%s'. Use 50-10000 ms.\n", etmVal.c_str());
                } else {
                    etmTimeoutMs = v;
                    saveETMSettings();
                    Serial.printf("ETM timeout set to %d ms\n", etmTimeoutMs);
                }
            }
        } else if (etmCmdUpper == "HB") {
            // A bare `?ETM,HB` (no value) is the natural way to ASK what the setting is — help
            // documents no query form — but etmVal is then "" and toInt() gives 0, which was
            // written straight to NVS and turned the board into a ~4 Hz heartbeat emitter that
            // survived reboots. Treat a missing/invalid value as a query, and range-check the rest.
            if (etmVal.length() == 0) {
                Serial.printf("ETM heartbeat is %d sec\n", etmHeartbeatSec);
            } else {
                int hb = etmVal.toInt();
                if (hb < 1 || hb > 3600) {
                    Serial.printf("Invalid ETM heartbeat '%s'. Use 1-3600 seconds.\n", etmVal.c_str());
                } else {
                    etmHeartbeatSec = hb;
                    saveETMSettings();
                    Serial.printf("ETM heartbeat set to %d sec\n", etmHeartbeatSec);
                }
            }
        } else if (etmCmdUpper == "MISS") {
            if (etmVal.length() == 0) {
                Serial.printf("ETM missed heartbeats is %d\n", etmMissedHeartbeats);
            } else {
                int mh = etmVal.toInt();
                if (mh < 1 || mh > 100) {
                    Serial.printf("Invalid ETM missed-heartbeat count '%s'. Use 1-100.\n", etmVal.c_str());
                } else {
                    etmMissedHeartbeats = mh;
                    saveETMSettings();
                    Serial.printf("ETM missed heartbeats set to %d\n", etmMissedHeartbeats);
                }
            }
        } else if (etmCmdUpper == "BOOT") {
            if (etmVal.length() == 0) {
                Serial.printf("ETM boot window is %d sec\n", etmBootHeartbeatSec);
            } else {
                int v = etmVal.toInt();
                if (v < 1 || v > 30) {
                    Serial.printf("Invalid ETM boot window '%s'. Use 1-30 sec.\n", etmVal.c_str());
                } else {
                    etmBootHeartbeatSec = v;
                    saveETMSettings();
                    Serial.printf("ETM boot window set to %d sec\n", etmBootHeartbeatSec);
                }
            }
        } else if (etmCmdUpper == "COUNT") {
            etmCharMessageCount = constrain(etmVal.toInt(), 10, 200);
            saveETMSettings();
            Serial.printf("ETM char message count set to %d\n", etmCharMessageCount);
        } else if (etmCmdUpper == "DELAY") {
            // 0 is a legitimate delay, so the BARE form is what must not write - hence the
            // empty-string query rather than leaning on the range check.
            if (etmVal.length() == 0) {
                Serial.printf("ETM char delay is %d ms\n", etmCharDelayMs);
            } else {
                int v = etmVal.toInt();
                if (v < 0 || v > 5000) {
                    Serial.printf("Invalid ETM char delay '%s'. Use 0-5000 ms.\n", etmVal.c_str());
                } else {
                    etmCharDelayMs = v;
                    saveETMSettings();
                    Serial.printf("ETM char delay set to %d ms\n", etmCharDelayMs);
                }
            }
        } else if (etmCmdUpper == "CHAR") {
            startETMChar();
        } else if (etmCmdUpper == "CHKSM") {
            String valUpper = etmVal;
            valUpper.toUpperCase();
            if (valUpper == "ON") {
                etmChecksumEnabled = true;
                saveETMSettings();
                Serial.println("ETM checksum verification enabled");
            } else if (valUpper == "OFF") {
                etmChecksumEnabled = false;
                saveETMSettings();
                Serial.println("ETM checksum verification disabled");
            } else {
                Serial.println("Use: ?ETM,CHKSM,ON or ?ETM,CHKSM,OFF");
            }
        } else {
            Serial.println("Invalid ETM command. Use: ?ETM ?");
        }
        return;
    }

    // --- ?MAC,2/3,xx ---
    if (rootUpper == "MAC") {
        int secondComma = args.indexOf(',');
        if (secondComma == -1) {
            Serial.println("Invalid format. Use: ?MAC,2,xx or ?MAC,3,xx");
            return;
        }
        String octet = args.substring(0, secondComma);
        String hexVal = args.substring(secondComma + 1);
        hexVal.trim();
        if (octet != "2" && octet != "3") {
            Serial.println("Invalid octet. Use 2 or 3");
            return;
        }
        // One or two hex digits and nothing else, as the legacy ?M2/?M3 check. strtoul with no end check turned 'ZZ' or
        // an empty value into 0x00 and '1FF' into 0xFF, saved it, and took the board off its mesh group (WCB coverage
        // re-scan #5).
        bool hexOk = hexVal.length() >= 1 && hexVal.length() <= 2;
        for (unsigned i = 0; hexOk && i < hexVal.length(); i++) hexOk = isxdigit((unsigned char)hexVal[i]);
        if (!hexOk) {
            Serial.printf("Invalid hex value for %s MAC octet. Use two hex digits (00-FF).\n",
                          octet == "2" ? "2nd" : "3rd");
            return;
        }
        int newValue = strtoul(hexVal.c_str(), NULL, 16);
        if (octet == "2") {
            umac_oct2 = static_cast<uint8_t>(newValue);
            saveMACPreferences();
            Serial.printf("Updated 2nd MAC octet to 0x%02X\n", umac_oct2);
        } else if (octet == "3") {
            umac_oct3 = static_cast<uint8_t>(newValue);
            saveMACPreferences();
            Serial.printf("Updated 3rd MAC octet to 0x%02X\n", umac_oct3);
        }
        return;
    }

    // --- ?EPASS,password ---
    if (rootUpper == "EPASS") {
        if (args.length() == 0) {
            Serial.println("Invalid format. Use: ?EPASS,password");
            return;
        }
        if (args.length() < sizeof(espnowPassword)) {
            setESPNowPassword(args.c_str());
            Serial.printf("ESP-NOW password updated to: %s\n", args.c_str());
        } else {
            Serial.println("Password too long. Max 39 characters.");
        }
        return;
    }

    // --- ?WCB,x ---
    if (rootUpper == "WCB") {
        int newWCB = args.toInt();
        if (newWCB >= 1 && newWCB <= MAX_WCB_COUNT) {
            saveWCBNumberToPreferences(newWCB);
        } else {
            Serial.printf("Invalid WCB number %d. Valid range: 1-%d.\n", newWCB, MAX_WCB_COUNT);
        }
        return;
    }

    // --- ?WCBQ,x ---
    if (rootUpper == "WCBQ") {
        int qty = args.toInt();
        saveWCBQuantityPreferences(qty);
        rebuildActivePeers();            // WCBQ is the membership floor
        syncActivePeerRegistrations();   // register/free peers live — no reboot needed
        return;
    }

    // --- ?WCBCH,x — ESP-NOW mesh channel (1–11, or up to 13 under a ?REGION that allows it) ---
    // Persisted and applied on the NEXT REBOOT, not live (see saveMeshChannelToPreferences):
    // a live radio switch would drop this board off the mesh mid-config — fatal for a
    // relayed ?WCBCH, since the sender stays on the old channel. Range-check the plain
    // int BEFORE the uint8_t cast so wrap values (e.g. 268→12) can't slip past. Push to
    // the WHOLE fleet, then reboot everyone together so they land on the new channel at once
    // (or move the running mesh with ?CHSYNC,MOVE). The top is the applied region's; when ?REGION
    // saved another one, 13, since the next boot applies that region and checks the channel against
    // it (chanSyncApplyRegionAtBoot) - which is why a config chain carries ?REGION before ?WCBCH.
    if (rootUpper == "WCBCH") {
        int ch = args.toInt();
        bool regionPending = false;
        const int top = chanSyncWcbchLimit(&regionPending);
        if (ch < 1 || ch > top) {
            Serial.printf("Invalid mesh channel %d. Valid range: 1-%d.\n", ch, top);
            if (ch >= 12 && ch <= 13)
                Serial.printf("Channels 12-13 need a region that allows them: ?REGION,<cc>, then reboot "
                              "(region now %s).\n", chanSyncSavedRegion());
            return;
        }
        saveMeshChannelToPreferences((uint8_t)ch);   // persists; applies on reboot
        if (regionPending && ch > chanSyncMaxChannel())
            Serial.printf("Note: channel %d is outside the region running now; the next boot applies region %s "
                          "and checks it there.\n", ch, chanSyncSavedRegion());
        return;
    }

    // --- ?CHSYNC / ?REGION — channel sync: the mesh on one channel (WCB_ChanSync.h, docs/CHANNEL_SYNC.md) ---
    if (rootUpper == "CHSYNC") {
        processChanSyncCommand(args);
        return;
    }
    if (rootUpper == "REGION") {
        processRegionCommand(args);
        return;
    }

    // --- ?WIFI — host an AP, or join one, on the mesh channel (see WCB_WiFi.h) ---
    // Persisted and applied on the NEXT REBOOT, for the same reason ?WCBCH is:
    // re-entering the WiFi driver underneath a running esp_now would strand the
    // rest of a config push, which arrives as a stream of commands.
    if (rootUpper == "WIFI") {
        processWifiCommand(args);
        return;
    }

    // --- ?PEERSLIVE — read-only: derived live peer count (WCBQ floor ∪ learned).
    // Emitted in config dumps as telemetry; accepting it here (any argument is
    // ignored) makes a restore that replays the factory chain harmless.
    if (rootUpper == "PEERSLIVE") {
        Serial.printf("Live peers: %d (WCBQ floor %d%s)\n", activePeerCount(),
                      Default_WCB_Quantity, wdpAutoJoin ? " + learned, auto-join ON" : "");
        return;
    }

    // --- ?OTALOCAL,* — local USB firmware OTA (Phase 1 of ESP-NOW relay OTA) ---
    // Writes a streamed image to the INACTIVE OTA slot over direct USB; the
    // ESP-NOW relay transport (Phase 2) reuses the same write core.
    if (rootUpper == "OTALOCAL") {
        // Same suppression as the ?OTA relay path below: during a serial OTA the
        // [OTA:ACK,...] flow-control lines share USB with the RC-JSON passthrough,
        // and a chatty controller (NaviCore rc_hb/rc_ch) eats enough serial
        // bandwidth to slow the ACK round-trips dramatically. Pause the relay of
        // that telemetry while chunks are flowing (~8 s past the last command).
        otaRelayForwardUntilMs = millis() + 8000UL;
        processOtaLocalCommand(args);
        return;
    }

    // --- ?OTA,* — RELAY a firmware stream to a TARGET WCB over ESP-NOW (P2) ---
    // This (USB-connected) board forwards the browser's OTA frames to the target
    // over the mesh; the target writes its inactive slot and reboots.
    if (rootUpper == "OTA") {
        // Mark us as actively forwarding so the RC-JSON/ETM passthrough pauses and
        // can't crowd the OTA ACK lines out of the shared relay queue. Refreshed
        // every frame; lasts ~8 s past the last ?OTA command.
        otaRelayForwardUntilMs = millis() + 8000UL;
        processOtaRelayCommand(args);
        return;
    }

    // --- ?ALIAS,<text>  /  ?ALIAS,CLEAR  /  ?ALIAS,LIST ---
    // Friendly per-WCB name (e.g. "Body" / "Dome"). Saved to NVS,
    // emitted in the config backup, and shown in the Wizard header
    // alongside the WCB number. Limited to 24 chars (truncated on save).
    if (rootUpper == "ALIAS") {
        String argsTrim = args; argsTrim.trim();
        String argsUp   = argsTrim; argsUp.toUpperCase();
        if (argsTrim.length() == 0 || argsUp == "LIST") {
            if (wcb_alias.length() == 0) Serial.println("Alias: (not set)");
            else                         Serial.printf("Alias: %s\n", wcb_alias.c_str());
        } else if (argsUp == "CLEAR") {
            saveWCBAlias("");
        } else {
            saveWCBAlias(argsTrim);
        }
        return;
    }

    // --- ?CONTROLLER,ON/OFF   (legacy alias: ?SPECIAL) ---
    // Enables or disables tracking and communication with the "controller" peer — an
    // extra pinned ESP-NOW peer that sits OUTSIDE the normal numbered WCB boards
    // (default ID 20, e.g. NaviCore, but any 1-20 ID for a different controller).
    // When ON: that ID is registered as an ESP-NOW peer, its heartbeats are tracked,
    // and it appears in ETM stats. Registered LIVE via enableControllerPeer() — no
    // reboot needed. When OFF: its heartbeats are no longer tracked, it leaves ETM stats and
    // ;W<id> refuses it as unreachable, and its out-of-band peer slot is freed. It is NOT
    // ignored on receive: an ETM command it still sends is ACKed and executed, and the ACK
    // path (etmSendAck) re-adds its peer entry on demand — so a controller that keeps
    // talking re-occupies the slot OFF freed.
    // ?SPECIAL is kept as a back-compat alias so old configs/backups still parse.
    if (rootUpper == "CONTROLLER" || rootUpper == "SPECIAL") {
        if (argsUpper == "ON" || argsUpper.startsWith("ON,")) {
            // ?CONTROLLER,ON  or  ?CONTROLLER,ON,<id>  (controller peer ID; default 20)
            int ci = argsUpper.indexOf(',');
            uint8_t id = WCB_SPECIAL_PEER_ID;
            if (ci >= 0) {
                int newId = argsUpper.substring(ci + 1).toInt();
                if (newId < 1 || newId > 20) {
                    Serial.printf("Invalid controller peer ID %d. Valid range: 1-20.\n", newId);
                    return;
                }
                id = (uint8_t)newId;
            }
            enableControllerPeer(id);   // persists + registers the peer live (no reboot)
        } else if (argsUpper == "OFF") {
            // Free the out-of-band ESP-NOW peer slot we registered for the
            // controller (in-band 1..quantity peers are shared/boot-registered and
            // must never be deleted; a learned peer keeps its own registration).
            // Otherwise repeated ON/OFF across different ids leaks slots until the
            // ~20-peer table fills.
            if (WCB_SPECIAL_PEER_ID > Default_WCB_Quantity && WCB_SPECIAL_PEER_ID != WCB_Number &&
                !wcbPeerLearned[WCB_SPECIAL_PEER_ID - 1] &&
                esp_now_is_peer_exist(WCBMacAddresses[WCB_SPECIAL_PEER_ID - 1])) {
                esp_now_del_peer(WCBMacAddresses[WCB_SPECIAL_PEER_ID - 1]);
            }
            saveSpecialPeerPreferences(false);
        } else {
            Serial.printf("Controller peer (ID %d) is currently %s.\n"
                          "Use ?CONTROLLER,ON[,<id>] (1-20) or ?CONTROLLER,OFF\n",
                          WCB_SPECIAL_PEER_ID,
                          specialPeerEnabled ? "ENABLED" : "DISABLED");
        }
        return;
    }

    // --- ?MAESTRO,... ---
    if (rootUpper == "MAESTRO") {
        if (argsUpper == "LIST") {
            printMaestroSettings();
        } else if (argsUpper == "CLEAR,ALL") {
            clearAllMaestroConfigs();
        } else if (argsUpper.startsWith("CLEAR,")) {
            clearMaestroByID(args.substring(args.indexOf(',') + 1));
        } else if (argsUpper == "REMOTE") {
            // ?MAESTRO,REMOTE — canonical name for "this board's Maestro is driven
            // remotely (listens for Pololu/Maestro broadcasts over the mesh)".
            // Same code path as the ?KYBER,REMOTE alias.
            storeKyberSettings("remote");
            printKyberSettings();
        } else {
            configureMaestro(args);
        }
        return;
    }

    // --- ?MP3,... ---
    if (rootUpper == "MP3") {
        configureMP3(args);
        return;
    }

    // --- ?DFP,... (DFPlayer Mini — the other audio device) ---
    if (rootUpper == "DFP") {
        configureDFP(args);
        return;
    }

    // --- ?HCR,... (Human-Cyborg Relations config/query) ---
    if (rootUpper == "HCR") {
        configureHCR(args);
        return;
    }

    // --- ?WLED,... (WLED serial control config/query) ---
    if (rootUpper == "WLED") {
        configureWLED(args);
        return;
    }

    // --- ?WDP,... (Wireless Discovery Protocol — neighbor table query) ---
    if (rootUpper == "WDP") {
        processWdpCommand(args);
        return;
    }

    // --- ?VAR,... (user variable management) ---
    //   ?VAR,LIST | ?VAR,GET,<name> | ?VAR,CLEAR,<name|ALL>
    //   (set is the runtime command ;V,<name>,<value>; see docs/VARIABLES_DESIGN.md)
    if (rootUpper == "VAR") {
        processVarConfig(args);
        return;
    }

    // --- ?SEQ,... ---
    if (rootUpper == "SEQ") {
        int secondComma = args.indexOf(',');
        String seqCmd = (secondComma == -1) ? args : args.substring(0, secondComma);
        String seqCmdUpper = seqCmd;
        seqCmdUpper.toUpperCase();
        String seqArgs = (secondComma == -1) ? "" : args.substring(secondComma + 1);

        if (seqCmdUpper == "LIST") {
            listStoredCommands();
        } else if (seqCmdUpper == "GET") {
            // One sequence, in the SAME "<key>,<status>,<value>" shape the mesh
            // reply uses, so a host needs one parser for local and remote.
            String gk = seqArgs; gk.trim();
            if (gk.length() == 0) {
                Serial.println("Usage: ?SEQ,GET,<key>");
            } else {
                // seqStoreGet answers NOTFOUND for a key longer than SEQ_KEY_MAX_LEN (never stored; NVS would match
                // its first 15 characters) and for the NVS layout's own records, key_list and seq_mig_done.
                String v;
                const int got = seqStoreGet(gk, v);
                if (got < 0)
                    Serial.printf("Could not read sequence '%s' (%s).\n", gk.c_str(), seqStoreError(got));
                else if (got == SEQ_NOTFOUND)
                    Serial.printf("[MGMT:SEQVAL,%d]%s,NOTFOUND,\n", WCB_Number, gk.c_str());
                else
                    Serial.printf("[MGMT:SEQVAL,%d]%s,OK,%s\n", WCB_Number, gk.c_str(), v.c_str());
            }
        } else if (seqCmdUpper == "NAMES") {
            // Machine-readable inventory — names only, one line, the same list the
            // names mesh reply carries, whole or in pages. Prefixed like the relay output
            // so a host parsing this board's console uses ONE parser for local and remote.
            if (!printSequenceNames()) Serial.println("Could not read the sequence store right now - try again.");
        } else if (seqCmdUpper == "CLEAR") {
            String seqArgsUpper = seqArgs;
            seqArgsUpper.toUpperCase();
            if (seqArgsUpper == "ALL") {
                if (clearAllStoredCommands()) Serial.println("All stored sequences cleared");
            } else {
                eraseStoredCommandByName(seqArgs);
            }
        } else if (seqCmdUpper == "SAVE") {
            // seqArgs is a copy, and an Arduino String whose allocation fails comes back EMPTY (CLAUDE.md rule 14):
            // a long value on a busy heap reached the save with no comma and read as 'Invalid format' (HIL
            // inv.seqget_largest, run 20260928-220200). Name the cause, as the save's own copy check does.
            if (seqArgs.length() == 0 && secondComma != -1 && args.length() > (unsigned)secondComma + 1) {
                Serial.printf("Out of memory: could not copy a %u-character value (largest free block %u bytes). "
                              "Not stored.\n", (unsigned)(args.length() - secondComma - 1),
                              (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT));
            } else {
                saveStoredCommandsToPreferences(seqArgs);
            }
        } else {
            Serial.println("Invalid SEQ command. Use: ?SEQ ?");
        }
        return;
    }

    // --- ?STATS,RESET | ?STATS,RPT,... | ?STATS ---
    if (rootUpper == "STATS") {
        if (argsUpper == "RESET") {
            resetESPNowStats();
        } else if (argsUpper.startsWith("RPT")) {
            // A peer reporting ITS OWN delivery counters. Store only — never
            // echo, never forward: this arrives every 30s from every reporting
            // node, and printing it would bury the console. ?STATS shows it.
            storeReportedStats(args.substring(3));   // strip "RPT", keep the leading comma
            // Telemetry, not configuration: it does not hold off a deferred restart (tracker #93). NaviCore
            // sends one every 30 s, which alone stretched a ?reboot to ~8 s.
            quietWindowExempt = true;
        } else {
            printESPNowStats();
        }
        return;
    }

    // --- ?NVS --- read-only: how full the settings storage is, and what fills it. Nothing else can tell a
    // full store from a bug: in HIL run 20260924-092602 a full NVS on WCB1 refused a 38-variable table and any
    // sequence over ~900 characters, and a ?SEQ,CLEAR it could not complete left a ghost sequence behind.
    // (?TRACK used to live here: it set a flag nothing read, and was removed 2026-09-24 - HIL_TEST_AUDIT.md F5.)
    if (rootUpper == "NVS") {
        printNvsUsage();
        return;
    }

    // --- ?DELIM,x ---
    if (rootUpper == "DELIM") {
        if (args.length() == 1) {
            if (!delimCharOk(args.charAt(0))) return;
            setCommandDelimiter(args.charAt(0));
            Serial.printf("Delimiter updated to: '%c'\n", commandDelimiter);
        } else {
            Serial.println("Invalid format. Use: ?DELIM,x where x is one character");
        }
        return;
    }

    // --- ?FUNCCHAR,x ---
    if (rootUpper == "FUNCCHAR") {
        if (args.length() == 1) {
            char nc = args.charAt(0);
            if (!prefixCharOk(nc, true)) return;
            LocalFunctionIdentifier = nc;
            saveLocalFunctionIdentifierAndCommandCharacter();
            Serial.printf("Local function identifier updated to '%c'\n", LocalFunctionIdentifier);
        } else {
            Serial.println("Invalid format. Use: ?FUNCCHAR,x where x is one character");
        }
        return;
    }

    // --- ?CMDCHAR,x ---
    if (rootUpper == "CMDCHAR") {
        if (args.length() == 1) {
            if (!prefixCharOk(args.charAt(0), false)) return;
            CommandCharacter = args.charAt(0);
            saveLocalFunctionIdentifierAndCommandCharacter();
            Serial.printf("Command character updated to '%c'\n", CommandCharacter);
        } else {
            Serial.println("Invalid format. Use: ?CMDCHAR,x where x is one character");
        }
        return;
    }

    // --- ?ERASE,NVS ---
    if (rootUpper == "ERASE") {
        if (argsUpper == "NVS") {
            eraseNVSFlash();
        } else {
            Serial.println("Invalid format. Use: ?ERASE,NVS");
        }
        return;
    }

    // --- ?IDENTIFY ---
    if (rootUpper == "IDENTIFY") {
        if (identifyTaskHandle == NULL) {
            Serial.println("Identifying board for 5 seconds (red/green blink)...");
            xTaskCreatePinnedToCore(identifyTask, "Identify Task", 2048, NULL, 1, &identifyTaskHandle, 1);
        } else {
            Serial.println("Identify already running");
        }
        return;
    }

    // --- ?MGMT,FRAG,<targetWCB>,<sessionId>,<chunkIdx>,<totalChunks>,<payload> ---
    if (rootUpper == "MGMT") {
        handleMgmtForward(args);
        return;
    }

    // --- ?RTERM,START,<relayWCB>  /  ?RTERM,STOP ---
    // Sent by the wizard (via MGMT push) to the target board.
    // START activates Serial output mirroring to the named relay via ESP-NOW.
    // STOP  deactivates mirroring and flushes any pending line buffer.
    if (rootUpper == "RTERM") {
        String rtermCmd = args;
        rtermCmd.toUpperCase();
        if (rtermCmd.startsWith("START,")) {
            uint8_t relayWCB = (uint8_t)args.substring(6).toInt();
            // Was hard-capped at 8, which silently rejected a high-numbered relay
            // (e.g. a MgmtRelay at WCB19) — the mirror never armed and the relayed
            // terminal returned nothing. Any valid WCB number can be a relay.
            if (relayWCB >= 1 && relayWCB <= MAX_WCB_COUNT) {
                // A re-arm of the session already running to this relay changes nothing, so it does not hold
                // off a deferred restart (tracker #93): Intellex, through NaviCore, re-arms once a second. It
                // still re-announces, as it always has - the harness and the Wizard wait for that line.
                if (WCBDebugSerial.sessionActive() && WCBDebugSerial.getRelayWCB() == relayWCB)
                    quietWindowExempt = true;
                WCBDebugSerial.startSession(relayWCB);
            } else {
                Serial.printf("[RTERM] Invalid relay WCB. Use ?RTERM,START,1..%d\n", MAX_WCB_COUNT);
            }
        } else if (rtermCmd == "STOP") {
            WCBDebugSerial.stopSession();
        } else {
            Serial.println("[RTERM] Unknown sub-command. Use: ?RTERM,START,<n> or ?RTERM,STOP");
        }
        return;
    }

    // --- ?HW,x ---
    if (rootUpper == "HW") {
        int temp_hw_version = args.toInt();
        saveHWversion(temp_hw_version);
        return;
    }

    // --- ?LED,PIN,x ---
    if (rootUpper == "LED") {
        if (argsUpper.startsWith("PIN,")) {
            // A number only: toInt() read 'abc' (or nothing) as GPIO0, which was saved and driven at every boot.
            String num = args.substring(4);
            num.trim();
            bool numeric = num.length() > 0;
            for (unsigned i = 0; i < num.length(); i++)
                if (!isdigit((unsigned char)num[i]) && !(i == 0 && num[i] == '-' && num.length() > 1)) numeric = false;
            if (!numeric) {
                Serial.printf("Invalid LED pin '%s'. Use: ?LED,PIN,<gpio_number>\n", num.c_str());
                return;
            }
            int pin = num.toInt();
            if (pin < 0 || pin > 48) {
                Serial.printf("Invalid LED pin %d. Valid GPIO range: 0-48\n", pin);
                return;
            }
            if (const char *why = ledPinRefusal(pin)) {
                Serial.printf("GPIO%d cannot carry the LED on this board: %s. Nothing changed.\n", pin, why);
                return;
            }
            saveStatusLEDPin(pin);
            // Blank the pixel being left first: a WS2812 keeps its last colour while powered, and the old driver's
            // teardown only returns its pin to input, so the old pixel stayed lit (idle blue) for good - through a
            // reboot on the new pin too (HIL led.pin_moves_camera, run 20261013-001100).
            if (statusLED != nullptr) {
                statusLED->clear();
                statusLED->show();
            }
            STATUS_LED_PIN = pin;
            Serial.printf("LED pin changed to GPIO%d. Reinitializing LED...\n", pin);
            initStatusLEDWithRetry(5, 100);
            turnOffLED();   // restore idle blue after reinit test-pixel
            return;
        }
        Serial.printf("LED pin: GPIO%d\nUse: ?LED,PIN,<gpio_number>\n", STATUS_LED_PIN);
        Serial.printf("Not usable for the LED on this board: GPIO %s\n", ledPinRefusedList().c_str());
        return;
    }

    // ========================================
    // LEGACY FORMAT COMMANDS
    // ========================================

    if (message == "don" || message == "DON") {
        debugEnabled = true;
        Serial.println("Debugging enabled");
    } else if (message == "doff" || message == "DOFF") {
        debugEnabled = false;
        Serial.println("Debugging disabled");
    } else if (message.startsWith("dmoff") || message.startsWith("DMOFF") ||
               message.startsWith("dkoff") || message.startsWith("DKOFF")) {
        debugMaestro = false;
        Serial.println("Maestro debugging disabled");
    } else if (message.startsWith("dmon") || message.startsWith("DMON") ||
               message.startsWith("dkon") || message.startsWith("DKON")) {
        debugMaestro = true;
        Serial.println("Maestro debugging enabled");
    } else if (message.startsWith("dpwmoff") || message.startsWith("DPWMOFF")) {
        debugPWMPassthrough = false;
        Serial.println("PWM debugging disabled");
    } else if (message.startsWith("dpwmon") || message.startsWith("DPWMON")) {
        debugPWMPassthrough = true;
        Serial.println("PWM debugging enabled");
    } else if (message.startsWith("detmoff") || message.startsWith("DETMOFF")) {
        debugETM = false;
        Serial.println("ETM debugging disabled");
    } else if (message.startsWith("detmon") || message.startsWith("DETMON")) {
        debugETM = true;
        Serial.println("ETM debugging enabled");
    } else if (message.startsWith("dhcroff") || message.startsWith("DHCROFF")) {
        debugHCR = false;
        Serial.println("HCR debugging disabled");
    } else if (message.startsWith("dhcron") || message.startsWith("DHCRON")) {
        debugHCR = true;
        Serial.println("HCR debugging enabled");
    } else if ((message.startsWith("lf") || message.startsWith("LF")) && message.length() <= 3) {
        updateLocalFunctionIdentifier(message);   // ?LF<c> only: a longer word is a typo, not a setter (re-scan #8)
    } else if (message.equals("cclear") || message.equals("CCLEAR")) {
        if (clearAllStoredCommands()) Serial.println("All stored sequences cleared");
    } else if ((message.startsWith("cc") || message.startsWith("CC")) && message.length() <= 3) {
        // ?CC<c> only: ?CCLEAR,ALL (a plausible ?SEQ,CLEAR,ALL) saved 'L' as the command character (re-scan #8).
        updateCommandCharacter(message);
    } else if (message.startsWith("cs") || message.startsWith("CS")) {
        storeCommand(message);
    } else if (message.startsWith("ce") || message.startsWith("CE")) {
        eraseSingleCommand(message);
    } else if (message.equalsIgnoreCase("reboot")) {   // any letter case, like the other verbs (re-scan 2026-10-12)
        reboot();
    } else if (message.equalsIgnoreCase("config")) {
        printConfigInfo();
    } else if (message.equalsIgnoreCase("backup")) {
        printBackupConfig();
    } else if (message.equalsIgnoreCase("version")) {
        Serial.printf("Software Version: %s\n", SoftwareVersion.c_str());
        // Which sequence store this board runs and its caps: the Wizard's pager reads it (Wizard/app.js
        // fetchBoardVersion). Every reader of ?version matches "Software Version:" and waits for the end line.
        seqStoreVersionLine();
        Serial.println("End of Version");
    } else if (message.length() == 2 && (message.charAt(0) == 'd' || message.charAt(0) == 'D')) {
        updateCommandDelimiter(message);
    } else if (message.startsWith("m2") || message.startsWith("M2")) {
        update2ndMACOctet(message);
    } else if (message.startsWith("m3") || message.startsWith("M3")) {
        update3rdMACOctet(message);
    } else if (message == "wcb_erase" || message == "WCB_ERASE") {
        eraseNVSFlash();
    } else if (message.startsWith("wcbq") || message.startsWith("WCBQ")) {
        updateWCBQuantity(message);
    } else if (message.startsWith("wcb") || message.startsWith("WCB")) {
        updateWCBNumber(message);
    } else if (message.startsWith("epass") || message.startsWith("EPASS")) {
        updateESPNowPassword(message);
    } else if (message == "maestro_list" || message == "MAESTRO_LIST") {
        printMaestroSettings();
    // Exact match, like the legacy handlers either side of it: startsWith meant
    // '?MAESTRO_CLEAR,M5' - a plausible clear-one spelling - prefix-matched here and wiped the
    // whole table instead of reaching the clear-by-id handler.
    } else if (message == "maestro_clear" || message == "MAESTRO_CLEAR") {
        clearAllMaestroConfigs();
    } else if (message == "maestro_default" || message == "MAESTRO_DEFAULT") {
        clearAllMaestroConfigs();
    } else if (message.equals("maestro_remote") || message.equals("MAESTRO_REMOTE")) {
        // Canonical name for the remote-Maestro function (alias: kyber_remote).
        storeKyberSettings("remote");
        printKyberSettings();
    } else if (message.startsWith("maestro") || message.startsWith("MAESTRO")) {
        configureMaestro(message.substring(7));
    } else if (message.equals("kyber_local") || message.equals("KYBER_LOCAL") ||
               message.startsWith("kyber_local,") || message.startsWith("KYBER_LOCAL,")) {
        int underscorePos = message.indexOf('_');
        String afterLocal = message.substring(underscorePos + 6);
        if (afterLocal.startsWith(",")) afterLocal = afterLocal.substring(1);
        storeKyberSettings(afterLocal.length() > 0 ? "local," + afterLocal : "local");
        printKyberSettings();
    } else if (message.equals("kyber_remote") || message.equals("KYBER_REMOTE")) {
        storeKyberSettings("remote");
        printKyberSettings();
    } else if (message.equals("kyber_clear") || message.equals("KYBER_CLEAR")) {
        storeKyberSettings("clear");
        printKyberSettings();
    } else if (message.equals("kyber_list") || message.equals("KYBER_LIST")) {
        printKyberList();
    } else if (message.startsWith("hw") || message.startsWith("HW")) {
        updateHWVersion(message);
    } else if (message.startsWith("smclear") || message.startsWith("SMCLEAR")) {
        clearAllSerialMonitorMappings();
    } else if (message.startsWith("smlist") || message.startsWith("SMLIST")) {
        listSerialMonitorMappings();
    } else if (message.startsWith("smr") || message.startsWith("SMR")) {
        removeSerialMonitorMapping(message.substring(3));
    } else if (message.startsWith("sm") || message.startsWith("SM")) {
        addSerialMonitorMapping(message.substring(2));
    } else if (message.startsWith("pms") || message.startsWith("PMS")) {
        addPWMMapping("PMS" + message.substring(3));
    } else if (message.startsWith("pclear") || message.startsWith("PCLEAR")) {
        clearAllPWMMappings();
    } else if (message.startsWith("plist") || message.startsWith("PLIST")) {
        listPWMMappings();
    } else if (message.startsWith("prs") || message.startsWith("PRS")) {
        int port = message.substring(3).toInt();
        removePWMMapping(port);
    } else if (message.startsWith("pos") || message.startsWith("POS")) {
        int port = message.substring(3).toInt();
        addPWMOutputPort(port);
    } else if (message.startsWith("po") || message.startsWith("PO")) {
        // Legacy alias for ?PO<n> — sent by older firmware to set a remote PWM output port.
        // Equivalent to the current ?MAP,PWM,OUT,S<n> command.
        int port = message.substring(2).toInt();
        addPWMOutputPort(port);
    } else if (message.startsWith("px") || message.startsWith("PX")) {
        // Legacy alias for ?PX<n> — sent by older firmware to clear a remote PWM output port.
        // Equivalent to the current ?MAP,PWM,CLEAR,OUT,S<n> command.
        int port = message.substring(2).toInt();
        // Same deferral as ?MAP,PWM,CLEAR,OUT above (CLAUDE.md rule 11): a remote board chains
        // several of these, and an inline restart drops the ones still queued behind this one.
        if (removePWMOutputPort(port)) {
          pwmRebootPending = true;
          Serial.println("PWM output cleared - rebooting once the command queue is quiet...");
        }
    } else if (message.startsWith("sls") || message.startsWith("SLS")) {
        // Pass the FULL message. updateSerialLabel() parses "SLSx,label" itself — it checks for
        // the 'S' prefix and does substring(3, comma) to extract the port — so stripping "SLS"
        // here too meant it received "1,Dome", failed its own format guard, and the legacy
        // command could never succeed.
        updateSerialLabel(message);
    } else if (message.startsWith("slc") || message.startsWith("SLC")) {
        clearSerialLabelCommand(message);   // validates the port; the bare clearSerialLabel ignored a bad one silently
    } else if (message.startsWith("sbi") || message.startsWith("SBI")) {
        updateBroadcastInputSetting(message);   // pass FULL "SBISxON" — the fn strips "SBI" itself
                                                 // (was double-stripped here → whole command was dead)
    } else if (message.startsWith("sbo") || message.startsWith("SBO")) {
        updateBroadcastOutputSetting(message);  // pass FULL "SBOSxON" — the fn strips "SBO" itself
                                                 // (was double-stripped here → whole command was dead)
    } else if (message == "reset_broadcast" || message == "RESET_BROADCAST") {
        resetBroadcastSettingsNamespace();
    } else if (message.startsWith("statsreset") || message.startsWith("STATSRESET")) {
        resetESPNowStats();
    } else if (message == "stats" || message == "STATS") {
        printESPNowStats();
    } else if (message.startsWith("etmcharcount") || message.startsWith("ETMCHARCOUNT")) {
        etmCharMessageCount = constrain(message.substring(12).toInt(), 10, 200);
        saveETMSettings();
        Serial.printf("ETM char count set to %d\n", etmCharMessageCount);
    } else if (message.startsWith("etmchardelay") || message.startsWith("ETMCHARDELAY")) {
        // Same guard as ?ETMHB below - the legacy spellings were missed when the checks went in.
        String v = message.substring(12);
        if (v.length() == 0) {
            Serial.printf("ETM char delay is %d ms\n", etmCharDelayMs);
        } else if (v.toInt() < 0 || v.toInt() > 5000) {
            Serial.printf("Invalid ETM char delay. Use 0-5000 ms (currently %d).\n", etmCharDelayMs);
        } else {
            etmCharDelayMs = v.toInt();
            saveETMSettings();
            Serial.printf("ETM char delay set to %d ms\n", etmCharDelayMs);
        }
    } else if (message == "etmchar" || message == "ETMCHAR") {
        startETMChar();
    } else if (message.startsWith("etmtimeout") || message.startsWith("ETMTIMEOUT")) {
        String v = message.substring(10);
        if (v.length() == 0) {
            Serial.printf("ETM timeout is %d ms\n", etmTimeoutMs);
        } else if (v.toInt() < 50 || v.toInt() > 10000) {
            Serial.printf("Invalid ETM timeout. Use 50-10000 ms (currently %d).\n", etmTimeoutMs);
        } else {
            etmTimeoutMs = v.toInt();
            saveETMSettings();
            Serial.printf("ETM timeout set to %d ms\n", etmTimeoutMs);
        }
    } else if (message.startsWith("etmboot") || message.startsWith("ETMBOOT")) {
        String v = message.substring(7);
        if (v.length() == 0) {
            Serial.printf("ETM boot window is %d sec\n", etmBootHeartbeatSec);
        } else if (v.toInt() < 1 || v.toInt() > 30) {
            Serial.printf("Invalid ETM boot window. Use 1-30 seconds (currently %d).\n", etmBootHeartbeatSec);
        } else {
            etmBootHeartbeatSec = v.toInt();
            saveETMSettings();
            Serial.printf("ETM boot window set to %d sec\n", etmBootHeartbeatSec);
        }
    } else if (message.startsWith("etmhb") || message.startsWith("ETMHB")) {
        // Same 0-writes-to-NVS trap as ?ETM,HB above — the legacy spelling needs the same guard.
        int hb = message.substring(5).toInt();
        if (hb < 1 || hb > 3600) {
            Serial.printf("Invalid ETM heartbeat. Use 1-3600 seconds (currently %d).\n", etmHeartbeatSec);
        } else {
            etmHeartbeatSec = hb;
            saveETMSettings();
            Serial.printf("ETM heartbeat set to %d sec\n", etmHeartbeatSec);
        }
    } else if (message.startsWith("etmmiss") || message.startsWith("ETMMISS")) {
        // MISS 0 makes every peer look offline and turns ensured sends into fire-once.
        String v = message.substring(7);
        if (v.length() == 0) {
            Serial.printf("ETM missed heartbeats is %d\n", etmMissedHeartbeats);
        } else if (v.toInt() < 1 || v.toInt() > 100) {
            Serial.printf("Invalid ETM missed-heartbeat count. Use 1-100 (currently %d).\n", etmMissedHeartbeats);
        } else {
            etmMissedHeartbeats = v.toInt();
            saveETMSettings();
            Serial.printf("ETM missed heartbeats set to %d\n", etmMissedHeartbeats);
        }
    } else if (message == "etmon" || message == "ETMON") {
        etmEnabled = true;
        saveETMSettings();
        Serial.println("ETM enabled");
    } else if (message == "etmoff" || message == "ETMOFF") {
        etmEnabled = false;
        saveETMSettings();
        Serial.println("ETM disabled");
    } else if (message.startsWith("bauds") || message.startsWith("BAUDS")) {
        int commaPos = message.indexOf(',');
        if (commaPos != -1) {
            int port = message.substring(5, commaPos).toInt();
            int baud = message.substring(commaPos + 1).toInt();
            updateBaudRate(port, baud);
        } else {
            Serial.println("Invalid format. Use ?BAUDSx,yyyyy (e.g., ?BAUDS1,57600)");   // was silent (re-scan #28)
        }
    } else if (isLegacySerialSetting(message)) {
        updateSerialSettings(message);
    } else {
        Serial.printf("Unknown command: %s\n", message.c_str());
        Serial.println("Type '? ?' for help");
    }
}

//*******************************
/// Help System
//*******************************

void resetESPNowStats() {
    wcbEspNowResetStats();
    etmQueueFullRefused = 0;
    espnowCommandAttempts = 0;
    espnowCommandSuccess = 0;
    espnowCommandFailed = 0;
    espnowCommandDelivered = 0;
    espnowPWMAttempts = 0;
    espnowPWMSuccess = 0;
    espnowPWMFailed = 0;
    espnowRawAttempts = 0;
    espnowRawSuccess = 0;
    espnowRawFailed = 0;
    for (int b = 0; b < MAX_WCB_COUNT; b++) {
        etmStatsSent[b] = 0;
        etmStatsAckd[b] = 0;
        etmStatsRetries[b] = 0;
        etmStatsFailed[b] = 0;
        // Clear the reported rows too: ?STATS,RESET means "the numbers on this
        // screen start from now", and leaving another node's last report behind
        // next to freshly-zeroed local counters invites reading them together.
        // Each reporter re-populates its row on its next push.
        reportedStats[b] = ReportedStats{};
    }
    Serial.println("ESP-NOW statistics reset.");
}

//*******************************
/// Processing Local Function Identifier Functions
//*******************************
void updateLocalFunctionIdentifier(const String &message){
  if (message.length() >= 3) {
    if (!prefixCharOk(message.charAt(2), true)) return;   // same guard as ?FUNCCHAR
    LocalFunctionIdentifier = message.charAt(2);
    saveLocalFunctionIdentifierAndCommandCharacter();
    Serial.printf("LocalFunctionIdentifier updated to '%c'\n", LocalFunctionIdentifier);
  } else {
    Serial.println("Invalid LocalFunctionIdentifier update command");
  }
}

void updateCommandCharacter(const String &message){
  if (message.length() >= 3) {
    if (!prefixCharOk(message.charAt(2), false)) return;  // same guard as ?CMDCHAR
    CommandCharacter = message.charAt(2);
    saveLocalFunctionIdentifierAndCommandCharacter();
    Serial.printf("CommandCharacter updated to '%c'\n", CommandCharacter);
  } else {
    Serial.println("Invalid CommandCharacter update command");
  }
}

void storeCommand(const String &message){
  saveStoredCommandsToPreferences(message.substring(2));
}

void eraseSingleCommand(const String &message){
  eraseStoredCommandByName(message.substring(2));
}

void updateCommandDelimiter(const String &message){
  if (message.length() >= 2) {  // <-- Change from == 2 to >= 2
    char newDelimiter = message.charAt(1);
    if (!delimCharOk(newDelimiter)) return;   // same guard as ?DELIM
    setCommandDelimiter(newDelimiter);
    Serial.printf("Command delimiter updated to: '%c'\n", newDelimiter);
  } else {
    Serial.println("Invalid command delimiter update. Use ?Dx where x is the new delimiter.");
  }
}

void update2ndMACOctet(const String &message){
  if (message.length() >= 4) {
    String hexValue = message.substring(2, 4);
    char *endptr = NULL;
    long newValue = strtol(hexValue.c_str(), &endptr, 16);
    if (endptr != NULL && *endptr == '\0' && newValue >= 0 && newValue <= 0xFF) {
      umac_oct2 = static_cast<uint8_t>(newValue);
      saveMACPreferences();
      Serial.printf("Updated the 2nd Octet to 0x%02X\n", umac_oct2);
    } else {
      Serial.println("Invalid hex value for 2nd MAC octet. Use two hex digits (00-FF).");
    }
  } else {
    Serial.println("Invalid command. Use ?M2xx where xx is two hex digits.");
  }
}

void update3rdMACOctet(const String &message){
  if (message.length() >= 4) {
    String hexValue = message.substring(2, 4);
    char *endptr = NULL;
    long newValue = strtol(hexValue.c_str(), &endptr, 16);
    if (endptr != NULL && *endptr == '\0' && newValue >= 0 && newValue <= 0xFF) {
      umac_oct3 = static_cast<uint8_t>(newValue);
      saveMACPreferences();
      Serial.printf("Updated the 3rd Octet to 0x%02X\n", umac_oct3);
    } else {
      Serial.println("Invalid hex value for 3rd MAC octet. Use two hex digits (00-FF).");
    }
  } else {
    Serial.println("Invalid command. Use ?M3xx where xx is two hex digits.");
  }
}

void updateWCBQuantity(const String &message){
  int wcbQty = message.substring(4).toInt();
  saveWCBQuantityPreferences(wcbQty);
  rebuildActivePeers();            // WCBQ is the membership floor
  syncActivePeerRegistrations();   // register/free peers live — no reboot needed
}

void updateSerialLabel(const String &message) {
    // Format: ?SLSx,label text
    if (message.length() < 4) {
        Serial.println("Invalid format. Use: ?SLSx,label where x=1-5");
        return;
    }
    
    // Check for 'S' prefix after SL
    if (!message.startsWith("S") && !message.startsWith("s")) {
        Serial.println("Invalid format. Use: ?SLSx,label where x=1-5");
        return;
    }
    
    int commaPos = message.indexOf(',');
    if (commaPos == -1) {
        Serial.println("Invalid format. Use: ?SLSx,label");
        return;
    }
    
    // Extract port number (between 'S' and ',')
    String portStr = message.substring(3, commaPos);  // Skip "SLS"
    int port = portStr.toInt();
    
    if (port < 1 || port > 5) {
        Serial.println("Invalid port. Must be 1-5");
        return;
    }
    
    String label = message.substring(commaPos + 1);
    label.trim();
    
    if (label.length() > 30) {
        Serial.println("Label too long. Maximum 30 characters.");
        return;
    }
    
    saveSerialLabelToPreferences(port, label);
}

void clearSerialLabelCommand(const String &message) {
    // Format: ?SLCSx where x=1-5
    if (message.length() < 4) {
        Serial.println("Invalid format. Use: ?SLCSx where x=1-5");
        return;
    }
    
    // Check for 'S' prefix after SLC
    String portSection = message.substring(3);  // Everything after "SLC"
    if (!portSection.startsWith("S") && !portSection.startsWith("s")) {
        Serial.println("Invalid format. Use: ?SLCSx where x=1-5");
        return;
    }
    
    int port = portSection.substring(1).toInt();  // Skip the 'S'
    if (port < 1 || port > 5) {
        Serial.println("Invalid port. Must be 1-5");
        return;
    }
    
    clearSerialLabel(port);
}

void updateBroadcastInputSetting(const String &message) {
    // Format: ?SBISxON or ?SBISxOFF where x=1-5
    if (message.length() < 6) {
        Serial.println("Invalid format. Use: ?SBISxON or ?SBISxOFF where x=1-5");
        return;
    }
    
    // Extract everything after "SBI"
    String portSection = message.substring(3);
    
    if (!portSection.startsWith("S") && !portSection.startsWith("s")) {
        Serial.println("Invalid format. Use: ?SBISxON or ?SBISxOFF where x=1-5");
        return;
    }
    
    // Find where ON/OFF starts
    String upperSection = portSection;
    upperSection.toUpperCase();
    int onPos = upperSection.indexOf("ON");
    int offPos = upperSection.indexOf("OFF");
    
    if (onPos == -1 && offPos == -1) {
        Serial.println("Invalid format. Must end with ON or OFF");
        return;
    }
    
    // Extract port number and state
    String portStr;
    bool enable;
    
    if (offPos != -1 && (onPos == -1 || offPos < onPos)) {
        // OFF comes first or ON doesn't exist
        portStr = portSection.substring(1, offPos);
        enable = false;
    } else {
        // ON comes first
        portStr = portSection.substring(1, onPos);
        enable = true;
    }
    
    int port = portStr.toInt();
    
    if (port < 1 || port > 5) {
        Serial.println("Invalid port number. Must be 1-5");
        return;
    }
    
    // INVERTED LOGIC: enable=true means ALLOW (false=not blocked), enable=false means BLOCK (true=blocked)
    blockBroadcastFrom[port - 1] = !enable;
    saveBroadcastBlockSettings();
    
    Serial.printf("Serial%d broadcast input: %s\n", port, enable ? "ENABLED" : "DISABLED");
}

void updateBroadcastOutputSetting(const String &message) {
    // Format: ?SBOSxON or ?SBOSxOFF where x=1-5
    if (message.length() < 6) {
        Serial.println("Invalid format. Use: ?SBOSxON or ?SBOSxOFF where x=1-5");
        return;
    }
    
    // Extract everything after "SBO"
    String portSection = message.substring(3);
    
    if (!portSection.startsWith("S") && !portSection.startsWith("s")) {
        Serial.println("Invalid format. Use: ?SBOSxON or ?SBOSxOFF where x=1-5");
        return;
    }
    
    // Find where ON/OFF starts
    String upperSection = portSection;
    upperSection.toUpperCase();
    int onPos = upperSection.indexOf("ON");
    int offPos = upperSection.indexOf("OFF");
    
    if (onPos == -1 && offPos == -1) {
        Serial.println("Invalid format. Must end with ON or OFF");
        return;
    }
    
    // Extract port number and state
    String portStr;
    bool enable;
    
    if (offPos != -1 && (onPos == -1 || offPos < onPos)) {
        // OFF comes first or ON doesn't exist
        portStr = portSection.substring(1, offPos);
        enable = false;
    } else {
        // ON comes first
        portStr = portSection.substring(1, onPos);
        enable = true;
    }
    
    // S0/USB output (opt-in): echoes even when the broadcast arrived on S0.
    if (portStr == "0") {
        broadcastToS0 = enable;
        saveBroadcastSettingsToPreferences();
        Serial.printf("S0/USB broadcast output: %s\n", enable ? "ENABLED" : "DISABLED");
        return;
    }

    int port = portStr.toInt();

    if (port < 1 || port > 5) {
        Serial.println("Invalid port number. Must be 0-5 (0 = USB)");
        return;
    }

    serialBroadcastEnabled[port - 1] = enable;
    saveBroadcastSettingsToPreferences();

    Serial.printf("Serial%d broadcast output: %s\n", port, enable ? "ENABLED" : "DISABLED");
}

void updateSerialSettings(const String &message){
  int port = message.substring(1, 2).toInt();
  int state = message.substring(2, 3).toInt();
  if ((state == 0 || state == 1) && message.length()==3){
    if (port >= 1 && port <= 5) {
      Serial.println("⚠️ WARNING: ?Sx0/1 is being deprecated. Use ?SBOx0/1 for broadcast output control. This command will still function for now but will be removed in future versions.");
      serialBroadcastEnabled[port - 1] = (state == 1);
      saveBroadcastSettingsToPreferences();
      Serial.printf("Serial%d broadcast %s and stored in NVS\n",
          port, serialBroadcastEnabled[port - 1] ? "Enabled" : "Disabled");
    }
  } else if (message.startsWith("baud") || message.startsWith("BAUD")) {
    updateSerialBaudRate(message.substring(4));
    return;
  } else {
    int baud = message.substring(2).toInt();
    if (port >= 1 && port <= 5) {
      Serial.println("⚠️  Command is being deprecated: Use ?BAUDSx,yyyyy instead (e.g., ?BAUDS1,57600).  This command will still function for now but may be removed in future versions.");
      updateBaudRate(port, baud);
      // updateBaudRate says why when it refuses; only a rate the port now runs at was stored (re-scan #28).
      if (baudRates[port - 1] == (unsigned long)baud)
        Serial.printf("Updated Serial%d baud rate to %d and stored in NVS\n", port, baud);
    }
  }
}

void updateSerialBaudRate(const String &message) {
  // Format: Sx,yyyyy  (e.g., S1,57600)
  if (!message.startsWith("S") && !message.startsWith("s")) {
    Serial.println("Invalid format. Use ?BAUDSx,yyyyy (e.g., ?BAUDS1,57600)");
    return;
  }

  int commaIndex = message.indexOf(',');
  if (commaIndex == -1) {
    Serial.println("Invalid format. Use ?BAUDSx,yyyyy (e.g., ?BAUDS1,57600)");
    return;
  }

  int port = message.substring(1, commaIndex).toInt();
  int baud = message.substring(commaIndex + 1).toInt();

  if (port < 1 || port > 5) {
    Serial.println("Invalid serial port. Must be S1-S5");
    return;
  }

  updateBaudRate(port, baud);
  Serial.printf("Updated Serial%d baud rate to %d and stored in NVS\n", port, baud);
}

void updateWCBNumber(const String &message){
  int newWCB = message.substring(3).toInt();
  if (newWCB >= 1 && newWCB <= MAX_WCB_COUNT) {
    saveWCBNumberToPreferences(newWCB);
  } else {
    Serial.printf("Invalid WCB number %d. Valid range: 1-%d.\n", newWCB, MAX_WCB_COUNT);
  }
}

void updateESPNowPassword(const String &message){
  // Legacy no-comma form only: `?EPASSsecret`. The modern `?EPASS,secret` is handled earlier by
  // the rootUpper == "EPASS" branch, which returns before reaching here.
  // "EPASS" is FIVE characters, so substring(6) ate the first character of the password — a
  // silently wrong password, which on this mesh means the board simply stops being heard.
  String newPassword = message.substring(5);
  if (newPassword.length() > 0 && newPassword.length() < sizeof(espnowPassword)) {
    setESPNowPassword(newPassword.c_str());
    Serial.printf("ESP-NOW Password updated to: %s\n", newPassword.c_str());
  } else {
    Serial.println("Invalid ESP-NOW password length. Must be between 1 and 39 characters.");
  }
}

void updateHWVersion(const String &message) {
  int temp_hw_version = message.substring(2).toInt();
  saveHWversion(temp_hw_version);
}

 void printBackupConfig() {
    Serial.println("\n" + commentDelimiter + " ========================================");
    Serial.println(commentDelimiter + " WCB Configuration Backup");
    Serial.println(commentDelimiter + " Copy and paste these commands to restore");
    Serial.println(commentDelimiter + " ========================================\n");

    // Serial-only warning if HW version is unset. The command chain itself still
    // emits a clean "HW,0" (no annotation junk) via collectConfigCommands below.
    if (!(wcb_hw_version == 1  || wcb_hw_version == 21 || wcb_hw_version == 23 ||
          wcb_hw_version == 24 || wcb_hw_version == 31 || wcb_hw_version == 32))
        Serial.println("WARNING: Hardware version not set! Use ?HW,xx to set version before backup.");

    // The two one-line chains are PRINTED as they are generated, never held whole. They used to be built as two
    // Strings and each copied again to append its checksum. With WiFi in AP mode (about 19 KB of heap,
    // largest block 16-17 KB) a chain from about 2.5 KB up could not be copied, and an Arduino String
    // whose allocation fails comes back EMPTY instead of failing - so the chain printed as an empty line
    // or as a bare ^?CHK<crc>, the checksum of a chain that was never printed (tracker #90). Now
    // collectConfigCommands runs once per output (the per-command lines, the live chain, the factory
    // chain) and each chain's CRC covers exactly the bytes printed. Nothing here grows with the config;
    // the price is reading the settings three times.
    const String lfi = String(LocalFunctionIdentifier);  // shorthand for configured string

    // Buffers what ?backup prints, so each line leaves in ONE write wherever it fits. A write holds the
    // UART, so a line another task prints meanwhile (the receive callback's "[ETM] WCBn came ONLINE", on the
    // WiFi task, right after a reboot) lands between two lines instead of inside one; with 256-byte writes it
    // split a chain in two and broke its checksum (persist.bcast_flags_reboot, run 20260924-131417). The
    // buffer is 2 KB from the heap for the length of one output, or 128 bytes on the stack if the heap
    // refuses even that. A chain longer than the buffer still leaves in pieces, where its checksum still
    // protects a restore. For a chain it also keeps the CRC-32 of exactly the bytes put().
    struct BackupWriter {
        char    *buf;
        size_t   cap;
        size_t   used  = 0;
        uint32_t crc   = CRC32_INIT;
        bool     empty = true;
        char     small[128];
        BackupWriter() : buf((char *)malloc(2048)), cap(2048) {
            if (!buf) { buf = small; cap = sizeof(small); }
        }
        ~BackupWriter() {
            flush();
            if (buf != small) free(buf);
        }
        BackupWriter(const BackupWriter &) = delete;
        BackupWriter &operator=(const BackupWriter &) = delete;
        void flush() {
            if (used) Serial.write((const uint8_t *)buf, used);
            used = 0;
            loopWatchProgress();   // a long backup is moving, not stuck (WCB_LoopWatch.h)
        }
        void raw(const char *s, size_t n) {           // printed, not checksummed
            while (n) {
                const size_t k = min(n, cap - used);
                memcpy(buf + used, s, k);
                used += k; s += k; n -= k;
                if (used == cap) flush();
            }
        }
        void put(const char *s, size_t n) {           // printed and checksummed
            raw(s, n);
            crc = crc32Update(crc, (const uint8_t *)s, n);
        }
        // One whole line, a + b + CRLF, in one write where it fits.
        void line(const String &a, const String &b) {
            raw(a.c_str(), a.length());
            raw(b.c_str(), b.length());
            raw("\r\n", 2);
            flush();
        }
        // A chain token: the separator first unless this is the first token, then prefix + body.
        void token(char sep, const String &prefix, const String &body) {
            if (!empty) put(&sep, 1);
            empty = false;
            put(prefix.c_str(), prefix.length());
            put(body.c_str(), body.length());
        }
        // Ends a chain line: the separator and <prefix>CHK<crc>, outside the CRC (it covers the chain before
        // them), then CRLF, flushed with the rest. Returns the checksum token.
        String finish(char sep, const String &prefix) {
            char hex[9];
            snprintf(hex, sizeof(hex), "%08X", ~crc);
            const String chk = prefix + "CHK" + hex;
            raw(&sep, 1);
            raw(chk.c_str(), chk.length());
            raw("\r\n", 2);
            flush();
            return chk;
        }
    };

    // One line per command - what the Wizard reads from a live board. Every command, the factory-only
    // DELIM/FUNCCHAR and the read-only PEERSLIVE included. Each goes out whole in one write; never as a
    // concatenation, which is one more allocation and, failed, an empty line in place of the command.
    // A token that comes back empty is a line collectConfigCommands could not build (out of memory, F19):
    // it is left out, counted, and each output that lost one says so right after itself - the Wizard and
    // an operator restoring by hand would otherwise take a short backup for the whole config.
    unsigned lost = 0;
    const auto warnLost = [&lost]() {
        if (lost) Serial.printf("%s WARNING: %u command(s) could not be built (out of memory) - this backup is "
                                "INCOMPLETE. Run ?backup again.\r\n", commentDelimiter.c_str(), lost);
        lost = 0;
    };
    {
        BackupWriter out;
        collectConfigCommands([&](const String &c, bool /*includeInLive*/) {
            if (!c.length()) { lost++; return; }
            out.line(lfi, c);
        });
    }
    warnLost();

    // ---- Checksums ----
    // Format as zero-padded 8 hex chars (%08X) — matches the verifier at
    // WCB.ino:5121 which always uses sprintf %08X. The previous String(x,HEX)
    // form stripped leading zeros, so any CRC with a leading zero nibble
    // (~1/16 chance) failed verification through the ?C* legacy path.
    // BackupWriter::finish formats it.

    // LIVE chain: the configured delimiter and funcChar. DELIM and FUNCCHAR stay out of it
    // (includeInLive=false): the board already uses the right delimiter/funcChar.
    Serial.println("\n" + commentDelimiter + " === For Configured Boards (Current Delimiter: '" + String(commandDelimiter) + "') ===");
    {
        BackupWriter live;
        collectConfigCommands([&](const String &c, bool includeInLive) {
            if (!includeInLive) return;
            if (!c.length()) { lost++; return; }
            live.token(commandDelimiter, lfi, c);
        });
        const String checksumCmd = live.finish(commandDelimiter, lfi);
        Serial.println(commentDelimiter + " Checksum: " + checksumCmd);
    }
    warnLost();

    // FACTORY-RESET chain: the fixed '^' separator and the '?' a fresh board starts with. After
    // ?FUNCCHAR the func id flips, so SUBSEQUENT tokens carry the new prefix (governs DISPATCH at
    // restore time). The separator is intentionally NOT flipped after ?DELIM: the restore is split
    // ONCE up front using the receiving board's current delimiter, so keeping '^' throughout makes the
    // whole chain split correctly. Its checksum token always uses '?'.
    Serial.println("\n" + commentDelimiter + " === For Factory Reset/Fresh Boards (Uses Default '^' Delimiter) ===");
    {
        BackupWriter factory;
        String defaultFunc = "?";
        collectConfigCommands([&](const String &c, bool /*includeInLive*/) {
            if (!c.length()) { lost++; return; }
            factory.token('^', defaultFunc, c);
            if (c.startsWith("FUNCCHAR,")) defaultFunc = lfi;
        });
        const String checksumCmdDefault = factory.finish('^', "?");
        Serial.println(commentDelimiter + " Checksum: " + checksumCmdDefault);
    }
    warnLost();

    Serial.println("--------- End of Backup ---------\n");
}

void verifyBackupChecksum(const String &message) {
    // Extract the provided checksum
    String providedChecksum = message.substring(3);
    providedChecksum.toUpperCase();
    
    Serial.println("Checksum verification command received.");
    Serial.println("This checksum is automatically validated when restoring a backup.");
    Serial.println("Provided checksum: " + providedChecksum);
    
    // Note: The actual verification happens during restore processing
    // This command just acknowledges receipt
}

/// Processing Command Character
//*******************************
// Route a capability trigger (HCR/MP3) to whichever board HOSTS the device, using
// PERSISTED routing first and live discovery only as a fallback. Order:
//   1. arrived over the mesh (lastReceivedViaESPNOW) or we host it locally → run here
//   2. a stored host is set (auto-learned from WDP / set by hand / restored from a
//      backup) AND it is currently online → forward the original ";<message>" there
//      (ETM-ACKed). This makes routing survive reboots + work on cold boot without
//      waiting for adverts.
//   3. else (no stored host, OR the pinned host was seen this session and has since
//      gone dark = genuinely offline) fall back to LIVE capability election
//      (wdpCapOwner, which only returns an ONLINE owner) so a dead host doesn't
//      black-hole the trigger when another board still advertises the capability.
//      A pin that simply hasn't re-advertised yet after a reboot is NOT treated as
//      dead — it's honored (ETM unicast + retries cover a briefly-unreachable pin),
//      so an operator's explicit pin survives the boot window instead of losing to
//      whichever alternate owner happens to be heard first. If election finds no
//      online owner the stored host stays as a best-effort target; if there is
//      neither, run local (the handler prints the device's own "not configured").
// The lastReceivedViaESPNOW short-circuit is the one-hop cap: a command routed to us
// is executed locally and NEVER re-forwarded — no loops, no duplicate fires. (message
// is the command WITHOUT the leading command char, e.g. "H,STIM,..." for ;H,STIM.)
void routeStoredOrCap(bool localHosted, uint8_t storedHost, uint16_t capBit,
                      const String &message, void (*localHandler)(const String &)) {
  if (lastReceivedViaESPNOW || localHosted) { localHandler(message); return; }
  uint8_t target = storedHost;
  // Fail over ONLY for no-pin or a genuinely-dead pin (seen this session, now offline)
  // — never for a pin that just hasn't been re-heard since boot. wdpCapOwner() returns
  // only an ONLINE owner (or 0), and we override just when it finds a real online
  // alternative; otherwise the stored host stays as the best-effort target.
  bool pinGenuinelyDead = (target != 0) && wcbPeerEverSeen(target) && !wcbPeerOnline(target);
  if (target == 0 || pinGenuinelyDead) {
    int owner = wdpCapOwner(capBit);
    if (owner > 0 && owner != WCB_Number) target = (uint8_t)owner;
  }
  if (target == 0 || target == WCB_Number) { localHandler(message); return; }  // nobody → local
  String fwd = String(CommandCharacter) + message;                // rebuild ";<cmd>"
  sendESPNowMessage(target, fwd.c_str());                         // unicast to host (+ETM ACK)
  if (debugETM || debugEnabled)
    Serial.printf("[ROUTE] %c%s -> host WCB%d\n", CommandCharacter, message.c_str(), target);
}

// ;SEQ<key> is ;C<key>'s long form, matched in any case like every other ; verb: only SEQ and seq were, so ;Seq<key>
// answered "Invalid Serial Command" (tracker #95).
static bool isSeqRecall(const String &m) {
    return m.length() >= 3 && m.substring(0, 3).equalsIgnoreCase("SEQ");
}

void processCommandCharcter(const String &message, int sourceID) {
    
     if ((message.startsWith("s") || message.startsWith("S")) && (message.length() > 1 && message.charAt(1) != 'e' && message.charAt(1) != 'E')) {
        processSerialMessage(message);
    } else if (message.startsWith("w") || message.startsWith("W")) {
        processWCBMessage(message);
    } else if (message.startsWith("c") || message.startsWith("C") || isSeqRecall(message)) {
        recallStoredCommand(message, sourceID);
    } else if (message.startsWith("m") || message.startsWith("M")) {
        processMaestroCommand(message);
    } else if (message.startsWith("p") || message.startsWith("P")) {
      processPWMOutput(message);
    } else if (message.startsWith("a") || message.startsWith("A")) {
      routeStoredOrCap(mp3Config.configured, mp3Config.remoteWCB, WDP_CAP_MP3,
                       message, processMP3AudioCommand);   // → the MP3 host (stored, then live)
    } else if (message.startsWith("d") || message.startsWith("D")) {
      routeStoredOrCap(dfpConfig.configured, dfpConfig.remoteWCB, WDP_CAP_DFPLAYER,
                       message, processDFPCommand);        // → the DFPlayer host (stored, then live)
    } else if (message.startsWith("h") || message.startsWith("H")) {
      routeStoredOrCap(hcrConfig.configured, hcrConfig.remoteWCB, WDP_CAP_HCR,
                       message, processHCRRuntimeCommand); // → the HCR host (stored, then live)
    } else if (message.startsWith("l") || message.startsWith("L")) {
      processWLEDRuntimeCommand(message);   // ;L,ON|OFF|BRI|PS|COL|FX|PAL|JSON → WLED
    } else if (message.startsWith("v") || message.startsWith("V")) {
      processSetVariable(message);   // ;V,<name>,<value|TOGGLE|INC[,n]|DEC[,n]|true|false>
    } else if (message.startsWith("r") || message.startsWith("R")) {
      seqRepeatCommand(message, sourceID);   // ;R<key>,<ms>,<max>[,UNTIL,<cond>] / ,STOP - WCB_SeqRepeat.h
    } else {
        Serial.println("Invalid Serial Command");
    }
}

//*******************************
/// Processing Command Character Functions
//*******************************
void processSerialMessage(const String &message) {
    if (message.length() < 2) {
        Serial.println("Invalid serial message format.");
        return;
    }

    // Extract serial port number. It must be a digit: toInt() read a letter (;SX,text) as 0, so the text went to USB
    // with no error (coverage re-scan 2026-10-12, serial.nondigit_port_usb).
    if (!isdigit((unsigned char)message.charAt(1))) {
        Serial.println("Invalid serial port number. Must be between 0 and 5 (0=USB).");
        return;
    }
    int target = message.substring(1, 2).toInt();  // Extract Serial port (0-5, where 0=USB)
    if (target < 0 || target > 5) {  // ← CHANGED: was "target < 1"
        Serial.println("Invalid serial port number. Must be between 0 and 5 (0=USB).");  // ← UPDATED MESSAGE
        return;
    }

    // Extract message to send.
    // Strip ONE optional ',' separator after the port digit. Every sibling runtime verb accepts
    // `;V<id>,<payload>` style and strips the comma, so `;S3,hello` looked identical — but this
    // handler kept it, putting a literal leading comma on the wire to the device. Devices that
    // parse their own framing then saw ",hello".
    String serialMessage = message.substring(2);
    if (serialMessage.startsWith(",")) serialMessage = serialMessage.substring(1);
    serialMessage.trim();

    // Handle USB (Serial0) separately
    if (target == 0) {
        Serial.println(serialMessage);  // Send to USB
        if (debugEnabled) {
            Serial.printf("Sent to USB: %s\n", serialMessage.c_str());
        }
        return;
    }

    // Send to selected serial port (1-5)
    Stream &targetSerial = getSerialStream(target);
    writeSerialString(targetSerial, serialMessage);
    // No flush(). It never made the bytes leave sooner: S1/S2 write() queues into the UART, which drains on its own,
    // and S3-S5 write() is already synchronous. On S1/S2 flush() busy-waits for the TX line to go idle while holding
    // the UART lock (~17 ms per 16-byte line at 9600), which stalled serialCommandTask on the same core and lost input
    // arriving on the soft ports meanwhile; on S3-S5 SoftwareSerial::flush() throws away unread RX. The one place that
    // needs the queue drained, a live baud change, flushes there (applyLiveBaud).

    if (debugEnabled) {
      Serial.printf("Sent to %s: %s\n", getSerialLabel(target).c_str(), serialMessage.c_str());
    }
}
void processWCBMessage(const String &message){
  int targetWCB;
  String espnow_message;

  // Bare ";w" (just the 'w', no target, no payload) is an incomplete route.
  // Print usage and return — it does NOT touch RC telemetry. (Nothing in the
  // ;w family subscribes the RC-JSON relay anymore; telemetry is opt-in only.)
  {
    String ka = message; ka.trim();
    if (ka.length() == 1) {   // dispatch guarantees it starts with 'w'/'W'
      Serial.println("[;w] usage: ;w<target|alias>,<command>");
      return;
    }
  }

  // Parse the target WCB number. RULE (confirmed spec):
  //   * NO comma after the digits  -> exactly ONE digit is the target (1-9),
  //     everything from position 2 on is the payload — even if it starts
  //     with a digit. (Legacy form; ;w2100 = send "100" to WCB2.)
  //   * Comma right after the digit run -> the WHOLE run is the target,
  //     enabling two-digit targets:  ;w13,RA  /  ;w20,<cmd>.
  //
  // We must NOT split on a comma that appears later inside the command
  // payload. e.g.  ;w2;s4:PP100,50:W42:P  must route the WHOLE
  // ";s4:PP100,50:W42:P" to WCB2 verbatim. (An earlier version split on the
  // FIRST comma anywhere, truncating payloads; a later version greedily ate
  // the whole digit run, breaking legacy digit-leading payloads like ;w2100.)
  //
  // Handles all forms:
  //   ;w2RA                  -> target 2,  cmd "RA"      (single digit, no comma)
  //   ;w2100                 -> target 2,  cmd "100"     (legacy digit payload)
  //   ;w13,RA                -> target 13, cmd "RA"      (multi-digit needs comma)
  //   ;w2;s4:PP100,50:W42:P  -> target 2,  cmd ";s4:PP100,50:W42:P" (comma in payload)
  //   ;w13,;s4:cmd,with,commas -> target 13, cmd ";s4:cmd,with,commas"
  // ── Alias form: ;w<alias>,<cmd> ──────────────────────────────────────────
  // When the character after 'w' is NOT a digit, the token up to the first
  // comma is a board ALIAS (not a number). Resolve it to a WCB number via the
  // WDP neighbor table, or to THIS board when it matches our own alias. Any
  // non-numeric ;w target parsed to 0 ("invalid") before, so this adds no
  // regression to the numeric forms. Aliases used here should start with a
  // letter — a digit-leading name still parses as a number.
  bool aliasForm = (message.length() > 1 &&
                    !(message[1] >= '0' && message[1] <= '9'));
  if (aliasForm) {
      int    commaPos = message.indexOf(',');
      String alias    = (commaPos >= 1) ? message.substring(1, commaPos) : String("");
      alias.trim();
      if (commaPos < 0 || alias.length() == 0) {
          Serial.println("[;w] alias form: use ;w<alias>,<command>  (e.g. ;wdome,;s2test)");
          return;
      }
      espnow_message = message.substring(commaPos + 1);
      if (alias.equalsIgnoreCase(wcb_alias)) {
          targetWCB = WCB_Number;                       // our own alias → run locally
      } else {
          int r = wdpResolveAlias(alias.c_str());
          if (r == 0) {
              Serial.printf("[;w] No board named \"%s\" is known — see %cWDP,LIST\n",
                            alias.c_str(), LocalFunctionIdentifier);
              return;
          }
          if (r < 0) {
              Serial.printf("[;w] Alias \"%s\" is ambiguous (multiple boards) — use the number\n",
                            alias.c_str());
              return;
          }
          targetWCB = r;
      }
  } else {
      int digitEnd = 1;
      while (digitEnd < (int)message.length() &&
             message[digitEnd] >= '0' && message[digitEnd] <= '9') digitEnd++;
      if (digitEnd < (int)message.length() && message[digitEnd] == ',') {
          // Comma-separated form: full digit run is the target (supports 10-20).
          targetWCB = message.substring(1, digitEnd).toInt();
          espnow_message = message.substring(digitEnd + 1);
      } else {
          // Legacy no-comma form: exactly ONE digit is the target; the rest —
          // including digits — is the payload.
          targetWCB = message.substring(1, 2).toInt();
          espnow_message = message.substring(2);
      }
  }

  // An IF cannot ride INSIDE a ;w payload: the chain splitter separates
  // tokens BEFORE routing, so ';w2,IF,cond^cmd' delivers a lone 'IF,cond'
  // with nothing to gate while 'cmd' executes unconditionally. Gate the
  // whole routed command instead: IF,cond^;w2,cmd  (works — the IF gates
  // the entire ;w token in its own chain). Reject loudly.
  {
      String payloadCheck = espnow_message;
      payloadCheck.trim();
      if (isIfChainToken(payloadCheck)) {
          Serial.printf("[IF] ERROR: IF cannot be routed inside ;w — put it before "
                        "the route instead: IF,cond%c;w%d,command. Command ignored.\n",
                        commandDelimiter, targetWCB);
          return;
      }
  }

  // ── RC-Controller-bridge subscription (Via-WCB management) ────────────────
  // Turn on the RC-JSON relay ONLY when this ;w carries a JSON payload to the
  // controller (special peer) — i.e. the NaviCore config tool bridging through
  // this WCB (;w20,{"type":"PING"} keep-alive every 10 s + JSON commands). That
  // is a deliberate management session that needs the NaviCore's JSON replies
  // (rc_hb / rc_trig / rc_mode / PONG / config) mirrored back to USB.
  //
  // A plain TEXT route — ;wdome,test / ;wNaviCore,test / ;w20,test — is not JSON
  // and never turns on telemetry. That's the fix for the bug where ANY routed
  // command sprayed rc_hb: routing (text) and management-bridging (JSON) are now
  // told apart by payload type, which matches intent. The config tool's 10 s
  // JSON PING holds the ~20 s window open for the whole session; when it stops,
  // relaying stops ~20 s later. (Renewed after the reject checks above.)
  if (specialPeerEnabled && targetWCB == WCB_SPECIAL_PEER_ID &&
      espnow_message.length() > 0 && espnow_message[0] == '{')
    rcJsonRelaySubscribedUntilMs = millis() + 20000UL;

  // Check if target is the local WCB
  if (targetWCB == WCB_Number) {
      if (debugEnabled) {
          Serial.printf("Target WCB%d is local - processing command directly: %s\n",
                       targetWCB, espnow_message.c_str());
      }
      // Process the command locally instead of sending via ESP-NOW
      enqueueCommand(espnow_message, 0);
      return;
  }

  // Remote target - send via ESP-NOW
  bool isValidTarget = (targetWCB >= 1 && targetWCB <= MAX_WCB_COUNT && wcbPeerActive[targetWCB - 1]) ||
                       (specialPeerEnabled && targetWCB == WCB_SPECIAL_PEER_ID);
  if (isValidTarget) {
      if (debugEnabled) {
          Serial.printf("Sending Unicast ESP-NOW message to WCB%d: %s\n",
                       targetWCB, espnow_message.c_str());
      }
      sendESPNowMessage(targetWCB, espnow_message.c_str());
  } else {
      // Not a fixed range — a target is valid if it's a configured/learned active
      // peer (auto-join can add peers well above the WCBQ floor) or the controller.
      Serial.printf("WCB %d is not a reachable target — it isn't a configured or "
                    "learned peer%s.\n",
                    targetWCB, specialPeerEnabled ? " or the controller" : "");
  }
}

// Recall a stored sequence by name (`;Ckey` or `;SEQkey`).
//
// A TOP-LEVEL recall — one typed at a console / sent by the Wizard — fans out across the
// whole mesh: every board that has a sequence saved under <key> runs its OWN copy, exactly
// once, no matter which board it was entered on. Names need not be unique (a name shared by
// several boards fires all of them, each once). This is what makes a stored sequence
// triggerable "from anywhere".
//
// LOCAL-ONLY: append ",L" (or ",LOCAL") to the key — `;Ckey,L` / `;SEQkey,L` — to run ONLY
// this board and never touch the mesh. Sequence keys never contain a comma (key_list is
// comma-delimited), so the suffix is unambiguous. The Wizard TEST button uses this so testing
// a single row stays single-board.
//
// NESTED recalls (a `;Ckey` inside a running sequence body) and recalls that ARRIVED over
// the mesh also do NOT fan out — they run locally only, exactly as before. That keeps a
// sub-sequence call (`;C` inside a body — a documented, supported pattern) from being
// re-broadcast N times, and stops the trigger from looping. The distinction rides:
//   * !localOnly             — the ",L" suffix was NOT present
//   * !lastReceivedViaESPNOW — this recall did NOT arrive over the mesh
//   * !inSequenceBody        — this recall is not a command inside a sequence body
//                              (snapshotted per queue item, just like espnowOrigin)
// so the one broadcast happens only for a genuine mesh-scoped top-level trigger. "Exactly
// once per board" is then guaranteed by the ETM per-(sender,seq) dedup ring on receive; the
// lastReceivedViaESPNOW one-hop cap stops any received copy from being re-broadcast.
void recallStoredCommand(const String &message, int sourceID) {
    Serial.print("Recall stored command request received:");
    Serial.println(message);

    // Strip the SEQ/C prefix to get the key.
    const bool isSeq = isSeqRecall(message);
    String key = isSeq ? message.substring(3) : message.substring(1);
    key.trim();

    // ",L" / ",LOCAL" suffix => local-only (no mesh fan-out).
    bool localOnly = false;
    int commaPos = key.indexOf(',');
    if (commaPos >= 0) {
        String suffix = key.substring(commaPos + 1);
        suffix.trim();
        suffix.toUpperCase();
        if (suffix == "L" || suffix == "LOCAL") {
            localOnly = true;
            key = key.substring(0, commaPos);
            key.trim();
        }
    }

    if (key.length() == 0) {
        Serial.println(isSeq ? "Invalid recall command. Use SEQkey (or SEQkey,L for local-only)."
                             : "Invalid recall command. Use ;Ckey (or ;Ckey,L for local-only).");
        return;
    }
    // No key longer than SEQ_KEY_MAX_LEN can be stored, but NVS compares only that many characters, so the lookup
    // would recall the shorter key's sequence. Refuse it here, before the mesh fan-out too.
    if (key.length() > SEQ_KEY_MAX_LEN) {
        Serial.printf("No command stored under key: '%s'\n", key.c_str());
        return;
    }
    // Before the fan-out as well as in recallCommandSlot: every peer would run its own name list (seqKeyReserved).
    if (seqKeyReserved(key)) {
        Serial.printf("'%s' is a reserved name, not a sequence.\n", key.c_str());
        return;
    }

    // Fan the trigger out to the mesh — but ONLY for a genuine mesh-scoped top-level trigger:
    // not the local-only ",L" form, not one that arrived over the mesh, and not a nested body
    // command. Reconstruct a clean ;C/;SEQ form (never carrying ",L") so each peer dispatches
    // straight back through this recall path, where its own lastReceivedViaESPNOW=true
    // suppresses a re-broadcast. Fires before the local run so peers start in step.
    if (!localOnly && !lastReceivedViaESPNOW && !inSequenceBody) {
        String trigger = String(CommandCharacter) + (isSeq ? "SEQ" : "C") + key;
        sendESPNowMessage(0, trigger.c_str());   // target 0 = broadcast, ETM
    }

    // Cycle guard. A sequence whose body recalls itself (directly, or via a ring A→B→A) never
    // recursed on the STACK — recallCommandSlot enqueues and returns, and the nested recall runs
    // from a later top-level drain — so a depth counter would not catch it. What it did do was
    // re-enqueue forever, so loop() drained an endlessly-refilled queue and the board serviced
    // nothing else.
    //
    // The call stack rides the QUEUE: every item carries the lineage of the expansion that enqueued it
    // (enqueueCommand), and the drain restores it into seqCurPath. So refuse only a key already on THIS item's
    // lineage - a sub-sequence called twice in one body is two siblings with the caller's lineage and runs both
    // times (tracker #47; HIL seq.cycle_guard_reuse). Do NOT go back to a global set, and do not pop one "when an
    // expansion drains": the queue is FIFO, so in ;CBEEP^;CBEEP the first BEEP's body is still queued BEHIND the
    // second call. The old never-popped set refused every repeat, and counted every expansion in the run toward
    // the depth limit, so a flat body calling 8 different sub-sequences had its 8th refused as "too deep".
    // Every endless expansion repeats a key on some lineage or passes SEQ_MAX_NESTING, so the queue can no longer
    // refill forever. Hash of the EXACT bytes: sequence keys are case-SENSITIVE everywhere else (the NVS lookup
    // included), and a loose compare refused ;Chilrx inside HILRX as recursion although no 'hilrx' exists
    // (tracker #40). A hash collision can only over-refuse, never miss a cycle.
    const uint32_t keyHash = seqKeyHash(key);
    for (uint8_t i = 0; i < seqCurPath.depth; i++) {
        if (seqCurPath.key[i] == keyHash) {
            Serial.printf("Sequence '%s' recalls itself (directly or in a loop) — refusing to "
                          "expand it again. Break the cycle in the stored sequence.\n",
                          key.c_str());
            return;
        }
    }
    if (seqCurPath.depth >= SEQ_MAX_NESTING) {
        Serial.printf("Sequence nesting deeper than %u — refusing to expand '%s'.\n",
                      (unsigned)SEQ_MAX_NESTING, key.c_str());
        return;
    }

    if (isSeq) Serial.println("Recalling stored sequence command...");
    recallCommandSlot(key, sourceID);   // pushes key onto seqCurPath for the body it enqueues
}

void processMaestroCommand(const String &message){
  // ";M" has two shapes (see WcbMaestro.h grammar). message here is the command with the
  // CommandCharacter stripped but the leading 'M'/'m' still present — e.g. "M11", "M1,1",
  // or "M2,setTarget,0,6000".

  // Cross-board get-query wire forms (letter after 'M' — device commands always have a digit):
  //   ;M!<name>=<value>          a get-result pushed home → store RAM-only
  //   ;MG<dev>,<replyTo>,<verb>  a get forwarded to us (the host) → read our Maestro + reply
  if (message.length() > 1 && message[1] == '!') { handleMaestroResult(message.substring(2)); return; }
  if (message.length() > 2 && (message[1] == 'G' || message[1] == 'g')) {
    handleMaestroGetForwarded(message.substring(2)); return;
  }

  int comma = message.indexOf(',');

  // ── SUBROUTINE trigger — the SAME command in two spellings ──
  //   ;M<id><seq>   (no comma; id = first digit, seq = the rest)
  //   ;M<dev>,<n>   (comma + a plain integer)
  // Both route through the identical sendMaestroCommand path so ;M1,1 behaves EXACTLY like
  // ;M11 — dev-0 broadcast, dev-9 target-local, and remote-forwarding all come for free.
  if (comma < 0) {
    if (message.length() < 2 || message[1] < '0' || message[1] > '9') return;   // bare/typo ;M → ignore
    int id  = message.substring(1, 2).toInt();
    int seq = message.substring(2).toInt();
    // 0-127: the subroutine goes out as a frame's data byte, and 128-255 would read as a command byte
    // (NaviCore HIL plan D-NC23; WcbCmd 0.9.2 refuses the same in parse() and build()).
    if (seq < 0 || seq > 127) return;
    sendMaestroCommand(id, seq);
    return;
  }
  {
    String devStr = message.substring(1, comma);    // between 'M' and the first comma
    String after  = message.substring(comma + 1);   // "1" | "goHome" | "1,1000" | "setTarget,0,6000"
    bool devDigits = devStr.length() > 0;
    for (int i = 0; i < (int)devStr.length(); i++)
      if (devStr[i] < '0' || devStr[i] > '9') { devDigits = false; break; }
    bool pureInt = after.length() > 0;
    for (int i = 0; i < (int)after.length(); i++)
      if (after[i] < '0' || after[i] > '9') { pureInt = false; break; }
    // A real device number + a plain integer → the subroutine trigger; route it like ;M11.
    // dev 0-9 only (Maestro ids are 1-9, id 0 = broadcast); a 2+ digit dev, a verb, or an
    // EMPTY device field (";M,5") falls through to the verb path, which builds the frame and
    // rejects/forwards it — so a missing device number can't silently broadcast.
    if (devDigits && pureInt) {
      int  dev = devStr.toInt();
      long seq = after.toInt();
      if (dev >= 0 && dev <= 9 && seq >= 0 && seq <= 127) {     // 0-127, as the short form above
        sendMaestroCommand((uint8_t)dev, (uint8_t)seq);
        return;
      }
    }
  }

  // ── Native Pololu servo/query verb ──
  //   ;M<dev>,<verb>[,args]   (also ;M<dev>,<n>,<param> — a numeric sub WITH a parameter)
  // Build the device-addressed frame with the shared WcbCmd translator and route it the
  // SAME way as ;M<id><seq>: to the configured LOCAL Maestro port, or forwarded to the
  // configured REMOTE WCB for processing there. See sendMaestroServoVerb.
  sendMaestroServoVerb(message.c_str() + 1);   // skip the leading 'M'
}

void processPWMOutput(const String &message) {
    // Format: ;Pxnnnn where x=port, nnnn=pulse width in microseconds
    
    int port = message.substring(1, 2).toInt();
    unsigned long pulseWidth = message.substring(2).toInt();
    
    if (port < 1 || port > 5 || pulseWidth < 500 || pulseWidth > 2500) {
        // Was gated on debugPWMEnabled, which is defined false and assigned NOWHERE — so this
        // rejection was literally unreachable and a malformed ;P was silently ignored.
        // debugPWMPassthrough is the flag ?DEBUG,PWM,ON actually sets.
        if (debugPWMPassthrough)
            Serial.printf("[PWM] Invalid ;P command '%s' (expected ;Pxnnnn, port 1-5, width 500-2500)\n",
                          message.c_str());
        return;
    }

    // Refuse to drive a port another device is actively using. This deliberately does NOT require
    // a positive PWM-output declaration: a receiver driven by a REMOTE board's PWM mapping has no
    // local declaration, and the unconditional pinMode below is what makes that work. Blocking
    // only OWNED ports keeps remote PWM functional while stopping a stray ;P from reconfiguring a
    // live UART's TX pin mid-transfer — which silently kills that device until the next reboot.
    // Maestro terms added 2026-09-20: without them a stray ;P1<width> ran pinMode(OUTPUT) on the
    // Maestro's TX pin and killed that Maestro until the next reboot, while ;M kept reporting
    // success. canUsePWMOnPort() rejects the same ports for ?MAP,PWM but is not on the ;P path.
    // kyberModeReservesPort (WCB_Storage.cpp) is the one definition of the Kyber-mode port both use.
    if (isSerialPortUsedForMP3(port) || isSerialPortUsedForDFP(port) ||
        isSerialPortUsedForHCR(port) || isSerialPortUsedForWLED(port) ||
        isSerialPortUsedForMaestro(port) || kyberModeReservesPort(port) ||
        isSerialPortRawMapped(port)) {
        if (debugPWMPassthrough)
            Serial.printf("[PWM] Ignoring ;P on S%d — the port is in use by another device\n", port);
        return;
    }

    int txPin = 0;
    switch(port) {
        case 1: txPin = SERIAL1_TX_PIN; break;
        case 2: txPin = SERIAL2_TX_PIN; break;
        case 3: txPin = SERIAL3_TX_PIN; break;
        case 4: txPin = SERIAL4_TX_PIN; break;
        case 5: txPin = SERIAL5_TX_PIN; break;
    }
    
    if (txPin > 0) {
        pwmPulse(port, txPin, pulseWidth);   // hardware-timed (WCB_PWM.cpp, tracker #94)
        // The pulse took an S3-S5 TX pin away from the port's serial RMT channel; the next serial
        // write on that port routes it back (WcbSoftSerial::write).
        if (port == 3) Serial3.noteTxPinBorrowed();
        else if (port == 4) Serial4.noteTxPinBorrowed();
        else if (port == 5) Serial5.noteTxPinBorrowed();
    }
    // Serial.printf("processPWMOutput: port=%d pulse=%lu txPin=%d\n", port, pulseWidth, SERIAL5_TX_PIN);

}

void printPinSettings() {
    Serial.println("--------------- Pin Settings ----------------------");
    Serial.printf("  S1:  TX=%d  RX=%d\n", SERIAL1_TX_PIN, SERIAL1_RX_PIN);
    Serial.printf("  S2:  TX=%d  RX=%d\n", SERIAL2_TX_PIN, SERIAL2_RX_PIN);
    Serial.printf("  S3:  TX=%d  RX=%d\n", SERIAL3_TX_PIN, SERIAL3_RX_PIN);
    Serial.printf("  S4:  TX=%d  RX=%d\n", SERIAL4_TX_PIN, SERIAL4_RX_PIN);
    Serial.printf("  S5:  TX=%d  RX=%d\n", SERIAL5_TX_PIN, SERIAL5_RX_PIN);
    Serial.printf("  Status LED: %d\n", STATUS_LED_PIN);
    Serial.printf("  Onboard LED: %d\n", ONBOARD_LED);
}

//*******************************
/// Processing Broadcast Function
//*******************************
//*******************************
/// Processing Broadcast Function
//*******************************
void processBroadcastCommand(const String &cmd, int sourceID) {
    // The mesh decision is taken NOW, from the origin loop() restored for this command, not after the local ports
    // are written: a soft-port write blocks until its bytes are on the wire, and anything that changed the global in
    // that window used to decide whether this broadcast reached the mesh (WCB coverage re-scan #3).
    const bool meshOrigin = lastReceivedViaESPNOW;
    if (debugEnabled) {
        Serial.printf("Broadcasting command: %s\n", cmd.c_str());
    }

    // Check if source port has an active serial monitor mapping
    bool hasMappingActive = false;
    int mappingIndex = -1;
    
    if (sourceID >= 1 && sourceID <= 5) {
        for (int i = 0; i < MAX_SERIAL_MONITOR_MAPPINGS; i++) {
            if (serialMonitorMappings[i].active && serialMonitorMappings[i].inputPort == sourceID) {
                hasMappingActive = true;
                mappingIndex = i;
                break;
            }
        }
    }
    
    if (hasMappingActive) {
        // Mapping is active - only send to mapped destinations, NO normal broadcast
        if (debugEnabled) {
            Serial.printf("Serial mapping active on Serial%d - sending only to mapped ports\n", sourceID);
        }
        
        // Send to all mapped outputs
        for (int j = 0; j < serialMonitorMappings[mappingIndex].outputCount; j++) {
            uint8_t destWCB = serialMonitorMappings[mappingIndex].outputs[j].wcbNumber;
            uint8_t destPort = serialMonitorMappings[mappingIndex].outputs[j].serialPort;
            
            // destWCB == WCB_Number is US: the raw path already treats it as local, but the text
            // path sent it over the air to this board's own MAC, where ESP-NOW drops it - the
            // mapping looked set and delivered nothing.
            if (destWCB == 0 || destWCB == WCB_Number) {
                // Local destination
                if (destPort == 0) {
                    Serial.println(cmd);  // USB
                    if (debugEnabled) { Serial.printf("Sent to USB: %s\n", cmd.c_str()); }
                } else {
                    writeSerialString(getSerialStream(destPort), cmd);
                    if (debugEnabled) { Serial.printf("Sent to Serial%d: %s\n", destPort, cmd.c_str()); }
                }
            } else {
                // Remote destination via ESP-NOW
                // Separator ONLY when the payload itself starts with ',': the receiver strips one
                // comma after the port digit, so without it ",X" arrived as "X". Adding it to every
                // line changed the wire bytes of all mapped text and spent a character of the
                // 187-char CHKSM budget, refusing a line that sat exactly at the limit.
                String espnowCmd = ";S" + String(destPort) + (cmd.startsWith(",") ? "," : "") + cmd;
                sendESPNowMessage(destWCB, espnowCmd.c_str());
                if (debugEnabled) {
                    Serial.printf("Sent to WCB%d Serial%d via ESP-NOW: %s\n", 
                        destWCB, destPort, cmd.c_str());
                }
            }
        }
        
        return;  // Exit early - mapping replaces all broadcast behavior
    }

    // Check if broadcast is blocked on this port
    if (sourceID >= 1 && sourceID <= 5 && blockBroadcastFrom[sourceID - 1]) {
        Serial.printf("Broadcast blocked from Serial%d (input blocking enabled)\n", sourceID);
        return;
    }

    // Normal broadcast behavior - send to all serial ports except restricted ones.
    // On a Kyber_Local board only the Kyber's own port is skipped: configured Maestro ports are
    // excluded one by one below. Skipping S1+S2 wholesale overrode a persisted ?BCAST,OUT,S2,ON
    // with the Kyber on S1 (tracker #14). A real Maestro on S1 with NO ?MAESTRO slot now gets
    // broadcasts - configure its slot (or ?BCAST,OUT,S1,OFF).
    // Kyber targets are deliberately NOT consulted: ?MAESTRO,CLEAR drops a local slot's Kyber target
    // with it (WCB_Maestro.cpp dropLocalKyberTargets), so a freed port is a normal port, and a skip keyed
    // on kyberTargets would override its ?BCAST flags the way #14 did (tracker #73 D7).
    for (int i = 1; i <= 5; i++) {
        if ((i == 1 && Maestro_Remote) ||
            (Kyber_Local && i == kyberLocalPort) ||
            isSerialPortPWMOutput(i) ||
            i == sourceID || !serialBroadcastEnabled[i - 1]) {
            continue;
        }
        
        // Skip if Maestro is on this port
        bool isMaestroPort = false;
        for (int m = 0; m < MAX_MAESTROS_PER_WCB; m++) {
            if (maestroConfigs[m].configured && 
                maestroConfigs[m].serialPort == i) {
                isMaestroPort = true;
                break;
            }
        }
        if (isMaestroPort) {
            if (debugEnabled) {
                Serial.printf("Skipping S%d (Maestro port)\n", i);
            }
            continue;
        }

        // Skip if MP3 Trigger is on this port
        if (isSerialPortUsedForMP3(i)) {
            if (debugEnabled) {
                Serial.printf("Skipping S%d (MP3 Trigger port)\n", i);
            }
            continue;
        }

        // Skip if a DFPlayer is on this port — its 10-byte frames are the
        // driver's protocol, and broadcast text would corrupt them.
        if (isSerialPortUsedForDFP(i)) {
            if (debugEnabled) {
                Serial.printf("Skipping S%d (DFPlayer port)\n", i);
            }
            continue;
        }

        // Skip if the HCR is on this port (library owns it)
        if (isSerialPortUsedForHCR(i)) {
            if (debugEnabled) {
                Serial.printf("Skipping S%d (HCR port)\n", i);
            }
            continue;
        }

        writeSerialString(getSerialStream(i), cmd);
        if (debugEnabled) { Serial.printf("Sent to Serial%d: %s\n", i, cmd.c_str()); }
    }

    // Opt-in: also echo the broadcast out S0/USB. UNLIKE S1-S5 this fires even when the
    // broadcast arrived on S0 (no i==sourceID suppression) — a USB host that injects a
    // broadcast still sees it echoed back on S0.
    if (broadcastToS0) {
        Serial.println(cmd);
        if (debugEnabled) { Serial.printf("Sent to S0/USB: %s\n", cmd.c_str()); }
    }

    // Always send via ESP-NOW broadcast (loop prevention is inside sendESPNowMessage).
    // A '{' payload needs no special case here: sendESPNowMessage already sends target-0 JSON
    // as an ETM frame but UNTRACKED (bestEffortTelemetry), so it is never retried. The
    // double-processing seen on the bench came from WCB_Client's ensured broadcast, and is
    // fixed there - forcing useETM=false here only changed the frame format.
    if (!meshOrigin) {          // a broadcast that came over the mesh is never sent back into it (rule 3)
        sendESPNowMessage(0, cmd.c_str());
        if (debugEnabled) { Serial.printf("Broadcasted via ESP-NOW: %s\n", cmd.c_str()); }
    }
}

// A line this board ORIGINATES as a broadcast from a device it owns - today the HCR vocalizer's WAV-list replies
// (WCB_HCR.cpp). It goes where a broadcast line read from a serial port goes: every local port with broadcast output on
// (processBroadcastCommand skips the device ports, the HCR's own included), USB if ?BCAST,S0 is on, and the mesh. Two
// things differ from a line read off the port. Source 0, not the device's port: ?HCR,PORT blocks broadcast FROM that
// port, which keeps the HCR's other replies off the mesh, and would drop this one too. And the loop-prevention flag
// is cleared for this one call, as in sendOwnBroadcast: the line is often read inside the handler of a command that
// came over the mesh (;H,RAW), and it is still this board's own, so it must reach the mesh. Loop task only (rule 3).
void broadcastOwnLine(const char *line) {
    if (!line || !*line) return;
    String cmd(line);
    if (!cmd.c_str() || cmd.length() == 0) return;   // allocation failed (rule 14)
    bool saved = lastReceivedViaESPNOW;
    lastReceivedViaESPNOW = false;
    processBroadcastCommand(cmd, 0);
    lastReceivedViaESPNOW = saved;
}

// processIncomingSerial for each serial port
// True while a Kyber bridge task is draining this LOCAL Maestro port: forwardMaestroDataToRemoteKyber
// and forwardMaestroDataToLocalKyber read EVERY local Maestro port, not a fixed one. The parser must
// then stay off it, or each Maestro frame is split between two readers - a local Maestro on S2 of a
// Maestro_Remote board lost ~22% of its bytes to the parser (HIL kyber.maestro_s2_single_reader). The
// terms mirror the tasks' own gates exactly, so once no task is reading (e.g. after ?KYBER,CLEAR) the
// port goes back to the parser instead of going unread. Remote proxy slots never count
// (isSerialPortUsedForMaestro checks local slots only), and USB (port 0) never does.
static bool maestroPortOwnedByKyberBridge(int port) {
  if (port < 1 || port > 5 || !isSerialPortUsedForMaestro(port)) return false;
  const bool remoteDraining = kyberRemoteTaskStarted && (Maestro_Remote || Kyber_Local);
  const bool localDraining  = kyberLocalTaskStarted && kyberLocalPort != 0;
  return remoteDraining || localDraining;
}

// Clear a port's line buffer after a line. A String keeps its capacity through `= ""`, so one long
// line (a Wizard push chain, a ?SEQ,SAVE, a pasted backup) used to pin that much heap per port for
// the rest of the boot - ~3 KB on the classic ESP32's ~24 KB of byte-addressable heap. Assigning
// NULL frees it (WString copy(nullptr) -> invalidate()); every use below is safe on the empty String.
static inline void releaseLineBuffer(String &buf) {
  if (buf.length() > 512) buf = (const char *)nullptr;
  else buf = "";
}

// The longest line a port may assemble. A device port: 4 KB, far above any real device line (a WDP-DA announce, a
// command). USB: 32 KB, because a whole ?backup chain is pasted there as one line.
static inline unsigned serialLineMax(int sourceID) { return sourceID == 0 ? 32768u : 4096u; }

void processIncomingSerial(Stream &serial, int sourceID) {
  // The ownership checks below come BEFORE available(): on S3-S5 available() runs
  // EspSoftwareSerial's rxBits(), which assembles bytes from the RX edge buffer and
  // is not re-entrant. This task and the loop task (the port's real owner) are both
  // priority 1 on core 1, so a time-slice switch inside rxBits() corrupts the
  // owner's bytes even though this function then returns without reading. The early
  // available() also defeated the serialReconfigPort guard below, whose whole point
  // is that a re-begin frees the RX buffer under the reader.

  // Skip ports reserved for the MP3 Trigger — responses are consumed
  // exclusively by processMP3Responses() in loop().
  if (isSerialPortUsedForMP3(sourceID)) return;

  // Same for the DFPlayer port — processDFPResponses() owns those bytes, and
  // half a 10-byte frame read away here would break ONFIN/error decoding.
  if (isSerialPortUsedForDFP(sourceID)) return;

  // Skip the HCR port — RX is owned exclusively by the HCRVocalizer
  // library (status parsing) via processHCRTick() in loop().
  if (isSerialPortUsedForHCR(sourceID)) return;

  // Skip a local Maestro port while a Kyber bridge task drains it - one reader per port.
  if (maestroPortOwnedByKyberBridge(sourceID)) return;

  // Skip a port whose Maestro is mid get-query — handleMaestroGet is reading the reply
  // bytes and must not have them stolen/mis-parsed as a line command.
  if (sourceID != 0 && sourceID == maestroQueryPort) return;

  // Skip a port that applyLiveBaud is currently tearing down and re-beginning: on S3-S5 that
  // frees and reallocates the SoftwareSerial RX buffer under us.
  if (sourceID != 0 && sourceID == serialReconfigPort) return;

  if (!serial.available()) return;  // Exit if no data available

  static String serialBuffers[6];  // one for each serial port (0 = Serial, 1–5 = Serial1-5)
  static bool serialLineOverflow[6];   // this port's line passed serialLineMax; reset at its line end
  String &serialBuffer = serialBuffers[sourceID];
  while (serial.available()) {
    if (sourceID != 0 && sourceID == maestroQueryPort) break;   // a get-query claimed this port mid-drain
    char c = serial.read();
    // A NUL is never part of a command, but it is what a UART reads from a break - a line pulled low by a
    // device resetting, a cable being plugged, or a sender re-configuring its pin. Kept, it made the whole
    // next line invisible: String counts it, every c_str() consumer stops at it, so the line was broadcast
    // to every port and the mesh as an EMPTY command and the real command was lost (tracker #79).
    if (c == '\0') continue;
    if (c == '\r' || c == '\n') {  // End of command
      if (serialLineOverflow[sourceID]) {   // dropped whole: its head, run alone, would lose its ^?CHK and its tail
        serialLineOverflow[sourceID] = false;
        releaseLineBuffer(serialBuffer);
        continue;
      }
      if (!serialBuffer.isEmpty()) {
          serialBuffer.trim();  // Remove leading/trailing spaces
          // WDP-DA: a device on this port self-identifying with "@WDP1 {json}"
          // (see docs/WDP_DEVICE_ANNOUNCE.md). Capture its identity instead of
          // running it through the command parser. (sourceID 0 = USB is ignored
          // inside wdpDaHandleLine — announces come from ports 1-5.)
          if (serialBuffer.startsWith("@WDP")) {
            wdpDaHandleLine(sourceID, serialBuffer.c_str());
            releaseLineBuffer(serialBuffer);
            continue;
          }
          // MGMT commands are internal relay traffic — gate under debugMGMT, not debugEnabled
          bool _isMgmt = serialBuffer.startsWith(String(LocalFunctionIdentifier) + "MGMT");
          if ((_isMgmt && debugMGMT) || (!_isMgmt && debugEnabled)) {
              Serial.printf("Processing input from Serial%d: %s\n", sourceID, serialBuffer.c_str());
          }

          // A console or port command is local and top-level. processSerialCommandHelper says so at every enqueue
          // and to the timer engine (origin 0/0); nothing here writes lastReceivedViaESPNOW or inSequenceBody. This is
          // serialCommandTask, not loop(): it shares core 1, and a write from here could land while loop() ran a
          // mesh-received command and make it look local (WCB coverage re-scan #3).

          // Process the command
          processSerialCommandHelper(serialBuffer, sourceID);

            // Clear buffer for next command (and give a long line's heap back)
          releaseLineBuffer(serialBuffer);
      }
    } else if (serialLineOverflow[sourceID]) {
      // the rest of an over-long line: dropped up to its end
    } else if (serialBuffer.length() < serialLineMax(sourceID)) {
      if (!serialBuffer.concat(c)) {
        // The heap could not grow the line: in AP mode the largest free block (~16-17 KB) is below the 32 KB USB cap,
        // and a failed append leaves the String as it was, so every later character was lost and the head ran as the
        // whole line - a chain without the ^?CHK its tail carried, unverified (tracker #101). Dropped whole, like an
        // over-long line; the buffer goes back to the heap before anything is printed.
        const unsigned got = serialBuffer.length();
        serialLineOverflow[sourceID] = true;
        releaseLineBuffer(serialBuffer);
        Serial.printf("[SERIAL] S%d: line too long for the free heap (%u characters) - dropped\n", sourceID, got + 1);
      }
    } else {
      // A device that never sends a line end - or streams binary at the wrong baud - grew this String until the
      // allocation failed; in AP mode the whole byte heap is ~19 KB (CLAUDE.md rule 14). The whole line is dropped
      // at its end: run alone, its head would lose the ^?CHK that verifies it and cut its last token mid-value
      // (WCB coverage re-scan #23).
      serialLineOverflow[sourceID] = true;
      releaseLineBuffer(serialBuffer);
      Serial.printf("[SERIAL] S%d: line longer than %u characters - dropped\n", sourceID, serialLineMax(sourceID));
    }
  }
}

// Helper function to process serial commands
void processSerialCommandHelper(String &data, int sourceID) {
    if (debugEnabled) {
      // Serial.printf("Processing input from %s: %s\n", getSerialLabel(sourceID).c_str(), data.c_str());
    }

    if (data.length() == 0) return;
    
    if (checkForTimerStopRequest(data)) {
        seqRepeatOnStop(SeqPath{});   // a typed line is top-level: every repeat ends too (at the next service, off loop())
        stopTimerSequence();
        return;
    }

    // Handle ?C commands with checksum validation BEFORE storing
    if (data.startsWith(String(LocalFunctionIdentifier) + "C") || 
        data.startsWith(String(LocalFunctionIdentifier) + "c")) {
        
        // Look for delimiter + <funcChar>CHK. Two things this must get right, both of which
        // this verifier used to get wrong (the sibling gate in parseCommandsAndEnqueue was
        // fixed in a32e9cb and this copy was left behind):
        //   * lastIndexOf, not indexOf — the real checksum is the FINAL token, and a stored
        //     sequence value can legitimately contain an earlier "^?CHK", which truncated the
        //     command and failed verification.
        //   * match the LIVE function identifier, not a hard-coded '?' — a board on a custom
        //     funcChar never matched, so the integrity check was silently skipped and a
        //     corrupted command applied without complaint. '?' stays accepted so a factory
        //     chain (always '?') still verifies after the funcChar has been changed.
        String chkPattern = String(commandDelimiter) + String(LocalFunctionIdentifier) + "CHK";
        int chkPos = data.lastIndexOf(chkPattern);
        if (chkPos == -1) {
            chkPattern = String(commandDelimiter) + String(LocalFunctionIdentifier) + "chk";
            chkPos = data.lastIndexOf(chkPattern);
        }
        if (chkPos == -1) {
            chkPattern = String(commandDelimiter) + "?CHK";
            chkPos = data.lastIndexOf(chkPattern);
        }
        if (chkPos == -1) {
            chkPattern = String(commandDelimiter) + "?chk";
            chkPos = data.lastIndexOf(chkPattern);
        }
        
        if (chkPos != -1) {
            // Extract the command without checksum (everything before delimiter+?CHK)
            String cmdWithoutChecksum = data.substring(0, chkPos);
            // Extract the checksum token, BOUNDED at the next delimiter. Taking the whole
            // tail swept up any command that followed the checksum into the hex string, so
            // a chain with trailing content always failed verification. Matches the bound
            // the sibling gate in parseCommandsAndEnqueue uses.
            const int chkValStart = chkPos + chkPattern.length();
            int chkValEnd = data.indexOf(commandDelimiter, chkValStart);
            if (chkValEnd == -1) chkValEnd = data.length();
            String providedChecksum = data.substring(chkValStart, chkValEnd);
            providedChecksum.toUpperCase();
            providedChecksum.trim();
            // LEGACY COMPAT: <=6.0.x wrote checksums unpadded (String(crc,HEX)).
            while (providedChecksum.length() < 8) providedChecksum = "0" + providedChecksum;

            // Calculate checksum for the command WITHOUT the checksum itself
            uint32_t calculatedChecksum = calculateCRC32(cmdWithoutChecksum);
            char calculatedChecksumStr[9];  // 8 hex chars + null terminator
            sprintf(calculatedChecksumStr, "%08X", calculatedChecksum);  // Always 8 chars with leading zeros
            
            if (providedChecksum.equals(calculatedChecksumStr)) {
                Serial.println("✓ Command checksum VERIFIED");
                // Split the verified chain, do not enqueue it whole: a chain whose FIRST command
                // starts with ?C landed here instead of in the other checksum branch, and
                // enqueueCommand ran the lot as a single mangled command. Hand off to the worker
                // (NOT parseCommandsAndEnqueue, which would re-enter the checksum gate and abort a
                // payload legitimately containing an earlier checksum token).
                parseCommandsNoChecksum(cmdWithoutChecksum, sourceID, 0, 0);   // console/WebSocket: local
            } else {
                Serial.println("✗ Command checksum FAILED!");
                Serial.println("  Provided:   " + providedChecksum);
                Serial.println("  Calculated: " + String(calculatedChecksumStr));
            }
            return;
        } else {
            // No checksum — parse and enqueue normally so that chained strings
            // like "?CMDCHAR,;^?SEQ,SAVE,key,val^..." split into separate commands
            // instead of being swallowed whole by processLocalCommand. A chain with a real
            // ;T token goes to the timer engine, as it would below (?CONFIG^;S1a^;T800^;S1b).
            if (isTimerChain(data)) parseCommandGroups(data, sourceID, 0, 0);
            else                    parseCommandsAndEnqueue(data, sourceID, 0, 0);   // console/WebSocket: local
            return;
        }
    }

    // Timer-aware parsing (isTimerChain): a chain with a ;T group runs grouped. Not one that carries a value verb:
    // parseCommandGroups splits naively on the delimiter, so ?SEQ,SAVE,key,;t500,CMD^... would store the first step
    // and run the rest; parseCommandsAndEnqueue has the ?SEQ,SAVE boundary logic.
    if (isTimerChain(data)) {
        parseCommandGroups(data, sourceID, 0, 0);   // keep the source port; console/WebSocket: local
        return;
    }

    // USE parseCommandsAndEnqueue for ALL other cases. Its only callers are the serial reader and the WebSocket
    // endpoint, so the origin is local, stated rather than snapshotted: loop() restores a queued command's origin
    // into the same global, and the two tasks share core 1 (WCB coverage re-scan #3, second window).
    parseCommandsAndEnqueue(data, sourceID, 0, 0);
}


// ── Boot telemetry ──────────────────────────────────────────────────────────
// Boot-attempt counter in RTC noinit RAM: survives watchdog/software/panic
// resets (and usually the reset button), is garbage only after true power
// loss — the magic word detects that and restarts the count. After a "dark
// board" episode, this banner tells you whether the chip had been silently
// reset-looping through the app (count climbing), brown-outing (reason 15),
// or never reached app code at all (count restarts at 1).
#define BOOT_MAGIC 0xB007C0DEUL
RTC_NOINIT_ATTR static uint32_t g_bootMagic;
RTC_NOINIT_ATTR static uint32_t g_bootAttempts;

void printResetReason() {
    esp_reset_reason_t reason = esp_reset_reason();
    Serial.printf("Reset reason: %d - ", reason);
    switch (reason) {
        case ESP_RST_POWERON: Serial.println("Power-on Reset"); break;
        case ESP_RST_EXT: Serial.println("External Reset"); break;
        case ESP_RST_SW: Serial.println("Software Reset"); break;
        case ESP_RST_PANIC: Serial.println("Exception/Panic Reset"); break;
        case ESP_RST_INT_WDT: Serial.println("Interrupt Watchdog Reset"); break;
        case ESP_RST_TASK_WDT: Serial.println("Task Watchdog Reset"); break;
        case ESP_RST_WDT: Serial.println("Other Watchdog Reset"); break;
        case ESP_RST_DEEPSLEEP: Serial.println("Deep Sleep Reset"); break;
        case ESP_RST_BROWNOUT: Serial.println("Brownout Reset"); break;
        case ESP_RST_SDIO: Serial.println("SDIO Reset"); break;
        default: Serial.println("Unknown Reset"); break;
    }
    // Low-level per-core reset causes (rom/rtc.h). Key S3 codes:
    //   1 = power-on   15 = RTC-WDT brown-out   16 = RTC-WDT system reset
    //   (16 = the short-WDT bootloader's 3 s watchdog fired — auto-retry)
    Serial.printf("RTC reset codes: core0=%d core1=%d\n",
                  (int)rtc_get_reset_reason(0), (int)rtc_get_reset_reason(1));
    if (g_bootMagic != BOOT_MAGIC) {        // true power loss → fresh count
        g_bootMagic = BOOT_MAGIC;
        g_bootAttempts = 0;
    }
    g_bootAttempts++;
    Serial.printf("Boot attempts since power applied: %lu%s\n",
                  (unsigned long)g_bootAttempts,
                  g_bootAttempts > 1 ? "   <-- board retried/reset before this boot" : "");
}

// Report at boot which 2nd-stage bootloader is on the board. Reads the
// esp_bootloader_desc_t embedded in every IDF 5.2+ bootloader image — no
// flash dump needed. The CUSTOM short-watchdog bootloader (RTC WDT 9000 →
// 3000 ms, cold-boot auto-retry) is identified by its unique build
// timestamp; stock Arduino-core bootloaders carry Espressif's build date
// (e.g. "Nov 12 2025"). If the custom bootloader is ever REBUILT, add the
// new build's date_time to the table below (read it from this very banner).
void printBootloaderInfo() {
    static const char *CUSTOM_BOOT_DATES[] = {
        "Jun  8 2026 16:02:21",   // WCB_S3_custom_bootloader_16MB_wdt3s.bin  (3.2, 16MB)
        "Jun 10 2026 14:36:20",   // WCB_S3_custom_bootloader_8MB_wdt3s.bin   (3.1, 8MB)
    };
    esp_bootloader_desc_t desc;
    if (esp_ota_get_bootloader_description(NULL, &desc) == ESP_OK) {
        bool custom = false;
        for (size_t i = 0; i < sizeof(CUSTOM_BOOT_DATES) / sizeof(CUSTOM_BOOT_DATES[0]); i++) {
            if (strncmp(desc.date_time, CUSTOM_BOOT_DATES[i], sizeof(desc.date_time)) == 0) {
                custom = true;
                break;
            }
        }
        if (custom) {
            Serial.printf("Bootloader: CUSTOM short-WDT (cold-boot auto-retry) — built %s\n",
                          desc.date_time);
        } else {
            Serial.printf("Bootloader: stock (IDF %s, built %s)\n",
                          desc.idf_ver, desc.date_time);
        }
    } else {
        // Pre-IDF-5.2 bootloaders have no description block (older deployed
        // classic-ESP32 boards) — not an error, just unidentifiable.
        Serial.println("Bootloader: unknown (no description block — old image)");
    }
}

/// Task Definition for multi threading.  Act as separate loops within the main loop.
void KyberLocalTask(void *pvParameters) {
    while (true) {
        forwardMaestroDataToLocalKyber();
        forwardDataFromKyber();
        // 1 tick (~1 ms) — yield to other tasks but stay as responsive as possible.
        // The old 5 ms delay caused bytes to pile up in the RX buffer and forward
        // in bursts, which the Maestro saw as irregular timing and jitter.
        vTaskDelay(pdMS_TO_TICKS(1));
    }
}

void KyberRemoteTask(void *pvParameters) {
    while (true) {
        forwardMaestroDataToRemoteKyber();
        vTaskDelay(pdMS_TO_TICKS(1));
    }
}

void serialCommandTask(void *pvParameters) {
  vTaskDelay(pdMS_TO_TICKS(500));
    while (true) {
        processIncomingSerial(Serial, 0);

        // A port owned by the Kyber task must not be drained here too — two tasks reading one
        // UART steal bytes from each other and corrupt every frame. The skip below used to be
        // hard-coded to S1/S2, but kyberLocalPort is configurable S1-S5 (?KYBER,LOCAL,Sx): with
        // the Kyber on S3/S4/S5 both tasks polled it. S2 is the default, which is why this never
        // showed on the bench.
        const int kyberOwned = Kyber_Local ? kyberLocalPort : 0;

        // Process serial ports 3-5 only if not raw-mapped
        // (raw-mapped ports are owned by RawSerialForwardingTask — calling
        //  processIncomingSerial on them would race for bytes and corrupt binary data)
        if (!isSerialPortRawMapped(3) && kyberOwned != 3) processIncomingSerial(Serial3, 3);
        if (!isSerialPortRawMapped(4) && kyberOwned != 4) processIncomingSerial(Serial4, 4);
        if (!isSerialPortRawMapped(5) && kyberOwned != 5) processIncomingSerial(Serial5, 5);

        // Handle Serial1 and Serial2 based on mode
        if (Kyber_Local) {
            // Only the Kyber's own port belongs to the Kyber task. KyberLocalTask reads exactly
            // kyberLocalPort plus the local Maestro ports (forwardDataFromKyber /
            // forwardMaestroDataToLocalKyber), and processIncomingSerial already drops a Maestro
            // port a bridge task drains (maestroPortOwnedByKyberBridge). Skipping S1 AND S2 here
            // regardless left the other hardware port with no reader at all: Kyber on S1 made S2 a
            // dead command port, and Kyber on S2 with the Maestro elsewhere did the same to S1
            // (tracker #14, HIL kyber.local_port_s1_frees_s2). Before the reboot that starts
            // KyberLocalTask, kyberOwned still keeps the parser off the Kyber port (the deaf window).
            if (kyberOwned != 1 && !isSerialPortRawMapped(1)) processIncomingSerial(Serial1, 1);
            if (kyberOwned != 2 && !isSerialPortRawMapped(2)) processIncomingSerial(Serial2, 2);
        } else if (Maestro_Remote) {
            // Process Serial2 only if not raw-mapped
            if (!isSerialPortRawMapped(2)) {
                processIncomingSerial(Serial2, 2);
            }
        } else {
            // Normal mode - process if not raw-mapped
            if (!isSerialPortRawMapped(1)) {
                processIncomingSerial(Serial1, 1);
            }
            if (!isSerialPortRawMapped(2)) {
                processIncomingSerial(Serial2, 2);
            }
        }

        vTaskDelay(pdMS_TO_TICKS(5));
    }
}

void PWMTask(void *pvParameters) {
    while (true) {
        processPWMPassthrough();
        vTaskDelay(pdMS_TO_TICKS(5)); // Process every 5ms for ~200Hz update rate
    }
}

void RawSerialForwardingTask(void *pvParameters) {
    static uint8_t buffer[64];
    
    while (true) {
        bool hadData = false;
        
        // Process each active raw serial mapping
        for (int i = 0; i < MAX_SERIAL_MONITOR_MAPPINGS; i++) {
            if (!serialMonitorMappings[i].active || !serialMonitorMappings[i].rawMode) {
                continue;
            }
            
            int inputPort = serialMonitorMappings[i].inputPort;

            // Skip a port applyLiveBaud is tearing down: on S3-S5 that frees and reallocates the
            // SoftwareSerial RX buffer, and reading it here would touch freed memory.
            if (inputPort == serialReconfigPort) continue;

            // If this board has a local Kyber, skip that specific port — KyberLocalTask
            // owns it.  Reading here would steal bytes from the Kyber forwarding path
            // and double-send them.  Note: do NOT use blockBroadcastFrom for this check;
            // addSerialMonitorMapping sets that flag for every mapped port, so using it
            // would silently skip all serial mappings.
            if (Kyber_Local && kyberLocalPort > 0 && inputPort == kyberLocalPort) continue;
            if (inputPort == maestroQueryPort) continue;   // a Maestro get-query owns this port's reply bytes

            Stream &inputSerial = getSerialStream(inputPort);

            // Read raw bytes if available - use read() not readBytes()
            if (inputSerial.available() > 0) {
                int len = 0;
                // Read all available bytes (up to buffer size). Re-test the query gate each
                // byte: a get-query can start under us mid-drain (same-core time-slice).
                while (inputSerial.available() > 0 && len < sizeof(buffer)) {
                    if (inputPort == maestroQueryPort) break;
                    buffer[len++] = inputSerial.read();
                }
                
                if (len > 0) {
                    hadData = true;
                    
                    // Forward to each output
                    for (int j = 0; j < serialMonitorMappings[i].outputCount; j++) {
                        auto &output = serialMonitorMappings[i].outputs[j];
                        
                        if (output.wcbNumber == 0 || output.wcbNumber == WCB_Number) {
                          // Local output (either explicitly local or targeting self)
                          Stream &outputSerial = getSerialStream(output.serialPort);
                          outputSerial.write(buffer, len);
                          // No flush() — write() queues; the UART drains async.
                          // Avoids blocking this forwarding task per chunk.

                          if (debugEnabled && output.wcbNumber == WCB_Number) {
                              Serial.printf("Mapping target W%dS%d is local - forwarding directly\n",
                                          output.wcbNumber, output.serialPort);
                          }
                          if (debugRawSerial) {
                              Serial.printf("[RAW] S%d → S%d (local)  %d byte%s: ",
                                          inputPort, output.serialPort, len, len == 1 ? "" : "s");
                              for (int b = 0; b < len; b++) {
                                  if (buffer[b] < 0x10) Serial.print("0");
                                  Serial.print(buffer[b], HEX);
                                  if (b < len - 1) Serial.print(" ");
                              }
                              Serial.println();
                          }
                      } else {
                          // Remote output via ESP-NOW
                          sendESPNowRawSerial(buffer, len, output.wcbNumber, output.serialPort);
                          if (debugRawSerial) {
                              Serial.printf("[RAW] S%d → W%dS%d (relay)  %d byte%s: ",
                                          inputPort, output.wcbNumber, output.serialPort, len, len == 1 ? "" : "s");
                              for (int b = 0; b < len; b++) {
                                  if (buffer[b] < 0x10) Serial.print("0");
                                  Serial.print(buffer[b], HEX);
                                  if (b < len - 1) Serial.print(" ");
                              }
                              Serial.println();
                          }
                      }
                    }
                }
            }
        }
        
        // Only delay if we didn't process any data
        if (!hadData) {
            vTaskDelay(pdMS_TO_TICKS(1));  // 1ms when idle
        }
        // No delay if we processed data - loop immediately
    }
}

void initStatusLEDWithRetry(int maxRetries, int delayBetweenMs) {  int attempt = 0;
  bool initialized = false;

  while (attempt < maxRetries && !initialized) {
    if (debugEnabled) Serial.printf("Attempting NeoPixel init (try %d)...\n", attempt + 1);

    // Feed watchdog to prevent timeout
    // esp_task_wdt_reset();
    
    // Prep the pin
    pinMode(STATUS_LED_PIN, OUTPUT);
    digitalWrite(STATUS_LED_PIN, LOW);
    delay(50);  // Reduced from 750ms
    
    // Try to init. Free any previous instance first: ?LED,PIN re-runs this, and assigning over
    // the old pointer leaked it (~50 bytes plus its RMT/pixel buffer) every time.
    if (statusLED != nullptr) {
      delete statusLED;
      statusLED = nullptr;
    }
    statusLED = new Adafruit_NeoPixel(STATUS_LED_COUNT, STATUS_LED_PIN, NEO_GRB + NEO_KHZ800);
    delay(50);  // Reduced from 750ms
    statusLED->begin();

    // Try setting a test color
    statusLED->setPixelColor(0, statusLED->Color(5, 0, 0));
    statusLED->show();
    delay(100);  // Reduced from 750ms

    // Check if the LED actually changed
    if (statusLED->getPixelColor(0) != 0) {
      initialized = true;
      if (debugEnabled) Serial.printf("✅ NeoPixel initialized on attempt %d\n", attempt + 1);
    } else {
      delete statusLED;
      statusLED = nullptr;
      delay(delayBetweenMs);
    }

    attempt++;
  }

  if (!initialized) {
    Serial.println("⚠️ Failed to initialize NeoPixel after retries - continuing without LED");
    statusLED = nullptr;  // Ensure it's explicitly null
  }
}
// ============================= Setup & Loop =============================

// ── Cold-boot auto-recovery (boot guard) ───────────────────────────────────
// On a cold / marginal power-up the board can stall somewhere in setup() — the
// RMT/NeoPixel init, the boot delays, or the WiFi/ESP-NOW bring-up current
// spike on a still-cold rail — and sit dark until someone presses the reset
// button. The IDF bootloader's own watchdog is disabled right BEFORE setup()
// runs, so a hang in here has nothing watching it: the board just stays dark.
//
// This one-shot esp_timer fires if setup() hasn't completed within
// BOOT_GUARD_TIMEOUT_MS and forces a restart, so the board AUTO-RETRIES the
// cold boot (re-trying until the rail/oscillator is stable enough to come all
// the way up) instead of needing a human to press reset. The callback runs in
// the esp_timer task — independent of the loop task that runs setup() — so a
// hung setup() can't stop it from firing. It is cancelled at the end of a
// successful setup(), so a healthy board never trips it.
//
// 10 s is comfortably longer than a normal boot (~3-4 s, even with the LED
// retry loop) so it never false-triggers. Lower it for snappier cold recovery
// ONLY after bench-confirming your worst-case normal boot time.
#define BOOT_GUARD_TIMEOUT_MS 10000
static esp_timer_handle_t _bootGuardTimer = nullptr;
static void _bootGuardFired(void*) { ESP.restart(); }

static void bootGuardArm() {
  esp_timer_create_args_t args = {};
  args.callback        = &_bootGuardFired;
  args.arg             = nullptr;
  args.dispatch_method = ESP_TIMER_TASK;
  args.name            = "bootguard";
  if (esp_timer_create(&args, &_bootGuardTimer) == ESP_OK) {
    esp_timer_start_once(_bootGuardTimer, (uint64_t)BOOT_GUARD_TIMEOUT_MS * 1000ULL);
  }
}

static void bootGuardDisarm() {
  if (_bootGuardTimer) {
    esp_timer_stop(_bootGuardTimer);
    esp_timer_delete(_bootGuardTimer);
    _bootGuardTimer = nullptr;
  }
}

// Enable the controller (special) peer at `id`: persist it AND register the
// ESP-NOW peer LIVE, so it takes effect immediately without a reboot. Shared by
// the ?CONTROLLER,ON command and by WDP auto-config (hearing a NaviCore/Sabé
// announce). Idempotent — safe to call repeatedly.
void enableControllerPeer(uint8_t id) {
  if (id < 1 || id > MAX_WCB_COUNT) return;
  // Switching to a DIFFERENT controller id: drop the peer we previously
  // live-registered for the OLD out-of-band id so the ESP-NOW peer table (cap
  // 20) doesn't leak stale entries. Only out-of-band peers (> quantity) are
  // removed — in-band 1..quantity peers are shared and registered at boot, and
  // must never be deleted here. Done BEFORE saveSpecialPeerIDToPreferences
  // overwrites WCB_SPECIAL_PEER_ID.
  if (specialPeerEnabled && WCB_SPECIAL_PEER_ID != id &&
      WCB_SPECIAL_PEER_ID > Default_WCB_Quantity && WCB_SPECIAL_PEER_ID != WCB_Number &&
      esp_now_is_peer_exist(WCBMacAddresses[WCB_SPECIAL_PEER_ID - 1])) {
    esp_now_del_peer(WCBMacAddresses[WCB_SPECIAL_PEER_ID - 1]);
  }
  if (WCB_SPECIAL_PEER_ID != id) saveSpecialPeerIDToPreferences(id);   // sets var + persists
  if (!specialPeerEnabled)       saveSpecialPeerPreferences(true);     // sets var + persists
  // Register the out-of-band peer live (in-band 1..quantity peers are already
  // registered at boot). Guarded so we never add ourselves or double-add.
  if (id != WCB_Number && id > Default_WCB_Quantity &&
      !esp_now_is_peer_exist(WCBMacAddresses[id - 1])) {
    esp_now_peer_info_t sp = {};
    memcpy(sp.peer_addr, WCBMacAddresses[id - 1], 6);
    sp.channel = 0;
    sp.encrypt = false;
    if (esp_now_add_peer(&sp) == ESP_OK)
      Serial.printf("Controller peer WCB%d registered (live).\n", id);
  }

  // Mutual exclusion with the learned-peer set: an id that is the controller is
  // the SPECIAL peer, never ALSO a learned peer. If it had been auto-joined as a
  // learned client earlier (e.g. while the controller was disabled), drop that
  // learned bit so we don't dual-track it for online/ACK. It re-joins as a
  // learned client automatically if the controller is later turned off.
  if (id >= 1 && id <= MAX_WCB_COUNT && wcbPeerLearned[id - 1]) {
    wcbPeerLearned[id - 1] = false;
    learnedPeersDirty      = true;
    learnedPeersFlushMs    = millis() + LEARNED_FLUSH_DEBOUNCE_MS;   // schedule the debounced NVS flush
    rebuildActivePeers();
  }
}

// Recompute wcbPeerActive[] = {WCBQ floor 1..Default_WCB_Quantity} ∪ {learned},
// minus self. Pure bookkeeping — ESP-NOW (de)registration is done by
// addActivePeer / removeActivePeer. Call after WCBQ or the learned set changes.
void rebuildActivePeers() {
  for (int i = 0; i < MAX_WCB_COUNT; i++) {
    bool floorMember = (i < Default_WCB_Quantity);
    wcbPeerActive[i] = (floorMember || wcbPeerLearned[i] || wcbPeerTemporary[i]) && (i + 1 != WCB_Number);
  }
}

// Is board `id` reachable for routing RIGHT NOW: a registered active member AND
// currently ETM-online (heartbeat within the offline window). Used by
// wdpCapOwner() so a capability trigger (;H/;A/...) is never routed to a peer
// that has gone dark — WDP presence alone (much longer TTL) is not enough.
bool wcbPeerOnline(uint8_t id) {
  if (id < 1 || id > MAX_WCB_COUNT) return false;
  // The controller / special peer is never in wcbPeerActive[] — addActivePeer rejects
  // it because it doesn't consume a WCB slot — yet it IS a registered unicast target
  // that heartbeats like any board. Count it as a member here, the same exception
  // etmAddToPendingTable, the presence refresh and removeActivePeer already make.
  // Without it a live, heartbeating controller reads as permanently unreachable, so a
  // capability pinned to it (?HCR,REMOTE,W20) is judged "genuinely dead" on every
  // trigger and re-elected away. The online gate below still decides reachability, so
  // one that has actually gone dark still fails over to election as intended.
  bool isSpecial = (specialPeerEnabled && id == WCB_SPECIAL_PEER_ID);
  return (wcbPeerActive[id - 1] || isSpecial) && boardTable[id - 1].online;
}

// Have we EVER received a packet from board `id` this session (heartbeat/advert/ACK…)?
// lastSeenMs is 0 until the first packet and is never reset (the offline sweep clears
// `online` but keeps the timestamp), so nonzero == "seen at least once". Lets routing
// tell a genuinely-offline host (seen, then dark) from one merely not-yet-reheard after
// a reboot — so an operator's capability pin is honored across the boot window.
bool wcbPeerEverSeen(uint8_t id) {
  if (id < 1 || id > MAX_WCB_COUNT) return false;
  return boardTable[id - 1].lastSeenMs != 0;
}

// Count of active member peers — for status and the Wizard live-peer readout.
int activePeerCount() {
  int n = 0;
  for (int i = 0; i < MAX_WCB_COUNT; i++) if (wcbPeerActive[i]) n++;
  return n;
}

// ── Live peer add/remove (generalizes the controller-peer path to N slots) ───
// Register board `id` as an ESP-NOW peer immediately (no reboot) and mark it an
// active member. `learned` = discovered via WDP auto-join (vs a WCBQ floor
// member). Transactional: membership is only set once the ESP-NOW peer actually
// exists, so a failed add (e.g. the 20-peer cap) never leaves a tracked-but-
// unreachable ghost. Returns true if the board is an active registered peer.
bool addActivePeer(uint8_t id, bool learned) {
  if (id < 1 || id > MAX_WCB_COUNT) return false;
  if (id == WCB_Number) return false;                 // never a peer to ourselves
  if (specialPeerEnabled && id == WCB_SPECIAL_PEER_ID) return false;  // controller is not a regular mesh peer
  int idx = id - 1;

  if (!esp_now_is_peer_exist(WCBMacAddresses[idx])) {
    esp_now_peer_info_t p = {};
    memcpy(p.peer_addr, WCBMacAddresses[idx], 6);
    p.channel = 0;
    p.encrypt = false;
    if (esp_now_add_peer(&p) != ESP_OK) {
      Serial.printf("[PEER] Could not add WCB%d (ESP-NOW peer table full? cap 20)\n", id);
      return false;                                   // transactional: don't mark active
    }
    Serial.printf("[PEER] WCB%d registered (live%s).\n", id, learned ? ", learned" : "");
  }

  // Only ids ABOVE the WCBQ floor carry the "learned" (persisted) bit. A floor
  // board is already a member by configuration, so it must never acquire the
  // learned bit — otherwise a FORGET/CLEAR/reload path would treat it as a
  // departed peer and tear down its live presence + ACK tracking.
  if (learned && id > Default_WCB_Quantity) {
    wcbPeerLearned[idx] = true;
    learnedPeersDirty   = true;                            // persist membership (debounced)
    learnedPeersFlushMs = millis() + LEARNED_FLUSH_DEBOUNCE_MS;
  }
  rebuildActivePeers();
  return wcbPeerActive[idx];
}

// Register board `id` as a TEMPORARY peer: live ESP-NOW registration so
// the mesh can reach it, but NOT persisted (never sets wcbPeerLearned / touches NVS)
// and subject to silence-eviction (see the reaper in processETMHeartbeats). If the id
// was a persisted learned peer, it is DOWNGRADED (learned bit cleared + re-saved) so a
// device that flips to advertising "temporary" stops being permanent. Transactional
// like addActivePeer. Only meaningful ABOVE the WCBQ floor — a floor id is already a
// permanent member by config. Returns true if it's now an active peer.
bool addTemporaryPeer(uint8_t id) {
  if (id < 1 || id > MAX_WCB_COUNT) return false;
  if (id == WCB_Number) return false;
  if (specialPeerEnabled && id == WCB_SPECIAL_PEER_ID) return false;  // controller path owns it
  int idx = id - 1;
  if (id <= Default_WCB_Quantity) return false;   // floor member — already permanent; flag is moot

  if (!esp_now_is_peer_exist(WCBMacAddresses[idx])) {
    esp_now_peer_info_t p = {};
    memcpy(p.peer_addr, WCBMacAddresses[idx], 6);
    p.channel = 0;
    p.encrypt = false;
    if (esp_now_add_peer(&p) != ESP_OK) {
      Serial.printf("[PEER] Could not add temporary WCB%d (ESP-NOW peer table full? cap 20)\n", id);
      return false;                                 // transactional: don't mark active
    }
    Serial.printf("[PEER] WCB%d registered (live, TEMPORARY).\n", id);
  }

  // Downgrade a previously-permanent peer that now advertises temporary.
  if (wcbPeerLearned[idx]) {
    wcbPeerLearned[idx] = false;
    learnedPeersDirty   = true;                             // persist the removal (debounced)
    learnedPeersFlushMs = millis() + LEARNED_FLUSH_DEBOUNCE_MS;
  }
  wcbPeerTemporary[idx] = true;
  // Stamp lastSeenMs at adoption so the TTL reaper (processETMHeartbeats) treats this peer
  // correctly: without it, a peer adopted with no subsequent packet keeps lastSeenMs==0 and
  // the reaper's "==0" guard skips it forever (leaked slot), and a RE-adopted peer would carry
  // its stale pre-eviction timestamp and get evicted again within one loop tick (adopt/evict
  // flap). NOT online=true — a temporary peer must outlive the shorter ETM offline threshold.
  boardStampSeen(idx);
  rebuildActivePeers();
  return wcbPeerActive[idx];
}

// Remove board `id` from membership. Only unregisters the ESP-NOW peer when the
// board is OUT-OF-BAND (not a 1..Default_WCB_Quantity floor member, not the
// special peer) — shared in-band peers registered at boot must never be deleted
// (same rule as enableControllerPeer). Clears in-flight ACK expectations so a
// removed peer can't wedge a pending broadcast.
void removeActivePeer(uint8_t id) {
  if (id < 1 || id > MAX_WCB_COUNT) return;
  if (id == WCB_Number) return;
  int idx = id - 1;

  wcbPeerLearned[idx]      = false;
  wcbPeerTemporary[idx]    = false;
  wcbPeerAdvertCount[idx]  = 0;
  wcbPeerReciprocated[idx] = false;
  learnedPeersDirty        = true;                          // persist membership (debounced)
  learnedPeersFlushMs      = millis() + LEARNED_FLUSH_DEBOUNCE_MS;
  rebuildActivePeers();

  bool stillFloor = (idx < Default_WCB_Quantity);
  bool isSpecial  = (specialPeerEnabled && id == WCB_SPECIAL_PEER_ID);
  if (!stillFloor && !isSpecial && esp_now_is_peer_exist(WCBMacAddresses[idx])) {
    esp_now_del_peer(WCBMacAddresses[idx]);
    Serial.printf("[PEER] WCB%d unregistered.\n", id);
  }
  // Only tear down presence + in-flight ACK expectations for a board ACTUALLY
  // leaving membership. rebuildActivePeers() above already restored a floor
  // member's active flag, so a still-active (floor or special) peer is left
  // undisturbed — otherwise we'd falsely mark a live peer offline and mis-tally
  // its pending broadcast ACKs as failures.
  if (!wcbPeerActive[idx] && !isSpecial) {
    boardMarkOffline(idx);
    etmClearPeerFromPending(idx);   // drop any ACK expectations referencing it
  }
}

// Reconcile the ESP-NOW peer table with current membership: register any active
// member (or the special peer) that isn't registered yet, and unregister any
// out-of-band entry that is no longer a member. Idempotent. Lets a live WCBQ
// change (the membership floor) take effect without a reboot. Never touches the
// broadcast peer (a different MAC not in WCBMacAddresses[]).
void syncActivePeerRegistrations() {
  for (int i = 0; i < MAX_WCB_COUNT; i++) {
    if (i + 1 == WCB_Number) continue;
    bool isSpecial  = (specialPeerEnabled && (i + 1) == WCB_SPECIAL_PEER_ID);
    bool shouldHave = wcbPeerActive[i] || isSpecial;
    bool have       = esp_now_is_peer_exist(WCBMacAddresses[i]);
    if (shouldHave && !have) {
      esp_now_peer_info_t p = {};
      memcpy(p.peer_addr, WCBMacAddresses[i], 6);
      p.channel = 0;
      p.encrypt = false;
      esp_now_add_peer(&p);
    } else if (!shouldHave && have) {
      esp_now_del_peer(WCBMacAddresses[i]);
      boardMarkOffline(i);
    }
  }
}

// ── Learned-peer persistence ─────────────────────────────────────────────────
// Persist only MEMBERSHIP (which ids are learned) as a 20-bit mask — identity
// (alias/caps) re-learns from adverts, and MACs are always derived, so there is
// nothing else to store. Fingerprinted with the MAC octets, so a board booted
// under other octets (another mesh group) never registers the table's peers
// there - and keeps the table for when it is back on its own group
// (loadLearnedPeers). An empty membership is not written over a table saved
// under other octets: a board that has learned nothing on the group it is
// visiting keeps its home group's table. ?WDP,CLEAR clears it outright.
void saveLearnedPeers() {
  if (learnedPeersFrozen) return;
  uint32_t mask = 0;
  for (int i = 0; i < MAX_WCB_COUNT; i++)
    if (wcbPeerLearned[i]) mask |= (1UL << i);
  preferences.begin("learned_peers", false);
  if (mask == 0 && preferences.getUChar("ver", 0) == 1 &&
      (preferences.getUChar("o2", 0) != umac_oct2 || preferences.getUChar("o3", 0) != umac_oct3)) {
    preferences.end();                                 // another group's table, nothing learned here: keep it
    return;
  }
  preferences.putUChar("ver", 1);
  preferences.putUChar("o2", umac_oct2);
  preferences.putUChar("o3", umac_oct3);
  preferences.putUInt("mask", mask);
  preferences.end();
}

// Restore the learned membership at boot. Each learned peer is registered LIVE
// and is a permanent member from that moment — online/offline is tracked by its
// heartbeats, but membership never self-evicts (only ?WDP,FORGET / ?WDP,CLEAR
// remove). A blob captured under different MAC octets (a mesh-group change) is
// not loaded but KEPT: back on those octets, the next boot restores it, so one
// boot on another group - a defaults boot, a config tried and put back - does
// not lose the fleet, powered-off members included (2027-01-01: W1 re-learned
// WCB3 in 57 s after such a round trip, and the Uppity Spinner not in 130 s).
// An unknown schema version is ignored.
void loadLearnedPeers() {
  preferences.begin("learned_peers", true);
  uint8_t  ver  = preferences.getUChar("ver", 0);
  uint8_t  o2   = preferences.getUChar("o2", 0);
  uint8_t  o3   = preferences.getUChar("o3", 0);
  uint32_t mask = preferences.getUInt("mask", 0);
  preferences.end();

  if (ver != 1) return;                               // no/older blob → nothing to restore
  if (o2 != umac_oct2 || o3 != umac_oct3) {           // saved under a different mesh group: keep it for then
    Serial.printf("[PEER] learned-peer table saved under other MAC octets (%02X:%02X) — kept, not loaded\n", o2, o3);
    return;
  }

  int restored = 0;
  for (int i = 0; i < MAX_WCB_COUNT; i++) {
    if (!(mask & (1UL << i))) continue;
    uint8_t id = i + 1;
    if (id == WCB_Number) continue;
    if (specialPeerEnabled && id == WCB_SPECIAL_PEER_ID) continue;
    if (addActivePeer(id, true)) restored++;
  }
  learnedPeersDirty = false;                           // reloaded set already matches NVS
  if (restored > 0)
    Serial.printf("[PEER] restored %d learned peer(s) from NVS\n", restored);
}

// Called every loop(): flush debounced learned-membership changes to NVS.
void drainLearnedPeerMaintenance() {
  if (learnedPeersDirty && (long)(millis() - learnedPeersFlushMs) >= 0) {
    saveLearnedPeers();
    learnedPeersDirty = false;
  }
}

// Drop ALL learned + temporary peers (keeps the WCBQ floor). Backs ?WDP,CLEAR. Persists, and a table kept from
// another group (loadLearnedPeers) goes with it: CLEAR is a fresh start everywhere.
void clearAllLearnedPeers() {
  int n = 0;
  for (int i = 0; i < MAX_WCB_COUNT; i++)
    if (wcbPeerLearned[i] || wcbPeerTemporary[i]) { removeActivePeer(i + 1); n++; }
  if (!learnedPeersFrozen) { preferences.begin("learned_peers", false); preferences.clear(); preferences.end(); }
  saveLearnedPeers();
  learnedPeersDirty = false;
  if (n > 0) Serial.printf("[PEER] dropped %d learned peer(s)\n", n);
}

// Install the UART0 (USB/S0) driver from a task pinned to CORE 0, so its RX interrupt is
// allocated there (uart_driver_install passes intr_alloc_flags 0 = the calling core,
// esp32-hal-uart.c). setup() runs on core 1, and core 1 is where every protected soft-serial
// write masks interrupts, one byte at a time (applySoftSerialIntTx, CLAUDE.md rule 13). With the
// UART0 ISR held off there while a line streams in, the classic ESP32 RX FIFO count - which the
// IDF itself calls "not credible" and rebuilds from the read/write pointers (uart_ll.h,
// uart_ll_get_rxfifo_len) - can resolve wrong, and the driver reads stale FIFO slots: bytes of an
// EARLIER line at the same FIFO offset. Measured on the HIL bench (tracker #57): a ';S4,...'
// typed while W1 bit-banged a mesh raw block to protected S3 arrived as '7S4,...' / '784,...'
// and was broadcast as text to every port, in about half of all runs; with S3 unprotected, 0 of 6.
// updateBaudRate() (the OTA baud switch) only reprograms the divisor, so the ISR stays on core 0.
static void beginUsbSerialOnCore0(unsigned long baud) {
  struct Req { unsigned long baud; SemaphoreHandle_t done; };
  Req req = { baud, xSemaphoreCreateBinary() };
  if (!req.done ||
      xTaskCreatePinnedToCore([](void *p) {
          Req *r = (Req *)p;
          Serial.begin(r->baud);
          xSemaphoreGive(r->done);
          vTaskDelete(NULL);
        }, "usbSerialBegin", 4096, &req, 5, NULL, 0) != pdPASS) {
    Serial.begin(baud);   // could not make the task: begin here, on core 1, as before
  } else {
    xSemaphoreTake(req.done, portMAX_DELAY);
  }
  if (req.done) vSemaphoreDelete(req.done);
}

// A CPU-only reset - ESP.restart() from ?reboot, an OTA, a config push's deferred restart, or a
// panic (SW_CPU_RESET / *_PANIC) - leaves the GPIO peripheral as it was, including each pin's
// interrupt TYPE and ENABLE bits. S3-S5 soft RX and ESP32 PWM input arm LEVEL interrupts (#78). A
// restart that catches one armed leaves it armed at boot with no handler behind it: once
// gpio_install_isr_service() routes the GPIO interrupt, the IDF dispatcher finds no callback, nothing
// flips the level, the status re-asserts at once, and the interrupt watchdog panics - a CPU reset
// again, so the board boot-loops until the wire changes level. Arduino's pinMode would re-arm it on
// its own: __pinMode copies the pin's current int_type into gpio_config (esp32-hal-gpio.c), which
// then enables it. That exact loop hit wcb_probe 6 on the HIL bench (#78). Nothing has attached a
// GPIO interrupt when this runs, so any pin with a type or enable set is stale by definition; it
// clears every valid pin rather than this revision's RX pins, because the pin map is not loaded yet
// and a ?HW change moves them. Must run BEFORE gpio_install_isr_service and before any pinMode.
// Returns a mask of the pins it cleared (printed once Serial has settled).
static uint64_t clearStaleGpioInterrupts() {
  uint64_t cleared = 0;
  for (int pin = 0; pin < SOC_GPIO_PIN_COUNT; pin++) {
    if (!GPIO_IS_VALID_GPIO(pin)) continue;
    if (GPIO.pin[pin].int_type == 0 && GPIO.pin[pin].int_ena == 0) continue;
    gpio_intr_disable((gpio_num_t)pin);
    gpio_set_intr_type((gpio_num_t)pin, GPIO_INTR_DISABLE);
    cleared |= (1ULL << pin);
  }
  return cleared;
}

void setup() {
  // The sequence-lineage owner (seqOnLoopTask): enqueueCommand stamps a lineage only on this task, so capture it
  // before anything can enqueue. One handle read - the boot guard below still covers all of setup() that matters.
  seqLoopTask = xTaskGetCurrentTaskHandle();

  // Arm the boot guard FIRST so it covers the entire setup() (including the
  // USB-stabilize and RMT delays below). Disarmed at the very end of setup().
  bootGuardArm();


  // Enlarge the UART0 RX ring buffer (default 256 B) BEFORE Serial.begin().
  // Config pushes from the web tool arrive as a rapid burst of commands; each
  // setting that hits NVS blocks loop() for tens of ms during the flash commit.
  // With only 256 B of buffer, a burst can overflow while loop() is stalled and
  // silently drop a command.
  //
  // 2 KB was NOT enough for a relayed OTA. That path sends a window of 8 lines
  // of ~284 B (192 firmware bytes -> 256 base64 chars plus the header) = 2272 B,
  // which exceeds a 2 KB ring even if loop() drained nothing at all — and during
  // BEGIN the target is erasing ~1.2 MB, so loop() here is not draining promptly.
  // The result was a mid-line byte run dropped from a ?OTA,DATA payload, which
  // corrupts silently rather than failing (see serialRxOverflows above).
  // 8 KB holds ~28 such lines (~3.5 windows). One-time allocation, and it only
  // affects Serial (UART0 / the USB programming port), not device ports 1-5.
  Serial.setRxBufferSize(8192);
  beginUsbSerialOnCore0(115200);   // RX ISR on core 0 - see the helper above (tracker #57)
  // Soft-serial RX (S3-S5) decodes bits from the TIME each edge's GPIO interrupt starts, so a
  // late edge is a wrong bit. Arduino installs the GPIO ISR service at level 1, the same level as
  // the UART and RMT interrupts, so an S1/S2 UART or RMT interrupt in progress held an edge back:
  // 19200 in measured 18-19 of 20 lines exact. Installed here first at level 3, edges pre-empt
  // those; Arduino's attachInterrupt accepts an already-installed service (esp32-hal-gpio.c).
  // Runs on core 1, like the soft ports themselves - keep it before any attachInterrupt / Serial3.begin.
  // NOT ESP_INTR_FLAG_IRAM: that keeps the service live while the flash cache is off (every NVS
  // write), and every attachInterrupt handler is reached through Arduino's __onPinInterrupt, which
  // is in FLASH (esp32-hal-gpio.c:194, no IRAM_ATTR unless CONFIG_ARDUINO_ISR_IRAM; the map puts it
  // at 0x401a....). rxBitISR and pwmISR* being IRAM does not help - an S3-S5 RX or PWM-input edge
  // during an NVS write would panic ("Cache disabled but cached memory region accessed"), and a PWM
  // input pulses every 20 ms. Without the flag, edges wait out the write, as before this service.
  // Disarm any level interrupt a CPU-only restart left behind FIRST - see clearStaleGpioInterrupts.
  const uint64_t staleGpioIrqs = clearStaleGpioInterrupts();
  gpio_install_isr_service(ESP_INTR_FLAG_LEVEL3);
  // Arduino's first attachInterrupt tries to install the service again, gets INVALID_STATE (which it
  // accepts) and the IDF logs it as an ERROR on every boot. Mute the gpio tag until setup() ends.
  const esp_log_level_t gpioLogLevel = esp_log_level_get("gpio");
  esp_log_level_set("gpio", ESP_LOG_NONE);
  // Count RX overflows instead of losing them silently. Runs on the UART event
  // task, so it does NOTHING but increment — no Serial output, no allocation.
  Serial.onReceiveError([](hardwareSerial_error_t e) {
    if (e == UART_BUFFER_FULL_ERROR || e == UART_FIFO_OVF_ERROR) { serialRxOverflows++; serialRxOverflowLastMs = millis(); }
  });
  delay(1000);  // allow USB to stabilize
  while (Serial.available()) Serial.read();  // 🔥 flush startup junk
  if (staleGpioIrqs) {
    Serial.print("[BOOT] Cleared a stale GPIO interrupt left armed by the restart on GPIO");
    for (int pin = 0; pin < 64; pin++) if (staleGpioIrqs & (1ULL << pin)) Serial.printf(" %d", pin);
    Serial.println();
  }

  // Create the RC-Controller JSON relay queue before ESP-NOW starts so the
  // first incoming broadcast can be safely enqueued.  See enqueueRcJsonRelay
  // / drainRcJsonRelay comments for the cross-core Serial-output rationale.
  rcJsonRelayQueue = xQueueCreate(RC_JSON_QUEUE_SLOTS, sizeof(RcJsonRelaySlot));

  // Mgmt request queue — CONFIG/STATS/ETM_REQ responses (blocking frag loops +
  // NVS) are deferred out of the ESP-NOW callback into loop(); see drainMgmtReqs.
  mgmtReqQueue = xQueueCreate(8, sizeof(MgmtReqSlot));

  // Pending-timer-chain queue — keeps parseCommandGroups() off the WiFi
  // task (it mutates a std::vector loop() iterates). See queue's declaration
  // comment for the cross-thread rationale.
  pendingTimerChainQueue = xQueueCreate(TIMER_CHAIN_QUEUE_SLOTS, sizeof(PendingTimerChainSlot));

  // Mesh bytes for protected soft ports: written by loop(), never the WiFi task (meshSerialWrite).
  meshSerialOutQueue = xQueueCreate(MESH_SERIAL_OUT_SLOTS, sizeof(MeshSerialOutSlot));

  // WCB_Number FIRST: it is one NVS read with no side effects, and the loads below read it. initPWM() drops a saved
  // output's W<n> when n is this board (WCB_PWM.cpp) and wdpBegin() phases the adverts by it. Loaded after them, it
  // still held its default of 1, so on every board but WCB1 a saved output to W1 came back as a LOCAL port - pulses
  // left this board's own pin - and every board advertised in WCB1's slot (WCB coverage re-scan #1, #16).
  loadWCBNumberFromPreferences();
  loadHWversion();
  loadStatusLEDPin();     // Override default LED pin if saved in NVS
  loadMaestroSettings();  // Load Maestro configurations from NVS
  loadMP3Settings();      // Load MP3 Trigger configuration from NVS
  loadDFPSettings();      // Load DFPlayer Mini configuration from NVS
  loadHCRSettings();      // Load HCR configuration from NVS
  loadWLEDSettings();     // Load WLED serial-control configuration from NVS
  loadVariables();        // Build the user-variable RAM mirror from NVS
  beginHCR();             // Bind HCRVocalizer to its port (port opened by normal serial init)
  beginWLED();            // Bind the WLED write stream to its port (opened by normal serial init)
  wdpPktQueue = xQueueCreate(8, sizeof(WdpPktSlot));  // received WDP adverts, decoded in loop()
  wdpBegin();             // WDP discovery: load on/off flag, clear neighbor table, arm advert cadence
  loadKyberSettings();
  initPWM();              // Drive PWM output pins LOW ASAP to prevent servo glitch during boot delays
  loadKyberTargets();
  printResetReason();      // Show the exact cause of reset
  printBootloaderInfo();   // CUSTOM short-WDT bootloader vs stock
  // Repair any legacy remote-to-self Maestro slot (WCB_Number was loaded first, above).
  normalizeMaestroSelfSlots();
  loadWCBAlias();
  loadWCBQuantitiesFromPreferences();
  loadMeshChannelFromPreferences();   // must precede WiFi init below (esp_wifi_set_channel)
  chanSyncLoadSettings();             // ...and the region it is checked against there (chanSyncApplyRegionAtBoot)
  loadWifiSettings();                 // ditto — wcbWifiStart() hosts/joins on meshChannel
  loadSpecialPeerPreferences();
  loadSpecialPeerIDFromPreferences();
  loadMACPreferences();

  // Initialize the NeoPixel status LED
  if (wcb_hw_version == 0){
    Serial.println("No LED was setup.  Define HW version");
  } else if (wcb_hw_version == 1){
    pinMode(ONBOARD_LED, OUTPUT);
  } else if (wcb_hw_version == 21 || wcb_hw_version == 23 || wcb_hw_version == 24 || wcb_hw_version == 31 || wcb_hw_version == 32) {
    // Use safe initialization with retry for ALL NeoPixel versions
    Serial.println("Initializing NeoPixel LED...");
    initStatusLEDWithRetry(5, 100);  // Try 5 times with 100ms between attempts
    
    if (statusLED == nullptr) {
      Serial.println("⚠️ NeoPixel initialization failed - board will function without status LED");
    } else {
      Serial.println("✅ NeoPixel initialized successfully");
    }
  }
  Serial.printf("ETM struct size: %d\n", sizeof(espnow_struct_message_etm));
Serial.printf("Normal struct size: %d\n", sizeof(espnow_struct_message));
  delay(1000);        // I hate using delays but this was added to allow the RMT to stabilize before using LEDs
  turnOnLEDforBoot();
  // Create the command queue. If this fails, every subsequent path that
  // routes through enqueueCommand / parseCommandsAndEnqueue (i.e. every
  // command — ETM, serial, MGMT, wizard relay) short-circuits silently
  // and the board appears alive but accepts no commands. Drive a hard
  // visible error and reboot rather than continuing as a brick.
  commandQueue = xQueueCreate(COMMAND_QUEUE_SLOTS, sizeof(CommandQueueItem));
  if (!commandQueue) {
    Serial.println("FATAL: Failed to create command queue!");
    Serial.println("       The board cannot accept any commands without it.");
    Serial.println("       Rebooting in 3 seconds...");
    // Try to give the user a visible LED hint if the status LED is alive.
    // colorWipeStatus is defined later; statusLED may not be initialized
    // yet — use a tight blink loop with the on-board GPIO if available.
    for (int i = 0; i < 6; i++) {
      delay(250);  // half-second cadence × 6 = 3 s total
    }
    ESP.restart();
  }

  Serial.println("\n\n-------------------------------------------------------");
  String hostname = getBoardHostname();
  Serial.printf("Booting up the %s\n", hostname.c_str());
  printHWversion();
  Serial.printf("Software Version: %s\n", SoftwareVersion.c_str());
  Serial.printf("WcbCmd Library: %s\n", WCBCMD_VERSION);   // shared ;-command translators — MUST match NaviCore's copy
  Serial.printf("Number of WCBs in the system: %d\n", Default_WCB_Quantity);
  Serial.println("-------------------------------------------------------");
  // Serial.println("PWM Mappings:");
  seqStoreBegin();                  // stored sequences: open their store, move any NVS ones in (WCB_SeqStore.h)
  migrateOldStoredCommands();       // One-time recovery of pre-key_list sequences
  loadBaudRatesFromPreferences();
  loadSerialLabelsFromPreferences();  //
   loadSerialMonitorSettings();
  loadBroadcastBlockSettings();  
  loadSerialMonitorMappings();
  loadBroadcastSettingsFromPreferences();

  // Sanitise the loaded baud table BEFORE any begin(). Serial3-5 each had their own
  // `baudRates[n] > 0` guard but Serial1/Serial2 did not, and a 0 is genuinely reachable: shipped
  // firmware between 483b4d8 and f5d758f whitelisted `baud == 0` in ?BAUD, and NVS survives a
  // firmware update — so a board configured back then still has a 0 stored today. HardwareSerial
  // treats baud 0 as "auto-detect" and blocks for seconds waiting for traffic, long enough for
  // the boot guard to reset the board, which then does the same thing again: a boot loop with no
  // console output to explain it. Repair the value instead of skipping the port, so the port
  // actually works rather than staying dark.
  for (int i = 0; i < 5; i++) {
    if (baudRates[i] == 0) {
      Serial.printf("Serial%d had an invalid baud of 0 in NVS — falling back to 9600.\n", i + 1);
      baudRates[i] = 9600;
    }
  }
  printBaudRates();

  // Give S1/S2 a TX buffer before begin(). The core default is none (_txBufferSize(0), HardwareSerial.cpp:123),
  // and uartWriteBuf holds the UART lock for the whole uart_write_bytes call (esp32-hal-uart.c:1165-1167), which
  // with no buffer waits for FIFO space. A burst of ;S2 output that filled the 128-byte FIFO therefore held the lock
  // while S2 drained at 9600, serialCommandTask blocked on Serial2.available() behind it, and input arriving on a
  // soft port overflowed its 95-byte buffer (HIL input.soft_rx_baud_sweep lost lines at 38400). The ESP-NOW receive
  // callback also writes Maestro bytes to S1/S2 on the WiFi task, where a write that cannot block matters too.
  // setTxBufferSize only takes effect before begin(); applyLiveBaud changes the rate without re-beginning.
  Serial1.setTxBufferSize(1024);
  Serial2.setTxBufferSize(1024);

  if (Kyber_Local) {
      // kyberLocalPort (S1 or S2 - S3-S5 are refused) carries the Kyber and always begins: canUsePWMOnPort
      // refuses PWM there, and initPWM() above has already dropped any saved PWM on it. The other hardware port
      // is an ordinary port - a Maestro, a device, a command port or PWM (tracker #14, #73 D4) - so it begins
      // unless a PWM input/output owns its pins, exactly as in the no-Kyber branch. Beginning it anyway would
      // re-attach the UART over the pin initPWM() had just made a PWM pin (HIL kyber.local_free_port_takes_pwm).
      if (kyberLocalPort == 1 || (!isSerialPortUsedForPWMInput(1) && !isSerialPortPWMOutput(1))) {
          Serial1.begin(baudRates[0], SERIAL_8N1, SERIAL1_RX_PIN, SERIAL1_TX_PIN);
      } else {
          Serial.println("Serial1 reserved for PWM - skipping UART init");
      }
      if (kyberLocalPort == 2 || (!isSerialPortUsedForPWMInput(2) && !isSerialPortPWMOutput(2))) {
          Serial2.begin(baudRates[1], SERIAL_8N1, SERIAL2_RX_PIN, SERIAL2_TX_PIN);
      } else {
          Serial.println("Serial2 reserved for PWM - skipping UART init");
      }
  } else if (Maestro_Remote) {
      // Kyber Remote REQUIRES Serial1 (Maestro only)
      Serial1.begin(baudRates[0], SERIAL_8N1, SERIAL1_RX_PIN, SERIAL1_TX_PIN);
      // Serial2 available for PWM or normal serial
      if (!isSerialPortUsedForPWMInput(2) && !isSerialPortPWMOutput(2)) {
          Serial2.begin(baudRates[1], SERIAL_8N1, SERIAL2_RX_PIN, SERIAL2_TX_PIN);
      } else {
          Serial.println("Serial2 reserved for PWM - skipping UART init");
      }
  } else {
      // No Kyber - check PWM usage for both Serial1 and Serial2
      if (!isSerialPortUsedForPWMInput(1) && !isSerialPortPWMOutput(1)) {
          Serial1.begin(baudRates[0], SERIAL_8N1, SERIAL1_RX_PIN, SERIAL1_TX_PIN);
      } else {
          Serial.println("Serial1 reserved for PWM - skipping UART init");
      }
      if (!isSerialPortUsedForPWMInput(2) && !isSerialPortPWMOutput(2)) {
          Serial2.begin(baudRates[1], SERIAL_8N1, SERIAL2_RX_PIN, SERIAL2_TX_PIN);
      } else {
          Serial.println("Serial2 reserved for PWM - skipping UART init");
      }
  }

  // Serial3-5: Only initialize if NOT used for PWM AND baud rate is valid
  if (!isSerialPortUsedForPWMInput(3) && !isSerialPortPWMOutput(3)) {
      if (baudRates[2] > 0) {
          Serial3.begin(baudRates[2], SWSERIAL_8N1, SERIAL3_RX_PIN, SERIAL3_TX_PIN, false, 95);
          applySoftSerialIntTx(3);
      } else {
          Serial.println("Serial3 has invalid baud rate (0) - skipping UART init");
      }
  } else {
      Serial.println("Serial3 reserved for PWM - skipping UART init");
  }

  if (!isSerialPortUsedForPWMInput(4) && !isSerialPortPWMOutput(4)) {
      if (baudRates[3] > 0) {
          Serial4.begin(baudRates[3], SWSERIAL_8N1, SERIAL4_RX_PIN, SERIAL4_TX_PIN, false, 95);
          applySoftSerialIntTx(4);
      } else {
          Serial.println("Serial4 has invalid baud rate (0) - skipping UART init");
      }
  } else {
      Serial.println("Serial4 reserved for PWM - skipping UART init");
  }

  if (!isSerialPortUsedForPWMInput(5) && !isSerialPortPWMOutput(5)) {
      if (baudRates[4] > 0) {
          Serial5.begin(baudRates[4], SWSERIAL_8N1, SERIAL5_RX_PIN, SERIAL5_TX_PIN, false, 95);
          applySoftSerialIntTx(5);
      } else {
          Serial.println("Serial5 has invalid baud rate (0) - skipping UART init");
      }
  } else {
      Serial.println("Serial5 reserved for PWM - skipping UART init");
  }
  // Initialize Wi-Fi
  // The firmware keeps its own WiFi settings (saveWifiSettings) and applies them at every boot, so the driver's copy is
  // never read; persistent by default, every WiFi.begin/softAP stored it again in nvs.net80211 (the JOIN retry every
  // 5 s: W1 grew 36 -> 95 entries in one test run, tracker #104).
  WiFi.persistent(false);
  // Power save OFF through the core as well, BEFORE the mode: the core's STA_START handler (arduino-esp32 3.3.4
  // STA.cpp, _onStaArduinoEvent) applies WiFi.getSleep() - modem sleep unless told otherwise - on the event task, so
  // it could land after the esp_wifi_set_ps(WIFI_PS_NONE) below and undo it on a board with no AP up (this core builds
  // with CONFIG_ESP_WIFI_STA_DISCONNECTED_PM_ENABLE, so an unassociated, ESP-NOW-only station can power-save too).
  // Before WiFi.mode() it only records NONE, which that handler then applies. The wedge line (WCB_EspNow.cpp) reports
  // the power save in force.
  WiFi.setSleep(false);
  WiFi.mode(WIFI_STA);
  // ESP-NOW needs the radio awake to hear the MAC-layer ACK that arrives a few
  // microseconds after every unicast TX. The Arduino/IDF default in STA mode with
  // no AP association is WIFI_PS_MIN_MODEM, which dozes the radio between DTIM
  // windows — so a send can miss its ACK and the send-status callback reports
  // "MAC-layer FAILED" even though the frame went out. That starves heartbeats,
  // adverts and unicast ACKs and makes the board look OFFLINE to the rest of the
  // mesh. Pin power-save OFF so ESP-NOW TX/ACK is reliable. (Costs a few mA of
  // extra idle current — negligible for a mains/animatronics board.)
  esp_wifi_set_ps(WIFI_PS_NONE);
  // Pin the ESP-NOW mesh channel explicitly. Peers are registered with channel 0
  // ("current channel"), and an unassociated STA otherwise just defaults to 1 — so
  // channel 1 was only ever an accident, not a guarantee. Make it deterministic and
  // operator-selectable (?WCBCH / Wizard). One radio = one channel, so every WCB and
  // WCB_Client must share meshChannel or they silently can't hear each other. Check
  // the result: a rejected channel (e.g. 12–13 without a country override) would
  // otherwise leave the radio on the wrong channel with no signal.
  // The region (?REGION) FIRST: it decides which channels the driver accepts, and a saved channel it does not allow
  // falls back to the default here, loudly (WCB_ChanSync.h). "01" makes no call at all - the driver default, as before.
  // Before wcbWifiStart() too, so an access point comes up under it.
  chanSyncApplyRegionAtBoot();
  {
    esp_err_t chErr = esp_wifi_set_channel(meshChannel, WIFI_SECOND_CHAN_NONE);
    if (chErr != ESP_OK)
      Serial.printf("[WiFi] esp_wifi_set_channel(%d) FAILED (err %d) — radio may be off-mesh; use channels 1-%u.\n",
                    meshChannel, chErr, chanSyncMaxChannel());
  }
  // NOTE: TX power deliberately left at the radio default (~19.5 dBm). A
  // previous build trimmed it to 8.5 dBm as a cold-boot brownout mitigation,
  // but that silently cut ~11 dB of ESP-NOW link budget for every deployed
  // installation (remote consoles / cross-room links). Cold-boot recovery is
  // handled by the boot guard + custom bootloader WDT instead.

  // Dynamically update MAC addresses based on stored umac_oct2 & umac_oct3
  for (int i = 0; i < MAX_WCB_COUNT; i++) {
    WCBMacAddresses[i][0] = 0x02;
    WCBMacAddresses[i][1] = umac_oct2;
    WCBMacAddresses[i][2] = umac_oct3;
    WCBMacAddresses[i][3] = 0x00;
    WCBMacAddresses[i][4] = 0x00;
    WCBMacAddresses[i][5] = i + 1;
  }
   for (int i = 0; i < 1; i++) {
    broadcastMACAddress[i][0] = 0xFF;
    broadcastMACAddress[i][1] = umac_oct2;
    broadcastMACAddress[i][2] = umac_oct3;
    broadcastMACAddress[i][3] = 0xFF;
    broadcastMACAddress[i][4] = 0xFF;
    broadcastMACAddress[i][5] = 0xFF;
  }
  // Set our own ESP-NOW MAC
  esp_wifi_set_mac(WIFI_IF_STA, WCBMacAddresses[WCB_Number - 1]);
  
  loadESPNowPasswordFromPreferences();

  Serial.println("------ESP_NOW Settings---------------------------------");
  Serial.printf("ESP-NOW Password: %s\n", espnowPassword);

  // Print final MAC
  uint8_t baseMac[6];
  esp_wifi_get_mac(WIFI_IF_STA, baseMac);
  Serial.printf("ESP-NOW MAC Address: %02X:%02X:%02X:%02X:%02X:%02X\n",
                baseMac[0], baseMac[1], baseMac[2], baseMac[3], baseMac[4], baseMac[5]);


  // Optional WiFi (?WIFI — OFF by default). ORDER IS LOAD-BEARING and this is the
  // only spot that satisfies both ends of it:
  //   AFTER  esp_wifi_set_mac(), so the ESP-NOW MAC is stamped on a plain WIFI_STA
  //          interface before an AP is added alongside it.
  //   BEFORE esp_now_init(), because in AP mode the SoftAP has to own the radio
  //          channel first — once ESP-NOW is initialised, nothing later moves the
  //          radio, and an AP raised afterwards would fight it. Same ordering
  //          WCB_Client had to discover hosting NaviCore's AP.
  // Does nothing at all when the mode is OFF: the radio stays exactly as the block
  // above left it.
  wcbWifiStart();

  // Init ESP-NOW
  if (esp_now_init() != ESP_OK) {
    Serial.println("Error initializing ESP-NOW");
    return;
  }
  espNowInitialized = true;
  // The send callback first, before anything could send: every frame wcbEspNowSend has in flight is
  // released there, and one sent before it was registered would hold its slot for good (WCB_EspNow.h).
  esp_now_register_send_cb(espNowSendCallback);

  // Add peers
  for (int i = 0; i < Default_WCB_Quantity; i++) {
    if (i + 1 == WCB_Number) continue; // skip ourselves
    esp_now_peer_info_t peerInfo = {};
    memcpy(peerInfo.peer_addr, WCBMacAddresses[i], 6);
    peerInfo.channel = 0;
    peerInfo.encrypt = false;
    if (esp_now_add_peer(&peerInfo) == ESP_OK) {
      Serial.printf("Added ESP-NOW peer: %02X:%02X:%02X:%02X:%02X:%02X\n",
                    WCBMacAddresses[i][0], WCBMacAddresses[i][1], WCBMacAddresses[i][2],
                    WCBMacAddresses[i][3], WCBMacAddresses[i][4], WCBMacAddresses[i][5]);
    } else {
      Serial.printf("Failed to add peer %d\n", i + 1);
    }
  }

  // Special peer: always register WCB_SPECIAL_PEER_ID as a peer when enabled,
  // even if it falls outside Default_WCB_Quantity (for future dedicated-role boards).
  if (specialPeerEnabled && WCB_SPECIAL_PEER_ID != WCB_Number) {
    int spIdx = WCB_SPECIAL_PEER_ID - 1;
    // Only add if not already registered by the normal loop above
    if (WCB_SPECIAL_PEER_ID > Default_WCB_Quantity) {
      esp_now_peer_info_t specialPeer = {};
      memcpy(specialPeer.peer_addr, WCBMacAddresses[spIdx], 6);
      specialPeer.channel = 0;
      specialPeer.encrypt = false;
      if (esp_now_add_peer(&specialPeer) == ESP_OK) {
        Serial.printf("Added ESP-NOW special peer WCB%d: %02X:%02X:%02X:%02X:%02X:%02X\n",
                      WCB_SPECIAL_PEER_ID,
                      WCBMacAddresses[spIdx][0], WCBMacAddresses[spIdx][1], WCBMacAddresses[spIdx][2],
                      WCBMacAddresses[spIdx][3], WCBMacAddresses[spIdx][4], WCBMacAddresses[spIdx][5]);
      } else {
        Serial.printf("Failed to add special peer WCB%d\n", WCB_SPECIAL_PEER_ID);
      }
    }
  }

  // Seed the dynamic membership set from the boards we just registered. At this
  // point that is exactly the WCBQ floor. Keeps wcbPeerActive[] == today's
  // behavior when nothing has been learned.
  rebuildActivePeers();

  // Re-inject learned peers persisted from a previous session — registered live
  // (ESP-NOW is inited above) as permanent members. Not loaded (but kept) when the
  // MAC octets differ from those they were saved under (another mesh group).
  loadLearnedPeers();

  // Add broadcast peer
  esp_now_peer_info_t broadcastPeer = {};
  memcpy(broadcastPeer.peer_addr, broadcastMACAddress, 6);
  broadcastPeer.channel = 0;
  broadcastPeer.encrypt = false;
  if (esp_now_add_peer(&broadcastPeer) == ESP_OK) {
    Serial.printf("Added ESP-NOW broadcast peer: %02X:%02X:%02X:%02X:%02X:%02X\n",
                broadcastMACAddress[0][0], broadcastMACAddress[0][1], broadcastMACAddress[0][2], broadcastMACAddress[0][3], broadcastMACAddress[0][4], broadcastMACAddress[0][5]);

  } else {
    Serial.println("Failed to add ESP-NOW broadcast peer!");
  }

  Serial.println("----- Mappings -----------------------------------------");
  Serial.println("Serial Mappings");
  listSerialMonitorMappings();
  listPWMMappingsBoot();

  // Load additional config
  loadCommandDelimiter();
  loadLocalFunctionIdentifierAndCommandCharacter();
  loadETMSettings();

  // Initialize ETM heartbeat timing
  if (etmEnabled) {
    memset(boardTable, 0, sizeof(boardTable));
    scheduleNextHeartbeat(true);  // randomized boot heartbeat
    etmInitPendingTable();
    etmBootAnnouncesLeft  = 3;              // re-announce presence after this (re)boot
    etmNextBootAnnounceMs = millis() + 1500;
  }

  Serial.println("------ General Settings --------------------------------");
  Serial.printf("Delimeter Character: %c\n", commandDelimiter);
  Serial.printf("Local Function Identifier: %c\n", LocalFunctionIdentifier);
  Serial.printf("Command Character: %c\n", CommandCharacter);
  Serial.printf("ETM: %s\n", etmEnabled ? "ENABLED" : "Disabled");
  if (etmEnabled) Serial.println("[ETM] Heartbeat scheduled (boot window)");
  printKyberSettings();
  chanSyncBegin();                   // the frame queue the receive callback fills, and the home channel - before it runs
  esp_now_register_recv_cb(espNowReceiveCallback);
  // (The send callback was registered right after esp_now_init().)
  // Create FreeRTOS Tasks-
  // Record the bridge tasks FIRST: serialCommandTask consults these on its first pass.
  kyberLocalTaskStarted  = Kyber_Local;
  kyberRemoteTaskStarted = Maestro_Remote;
  xTaskCreatePinnedToCore(serialCommandTask, "Serial Command Task", 4096, NULL, 1, &serialCommandTaskHandle, 1);

  // If bridging is enabled, create the bridging task
  if (kyberLocalTaskStarted) {
      xTaskCreatePinnedToCore(KyberLocalTask, "Kyber Local Task", 4096, NULL, 1, NULL, 1);
      Serial.println("Kyber_Local Task Created");
  }    
  if (kyberRemoteTaskStarted) {
      xTaskCreatePinnedToCore(KyberRemoteTask, "Kyber Remote Task", 4096, NULL, 1, NULL, 1);
      Serial.println("Maestro_Remote Task Created");
  }
    bool hasPWMMappings = false;
    for (int i = 0; i < MAX_PWM_MAPPINGS; i++) {
        if (pwmMappings[i].active) {
            hasPWMMappings = true;
            break;
        }
    }
    
    if (hasPWMMappings) {
        xTaskCreatePinnedToCore(PWMTask, "PWM Task", 4096, NULL, 2, NULL, 0);
        Serial.println("PWM Task Created");
    }

  // Create raw serial forwarding task
  xTaskCreatePinnedToCore(RawSerialForwardingTask, "Raw Serial Task", 4096, NULL, 1, NULL, 1);
  Serial.println("Raw Serial Forwarding Task Created");

  // Mesh bytes for S3-S5, queued by meshSerialWrite() on the WiFi task. Core 1 like every other
  // soft-serial writer, so the library's one shared TX mux is never contended across cores.
  xTaskCreatePinnedToCore(MeshSerialOutTask, "Mesh Serial Out", 3072, NULL, 1, NULL, 1);
  
  delay(150);
  turnOffLED();

  // setup() reached the end successfully — cancel the boot guard so the
  // running board can never be reset by it. (loop() only starts after this
  // returns, so from here on a healthy board is never watched by the guard.)
  esp_log_level_set("gpio", gpioLogLevel);   // see gpio_install_isr_service above
  bootGuardDisarm();
  loopWatchBegin();   // from here a loop() that stops says where (WCB_LoopWatch.h)
  // Serial.println("------------- Setup Complete-----------------");
}

void loop() {
  g_loopTick++;
  LOOP_STEP(rtermRelayDrain());        // flush queued remote-terminal packets to USB serial (safe from loop)
  LOOP_STEP(WCBDebugSerial.expireIfIdle());   // end a remote-terminal session nobody re-armed for 30 s
  LOOP_STEP(espNowTxService());       // ESP-NOW frames given up (#102, #107), stalls, and the transmit wedge's remedies (#112)
  LOOP_STEP(reportEtmQueueRefusals()); // ...and ETM commands refused, unacknowledged, for a full command queue (tracker #108)
  LOOP_STEP(drainRcJsonRelay());       // flush RC-Controller JSON broadcasts received in the ESP-NOW callback (cross-core safe Serial output)
  LOOP_STEP(drainPendingTimerChains());// parse any ESP-NOW timer chains queued by the WiFi callback (must precede processCommandGroups so a new chain takes effect this tick)
  // Held while the radio visits another channel (a channel-sync search, a JOIN full-band scan; WCB_ChanSync.h): a
  // heartbeat, an advert or an ETM retry sent there reaches nobody it is for, and so does whatever a command sends.
  // Commands - timed groups, the command queue at the end of loop(), WebSocket lines, config-pull replies - wait for
  // the radio to come home and run then, ~1.5 s late rather than lost: a relayed ?OTA,BEGIN typed during a search went
  // out on the visited channel and was never answered (HIL ota.relay_navicore_brick_guard, run 20261021-212944).
  const bool radioAway = chanSyncRadioAway();
  if (!radioAway) LOOP_STEP(processCommandGroups());
  if (!radioAway) LOOP_STEP(seqRepeatService());   // ;R passes due: each a fresh top-level run (WCB_SeqRepeat.h)
  if (!radioAway) LOOP_STEP(processETMHeartbeats());
  if (!radioAway) LOOP_STEP(wdpTick());   // WDP: broadcast our advert on schedule + age the neighbor table
  LOOP_STEP(wdpDaTick());             // WDP-DA: age out serial-attached devices that stopped announcing
  LOOP_STEP(drainLearnedPeerMaintenance());  // flush learned-peer NVS writes + post-boot prune
  LOOP_STEP(etmDrainAckQueue());       // apply ACKs the WiFi callback queued — keeps the pending table loop-task-only (must precede the retry scan)
  if (!radioAway) LOOP_STEP(processETMAcksAndRetries());
  LOOP_STEP(processETMChar());
  LOOP_STEP(sendHeldETMCharResult(false));
  LOOP_STEP(processETMLoad());
  LOOP_STEP(checkMgmtTimeout());
  LOOP_STEP(checkConfigPullTimeout());
  if (!radioAway) LOOP_STEP(drainMgmtReqs());         // run queued CONFIG/STATS/ETM_REQ responses in loop() (off the WiFi callback)
  if (!radioAway) LOOP_STEP(serviceConfigPullJob());  // one step of a running config pull: a walk (two for the first message) or one frag, never a wait
  if (!radioAway) LOOP_STEP(serviceSeqNamesPull());   // ?MGMT,SEQ: take a page of a long names list, ask for the next, print the list
  if (!radioAway) LOOP_STEP(serviceResultPulls());    // ?MGMT,STATS / ETM,CHAR / SEQGET: take a part, print it, ask for the next
  LOOP_STEP(serviceResultJobs());     // drop a STATS / ETM result held for a requester that stopped asking for its parts
  LOOP_STEP(drainMgmtOut());          // print reassembled MGMT results here, NOT on the WiFi callback
  LOOP_STEP(drainStatusOut());        // and the callback's status lines ("[ETM] WCBn came ONLINE")
  LOOP_STEP(drainOtaPackets());       // run queued OTA flash writes in safe loop() context (P2)
  LOOP_STEP(drainWdpPackets());       // decode queued WDP adverts into the neighbor table (off the WiFi callback)
  LOOP_STEP(wcbWifiService());        // carry a pending ?WIFI,JOIN forward; watch for channel drift (no-op when OFF)
  LOOP_STEP(chanSyncTick());          // channel sync: frames from the callback, the MOVE countdown, the search
  if (!chanSyncRadioAway()) LOOP_STEP(wcbWsService());   // start the /ws endpoint once WiFi is up, then run ONE queued command + flush
  LOOP_STEP(checkOtaTimeout());       // abort a stalled OTA session (current app untouched)
  LOOP_STEP(processMP3Responses());   // Read MP3 Trigger serial responses (non-blocking)
  LOOP_STEP(processDFPResponses());   // Read DFPlayer Mini response frames (non-blocking)
  LOOP_STEP(processHCRTick());        // HCR: auto-poll + parse status (non-blocking)
  // Handle queued commands. (IF gating happens before enqueue, in the chain
  // splitters — by the time commands reach this queue they are unconditional.)
  if (!commandQueue || chanSyncRadioAway()) return;   // away: the queue runs on the first pass home (see radioAway)
  CommandQueueItem inItem;
  while (xQueueReceive(commandQueue, &inItem, 0) == pdTRUE) {
    const size_t cmdLen = inItem.cmd ? strlen(inItem.cmd) : 0;
    String commandStr(inItem.cmd);
    SeqPath itemPath = {};                  // this item's lineage sits in front of its text (enqueueCommand)
    if (inItem.cmd) {
      itemPath.depth = inItem.seqDepth;
      itemPath.fromRepeat = inItem.seqRepeat;
      if (itemPath.depth)
        memcpy(itemPath.key, commandItemBlock(inItem.cmd, inItem.seqDepth), itemPath.depth * sizeof(uint32_t));
      char *blk = commandItemBlock(inItem.cmd, inItem.seqDepth);
      __atomic_sub_fetch(&commandQueueBytes, (int32_t)heap_caps_get_allocated_size(blk), __ATOMIC_RELAXED);
      free(blk);   // NOT inItem.cmd - it points past the lineage
    }
    // A String whose allocation fails comes back EMPTY (and c_str() NULL), not as an error. On an
    // exhausted heap that empty command fell through to processBroadcastCommand and on into
    // sendESPNowMessage, which reads message[0]. Drop it and say so instead.
    if (cmdLen > 0 && commandStr.length() == 0) {
      Serial.printf("Out of memory: dropped a %u-character command.\n", (unsigned)cmdLen);
      continue;
    }
    // Restore the origin captured at enqueue so this command's ESP-NOW re-broadcast
    // decision is correct regardless of what else touched the global since. This is
    // what lets a peer-triggered stored sequence still fan its commands out to the
    // other WCBs (the sequence body is enqueued with espnowOrigin=false).
    lastReceivedViaESPNOW = inItem.espnowOrigin;
    inSequenceBody = inItem.sequenceBody;   // restore per-item so nested recalls stay local
    seqCurPath     = itemPath;              // this item's call stack, for recallStoredCommand's cycle guard
    quietWindowExempt = false;              // a handler sets it when this command must not hold off a restart
    g_loopStep = "handleSingleCommand";
    g_loopCmd  = commandStr.c_str();
    handleSingleCommand(commandStr, inItem.sourceID);
    g_loopCmd  = nullptr;
    // A sequence-body item's flag must NOT persist past its own dispatch: a recall's body
    // commands drain last, so without this the global would latch true and every later
    // top-level recall would be misread as nested and skip its mesh fan-out. The per-item
    // restore above re-establishes the correct value for the next item; the sources
    // (serial/ETM/MGMT/receive) reset it too, so this just closes the drain-boundary leak.
    inSequenceBody   = false;
    seqCurPath.depth = 0;                   // same drain-boundary reason: nothing outside a dispatch has a lineage
    seqCurPath.fromRepeat = false;
    if (!quietWindowExempt)
      lastCommandProcessedMs = millis();   // deferred-restart quiet-window clock (see below)
  }

  // A PWM input mapping needs a restart to (re)attach its interrupt, but taking it inside
  // the command that stored it destroyed every command still queued behind it — and the
  // pusher never noticed, because the boot banner reads as a valid response, so no retry
  // fired and the push was scored fully ACKed. Restart here instead: queue provably empty
  // (the while above only exits on xQueueReceive failing) AND quiet for PWM_REBOOT_QUIET_MS.
  // The quiet window matters — a Wizard push is ACK-paced, so it sends the NEXT command as
  // soon as this board answers, and the queue is briefly empty between every pair. Each
  // command processed pushes the deadline out, so the restart lands after the push ends. A command
  // that changes nothing (quietWindowExempt) does not, and RESTART_MAX_DEFER_MS after the request the
  // restart goes anyway, so no stream of commands can hold it off for good (tracker #93).
  // Nor under a config pull job: it sends over several loop() passes now, and a restart mid-reply
  // leaves the requester a partial part set to time out on.
  g_loopStep = "the deferred restart";
  if (pwmRebootPending || rebootPending) {
    const unsigned long now = millis();
    if (!restartWaitStarted) {             // normally the pass that ran the command that set the flag
      restartWaitStarted = true;
      restartWaitSinceMs = now;
    }
    const bool quiet  = now - lastCommandProcessedMs >= PWM_REBOOT_QUIET_MS;
    const bool capped = now - restartWaitSinceMs >= RESTART_MAX_DEFER_MS;
    if ((quiet || capped) && !configPullJobActive()) {
      const bool forPWM = pwmRebootPending;
      pwmRebootPending = false;
      rebootPending    = false;
      restartWaitStarted = false;
      // Ungated: nothing else shows that commands were still arriving when the restart went.
      restartImminent = true;             // from here on no ETM command is ACKed (see its declaration)
      // A learned-membership change is written LEARNED_FLUSH_DEBOUNCE_MS (5 s) after it, and this restart can come 4 s
      // after the last command: ?WDP,ADD^?reboot came back without the ADD (WCB coverage re-scan #6).
      if (learnedPeersDirty) {
        saveLearnedPeers();
        learnedPeersDirty = false;
      }
      if (!quiet)
        Serial.printf("Restart held off %lu s by commands that kept arriving - restarting anyway\n",
                      (now - restartWaitSinceMs) / 1000UL);
      Serial.println(forPWM ? "Rebooting now to apply PWM configuration..."
                            : "Rebooting now...");
      Serial.flush();
      delay(150);              // let the line clear the UART before the reset
      ESP.restart();
    }
  }
}
