#include "frostline/ledger.hpp"

#include <algorithm>
#include <limits>
#include <thread>

namespace frost {

AcctIdx Ledger::open(AcctNo no) {
  const uint32_t before = accounts_.size();
  const AcctIdx i = accounts_.open(no);
  if (i == before && !isSink(no) && owns(no)) ++accountsOwned_;
  return i;
}

AddResult Ledger::check(const Payment& p) const {
  if (p.amount <= 0 || p.amount > kMaxAmount) return AddResult::BadAmount;
  if (p.from == p.to) return AddResult::SameAccount;
  if (p.id == 0 || p.from == 0 || p.to == 0) return AddResult::BadId;
  if (ids_.contains(p.id)) return AddResult::Duplicate;
  // A list total that no longer fits in 64 bits would corrupt every later balance.
  constexpr Paise kFull = std::numeric_limits<Paise>::max() - kMaxAmount;
  if (const Account* a = accounts_.find(p.from); a && a->out.total > kFull) return AddResult::BadAmount;
  if (const Account* a = accounts_.find(p.to); a && a->in.total > kFull) return AddResult::BadAmount;
  return AddResult::Added;
}

// Checks a payment and stores it, but does not put it in any account's list.
AddResult Ledger::accept(const Payment& p, PayIdx& idx) {
  const AddResult verdict = check(p);
  if (verdict != AddResult::Added) return verdict;

  idx = pays_.push({p.id, p.ts, p.amount, open(p.from), open(p.to)});
  ids_.emplace(p.id, idx);
  if (owns(p.from)) {
    ++count_;
    stateHash_ ^= hashPayment(p);
  }
  return AddResult::Added;
}

AddResult Ledger::add(const Payment& p) {
  PayIdx idx = 0;
  const AddResult r = accept(p, idx);
  if (r != AddResult::Added) return r;
  if (owns(p.from)) insert(accounts_[pays_[idx].from].out, idx);
  if (owns(p.to)) insert(accounts_[pays_[idx].to].in, idx);
  return r;
}

AddResult Ledger::store(const Payment& p) {
  PayIdx idx = 0;
  return accept(p, idx);
}

// Thread t fills the lists of accounts whose index % threads == t, so no two threads touch
// the same list. Each thread reads the payments in the order they were stored.
void Ledger::buildIndexes(unsigned threads) {
  threads = std::max(1u, threads);
  std::vector<uint8_t> mine(accounts_.size());
  for (AcctIdx i = 0; i < accounts_.size(); ++i) mine[i] = owns(accounts_[i].no);
  auto work = [&](unsigned t) {
    for (PayIdx i = 0; i < pays_.size(); ++i) {
      const Stored& p = pays_[i];
      if (p.from % threads == t && mine[p.from]) insert(accounts_[p.from].out, i);
      if (p.to % threads == t && mine[p.to]) insert(accounts_[p.to].in, i);
    }
  };
  std::vector<std::thread> pool;
  for (unsigned t = 1; t < threads; ++t) pool.emplace_back(work, t);
  work(0);
  for (std::thread& th : pool) th.join();
}

Payment Ledger::toPayment(PayIdx i) const {
  const Stored& p = pays_[i];
  return {p.id, accounts_[p.from].no, accounts_[p.to].no, p.amount, p.ts};
}

bool Ledger::findPayment(PayId id, Payment& out) {
  const auto it = ids_.find(id);
  if (it == ids_.end()) return false;
  out = toPayment(it->second);
  return true;
}

void Ledger::outflowsAfter(AcctNo acct, Key after, TimeMs asOf, uint32_t limit, bool withBalance,
                           std::vector<Outflow>& out) {
  out.clear();
  const Account* a = accounts_.find(acct);
  if (!a) return;
  const Side& s = a->out;
  for (Pos p = upperBound(s, after); p.b < s.blocks.size() && out.size() < limit; p = next(s, p)) {
    const PayIdx idx = s.blocks[p.b].e[p.i].pay;
    if (pays_[idx].ts > asOf) break;
    const Paise cum = sumBefore(s, p);
    const Paise before = withBalance ? sumBefore(a->in, lowerBound(a->in, keyAt(idx))) - cum : 0;
    out.push_back({toPayment(idx), before, cum});
  }
}

void Ledger::outflowsInRange(AcctNo acct, Paise lo, Paise hi, TimeMs asOf,
                             std::vector<Outflow>& out) {
  out.clear();
  const Account* a = accounts_.find(acct);
  if (!a || lo >= hi) return;
  const Side& s = a->out;
  for (Pos p = findByCum(s, lo); p.b < s.blocks.size(); p = next(s, p)) {
    const PayIdx idx = s.blocks[p.b].e[p.i].pay;
    const Paise cum = sumBefore(s, p);
    if (cum >= hi || pays_[idx].ts > asOf) break;
    out.push_back({toPayment(idx), 0, cum});
  }
}

Paise Ledger::inflowStart(AcctNo acct, Key k) {
  const Account* a = accounts_.find(acct);
  return a ? sumBefore(a->in, lowerBound(a->in, k)) : 0;
}

std::pair<Paise, Paise> Ledger::totalsAt(AcctNo acct, TimeMs asOf) {
  const Account* a = accounts_.find(acct);
  if (!a) return {0, 0};
  const Key upTo{asOf, std::numeric_limits<PayId>::max()};
  return {sumBefore(a->in, upperBound(a->in, upTo)), sumBefore(a->out, upperBound(a->out, upTo))};
}

Paise Ledger::balanceAt(AcctNo acct, TimeMs asOf) {
  const auto [in, out] = totalsAt(acct, asOf);
  return in - out;
}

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
