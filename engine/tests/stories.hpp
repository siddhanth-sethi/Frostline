#pragma once
// Small traces with exact answers worked out by hand, in rupees.
#include <gtest/gtest.h>

#include <algorithm>
#include <string>
#include <vector>

#include "examples.hpp"

namespace frost::test {

constexpr AcctNo kV = 10, kV2 = 11, kA = 20, kB = 30;
constexpr TimeMs kTen = 36'000'000;  // 10:00

constexpr Paise rupees(double r) { return Paise(r * 100 + 0.5); }

// Builds a story: payments happen one second apart in the order written.
struct Story {
  std::vector<Payment> pays;
  std::vector<PayId> reports;
  TimeMs clock = kTen;
  PayId nextId = 1;

  PayId pay(AcctNo from, AcctNo to, double amount) {
    pays.push_back({nextId, from, to, rupees(amount), clock += 1000});
    return nextId++;
  }
  void has(AcctNo who, double amount) { pay(kExternal, who, amount); }
  // A victim is given the money first, then pays it away and reports it.
  PayId scam(AcctNo victim, AcctNo to, double amount) {
    has(victim, amount);
    const PayId id = pay(victim, to, amount);
    reports.push_back(id);
    return id;
  }
};

// What an account holds of each victim's money, in rupees, in report order.
inline std::vector<Paise> holds(const TraceResult& r, AcctNo no) {
  const TracedAccount* a = find(r, no);
  return a ? a->byReport : std::vector<Paise>(r.followed.size(), 0);
}
inline std::vector<Paise> paise(std::initializer_list<double> v) {
  std::vector<Paise> out;
  for (double x : v) out.push_back(rupees(x));
  return out;
}

struct Want {
  AcctNo account;
  std::vector<Paise> holds;
};

inline void expectStory(const Tracer& trace, const Story& s, Rule rule, const std::vector<Want>& want,
                        TimeMs asOf = kNoAsOf) {
  SCOPED_TRACE("rule " + std::to_string(int(rule)));
  const TraceResult r = trace(s.pays, {rule, s.reports, asOf});
  ASSERT_EQ(r.error, "");
  for (const Want& w : want) EXPECT_EQ(holds(r, w.account), w.holds) << "account " << w.account;
}

inline void expectStories(const Tracer& trace, const std::vector<Rule>& rules) {
  auto all = [&](const Story& s, const std::vector<Want>& want) {
    for (Rule rule : rules) expectStory(trace, s, rule, want);
  };
  auto only = [&](Rule rule, const Story& s, const std::vector<Want>& want) {
    if (std::find(rules.begin(), rules.end(), rule) != rules.end()) expectStory(trace, s, rule, want);
  };
  const Rule VF = Rule::VictimsFirst, O = Rule::OldestFirst, P = Rule::Proportional;

  {  SCOPED_TRACE("money paid in stays where it landed");
    Story s;
    s.has(kA, 50);
    s.scam(kV, kA, 100);
    all(s, {{kA, paise({100})}});
  }
  {  SCOPED_TRACE("all of it passed on");
    Story s;
    s.scam(kV, kA, 100);
    s.pay(kA, kB, 100);
    all(s, {{kA, paise({0})}, {kB, paise({100})}});
  }
  {  SCOPED_TRACE("spending before the scam carries nothing");
    Story s;
    s.has(kA, 50);
    s.pay(kA, kB, 30);
    s.scam(kV, kA, 100);
    all(s, {{kA, paise({100})}, {kB, paise({0})}});
  }
  {  SCOPED_TRACE("the same millisecond, the lower id goes first");
    Story s;
    s.has(kA, 100);
    s.has(kV, 100);
    s.pays.push_back({6, kV, kA, rupees(100), kTen + 60'000});
    s.pays.push_back({5, kA, kB, rupees(40), kTen + 60'000});
    s.reports = {6};
    all(s, {{kA, paise({100})}, {kB, paise({0})}});
  }
  {  SCOPED_TRACE("own money already there, in either arrival order");
    Story s;
    s.has(kA, 100);
    s.scam(kV, kA, 100);
    s.pay(kA, kB, 50);
    for (int turn = 0; turn < 2; ++turn) {
      only(VF, s, {{kA, paise({50})}, {kB, paise({50})}});
      only(O, s, {{kA, paise({100})}, {kB, paise({0})}});
      only(P, s, {{kA, paise({75})}, {kB, paise({25})}});
      std::reverse(s.pays.begin(), s.pays.end());  // the same again, added the other way round
    }
  }
  {  SCOPED_TRACE("two victims in one account");
    Story s;
    s.scam(kV, kA, 100);
    s.scam(kV2, kA, 300);
    s.pay(kA, kB, 200);
    only(VF, s, {{kA, paise({50, 150})}, {kB, paise({50, 150})}});
    only(P, s, {{kA, paise({50, 150})}, {kB, paise({50, 150})}});
    only(O, s, {{kA, paise({0, 200})}, {kB, paise({100, 100})}});
  }
  {  SCOPED_TRACE("money that comes back");
    Story s;
    s.scam(kV, kA, 100);
    s.pay(kA, kB, 60);
    s.pay(kB, kA, 60);
    all(s, {{kA, paise({100})}, {kB, paise({0})}});
    for (Rule rule : rules) {
      const TraceResult r = trace(s.pays, {rule, s.reports});
      ASSERT_NE(find(r, kA), nullptr);
      EXPECT_EQ(find(r, kA)->received, rupees(160));
    }
  }
  {  SCOPED_TRACE("part taken out as cash");
    Story s;
    s.scam(kV, kA, 100);
    s.pay(kA, kCash, 70);
    all(s, {{kA, paise({30})}});
    for (Rule rule : rules) EXPECT_EQ(trace(s.pays, {rule, s.reports}).withdrawn, paise({70}));
  }
  {  SCOPED_TRACE("the onward payment is reported too");
    Story s;
    s.scam(kV, kA, 100);
    s.reports.push_back(s.pay(kA, kB, 100));
    all(s, {{kB, paise({100, 0})}});
    for (Rule rule : rules) EXPECT_EQ(trace(s.pays, {rule, s.reports}).followed, paise({100, 0}));
  }
  {  SCOPED_TRACE("a second victim whose payment carries some of the first's money");
    Story s;
    s.has(kA, 50);
    s.scam(kV, kA, 100);
    s.reports.push_back(s.pay(kA, kB, 120));
    only(VF, s, {{kB, paise({100, 20})}, {kA, paise({0, 0})}});
    only(O, s, {{kB, paise({70, 50})}, {kA, paise({30, 0})}});
    only(P, s, {{kB, paise({80, 40})}, {kA, paise({20, 0})}});
  }
  {  SCOPED_TRACE("as of a time");
    Story s;
    s.has(kV, 100);
    s.pays.push_back({50, kV, kA, rupees(100), kTen + 3'600'000});
    s.pays.push_back({51, kA, kB, rupees(60), kTen + 3'600'000 + 120'000});
    s.reports = {50};
    for (Rule rule : rules) {
      expectStory(trace, s, rule, {{kA, paise({100})}, {kB, paise({0})}}, kTen + 3'600'000 + 60'000);
      expectStory(trace, s, rule, {{kA, paise({40})}, {kB, paise({60})}}, kTen + 3'600'000 + 120'000);
    }
  }
  {  SCOPED_TRACE("one rupee among a thousand");
    Story s;
    s.has(kA, 1000);
    s.scam(kV, kA, 1);
    s.pay(kA, kB, 500);
    only(VF, s, {{kB, paise({1})}});
    only(O, s, {{kA, paise({1})}, {kB, paise({0})}});
    only(P, s, {{kA, paise({1})}, {kB, paise({0})}});
  }
  {  SCOPED_TRACE("half a rupee, all of it");
    Story s;
    s.scam(kV, kA, 0.50);
    s.pay(kA, kB, 0.50);
    all(s, {{kB, paise({0.50})}});
  }
  {  SCOPED_TRACE("a chain of 1,000 accounts");
    Story s;
    s.scam(kV, 1000, 100);
    for (AcctNo a = 1000; a < 1999; ++a) s.pay(a, a + 1, 100);
    all(s, {{1999, paise({100})}, {1000, paise({0})}});
    for (Rule rule : rules) {
      const TraceResult r = trace(s.pays, {rule, s.reports});
      ASSERT_NE(find(r, 1999), nullptr);
      EXPECT_EQ(find(r, 1999)->layer, 1000u);
    }
  }
  {  SCOPED_TRACE("paid on to 5,000 people");
    Story s;
    s.scam(kV, kA, 100);
    for (AcctNo p = 0; p < 5000; ++p) s.pay(kA, 100'000 + p, 0.02);
    for (Rule rule : rules) {
      const TraceResult r = trace(s.pays, {rule, s.reports});
      ASSERT_EQ(r.accounts.size(), 5001u);
      EXPECT_EQ(holds(r, kA), paise({0}));
      for (const TracedAccount& a : r.accounts) {
        if (a.no != kA) { ASSERT_EQ(a.stolen, rupees(0.02)) << a.no; }
      }
    }
  }
}

}  // namespace frost::test
