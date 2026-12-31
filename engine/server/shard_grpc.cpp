#include "shard_grpc.hpp"

#include <grpcpp/grpcpp.h>

#include <chrono>

namespace frost {

namespace api = frostline::v1;
using grpc::Status;
using grpc::StatusCode;

namespace {

const Status kRecovering(StatusCode::UNAVAILABLE, "recovering");

void put(const Payment& p, api::Payment* out) {
  out->set_id(p.id);
  out->set_from(p.from);
  out->set_to(p.to);
  out->set_amount(p.amount);
  out->set_ts(p.ts);
}
Payment get(const api::Payment& p) { return {p.id(), p.from(), p.to(), p.amount(), p.ts()}; }

void put(const std::vector<Outflow>& list, api::Outflows* out) {
  for (const Outflow& o : list) {
    api::Outflow* to = out->add_items();
    put(o.pay, to->mutable_pay());
    to->set_balance_before(o.balanceBefore);
    to->set_cum_before(o.cumBefore);
  }
}
void get(const api::Outflows& list, std::vector<Outflow>& out) {
  out.clear();
  for (const api::Outflow& o : list.items()) out.push_back({get(o.pay()), o.balance_before(), o.cum_before()});
}

// A shard answers quickly or not at all.
void limit(grpc::ClientContext& context, int seconds = 5) {
  context.set_deadline(std::chrono::system_clock::now() + std::chrono::seconds(seconds));
}

}  // namespace

Status ShardReaderService::FindPayment(grpc::ServerContext*, const api::PaymentQuery* q, api::FoundPayment* reply) {
  if (!ready_) return kRecovering;
  Payment p{};
  if (ledger_.read([&](Ledger& l) { return l.findPayment(q->id(), p); })) {
    reply->set_found(true);
    put(p, reply->mutable_pay());
  }
  return Status::OK;
}

Status ShardReaderService::OutflowsAfter(grpc::ServerContext*, const api::OutflowsAfterQuery* q, api::Outflows* reply) {
  if (!ready_) return kRecovering;
  std::vector<Outflow> out;
  ledger_.read([&](Ledger& l) {
    l.outflowsAfter(q->account(), {q->after_ts(), q->after_id()}, q->as_of(), q->limit(), q->with_balance(), out);
    return 0;
  });
  put(out, reply);
  return Status::OK;
}

Status ShardReaderService::OutflowsInRange(grpc::ServerContext*, const api::OutflowsInRangeQuery* q, api::Outflows* reply) {
  if (!ready_) return kRecovering;
  std::vector<Outflow> out;
  ledger_.read([&](Ledger& l) {
    l.outflowsInRange(q->account(), q->lo(), q->hi(), q->as_of(), out);
    return 0;
  });
  put(out, reply);
  return Status::OK;
}

Status ShardReaderService::InflowStart(grpc::ServerContext*, const api::InflowStartQuery* q, api::Money* reply) {
  if (!ready_) return kRecovering;
  reply->set_paise(ledger_.read([&](Ledger& l) { return l.inflowStart(q->account(), {q->ts(), q->id()}); }));
  return Status::OK;
}

Status ShardReaderService::BalanceAt(grpc::ServerContext*, const api::BalanceAtQuery* q, api::Money* reply) {
  if (!ready_) return kRecovering;
  reply->set_paise(ledger_.read([&](Ledger& l) { return l.balanceAt(q->account(), q->as_of()); }));
  return Status::OK;
}

GrpcShard::GrpcShard(const std::string& address) {
  grpc::ChannelArguments args;
  args.SetInt(GRPC_ARG_INITIAL_RECONNECT_BACKOFF_MS, 50);
  args.SetInt(GRPC_ARG_MAX_RECONNECT_BACKOFF_MS, 500);
  args.SetMaxReceiveMessageSize(64 * 1024 * 1024);
  auto channel = grpc::CreateCustomChannel(address, grpc::InsecureChannelCredentials(), args);
  engine_ = api::Engine::NewStub(channel);
  reader_ = api::ShardReader::NewStub(channel);
}

bool GrpcShard::add(const std::vector<Payment>& payments, AddOutcome& out) {
  // A part of a batch is never larger than the batch, which is at most 5,000.
  api::AddPaymentsRequest request;
  for (const Payment& p : payments) put(p, request.add_payments());
  grpc::ClientContext context;
  limit(context, 10);
  api::AddPaymentsReply reply;
  if (!engine_->AddPayments(&context, request, &reply).ok()) return false;
  out.added = reply.added();
  out.duplicates = reply.duplicates();
  return true;
}

bool GrpcShard::findPayment(PayId id, bool& found, Payment& out) {
  api::PaymentQuery q;
  q.set_id(id);
  grpc::ClientContext context;
  limit(context);
  api::FoundPayment reply;
  if (!reader_->FindPayment(&context, q, &reply).ok()) return false;
  found = reply.found();
  if (found) out = get(reply.pay());
  return true;
}

bool GrpcShard::outflowsAfter(AcctNo acct, Key after, TimeMs asOf, uint32_t max, bool withBalance,
                              std::vector<Outflow>& out) {
  api::OutflowsAfterQuery q;
  q.set_account(acct);
  q.set_after_ts(after.ts);
  q.set_after_id(after.id);
  q.set_as_of(asOf);
  q.set_limit(max);
  q.set_with_balance(withBalance);
  grpc::ClientContext context;
  limit(context);
  api::Outflows reply;
  if (!reader_->OutflowsAfter(&context, q, &reply).ok()) return false;
  get(reply, out);
  return true;
}

bool GrpcShard::outflowsInRange(AcctNo acct, Paise lo, Paise hi, TimeMs asOf, std::vector<Outflow>& out) {
  api::OutflowsInRangeQuery q;
  q.set_account(acct);
  q.set_lo(lo);
  q.set_hi(hi);
  q.set_as_of(asOf);
  grpc::ClientContext context;
  limit(context);
  api::Outflows reply;
  if (!reader_->OutflowsInRange(&context, q, &reply).ok()) return false;
  get(reply, out);
  return true;
}

bool GrpcShard::inflowStart(AcctNo acct, Key k, Paise& out) {
  api::InflowStartQuery q;
  q.set_account(acct);
  q.set_ts(k.ts);
  q.set_id(k.id);
  grpc::ClientContext context;
  limit(context);
  api::Money reply;
  if (!reader_->InflowStart(&context, q, &reply).ok()) return false;
  out = reply.paise();
  return true;
}

bool GrpcShard::balanceAt(AcctNo acct, TimeMs asOf, Paise& out) {
  api::BalanceAtQuery q;
  q.set_account(acct);
  q.set_as_of(asOf);
  grpc::ClientContext context;
  limit(context);
  api::Money reply;
  if (!reader_->BalanceAt(&context, q, &reply).ok()) return false;
  out = reply.paise();
  return true;
}

bool GrpcShard::account(const api::AccountQuery& query, api::Account& out) {
  grpc::ClientContext context;
  limit(context);
  return engine_->GetAccount(&context, query, &out).ok();
}

bool GrpcShard::stats(api::Stats& out) {
  grpc::ClientContext context;
  limit(context, 2);
  return engine_->GetStats(&context, api::Empty{}, &out).ok();
}

}  // namespace frost
