// TESTING T12: several shards answer exactly as one ledger does.
#include <gtest/gtest.h>

#include <atomic>

#include "fake_disk.hpp"
#include "frostline/cluster.hpp"
#include "frostline/json.hpp"
#include "frostline/sim.hpp"
#include "random_ledger.hpp"
#include "support.hpp"

using namespace frost;
using namespace std::chrono_literals;

namespace {

// A shard in this process: a ledger that owns its share of the accounts.
struct LocalShard : ShardClient {
  Ledger ledger;
  std::atomic<bool> down = false;
  std::atomic<int> failNext = 0;  // the next so many adds do not get through
  std::atomic<int> adds = 0;
  LocalShard(uint32_t id, uint32_t n) : ledger([id, n](AcctNo a) { return shardOf(a, n) == id; }) {}

  bool add(const std::vector<Payment>& payments, AddOutcome& out) override {
    ++adds;
    if (down || failNext-- > 0) return false;
    for (const Payment& p : payments) {
      const AddResult r = ledger.add(p);
      const Account* from = ledger.account(p.from);
      const bool mine = from && ledger.owned(p.from);
      if (r == AddResult::Added && mine) ++out.added;
      if (r == AddResult::Duplicate && mine) ++out.duplicates;
    }
    return true;
  }
  bool findPayment(PayId id, bool& found, Payment& out) override {
    if (down) return false;
    found = ledger.findPayment(id, out);
    return true;
  }
  bool outflowsAfter(AcctNo a, Key after, TimeMs asOf, uint32_t limit, bool bal, std::vector<Outflow>& out) override {
    if (down) return false;
    ledger.outflowsAfter(a, after, asOf, limit, bal, out);
    return true;
  }
  bool outflowsInRange(AcctNo a, Paise lo, Paise hi, TimeMs asOf, std::vector<Outflow>& out) override {
    if (down) return false;
    ledger.outflowsInRange(a, lo, hi, asOf, out);
    return true;
  }
  bool inflowStart(AcctNo a, Key k, Paise& out) override {
    if (down) return false;
    out = ledger.inflowStart(a, k);
    return true;
  }
  bool balanceAt(AcctNo a, TimeMs asOf, Paise& out) override {
    if (down) return false;
    out = ledger.balanceAt(a, asOf);
    return true;
  }
};

struct Cluster {
  Shards shards;
  std::vector<LocalShard*> local;
  explicit Cluster(uint32_t n = 4) {
    for (uint32_t i = 0; i < n; ++i) {
      auto s = std::make_unique<LocalShard>(i, n);
      local.push_back(s.get());
      shards.push_back(std::move(s));
    }
  }
  uint64_t hash() const {
    uint64_t h = 0;
    for (const LocalShard* s : local) h ^= s->ledger.stateHash();
    return h;
  }
  uint64_t count() const {
    uint64_t n = 0;
    for (const LocalShard* s : local) n += s->ledger.paymentCount();
    return n;
  }
  std::string trace(const TraceRequest& req) {
    RemoteReader reader(shards);
    const TraceResult r = frost::trace(reader, req);
    return reader.failed() ? "unavailable" : toJson(req, r);
  }
};

// Time that only moves when someone sleeps.
struct Clock {
  std::chrono::steady_clock::time_point t{};
  std::vector<std::chrono::milliseconds> slept;
  std::mutex mutex;
  Retry retry() {
    Retry r;
    r.sleep = [this](std::chrono::milliseconds d) {
      std::lock_guard lock(mutex);
      slept.push_back(d);
      t += d;
    };
    r.now = [this] {
      std::lock_guard lock(mutex);
      return t;
    };
    return r;
  }
};

}  // namespace

