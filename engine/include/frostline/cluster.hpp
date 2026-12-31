#pragma once
// One ledger spread over several engines (SERVER S4). The money rules don't change: the
// tracer asks a RemoteReader, which asks whichever shard holds the account.
#include <chrono>
#include <functional>
#include <memory>
#include <vector>

#include "frostline/durable.hpp"

namespace frost {

// A payment lives on the sender's shard and on the receiver's; once if they are the same.
inline uint32_t shardOf(AcctNo account, uint32_t shards) { return uint32_t(mix(account) % shards); }

// One shard, however it is reached. Every call returns false if it could not be reached.
class ShardClient {
 public:
  virtual ~ShardClient() = default;
  // `out` counts only the payments whose sender this shard owns, so sums come out right.
  virtual bool add(const std::vector<Payment>& payments, AddOutcome& out) = 0;
  virtual bool findPayment(PayId id, bool& found, Payment& out) = 0;
  virtual bool outflowsAfter(AcctNo acct, Key after, TimeMs asOf, uint32_t limit, bool withBalance,
                             std::vector<Outflow>& out) = 0;
  virtual bool outflowsInRange(AcctNo acct, Paise lo, Paise hi, TimeMs asOf, std::vector<Outflow>& out) = 0;
  virtual bool inflowStart(AcctNo acct, Key k, Paise& out) = 0;
  virtual bool balanceAt(AcctNo acct, TimeMs asOf, Paise& out) = 0;
};

using Shards = std::vector<std::unique_ptr<ShardClient>>;

// A ledger made of shards. If any answer it needed could not be had, failed() says so and
// whatever was built from it must be thrown away: a trace is never partial.
class RemoteReader : public LedgerReader {
 public:
  explicit RemoteReader(const Shards& shards) : shards_(shards) {}
  bool failed() const { return failed_; }

  bool findPayment(PayId id, Payment& out) override;
  void outflowsAfter(AcctNo acct, Key after, TimeMs asOf, uint32_t limit, bool withBalance,
                     std::vector<Outflow>& out) override;
  void outflowsInRange(AcctNo acct, Paise lo, Paise hi, TimeMs asOf, std::vector<Outflow>& out) override;
  Paise inflowStart(AcctNo acct, Key k) override;
  Paise balanceAt(AcctNo acct, TimeMs asOf) override;

 private:
  ShardClient& owner(AcctNo acct) { return *shards_[shardOf(acct, uint32_t(shards_.size()))]; }
  const Shards& shards_;
  bool failed_ = false;
};

struct Retry {
  std::chrono::milliseconds first{50}, longest{1000}, total{30'000};
  // Both can be replaced by tests, so that they neither sleep nor watch the clock.
  std::function<void(std::chrono::milliseconds)> sleep;
  std::function<std::chrono::steady_clock::time_point()> now;
};

// Splits a batch between the shards, sends the parts at the same time and answers only when
// every shard has saved its part. A shard that is down is tried again after 50 ms, doubling
// to 1 s, for 30 s. Then the batch has failed, and the caller may send all of it again:
// payments already saved are duplicates, which are harmless.
AddOutcome clusterAdd(const Shards& shards, const std::vector<Payment>& payments, Retry retry = {});

}  // namespace frost
