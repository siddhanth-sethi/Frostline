// Task 3.3: the four named stories, with the numbers of ENGINE E3.
#include <gtest/gtest.h>

#include <algorithm>
#include <set>

#include "examples.hpp"
#include "frostline/ledger.hpp"
#include "frostline/scenarios.hpp"

using namespace frost;

namespace {

Ledger load(std::string_view name, int step = 0) {
  Ledger ledger;
  for (const Payment& p : scenarioPayments(name, step)) ledger.add(p);
  return ledger;
}

constexpr AcctNo kRing = 910'000;
bool isShop(AcctNo a) { return a >= kRing + 26 && a <= kRing + 33; }
bool isWholesaler(AcctNo a) { return a == kRing + 34 || a == kRing + 35; }

}  // namespace

TEST(Scenario, TheRingFollowsThreeReportedPaymentsThrough35Accounts) {
  Ledger ledger = load("ring");
  const Scenario s = scenario("ring");
  const TraceResult r = trace(ledger, {Rule::VictimsFirst, s.reports});
  ASSERT_EQ(r.error, "");
  ASSERT_EQ(s.reports.size(), 3u);
  EXPECT_EQ(r.followed, (std::vector<Paise>{16000000, 16000000, 16000000}));  // 4,80,000
  EXPECT_EQ(r.withdrawn[0] + r.withdrawn[1] + r.withdrawn[2], 16200000);      // 1,62,000
  Paise held = 0, wholesalers = 0;
  size_t shops = 0;
  for (const TracedAccount& a : r.accounts) {
    held += a.stolen;
    EXPECT_GE(a.balance, a.stolen);
    if (isShop(a.no)) { ++shops; EXPECT_EQ(a.stolen, 0) << "shop " << a.no; }
    if (isWholesaler(a.no)) wholesalers += a.stolen;
  }
  EXPECT_EQ(held, 31800000);        // 3,18,000
  EXPECT_EQ(wholesalers, 3000000);  // 30,000
  EXPECT_EQ(shops, 8u);
  EXPECT_EQ(r.accounts.size(), 35u);
}

TEST(Scenario, TheRingNeverOverdrawsAndSpacesPaymentsTwentyToNinetySecondsApart) {
  const Scenario s = scenario("ring");
  std::map<AcctNo, Paise> balance;
  TimeMs last = 0;
  PayId id = 710'000'000'001;
  for (const ScenarioPayment& sp : s.payments) {
    const Payment& p = sp.pay;
    if (p.from != kExternal) {
      ASSERT_GE(balance[p.from] -= p.amount, 0) << "payment " << p.id;
      EXPECT_EQ(p.id, id++);
      if (last) {
        EXPECT_GE(p.ts - last, 20'000);
        EXPECT_LE(p.ts - last, 90'000);
      } else {
        EXPECT_EQ(p.ts, istTime(kDay1Dec2026, 9, 10));
      }
      last = p.ts;
    }
    if (p.to != kCash) balance[p.to] += p.amount;
  }
}

TEST(Scenario, AshaArrivesInThreeSteps) {
  const Scenario s = scenario("asha");
  auto holds = [&](int step) {
    Ledger ledger = load("asha", step);
    return trace(ledger, {Rule::VictimsFirst, s.reports});
  };
  EXPECT_EQ(holds(1).accounts.size(), 1u);
  EXPECT_EQ(holds(2).accounts.size(), 4u);
  EXPECT_EQ(holds(2).withdrawn, std::vector<Paise>{0});
  EXPECT_EQ(holds(3).withdrawn, std::vector<Paise>{2000000});
}

// "Within 14 minutes, all 50,000 could still be held."
TEST(Scenario, ReportedWithinThirteenMinutesEveryRupeeIsStillThere) {
  Ledger ledger = load("asha");
  const Scenario s = scenario("asha");
  const TimeMs base = istTime(kDay1Dec2026, 9, 5);
  for (int minutes : {0, 5, 13, 14, 20}) {
    const TraceResult r = trace(ledger, {Rule::VictimsFirst, s.reports, base + minutes * 60'000});
    Paise held = 0;
    for (const TracedAccount& a : r.accounts) held += a.stolen;
    EXPECT_EQ(held, minutes < 14 ? 5000000 : 3000000) << minutes;
  }
}

TEST(Scenario, RunningOneTwiceChangesNothing) {
  for (std::string_view name : {"asha", "ring", "official-1", "official-2"}) {
    Ledger ledger = load(name);
    const uint64_t hash = ledger.stateHash();
    const uint64_t count = ledger.paymentCount();
    ASSERT_GT(count, 0u) << name;
    for (const Payment& p : scenarioPayments(name, 0)) EXPECT_EQ(ledger.add(p), AddResult::Duplicate);
    EXPECT_EQ(ledger.stateHash(), hash);
    EXPECT_EQ(ledger.paymentCount(), count);
  }
}

TEST(Scenario, IdsNeverClashBetweenStories) {
  std::set<PayId> ids;
  for (std::string_view name : {"asha", "ring", "official-1", "official-2"}) {
    for (const Payment& p : scenarioPayments(name, 0)) {
      EXPECT_TRUE(ids.insert(p.id).second) << name << " " << p.id;
      EXPECT_LT(p.id, 500'000'000'000u + (p.id >= 600'000'000'000u ? 500'000'000'000u : 0));
    }
  }
  EXPECT_TRUE(scenario("nothing").payments.empty());
  EXPECT_TRUE(scenarioPayments("nothing", 0).empty());
}
