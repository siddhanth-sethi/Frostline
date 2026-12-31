#include <gtest/gtest.h>

// Proves the compiler has the 128-bit type the money splits rely on.
TEST(Toolchain, MultipliesTwoLargeAmountsWithoutOverflow) {
  const unsigned __int128 a = 9'000'000'000'000'000ULL;
  EXPECT_EQ(static_cast<unsigned long long>(a * a / a), 9'000'000'000'000'000ULL);
}
