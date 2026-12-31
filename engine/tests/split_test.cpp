#include <gtest/gtest.h>

#include <numeric>
#include <vector>

#include "frostline/trace.hpp"
#include "support.hpp"

using namespace frost;

namespace {
using V = std::vector<Paise>;
constexpr Paise rs(int64_t rupees, int64_t paise = 0) { return rupees * 100 + paise; }
}  // namespace

TEST(SplitProportional, MatchesTheHandWorkedTable) {
  constexpr Paise big = 9'000'000'000'000'000;
  const struct { V parts; Paise take; V result; } rows[] = {
      {{1, 1, 1}, 1, {1, 0, 0}},  {{1, 1, 1}, 2, {1, 1, 0}},    {{1, 2}, 1, {0, 1}},
      {{5, 5}, 5, {3, 2}},        {{0, 7}, 3, {0, 3}},          {{4, 6}, 10, {4, 6}},
      {{4, 6}, 0, {0, 0}},        {{big, big}, big, {big / 2, big / 2}},
  };
  for (const auto& row : rows) EXPECT_EQ(splitProportional(row.parts, row.take), row.result);
}

TEST(SplitProportional, AlwaysAddsUpAndNeverExceedsAPart) {
  test::forSeeds(100'000, [](uint64_t seed) {
    SCOPED_TRACE(test::repeatWith(seed, "SplitProportional.AlwaysAddsUp*"));
    Rng rng(seed);
    V parts(1 + rng.below(6));
    for (Paise& p : parts) p = Paise(rng.below(rng.below(2) ? 10 : 1'000'000'000));
    const Paise sum = std::accumulate(parts.begin(), parts.end(), Paise{0});
    const Paise take = Paise(rng.below(uint64_t(sum) + 1));
    const V out = splitProportional(parts, take);
    EXPECT_EQ(std::accumulate(out.begin(), out.end(), Paise{0}), take);
    for (size_t i = 0; i < parts.size(); ++i) {
      EXPECT_GE(out[i], 0);
      EXPECT_LE(out[i], parts[i]);
    }
    return !::testing::Test::HasFailure();
  });
}

// Official example 1, complaint order B, A, C: balance 1,58,873.
TEST(FirstHolds, OfficialExample1) {
  EXPECT_EQ(firstHolds(rs(158873), V{rs(58000), rs(97000), rs(150000)}),
            (V{rs(58000), rs(97000), rs(3873)}));
}

// Official example 2, complaint order X, V, Y, Z, W: balance 2,06,543.
TEST(FirstHolds, OfficialExample2) {
  EXPECT_EQ(firstHolds(rs(206543), V{rs(50000), rs(85326), rs(50000), rs(30000), rs(38443)}),
            (V{rs(50000), rs(85326), rs(50000), rs(21217), 0}));
}

TEST(FirstHolds, HoldsNothingFromAnEmptyOrOverdrawnAccount) {
  EXPECT_EQ(firstHolds(0, V{rs(10), rs(20)}), (V{0, 0}));
  EXPECT_EQ(firstHolds(-rs(5), V{rs(10)}), (V{0}));
}

TEST(FirstHolds, NeverHoldsMoreThanTheBalance) {
  EXPECT_EQ(firstHolds(rs(40), V{rs(100)}), (V{rs(40)}));
}
