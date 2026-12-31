// TESTING T7: any bytes become a small ledger and a request. The always-true checks hold.
//
// Half of the inputs keep every account solvent, and those must also match the slow checker.
// The other half may overdraw, as hand-made data can: the trace must still finish and every
// report's money must still add up.
#include <algorithm>
#include <cstddef>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <vector>

#include "frostline/ledger.hpp"
#include "frostline/trace.hpp"
#include "slow_checker.hpp"

using namespace frost;

namespace {

struct Bytes {
  const uint8_t* at;
  size_t left;
  uint64_t take(int n) {
    uint64_t v = 0;
    for (int i = 0; i < n && left; ++i, --left) v = v << 8 | *at++;
    return v;
  }
};

void require(bool ok, const char* what) {
  if (!ok) {
    std::fprintf(stderr, "check failed: %s\n", what);
    std::abort();
  }
}

}  // namespace

extern "C" int LLVMFuzzerTestOneInput(const uint8_t* data, size_t size) {
  Bytes in{data, size};
  const uint64_t flags = in.take(1);
  const bool solvent = flags & 1;
  TraceRequest req;
  req.rule = Rule((flags >> 1) % 3);
  const uint64_t reports = 1 + (flags >> 3) % 6;
  if (flags & 64) req.asOf = TimeMs(in.take(2));
  if (flags & 128) req.maxEvents = in.take(1) % 20;
  std::vector<uint64_t> picks;
  for (uint64_t i = 0; i < reports; ++i) picks.push_back(in.take(1));

  std::vector<Payment> pays;
  std::map<AcctNo, Paise> balance;
  TimeMs ts = 1;
  while (in.left && pays.size() < 200) {
    const uint64_t who = in.take(1);
    const AcctNo from = who % 16 == 0 ? kExternal : 10 + who % 8;
    AcctNo to = (who >> 4) % 16 == 0 ? kCash : 10 + (who >> 4) % 8;
    if (from == to) to = 10 + (to - 10 + 1) % 8;
    Paise amount = 1 + Paise(in.take(2));
    ts += TimeMs(in.take(1) % 3);
    AcctNo sender = from;
    if (solvent && sender != kExternal) {
      if (balance[sender] == 0) sender = kExternal;
      else amount = std::min(amount, balance[sender]);
    }
    if (sender == to) continue;
    if (sender != kExternal) balance[sender] -= amount;
    if (!isSink(to)) balance[to] += amount;
    pays.push_back({PayId(pays.size() + 1), sender, to, amount, ts});
  }
  if (pays.empty()) return 0;
  for (uint64_t pick : picks) {
    const PayId id = pays[pick % pays.size()].id;
    if (std::find(req.reports.begin(), req.reports.end(), id) == req.reports.end()) req.reports.push_back(id);
  }

  Ledger ledger;
  // Added backwards, so late arrivals are exercised too.
  for (size_t i = pays.size(); i-- > 0;) require(ledger.add(pays[i]) == AddResult::Added, "add");
  const TraceResult r = trace(ledger, req);
  require(r.error.empty(), "no error");

  for (size_t v = 0; v < req.reports.size(); ++v) {
    Paise held = 0;
    for (const TracedAccount& a : r.accounts) {
      require(a.byReport[v] >= 0, "nothing negative");
      held += a.byReport[v];
    }
    require(held + r.withdrawn[v] == r.followed[v], "held + withdrawn == followed");
  }
  if (!solvent || r.truncated) return 0;
  for (const TracedAccount& a : r.accounts) require(a.stolen <= a.balance, "stolen <= balance");

  const TraceResult slow = test::slowTrace(pays, req);
  require(slow.followed == r.followed, "followed matches slow");
  require(slow.withdrawn == r.withdrawn, "withdrawn matches slow");
  require(slow.accounts.size() == r.accounts.size(), "same accounts as slow");
  for (size_t i = 0; i < r.accounts.size(); ++i) {
    const TracedAccount &x = r.accounts[i], &y = slow.accounts[i];
    require(x.no == y.no && x.layer == y.layer && x.byReport == y.byReport &&
                x.received == y.received && x.balance == y.balance,
            "account matches slow");
  }
  require(slow.payments.size() == r.payments.size(), "same payments as slow");
  for (size_t i = 0; i < r.payments.size(); ++i) {
    require(slow.payments[i].pay.id == r.payments[i].pay.id &&
                slow.payments[i].byReport == r.payments[i].byReport,
            "payment matches slow");
  }
  return 0;
}
