#include <cstdio>
#include <cstring>

#include "bitboard.h"
#include "test.h"

// Optional first argument filters tests by substring: tests.exe perft
int main(int argc, char** argv) {
    initBitboards();
    const char* filter = argc > 1 ? argv[1] : nullptr;
    int passed = 0, failed = 0;
    for (const TestCase& t : testRegistry()) {
        if (filter && !std::strstr(t.name, filter)) continue;
        int before = testFailures();
        std::printf("[ RUN  ] %s\n", t.name);
        std::fflush(stdout);
        t.fn();
        if (testFailures() == before) {
            passed++;
        } else {
            failed++;
            std::printf("[ FAIL ] %s\n", t.name);
        }
    }
    std::printf("%d passed, %d failed\n", passed, failed);
    return failed == 0 ? 0 : 1;
}
