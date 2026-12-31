#include "frostline/trace.hpp"

#include <ankerl/unordered_dense.h>

#include <algorithm>
#include <deque>
#include <numeric>
#include <queue>

namespace frost {
namespace {

using Taint = std::vector<Paise>;

constexpr uint32_t kPage = 32;  // outflows fetched per account at a time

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

  void queueNext(uint32_t i) {
    Active& a = act_[i];
    if (a.queued || a.total == 0) return;
    if (a.page.empty()) {
      ledger_.outflowsAfter(a.no, a.cursor, req_.asOf, kPage, req_.rule == Rule::Proportional, buffer_);
      a.page.assign(buffer_.begin(), buffer_.end());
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
    }
    const uint32_t i = it->second;
    Active& b = act_[i];
    b.layer = std::min(b.layer, layer);
    for (size_t v = 0; v < moved.size(); ++v) b.taint[v] += moved[v];
    b.total += sum(moved);
    b.received += sum(moved);
    if (b.queued) return;
    // Outflows before this money arrived could not have carried it.
    while (!b.page.empty() && !(keyOf(p) < keyOf(b.page.front().pay))) b.page.pop_front();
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
  return Walk(ledger, req, reports).run();
}

}  // namespace frost
