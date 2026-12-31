#include "coordinator.hpp"

#include <unistd.h>

#include <cstdio>
#include <thread>

#include "frostline/json.hpp"
#include "frostline/scenarios.hpp"
#include "frostline/trace.hpp"

namespace frost {

namespace api = frostline::v1;
using grpc::Status;
using grpc::StatusCode;

namespace {
const Status kShardDown(StatusCode::UNAVAILABLE, "a shard cannot be reached");
}

CoordinatorService::CoordinatorService(const std::vector<std::string>& peers, bool demo)
    : demo_(demo), startedMs_(nowMs()), sim_([this](std::vector<Payment> batch) {
        return !clusterAdd(shards_, batch).failed;
      }) {
  for (const std::string& address : peers) {
    auto shard = std::make_unique<GrpcShard>(address);
    grpc_.push_back(shard.get());
    shards_.push_back(std::move(shard));
  }
}

Status CoordinatorService::save(const std::vector<Payment>& payments, api::AddPaymentsReply* reply) {
  const AddOutcome out = clusterAdd(shards_, payments);
  if (out.failed) return kShardDown;
  describe(out, reply);
  return Status::OK;
}

Status CoordinatorService::AddPayments(grpc::ServerContext*, const api::AddPaymentsRequest* request,
                                       api::AddPaymentsReply* reply) {
  if (size_t(request->payments_size()) > kMaxBatch) return {StatusCode::INVALID_ARGUMENT, "too_many_payments"};
  return save(paymentsOf(*request), reply);
}

Status CoordinatorService::Trace(grpc::ServerContext*, const api::TraceQuery* request, api::TraceReply* reply) {
  RemoteReader reader(shards_);
  const Status status = traceWith(reader, *request, reply);
  // Whatever was worked out from a missing answer is thrown away: never a partial trace.
  if (reader.failed()) return kShardDown;
  if (status.ok()) lastTraceMicros_ = reply->micros();
  return status;
}

Status CoordinatorService::GetAccount(grpc::ServerContext*, const api::AccountQuery* request, api::Account* reply) {
  GrpcShard* owner = grpc_[shardOf(request->no(), uint32_t(grpc_.size()))];
  return owner->account(*request, *reply) ? Status::OK : kShardDown;
}

Status CoordinatorService::GetStats(grpc::ServerContext*, const api::Empty*, api::Stats* reply) {
  std::vector<api::Stats> each(grpc_.size());
  std::vector<uint8_t> up(grpc_.size(), 0);
  std::vector<std::thread> asking;
  for (size_t i = 0; i < grpc_.size(); ++i) {
    asking.emplace_back([&, i] { up[i] = grpc_[i]->stats(each[i]); });
  }
  for (std::thread& t : asking) t.join();

  // Ready only when every shard is: otherwise the totals below leave some of the ledger out.
  reply->set_state("ready");
  reply->set_started_ms(startedMs_);
  reply->set_last_trace_micros(lastTraceMicros_);
  uint64_t payments = 0, accounts = 0, lsn = 0, hash = 0, perSecond = 0;
  double p99 = 0;
  api::Recovery* recovery = reply->mutable_recovery();
  recovery->set_verified(true);
  for (size_t i = 0; i < grpc_.size(); ++i) {
    api::ShardStats* s = reply->add_shards();
    s->set_id(uint32_t(i));
    s->set_state(up[i] ? each[i].state() : "down");
    if (!up[i] || each[i].state() != "ready") {
      reply->set_state("recovering");
      continue;
    }
    s->set_payments(each[i].payments());
    payments += each[i].payments();
    accounts += each[i].accounts();
    lsn += each[i].lsn();
    hash ^= std::strtoull(each[i].state_hash().c_str(), nullptr, 16);
    perSecond += each[i].per_second();
    p99 = std::max(p99, each[i].commit_p99_ms());
    recovery->set_payments(recovery->payments() + each[i].recovery().payments());
    recovery->set_millis(std::max(recovery->millis(), each[i].recovery().millis()));
    recovery->set_torn_bytes(recovery->torn_bytes() + each[i].recovery().torn_bytes());
    recovery->set_verified(recovery->verified() && each[i].recovery().verified());
  }
  reply->set_payments(payments);
  reply->set_accounts(accounts);
  reply->set_lsn(lsn);
  reply->set_per_second(perSecond);
  reply->set_commit_p99_ms(p99);
  reply->set_state_hash(hex(hash));
  return Status::OK;
}

Status CoordinatorService::SimStart(grpc::ServerContext*, const api::SimRequest* request, api::Empty*) {
  RemoteReader reader(shards_);
  const uint64_t made = simulatedSoFar(reader);
  if (reader.failed()) return kShardDown;
  sim_.start(request->rate() ? request->rate() : 1000, request->accounts() ? request->accounts() : kSimAccounts,
             request->seed() ? request->seed() : 42, made);
  return Status::OK;
}

Status CoordinatorService::SimStop(grpc::ServerContext*, const api::Empty*, api::Empty*) {
  sim_.stop();
  return Status::OK;
}

Status CoordinatorService::RunScenario(grpc::ServerContext*, const api::ScenarioRequest* request,
                                       api::AddPaymentsReply* reply) {
  if (scenario(request->name()).payments.empty()) return {StatusCode::INVALID_ARGUMENT, "unknown_scenario"};
  return save(scenarioPayments(request->name(), int(request->step())), reply);
}

Status CoordinatorService::Crash(grpc::ServerContext*, const api::Empty*, api::Empty*) {
  if (!demo_) return {StatusCode::PERMISSION_DENIED, "crashing needs --demo"};
  std::fprintf(stderr, "crash requested\n");
  ::_exit(137);
}

}  // namespace frost
