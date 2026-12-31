#include "frostline/trace.hpp"

#include <ankerl/unordered_dense.h>

#include <algorithm>
#include <deque>
#include <numeric>
#include <queue>

namespace frost {
namespace {

using Taint = std::vector<Paise>;

// Outflows fetched per account at a time. Under victims_first an account is often visited once
// and pays out once, so a few are fetched first, doubling while they keep being used. Under
// proportional an account keeps paying out stolen money, so the full page pays off at once.
constexpr uint32_t kFirstPage = 4, kPage = 32;

Paise sum(const Taint& t) { return std::accumulate(t.begin(), t.end(), Paise{0}); }

// The answer while it is being built.
class Result {
 public:
  explicit Result(size_t reports) {
    out.followed.assign(reports, 0);
    out.withdrawn.assign(reports, 0);
  }

  void record(const Payment& p, const Taint& moved) {
    const auto [it, added] = paymentAt_.try_emplace(p.id, out.payments.size());
    if (added) out.payments.push_back({p, 0, Taint(moved.size(), 0)});
    TracedPayment& t = out.payments[it->second];
    for (size_t v = 0; v < moved.size(); ++v) t.byReport[v] += moved[v];
    t.stolen += sum(moved);
  }

  TraceResult finish(LedgerReader& ledger, TimeMs asOf) {
    for (TracedAccount& a : out.accounts) a.balance = ledger.balanceAt(a.no, asOf);
    std::sort(out.accounts.begin(), out.accounts.end(),
              [](const TracedAccount& a, const TracedAccount& b) {
                if (a.layer != b.layer) return a.layer < b.layer;
                if (a.stolen != b.stolen) return a.stolen > b.stolen;
                return a.no < b.no;
              });
    std::sort(out.payments.begin(), out.payments.end(),
              [](const TracedPayment& a, const TracedPayment& b) {
                return keyOf(a.pay) < keyOf(b.pay);
              });
    return std::move(out);
  }

  TraceResult out;

 private:
  ankerl::unordered_dense::map<PayId, size_t> paymentAt_;
};

struct Report {
  Payment pay;
  size_t index;  // its place in the request, which is its place in byReport
};

// ---- victims_first and proportional: walk payments in time order ----

struct Active {
  AcctNo no = 0;
  uint32_t layer = UINT32_MAX;
  Taint taint;
  Paise total = 0, received = 0;
  std::deque<Outflow> page;  // the next outflows, oldest first
  uint32_t fetch = 0;  // how many outflows to ask for next
  Key cursor{std::numeric_limits<TimeMs>::min(), 0};  // everything up to here is done
  bool queued = false;
};

struct Event {
  Key key;
  uint8_t kind;  // 0: the next outflow of act[ref]. 1: report ref, if nothing carried it.
  uint32_t ref;
};
struct Later {
  bool operator()(const Event& a, const Event& b) const {
    if (!(a.key == b.key)) return b.key < a.key;
    if (a.kind != b.kind) return a.kind > b.kind;
    return a.ref > b.ref;
  }
};

class Walk {
 public:
  Walk(LedgerReader& ledger, const TraceRequest& req, const std::vector<Report>& reports)
      : ledger_(ledger), req_(req), reports_(reports), done_(reports.size()), result_(reports.size()) {
    for (size_t i = 0; i < reports.size(); ++i) reportOf_[reports[i].pay.id] = i;
  }

  TraceResult run() {
    for (size_t i = 0; i < reports_.size(); ++i) {
      if (reports_[i].pay.ts <= req_.asOf) heap_.push({keyOf(reports_[i].pay), 1, uint32_t(i)});
    }
    uint64_t events = 0;
    while (!heap_.empty()) {
      if (events == req_.maxEvents) {
        result_.out.truncated = true;
        break;
      }
      const Event ev = heap_.top();
      heap_.pop();
      ++events;
      if (ev.kind == 1) {
        report(ev.ref);
      } else {
        outflow(ev.ref);
      }
    }
    result_.out.events = events;
    for (const Active& a : act_) {
      result_.out.accounts.push_back({a.no, a.layer, 0, a.received, a.total, a.taint});
    }
    return result_.finish(ledger_, req_.asOf);
  }

