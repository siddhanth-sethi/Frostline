// TESTING T9 and T10: the writer thread.
#include <gtest/gtest.h>

#include <atomic>
#include <thread>
#include <vector>

#include "fake_disk.hpp"
#include "frostline/durable.hpp"
#include "frostline/trace.hpp"
#include "random_ledger.hpp"
#include "same.hpp"

using namespace frost;
using test::FakeDisk;
using namespace std::chrono_literals;

namespace {

std::vector<Payment> batch(PayId from, size_t n) {
  std::vector<Payment> out;
  for (size_t i = 0; i < n; ++i) out.push_back({from + i, 10 + i % 7, 20 + i % 5, Paise(100 + i), TimeMs(from + i)});
  return out;
}

struct Server {
  FakeDisk& disk;
  std::vector<std::string> fatals;
  DurableLedger ledger;
  explicit Server(FakeDisk& d, std::chrono::milliseconds commit = 1ms)
      : disk(d), ledger(d, options(commit)) {
    EXPECT_EQ(ledger.open(), "");
    disk.events.clear();
  }
  DurableOptions options(std::chrono::milliseconds commit) {
    DurableOptions o;
    o.commit = commit;
    o.fatal = [this](const std::string& why) { fatals.push_back(why); };
    o.observe = [this](const char* what) { disk.note(what); };
    return o;
  }
  uint64_t count() { return ledger.read([](Ledger& l) { return l.paymentCount(); }); }
};

}  // namespace

TEST(Writer, WritesThenSyncsThenAppliesThenAnswers) {
  FakeDisk disk;
  Server server(disk);
  const AddOutcome out = server.ledger.add(batch(1, 3));
  EXPECT_EQ(out.added, 3u);
  EXPECT_FALSE(out.failed);
  EXPECT_EQ(disk.events, (std::vector<std::string>{"write", "sync", "apply", "answer"}));
  EXPECT_EQ(server.count(), 3u);  // visible as soon as it is acknowledged
  EXPECT_EQ(server.ledger.lsn(), 3u);
}

TEST(Writer, DropsBadAndRepeatedPaymentsAndCountsThem) {
  FakeDisk disk;
  Server server(disk);
  server.ledger.add(batch(1, 2));
  disk.events.clear();
  std::vector<Payment> mixed = batch(1, 3);             // 1 and 2 are already there
  mixed.push_back({3, 10, 20, 100, 3});                 // the same id twice in one batch
  mixed.push_back({4, 10, 10, 100, 4});                 // pays itself
  mixed.push_back({5, 10, 20, 0, 5});                   // nothing
  const AddOutcome out = server.ledger.add(mixed);
  EXPECT_EQ(out.added, 1u);
  EXPECT_EQ(out.duplicates, 3u);
  ASSERT_EQ(out.rejected.size(), 2u);
  EXPECT_EQ(out.rejected[0], (std::pair<uint32_t, AddResult>{4, AddResult::SameAccount}));
  EXPECT_EQ(out.rejected[1], (std::pair<uint32_t, AddResult>{5, AddResult::BadAmount}));
  // Only duplicates: nothing needs writing, and it is still a success.
  disk.events.clear();
  EXPECT_EQ(server.ledger.add(batch(1, 3)).duplicates, 3u);
  EXPECT_EQ(disk.events, (std::vector<std::string>{"apply", "answer"}));
}

TEST(Writer, GroupsBatchesThatArriveTogether) {
  FakeDisk disk;
  Server server(disk, 200ms);
  std::vector<std::future<AddOutcome>> waiting;
  for (PayId i = 0; i < 50; ++i) waiting.push_back(server.ledger.submit(batch(1 + i * 10, 10)));
  for (auto& f : waiting) EXPECT_EQ(f.get().added, 10u);
  EXPECT_LE(std::count(disk.events.begin(), disk.events.end(), "write"), 3);
  EXPECT_EQ(server.count(), 500u);
  EXPECT_GT(server.ledger.commitP99Ms(), 0.0);
  EXPECT_EQ(server.ledger.perSecond(), 500u);
}

TEST(Writer, AFailedSyncIsFatalAndNothingIsApplied) {
  FakeDisk disk;
  Server server(disk);
  disk.failSync = true;
  EXPECT_TRUE(server.ledger.add(batch(1, 2)).failed);
  EXPECT_EQ(server.fatals, std::vector<std::string>{"sync failed"});
  EXPECT_EQ(server.count(), 0u);
  disk.failSync = false;
  EXPECT_TRUE(server.ledger.add(batch(9, 1)).failed);  // never retried
  EXPECT_EQ(server.fatals.size(), 1u);
}

TEST(WriterDeathTest, AFailedSyncExitsWithCode74) {
  GTEST_FLAG_SET(death_test_style, "threadsafe");
  EXPECT_EXIT(
      {
        FakeDisk disk;
        DurableLedger ledger(disk);
        ledger.open();
        disk.failSync = true;
        ledger.add(batch(1, 1));
      },
      ::testing::ExitedWithCode(74), "sync failed");
}

