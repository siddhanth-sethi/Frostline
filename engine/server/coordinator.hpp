#pragma once
// The coordinator (SERVER S4): the same Engine service, answered by several shards.
#include <atomic>
#include <chrono>
#include <string>
#include <vector>

#include "service.hpp"
#include "shard_grpc.hpp"

namespace frost {

class CoordinatorService : public frostline::v1::Engine::Service {
 public:
  CoordinatorService(const std::vector<std::string>& peers, bool demo);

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
  grpc::Status save(const std::vector<Payment>& payments, frostline::v1::AddPaymentsReply* reply);

  Shards shards_;
  std::vector<GrpcShard*> grpc_;  // the same shards, for calls only the network ones have
  const bool demo_;
  const uint64_t startedMs_;
  std::atomic<uint64_t> lastTraceMicros_ = 0;
  SimRunner sim_;
};

}  // namespace frost