 private:
  // A reported payment that carried no earlier victim's money.
  void report(uint32_t r) {
    if (done_[r]) return;
    done_[r] = true;
    Taint moved(reports_.size(), 0);
    moved[r] = reports_[r].pay.amount;
    result_.out.followed[r] = reports_[r].pay.amount;
    deliver(reports_[r].pay, moved, 1);
  }

  void outflow(uint32_t i) {
    Active& a = act_[i];
    const Outflow o = a.page.front();
    a.page.pop_front();
    a.cursor = keyOf(o.pay);
    a.queued = false;

    Taint moved = req_.rule == Rule::VictimsFirst
                      ? splitProportional(a.taint, std::min(a.total, o.pay.amount))
                      : splitWithOwn(a, o);
    for (size_t v = 0; v < moved.size(); ++v) a.taint[v] -= moved[v];
    a.total -= sum(moved);
    const uint32_t layer = a.layer + 1;

    // A reported payment: earlier victims keep their part, this victim gets the rest.
    const auto found = reportOf_.find(o.pay.id);
    if (found != reportOf_.end() && !done_[found->second]) {
      const size_t r = found->second;
      done_[r] = true;
      const Paise rest = o.pay.amount - sum(moved);
      moved[r] += rest;
      result_.out.followed[r] = rest;
    }
    queueNext(i);
    if (sum(moved) > 0) deliver(o.pay, moved, layer);
  }

  // proportional: the payment carries the same mix as the balance, own money included.
  static Taint splitWithOwn(const Active& a, const Outflow& o) {
    const Paise own = std::max<Paise>(0, o.balanceBefore - a.total);
    const Paise whole = a.total + own;
    const Paise take = std::min(o.pay.amount, whole);
    Taint parts = a.taint;
    parts.push_back(own);
    Taint moved = splitProportional(parts, take);
    moved.pop_back();
    // Under one rupee carries nothing, unless the account would then hold more than it has.
    if (sum(moved) < 100 && a.total <= whole - take) moved.assign(moved.size(), 0);
    return moved;
  }

  uint32_t firstPage() const { return req_.rule == Rule::VictimsFirst ? kFirstPage : kPage; }

  void queueNext(uint32_t i) {
    Active& a = act_[i];
    if (a.queued || a.total == 0) return;
    if (a.page.empty()) {
      ledger_.outflowsAfter(a.no, a.cursor, req_.asOf, a.fetch, req_.rule == Rule::Proportional, buffer_);
      a.page.assign(buffer_.begin(), buffer_.end());
      a.fetch = std::min(a.fetch * 2, kPage);
    }
    if (a.page.empty()) return;  // the money stays here
    heap_.push({keyOf(a.page.front().pay), 0, i});
    a.queued = true;
  }

  void deliver(const Payment& p, const Taint& moved, uint32_t layer) {
    result_.record(p, moved);
    if (isSink(p.to)) {
      for (size_t v = 0; v < moved.size(); ++v) result_.out.withdrawn[v] += moved[v];
      return;
    }
    const auto [it, added] = actAt_.try_emplace(p.to, uint32_t(act_.size()));
    if (added) {
      act_.emplace_back();
      act_.back().no = p.to;
      act_.back().taint.assign(reports_.size(), 0);
      act_.back().fetch = firstPage();
    }
    const uint32_t i = it->second;
    Active& b = act_[i];
    b.layer = std::min(b.layer, layer);
    for (size_t v = 0; v < moved.size(); ++v) b.taint[v] += moved[v];
    b.total += sum(moved);
    b.received += sum(moved);
    if (b.queued) return;
    // Outflows before this money arrived could not have carried it.
    while (!b.page.empty() && !(keyOf(p) < keyOf(b.page.front().pay))) {
      b.page.pop_front();
      b.fetch = firstPage();  // what was fetched ahead went unused
    }
    if (b.cursor < keyOf(p)) b.cursor = keyOf(p);
    queueNext(i);
  }

