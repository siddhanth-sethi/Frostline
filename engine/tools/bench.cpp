// bench trace <payments>            times traces on a simulated ledger held in memory
// bench recovery <payments> <dir>   writes a log of that many payments, then times reading it back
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

int traces(uint64_t payments) {
  Simulator sim;
  const uint64_t before = resident();
  Ledger ledger;
  std::vector<PayId> reportable;
  reportable.reserve(payments);
  const uint64_t listed = payments * sizeof(PayId);
  for (const Payment& p : sim.openings()) ledger.add(p);
  for (uint64_t i = 0; i < payments; ++i) {
    const Payment p = sim.next();
    ledger.add(p);
    // A victim reports money they paid: not a deposit.
    if (p.from != kExternal) reportable.push_back(p.id);
  }
  std::printf("payments=%llu\naccounts=%llu\n", static_cast<unsigned long long>(ledger.paymentCount()),
              static_cast<unsigned long long>(ledger.accountCount()));
  // What the ledger itself takes: the list of reportable ids is this program's own.
  const uint64_t held = resident() - before;
  std::printf("bytes_per_payment=%llu\n",
              static_cast<unsigned long long>((held > listed ? held - listed : held) / ledger.paymentCount()));

  for (Rule rule : {Rule::VictimsFirst, Rule::OldestFirst, Rule::Proportional}) {
    Rng rng(2026);  // the same 1,000 reported payments for every rule
    std::vector<double> millis;
    std::vector<uint64_t> events;
    uint64_t truncated = 0;
    for (int i = 0; i < 1000; ++i) {
      const TraceRequest req{rule, {reportable[rng.below(reportable.size())]}};
      const Clock::time_point start = Clock::now();
      const TraceResult r = trace(ledger, req);
      millis.push_back(since(start) * 1000);
      events.push_back(r.events);
      truncated += r.truncated;
    }
    std::sort(millis.begin(), millis.end());
    std::sort(events.begin(), events.end());
    const char* name = ruleName(rule);
    std::printf("%s_p50_ms=%.3f\n%s_p95_ms=%.3f\n%s_p99_ms=%.3f\n", name, millis[499], name, millis[949], name,
                millis[989]);
    std::printf("%s_events_p50=%llu\n%s_events_p99=%llu\n%s_truncated=%llu\n", name,
                static_cast<unsigned long long>(events[499]), name, static_cast<unsigned long long>(events[989]),
                name, static_cast<unsigned long long>(truncated));
    std::fflush(stdout);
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
  if (what == "trace" && payments > 0) return traces(payments);
  if (what == "recovery" && payments > 0 && argc > 3) return recovery(payments, argv[3]);
  std::fprintf(stderr, "usage: bench trace <payments> | bench recovery <payments> <folder>\n");
  return 2;
}
