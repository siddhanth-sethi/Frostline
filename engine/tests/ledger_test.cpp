#include <gtest/gtest.h>

#include <algorithm>
#include <vector>

#include "frostline/ledger.hpp"

using namespace frost;

namespace {
constexpr AcctNo A = 100, B = 200, C = 300;
std::vector<Payment> sample() {
  return {{1, kExternal, A, 1000, 10}, {2, A, B, 400, 20}, {3, B, C, 100, 30},
          {4, A, kCash, 50, 40},       {5, C, A, 25, 50}};
}
}  // namespace

TEST(Add, RejectsEveryBadPaymentAndChangesNothing) {
  Ledger ledger;
  ASSERT_EQ(ledger.add({1, A, B, 10, 1}), AddResult::Added);
  const uint64_t hash = ledger.stateHash();
  EXPECT_EQ(ledger.add({2, A, B, 0, 1}), AddResult::BadAmount);
  EXPECT_EQ(ledger.add({3, A, B, -5, 1}), AddResult::BadAmount);
  EXPECT_EQ(ledger.add({4, A, B, Ledger::kMaxAmount + 1, 1}), AddResult::BadAmount);
  EXPECT_EQ(ledger.add({5, A, A, 10, 1}), AddResult::SameAccount);
  EXPECT_EQ(ledger.add({0, A, B, 10, 1}), AddResult::BadId);
  EXPECT_EQ(ledger.add({6, 0, B, 10, 1}), AddResult::BadId);
  EXPECT_EQ(ledger.add({7, A, 0, 10, 1}), AddResult::BadId);
  EXPECT_EQ(ledger.stateHash(), hash);
  EXPECT_EQ(ledger.paymentCount(), 1u);
  EXPECT_EQ(ledger.balanceAt(B, 100), 10);
  EXPECT_EQ(ledger.balanceAt(A, 100), -10);
}

TEST(Add, CheckSaysWhatAddWouldWithoutChangingAnything) {
  Ledger ledger;
  EXPECT_EQ(ledger.check({1, A, B, 10, 1}), AddResult::Added);
  EXPECT_EQ(ledger.paymentCount(), 0u);
  ledger.add({1, A, B, 10, 1});
  EXPECT_EQ(ledger.check({1, A, B, 10, 1}), AddResult::Duplicate);
  EXPECT_EQ(ledger.check({2, A, A, 10, 1}), AddResult::SameAccount);
}

TEST(Add, ADuplicateIdChangesNothing) {
  Ledger ledger;
  ASSERT_EQ(ledger.add({1, A, B, 10, 1}), AddResult::Added);
  const uint64_t hash = ledger.stateHash();
  EXPECT_EQ(ledger.add({1, A, B, 10, 1}), AddResult::Duplicate);
  EXPECT_EQ(ledger.add({1, B, C, 99, 7}), AddResult::Duplicate);  // same id, other details
  EXPECT_EQ(ledger.stateHash(), hash);
  EXPECT_EQ(ledger.paymentCount(), 1u);
}

TEST(Add, StateHashIsTheSameForAnyArrivalOrder) {
  std::vector<Payment> pays = sample();
  Ledger forward;
  for (const Payment& p : pays) forward.add(p);
  std::sort(pays.begin(), pays.end(), [](const Payment& a, const Payment& b) { return a.id > b.id; });
  Ledger backward;
  for (const Payment& p : pays) backward.add(p);
  backward.add(pays[2]);  // a duplicate doesn't change it either
  EXPECT_EQ(forward.stateHash(), backward.stateHash());
  uint64_t expected = 0;
  for (const Payment& p : sample()) expected ^= hashPayment(p);
  EXPECT_EQ(forward.stateHash(), expected);
}

TEST(Add, CountsPaymentsAndAccountsWithoutTheSinks) {
  Ledger ledger;
  for (const Payment& p : sample()) ledger.add(p);
  EXPECT_EQ(ledger.paymentCount(), 5u);
  EXPECT_EQ(ledger.accountCount(), 3u);
}

TEST(Balance, IncludesThatMillisecondAndIsZeroBeforeTheFirstPayment) {
  Ledger ledger;
  for (const Payment& p : sample()) ledger.add(p);
  EXPECT_EQ(ledger.balanceAt(A, 9), 0);
  EXPECT_EQ(ledger.balanceAt(A, 10), 1000);
  EXPECT_EQ(ledger.balanceAt(A, 19), 1000);
  EXPECT_EQ(ledger.balanceAt(A, 20), 600);
  EXPECT_EQ(ledger.balanceAt(A, 1000), 575);
  EXPECT_EQ(ledger.balanceAt(B, 30), 300);
  EXPECT_EQ(ledger.balanceAt(12345, 1000), 0);  // an account nobody has heard of
}

TEST(Find, ReturnsThePaymentAsItWasAdded) {
  Ledger ledger;
  for (const Payment& p : sample()) ledger.add(p);
  Payment got{};
  ASSERT_TRUE(ledger.findPayment(3, got));
  EXPECT_EQ(hashPayment(got), hashPayment(sample()[2]));
  EXPECT_FALSE(ledger.findPayment(99, got));
}

// A shard indexes only the accounts it owns, and counts a payment only if it owns the sender.
TEST(Ownership, AnAccountOwnedElsewhereIsNeverIndexed) {
  Ledger ledger([](AcctNo a) { return a != B; });
  for (const Payment& p : sample()) ledger.add(p);
  ASSERT_NE(ledger.account(B), nullptr);
  EXPECT_EQ(ledger.account(B)->in.count, 0u);
  EXPECT_EQ(ledger.account(B)->out.count, 0u);
  EXPECT_EQ(ledger.account(A)->out.count, 2u);  // the payment to B is still A's outflow
  EXPECT_EQ(ledger.paymentCount(), 4u);          // B's own payment is counted on B's shard
  EXPECT_EQ(ledger.accountCount(), 2u);
  EXPECT_EQ(ledger.stateHash(), hashPayment(sample()[0]) ^ hashPayment(sample()[1]) ^
                                    hashPayment(sample()[3]) ^ hashPayment(sample()[4]));
}

// Recovery stores everything first, then builds the lists on several threads.
TEST(Recovery, StoringThenIndexingOnThreadsGivesTheSameLedger) {
  std::vector<Payment> pays;
  Rng rng(3);
  for (PayId i = 1; i <= 20'000; ++i) {
    const AcctNo from = 10 + rng.below(50);
    const AcctNo to = 10 + (from - 10 + 1 + rng.below(49)) % 50;
    pays.push_back({i, from, to, 1 + Paise(rng.below(1000)), TimeMs(rng.below(5000))});
  }
  Ledger live;
  for (const Payment& p : pays) live.add(p);
  for (unsigned threads : {1u, 8u}) {
    Ledger recovered;
    for (const Payment& p : pays) ASSERT_EQ(recovered.store(p), AddResult::Added);
    EXPECT_EQ(recovered.store(pays[0]), AddResult::Duplicate);
    EXPECT_EQ(recovered.store({1'000'000, 5, 5, 1, 1}), AddResult::SameAccount);
    recovered.buildIndexes(threads);
    EXPECT_EQ(recovered.stateHash(), live.stateHash());
    EXPECT_EQ(recovered.paymentCount(), live.paymentCount());
    for (AcctNo a = 10; a < 60; ++a) {
      for (TimeMs t : {0, 100, 2500, 5000}) ASSERT_EQ(recovered.balanceAt(a, t), live.balanceAt(a, t));
      ASSERT_EQ(recovered.account(a)->out.count, live.account(a)->out.count);
    }
  }
}