TEST(Writer, AFullDiskFailsThatBatchKeepsReadingAndRestartsClean) {
  FakeDisk disk;
  uint64_t hash = 0;
  {
    Server server(disk);
    ASSERT_EQ(server.ledger.add(batch(1, 3)).added, 3u);
    disk.room = 20;
    const AddOutcome out = server.ledger.add(batch(4, 3));
    EXPECT_TRUE(out.failed);
    EXPECT_EQ(out.added, 0u);
    EXPECT_EQ(server.count(), 3u);  // reads still work
    EXPECT_TRUE(server.fatals.empty());
    disk.room = SIZE_MAX;
    EXPECT_EQ(server.ledger.add(batch(4, 3)).added, 3u);
    hash = server.ledger.read([](Ledger& l) { return l.stateHash(); });
  }
  Server again(disk);
  EXPECT_EQ(again.ledger.recovery().payments, 6u);
  EXPECT_EQ(again.ledger.recovery().tornBytes, 0u);
  EXPECT_TRUE(again.ledger.recovery().verified);
  EXPECT_EQ(again.ledger.read([](Ledger& l) { return l.stateHash(); }), hash);
}

TEST(Writer, AWriteThatCannotBeUndoneIsFatal) {
  FakeDisk disk;
  Server server(disk);
  disk.room = 5;
  disk.failTruncate = true;
  EXPECT_TRUE(server.ledger.add(batch(1, 1)).failed);
  EXPECT_EQ(server.fatals, std::vector<std::string>{"a failed write could not be undone"});
}

TEST(Writer, RefusesWhatItCannotSave) {
  FakeDisk disk;
  DurableLedger unopened(disk);
  EXPECT_TRUE(unopened.add(batch(1, 1)).failed);
  Server server(disk);
  EXPECT_TRUE(server.ledger.add(batch(1, kMaxRecordPayments + 1)).failed);
  disk.files[walName(0)][3] = 'x';
  DurableLedger broken(disk);
  EXPECT_NE(broken.open(), "");
}

TEST(Writer, SavesWhatIsQueuedBeforeStopping) {
  FakeDisk disk;
  std::future<AddOutcome> last;
  {
    Server server(disk, 500ms);
    last = server.ledger.submit(batch(1, 5));
  }
  EXPECT_EQ(last.get().added, 5u);
  Server again(disk);
  EXPECT_EQ(again.count(), 5u);
}

// T10: many traces while one writer adds. Every answer must add up.
TEST(Writer, EightReadersTraceWhileOneWriterAdds) {
  FakeDisk disk;
  Server server(disk);
  const test::RandomLedger random = test::randomLedger(11);
  std::vector<Payment> first(random.pays.begin(), random.pays.begin() + 20);
  ASSERT_EQ(server.ledger.add(first).added, 20u);

  std::atomic<bool> done = false;
  std::atomic<uint64_t> traces = 0;
  std::vector<std::thread> readers;
  for (int t = 0; t < 8; ++t) {
    readers.emplace_back([&, t] {
      TraceRequest req{Rule(t % 3), {random.pays[0].id, random.pays[5].id}};
      while (!done || traces < 80) {
        const TraceResult r = server.ledger.read([&](Ledger& l) { return trace(l, req); });
        ASSERT_EQ(r.error, "");
        test::expectAddsUp(r);
        ++traces;
      }
    });
  }
  for (size_t i = 20; i < random.pays.size(); ++i) {
    ASSERT_EQ(server.ledger.add({random.pays[i]}).added, 1u);
  }
  done = true;
  for (std::thread& r : readers) r.join();
  EXPECT_GE(traces, 80u);
}

// A shared lock that favours readers would let a steady stream of traces hold payments out for
// ever. Here eight readers overlap all the time, and the write must still get its turn.
TEST(Writer, GetsItsTurnWhileReadersNeverPause) {
  FakeDisk disk;
  Server server(disk);
  ASSERT_EQ(server.ledger.add(batch(1, 3)).added, 3u);
  std::atomic<bool> done = false;
  std::atomic<int> reading = 0;
  std::vector<std::thread> readers;
  for (int t = 0; t < 8; ++t) {
    readers.emplace_back([&] {
      while (!done) {
        server.ledger.read([&](Ledger& l) {
          ++reading;
          // Stay inside long enough that someone else is always inside too.
          std::this_thread::sleep_for(500us);
          return l.paymentCount();
        });
      }
    });
  }
  while (reading < 100) std::this_thread::yield();
  std::future<AddOutcome> write = server.ledger.submit(batch(100, 1));
  const bool inTime = write.wait_for(10s) == std::future_status::ready;
  done = true;
  for (std::thread& r : readers) r.join();
  EXPECT_TRUE(inTime) << "the readers starved the writer";
  EXPECT_EQ(write.get().added, 1u);
}
