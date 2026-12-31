#include <gtest/gtest.h>

#include <limits>
#include <vector>

#include "frostline/ledger.hpp"

using namespace frost;

namespace {
constexpr AcctNo A = 100, B = 200, C = 300;
constexpr TimeMs kForever = std::numeric_limits<TimeMs>::max();

// A receives 1000 then 500. A pays out 300 (t=20), 800 (t=40) and 400 (t=60).
struct Books {
  Ledger ledger;
  Books() {
    ledger.add({1, kExternal, A, 1000, 10});
    ledger.add({2, A, B, 300, 20});
    ledger.add({3, C, A, 500, 30});
    ledger.add({4, A, C, 800, 40});
    ledger.add({5, A, B, 400, 60});
  }
  std::vector<PayId> ids(const std::vector<Outflow>& v) {
    std::vector<PayId> out;
    for (const Outflow& o : v) out.push_back(o.pay.id);
    return out;
  }
};
using Ids = std::vector<PayId>;
}  // namespace

TEST(Reader, ListsPaymentsOutAfterAKeyUpToATimeAndALimit) {
  Books b;
  std::vector<Outflow> out;
  b.ledger.outflowsAfter(A, {std::numeric_limits<TimeMs>::min(), 0}, kForever, 32, false, out);
  EXPECT_EQ(b.ids(out), (Ids{2, 4, 5}));
  EXPECT_EQ(out[1].cumBefore, 300);
  EXPECT_EQ(out[2].cumBefore, 1100);
  b.ledger.outflowsAfter(A, {20, 2}, kForever, 32, false, out);  // strictly after the key
  EXPECT_EQ(b.ids(out), (Ids{4, 5}));
  b.ledger.outflowsAfter(A, {0, 0}, 40, 32, false, out);  // nothing after asOf
  EXPECT_EQ(b.ids(out), (Ids{2, 4}));
  b.ledger.outflowsAfter(A, {0, 0}, kForever, 1, false, out);
  EXPECT_EQ(b.ids(out), (Ids{2}));
  b.ledger.outflowsAfter(999, {0, 0}, kForever, 32, false, out);
  EXPECT_TRUE(out.empty());
}

TEST(Reader, GivesTheBalanceBeforeEachPaymentOnlyWhenAsked) {
  Books b;
  std::vector<Outflow> out;
  b.ledger.outflowsAfter(A, {0, 0}, kForever, 32, true, out);
  EXPECT_EQ(out[0].balanceBefore, 1000);
  EXPECT_EQ(out[1].balanceBefore, 1200);  // 1000 - 300 + 500
  EXPECT_EQ(out[2].balanceBefore, 400);
  b.ledger.outflowsAfter(A, {0, 0}, kForever, 32, false, out);
  EXPECT_EQ(out[0].balanceBefore, 0);
}

TEST(Reader, FindsThePaymentsThatUsedARangeOfMoney) {
  Books b;
  std::vector<Outflow> out;
  b.ledger.outflowsInRange(A, 0, 1, kForever, out);
  EXPECT_EQ(b.ids(out), (Ids{2}));
  b.ledger.outflowsInRange(A, 299, 301, kForever, out);
  EXPECT_EQ(b.ids(out), (Ids{2, 4}));
  b.ledger.outflowsInRange(A, 300, 1100, kForever, out);
  EXPECT_EQ(b.ids(out), (Ids{4}));
  b.ledger.outflowsInRange(A, 1099, 5000, kForever, out);
  EXPECT_EQ(b.ids(out), (Ids{4, 5}));
  b.ledger.outflowsInRange(A, 1100, 1500, 59, out);  // the last payment is after asOf
  EXPECT_TRUE(out.empty());
  b.ledger.outflowsInRange(A, 1500, 1600, kForever, out);  // money not spent yet
  EXPECT_TRUE(out.empty());
  b.ledger.outflowsInRange(A, 500, 500, kForever, out);  // an empty range
  EXPECT_TRUE(out.empty());
}

TEST(Reader, SaysWhereAnIncomingPaymentStartsOnTheMoneyLine) {
  Books b;
  EXPECT_EQ(b.ledger.inflowStart(A, {10, 1}), 0);
  EXPECT_EQ(b.ledger.inflowStart(A, {30, 3}), 1000);
  EXPECT_EQ(b.ledger.inflowStart(B, {60, 5}), 300);
  EXPECT_EQ(b.ledger.inflowStart(999, {60, 5}), 0);
}

TEST(Reader, WorksThroughTheInterfaceTheTracerUses) {
  Books b;
  LedgerReader& reader = b.ledger;
  Payment p{};
  EXPECT_TRUE(reader.findPayment(4, p));
  EXPECT_EQ(p.to, C);
  EXPECT_EQ(reader.balanceAt(A, kForever), 0);
}

TEST(Reader, GivesTotalsInAndOutUpToATime) {
  Books b;
  EXPECT_EQ(b.ledger.totalsAt(A, kForever), (std::pair<Paise, Paise>{1500, 1500}));
  EXPECT_EQ(b.ledger.totalsAt(A, 30), (std::pair<Paise, Paise>{1500, 300}));
  EXPECT_EQ(b.ledger.totalsAt(999, 30), (std::pair<Paise, Paise>{0, 0}));
}
