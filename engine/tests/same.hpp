#pragma once
// Two answers to the same question, compared field by field. Event counts are left out:
// they measure the work, not the answer.
#include <gtest/gtest.h>

#include "frostline/trace.hpp"

namespace frost::test {

inline void expectSame(const TraceResult& a, const TraceResult& b) {
  ASSERT_EQ(a.error, b.error);
  ASSERT_EQ(a.followed, b.followed);
  ASSERT_EQ(a.withdrawn, b.withdrawn);
  ASSERT_EQ(a.accounts.size(), b.accounts.size());
  for (size_t i = 0; i < a.accounts.size(); ++i) {
    const TracedAccount &x = a.accounts[i], &y = b.accounts[i];
    ASSERT_EQ(x.no, y.no);
    ASSERT_EQ(x.layer, y.layer) << "account " << x.no;
    ASSERT_EQ(x.balance, y.balance) << "account " << x.no;
    ASSERT_EQ(x.received, y.received) << "account " << x.no;
    ASSERT_EQ(x.stolen, y.stolen) << "account " << x.no;
    ASSERT_EQ(x.byReport, y.byReport) << "account " << x.no;
  }
  ASSERT_EQ(a.payments.size(), b.payments.size());
  for (size_t i = 0; i < a.payments.size(); ++i) {
    ASSERT_EQ(a.payments[i].pay.id, b.payments[i].pay.id);
    ASSERT_EQ(a.payments[i].stolen, b.payments[i].stolen) << "payment " << a.payments[i].pay.id;
    ASSERT_EQ(a.payments[i].byReport, b.payments[i].byReport) << "payment " << a.payments[i].pay.id;
  }
}

// Always true: each report's money is all accounted for, and nothing stolen exceeds a balance.
inline void expectAddsUp(const TraceResult& r) {
  for (size_t v = 0; v < r.followed.size(); ++v) {
    Paise held = 0;
    for (const TracedAccount& a : r.accounts) held += a.byReport[v];
    ASSERT_EQ(held + r.withdrawn[v], r.followed[v]) << "report " << v;
  }
  for (const TracedAccount& a : r.accounts) {
    ASSERT_GE(a.stolen, 0) << "account " << a.no;
    ASSERT_LE(a.stolen, a.balance) << "account " << a.no;
  }
}

}  // namespace frost::test
