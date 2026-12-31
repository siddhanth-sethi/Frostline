#include "frostline/sim.hpp"

#include <algorithm>

namespace frost {
namespace {

constexpr AcctNo kFirstAccount = 1'000'000;
constexpr PayId kFirstOpening = 500'000'000'001;

// Of every hundred accounts: 0-84 person, 85-96 shop, 97-98 wholesaler, 99 employer.
enum Kind { kPerson, kShop, kWholesaler, kEmployer };
constexpr uint32_t kFirstOfKind[] = {0, 85, 97, 99};
constexpr uint32_t kPerHundred[] = {85, 12, 2, 1};

Kind kindOf(uint32_t n) {
  const uint32_t r = n % 100;
  return r < 85 ? kPerson : r < 97 ? kShop : r < 99 ? kWholesaler : kEmployer;
}

}  // namespace

Simulator::Simulator(uint32_t accounts, uint64_t seed)
    : accounts_(std::max(100u, accounts / 100 * 100)), rng_(seed), balance_(accounts_) {
  openings_.reserve(accounts_);
  for (uint32_t n = 0; n < accounts_; ++n) {
    switch (kindOf(n)) {
      case kPerson: balance_[n] = between(2'000, 50'000); break;
      case kShop: balance_[n] = between(10'000, 100'000); break;
      case kWholesaler: balance_[n] = between(200'000, 1'000'000); break;
      case kEmployer: balance_[n] = between(1'000'000, 5'000'000); break;
    }
    openings_.push_back(
        {kFirstOpening + n, kExternal, kFirstAccount + n, balance_[n], kSimStart - 3'600'000});
  }
}

Paise Simulator::between(int64_t lowRupees, int64_t highRupees) {
  return (lowRupees + int64_t(rng_.below(uint64_t(highRupees - lowRupees + 1)))) * 100;
}

AcctNo Simulator::pick(int kind) {
  const uint64_t k = rng_.below(uint64_t(accounts_ / 100) * kPerHundred[kind]);
  return kFirstAccount + k / kPerHundred[kind] * 100 + kFirstOfKind[kind] + k % kPerHundred[kind];
}

Payment Simulator::make() {
  const uint64_t i = made_++;
  const uint64_t roll = rng_.below(1000);
  AcctNo from = 0, to = 0;
  Paise amount = 0;
  if (roll <= 625) {
    ++shopRolls_;
    from = pick(kPerson);
    to = pick(kShop);
    amount = rng_.below(5) < 4 ? between(10, 500) : between(501, 5'000);
  } else if (roll <= 875) {
    from = pick(kPerson);
    to = pick(kPerson);
    if (from == to) {  // the next person, wrapping round
      const uint32_t n = uint32_t(to - kFirstAccount);
      uint32_t m = (n + 1) % accounts_;
      while (kindOf(m) != kPerson) m = (m + 1) % accounts_;
      to = kFirstAccount + m;
    }
    amount = between(50, 5'000);
  } else if (roll <= 935) {
    from = pick(kShop);
    to = pick(kWholesaler);
    amount = between(2'000, 40'000);
  } else if (roll <= 955) {
    from = pick(kWholesaler);
    to = pick(kEmployer);
    amount = between(20'000, 200'000);
  } else if (roll <= 975) {
    from = pick(kEmployer);
    to = pick(kPerson);
    amount = between(8'000, 60'000);
  } else if (roll <= 987) {
    from = pick(kPerson);
    to = kCash;
    amount = between(500, 10'000);
  } else {
    from = kExternal;
    to = pick(kPerson);
    amount = between(500, 10'000);
  }

  // A sender who cannot afford it gets that amount deposited instead.
  if (from != kExternal && balance_[from - kFirstAccount] < amount) {
    to = from;
    from = kExternal;
  }
  if (from != kExternal) balance_[from - kFirstAccount] -= amount;
  if (to != kCash) balance_[to - kFirstAccount] += amount;
  return {kSimFirstPayment + i, from, to, amount, kSimStart + TimeMs(i * 1000 / 9500)};
}

Payment Simulator::next() {
  if (!held_.empty() && held_.front().releaseAt <= handed_) {
    const Payment p = held_.front().pay;
    held_.pop_front();
    ++handed_;
    return p;
  }
  Payment p = make();
  if (made_ % 200 == 0) {
    held_.push_back({handed_ + 500, p});
    p = make();
  }
  ++handed_;
  return p;
}

// The same steps as next(), stopping at exactly `made` and handing nothing over. What is still
// held back at that point will arrive later, as it would have.
void Simulator::resume(uint64_t made) {
  while (made_ < made) {
    if (!held_.empty() && held_.front().releaseAt <= handed_) {
      held_.pop_front();
      ++handed_;
      continue;
    }
    const Payment p = make();
    if (made_ % 200 == 0) {
      held_.push_back({handed_ + 500, p});
    } else {
      ++handed_;
    }
  }
}

void Simulator::flush(std::vector<Payment>& out) {
  for (const Held& h : held_) out.push_back(h.pay);
  held_.clear();
}

// Simulated payment i has id kSimFirstPayment + i, so the furthest one saved says where to
// carry on. A few are held back and may be missing, so each probe looks at two ids.
uint64_t simulatedSoFar(LedgerReader& ledger) {
  Payment p{};
  auto saved = [&](uint64_t i) {
    return ledger.findPayment(kSimFirstPayment + i, p) || ledger.findPayment(kSimFirstPayment + i + 1, p);
  };
  if (!saved(0)) return 0;
  uint64_t low = 0, high = 1;  // saved(low), and not saved(high) once the loop ends
  while (saved(high)) {
    low = high;
    high *= 2;
  }
  while (high - low > 1) {
    const uint64_t middle = low + (high - low) / 2;
    (saved(middle) ? low : high) = middle;
  }
  return low + 2;
}

}  // namespace frost
