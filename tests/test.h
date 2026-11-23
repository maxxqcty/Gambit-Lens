// Tiny test runner: no external libraries.
//   TEST(name) { CHECK_EQ(a, b); }
#pragma once
#include <cstdio>
#include <functional>
#include <string>
#include <vector>

struct TestCase {
    const char* name;
    void (*fn)();
};

inline std::vector<TestCase>& testRegistry() {
    static std::vector<TestCase> tests;
    return tests;
}

inline int& testFailures() {
    static int failures = 0;
    return failures;
}

struct TestRegistrar {
    TestRegistrar(const char* name, void (*fn)()) { testRegistry().push_back({name, fn}); }
};

#define TEST(name)                                         \
    static void test_##name();                             \
    static TestRegistrar registrar_##name(#name, test_##name); \
    static void test_##name()

#define CHECK_EQ(a, b)                                                                  \
    do {                                                                                \
        auto _va = (a);                                                                 \
        auto _vb = (b);                                                                 \
        if (!(_va == _vb)) {                                                            \
            std::printf("    CHECK_EQ failed at %s:%d: %s != %s\n", __FILE__, __LINE__, \
                        #a, #b);                                                        \
            testFailures()++;                                                           \
        }                                                                               \
    } while (0)

#define CHECK(cond)                                                                \
    do {                                                                           \
        if (!(cond)) {                                                             \
            std::printf("    CHECK failed at %s:%d: %s\n", __FILE__, __LINE__, #cond); \
            testFailures()++;                                                      \
        }                                                                          \
    } while (0)
