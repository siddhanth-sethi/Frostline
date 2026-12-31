cmake_minimum_required(VERSION 3.22)
project(frostline CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE RelWithDebInfo)
endif()
add_compile_options(-Wall -Wextra -Werror)

set(FROST_SANITIZE "" CACHE STRING "address or thread")
if(FROST_SANITIZE STREQUAL "address")
  add_compile_options(-fsanitize=address,undefined -fno-sanitize-recover=all -fno-omit-frame-pointer)
  add_link_options(-fsanitize=address,undefined)
elseif(FROST_SANITIZE STREQUAL "thread")
  add_compile_options(-fsanitize=thread -fno-omit-frame-pointer)
  add_link_options(-fsanitize=thread)
endif()

option(FROST_COVERAGE "Instrument for gcovr" OFF)
if(FROST_COVERAGE)
  add_compile_options(--coverage -O0 -fprofile-update=atomic)
  add_link_options(--coverage)
endif()

find_package(Threads REQUIRED)
option(FROST_FUZZ "Build the libFuzzer targets (clang only)" OFF)
if(FROST_FUZZ)
  add_compile_options(-fsanitize=fuzzer-no-link,address,undefined -fno-sanitize-recover=all)
  add_link_options(-fsanitize=address,undefined)
endif()
find_package(GTest REQUIRED)
enable_testing()
include(GoogleTest)

set(FROST_INCLUDES ${CMAKE_CURRENT_SOURCE_DIR}/include)

add_library(frost_core STATIC src/ledger.cpp src/trace.cpp src/scenarios.cpp src/json.cpp src/sim.cpp
  src/crc32c.cpp src/disk_posix.cpp src/wal.cpp src/durable.cpp)
target_include_directories(frost_core PUBLIC ${FROST_INCLUDES})
target_include_directories(frost_core SYSTEM PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/third_party)
target_link_libraries(frost_core PUBLIC Threads::Threads)

add_executable(frostline-cli tools/cli.cpp)
target_link_libraries(frostline-cli PRIVATE frost_core)

file(GLOB TEST_SOURCES CONFIGURE_DEPENDS tests/*.cpp)
add_executable(engine_tests ${TEST_SOURCES})
target_link_libraries(engine_tests PRIVATE frost_core GTest::gtest_main)
gtest_discover_tests(engine_tests DISCOVERY_TIMEOUT 120)

# Not a test of its own: it writes the cases the browser build is checked against.
add_executable(parity_writer parity/parity_writer.cpp tests/slow_checker.cpp)
target_include_directories(parity_writer PRIVATE tests)
target_link_libraries(parity_writer PRIVATE frost_core GTest::gtest_main)

if(FROST_FUZZ)
  add_executable(trace_fuzz fuzz/trace_fuzz.cpp tests/slow_checker.cpp)
  target_include_directories(trace_fuzz PRIVATE tests)
  target_link_libraries(trace_fuzz PRIVATE frost_core)
  target_link_options(trace_fuzz PRIVATE -fsanitize=fuzzer)

  add_executable(wal_fuzz fuzz/wal_fuzz.cpp)
  target_include_directories(wal_fuzz PRIVATE tests)
  target_link_libraries(wal_fuzz PRIVATE frost_core)
  target_link_options(wal_fuzz PRIVATE -fsanitize=fuzzer)
endif()
