#include "slow_checker.hpp"

#include <algorithm>
#include <deque>
#include <map>
#include <numeric>

namespace frost::test {
namespace {

using Taint = std::vector<Paise>;

Paise sum(const Taint& t) { return std::accumulate(t.begin(), t.end(), Paise{0}); }

struct State {
  Paise balance = 0, received = 0;
  uint32_t layer = UINT32_MAX;
  bool reached = false;  // stolen money has arrived at least once
  Taint taint;           // victims_first and proportional
  struct Lot {
    Paise amount;
    int owner;  // a report index, or -1 for money that is nobody's loss
    uint32_t layer;
  };
  std::deque<Lot> lots;  // oldest_first
};

void record(TraceResult& r, const Payment& p, const Taint& moved) {
  TracedPayment t{p, sum(moved), moved};
  r.payments.push_back(std::move(t));
}

}  // namespace

TraceResult slowTrace(std::vector<Payment> payments, const TraceRequest& req) {
  std::sort(payments.begin(), payments.end(),
            [](const Payment& a, const Payment& b) { return keyOf(a) < keyOf(b); });
  const size_t n = req.reports.size();
  std::map<PayId, int> reportOf;
  for (size_t i = 0; i < n; ++i) reportOf[req.reports[i]] = int(i);

  TraceResult result;
  result.followed.assign(n, 0);
  result.withdrawn.assign(n, 0);
  std::map<AcctNo, State> accounts;
  auto state = [&](AcctNo no) -> State& {
    State& s = accounts[no];
    if (s.taint.empty()) s.taint.assign(n, 0);
    return s;
  };

  for (const Payment& p : payments) {
    if (p.ts > req.asOf) break;
    const auto found = reportOf.find(p.id);
    const int report = found == reportOf.end() ? -1 : found->second;
    Taint moved(n, 0);

    if (req.rule == Rule::OldestFirst) {
      // Take the oldest money out of the sender.
      std::vector<State::Lot> pieces;
      Paise need = p.amount;
      if (!isSink(p.from)) {
        State& s = state(p.from);
        while (need > 0 && !s.lots.empty()) {
          State::Lot& front = s.lots.front();
          const Paise take = std::min(need, front.amount);
          pieces.push_back({take, front.owner, front.layer + 1});
          front.amount -= take;
          need -= take;
          if (front.amount == 0) s.lots.pop_front();
        }
        s.balance -= p.amount;
      }
      if (need > 0) pieces.push_back({need, -1, 1});
      // A report claims every part of its payment that no earlier victim owns.
      for (State::Lot& lot : pieces) {
        if (report >= 0 && lot.owner < 0) {
          lot.owner = report;
          lot.layer = 1;
          result.followed[report] += lot.amount;
        }
        if (lot.owner >= 0) moved[lot.owner] += lot.amount;
      }
      if (sum(moved) > 0) record(result, p, moved);
      if (isSink(p.to)) {
        for (size_t i = 0; i < n; ++i) result.withdrawn[i] += moved[i];
        continue;
      }
      State& to = state(p.to);
      to.balance += p.amount;
      for (const State::Lot& lot : pieces) {
        to.lots.push_back(lot);
        if (lot.owner >= 0) {
          to.reached = true;
          to.received += lot.amount;
          to.layer = std::min(to.layer, lot.layer);
        }
      }
      continue;
    }

    uint32_t layer = 1;
    if (!isSink(p.from)) {
      State& s = state(p.from);
      const Paise total = sum(s.taint);
      if (total > 0) {
        layer = s.layer + 1;
        if (req.rule == Rule::VictimsFirst) {
          moved = splitProportional(s.taint, std::min(total, p.amount));
        } else {
          const Paise own = std::max<Paise>(0, s.balance - total);
          const Paise whole = total + own;
          const Paise take = std::min(p.amount, whole);
          Taint parts = s.taint;
          parts.push_back(own);
          moved = splitProportional(parts, take);
          moved.pop_back();
          // Under one rupee moves nothing, unless the account would then hold more than it has.
          if (sum(moved) < 100 && total <= whole - take) moved.assign(n, 0);
        }
        for (size_t i = 0; i < n; ++i) s.taint[i] -= moved[i];
      }
      s.balance -= p.amount;
    }
    if (report >= 0) {
      const Paise rest = p.amount - sum(moved);
      moved[report] += rest;
      result.followed[report] = rest;
    }
    if (!isSink(p.to)) state(p.to).balance += p.amount;
    if (sum(moved) == 0) continue;
    record(result, p, moved);
    if (isSink(p.to)) {
      for (size_t i = 0; i < n; ++i) result.withdrawn[i] += moved[i];
      continue;
    }
    State& to = state(p.to);
    to.reached = true;
    to.layer = std::min(to.layer, layer);
    to.received += sum(moved);
    for (size_t i = 0; i < n; ++i) to.taint[i] += moved[i];
  }

  for (auto& [no, s] : accounts) {
    if (!s.reached) continue;
    Taint held = s.taint;
    if (req.rule == Rule::OldestFirst) {
      held.assign(n, 0);
      for (const State::Lot& lot : s.lots) {
        if (lot.owner >= 0) held[lot.owner] += lot.amount;
      }
    }
    result.accounts.push_back({no, s.layer, s.balance, s.received, sum(held), held});
  }
  std::sort(result.accounts.begin(), result.accounts.end(),
            [](const TracedAccount& a, const TracedAccount& b) {
              if (a.layer != b.layer) return a.layer < b.layer;
              if (a.stolen != b.stolen) return a.stolen > b.stolen;
              return a.no < b.no;
            });
  return result;
}

}  // namespace frost::test
