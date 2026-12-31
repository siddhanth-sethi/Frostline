#include "service.hpp"

#include <unistd.h>

#include <chrono>
#include <cstdio>

#include "frostline/json.hpp"
#include "frostline/scenarios.hpp"
#include "frostline/trace.hpp"

namespace frost {

namespace api = frostline::v1;
using grpc::Status;
using grpc::StatusCode;

namespace {
const Status kRecovering(StatusCode::UNAVAILABLE, "recovering");

const char* reasonName(AddResult r) {
  switch (r) {
    case AddResult::BadAmount: return "bad_amount";
    case AddResult::SameAccount: return "same_account";
    default: return "bad_id";
  }
}
}  // namespace

void SimRunner::start(uint32_t rate, uint32_t accounts, uint64_t seed, uint64_t made) {
  std::lock_guard lock(mutex_);
  if (running_) return;
  if (thread_.joinable()) thread_.join();
  running_ = true;
  thread_ = std::thread([this, rate, accounts, seed, made] {
    using Clock = std::chrono::steady_clock;
    Simulator sim(accounts, seed);
    std::vector<Payment> batch = sim.openings();
    sim.resume(made);
    double owed = 0;
    Clock::time_point next = Clock::now();
    while (running_) {
      // At most 5,000 at a time, so one batch never holds up everyone else's.
      for (size_t at = 0; at < batch.size() && running_; at += kMaxBatch) {
        const size_t end = std::min(batch.size(), at + kMaxBatch);
        if (!send_({batch.begin() + long(at), batch.begin() + long(end)})) running_ = false;
      }
      batch.clear();
      next += std::chrono::milliseconds(50);
      std::this_thread::sleep_until(next);
      owed += rate / 20.0;
      for (; owed >= 1; owed -= 1) batch.push_back(sim.next());
    }
  });
}

void SimRunner::stop() {
  std::lock_guard lock(mutex_);
  running_ = false;
  if (thread_.joinable()) thread_.join();
}

EngineService::EngineService(DurableLedger& ledger, bool demo)
    : ledger_(ledger), demo_(demo), sim_([&ledger](std::vector<Payment> batch) {
        return !ledger.add(std::move(batch)).failed;
      }) {}

Status EngineService::save(std::vector<Payment> payments, api::AddPaymentsReply* reply) {
  const AddOutcome out = ledger_.add(std::move(payments));
  if (out.failed) return {StatusCode::RESOURCE_EXHAUSTED, "the batch could not be saved"};
  reply->set_added(out.added);
  reply->set_duplicates(out.duplicates);
  for (const auto& [index, reason] : out.rejected) {
    api::Rejected* r = reply->add_rejected();
    r->set_index(index);
    r->set_reason(reasonName(reason));
  }
  return Status::OK;
}

Status EngineService::AddPayments(grpc::ServerContext*, const api::AddPaymentsRequest* request,
                                  api::AddPaymentsReply* reply) {
  if (!ready_) return kRecovering;
  if (size_t(request->payments_size()) > kMaxBatch) return {StatusCode::INVALID_ARGUMENT, "too_many_payments"};
  std::vector<Payment> payments;
  payments.reserve(size_t(request->payments_size()));
  for (const api::Payment& p : request->payments()) {
    payments.push_back({p.id(), p.from(), p.to(), p.amount(), p.ts()});
  }
  return save(std::move(payments), reply);
}

Status EngineService::Trace(grpc::ServerContext*, const api::TraceQuery* request, api::TraceReply* reply) {
  if (!ready_) return kRecovering;
  TraceRequest query;
  if (!parseRule(request->rule(), query.rule)) return {StatusCode::INVALID_ARGUMENT, "unknown_rule"};
  if (size_t(request->reports_size()) > kMaxReports) return {StatusCode::INVALID_ARGUMENT, "too_many_reports"};
  query.reports.assign(request->reports().begin(), request->reports().end());
  if (request->has_as_of()) query.asOf = request->as_of();

  const auto started = std::chrono::steady_clock::now();
  size_t unknown = 0;  // the first report that names no payment
  const TraceResult result = ledger_.read([&](Ledger& ledger) { return trace(ledger, query); });
  const auto micros = uint64_t(
      std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - started).count());
  if (result.error == "unknown_payment") {
    ledger_.read([&](Ledger& ledger) {
      Payment p{};
      while (unknown < query.reports.size() && ledger.findPayment(query.reports[unknown], p)) ++unknown;
      return 0;
    });
    return {StatusCode::NOT_FOUND, "unknown_payment:reports[" + std::to_string(unknown) + "]"};
  }
  if (!result.error.empty()) return {StatusCode::INVALID_ARGUMENT, result.error};
  lastTraceMicros_ = micros;
  reply->set_json(toJson(query, result));
  reply->set_micros(micros);
  return Status::OK;
}

