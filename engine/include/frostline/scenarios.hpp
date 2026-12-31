#pragma once
#include <string_view>
#include <vector>

#include "frostline/types.hpp"

namespace frost {

// The hand-written stories: the two official examples and the demo.
struct ScenarioPayment {
  Payment pay;
  int step;  // which demo step adds it; openings and funding are step 1
};

struct Scenario {
  std::vector<ScenarioPayment> payments;
  std::vector<PayId> reports;         // the order byReport uses
  std::vector<PayId> complaintOrder;  // the order complaints reached the bank
  AcctNo watch = 0;                   // the account the official tables are about
};

// Names: "asha", "ring", "official-1", "official-2". An unknown name gives an empty scenario.
Scenario scenario(std::string_view name);

// The payments of a story up to and including a step. Step 0 means all of them.
std::vector<Payment> scenarioPayments(std::string_view name, int step);

// Milliseconds since 1970 for a time of day in India on a date given as days since 1970.
constexpr TimeMs istTime(int64_t day, int hour, int minute) {
  return day * 86'400'000 + (hour * 60 + minute - 330) * 60'000;
}
inline constexpr int64_t kDay15Dec2024 = 20072;
inline constexpr int64_t kDay1Dec2026 = 20788;

}  // namespace frost
