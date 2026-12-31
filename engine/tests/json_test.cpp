#include <gtest/gtest.h>

#include "frostline/json.hpp"
#include "frostline/ledger.hpp"

using namespace frost;

TEST(Json, HasTheShapeOfE7) {
  Ledger ledger;
  ledger.add({1, kExternal, 900000, 500, 10});
  ledger.add({2, 900000, 900001, 500, 20});
  ledger.add({3, 900001, kCash, 200, 30});
  const TraceRequest req{Rule::VictimsFirst, {2}};
  EXPECT_EQ(toJson(req, trace(ledger, req)),
            R"({"rule":"victims_first","asOf":null,)"
            R"("reports":[{"paymentId":2,"followed":500,"held":300,"withdrawn":200}],)"
            R"("accounts":[{"no":900001,"layer":1,"balance":300,"received":500,"stolen":300,"byReport":[300]}],)"
            R"("payments":[{"id":2,"from":900000,"to":900001,"amount":500,"ts":20,"stolen":500,"byReport":[500]},)"
            R"({"id":3,"from":900001,"to":1,"amount":200,"ts":30,"stolen":200,"byReport":[200]}],)"
            R"("totals":{"followed":500,"held":300,"withdrawn":200,"balances":300},)"
            R"("events":2,"truncated":false})");
}

TEST(Json, KeepsAsOfAndSaysWhenItStoppedEarly) {
  Ledger ledger;
  ledger.add({1, 10, 20, 500, 10});
  const TraceRequest req{Rule::Proportional, {1}, 99, 0};
  const std::string json = toJson(req, trace(ledger, req));
  EXPECT_NE(json.find(R"("rule":"proportional","asOf":99,)"), std::string::npos) << json;
  EXPECT_NE(json.find(R"("truncated":true)"), std::string::npos) << json;
}

TEST(Json, ABadRequestIsOnlyItsErrorCode) {
  Ledger ledger;
  const TraceRequest req{Rule::OldestFirst, {5}};
  EXPECT_EQ(toJson(req, trace(ledger, req)), R"({"error":"unknown_payment"})");
}

TEST(Json, NamesEveryRuleBothWays) {
  for (Rule rule : {Rule::VictimsFirst, Rule::OldestFirst, Rule::Proportional}) {
    Rule back{};
    ASSERT_TRUE(parseRule(ruleName(rule), back));
    EXPECT_EQ(back, rule);
  }
  Rule untouched = Rule::OldestFirst;
  EXPECT_FALSE(parseRule("newest_first", untouched));
}
