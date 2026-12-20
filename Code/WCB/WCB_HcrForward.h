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

}  // namespace hcrfwd
