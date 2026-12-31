#include <gtest/gtest.h>

#include <vector>

#include "frostline/types.hpp"

using namespace frost;

TEST(Ordering, EarlierTimeComesFirst) {
  EXPECT_LT((Key{100, 9}), (Key{101, 1}));
  EXPECT_FALSE((Key{101, 1}) < (Key{100, 9}));
}

TEST(Ordering, SameTimeLowerIdComesFirst) {
  EXPECT_LT((Key{100, 5}), (Key{100, 6}));
  EXPECT_FALSE((Key{100, 6}) < (Key{100, 5}));
  EXPECT_FALSE((Key{100, 5}) < (Key{100, 5}));
  EXPECT_TRUE((Key{100, 5}) == (Key{100, 5}));
}

TEST(Hashing, ChangingAnyOneFieldChangesThePaymentHash) {
  const Payment base{7, 100, 200, 5000, 1'700'000'000'000};
  std::vector<Payment> changed(5, base);
  changed[0].id++;
  changed[1].from++;
  changed[2].to++;
  changed[3].amount++;
  changed[4].ts++;
  for (const Payment& p : changed) EXPECT_NE(hashPayment(p), hashPayment(base));
  EXPECT_EQ(hashPayment(base), hashPayment(Payment{7, 100, 200, 5000, 1'700'000'000'000}));
}

TEST(Hashing, SwappingSenderAndReceiverChangesTheHash) {
  EXPECT_NE(hashPayment({1, 100, 200, 5, 9}), hashPayment({1, 200, 100, 5, 9}));
}

// Saved on the first run. They must never change, or scenarios and logs would differ.
TEST(Rng, FirstFiveValuesForSeed42NeverChange) {
  Rng r(42);
  EXPECT_EQ(r.next(), 13679457532755275413ULL);
  EXPECT_EQ(r.next(), 2949826092126892291ULL);
  EXPECT_EQ(r.next(), 5139283748462763858ULL);
  EXPECT_EQ(r.next(), 6349198060258255764ULL);
  EXPECT_EQ(r.next(), 701532786141963250ULL);
}

TEST(Rng, BelowStaysUnderItsLimit) {
  Rng r(1);
  for (uint64_t n : {1ULL, 2ULL, 1000ULL, 1ULL << 63}) {
    for (int i = 0; i < 10'000; ++i) ASSERT_LT(r.below(n), n);
  }
}

TEST(Sinks, CashAndExternalEndATrail) {
  EXPECT_TRUE(isSink(kCash));
  EXPECT_TRUE(isSink(kExternal));
  EXPECT_FALSE(isSink(3));
}

static_assert(sizeof(Payment) == 40, "a payment is 40 bytes, in memory and in the log");
