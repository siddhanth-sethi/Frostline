#pragma once
// The official examples and the demo story, run through any tracer, so the slow checker and the
// fast one are held to the same hand-worked numbers.
#include <gtest/gtest.h>

#include <algorithm>
#include <functional>
#include <map>
#include <string>
#include <vector>

#include "frostline/scenarios.hpp"
#include "frostline/trace.hpp"

namespace frost::test {

using Tracer = std::function<TraceResult(const std::vector<Payment>&, const TraceRequest&)>;

inline std::vector<Payment> paymentsOf(const Scenario& s) {
  std::vector<Payment> out;
  for (const ScenarioPayment& p : s.payments) out.push_back(p.pay);
  return out;
}

inline const TracedAccount* find(const TraceResult& r, AcctNo no) {
  for (const TracedAccount& a : r.accounts) {
    if (a.no == no) return &a;
  }
  return nullptr;
}

inline const std::vector<Rule> kEveryRule = {Rule::VictimsFirst, Rule::OldestFirst, Rule::Proportional};

inline bool wanted(const std::vector<Rule>& rules, Rule r) {
  return std::find(rules.begin(), rules.end(), r) != rules.end();
}

inline void expectOfficialExample1(const Tracer& trace, const std::vector<Rule>& rules = kEveryRule) {
  const Scenario s = scenario("official-1");
  const std::map<Rule, std::vector<Paise>> left = {
      {Rule::VictimsFirst, {0, 800000, 15000000}},  // the official answer
      {Rule::OldestFirst, {0, 887300, 15000000}},
      {Rule::Proportional, {13040, 874143, 15000000}},
  };
  for (const auto& [rule, want] : left) {
    if (!wanted(rules, rule)) continue;
    SCOPED_TRACE("rule " + std::to_string(int(rule)));
    const TraceResult r = trace(paymentsOf(s), {rule, s.reports});
    ASSERT_EQ(r.error, "");
    const TracedAccount* a = find(r, s.watch);
    ASSERT_NE(a, nullptr);
    EXPECT_EQ(a->byReport, want);
    EXPECT_EQ(a->balance, 15887300);
    EXPECT_EQ(r.followed, (std::vector<Paise>{9700000, 5800000, 15000000}));
  }
}

inline void expectOfficialExample2(const Tracer& trace, const std::vector<Rule>& rules = kEveryRule) {
  const Scenario s = scenario("official-2");
  const std::vector<Paise> official = {6944697, 3128882, 4069508, 4069508, 2441705};
  const std::map<Rule, std::vector<Paise>> left = {
      {Rule::VictimsFirst, official},
      {Rule::Proportional, official},
      {Rule::OldestFirst, {3810000, 3844300, 5000000, 5000000, 3000000}},
  };
  for (const auto& [rule, want] : left) {
    if (!wanted(rules, rule)) continue;
    SCOPED_TRACE("rule " + std::to_string(int(rule)));
    const TraceResult r = trace(paymentsOf(s), {rule, s.reports});
    ASSERT_EQ(r.error, "");
    const TracedAccount* a = find(r, s.watch);
    ASSERT_NE(a, nullptr);
    EXPECT_EQ(a->byReport, want);
    EXPECT_EQ(a->balance, 20654300);
  }
}

// Asha's story: what each account holds, what left as cash, and the balances.
inline void expectAshaStory(const Tracer& trace, const std::vector<Rule>& rules = kEveryRule) {
  const Scenario s = scenario("asha");
  // `touched` is the total balance of the accounts the stolen money reached. Under
  // oldest_first Ravi pays out of its own money, so the wholesaler is not one of them.
  struct Row { Paise mule1, mule2, ravi, wholesaler, cash, touched; };
  const std::map<Rule, Row> rows = {
      {Rule::VictimsFirst, {1910000, 1000000, 0, 90000, 2000000, 17300000}},
      {Rule::OldestFirst, {1910000, 1500000, 90000, 0, 1500000, 4300000}},
      {Rule::Proportional, {1910000, 1285714, 42381, 47619, 1714286, 17300000}},
  };
  for (const auto& [rule, want] : rows) {
    if (!wanted(rules, rule)) continue;
    SCOPED_TRACE("rule " + std::to_string(int(rule)));
    const TraceResult r = trace(paymentsOf(s), {rule, s.reports});
    ASSERT_EQ(r.error, "");
    auto stolen = [&](AcctNo no) {
      const TracedAccount* a = find(r, no);
      return a ? a->stolen : 0;
    };
    EXPECT_EQ(stolen(900001), want.mule1);
    EXPECT_EQ(stolen(900002), want.mule2);
    EXPECT_EQ(stolen(900003), want.ravi);
    EXPECT_EQ(stolen(900004), want.wholesaler);
    EXPECT_EQ(r.withdrawn, std::vector<Paise>{want.cash});
    EXPECT_EQ(r.followed, std::vector<Paise>{5000000});
    Paise balances = 0;
    for (const TracedAccount& a : r.accounts) balances += a.balance;
    EXPECT_EQ(balances, want.touched);
    ASSERT_NE(find(r, 900001), nullptr);
    EXPECT_EQ(find(r, 900001)->balance, 1910000);
    EXPECT_EQ(find(r, 900002)->balance, 1500000);
  }
}

}  // namespace frost::test