  LedgerReader& ledger_;
  const TraceRequest& req_;
  const std::vector<Report>& reports_;
  std::vector<bool> done_;
  Result result_;
  std::deque<Active> act_;  // a deque, so references stay valid as accounts are added
  ankerl::unordered_dense::map<AcctNo, uint32_t> actAt_;
  ankerl::unordered_dense::map<PayId, size_t> reportOf_;
  std::priority_queue<Event, std::vector<Event>, Later> heap_;
  std::vector<Outflow> buffer_;
};

// ---- oldest_first: follow ranges ----

// Each account has a money line. Every incoming payment owns the range
// [total in before it, that + amount); every outgoing payment uses up the range
// [total out before it, that + amount). Where they overlap, the payment carried that money.
using Range = std::pair<Paise, Paise>;  // [first, second)

struct Item {
  AcctNo acct;
  Paise lo, hi;
  uint32_t layer;
  Key from;  // the payment that brought this money; only later payments can carry it
};

class Ranges {
 public:
  Ranges(LedgerReader& ledger, const TraceRequest& req, std::vector<Report> reports)
      : ledger_(ledger), req_(req), reports_(std::move(reports)), result_(reports_.size()) {
    std::sort(reports_.begin(), reports_.end(),
              [](const Report& a, const Report& b) { return keyOf(a.pay) < keyOf(b.pay); });
    for (const Report& r : reports_) isReport_[r.pay.id] = true;
  }

  TraceResult run() {
    for (const Report& r : reports_) {
      if (r.pay.ts > req_.asOf) continue;
      if (result_.out.truncated || events_ == req_.maxEvents) {
        result_.out.truncated = true;
        break;
      }
      ++events_;
      start(r);
      drain(r.index);
    }
    result_.out.events = events_;
    return result_.finish(ledger_, req_.asOf);
  }

 private:
  // Queues the part of a reported payment that no earlier victim's trail already covers.
  void start(const Report& r) {
    const Payment& p = r.pay;
    const Paise at = isSink(p.to) ? 0 : ledger_.inflowStart(p.to, keyOf(p));
    const std::vector<Range> free = unclaimed(p.id, {at, at + p.amount});
    Paise size = 0;
    for (const Range& f : free) size += f.second - f.first;
    result_.out.followed[r.index] = size;
    if (size == 0) return;
    record(p, r.index, size);
    if (isSink(p.to)) {
      result_.out.withdrawn[r.index] += size;
      return;
    }
    for (const Range& f : free) queue_.push_back({p.to, f.first, f.second, 1, keyOf(p)});
  }

  void drain(size_t v) {
    while (!queue_.empty()) {
      if (events_ == req_.maxEvents) {
        // Stop here: what is still queued stays where it is.
        result_.out.truncated = true;
        for (const Item& it : queue_) keep(it, v, it.hi - it.lo);
        queue_.clear();
        return;
      }
      ++events_;
      const Item it = queue_.front();
      queue_.pop_front();

      Paise moved = 0;
      ledger_.outflowsInRange(it.acct, it.lo, it.hi, req_.asOf, buffer_);
      for (const Outflow& o : buffer_) {
        const Paise a = std::max(it.lo, o.cumBefore);
        const Paise b = std::min(it.hi, o.cumBefore + o.pay.amount);
        // An account that overspent could seem to pay out money before receiving it.
        if (b <= a || !(it.from < keyOf(o.pay))) continue;
        moved += b - a;
        record(o.pay, v, b - a);
        const Paise base = isSink(o.pay.to) ? 0 : ledger_.inflowStart(o.pay.to, keyOf(o.pay));
        const Paise from = base + (a - o.cumBefore);
        if (isReport_.contains(o.pay.id)) claimed_[o.pay.id].push_back({from, from + (b - a)});
        if (isSink(o.pay.to)) {
          result_.out.withdrawn[v] += b - a;
        } else {
          queue_.push_back({o.pay.to, from, from + (b - a), it.layer + 1, keyOf(o.pay)});
        }
      }
      keep(it, v, it.hi - it.lo - moved);
    }
  }

