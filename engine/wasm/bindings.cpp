// The engine as one JavaScript class. Numbers cross as doubles, so every value must be a
// whole number below 2^53. Answers cross as JSON text.
#include <emscripten/bind.h>

#include <cmath>
#include <cstdio>
#include <memory>
#include <string>
#include <vector>

#include "frostline/json.hpp"
#include "frostline/ledger.hpp"
#include "frostline/scenarios.hpp"
#include "frostline/sim.hpp"
#include "frostline/trace.hpp"

namespace {

using namespace frost;

constexpr double kExact = 9007199254740991.0;  // 2^53 - 1

bool whole(double v) { return v >= -kExact && v <= kExact && std::trunc(v) == v; }
bool natural(double v) { return v >= 0 && whole(v); }

class WebEngine {
 public:
  WebEngine() { reset(); }

  void reset() {
    ledger_ = std::make_unique<Ledger>();
    sim_.reset();
  }

  // Returns the AddResult: 0 added, 1 duplicate, 2 bad amount, 3 same account, 4 bad id.
  int add(double id, double from, double to, double amount, double ts) {
    if (!natural(id) || !natural(from) || !natural(to)) return int(AddResult::BadId);
    if (!whole(amount) || !whole(ts)) return int(AddResult::BadAmount);
    return int(ledger_->add({PayId(id), AcctNo(from), AcctNo(to), Paise(amount), TimeMs(ts)}));
  }

  std::string trace(const std::string& rule, const std::vector<double>& reports, double asOf) {
    TraceRequest req;
    if (!parseRule(rule, req.rule)) return R"({"error":"unknown_rule"})";
    for (double id : reports) {
      if (!natural(id)) return R"({"error":"unknown_payment"})";
      req.reports.push_back(PayId(id));
    }
    if (asOf >= 0 && whole(asOf)) req.asOf = TimeMs(asOf);
    return toJson(req, frost::trace(*ledger_, req));
  }

  std::string account(double no, double asOf) {
    const TimeMs upTo = asOf >= 0 && whole(asOf) ? TimeMs(asOf) : kNoAsOf;
    const auto [in, out] = ledger_->totalsAt(natural(no) ? AcctNo(no) : 0, upTo);
    return "{\"no\":" + std::to_string(AcctNo(natural(no) ? no : 0)) +
           ",\"balance\":" + std::to_string(in - out) + ",\"in\":" + std::to_string(in) +
           ",\"out\":" + std::to_string(out) + "}";
  }

  std::string stats() {
    char hash[17];
    std::snprintf(hash, sizeof hash, "%016llx", static_cast<unsigned long long>(ledger_->stateHash()));
    return "{\"payments\":" + std::to_string(ledger_->paymentCount()) +
           ",\"accounts\":" + std::to_string(ledger_->accountCount()) + ",\"stateHash\":\"" + hash + "\"}";
  }

  void simStart(double accounts, double seed) {
    sim_ = std::make_unique<Simulator>(uint32_t(natural(accounts) ? accounts : kSimAccounts),
                                       uint64_t(natural(seed) ? seed : 42));
    for (const Payment& p : sim_->openings()) ledger_->add(p);
  }

  void simTick(double count) {
    if (!sim_ || !natural(count)) return;
    for (uint64_t i = 0; i < uint64_t(count); ++i) ledger_->add(sim_->next());
  }

  void runScenario(const std::string& name, int step) {
    for (const Payment& p : scenarioPayments(name, step)) ledger_->add(p);
  }

  std::vector<double> firstHolds(double balance, const std::vector<double>& disputed) {
    std::vector<Paise> amounts;
    for (double d : disputed) amounts.push_back(whole(d) ? Paise(d) : 0);
    const std::vector<Paise> holds = frost::firstHolds(whole(balance) ? Paise(balance) : 0, amounts);
    return {holds.begin(), holds.end()};
  }

 private:
  std::unique_ptr<Ledger> ledger_;
  std::unique_ptr<Simulator> sim_;
};

}  // namespace

EMSCRIPTEN_BINDINGS(frostline) {
  emscripten::register_vector<double>("VectorDouble");
  emscripten::class_<WebEngine>("WebEngine")
      .constructor<>()
      .function("add", &WebEngine::add)
      .function("trace", &WebEngine::trace)
      .function("account", &WebEngine::account)
      .function("stats", &WebEngine::stats)
      .function("simStart", &WebEngine::simStart)
      .function("simTick", &WebEngine::simTick)
      .function("runScenario", &WebEngine::runScenario)
      .function("firstHolds", &WebEngine::firstHolds)
      .function("reset", &WebEngine::reset);
}
