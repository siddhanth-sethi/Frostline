#pragma once
#include <deque>
#include <vector>

#include "frostline/reader.hpp"
#include "frostline/scenarios.hpp"
#include "frostline/types.hpp"

namespace frost {

// Simulated UPI traffic: made-up people, shops, wholesalers and employers paying each other.
// The same seed gives the same payments on every machine.
inline constexpr TimeMs kSimStart = istTime(kDay1Dec2026, 9, 0);
inline constexpr uint32_t kSimAccounts = 20'000;
inline constexpr PayId kSimFirstPayment = 600'000'000'001;  // payment i has this id + i

// How many simulated payments a ledger already holds, worked out from their ids.
uint64_t simulatedSoFar(LedgerReader& ledger);

class Simulator {
 public:
  // accounts is rounded down to a whole number of hundreds, and is at least 100.
  explicit Simulator(uint32_t accounts = kSimAccounts, uint64_t seed = 42);

  // One payment from EXTERNAL per account, an hour before the start. Add these first.
  std::vector<Payment> openings() const { return openings_; }
  // The next payment to add. Every 200th one is held back, so it arrives out of order.
  Payment next();
  // Runs forward without handing anything over until `made` payments have been made, so that
  // a restarted simulator carries on rather than repeating ids that are already saved.
  void resume(uint64_t made);
  // Appends whatever is still held back.
  void flush(std::vector<Payment>& out);

  uint64_t rolls() const { return made_; }
  uint64_t shopRolls() const { return shopRolls_; }

 private:
  struct Held {
    uint64_t releaseAt;
    Payment pay;
  };
  Payment make();
  AcctNo pick(int kind);
  Paise between(int64_t lowRupees, int64_t highRupees);

  uint32_t accounts_;
  Rng rng_;
  std::vector<Payment> openings_;
  std::vector<Paise> balance_;
  std::deque<Held> held_;
  uint64_t made_ = 0, handed_ = 0, shopRolls_ = 0;
};

}  // namespace frost
