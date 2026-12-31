#pragma once
// The gRPC face of one engine (SERVER S3).
#include <atomic>
#include <chrono>
#include <memory>
#include <mutex>
#include <string>
#include <thread>

#include "frostline.grpc.pb.h"
#include "frostline/durable.hpp"
#include "frostline/sim.hpp"

namespace frost {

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
  EngineService(DurableLedger& ledger, bool demo);

  // Until this is called everything but GetStats answers UNAVAILABLE.
  void ready() { ready_ = true; }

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
  uint64_t simulatedSoFar();

  DurableLedger& ledger_;
  const bool demo_;
  const uint64_t startedMs_ = uint64_t(std::chrono::duration_cast<std::chrono::milliseconds>(
                                           std::chrono::system_clock::now().time_since_epoch())
                                           .count());
  std::atomic<bool> ready_ = false;
  std::atomic<uint64_t> lastTraceMicros_ = 0;
  SimRunner sim_;
};

inline constexpr size_t kMaxBatch = 5'000;

}  // namespace frost
