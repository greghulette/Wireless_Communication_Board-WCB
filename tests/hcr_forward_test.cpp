// ============================================================================
// HCR WAV-list reply forwarding  SPEC TEST  (host-side, no Arduino)
//
// WHAT THIS IS
//   Which HCR vocalizer replies the WCB sends on to the mesh, and the exact bytes:
//   the <QL,...> WAV-list reply to a ;H,RAW,<QLn> from elsewhere in the mesh. And
//   the WCB's own WAV-list request (;H,WAVLIST / ?HCR,GET,WAV): its bytes, the
//   index typed into it, and reading the reply's index and entry. Runs anywhere a
//   C++11 compiler exists (CI: .github/workflows/wdp-tests.yml).
//
// THIS LINKS THE REAL CODE
//   Code/WCB/WCB_HcrForward.h has no Arduino dependency and is included as is.
//
// BUILD + RUN
//   g++ -std=c++11 -Wall -Wextra -O2 tests/hcr_forward_test.cpp -o hcr_forward_test
//   ./hcr_forward_test      # exit 0 = all pass, 1 = a failure (prints which)
// ============================================================================
#include "../Code/WCB/WCB_HcrForward.h"

#include <cstdio>
#include <cstring>
#include <string>

using namespace hcrfwd;

static int g_fail = 0;
#define CHECK(cond, msg) do{ if(!(cond)){ printf("  FAIL: %s (line %d)\n", msg, __LINE__); g_fail++; } }while(0)

static std::string fwd(const char *frame, size_t outSize = MAX_LINE + 1) {
    char out[512];
    memset(out, 'x', sizeof(out));
    size_t n = buildForwardLine(frame, out, outSize);
    if (n != strlen(out)) { printf("  FAIL: length %zu != strlen %zu for \"%s\"\n", n, strlen(out), frame ? frame : "(null)"); g_fail++; }
    return std::string(out, n);
}

