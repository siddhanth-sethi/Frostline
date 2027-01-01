// bench trace <payments> [accounts]   times traces on a simulated ledger held in memory
// bench trails <payments> [accounts]  says what the slowest victims_first traces are made of
// bench recovery <payments> <dir>     writes a log of that many payments, then times reading it back
// Each prints "name=value" lines for scripts/bench-report.mjs.
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <string>
#include <vector>

#include "frostline/durable.hpp"
#include "frostline/json.hpp"
#include "frostline/sim.hpp"
#include "frostline/trace.hpp"

using namespace frost;
using Clock = std::chrono::steady_clock;

namespace {

double since(Clock::time_point t) { return std::chrono::duration<double>(Clock::now() - t).count(); }

// Memory this process holds now, in bytes (Linux).
uint64_t resident() {
  std::ifstream status("/proc/self/status");
  for (std::string line; std::getline(status, line);) {
    if (line.starts_with("VmRSS:")) return std::strtoull(line.c_str() + 6, nullptr, 10) * 1024;
  }
  return 0;
}

// A simulated ledger, and the payments in it that a victim could report: not deposits.
struct Loaded {
  Ledger ledger;
  std::vector<PayId> reportable;
  uint64_t bytesPerPayment = 0;
};

Loaded load(uint64_t payments, uint32_t accounts) {
  Loaded out;
  Simulator sim(accounts);
  const uint64_t before = resident();
  out.reportable.reserve(payments);
  const uint64_t listed = payments * sizeof(PayId);
  for (const Payment& p : sim.openings()) out.ledger.add(p);
  for (uint64_t i = 0; i < payments; ++i) {
    const Payment p = sim.next();
    out.ledger.add(p);
    if (p.from != kExternal) out.reportable.push_back(p.id);
  }
  // What the ledger itself takes: the list of reportable ids is this program's own.
  const uint64_t held = resident() - before;
  out.bytesPerPayment = (held > listed ? held - listed : held) / out.ledger.paymentCount();
  std::printf("payments=%llu\naccounts=%llu\nbytes_per_payment=%llu\n",
              static_cast<unsigned long long>(out.ledger.paymentCount()),
              static_cast<unsigned long long>(out.ledger.accountCount()),
              static_cast<unsigned long long>(out.bytesPerPayment));
  return out;
}

struct Sample {
  double millis;
  uint64_t events, followed, accounts;
  bool truncated;
};

// 1,000 traces, each of one payment chosen at random, the same ones for every rule.
std::vector<Sample> sample(Loaded& loaded, Rule rule) {
  Rng rng(2026);
  std::vector<Sample> out;
  for (int i = 0; i < 1000; ++i) {
    const TraceRequest req{rule, {loaded.reportable[rng.below(loaded.reportable.size())]}};
    const Clock::time_point start = Clock::now();
    const TraceResult r = trace(loaded.ledger, req);
    const double millis = since(start) * 1000;
    out.push_back({millis, r.events, r.payments.size(), r.accounts.size(), r.truncated});
  }
  std::sort(out.begin(), out.end(), [](const Sample& a, const Sample& b) { return a.millis < b.millis; });
  return out;
}

int traces(uint64_t payments, uint32_t accounts) {
  Loaded loaded = load(payments, accounts);
  for (Rule rule : {Rule::VictimsFirst, Rule::OldestFirst, Rule::Proportional}) {
    const std::vector<Sample> all = sample(loaded, rule);
    std::vector<uint64_t> events;
    uint64_t truncated = 0;
    for (const Sample& t : all) {
      events.push_back(t.events);
      truncated += t.truncated;
    }
    std::sort(events.begin(), events.end());
    const char* name = ruleName(rule);
    std::printf("%s_p50_ms=%.3f\n%s_p95_ms=%.3f\n%s_p99_ms=%.3f\n", name, all[499].millis, name,
                all[949].millis, name, all[989].millis);
    std::printf("%s_events_p50=%llu\n%s_events_p99=%llu\n%s_truncated=%llu\n", name,
                static_cast<unsigned long long>(events[499]), name, static_cast<unsigned long long>(events[989]),
                name, static_cast<unsigned long long>(truncated));
    std::fflush(stdout);
  }
  return 0;
}

// The middle value of one figure over a band of traces.
template <class Fn>
double middle(const std::vector<Sample>& all, size_t from, size_t to, Fn figure) {
  std::vector<double> values;
  for (size_t i = from; i < to; ++i) values.push_back(figure(all[i]));
  std::sort(values.begin(), values.end());
  return values[values.size() / 2];
}

// Is a slow trace slow per payment, or does it just follow more of them? Compares the slowest
// 1% with the 10% around the median.
int trails(uint64_t payments, uint32_t accounts) {
  Loaded loaded = load(payments, accounts);
  const std::vector<Sample> all = sample(loaded, Rule::VictimsFirst);
  std::printf("p50_ms=%.3f\np99_ms=%.3f\n", all[499].millis, all[989].millis);
  const struct { const char* name; size_t from, to; } bands[] = {{"typical", 450, 550}, {"slowest", 990, 1000}};
  for (const auto& b : bands) {
    auto put = [&](const char* what, double value) { std::printf("%s_%s=%.3f\n", b.name, what, value); };
    put("ms", middle(all, b.from, b.to, [](const Sample& t) { return t.millis; }));
    put("followed", middle(all, b.from, b.to, [](const Sample& t) { return double(t.followed); }));
    put("accounts", middle(all, b.from, b.to, [](const Sample& t) { return double(t.accounts); }));
    put("steps", middle(all, b.from, b.to, [](const Sample& t) { return double(t.events); }));
    put("us_per_payment", middle(all, b.from, b.to, [](const Sample& t) {
      return t.millis * 1000 / double(std::max<uint64_t>(t.followed, 1));
    }));
  }
  return 0;
}

int recovery(uint64_t payments, const std::string& folder) {
  auto disk = openDisk(folder);
  {
    LogWriter log(*disk, 0);
    Simulator sim;
    std::vector<Payment> batch = sim.openings();
    uint64_t hash = 0, made = 0;
    while (made < payments || !batch.empty()) {
      while (batch.size() < 20'000 && made < payments) {
        batch.push_back(sim.next());
        ++made;
      }
      for (const Payment& p : batch) hash ^= hashPayment(p);
      if (!log.append(batch, hash) || !log.sync()) return 1;
      batch.clear();
    }
  }
  DurableLedger ledger(*disk);
  const Clock::time_point start = Clock::now();
  if (!ledger.open().empty()) return 1;
  const double seconds = since(start);
  std::printf("recovery_payments=%llu\nrecovery_seconds=%.2f\nrecovery_verified=%d\n",
              static_cast<unsigned long long>(ledger.recovery().payments), seconds,
              ledger.recovery().verified ? 1 : 0);
  return ledger.recovery().verified ? 0 : 1;
}

}  // namespace

int main(int argc, char** argv) {
  const std::string what = argc > 1 ? argv[1] : "";
  const uint64_t payments = argc > 2 ? std::strtoull(argv[2], nullptr, 10) : 0;
  const uint32_t accounts = argc > 3 ? uint32_t(std::strtoull(argv[3], nullptr, 10)) : kSimAccounts;
  if (what == "trace" && payments > 0) return traces(payments, accounts);
  if (what == "trails" && payments > 0) return trails(payments, accounts);
  if (what == "recovery" && payments > 0 && argc > 3) return recovery(payments, argv[3]);
  std::fprintf(stderr, "usage: bench trace|trails <payments> [accounts] | bench recovery <payments> <folder>\n");
  return 2;
}
