#include "frostline/scenarios.hpp"

namespace frost {
namespace {

constexpr TimeMs kMinute = 60'000;
constexpr TimeMs kDayMs = 86'400'000;
constexpr Paise rs(int64_t rupees) { return rupees * 100; }

// A victim paying into account 920001, funded from EXTERNAL one day earlier.
void victimPays(Scenario& s, PayId fundId, PayId id, AcctNo victim, AcctNo to, Paise amount, TimeMs ts) {
  s.payments.push_back({{fundId, kExternal, victim, amount, ts - kDayMs}, 1});
  s.payments.push_back({{id, victim, to, amount, ts}, 1});
}

// Official example 1. Account 920001, opening balance 873.00 on 14 Dec 10:00.
Scenario official1() {
  Scenario s;
  s.watch = 920001;
  auto at = [](int h, int m) { return istTime(kDay15Dec2024, h, m); };
  s.payments.push_back({{100000000001, kExternal, 920001, rs(873), istTime(kDay15Dec2024 - 1, 10, 0)}, 1});
  victimPays(s, 100000000101, 100000000002, 920011, 920001, rs(97000), at(13, 2));
  s.payments.push_back({{100000000003, 920001, 920021, rs(97000), at(13, 9)}, 1});
  victimPays(s, 100000000102, 100000000004, 920012, 920001, rs(58000), at(14, 17));
  s.payments.push_back({{100000000005, 920001, 920022, rs(50000), at(14, 22)}, 1});
  victimPays(s, 100000000103, 100000000006, 920013, 920001, rs(150000), at(15, 11));
  s.reports = {100000000002, 100000000004, 100000000006};         // A, B, C
  s.complaintOrder = {100000000004, 100000000002, 100000000006};  // B, A, C
  return s;
}

// Official example 2. Account 930001, opening balance 0.
Scenario official2() {
  Scenario s;
  s.watch = 930001;
  auto at = [](int h, int m) { return istTime(kDay15Dec2024, h, m); };
  victimPays(s, 200000000101, 200000000001, 930011, 930001, rs(85326), at(12, 20));
  victimPays(s, 200000000102, 200000000002, 930012, 930001, rs(38443), at(12, 51));
  victimPays(s, 200000000103, 200000000003, 930013, 930001, rs(50000), at(13, 23));
  victimPays(s, 200000000104, 200000000004, 930014, 930001, rs(50000), at(13, 55));
  victimPays(s, 200000000105, 200000000005, 930015, 930001, rs(30000), at(14, 30));
  s.payments.push_back({{200000000006, 930001, 930021, rs(47226), at(15, 6)}, 1});
  s.reports = {200000000001, 200000000002, 200000000003, 200000000004, 200000000005};  // V W X Y Z
  s.complaintOrder = {200000000003, 200000000001, 200000000004, 200000000005, 200000000002};
  return s;
}

// The demo story. Base time 2026-12-01 09:05 IST.
Scenario asha() {
  Scenario s;
  s.watch = 900003;
  const TimeMs open = istTime(kDay1Dec2026, 8, 0);
  const TimeMs base = istTime(kDay1Dec2026, 9, 5);
  constexpr AcctNo kAsha = 900000, kMule1 = 900001, kMule2 = 900002, kRavi = 900003, kWholesaler = 900004;
  s.payments = {
      {{700000000101, kExternal, kAsha, rs(80000), open}, 1},
      {{700000000102, kExternal, kMule2, rs(5000), open}, 1},
      {{700000000103, kExternal, kRavi, rs(18000), open}, 1},
      {{700000000104, kExternal, kWholesaler, rs(120000), open}, 1},
      {{700000000001, kAsha, kMule1, rs(50000), base}, 1},
      {{700000000002, kMule1, kMule2, rs(30000), base + 3 * kMinute}, 2},
      {{700000000003, kMule1, kRavi, rs(900), base + 5 * kMinute}, 2},
      {{700000000004, kRavi, kWholesaler, rs(10000), base + 9 * kMinute}, 2},
      {{700000000005, kMule2, kCash, rs(20000), base + 14 * kMinute}, 3},
  };
  s.reports = s.complaintOrder = {700000000001};
  return s;
}

}  // namespace

Scenario scenario(std::string_view name) {
  if (name == "asha") return asha();
  if (name == "official-1") return official1();
  if (name == "official-2") return official2();
  return {};
}

}  // namespace frost
