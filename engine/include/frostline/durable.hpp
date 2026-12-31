#pragma once
// A ledger whose payments are on disk before anyone can see them (SERVER S2).
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <future>
#include <mutex>
#include <optional>
#include <shared_mutex>
#include <string>
#include <thread>
#include <vector>

#include "frostline/ledger.hpp"
#include "frostline/wal.hpp"

namespace frost {

struct AddOutcome {
  // On a shard these count only payments whose sender it owns, so that shards add up.
  uint32_t added = 0, duplicates = 0;
  std::vector<std::pair<uint32_t, AddResult>> rejected;  // index in the batch, and why
  bool failed = false;  // the batch could not be saved; nothing in it was added
};

struct RecoveryInfo {
  uint64_t payments = 0, tornBytes = 0, millis = 0;
  bool verified = true;  // the rebuilt ledger matches what the log says it should be
};

struct DurableOptions {
  std::chrono::milliseconds commit{2};  // longest wait to group writes
  uint64_t fileLimit = kWalFileLimit;
  Ledger::Owns owns;           // for a shard: which accounts are its own
  unsigned threads = 0;        // for recovery; 0 means one per core
  // Called when carrying on would risk losing data. The default exits with code 74.
  std::function<void(const std::string&)> fatal;
  std::function<void(const char*)> observe;  // tests watch the order of "apply" and "answer"
};

class DurableLedger {
 public:
  DurableLedger(Disk& disk, DurableOptions options = {});
  ~DurableLedger();  // saves what is queued, then stops

  // Rebuilds the ledger from the log and starts the writer. Returns "" or what is wrong.
  std::string open();
  const RecoveryInfo& recovery() const { return recovery_; }

  // Queues a batch of at most kMaxRecordPayments. The future is ready once it is on disk.
  std::future<AddOutcome> submit(std::vector<Payment> payments);
  AddOutcome add(std::vector<Payment> payments) { return submit(std::move(payments)).get(); }

  // Runs f on the ledger while no payment is being applied. Any number may read at once.
  template <class F>
  auto read(F&& f) {
    // Pass the turnstile first, so that readers arriving while the writer waits queue behind
    // it. On its own the shared lock favours readers, and a steady stream of traces would
    // keep payments from ever being applied.
    { std::lock_guard turn(turn_); }
    std::shared_lock lock(data_);
    return f(ledger_);
  }

  uint64_t lsn() const { return lsn_; }  // payments saved in the log
  double commitP99Ms();
  uint64_t perSecond();

 private:
  using Clock = std::chrono::steady_clock;
  struct Pending {
    std::vector<Payment> payments;
    std::promise<AddOutcome> done;
    AddOutcome outcome;
    Clock::time_point at;
  };

  void write();  // the one writer thread
  void commit(std::vector<Pending>& group);
  void answer(std::vector<Pending>& group);
  void refuse(std::vector<Pending>& group);

  Disk& disk_;
  DurableOptions options_;
  Ledger ledger_;
  std::mutex turn_;
  std::shared_mutex data_;
  std::optional<LogWriter> log_;
  std::atomic<uint64_t> lsn_ = 0;
  RecoveryInfo recovery_;

  std::mutex queueMutex_;
  std::condition_variable wake_;
  std::deque<Pending> queue_;
  size_t queued_ = 0;  // payments waiting
  bool stopping_ = false, dead_ = false;
  std::thread writer_;

  std::mutex statsMutex_;
  std::deque<double> latencies_;  // the last thousand, in milliseconds
  std::deque<std::pair<Clock::time_point, uint32_t>> recent_;
};

}  // namespace frost
