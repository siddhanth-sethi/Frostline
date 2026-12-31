// TESTING T5: random ledgers. The fast tracer must equal the slow one, the totals must add
// up, and changes that cannot matter must not change the answer.
#include <gtest/gtest.h>

#include <algorithm>
#include <set>

#include "frostline/ledger.hpp"
#include "random_ledger.hpp"
#include "same.hpp"
#include "slow_checker.hpp"
#include "support.hpp"

using namespace frost;

namespace {

constexpr uint64_t kRuns = 3000;
const Rule kRules[] = {Rule::VictimsFirst, Rule::OldestFirst, Rule::Proportional};

TraceResult fast(const std::vector<Payment>& pays, const TraceRequest& req) {
  Ledger ledger;
  for (const Payment& p : pays) ledger.add(p);
  return trace(ledger, req);
}

std::vector<Payment> shuffled(std::vector<Payment> pays, uint64_t seed) {
  Rng rng(seed);
  for (size_t i = pays.size(); i > 1; --i) std::swap(pays[i - 1], pays[rng.below(i)]);
  return pays;
}

// Runs one check over many seeds and every rule.
template <class Check>
void overLedgers(const char* filter, Check check) {
  test::forSeeds(kRuns, [&](uint64_t seed) {
    const test::RandomLedger ledger = test::randomLedger(seed);
    for (Rule rule : kRules) {
      SCOPED_TRACE(test::repeatWith(seed, filter) + " rule " + std::to_string(int(rule)));
      TraceRequest req = ledger.request;
      req.rule = rule;
      check(ledger.pays, req, seed);
      if (::testing::Test::HasFailure()) return false;
    }
    return true;
  });
}

}  // namespace

TEST(Random, FastEqualsSlowAndAlwaysAddsUp) {
  uint64_t traced = 0, multiHop = 0, partial = 0;
  overLedgers("Random.FastEqualsSlow*", [&](const std::vector<Payment>& pays, const TraceRequest& req,
                                            uint64_t seed) {
    const TraceResult a = fast(shuffled(pays, seed), req);  // arrival order must not matter
    ASSERT_EQ(a.error, "");
    test::expectSame(a, test::slowTrace(pays, req));
    test::expectAddsUp(a);
    test::expectSame(a, fast(pays, req));
    traced += a.accounts.size();
    for (const TracedAccount& acct : a.accounts) {
      if (acct.layer > 2) ++multiHop;
      if (acct.stolen > 0 && acct.stolen < acct.balance) ++partial;
    }
  });
  // The ledgers must really exercise the rules, not only leave the money where it landed.
  if (!std::getenv("FROST_SEED")) {
    EXPECT_GT(traced, 5'000u);
    EXPECT_GT(multiHop, 1'000u);
    EXPECT_GT(partial, 1'000u);
  }
}

TEST(Random, RenumberingAccountsInTheSameOrderChangesNothing) {
  overLedgers("Random.Renumbering*", [](const std::vector<Payment>& pays, const TraceRequest& req,
                                        uint64_t) {
    auto rename = [](AcctNo a) { return isSink(a) ? a : a * 1000 + 7; };
    std::vector<Payment> renamed = pays;
    for (Payment& p : renamed) p = {p.id, rename(p.from), rename(p.to), p.amount, p.ts};
    TraceResult b = fast(renamed, req);
    for (TracedAccount& a : b.accounts) a.no = (a.no - 7) / 1000;
    test::expectSame(fast(pays, req), b);
  });
}

TEST(Random, MovingEveryTimeByOneDayChangesNothing) {
  overLedgers("Random.MovingEveryTime*", [](const std::vector<Payment>& pays, const TraceRequest& req,
                                            uint64_t) {
    std::vector<Payment> moved = pays;
    for (Payment& p : moved) p.ts += 86'400'000;
    TraceRequest later = req;
    if (later.asOf != kNoAsOf) later.asOf += 86'400'000;
    test::expectSame(fast(pays, req), fast(moved, later));
  });
}

TEST(Random, PaymentsBetweenUntouchedAccountsChangeNothing) {
  overLedgers("Random.PaymentsBetweenUntouched*", [](const std::vector<Payment>& pays,
                                                     const TraceRequest& req, uint64_t seed) {
    const TraceResult before = fast(pays, req);
    std::set<AcctNo> touched;
    for (const TracedAccount& a : before.accounts) touched.insert(a.no);
    std::vector<AcctNo> untouched;
    for (AcctNo a = 10; a < 60; ++a) {
      if (!touched.contains(a)) untouched.push_back(a);
    }
    if (untouched.size() < 2) return;
    Rng rng(seed + 7);
    std::vector<Payment> more = pays;
    for (PayId i = 0; i < 30; ++i) {
      const AcctNo from = untouched[rng.below(untouched.size())];
      AcctNo to = untouched[rng.below(untouched.size())];
      if (from == to) to = untouched[(rng.below(untouched.size() - 1) + 1 +
                                      (std::find(untouched.begin(), untouched.end(), from) - untouched.begin())) %
                                     untouched.size()];
      const TimeMs ts = 1'000'000 + TimeMs(rng.below(400));
      const Paise value = 1 + Paise(rng.below(5000));
      more.push_back({1'000'000 + 2 * i, kExternal, from, value, ts - 1});
      more.push_back({1'000'001 + 2 * i, from, to, value, ts});
    }
    test::expectSame(before, fast(more, req));
  });
}

TEST(Random, PaymentsAfterAsOfChangeNothing) {
  overLedgers("Random.PaymentsAfterAsOf*", [](const std::vector<Payment>& pays, TraceRequest req,
                                              uint64_t seed) {
    if (req.asOf == kNoAsOf) req.asOf = pays.back().ts;
    const TraceResult before = fast(pays, req);
    Rng rng(seed + 11);
    std::vector<Payment> more = pays;
    for (PayId i = 0; i < 30; ++i) {
      const AcctNo from = 10 + rng.below(20);
      more.push_back({2'000'000 + i, from, 10 + (from - 9) % 20, 1 + Paise(rng.below(9999)),
                      req.asOf + 1 + TimeMs(rng.below(100))});
    }
    test::expectSame(before, fast(more, req));
  });
}

// Holder's own money arriving in two parts or in one is the same to victims_first.
TEST(Random, SplittingTheHoldersOwnIncomingPaymentChangesNothing) {
  uint64_t split = 0;
  test::forSeeds(kRuns, [&](uint64_t seed) {
    SCOPED_TRACE(test::repeatWith(seed, "Random.SplittingTheHolders*"));
    const test::RandomLedger l = test::randomLedger(seed);
    const TraceResult before = fast(l.pays, l.request);
    std::set<PayId> carried(l.request.reports.begin(), l.request.reports.end());
    for (const TracedPayment& p : before.payments) carried.insert(p.pay.id);
    std::set<AcctNo> holders;
    for (const TracedAccount& a : before.accounts) holders.insert(a.no);
    std::vector<Payment> more = l.pays;
    for (const Payment& p : l.pays) {
      if (p.amount < 2 || !holders.contains(p.to) || carried.contains(p.id)) continue;
      for (Payment& q : more) {
        if (q.id == p.id) q.amount = p.amount / 2;
      }
      more.push_back({p.id + 1, p.from, p.to, p.amount - p.amount / 2, p.ts});
      ++split;
      break;
    }
    test::expectSame(before, fast(more, l.request));
    return !::testing::Test::HasFailure();
  });
  if (!std::getenv("FROST_SEED")) { EXPECT_GT(split, 500u); }
}
