#include "frostline/scenarios.hpp"

#include <map>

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

// The bigger ring. Victim, then layers of 3, 12, 6 and 4 mules, 8 shops and 2 wholesalers.
// Base time 2026-12-01 09:10 IST, ids from 710000000001.
class Ring {
 public:
  Scenario build() {
    open(kVictim, 600'000);
    for (int i = 0; i < 25; ++i) open(mule(i), 1'000 + int64_t(rng_.below(4'001)));
    for (int i = 0; i < 8; ++i) open(shop(i), 20'000 + int64_t(rng_.below(60'001)));
    for (int i = 0; i < 2; ++i) open(wholesaler(i), 500'000);

    for (int j = 0; j < 3; ++j) s_.reports.push_back(pay(1, kVictim, l1(j), rs(160'000)));
    for (int j = 0; j < 3; ++j) {
      for (int k = 0; k < 4; ++k) pay(2, l1(j), l2(4 * j + k), rs(38'400));
    }
    for (int i = 0; i < 12; ++i) {
      pay(3, l2(i), l3(i % 6), rs(15'000));
      pay(3, l2(i), kCash, rs(6'000));
      pay(3, l2(i), shop(i % 8), rs(1'200 + 100 * i));
    }
    for (int i = 0; i < 6; ++i) {
      pay(4, l3(i), l4(i % 4), rs(18'000));
      pay(4, l3(i), kCash, rs(7'000));
      pay(4, l3(i), shop((i + 3) % 8), rs(1'500));
    }
    for (int i = 0; i < 8; ++i) {
      const Paise part = balance_[shop(i)] * 30 / 100;
      pay(5, shop(i), wholesaler(i % 2), part / 100 * 100);  // whole rupees, rounded down
    }
    for (int i = 0; i < 4; ++i) pay(6, l4(i), kCash, rs(12'000));
    s_.complaintOrder = s_.reports;
    s_.watch = shop(0);
    return s_;
  }

 private:
  static constexpr AcctNo kVictim = 910'000;
  static AcctNo mule(int i) { return kVictim + 1 + AcctNo(i); }  // all four layers in a row
  static AcctNo l1(int i) { return mule(i); }
  static AcctNo l2(int i) { return mule(3 + i); }
  static AcctNo l3(int i) { return mule(15 + i); }
  static AcctNo l4(int i) { return mule(21 + i); }
  static AcctNo shop(int i) { return kVictim + 26 + AcctNo(i); }
  static AcctNo wholesaler(int i) { return kVictim + 34 + AcctNo(i); }

  void open(AcctNo who, int64_t rupees) {
    balance_[who] = rs(rupees);
    s_.payments.push_back({{709'000'000'001 + (who - kVictim), kExternal, who, rs(rupees),
                            istTime(kDay1Dec2026, 8, 0)}, 1});
  }

  // Each payment is 20 to 90 seconds after the one before it.
  PayId pay(int step, AcctNo from, AcctNo to, Paise amount) {
    if (next_ != kFirstId) clock_ += (20 + TimeMs(rng_.below(71))) * 1000;
    balance_[from] -= amount;
    if (to != kCash) balance_[to] += amount;
    s_.payments.push_back({{next_, from, to, amount, clock_}, step});
    return next_++;
  }

  static constexpr PayId kFirstId = 710'000'000'001;
  Scenario s_;
  Rng rng_{42};
  std::map<AcctNo, Paise> balance_;
  TimeMs clock_ = istTime(kDay1Dec2026, 9, 10);
  PayId next_ = kFirstId;
};

}  // namespace

Scenario scenario(std::string_view name) {
  if (name == "asha") return asha();
  if (name == "ring") return Ring().build();
  if (name == "official-1") return official1();
  if (name == "official-2") return official2();
  return {};
}

std::vector<Payment> scenarioPayments(std::string_view name, int step) {
  std::vector<Payment> out;
  for (const ScenarioPayment& p : scenario(name).payments) {
    if (step == 0 || p.step <= step) out.push_back(p.pay);
  }
  return out;
}

}  // namespace frost
