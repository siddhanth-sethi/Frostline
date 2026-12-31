#include <gtest/gtest.h>

#include <algorithm>
#include <vector>

#include "frostline/ledger.hpp"
#include "support.hpp"

using namespace frost;

namespace {

// One sorted list inside a ledger, and the plain sorted vector it has to agree with.
struct Both {
  Ledger ledger;
  Side side;
  struct Ref { Key key; Paise amount; PayIdx pay; };
  std::vector<Ref> plain;

  void add(PayId id, TimeMs ts, Paise amount) {
    const PayIdx pay = ledger.keep({id, ts, amount, 0, 1});
    ledger.insert(side, pay);
    const Ref r{{ts, id}, amount, pay};
    plain.insert(std::upper_bound(plain.begin(), plain.end(), r,
                                  [](const Ref& a, const Ref& b) { return a.key < b.key; }),
                 r);
  }

  std::vector<PayIdx> listed() const {
    std::vector<PayIdx> out;
    for (Pos p{}; p.b < side.blocks.size(); p = ledger.next(side, p)) out.push_back(side.blocks[p.b].e[p.i].pay);
    return out;
  }

  void expectSame() const {
    ASSERT_EQ(side.count, plain.size());
    Paise sum = 0;
    size_t n = 0;
    for (Pos p{}; p.b < side.blocks.size(); p = ledger.next(side, p), ++n) {
      ASSERT_LT(n, plain.size());
      ASSERT_EQ(side.blocks[p.b].e[p.i].pay, plain[n].pay) << "position " << n;
      ASSERT_EQ(ledger.sumBefore(side, p), sum) << "position " << n;
      sum += plain[n].amount;
    }
    ASSERT_EQ(n, plain.size());
    ASSERT_EQ(side.total, sum);
    for (const Block& b : side.blocks) {
      ASSERT_FALSE(b.e.empty());
      ASSERT_LE(b.e.size(), Ledger::kBlockMax);
    }
  }
};

PayIdx at(const Both& s, Pos p) { return s.side.blocks[p.b].e[p.i].pay; }

}  // namespace

TEST(Side, InsertsIntoAnEmptyListAtTheEndAtTheFrontAndInTheMiddle) {
  Both s;
  s.add(1, 100, 10);
  s.expectSame();
  s.add(2, 300, 20);  // end
  s.expectSame();
  s.add(3, 50, 5);  // front
  s.expectSame();
  s.add(4, 200, 7);  // middle
  s.expectSame();
  EXPECT_EQ(s.listed().size(), 4u);
}

TEST(Side, Entry513StartsANewBlock) {
  Both s;
  for (PayId i = 1; i <= 512; ++i) s.add(i, TimeMs(i), 1);
  ASSERT_EQ(s.side.blocks.size(), 1u);
  s.add(513, 513, 1);
  EXPECT_EQ(s.side.blocks.size(), 2u);
  s.expectSame();
}

TEST(Side, ALatePaymentSplitsAFullBlock) {
  Both s;
  for (PayId i = 1; i <= 512; ++i) s.add(i, TimeMs(i) * 10, 2);
  s.add(1000, 15, 9);
  ASSERT_EQ(s.side.blocks.size(), 2u);
  s.expectSame();
}

TEST(Side, InsertsAtTheFirstAndLastSlotOfABlock) {
  Both s;
  for (PayId i = 1; i <= 1500; ++i) s.add(i, TimeMs(i) * 10, Paise(i));
  ASSERT_GE(s.side.blocks.size(), 3u);
  const TimeMs firstOfSecond = s.ledger.keyAt(s.side.blocks[1].e.front().pay).ts;
  const TimeMs lastOfFirst = s.ledger.keyAt(s.side.blocks[0].e.back().pay).ts;
  s.add(5000, firstOfSecond - 1, 3);  // between the two blocks
  s.expectSame();
  s.add(5001, firstOfSecond + 1, 4);  // just after the second block's first entry
  s.expectSame();
  s.add(5002, lastOfFirst - 1, 5);  // just before the first block's last entry
  s.expectSame();
}

TEST(Side, TenThousandLateInsertsMatchAPlainSortedList) {
  Both s;
  // Every payment here is earlier than all the ones before it.
  for (PayId i = 1; i <= 10'000; ++i) s.add(i, 1'000'000 - TimeMs(i), 1 + Paise(i % 7));
  s.expectSame();
}

TEST(Side, SearchesByKeyAndByRunningTotal) {
  Both s;
  EXPECT_EQ(s.ledger.upperBound(s.side, {0, 0}).b, 0u);
  EXPECT_EQ(s.ledger.findByCum(s.side, 0).b, 0u);  // empty list: end
  for (PayId i = 1; i <= 1200; ++i) s.add(i, TimeMs(i), 10);
  // At 0, exactly on a boundary, one below it, and at the last paisa.
  EXPECT_EQ(at(s, s.ledger.findByCum(s.side, 0)), s.plain[0].pay);
  EXPECT_EQ(at(s, s.ledger.findByCum(s.side, 10)), s.plain[1].pay);
  EXPECT_EQ(at(s, s.ledger.findByCum(s.side, 9)), s.plain[0].pay);
  EXPECT_EQ(at(s, s.ledger.findByCum(s.side, 5120)), s.plain[512].pay);  // block edge
  EXPECT_EQ(at(s, s.ledger.findByCum(s.side, 5119)), s.plain[511].pay);
  EXPECT_EQ(at(s, s.ledger.findByCum(s.side, 11999)), s.plain[1199].pay);
  EXPECT_EQ(s.ledger.findByCum(s.side, 12000).b, s.side.blocks.size());  // past the end
  // lowerBound stops at the key, upperBound just after it.
  EXPECT_EQ(at(s, s.ledger.lowerBound(s.side, {513, 513})), s.plain[512].pay);
  EXPECT_EQ(at(s, s.ledger.upperBound(s.side, {513, 513})), s.plain[513].pay);
  EXPECT_EQ(at(s, s.ledger.upperBound(s.side, {512, 512})), s.plain[512].pay);
  EXPECT_EQ(s.ledger.upperBound(s.side, {1200, 1200}).b, s.side.blocks.size());
  EXPECT_EQ(s.ledger.sumBefore(s.side, s.ledger.upperBound(s.side, {1200, 1200})), 12000);
}

// 500 random runs of 5,000 inserts, one in five of them late.
TEST(Side, RandomRunsMatchAPlainSortedVector) {
  test::forSeeds(500, [](uint64_t seed) {
    SCOPED_TRACE(test::repeatWith(seed, "Side.RandomRuns*"));
    Rng rng(seed);
    Both s;
    TimeMs now = 1000;
    for (PayId i = 1; i <= 5000; ++i) {
      TimeMs ts = now += 1 + TimeMs(rng.below(3));
      if (rng.below(5) == 0) ts = TimeMs(rng.below(uint64_t(now)));
      s.add(i, ts, 1 + Paise(rng.below(100'000)));
    }
    s.expectSame();
    for (int q = 0; q < 200; ++q) {
      const Paise x = Paise(rng.below(uint64_t(s.side.total)));
      const Pos p = s.ledger.findByCum(s.side, x);
      const Paise start = s.ledger.sumBefore(s.side, p);
      EXPECT_LE(start, x);
      EXPECT_LT(x, start + s.ledger.payment(at(s, p)).amount);
      const Both::Ref& r = s.plain[rng.below(s.plain.size())];
      EXPECT_EQ(at(s, s.ledger.lowerBound(s.side, r.key)), r.pay);
    }
    return !::testing::Test::HasFailure();
  });
}
