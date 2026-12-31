// Late payments: the simulator holds some back, so the ledger must cope with them.
#include <gtest/gtest.h>

#include <algorithm>
#include <vector>

#include "frostline/sim.hpp"

using namespace frost;

// Task 3.2: every 200th payment is held back and added 500 payments later.
TEST(Sim, EveryTwoHundredthPaymentArrivesLate) {
  Simulator sim;
  std::vector<Payment> arrivals;
  for (int i = 0; i < 5000; ++i) arrivals.push_back(sim.next());
  std::vector<size_t> lateAt;
  PayId newest = 0;
  for (size_t i = 0; i < arrivals.size(); ++i) {
    if (arrivals[i].id < newest) lateAt.push_back(i);
    newest = std::max(newest, arrivals[i].id);
  }
  ASSERT_GE(lateAt.size(), 20u);
  // The first held payment is number 200; it turns up 500 arrivals later.
  EXPECT_EQ(arrivals[lateAt[0]].id, 600'000'000'200u);
  EXPECT_EQ(lateAt[0], 199u + 500u);
}

TEST(Sim, FlushHandsOverWhatIsStillHeld) {
  Simulator sim;
  std::vector<Payment> arrivals;
  for (int i = 0; i < 300; ++i) arrivals.push_back(sim.next());
  const size_t before = arrivals.size();
  sim.flush(arrivals);
  EXPECT_EQ(arrivals.size(), before + 1);
  sim.flush(arrivals);
  EXPECT_EQ(arrivals.size(), before + 1);  // nothing left to hand over
}
