#pragma once
#include <functional>

#include "frostline/reader.hpp"
#include "frostline/store.hpp"

namespace frost {

struct Pos {
  uint32_t b = 0, i = 0;  // the end is {blocks.size(), 0}
};

// Each account keeps two sorted lists: money in and money out. Each list is split into
// blocks of at most kBlockMax entries, and both entries and blocks carry running totals,
// so "how much went out before this payment?" never means adding the whole list up.
class Ledger : public LedgerReader {
 public:
  static constexpr size_t kBlockMax = 512;
  // Larger amounts are refused: every amount stays exact in JSON and JavaScript (below 2^53).
  static constexpr Paise kMaxAmount = 9'007'199'254'740'991;

  // A shard passes a function saying which accounts are its own.
  using Owns = std::function<bool(AcctNo)>;
  explicit Ledger(Owns owns = {}) : owns_(std::move(owns)) {}

  AddResult add(const Payment& p);
  AddResult check(const Payment& p) const;  // what add() would say, changing nothing
  // Recovery: store() everything, then buildIndexes() once, on several threads.
  AddResult store(const Payment& p);
  void buildIndexes(unsigned threads);

  bool findPayment(PayId id, Payment& out) override;
  void outflowsAfter(AcctNo acct, Key after, TimeMs asOf, uint32_t limit, bool withBalance,
                     std::vector<Outflow>& out) override;
  void outflowsInRange(AcctNo acct, Paise lo, Paise hi, TimeMs asOf,
                       std::vector<Outflow>& out) override;
  Paise inflowStart(AcctNo acct, Key k) override;
  Paise balanceAt(AcctNo acct, TimeMs asOf) override;

  // Total received and paid out up to a time.
  std::pair<Paise, Paise> totalsAt(AcctNo acct, TimeMs asOf);

  uint64_t paymentCount() const { return count_; }  // payments whose sender is owned
  uint64_t accountCount() const { return accountsOwned_; }  // owned accounts, sinks left out
  uint64_t stateHash() const { return stateHash_; }
  const Account* account(AcctNo no) const { return accounts_.find(no); }
  bool owned(AcctNo a) const { return owns(a); }
  Payment toPayment(PayIdx i) const;

  // The block lists. Public so tests can check them against a plain sorted vector.
  PayIdx keep(const Stored& p) { return pays_.push(p); }
  void insert(Side& s, PayIdx pay);
  Pos upperBound(const Side& s, Key k) const;  // first position with key > k
  Pos lowerBound(const Side& s, Key k) const;  // first position with key >= k
  Pos findByCum(const Side& s, Paise x) const;  // the entry whose range holds paisa x
  Paise sumBefore(const Side& s, Pos p) const;
  Pos next(const Side& s, Pos p) const;
  Key keyAt(PayIdx i) const { return {pays_[i].ts, pays_[i].id}; }
  const Stored& payment(PayIdx i) const { return pays_[i]; }

 private:
  void splitBlock(Side& s, size_t b);
  AddResult accept(const Payment& p, PayIdx& idx);
  bool owns(AcctNo a) const { return !owns_ || owns_(a); }
  AcctIdx open(AcctNo no);

  Owns owns_;
  PaymentStore pays_;
  AccountBook accounts_;
  ankerl::unordered_dense::map<PayId, PayIdx> ids_;
  uint64_t stateHash_ = 0, count_ = 0, accountsOwned_ = 0;
};

}  // namespace frost
