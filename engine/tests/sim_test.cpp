// TESTING T6: the simulator.
#include <gtest/gtest.h>

#include <algorithm>
#include <map>
#include <vector>

#include "frostline/ledger.hpp"
#include "frostline/scenarios.hpp"
#include "frostline/sim.hpp"

using namespace frost;

namespace {

struct Run {
  std::vector<Payment> arrivals;  // in the order they were added, openings first
  uint64_t rolls = 0, shopRolls = 0;
};

Run simulate(size_t count, uint32_t accounts = kSimAccounts, uint64_t seed = 42) {
  Simulator sim(accounts, seed);
  Run run;
  run.arrivals = sim.openings();
  for (size_t i = 0; i < count; ++i) run.arrivals.push_back(sim.next());
  sim.flush(run.arrivals);
  run.rolls = sim.rolls();
  run.shopRolls = sim.shopRolls();
  return run;
}

uint64_t hashOf(const std::vector<Payment>& pays) {
  Ledger ledger;
  for (const Payment& p : pays) ledger.add(p);
  return ledger.stateHash();
}

const Run& million() {
  static const Run run = simulate(1'000'000);
  return run;
}

}  // namespace

TEST(Sim, AMillionPaymentsNeverOverdrawAnAccount) {
  std::vector<Payment> pays = million().arrivals;
  ASSERT_GE(pays.size(), 1'000'000u);
  std::sort(pays.begin(), pays.end(), [](const Payment& a, const Payment& b) { return keyOf(a) < keyOf(b); });
  std::map<AcctNo, Paise> balance;
  Paise external = 0, cash = 0;
  Ledger ledger;
  for (const Payment& p : pays) {
    ASSERT_GT(p.amount, 0);
    ASSERT_NE(p.from, p.to);
    ASSERT_EQ(ledger.add(p), AddResult::Added);  // ids never repeat
    if (p.from == kExternal) external += p.amount;
    else ASSERT_GE(balance[p.from] -= p.amount, 0) << "payment " << p.id;
    if (p.to == kCash) cash += p.amount;
    else balance[p.to] += p.amount;
  }
  Paise total = 0;
  for (const auto& [account, value] : balance) total += value;
  EXPECT_EQ(total, external - cash);
}

TEST(Sim, ShopPurchasesAreAboutSixtyTwoPercentOfRolls) {
  const double share = double(million().shopRolls) / double(million().rolls);
  EXPECT_NEAR(share, 0.626, 0.005);
}

TEST(Sim, TheSameSeedGivesTheSameLedger) {
  EXPECT_EQ(hashOf(simulate(50'000).arrivals), hashOf(simulate(50'000).arrivals));
  EXPECT_NE(hashOf(simulate(50'000).arrivals), hashOf(simulate(50'000, kSimAccounts, 43).arrivals));
}

TEST(Sim, AccountsFollowTheMixAndStartAnHourEarly) {
  Simulator sim(200, 1);
  const std::vector<Payment> open = sim.openings();
  ASSERT_EQ(open.size(), 200u);
  for (const Payment& p : open) {
    ASSERT_EQ(p.from, kExternal);
    ASSERT_EQ(p.ts, kSimStart - 3'600'000);
    ASSERT_EQ(p.amount % 100, 0);  // whole rupees
    const uint64_t kind = (p.to - 1'000'000) % 100;
    const Paise rupees = p.amount / 100;
    if (kind <= 84) { EXPECT_GE(rupees, 2'000); EXPECT_LE(rupees, 50'000); }
    else if (kind <= 96) { EXPECT_GE(rupees, 10'000); EXPECT_LE(rupees, 100'000); }
    else if (kind <= 98) { EXPECT_GE(rupees, 200'000); EXPECT_LE(rupees, 1'000'000); }
    else { EXPECT_GE(rupees, 1'000'000); EXPECT_LE(rupees, 5'000'000); }
  }
}

TEST(Sim, PaymentsArriveNineThousandFiveHundredASecond) {
  Simulator sim;
  Payment first = sim.next();
  EXPECT_EQ(first.id, 600'000'000'001u);
  EXPECT_EQ(first.ts, kSimStart);
  Payment p{};
  for (int i = 1; i < 190; ++i) p = sim.next();
  EXPECT_EQ(p.ts, kSimStart + 19);  // payment 189: 189 * 1000 / 9500
}

TEST(Sim, ResumingCarriesOnWithTheSamePaymentsItWouldHaveMade) {
  Simulator whole(200, 9), resumed(200, 9);
  std::vector<Payment> expected;
  for (int i = 0; i < 3000; ++i) expected.push_back(whole.next());
  resumed.resume(1000);
  EXPECT_EQ(resumed.rolls(), 1000u);
  const Payment first = resumed.next();
  EXPECT_EQ(first.id, kSimFirstPayment + 1000);
  const auto same = std::find_if(expected.begin(), expected.end(), [&](const Payment& p) { return p.id == first.id; });
  ASSERT_NE(same, expected.end());
  EXPECT_EQ(hashPayment(first), hashPayment(*same));
  resumed.resume(10);  // never goes back
  EXPECT_GT(resumed.next().id, first.id);
}

TEST(Sim, FindsHowFarASavedSimulationGot) {
  for (int count : {0, 1, 2, 199, 200, 201, 5000}) {
    Simulator sim(200, 9);
    Ledger ledger;
    for (int i = 0; i < count; ++i) ledger.add(sim.next());
    const uint64_t far = simulatedSoFar(ledger);
    // Never short by more than a probe, and never far past what was made.
    EXPECT_GE(far + 2, sim.rolls() > 3 ? sim.rolls() - 3 : 0) << count;
    EXPECT_LE(far, sim.rolls() + 2) << count;
    if (count == 0) { EXPECT_EQ(far, 0u); }
  }
}

TEST(Sim, RoundsTheAccountCountToWholeHundreds) {
  EXPECT_EQ(Simulator(250, 1).openings().size(), 200u);
  EXPECT_EQ(Simulator(7, 1).openings().size(), 100u);
}
