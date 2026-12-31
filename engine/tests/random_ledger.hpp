#pragma once
// Random ledgers for the tests. No account ever pays out more than it holds, and ids leave
// gaps so a test can slip a payment in right after another one.
#include <algorithm>
#include <map>
#include <vector>

#include "frostline/trace.hpp"

namespace frost::test {

struct RandomLedger {
  std::vector<Payment> pays;  // in key order
  TraceRequest request;
};

inline RandomLedger randomLedger(uint64_t seed) {
  Rng rng(seed);
  RandomLedger out;
  const uint64_t accounts = 5 + rng.below(36);
  const size_t count = 20 + size_t(rng.below(381));
  std::map<AcctNo, Paise> balance;
  TimeMs ts = 1'000'000;
  auto account = [&] { return AcctNo(10 + rng.below(accounts)); };
  // Small amounts matter: they exercise the under-one-rupee rule.
  auto amount = [&](Paise most) {
    const uint64_t kind = rng.below(10);
    const Paise cap = kind < 2 ? 150 : kind < 4 ? 2'000 : 1'000'000;
    return 1 + Paise(rng.below(uint64_t(std::min(most, cap))));
  };
  std::vector<uint64_t> ids(count);
  for (size_t i = 0; i < count; ++i) ids[i] = 10 * (i + 1);
  for (size_t i = count; i > 1; --i) std::swap(ids[i - 1], ids[rng.below(i)]);

  // Timestamps come first, so that several payments can share one and ids decide the order.
  std::vector<Key> keys(count);
  for (size_t i = 0; i < count; ++i) {
    ts += TimeMs(rng.below(3));
    keys[i] = {ts, ids[i]};
  }
  std::sort(keys.begin(), keys.end());

  for (const Key& k : keys) {
    AcctNo from = account();
    AcctNo to = rng.below(12) == 0 ? kCash : account();
    if (from == to) to = 10 + (from - 10 + 1) % accounts;
    Paise value = 0;
    if (balance[from] == 0 || rng.below(6) == 0) {
      to = from;  // fund the account instead
      from = kExternal;
      value = amount(1'000'000);
    } else {
      value = rng.below(4) == 0 ? balance[from] : amount(balance[from]);
      balance[from] -= value;
    }
    if (!isSink(to)) balance[to] += value;
    out.pays.push_back({k.id, from, to, value, k.ts});
  }

  const size_t reports = 1 + size_t(rng.below(5));
  while (out.request.reports.size() < std::min(reports, count)) {
    const PayId id = out.pays[rng.below(count)].id;
    auto& r = out.request.reports;
    if (std::find(r.begin(), r.end(), id) == r.end()) r.push_back(id);
  }
  if (rng.below(2) == 0) out.request.asOf = out.pays[rng.below(count)].ts;
  return out;
}

}  // namespace frost::test
