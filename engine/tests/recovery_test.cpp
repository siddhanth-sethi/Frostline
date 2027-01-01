// Recovery from the log.
#include <gtest/gtest.h>

#include <cstring>

#include "fake_disk.hpp"
#include "frostline/crc32c.hpp"
#include "frostline/durable.hpp"
#include "random_ledger.hpp"
#include "same.hpp"

using namespace frost;
using test::FakeDisk;

namespace {

std::unique_ptr<DurableLedger> start(Disk& disk, unsigned threads = 4, uint64_t fileLimit = kWalFileLimit) {
  DurableOptions o;
  o.threads = threads;
  o.fileLimit = fileLimit;
  auto ledger = std::make_unique<DurableLedger>(disk, std::move(o));
  EXPECT_EQ(ledger->open(), "");
  return ledger;
}

uint64_t hashOf(DurableLedger& d) {
  return d.read([](Ledger& l) { return l.stateHash(); });
}

// A log spread over several files, with late payments in it.
test::RandomLedger fill(Disk& disk, uint64_t seed) {
  test::RandomLedger random = test::randomLedger(seed);
  Rng rng(seed);
  std::vector<Payment> arrival = random.pays;
  for (size_t i = arrival.size(); i > 1; --i) std::swap(arrival[i - 1], arrival[rng.below(i)]);
  auto live = start(disk, 1, 2000);
  for (size_t at = 0; at < arrival.size(); at += 7) {
    const size_t end = std::min(arrival.size(), at + 7);
    live->add({arrival.begin() + long(at), arrival.begin() + long(end)});
  }
  return random;
}

}  // namespace

TEST(Recovery, OneThreadOrEightGiveTheSameLedger) {
  FakeDisk disk;
  const test::RandomLedger random = fill(disk, 5);
  ASSERT_GT(disk.list().size(), 3u);  // several files
  Ledger fresh;
  for (const Payment& p : random.pays) fresh.add(p);
  for (unsigned threads : {1u, 8u, 0u}) {
    auto back = start(disk, threads);
    const RecoveryInfo& r = back->recovery();
    EXPECT_TRUE(r.verified) << threads;
    EXPECT_EQ(r.payments, random.pays.size());
    EXPECT_EQ(r.tornBytes, 0u);
    EXPECT_EQ(hashOf(*back), fresh.stateHash());
    for (Rule rule : {Rule::VictimsFirst, Rule::OldestFirst, Rule::Proportional}) {
      TraceRequest req = random.request;
      req.rule = rule;
      test::expectSame(back->read([&](Ledger& l) { return trace(l, req); }), trace(fresh, req));
    }
  }
}

TEST(Recovery, RecoveringTwiceChangesNothing) {
  FakeDisk disk;
  fill(disk, 6);
  const uint64_t first = hashOf(*start(disk));
  const auto files = disk.files;
  EXPECT_EQ(hashOf(*start(disk)), first);
  EXPECT_EQ(disk.files, files);
}

TEST(Recovery, CarriesOnAfterAHalfWrittenRecord) {
  FakeDisk disk;
  {
    auto live = start(disk);
    live->add({{1, 10, 20, 100, 1}});
    live->add({{2, 10, 20, 200, 2}});
  }
  std::string& file = disk.files[walName(0)];
  file.resize(file.size() - 13);  // the power went during the second write
  {
    auto back = start(disk);
    EXPECT_EQ(back->recovery().payments, 1u);
    EXPECT_GT(back->recovery().tornBytes, 0u);
    EXPECT_TRUE(back->recovery().verified);
    EXPECT_EQ(back->add({{3, 10, 20, 300, 3}}).added, 1u);
  }
  auto again = start(disk);
  EXPECT_EQ(again->recovery().payments, 2u);
  EXPECT_EQ(again->recovery().tornBytes, 0u);
  EXPECT_TRUE(again->recovery().verified);
}

// Every checksum can be right and the ledger still be wrong: the state hash catches that.
TEST(Recovery, SaysWhenTheRebuiltLedgerIsNotTheOneThatWasWritten) {
  FakeDisk disk;
  start(disk)->add({{1, 10, 20, 100, 1}, {2, 10, 20, 200, 2}});
  std::string& file = disk.files[walName(0)];
  const size_t body = kWalHeader + kRecordPrefix;
  file[body + kBodyHeader + 24] += 1;  // the first payment's amount
  const uint32_t crc = crc32c(file.data() + body, file.size() - body);
  std::memcpy(file.data() + kWalHeader + 4, &crc, sizeof crc);
  auto back = start(disk);
  EXPECT_FALSE(back->recovery().verified);
}

// The same payment twice in a log cannot come from this writer.
TEST(Recovery, DoesNotVerifyALogThatRepeatsAPayment) {
  FakeDisk disk;
  LogWriter log(disk, 0);
  const Payment p{1, 10, 20, 100, 1};
  log.append({&p, 1}, hashPayment(p));
  log.append({&p, 1}, hashPayment(p));
  EXPECT_FALSE(start(disk)->recovery().verified);
}

TEST(Recovery, CountsSavedPaymentsFromWhereTheLogLeftOff) {
  FakeDisk disk;
  start(disk)->add({{1, 10, 20, 100, 1}, {2, 10, 20, 200, 2}});
  auto back = start(disk);
  EXPECT_EQ(back->lsn(), 2u);
  back->add({{3, 10, 20, 300, 3}});
  EXPECT_EQ(back->lsn(), 3u);
}
