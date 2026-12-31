#pragma once
#include <vector>

#include "frostline/types.hpp"

namespace frost {

struct Outflow {
  Payment pay;
  Paise balanceBefore;  // of the sender, just before this payment
  Paise cumBefore;      // total the sender had paid out before this one
};

// Everything the tracer may ask. One ledger answers it, or a set of shards over the network.
class LedgerReader {
 public:
  virtual ~LedgerReader() = default;
  virtual bool findPayment(PayId id, Payment& out) = 0;
  // Payments out of acct with key > after and ts <= asOf, oldest first, at most limit.
  virtual void outflowsAfter(AcctNo acct, Key after, TimeMs asOf, uint32_t limit,
                             bool withBalance, std::vector<Outflow>& out) = 0;
  // Payments out of acct whose range [cumBefore, cumBefore+amount) overlaps [lo, hi), ts <= asOf.
  virtual void outflowsInRange(AcctNo acct, Paise lo, Paise hi, TimeMs asOf,
                               std::vector<Outflow>& out) = 0;
  virtual Paise inflowStart(AcctNo acct, Key k) = 0;  // total in before k
  virtual Paise balanceAt(AcctNo acct, TimeMs asOf) = 0;
};

}  // namespace frost
