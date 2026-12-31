#pragma once
// The load generator's payments: payment i depends only on (seed, i), so anyone can work out
// which payments the first n were, and what their hash is (SERVER S7).
#include "frostline/types.hpp"

namespace frost {

inline constexpr PayId kLoadFirstId = 800'000'000'000;
inline constexpr AcctNo kLoadFirstAccount = 3'000'000;
inline constexpr uint64_t kLoadAccounts = 20'000;

inline Payment loadPayment(uint64_t seed, uint64_t i) {
  Rng rng(mix(seed) ^ mix(i));
  const uint64_t from = rng.below(kLoadAccounts);
  const uint64_t to = (from + 1 + rng.below(kLoadAccounts - 1)) % kLoadAccounts;
  return {kLoadFirstId + i + 1, kLoadFirstAccount + from, kLoadFirstAccount + to,
          Paise(1 + rng.below(100'000)), TimeMs(1'796'000'000'000 + i / 10)};
}

// The state hash of a ledger holding exactly the first n of them.
inline uint64_t loadHash(uint64_t seed, uint64_t n) {
  uint64_t h = 0;
  for (uint64_t i = 0; i < n; ++i) h ^= hashPayment(loadPayment(seed, i));
  return h;
}

}  // namespace frost
