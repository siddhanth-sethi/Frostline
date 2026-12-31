#include "frostline/durable.hpp"

#include <unistd.h>

#include <algorithm>
#include <cstdio>
#include <cstdlib>

namespace frost {
namespace {

// Group writes up to about a megabyte.
constexpr size_t kGroupPayments = (1 << 20) / sizeof(Payment);

}  // namespace

DurableLedger::DurableLedger(Disk& disk, DurableOptions options)
    : disk_(disk), options_(std::move(options)), ledger_(options_.owns) {
  if (!options_.fatal) {
    options_.fatal = [](const std::string& why) {
      std::fprintf(stderr, "fatal: %s\n", why.c_str());
      // Exit at once, without retrying: the kernel may already have thrown the data away.
      ::_exit(74);
    };
  }
  if (!options_.observe) options_.observe = [](const char*) {};
}

DurableLedger::~DurableLedger() {
  {
    std::lock_guard lock(queueMutex_);
    stopping_ = true;
  }
  wake_.notify_all();
  if (writer_.joinable()) writer_.join();
}

// Recovery (SERVER S2): read and check every record, store all the payments, then build the
// account lists on several threads, and compare the result with what the log recorded.
std::string DurableLedger::open() {
  const Clock::time_point started = Clock::now();
  bool everyOneStored = true;
  const LogContents log = readLog(disk_, [&](const Payment& p) {
    if (ledger_.store(p) != AddResult::Added) everyOneStored = false;
  });
  if (!log.error.empty()) return log.error;
  const unsigned threads = options_.threads ? options_.threads : std::thread::hardware_concurrency();
  ledger_.buildIndexes(threads);
  recovery_.payments = log.payments;
  recovery_.tornBytes = log.tornBytes;
  recovery_.verified = everyOneStored && ledger_.stateHash() == log.stateHash;
  recovery_.millis = uint64_t(std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - started).count());

  log_.emplace(disk_, log.payments, options_.fileLimit);
  if (log_->broken()) return "the log cannot be opened for writing";
  lsn_ = log.payments;
  writer_ = std::thread([this] { write(); });
  return "";
}

std::future<AddOutcome> DurableLedger::submit(std::vector<Payment> payments) {
  Pending pending;
  pending.payments = std::move(payments);
  pending.at = Clock::now();
  std::future<AddOutcome> done = pending.done.get_future();
  {
    std::lock_guard lock(queueMutex_);
    if (dead_ || stopping_ || !writer_.joinable() || pending.payments.size() > kMaxRecordPayments) {
      pending.outcome.failed = true;
      pending.done.set_value(pending.outcome);
      return done;
    }
    queued_ += pending.payments.size();
    queue_.push_back(std::move(pending));
  }
  wake_.notify_all();
  return done;
}

void DurableLedger::write() {
  for (;;) {
    std::vector<Pending> group;
    {
      std::unique_lock lock(queueMutex_);
      wake_.wait(lock, [this] { return stopping_ || !queue_.empty(); });
      if (queue_.empty()) return;
      // Wait a moment for others to join the same write.
      wake_.wait_until(lock, queue_.front().at + options_.commit,
                       [this] { return stopping_ || queued_ >= kGroupPayments; });
      size_t taken = 0;
      while (!queue_.empty() &&
             (group.empty() || taken + queue_.front().payments.size() <= kGroupPayments)) {
        taken += queue_.front().payments.size();
        group.push_back(std::move(queue_.front()));
        queue_.pop_front();
      }
      queued_ -= taken;
    }
    commit(group);
  }
}

// Write, sync, apply, answer: in that order. Nothing is visible before it is on disk.
void DurableLedger::commit(std::vector<Pending>& group) {
  if (dead_) return refuse(group);
  std::vector<Payment> accepted;
  ankerl::unordered_dense::set<PayId> ids;
  uint64_t hash = ledger_.stateHash();
  for (Pending& pending : group) {
    for (uint32_t i = 0; i < pending.payments.size(); ++i) {
      const Payment& p = pending.payments[i];
      AddResult verdict = ledger_.check(p);
      if (verdict == AddResult::Added && !ids.insert(p.id).second) verdict = AddResult::Duplicate;
      const bool mine = !options_.owns || options_.owns(p.from);
      if (verdict == AddResult::Added) {
        accepted.push_back(p);
        if (mine) {
          ++pending.outcome.added;
          hash ^= hashPayment(p);
        }
      } else if (verdict == AddResult::Duplicate) {
        if (mine) ++pending.outcome.duplicates;  // already saved: it counts as success
      } else {
        pending.outcome.rejected.emplace_back(i, verdict);
      }
    }
  }

  if (!accepted.empty()) {
    if (!log_->append(accepted, hash)) {
      if (log_->broken()) options_.fatal("a failed write could not be undone");
      return refuse(group);  // the disk is full: fail this batch, keep answering reads
    }
    if (!log_->sync()) {
      options_.fatal("sync failed");
      {
        std::lock_guard lock(queueMutex_);
        dead_ = true;
      }
      return refuse(group);
    }
    std::lock_guard turn(turn_);  // no new readers until this is in
    std::unique_lock lock(data_);
    for (const Payment& p : accepted) ledger_.add(p);
    lsn_ = log_->payments();
  }
  options_.observe("apply");
  answer(group);  // only after the data is synced and applied
}

void DurableLedger::answer(std::vector<Pending>& group) {
  const Clock::time_point now = Clock::now();
  {
    std::lock_guard lock(statsMutex_);
    for (const Pending& pending : group) {
      latencies_.push_back(std::chrono::duration<double, std::milli>(now - pending.at).count());
      recent_.emplace_back(now, pending.outcome.added);
    }
    while (latencies_.size() > 1000) latencies_.pop_front();
    while (!recent_.empty() && now - recent_.front().first > std::chrono::seconds(1)) recent_.pop_front();
  }
  for (Pending& pending : group) {
    options_.observe("answer");
    pending.done.set_value(pending.outcome);
  }
}

void DurableLedger::refuse(std::vector<Pending>& group) {
  for (Pending& pending : group) {
    AddOutcome failed;
    failed.failed = true;
    pending.done.set_value(failed);
  }
}

double DurableLedger::commitP99Ms() {
  std::lock_guard lock(statsMutex_);
  if (latencies_.empty()) return 0;
  std::vector<double> sorted(latencies_.begin(), latencies_.end());
  std::sort(sorted.begin(), sorted.end());
  return sorted[(sorted.size() * 99) / 100 >= sorted.size() ? sorted.size() - 1 : (sorted.size() * 99) / 100];
}

uint64_t DurableLedger::perSecond() {
  std::lock_guard lock(statsMutex_);
  const Clock::time_point cutoff = Clock::now() - std::chrono::seconds(1);
  uint64_t n = 0;
  for (const auto& [at, count] : recent_) {
    if (at >= cutoff) n += count;
  }
  return n;
}

}  // namespace frost
