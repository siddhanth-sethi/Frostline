#include "frostline/cluster.hpp"

#include <thread>

namespace frost {

bool RemoteReader::findPayment(PayId id, Payment& out) {
  // An id does not say which accounts it joins, so ask until one shard has it.
  bool unreachable = false;
  for (const auto& shard : shards_) {
    bool found = false;
    if (!shard->findPayment(id, found, out)) {
      unreachable = true;
    } else if (found) {
      return true;
    }
  }
  // "No such payment" can only be said when every shard has answered.
  failed_ = failed_ || unreachable;
  return false;
}

void RemoteReader::outflowsAfter(AcctNo acct, Key after, TimeMs asOf, uint32_t limit, bool withBalance,
                                 std::vector<Outflow>& out) {
  out.clear();
  if (failed_ || !owner(acct).outflowsAfter(acct, after, asOf, limit, withBalance, out)) {
    failed_ = true;
    out.clear();
  }
}

void RemoteReader::outflowsInRange(AcctNo acct, Paise lo, Paise hi, TimeMs asOf, std::vector<Outflow>& out) {
  out.clear();
  if (failed_ || !owner(acct).outflowsInRange(acct, lo, hi, asOf, out)) {
    failed_ = true;
    out.clear();
  }
}

Paise RemoteReader::inflowStart(AcctNo acct, Key k) {
  Paise value = 0;
  if (failed_ || !owner(acct).inflowStart(acct, k, value)) failed_ = true;
  return failed_ ? 0 : value;
}

Paise RemoteReader::balanceAt(AcctNo acct, TimeMs asOf) {
  Paise value = 0;
  if (failed_ || !owner(acct).balanceAt(acct, asOf, value)) failed_ = true;
  return failed_ ? 0 : value;
}

AddOutcome clusterAdd(const Shards& shards, const std::vector<Payment>& payments, Retry retry) {
  if (!retry.sleep) retry.sleep = [](std::chrono::milliseconds d) { std::this_thread::sleep_for(d); };
  if (!retry.now) retry.now = [] { return std::chrono::steady_clock::now(); };
  const uint32_t n = uint32_t(shards.size());

  AddOutcome total;
  std::vector<std::vector<Payment>> parts(n);
  for (uint32_t i = 0; i < payments.size(); ++i) {
    const Payment& p = payments[i];
    // Refused here, with the same words a single engine would use.
    AddResult verdict = AddResult::Added;
    if (p.amount <= 0 || p.amount > Ledger::kMaxAmount) verdict = AddResult::BadAmount;
    else if (p.from == p.to) verdict = AddResult::SameAccount;
    else if (p.id == 0 || p.from == 0 || p.to == 0) verdict = AddResult::BadId;
    if (verdict != AddResult::Added) {
      total.rejected.emplace_back(i, verdict);
      continue;
    }
    const uint32_t from = shardOf(p.from, n), to = shardOf(p.to, n);
    parts[from].push_back(p);
    if (to != from) parts[to].push_back(p);
  }

  std::vector<AddOutcome> saved(n);
  std::vector<uint8_t> done(n, 0);
  auto send = [&](uint32_t s) {
    const auto deadline = retry.now() + retry.total;
    for (auto wait = retry.first;; wait = std::min(wait * 2, retry.longest)) {
      AddOutcome out;
      if (shards[s]->add(parts[s], out) && !out.failed) {
        saved[s] = out;
        done[s] = 1;
        return;
      }
      if (retry.now() + wait > deadline) return;
      retry.sleep(wait);
    }
  };
  std::vector<std::thread> sending;
  for (uint32_t s = 0; s < n; ++s) {
    if (parts[s].empty()) done[s] = 1;
    else sending.emplace_back(send, s);
  }
  for (std::thread& t : sending) t.join();

  for (uint32_t s = 0; s < n; ++s) {
    if (!done[s]) total.failed = true;
    total.added += saved[s].added;
    total.duplicates += saved[s].duplicates;
  }
  return total;
}

}  // namespace frost
