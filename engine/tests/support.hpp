#pragma once
// Shared helpers for random tests: every failure says how to repeat it.
#include <cstdint>
#include <cstdlib>
#include <string>

namespace frost::test {

// FROST_SEED=n runs only that seed. FROST_RUNS=n changes how many seeds are tried.
inline uint64_t envNumber(const char* name, uint64_t fallback) {
  const char* v = std::getenv(name);
  return v && *v ? std::strtoull(v, nullptr, 10) : fallback;
}

template <class Fn>
void forSeeds(uint64_t runs, Fn fn) {
  if (std::getenv("FROST_SEED")) { fn(envNumber("FROST_SEED", 0)); return; }
  runs = envNumber("FROST_RUNS", runs);
  for (uint64_t seed = 1; seed <= runs; ++seed) {
    if (!fn(seed)) return;
  }
}

inline std::string repeatWith(uint64_t seed, const char* filter) {
  return "seed " + std::to_string(seed) + ". Repeat with: FROST_SEED=" + std::to_string(seed) +
         " <build>/engine_tests --gtest_filter=" + filter;
}

}  // namespace frost::test
