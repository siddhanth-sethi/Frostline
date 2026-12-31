#include "frostline/ledger.hpp"

#include <algorithm>

namespace frost {

void Ledger::insert(Side& s, PayIdx pay) {
  const Paise amt = pays_[pay].amount;
  const Key k = keyAt(pay);
  if (s.blocks.empty()) {
    s.blocks.push_back({0, {{pay, 0}}});
  } else if (Block& last = s.blocks.back(); keyAt(last.e.back().pay) < k) {  // the normal case
    if (last.e.size() < kBlockMax) {
      last.e.push_back({pay, last.e.back().cum + pays_[last.e.back().pay].amount});
    } else {
      s.blocks.push_back({s.total, {{pay, 0}}});
    }
  } else {  // a late payment: put it in place and shift every later total
    const Pos p = upperBound(s, k);
    Block& bl = s.blocks[p.b];
    const Paise before = bl.e[p.i].cum;
    bl.e.insert(bl.e.begin() + p.i, Entry{pay, before});
    for (size_t i = p.i + 1; i < bl.e.size(); ++i) bl.e[i].cum += amt;
    for (size_t b = p.b + 1; b < s.blocks.size(); ++b) s.blocks[b].base += amt;
    if (bl.e.size() > kBlockMax) splitBlock(s, p.b);
  }
  s.total += amt;
  s.count++;
}

void Ledger::splitBlock(Side& s, size_t b) {
  Block& x = s.blocks[b];
  const size_t half = x.e.size() / 2;
  const Paise cut = x.e[half].cum;
  Block y;
  y.base = x.base + cut;
  y.e.assign(x.e.begin() + half, x.e.end());
  for (Entry& en : y.e) en.cum -= cut;
  x.e.resize(half);
  s.blocks.insert(s.blocks.begin() + b + 1, std::move(y));
}

// Binary search the blocks by their last key, then inside the block.
Pos Ledger::upperBound(const Side& s, Key k) const {
  const auto block = std::partition_point(s.blocks.begin(), s.blocks.end(), [&](const Block& bl) {
    return !(k < keyAt(bl.e.back().pay));
  });
  if (block == s.blocks.end()) return {uint32_t(s.blocks.size()), 0};
  const auto entry = std::partition_point(block->e.begin(), block->e.end(),
                                          [&](const Entry& en) { return !(k < keyAt(en.pay)); });
  return {uint32_t(block - s.blocks.begin()), uint32_t(entry - block->e.begin())};
}

Pos Ledger::lowerBound(const Side& s, Key k) const {
  const auto block = std::partition_point(s.blocks.begin(), s.blocks.end(), [&](const Block& bl) {
    return keyAt(bl.e.back().pay) < k;
  });
  if (block == s.blocks.end()) return {uint32_t(s.blocks.size()), 0};
  const auto entry = std::partition_point(block->e.begin(), block->e.end(),
                                          [&](const Entry& en) { return keyAt(en.pay) < k; });
  return {uint32_t(block - s.blocks.begin()), uint32_t(entry - block->e.begin())};
}

// The last entry whose running total is <= x. Binary search by block base, then by entry.
Pos Ledger::findByCum(const Side& s, Paise x) const {
  if (x >= s.total) return {uint32_t(s.blocks.size()), 0};
  if (x <= 0) return {0, 0};
  const auto block = std::partition_point(s.blocks.begin(), s.blocks.end(),
                                          [&](const Block& bl) { return bl.base <= x; }) - 1;
  const Paise within = x - block->base;
  const auto entry = std::partition_point(block->e.begin(), block->e.end(),
                                          [&](const Entry& en) { return en.cum <= within; }) - 1;
  return {uint32_t(block - s.blocks.begin()), uint32_t(entry - block->e.begin())};
}

Paise Ledger::sumBefore(const Side& s, Pos p) const {
  if (p.b >= s.blocks.size()) return s.total;
  return s.blocks[p.b].base + s.blocks[p.b].e[p.i].cum;
}

Pos Ledger::next(const Side& s, Pos p) const {
  if (++p.i == s.blocks[p.b].e.size()) return {p.b + 1, 0};
  return p;
}

}  // namespace frost