// 200,000 simulated payments on one node and on four shards, then 200 traces per rule.
TEST(Cluster, FourShardsGiveTheSameJsonAsOneLedger) {
  Simulator sim(2000, 3);
  std::vector<Payment> pays = sim.openings();
  for (int i = 0; i < 200'000; ++i) pays.push_back(sim.next());
  sim.flush(pays);

  Ledger one;
  Cluster four;
  uint32_t added = 0;
  for (size_t at = 0; at < pays.size(); at += 5000) {
    const std::vector<Payment> batch(pays.begin() + long(at), pays.begin() + long(std::min(pays.size(), at + 5000)));
    for (const Payment& p : batch) one.add(p);
    added += clusterAdd(four.shards, batch).added;
  }
  EXPECT_EQ(added, pays.size());
  EXPECT_EQ(four.count(), one.paymentCount());
  EXPECT_EQ(four.hash(), one.stateHash());

  Rng rng(17);
  size_t accounts = 0;
  for (Rule rule : {Rule::VictimsFirst, Rule::OldestFirst, Rule::Proportional}) {
    for (int i = 0; i < 200; ++i) {
      TraceRequest req{rule, {}};
      for (uint64_t k = 0; k <= rng.below(3); ++k) {
        // Mostly recent payments, whose trails are short, and some old ones with long trails.
        const size_t from = i % 40 == 0 ? pays.size() / 2 : pays.size() - 4000;
        const PayId id = pays[from + rng.below(3000)].id;
        if (std::find(req.reports.begin(), req.reports.end(), id) == req.reports.end()) req.reports.push_back(id);
      }
      if (i % 3 == 0) req.asOf = pays[pays.size() - 1 - rng.below(2000)].ts;
      const TraceResult expected = trace(one, req);
      accounts += expected.accounts.size();
      ASSERT_EQ(four.trace(req), toJson(req, expected)) << "rule " << int(rule) << " trace " << i;
    }
  }
  EXPECT_GT(accounts, 1000u);
}

TEST(Cluster, APaymentLivesOnTheSendersShardAndTheReceivers) {
  Cluster c;
  AcctNo a = 100, b = 101;
  while (shardOf(b, 4) == shardOf(a, 4)) ++b;
  AcctNo same = 102;
  while (same == b || shardOf(same, 4) != shardOf(a, 4)) ++same;
  clusterAdd(c.shards, {{1, a, b, 100, 1}, {2, a, same, 100, 2}});
  Payment p{};
  int copies = 0;
  for (LocalShard* s : c.local) copies += s->ledger.findPayment(1, p);
  EXPECT_EQ(copies, 2);
  copies = 0;
  for (LocalShard* s : c.local) copies += s->ledger.findPayment(2, p);
  EXPECT_EQ(copies, 1);
  EXPECT_EQ(c.count(), 2u);
}

TEST(Cluster, CountsDuplicatesAndRefusalsAsOneEngineWould) {
  Cluster c;
  const std::vector<Payment> batch = {{1, 10, 20, 100, 1}, {2, 10, 10, 5, 2}, {3, 10, 20, 0, 3}, {0, 10, 20, 1, 4}};
  const AddOutcome first = clusterAdd(c.shards, batch);
  EXPECT_EQ(first.added, 1u);
  EXPECT_EQ(first.rejected,
            (std::vector<std::pair<uint32_t, AddResult>>{{1, AddResult::SameAccount}, {2, AddResult::BadAmount}, {3, AddResult::BadId}}));
  const AddOutcome again = clusterAdd(c.shards, batch);
  EXPECT_EQ(again.added, 0u);
  EXPECT_EQ(again.duplicates, 1u);
  EXPECT_EQ(c.count(), 1u);
}

TEST(Cluster, RetriesASlowOrRestartingShardUntilItAnswers) {
  Cluster c;
  Clock clock;
  for (LocalShard* s : c.local) s->failNext = 3;
  std::vector<Payment> batch;
  for (PayId i = 1; i <= 100; ++i) batch.push_back({i, 1000 + i, 2000 + i, 5, TimeMs(i)});
  const AddOutcome out = clusterAdd(c.shards, batch, clock.retry());
  EXPECT_FALSE(out.failed);
  EXPECT_EQ(out.added, 100u);
  EXPECT_EQ(c.count(), 100u);
  // 50 ms, then doubling.
  EXPECT_EQ(std::count(clock.slept.begin(), clock.slept.end(), 50ms), 4);
  EXPECT_EQ(std::count(clock.slept.begin(), clock.slept.end(), 200ms), 4);
}

TEST(Cluster, GivesUpOnADownShardAfterThirtySecondsAndCanBeResent) {
  Cluster c;
  Clock clock;
  c.local[2]->down = true;
  std::vector<Payment> batch;
  for (PayId i = 1; i <= 100; ++i) batch.push_back({i, 1000 + i, 2000 + i, 5, TimeMs(i)});
  EXPECT_TRUE(clusterAdd(c.shards, batch, clock.retry()).failed);
  EXPECT_EQ(*std::max_element(clock.slept.begin(), clock.slept.end()), 1000ms);
  EXPECT_LE(clock.t.time_since_epoch(), 30s);
  EXPECT_GT(clock.t.time_since_epoch(), 28s);
  c.local[2]->down = false;
  EXPECT_FALSE(clusterAdd(c.shards, batch, clock.retry()).failed);
  EXPECT_EQ(c.count(), 100u);
}

TEST(Cluster, NeverGivesAPartialTrace) {
  const test::RandomLedger random = test::randomLedger(8);
  Cluster c;
  clusterAdd(c.shards, random.pays);
  Ledger one;
  for (const Payment& p : random.pays) one.add(p);
  for (Rule rule : {Rule::VictimsFirst, Rule::OldestFirst, Rule::Proportional}) {
    TraceRequest req = random.request;
    req.rule = rule;
    const std::string whole = toJson(req, trace(one, req));
    for (uint32_t s = 0; s < 4; ++s) {
      c.local[s]->down = true;
      const std::string got = c.trace(req);
      EXPECT_TRUE(got == "unavailable" || got == whole) << "shard " << s << " rule " << int(rule);
      c.local[s]->down = false;
    }
  }
  // With every shard down nothing is claimed about an unknown payment either.
  for (LocalShard* s : c.local) s->down = true;
  EXPECT_EQ(c.trace({Rule::VictimsFirst, {999}}), "unavailable");
  RemoteReader reader(c.shards);
  EXPECT_EQ(reader.balanceAt(10, 5), 0);
  EXPECT_EQ(reader.inflowStart(10, {1, 1}), 0);
  std::vector<Outflow> out;
  reader.outflowsInRange(10, 0, 5, 9, out);
  reader.outflowsAfter(10, {0, 0}, 9, 5, false, out);
  EXPECT_TRUE(out.empty());
  EXPECT_TRUE(reader.failed());
}