Status EngineService::GetAccount(grpc::ServerContext*, const api::AccountQuery* request, api::Account* reply) {
  if (!ready_) return kRecovering;
  const auto [in, out] = ledger_.read([&](Ledger& l) { return l.totalsAt(request->no(), kNoAsOf); });
  reply->set_no(request->no());
  reply->set_in(in);
  reply->set_out(out);
  reply->set_balance(in - out);
  return Status::OK;
}

Status EngineService::GetStats(grpc::ServerContext*, const api::Empty*, api::Stats* reply) {
  reply->set_started_ms(startedMs_);
  if (!ready_) {
    reply->set_state("recovering");
    return Status::OK;
  }
  reply->set_state("ready");
  ledger_.read([&](Ledger& l) {
    reply->set_payments(l.paymentCount());
    reply->set_accounts(l.accountCount());
    char hash[17];
    std::snprintf(hash, sizeof hash, "%016llx", static_cast<unsigned long long>(l.stateHash()));
    reply->set_state_hash(hash);
    return 0;
  });
  reply->set_lsn(ledger_.lsn());
  reply->set_per_second(ledger_.perSecond());
  reply->set_commit_p99_ms(ledger_.commitP99Ms());
  reply->set_last_trace_micros(lastTraceMicros_);
  const RecoveryInfo& recovery = ledger_.recovery();
  api::Recovery* r = reply->mutable_recovery();
  r->set_payments(recovery.payments);
  r->set_millis(recovery.millis);
  r->set_torn_bytes(recovery.tornBytes);
  r->set_verified(recovery.verified);
  return Status::OK;
}

// Simulated payment i has id kSimFirstPayment + i, so the furthest one saved says where to
// carry on. A few are held back and may be missing, so each probe looks at two ids.
uint64_t EngineService::simulatedSoFar() {
  return ledger_.read([](Ledger& ledger) -> uint64_t {
    Payment p{};
    auto saved = [&](uint64_t i) {
      return ledger.findPayment(kSimFirstPayment + i, p) || ledger.findPayment(kSimFirstPayment + i + 1, p);
    };
    if (!saved(0)) return 0;
    uint64_t low = 0, high = 1;  // saved(low), and not saved(high) once the loop ends
    while (saved(high)) {
      low = high;
      high *= 2;
    }
    while (high - low > 1) {
      const uint64_t middle = low + (high - low) / 2;
      (saved(middle) ? low : high) = middle;
    }
    return low + 2;
  });
}

Status EngineService::SimStart(grpc::ServerContext*, const api::SimRequest* request, api::Empty*) {
  if (!ready_) return kRecovering;
  sim_.start(request->rate() ? request->rate() : 1000, request->accounts() ? request->accounts() : kSimAccounts,
             request->seed() ? request->seed() : 42, simulatedSoFar());
  return Status::OK;
}

Status EngineService::SimStop(grpc::ServerContext*, const api::Empty*, api::Empty*) {
  sim_.stop();
  return Status::OK;
}

Status EngineService::RunScenario(grpc::ServerContext*, const api::ScenarioRequest* request,
                                  api::AddPaymentsReply* reply) {
  if (!ready_) return kRecovering;
  std::vector<Payment> payments = scenarioPayments(request->name(), int(request->step()));
  if (scenario(request->name()).payments.empty()) return {StatusCode::INVALID_ARGUMENT, "unknown_scenario"};
  return save(std::move(payments), reply);
}

Status EngineService::Crash(grpc::ServerContext*, const api::Empty*, api::Empty*) {
  if (!demo_) return {StatusCode::PERMISSION_DENIED, "crashing needs --demo"};
  std::fprintf(stderr, "crash requested\n");
  ::_exit(137);
}

}  // namespace frost
