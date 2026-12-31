#include <gtest/gtest.h>

#include <numeric>

#include "examples.hpp"
#include "frostline/ledger.hpp"
#include "slow_checker.hpp"
#include "stories.hpp"

using namespace frost;

namespace {

TraceResult fastTrace(const std::vector<Payment>& pays, const TraceRequest& req) {
  Ledger ledger;
  for (const Payment& p : pays) ledger.add(p);
  return trace(ledger, req);
}

const std::vector<Rule> kWalkRules = {Rule::VictimsFirst, Rule::Proportional};
const std::vector<Rule> kAllRules = {Rule::VictimsFirst, Rule::OldestFirst, Rule::Proportional};

}  // namespace

TEST(Trace, OfficialExample1) { test::expectOfficialExample1(fastTrace); }
TEST(Trace, OfficialExample2) { test::expectOfficialExample2(fastTrace); }
TEST(Trace, AshaStory) { test::expectAshaStory(fastTrace); }
TEST(Trace, SmallStories) { test::expectStories(fastTrace, kAllRules); }
TEST(SlowChecker, SmallStories) { test::expectStories(test::slowTrace, kAllRules); }

// Story 17: stopping early leaves the money where it got to, and the totals still add up.
TEST(Trace, StopsAtTheEventLimitAndStillAddsUp) {
  test::Story s;
  s.scam(test::kV, 1000, 100);
  for (AcctNo a = 1000; a < 1999; ++a) s.pay(a, a + 1, 100);
  for (Rule rule : kAllRules) {
    Ledger ledger;
    for (const Payment& p : s.pays) ledger.add(p);
    const TraceResult r = trace(ledger, {rule, s.reports, kNoAsOf, 1});
    EXPECT_TRUE(r.truncated);
    EXPECT_EQ(r.events, 1u);
    Paise held = 0;
    for (const TracedAccount& a : r.accounts) held += a.stolen;
    EXPECT_EQ(held + r.withdrawn[0], r.followed[0]);
    EXPECT_EQ(held, test::rupees(100));
  }
}

TEST(Trace, RefusesABadRequest) {
  Ledger ledger;
  for (PayId id = 1; id <= 70; ++id) ledger.add({id, 10, 20, 100, TimeMs(id)});
  auto error = [&](std::vector<PayId> reports) { return trace(ledger, {Rule::VictimsFirst, reports}).error; };
  EXPECT_EQ(error({}), "no_reports");
  std::vector<PayId> many(65);
  std::iota(many.begin(), many.end(), 1);
  EXPECT_EQ(error(many), "too_many_reports");
  many.pop_back();
  EXPECT_EQ(error(many), "");
  EXPECT_EQ(error({1, 2, 1}), "duplicate_report");
  EXPECT_EQ(error({1, 999}), "unknown_payment");
  EXPECT_TRUE(trace(ledger, {Rule::VictimsFirst, {1, 999}}).accounts.empty());
}

TEST(Trace, AReportLaterThanAsOfFollowsNothing) {
  Ledger ledger;
  ledger.add({1, 10, 20, 500, 100});
  ledger.add({2, 11, 20, 700, 900});
  for (Rule rule : kAllRules) {
    const TraceResult r = trace(ledger, {rule, {1, 2}, 500});
    ASSERT_EQ(r.error, "");
    EXPECT_EQ(r.followed, (std::vector<Paise>{500, 0}));
    ASSERT_EQ(r.accounts.size(), 1u);
    EXPECT_EQ(r.accounts[0].stolen, 500);
  }
}

// Accounts come by layer, then most stolen, then number; payments by time, then id.
TEST(Trace, ListsItsAnswerInAFixedOrder) {
  test::Story s;
  s.scam(test::kV, 100, 100);
  s.pay(100, 300, 20);
  s.pay(100, 200, 30);
  s.pay(100, 250, 20);
  const TraceResult r = fastTrace(s.pays, {Rule::VictimsFirst, s.reports});
  std::vector<AcctNo> order;
  for (const TracedAccount& a : r.accounts) order.push_back(a.no);
  EXPECT_EQ(order, (std::vector<AcctNo>{100, 200, 250, 300}));
  for (size_t i = 1; i < r.payments.size(); ++i) {
    EXPECT_LT(keyOf(r.payments[i - 1].pay), keyOf(r.payments[i].pay));
  }
}

// Money an earlier victim's trail already carries into a reported payment stays theirs, even
// when it arrives in more than one piece.
TEST(Trace, OldestFirstSharesAReportedPaymentBetweenItsVictims) {
  test::Story s;
  s.scam(test::kV, 100, 40);
  s.has(100, 10);
  s.scam(test::kV2, 100, 30);
  s.reports.push_back(s.pay(100, 200, 80));
  const TraceResult r = fastTrace(s.pays, {Rule::OldestFirst, s.reports});
  EXPECT_EQ(r.followed, test::paise({40, 30, 10}));
  EXPECT_EQ(test::holds(r, 200), test::paise({40, 30, 10}));
}

// The limit can fall in the middle of an oldest_first walk; nothing is lost or counted twice.
TEST(Trace, OldestFirstKeepsQueuedMoneyWhenItStopsEarly) {
  test::Story s;
  s.scam(test::kV, 100, 90);
  s.scam(test::kV2, 101, 60);
  s.pay(100, 200, 30);
  s.pay(100, 201, 30);
  s.pay(100, kCash, 30);
  s.pay(101, 200, 60);
  // The whole walk is 7 steps: 2 reports, then ranges at accounts 100, 200, 201, 101 and 200.
  for (uint64_t limit = 0; limit <= 9; ++limit) {
    Ledger ledger;
    for (const Payment& p : s.pays) ledger.add(p);
    const TraceResult r = trace(ledger, {Rule::OldestFirst, s.reports, kNoAsOf, limit});
    SCOPED_TRACE(limit);
    for (size_t v = 0; v < 2; ++v) {
      Paise held = 0;
      for (const TracedAccount& a : r.accounts) held += a.byReport[v];
      EXPECT_EQ(held + r.withdrawn[v], r.followed[v]);
    }
    EXPECT_LE(r.events, limit);
    EXPECT_EQ(r.truncated, limit < 7);
  }
}
