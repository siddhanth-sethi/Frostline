// frostline-cli <scenario> [--json <rule>]
// Runs a story (asha, ring, official-1, official-2) and prints what each rule says.
#include <cstdio>
#include <map>
#include <string>
#include <vector>

#include "frostline/json.hpp"
#include "frostline/ledger.hpp"
#include "frostline/scenarios.hpp"

using namespace frost;

namespace {

// 12345678 paise -> "1,23,456.78", grouped the Indian way.
std::string rupees(Paise p) {
  const Paise a = p < 0 ? -p : p;
  std::string whole = std::to_string(a / 100);
  for (int at = int(whole.size()) - 3; at > 0; at -= 2) whole.insert(size_t(at), ",");
  const std::string paise = std::to_string(100 + a % 100).substr(1);
  return (p < 0 ? "-" : "") + whole + "." + paise;
}

struct Column {
  std::string title;
  Paise (*value)(const TraceResult&, AcctNo watch, size_t index, AcctNo account);
  size_t index;
  AcctNo account;
};

Paise leftFor(const TraceResult& r, AcctNo watch, size_t v, AcctNo) {
  for (const TracedAccount& a : r.accounts) {
    if (a.no == watch) return a.byReport[v];
  }
  return 0;
}
Paise heldBy(const TraceResult& r, AcctNo, size_t, AcctNo account) {
  for (const TracedAccount& a : r.accounts) {
    if (a.no == account) return a.stolen;
  }
  return 0;
}
Paise cashOut(const TraceResult& r, AcctNo, size_t v, AcctNo) { return r.withdrawn[v]; }

void row(const std::string& head, const std::vector<std::string>& cells) {
  std::printf("| %-28s", head.c_str());
  for (const std::string& c : cells) std::printf(" | %14s", c.c_str());
  std::printf(" |\n");
}

// The ring is too wide for a table of accounts, so its totals are printed instead.
void printRing(Ledger& ledger, const Scenario& s) {
  row("Ring", {"accounts", "followed", "withdrawn", "held"});
  for (Rule rule : {Rule::VictimsFirst, Rule::OldestFirst, Rule::Proportional}) {
    const TraceResult r = trace(ledger, {rule, s.reports});
    Paise followed = 0, withdrawn = 0, held = 0;
    for (size_t v = 0; v < r.followed.size(); ++v) {
      followed += r.followed[v];
      withdrawn += r.withdrawn[v];
    }
    for (const TracedAccount& a : r.accounts) held += a.stolen;
    row(ruleName(rule), {std::to_string(r.accounts.size()), rupees(followed), rupees(withdrawn), rupees(held)});
  }
}

}  // namespace

int main(int argc, char** argv) {
  const std::string name = argc > 1 ? argv[1] : "";
  const Scenario s = scenario(name);
  if (s.payments.empty()) {
    std::fprintf(stderr, "usage: frostline-cli asha|ring|official-1|official-2 [--json <rule>]\n");
    return 2;
  }
  Ledger ledger;
  for (const ScenarioPayment& p : s.payments) ledger.add(p.pay);

  if (argc > 2) {
    TraceRequest req{Rule::VictimsFirst, s.reports};
    if (std::string(argv[2]) != "--json" || (argc > 3 && !parseRule(argv[3], req.rule))) {
      std::fprintf(stderr, "usage: frostline-cli <scenario> [--json victims_first|oldest_first|proportional]\n");
      return 2;
    }
    std::printf("%s\n", toJson(req, trace(ledger, req)).c_str());
    return 0;
  }

  if (name == "ring") {
    printRing(ledger, s);
    return 0;
  }
  const bool story = name == "asha";
  std::vector<Column> columns;
  std::vector<std::string> titles;
  if (story) {
    columns = {{"Mule 1", heldBy, 0, 900001}, {"Mule 2", heldBy, 0, 900002},
               {"Ravi", heldBy, 0, 900003}, {"Wholesaler", heldBy, 0, 900004},
               {"Cash", cashOut, 0, 0}};
  } else {
    const std::string letters = name == "official-1" ? "ABC" : "VWXYZ";
    for (size_t v = 0; v < s.reports.size(); ++v) {
      columns.push_back({std::string(1, letters[v]), leftFor, v, 0});
    }
  }
  for (const Column& c : columns) titles.push_back(c.title);
  row(story ? "Expected stolen" : "Expected left in " + std::to_string(s.watch), titles);

  for (Rule rule : {Rule::VictimsFirst, Rule::OldestFirst, Rule::Proportional}) {
    const TraceResult r = trace(ledger, {rule, s.reports});
    std::vector<std::string> cells;
    for (const Column& c : columns) cells.push_back(rupees(c.value(r, s.watch, c.index, c.account)));
    row(ruleName(rule), cells);
  }

  if (!story) {
    // First holds are made in complaint order, then shown in the same columns as above.
    std::map<PayId, Paise> amount;
    for (const ScenarioPayment& p : s.payments) amount[p.pay.id] = p.pay.amount;
    std::vector<Paise> disputed;
    for (PayId id : s.complaintOrder) disputed.push_back(amount[id]);
    const std::vector<Paise> holds = firstHolds(ledger.balanceAt(s.watch, kNoAsOf), disputed);
    std::map<PayId, Paise> held;
    for (size_t i = 0; i < holds.size(); ++i) held[s.complaintOrder[i]] = holds[i];
    std::vector<std::string> cells;
    for (PayId id : s.reports) cells.push_back(rupees(held[id]));
    row("firstHolds", cells);
  }
  return 0;
}
