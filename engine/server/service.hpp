#pragma once
// The gRPC face of one engine (SERVER S3), and what the coordinator shares with it.
#include <atomic>
#include <chrono>
#include <functional>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "frostline.grpc.pb.h"
#include "frostline/durable.hpp"
#include "frostline/sim.hpp"

namespace frost {

inline constexpr size_t kMaxBatch = 5'000;

uint64_t nowMs();  // milliseconds since 1970
std::string hex(uint64_t hash);  // 16 digits
std::vector<Payment> paymentsOf(const frostline::v1::AddPaymentsRequest& request);
void describe(const AddOutcome& outcome, frostline::v1::AddPaymentsReply* reply);
// A trace against any ledger, with the engine's error codes.
grpc::Status traceWith(LedgerReader& ledger, const frostline::v1::TraceQuery& query, frostline::v1::TraceReply* reply);

// Payments from the simulator, sent on their own thread at a steady rate.
class SimRunner {
 public:
  using Send = std::function<bool(std::vector<Payment>)>;
  explicit SimRunner(Send send) : send_(std::move(send)) {}
  ~SimRunner() { stop(); }
  // `made` is how many simulated payments are already saved.
  void start(uint32_t rate, uint32_t accounts, uint64_t seed, uint64_t made);
  void stop();

 private:
  Send send_;
  std::mutex mutex_;
  std::atomic<bool> running_ = false;
  std::thread thread_;
};

class EngineService : public frostline::v1::Engine::Service {
 public:
  // A shard holds only part of the ledger, so it refuses what needs the whole of it.
  EngineService(DurableLedger& ledger, bool demo, bool shard = false);

  // Until this is called everything but GetStats answers UNAVAILABLE.
  void ready() { ready_ = true; }
  const std::atomic<bool>& isReady() const { return ready_; }

  grpc::Status AddPayments(grpc::ServerContext*, const frostline::v1::AddPaymentsRequest*,
                           frostline::v1::AddPaymentsReply*) override;
  grpc::Status Trace(grpc::ServerContext*, const frostline::v1::TraceQuery*, frostline::v1::TraceReply*) override;
  grpc::Status GetAccount(grpc::ServerContext*, const frostline::v1::AccountQuery*, frostline::v1::Account*) override;
  grpc::Status GetStats(grpc::ServerContext*, const frostline::v1::Empty*, frostline::v1::Stats*) override;
  grpc::Status SimStart(grpc::ServerContext*, const frostline::v1::SimRequest*, frostline::v1::Empty*) override;
  grpc::Status SimStop(grpc::ServerContext*, const frostline::v1::Empty*, frostline::v1::Empty*) override;
  grpc::Status RunScenario(grpc::ServerContext*, const frostline::v1::ScenarioRequest*,
                           frostline::v1::AddPaymentsReply*) override;
  grpc::Status Crash(grpc::ServerContext*, const frostline::v1::Empty*, frostline::v1::Empty*) override;

 private:
  grpc::Status save(std::vector<Payment> payments, frostline::v1::AddPaymentsReply* reply);

  DurableLedger& ledger_;
  const bool demo_, shard_;
  const uint64_t startedMs_ = nowMs();
  std::atomic<bool> ready_ = false;
  std::atomic<uint64_t> lastTraceMicros_ = 0;
  SimRunner sim_;
};

}  // namespace frost
