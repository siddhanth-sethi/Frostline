#pragma once
#include <cstdint>

namespace frost {

// Money is whole paise. 1 rupee = 100 paise. Never floating point.
using Paise = int64_t;
using TimeMs = int64_t;
using AcctNo = uint64_t;
using AcctIdx = uint32_t;
using PayId = uint64_t;
using PayIdx = uint32_t;

// Money that reaches one of these accounts has left the system, so a trail stops there.
inline constexpr AcctNo kCash = 1;      // taken out as cash
inline constexpr AcctNo kExternal = 2;  // source of opening balances
inline bool isSink(AcctNo a) { return a == kCash || a == kExternal; }

struct Payment {
  PayId id;
  AcctNo from;
  AcctNo to;
  Paise amount;
  TimeMs ts;
};  // 40 bytes

// The one order of payments: time, then id. Arrival order never matters.
struct Key {
  TimeMs ts;
  PayId id;
};
inline bool operator<(const Key& a, const Key& b) { return a.ts != b.ts ? a.ts < b.ts : a.id < b.id; }
inline bool operator==(const Key& a, const Key& b) { return a.ts == b.ts && a.id == b.id; }
inline Key keyOf(const Payment& p) { return {p.ts, p.id}; }

enum class Rule : uint8_t { VictimsFirst, OldestFirst, Proportional };
enum class AddResult : uint8_t { Added, Duplicate, BadAmount, SameAccount, BadId };

// The mixing step of splitmix64.
inline uint64_t mix(uint64_t x) {
  x += 0x9e3779b97f4a7c15ULL;
  x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9ULL;
  x = (x ^ (x >> 27)) * 0x94d049bb133111ebULL;
  return x ^ (x >> 31);
}

inline uint64_t hashPayment(const Payment& p) {
  uint64_t h = mix(p.id);
  h = mix(h ^ p.from);
  h = mix(h ^ p.to);
  h = mix(h ^ uint64_t(p.amount));
  return mix(h ^ uint64_t(p.ts));
}

// Same results on every platform.
struct Rng {
  uint64_t s;
  explicit Rng(uint64_t seed) : s(seed) {}
  uint64_t next() {
    uint64_t r = mix(s);
    s += 0x9e3779b97f4a7c15ULL;
    return r;
  }
  uint64_t below(uint64_t n) { return uint64_t((unsigned __int128)next() * n >> 64); }
};

}  // namespace frost