int main() {
    printf("forwarded WAV-list replies\n");
    CHECK(fwd("QL,0,0,3249,0000Leia.wav") == "<QL,0,0,3249,0000Leia.wav>", "a normal reply");
    CHECK(fwd("QL,12345,99,1,a") == "<QL,12345,99,1,a>", "5-digit index");
    CHECK(fwd("QL,3,3,-1,broken.wav") == "<QL,3,3,-1,broken.wav>", "a file that will not play (duration -1)");
    CHECK(fwd("QL,4,4,1500,R2, happy, loud.wav") == "<QL,4,4,1500,R2, happy, loud.wav>",
          "a name with commas and spaces stays whole");
    CHECK(fwd("QL,9,-1,-1,") == "<QL,9,-1,-1,>", "past the end of the list: empty name");

    printf("not forwarded\n");
    CHECK(fwd("QVA,50").empty(), "a volume reply");
    CHECK(fwd("QE,1,2,3,4").empty(), "an emotion reply");
    CHECK(fwd("QD,1,2,3,4,5,6,7,8,9,10,11").empty(), "a dataframe");
    CHECK(fwd("QL").empty(), "bare key");
    CHECK(fwd("QL,").empty(), "key and nothing else");
    CHECK(fwd("QL,0,0,3249").empty(), "no name field (only 3 commas after the key)");
    CHECK(fwd("QLX,0,0,1,a").empty(), "a different key that starts with QL");
    CHECK(fwd("ql,0,0,1,a").empty(), "lower-case key");
    CHECK(fwd("QL,-1,0,1,a").empty(), "negative index");
    CHECK(fwd("QL,123456,0,1,a").empty(), "6-digit index");
    CHECK(fwd("QL,a,0,1,x").empty(), "non-numeric index");
    CHECK(fwd("QL,0,,1,x").empty(), "empty number");
    CHECK(fwd("QL,0,0,-,x").empty(), "lone minus as duration");
    CHECK(fwd("QL,0,0,1.5,x").empty(), "fractional duration");
    CHECK(fwd("ong name.wav").empty(), "the tail of an over-long frame the library dropped");
    CHECK(fwd("QL,0,0,1,a>b").empty(), "a '>' in the name would end the frame early at the reader");
    CHECK(fwd("QL,0,0,1,a<b").empty(), "a '<' in the name would restart the frame at the reader");
    CHECK(fwd("QL,0,0,1,a\nb").empty(), "a line break in the name");
    CHECK(fwd("").empty(), "empty frame");
    CHECK(buildForwardLine(nullptr, nullptr, 0) == 0, "null frame and buffer");
    {
        char out[4] = "abc";
        CHECK(buildForwardLine(nullptr, out, sizeof(out)) == 0 && out[0] == '\0', "null frame clears out");
    }

    printf("length limit (MAX_LINE %zu, the CHKSM single-packet limit)\n", MAX_LINE);
    {
        std::string head = "QL,1,1,1000,";
        std::string atLimit = head + std::string(MAX_FRAME - head.size(), 'n');
        std::string over = atLimit + "n";
        std::string line = fwd(atLimit.c_str());
        CHECK(line.size() == MAX_LINE, "a frame of exactly MAX_FRAME makes a MAX_LINE line");
        CHECK(line == "<" + atLimit + ">", "and it is the frame, bracketed");
        CHECK(fwd(over.c_str()).empty(), "one more character is refused, never cut short");
        CHECK(fwd(atLimit.c_str(), MAX_LINE).empty(), "an out buffer one byte short (no room for the NUL)");
        CHECK(fwd("QL,0,0,1,a", 12).empty(), "too small for <QL,0,0,1,a> plus NUL");
        CHECK(fwd("QL,0,0,1,a", 13) == "<QL,0,0,1,a>", "exactly big enough");
    }

    printf("the WCB's own request (;H,WAVLIST / ?HCR,GET,WAV)\n");
    {
        char q[32];
        CHECK(buildWavListQuery(0, q, sizeof(q)) == 9 && std::string(q) == "<QM,QL0>\n", "index 0, sacrificial QM first");
        CHECK(buildWavListQuery(42, q, sizeof(q)) == 10 && std::string(q) == "<QM,QL42>\n", "index 42");
        CHECK(buildWavListQuery(9999, q, sizeof(q)) == 12 && std::string(q) == "<QM,QL9999>\n", "the highest index");
        CHECK(buildWavListQuery(10000, q, sizeof(q)) == 0 && q[0] == '\0', "past MAX_INDEX is refused");
        CHECK(buildWavListQuery(-1, q, sizeof(q)) == 0, "a negative index is refused");
        CHECK(buildWavListQuery(9999, q, 12) == 0, "no room for the NUL");
        CHECK(buildWavListQuery(9999, q, 13) == 12, "exactly big enough");
        CHECK(buildWavListQuery(1, nullptr, 0) == 0, "null buffer");
    }
    CHECK(parseWavListIndex("0") == 0, "parse 0");
    CHECK(parseWavListIndex("0042") == 42, "leading zeros");
    CHECK(parseWavListIndex("9999") == 9999, "parse the highest index");
    CHECK(parseWavListIndex("10000") == -1, "five digits");
    CHECK(parseWavListIndex("") == -1, "empty");
    CHECK(parseWavListIndex(nullptr) == -1, "null");
    CHECK(parseWavListIndex("-1") == -1, "negative");
    CHECK(parseWavListIndex("1a") == -1, "a letter");
    CHECK(parseWavListIndex(" 1") == -1, "a space");

    printf("reading a reply\n");
    CHECK(wavListIndex("QL,0,0,3249,0000Leia.wav") == 0, "index 0");
    CHECK(wavListIndex("QL,12345,99,1,a") == 12345, "5-digit index");
    CHECK(wavListIndex("QVA,50") == -1, "not a WAV-list reply");
    CHECK(wavListIndex("QL,a,0,1,x") == -1, "malformed");
    CHECK(wavListIndex(nullptr) == -1, "null");
    CHECK(std::string(wavListEntry("QL,0,0,3249,0000Leia.wav")) == "0,3249,0000Leia.wav", "the entry after the index");
    CHECK(std::string(wavListEntry("QL,4,4,1500,R2, happy.wav")) == "4,1500,R2, happy.wav", "a name with a comma");
    CHECK(wavListEntry("QL,0,0,3249") == nullptr, "not a reply: no entry");
    CHECK(!wavListPastEnd("QL,0,0,3249,0000Leia.wav"), "a file is not past the end");
    CHECK(!wavListPastEnd("QL,3,3,-1,broken.wav"), "a file that will not play is not past the end");
    CHECK(wavListPastEnd("QL,9,-1,-1,"), "number -1: past the end");
    CHECK(!wavListPastEnd("QE,1,2,3,4"), "not a reply");

    if (g_fail) { printf("\n%d FAILURE(S)\n", g_fail); return 1; }
    printf("\nall passed\n");
    return 0;
}
