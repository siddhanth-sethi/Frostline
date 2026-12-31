#pragma once
#include "frostline/store.hpp"

namespace frost {

struct Pos {
  uint32_t b = 0, i = 0;  // the end is {blocks.size(), 0}
};

// Each account keeps two sorted lists: money in and money out. Each list is split into
// blocks of at most kBlockMax entries, and both entries and blocks carry running totals,
// so "how much went out before this payment?" never means adding the whole list up.
class Ledger {
 public:
  static constexpr size_t kBlockMax = 512;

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

  PaymentStore pays_;
};

}  // namespace frost
