// Writes cases that the browser build must answer exactly as the native build does:
// the worked examples of E3, the small stories of T4 and 500 random ledgers.
// One JSON object per line, to the file named by FROST_PARITY_OUT.
#include <gtest/gtest.h>

#include <cstdio>
#include <cstdlib>
#include <fstream>

#include "../tests/examples.hpp"
#include "../tests/random_ledger.hpp"
#include "../tests/stories.hpp"
#include "frostline/json.hpp"
#include "frostline/ledger.hpp"

using namespace frost;

namespace {

std::string quoted(const std::string& s) {
  std::string out = "\"";
  for (char c : s) {
    if (c == '"' || c == '\\') out += '\\';
    out += c;
  }
  return out + "\"";
}

TraceResult traceAndWrite(std::ofstream& out, const std::vector<Payment>& pays, const TraceRequest& req) {
  Ledger ledger;
  for (const Payment& p : pays) ledger.add(p);
  const TraceResult result = trace(ledger, req);
  char hash[17];
  std::snprintf(hash, sizeof hash, "%016llx", static_cast<unsigned long long>(ledger.stateHash()));
  out << "{\"payments\":[";
  for (size_t i = 0; i < pays.size(); ++i) {
    const Payment& p = pays[i];
    out << (i ? "," : "") << '[' << p.id << ',' << p.from << ',' << p.to << ',' << p.amount << ',' << p.ts << ']';
  }
  out << "],\"rule\":\"" << ruleName(req.rule) << "\",\"reports\":[";
  for (size_t i = 0; i < req.reports.size(); ++i) out << (i ? "," : "") << req.reports[i];
  out << "],\"asOf\":" << (req.asOf == kNoAsOf ? -1 : req.asOf) << ",\"hash\":\"" << hash
      << "\",\"expected\":" << quoted(toJson(req, result)) << "}\n";
  return result;
}

}  // namespace

TEST(Parity, WritesCases) {
  const char* path = std::getenv("FROST_PARITY_OUT");
  ASSERT_NE(path, nullptr) << "set FROST_PARITY_OUT to the file to write";
  std::ofstream out(path);
  ASSERT_TRUE(out.good()) << path;

  const test::Tracer record = [&](const std::vector<Payment>& pays, const TraceRequest& req) {
    return traceAndWrite(out, pays, req);
  };
  test::expectOfficialExample1(record);
  test::expectOfficialExample2(record);
  test::expectAshaStory(record);
  test::expectStories(record, test::kEveryRule);
  const Scenario ring = scenario("ring");
  for (Rule rule : test::kEveryRule) record(test::paymentsOf(ring), {rule, ring.reports});

  for (uint64_t seed = 1; seed <= 500; ++seed) {
    const test::RandomLedger ledger = test::randomLedger(seed);
    TraceRequest req = ledger.request;
    req.rule = test::kEveryRule[seed % 3];
    record(ledger.pays, req);
  }
  ASSERT_TRUE(out.good());
}
