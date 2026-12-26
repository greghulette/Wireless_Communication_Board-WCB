// WCB_HcrForward.h - which HCR vocalizer replies the WCB broadcasts on for whoever asked, and as what bytes.
//
// Pure C++11, no Arduino: tests/hcr_forward_test.cpp includes this file as is.
//
// The WCB's embedded HCRVocalizer owns the HCR port (?HCR,PORT), so the port's bytes never reach the broadcast
// path, and the library consumes only the replies it parses itself (QE, QD, QV*). A reply to a request something
// else sent with ;H,RAW - a controller on another of this board's serial ports, USB, or another board on the mesh -
// has to be broadcast explicitly or it is lost. Today that is the WAV list:
//
//   request  <QLn>                       n = 0-based index, 1-5 digits
//   reply    <QL,index,number,durationMs,name>
//            <QL,0,0,3249,0000Leia.wav>
//            <QL,7,-1,-1,>               past the end of the list
//
// Everything after the 4th comma is the name, which can hold commas and spaces. Duration is -1 for a file that
// will not play. The line broadcast is the frame exactly as the vocalizer sent it, '<' and '>' included, so a
// requester reads it with the same frame parser it would use on a vocalizer wired to it directly.
//
// The WCB asks for entries itself too: ;H,WAVLIST,<n> (the reply is broadcast as above) and ?HCR,GET,WAV,<n>
// (the reply is printed on this board's console instead). Both send buildWavListQuery's bytes.
#pragma once

#include <stddef.h>
#include <string.h>

namespace hcrfwd {

// Longest line forwarded, '<' and '>' included: ETM_MAX_CMD_WITH_CRC (WCB.ino), the most one mesh packet carries
// under ?ETM,CHKSM. Without CHKSM a longer one would be cut short in transit, not refused, so the limit applies
// either way. The library's frame buffer (HCR_BUFFER_SIZE, hcr.h) holds exactly MAX_FRAME characters.
static const size_t MAX_LINE  = 187;
static const size_t MAX_FRAME = MAX_LINE - 2;

// [-]digits, at most maxDigits digits, ending at a ','. Returns the position after the ',', or nullptr.
inline const char *numField(const char *p, bool allowNegative, int maxDigits) {
    if (allowNegative && *p == '-') p++;
    int n = 0;
    while (*p >= '0' && *p <= '9') { p++; n++; }
    if (n == 0 || n > maxDigits || *p != ',') return nullptr;
    return p + 1;
}

// True when `frame` (the text between '<' and '>', as HCRVocalizer::onFrame gets it) is a WAV-list reply.
// Checking every number field, not just the "QL," key, matters: the library drops an over-long frame and reads
// its tail as a new one, and that tail must not pass for a reply.
inline bool isWavListReply(const char *frame) {
    if (!frame || strncmp(frame, "QL,", 3) != 0) return false;
    const char *p = frame + 3;
    if (!(p = numField(p, false, 5))) return false;   // index
    if (!(p = numField(p, true, 5)))  return false;   // number
    if (!(p = numField(p, true, 10))) return false;   // duration in ms
    for (; *p; p++)                                    // name: anything a frame can carry
        if (*p == '<' || *p == '>' || *p == '\r' || *p == '\n') return false;
    return true;
}

// Writes the mesh line for `frame` ("<" frame ">", NUL-terminated) into out[outSize]. Returns its length, or 0 when
// the frame is not forwarded: not a WAV-list reply, longer than MAX_LINE, or out too small.
inline size_t buildForwardLine(const char *frame, char *out, size_t outSize) {
    if (!out || outSize == 0) return 0;
    out[0] = '\0';
    if (!isWavListReply(frame)) return 0;
    size_t n = strlen(frame);
    if (n > MAX_FRAME || n + 3 > outSize) return 0;
    out[0] = '<';
    memcpy(out + 1, frame, n);
    out[n + 1] = '>';
    out[n + 2] = '\0';
    return n + 2;
}

// ---- The WCB's own WAV-list requests (;H,WAVLIST and ?HCR,GET,WAV, WCB_HCR.cpp) ----

// Highest index the WCB asks for: the vocalizer counts at most 9,999 files (<QF> answers 0-9999).
static const long MAX_INDEX = 9999;

// The request for entry `index`: "<QM,QL<index>>\n". The leading QM is sacrificial, as in the WCB's status poll:
// on S3-S5 the port cannot receive while it transmits (CLAUDE.md rule 13), and a bare query's reply starts while
// the trailing '\n' is still going out. QM's short reply takes that overlap instead of the WAV-list reply.
// Returns the length written, or 0 for an index outside 0-MAX_INDEX or an out buffer too small.
inline size_t buildWavListQuery(long index, char *out, size_t outSize) {
    if (!out || outSize == 0) return 0;
    out[0] = '\0';
    if (index < 0 || index > MAX_INDEX) return 0;
    char digits[8];
    size_t nd = 0;
    do { digits[nd++] = (char)('0' + index % 10); index /= 10; } while (index > 0);
    static const char head[] = "<QM,QL";
    const size_t len = (sizeof(head) - 1) + nd + 2;   // head, digits, '>' and '\n'
    if (len + 1 > outSize) return 0;
    memcpy(out, head, sizeof(head) - 1);
    size_t k = sizeof(head) - 1;
    while (nd > 0) out[k++] = digits[--nd];
    out[k++] = '>';
    out[k++] = '\n';
    out[k] = '\0';
    return k;
}

// The index of a WAV-list reply (its first number), or -1 when `frame` is not one.
inline long wavListIndex(const char *frame) {
    if (!isWavListReply(frame)) return -1;
    long v = 0;
    for (const char *p = frame + 3; *p >= '0' && *p <= '9'; p++) v = v * 10 + (*p - '0');
    return v;
}

// What follows the index in a WAV-list reply, "number,durationMs,name", or nullptr when `frame` is not one.
inline const char *wavListEntry(const char *frame) {
    if (!isWavListReply(frame)) return nullptr;
    return strchr(frame + 3, ',') + 1;   // isWavListReply proved the comma after the index is there
}

// True when a WAV-list reply says its index is past the end of the list (number -1).
inline bool wavListPastEnd(const char *frame) {
    const char *e = wavListEntry(frame);
    return e && e[0] == '-';   // number is the only field before the duration; a file number is never negative
}

// Parses an index typed into a command: 1-4 digits, nothing else, at most MAX_INDEX. Returns it, or -1.
inline long parseWavListIndex(const char *s) {
    if (!s || !*s) return -1;
    long v = 0;
    int n = 0;
    for (; *s; s++, n++) {
        if (*s < '0' || *s > '9' || n >= 4) return -1;
        v = v * 10 + (*s - '0');
    }
    return v <= MAX_INDEX ? v : -1;
}

}  // namespace hcrfwd