  // Notes that an account received a range, and how much of it is still there.
  void keep(const Item& it, size_t v, Paise held) {
    const auto [at, added] = accountAt_.try_emplace(it.acct, result_.out.accounts.size());
    if (added) {
      result_.out.accounts.push_back({it.acct, it.layer, 0, 0, 0, Taint(reports_.size(), 0)});
    }
    TracedAccount& a = result_.out.accounts[at->second];
    a.layer = std::min(a.layer, it.layer);
    a.received += it.hi - it.lo;
    a.byReport[v] += held;
    a.stolen += held;
  }

  void record(const Payment& p, size_t v, Paise amount) {
    Taint moved(reports_.size(), 0);
    moved[v] = amount;
    result_.record(p, moved);
  }

  std::vector<Range> unclaimed(PayId id, Range whole) const {
    const auto found = claimed_.find(id);
    if (found == claimed_.end()) return {whole};
    std::vector<Range> taken = found->second;
    std::sort(taken.begin(), taken.end());
    std::vector<Range> free;
    Paise at = whole.first;
    for (const Range& t : taken) {
      if (t.first > at) free.push_back({at, std::min(t.first, whole.second)});
      at = std::max(at, t.second);
    }
    if (at < whole.second) free.push_back({at, whole.second});
    return free;
  }

  LedgerReader& ledger_;
  const TraceRequest& req_;
  std::vector<Report> reports_;  // in key order; index is the place in the request
  Result result_;
  std::deque<Item> queue_;  // first in, first out
  ankerl::unordered_dense::map<AcctNo, size_t> accountAt_;
  ankerl::unordered_dense::map<PayId, bool> isReport_;
  ankerl::unordered_dense::map<PayId, std::vector<Range>> claimed_;
  std::vector<Outflow> buffer_;
  uint64_t events_ = 0;
};

}  // namespace

std::vector<Paise> splitProportional(std::span<const Paise> parts, Paise take) {
  std::vector<Paise> out(parts.size(), 0);
  using U = unsigned __int128;
  U total = 0;
  for (Paise p : parts) total += U(p);
  if (take <= 0 || total == 0) return out;

  struct Rem {
    U r;
    size_t i;
  };
  std::vector<Rem> rems;
  Paise given = 0;
  for (size_t i = 0; i < parts.size(); ++i) {
    const U num = U(parts[i]) * U(take);
    out[i] = Paise(num / total);
    given += out[i];
    rems.push_back({num % total, i});
  }
  std::sort(rems.begin(), rems.end(),
            [](const Rem& a, const Rem& b) { return a.r != b.r ? a.r > b.r : a.i < b.i; });
  for (size_t k = 0; given < take; ++k) {
    ++out[rems[k].i];
    ++given;
  }
  return out;
}

std::vector<Paise> firstHolds(Paise balance, std::span<const Paise> disputed) {
  Paise left = std::max<Paise>(balance, 0);
  std::vector<Paise> holds;
  for (Paise d : disputed) {
    const Paise hold = std::clamp<Paise>(d, 0, left);
    holds.push_back(hold);
    left -= hold;
  }
  return holds;
}

TraceResult trace(LedgerReader& ledger, const TraceRequest& req) {
  auto fail = [](const char* error) {
    TraceResult r;
    r.error = error;
    return r;
  };
  if (req.reports.empty()) return fail("no_reports");
  if (req.reports.size() > kMaxReports) return fail("too_many_reports");
  std::vector<PayId> sorted = req.reports;
  std::sort(sorted.begin(), sorted.end());
  if (std::adjacent_find(sorted.begin(), sorted.end()) != sorted.end()) return fail("duplicate_report");

  std::vector<Report> reports;
  for (size_t i = 0; i < req.reports.size(); ++i) {
    Payment p{};
    if (!ledger.findPayment(req.reports[i], p)) return fail("unknown_payment");
    reports.push_back({p, i});
  }
  if (req.rule == Rule::OldestFirst) return Ranges(ledger, req, std::move(reports)).run();
  return Walk(ledger, req, reports).run();
}

}  // namespace frost
