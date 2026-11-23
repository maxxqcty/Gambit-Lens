CXX      ?= g++
CXXFLAGS ?= -std=c++17 -O2 -Wall -Wextra -Isrc -pthread
LDFLAGS  ?= -static

LIB_SRCS  := $(filter-out src/main.cpp,$(wildcard src/*.cpp))
TEST_SRCS := $(wildcard tests/*.cpp)

all: engine.exe

engine.exe: $(wildcard src/*.cpp) $(wildcard src/*.h)
	$(CXX) $(CXXFLAGS) src/*.cpp -o $@ $(LDFLAGS)

tests.exe: $(LIB_SRCS) $(TEST_SRCS) $(wildcard src/*.h) $(wildcard tests/*.h)
	$(CXX) $(CXXFLAGS) -Itests $(LIB_SRCS) $(TEST_SRCS) -o $@ $(LDFLAGS)

test: tests.exe
	./tests.exe

clean:
	-rm -f engine.exe tests.exe

.PHONY: all test clean
