// The gRPC service, over a real connection, on a log in a temporary folder.
#include <grpcpp/grpcpp.h>
#include <gtest/gtest.h>

#include <cstdlib>
#include <thread>

#include "coordinator.hpp"
#include "frostline/loadgen.hpp"
#include "frostline/scenarios.hpp"
#include "frostline/trace.hpp"
#include "service.hpp"
#include "shard_grpc.hpp"

using namespace frost;
namespace api = frostline::v1;
using grpc::StatusCode;

namespace {

class ServiceTest : public ::testing::Test {
 protected:
  void SetUp() override {
    char folder[] = "/tmp/frostsvc-XXXXXX";
    ASSERT_NE(mkdtemp(folder), nullptr);
    disk_ = openDisk(folder);
    ledger_ = std::make_unique<DurableLedger>(*disk_);
    service_ = std::make_unique<EngineService>(*ledger_, false);
    grpc::ServerBuilder builder;
    int port = 0;
    builder.AddListeningPort("127.0.0.1:0", grpc::InsecureServerCredentials(), &port);
    builder.RegisterService(service_.get());
    server_ = builder.BuildAndStart();
    stub_ = api::Engine::NewStub(
        grpc::CreateChannel("127.0.0.1:" + std::to_string(port), grpc::InsecureChannelCredentials()));
  }
  void TearDown() override {
    call([&](auto* c) { api::Empty e; return stub_->SimStop(c, api::Empty{}, &e); });
    server_->Shutdown();
  }
  void open() {
    ASSERT_EQ(ledger_->open(), "");
    service_->ready();
  }

  template <class F>
  grpc::Status call(F f) {
    grpc::ClientContext context;
    context.set_wait_for_ready(true);
    return f(&context);
  }
  grpc::Status add(const api::AddPaymentsRequest& request, api::AddPaymentsReply& reply) {
    return call([&](auto* c) { return stub_->AddPayments(c, request, &reply); });
  }
  grpc::Status trace(const api::TraceQuery& query, api::TraceReply& reply) {
    return call([&](auto* c) { return stub_->Trace(c, query, &reply); });
  }
  api::Stats stats() {
    api::Stats out;
    EXPECT_TRUE(call([&](auto* c) { return stub_->GetStats(c, api::Empty{}, &out); }).ok());
    return out;
  }
  grpc::Status scenario(const std::string& name, uint32_t step, api::AddPaymentsReply& reply) {
    api::ScenarioRequest request;
    request.set_name(name);
    request.set_step(step);
    return call([&](auto* c) { return stub_->RunScenario(c, request, &reply); });
  }
  static void pay(api::AddPaymentsRequest& r, uint64_t id, uint64_t from, uint64_t to, int64_t amount) {
    api::Payment* p = r.add_payments();
    p->set_id(id);
    p->set_from(from);
    p->set_to(to);
    p->set_amount(amount);
    p->set_ts(int64_t(id));
  }

  std::unique_ptr<Disk> disk_;
  std::unique_ptr<DurableLedger> ledger_;
  std::unique_ptr<EngineService> service_;
  std::unique_ptr<grpc::Server> server_;
  std::unique_ptr<api::Engine::Stub> stub_;
};

}  // namespace

TEST_F(ServiceTest, SaysItIsRecoveringAndRefusesTheRestUntilReady) {
  EXPECT_EQ(stats().state(), "recovering");
  api::AddPaymentsReply added;
  EXPECT_EQ(add({}, added).error_code(), StatusCode::UNAVAILABLE);
  api::TraceReply traced;
  EXPECT_EQ(trace({}, traced).error_code(), StatusCode::UNAVAILABLE);
  api::Account account;
  EXPECT_EQ(call([&](auto* c) { return stub_->GetAccount(c, api::AccountQuery{}, &account); }).error_code(),
            StatusCode::UNAVAILABLE);
  api::Empty empty;
  EXPECT_EQ(call([&](auto* c) { return stub_->SimStart(c, api::SimRequest{}, &empty); }).error_code(),
            StatusCode::UNAVAILABLE);
  EXPECT_EQ(scenario("asha", 0, added).error_code(), StatusCode::UNAVAILABLE);
}

TEST_F(ServiceTest, AddsPaymentsAndReportsWhatItDid) {
  open();
  api::AddPaymentsRequest request;
  pay(request, 1, 10, 20, 500);
  pay(request, 1, 10, 20, 500);
  pay(request, 2, 10, 10, 500);
  pay(request, 3, 10, 20, -1);
  pay(request, 4, 0, 20, 1);
  api::AddPaymentsReply reply;
  ASSERT_TRUE(add(request, reply).ok());
  EXPECT_EQ(reply.added(), 1u);
  EXPECT_EQ(reply.duplicates(), 1u);
  ASSERT_EQ(reply.rejected_size(), 3);
  EXPECT_EQ(reply.rejected(0).reason(), "same_account");
  EXPECT_EQ(reply.rejected(1).reason(), "bad_amount");
  EXPECT_EQ(reply.rejected(2).reason(), "bad_id");

  api::AddPaymentsRequest big;
  for (uint64_t i = 0; i < kMaxBatch + 1; ++i) pay(big, 100 + i, 10, 20, 1);
  EXPECT_EQ(add(big, reply).error_message(), "too_many_payments");

  api::Account account;
  api::AccountQuery who;
  who.set_no(20);
  ASSERT_TRUE(call([&](auto* c) { return stub_->GetAccount(c, who, &account); }).ok());
  EXPECT_EQ(account.balance(), 500);
  EXPECT_EQ(account.in(), 500);
  EXPECT_EQ(account.out(), 0);

  const api::Stats s = stats();
  EXPECT_EQ(s.state(), "ready");
  EXPECT_GT(s.started_ms(), 1'700'000'000'000u);
  EXPECT_EQ(stats().started_ms(), s.started_ms());  // the same process
  EXPECT_EQ(s.payments(), 1u);
  EXPECT_EQ(s.lsn(), 1u);
  EXPECT_EQ(s.accounts(), 2u);
  EXPECT_EQ(s.state_hash().size(), 16u);
  EXPECT_TRUE(s.recovery().verified());
}

TEST_F(ServiceTest, TracesAStoryAndAnswersBadRequestsWithACode) {
  open();
  api::AddPaymentsReply added;
  ASSERT_TRUE(scenario("asha", 0, added).ok());
  EXPECT_EQ(added.added(), 9u);
  ASSERT_TRUE(scenario("asha", 0, added).ok());
  EXPECT_EQ(added.duplicates(), 9u);
  EXPECT_EQ(scenario("nope", 0, added).error_message(), "unknown_scenario");

  api::TraceQuery query;
  query.set_rule("victims_first");
  query.add_reports(700000000001);
  api::TraceReply reply;
  ASSERT_TRUE(trace(query, reply).ok());
  EXPECT_NE(reply.json().find(R"("totals":{"followed":5000000,"held":3000000,"withdrawn":2000000,"balances":17300000})"),
            std::string::npos)
      << reply.json();
  EXPECT_EQ(stats().last_trace_micros(), reply.micros());
  query.set_as_of(1796096100000);  // the moment Asha paid
  ASSERT_TRUE(trace(query, reply).ok());
  EXPECT_NE(reply.json().find(R"("held":5000000)"), std::string::npos);

  query.add_reports(1);
  EXPECT_EQ(trace(query, reply).error_code(), StatusCode::NOT_FOUND);
  EXPECT_EQ(trace(query, reply).error_message(), "unknown_payment:reports[1]");
  for (int i = 0; i < 64; ++i) query.add_reports(uint64_t(i) + 2);
  EXPECT_EQ(trace(query, reply).error_message(), "too_many_reports");
  query.clear_reports();
  EXPECT_EQ(trace(query, reply).error_message(), "no_reports");
  query.set_rule("newest_first");
  EXPECT_EQ(trace(query, reply).error_message(), "unknown_rule");
}

TEST_F(ServiceTest, RunsTheSimulatorUntilStopped) {
  open();
  api::SimRequest request;
  request.set_rate(20000);
  request.set_accounts(200);
  api::Empty empty;
  ASSERT_TRUE(call([&](auto* c) { return stub_->SimStart(c, request, &empty); }).ok());
  ASSERT_TRUE(call([&](auto* c) { return stub_->SimStart(c, request, &empty); }).ok());  // already running
  while (stats().payments() < 2000) std::this_thread::sleep_for(std::chrono::milliseconds(20));
  ASSERT_TRUE(call([&](auto* c) { return stub_->SimStop(c, api::Empty{}, &empty); }).ok());
  const uint64_t after = stats().payments();
  std::this_thread::sleep_for(std::chrono::milliseconds(150));
  EXPECT_EQ(stats().payments(), after);
  EXPECT_GT(stats().per_second(), 0u);
  EXPECT_GT(stats().commit_p99_ms(), 0.0);
}

// A second start, or a start after a restart, carries on instead of sending the same ids again.
TEST_F(ServiceTest, TheSimulatorCarriesOnFromWhereItWas) {
  open();
  api::SimRequest request;
  request.set_rate(20000);
  request.set_accounts(200);
  api::Empty empty;
  auto start = [&] { return call([&](auto* c) { return stub_->SimStart(c, request, &empty); }); };
  auto stop = [&] { return call([&](auto* c) { return stub_->SimStop(c, api::Empty{}, &empty); }); };
  auto reach = [&](uint64_t n) {
    const auto until = std::chrono::steady_clock::now() + std::chrono::seconds(10);
    while (stats().payments() < n && std::chrono::steady_clock::now() < until) {
      std::this_thread::sleep_for(std::chrono::milliseconds(20));
    }
    return stats().payments() >= n;
  };
  ASSERT_TRUE(start().ok());
  ASSERT_TRUE(reach(20'000));
  ASSERT_TRUE(stop().ok());
  const uint64_t first = stats().payments();
  ASSERT_TRUE(start().ok());
  // New payments arrive at once, not after sending the first 20,000 all over again.
  std::this_thread::sleep_for(std::chrono::milliseconds(300));
  EXPECT_GT(stats().payments(), first + 1'000);
}

TEST_F(ServiceTest, WillNotCrashWithoutTheDemoFlag) {
  open();
  api::Empty empty;
  EXPECT_EQ(call([&](auto* c) { return stub_->Crash(c, api::Empty{}, &empty); }).error_code(),
            StatusCode::PERMISSION_DENIED);
}

TEST(LoadPayments, AreTheSameEveryTimeAndNeverPayThemselves) {
  EXPECT_EQ(hashPayment(loadPayment(1, 5)), hashPayment(loadPayment(1, 5)));
  EXPECT_NE(loadHash(1, 100), loadHash(2, 100));
  EXPECT_EQ(loadHash(1, 0), 0u);
  for (uint64_t i = 0; i < 20'000; ++i) {
    const Payment p = loadPayment(7, i);
    ASSERT_NE(p.from, p.to);
    ASSERT_GT(p.amount, 0);
    ASSERT_EQ(p.id, kLoadFirstId + i + 1);
  }
}

// Four shard servers and a coordinator, over real connections.
namespace {

struct Node {
  std::unique_ptr<Disk> disk;
  std::unique_ptr<DurableLedger> ledger;
  std::unique_ptr<EngineService> service;
  std::unique_ptr<ShardReaderService> reader;
  std::unique_ptr<grpc::Server> server;
  std::string folder, address;

  void start(uint32_t id, uint32_t n) {
    disk = openDisk(folder);
    DurableOptions o;
    o.owns = [id, n](AcctNo a) { return shardOf(a, n) == id; };
    ledger = std::make_unique<DurableLedger>(*disk, o);
    ASSERT_EQ(ledger->open(), "");
    service = std::make_unique<EngineService>(*ledger, false, true);
    service->ready();
    reader = std::make_unique<ShardReaderService>(*ledger, service->isReady());
    grpc::ServerBuilder builder;
    int port = 0;
    builder.AddListeningPort(address.empty() ? "127.0.0.1:0" : address, grpc::InsecureServerCredentials(), &port);
    builder.RegisterService(service.get());
    builder.RegisterService(reader.get());
    server = builder.BuildAndStart();
    ASSERT_TRUE(server);
    address = "127.0.0.1:" + std::to_string(port);
  }
  void stop() {
    server->Shutdown(std::chrono::system_clock::now());
    server.reset();
    service.reset();
    reader.reset();
    ledger.reset();
  }
};

}  // namespace

TEST(Coordinator, AnswersLikeOneEngineAndNeverPartially) {
  constexpr uint32_t kShards = 4;
  std::vector<Node> nodes(kShards);
  std::vector<std::string> peers;
  for (uint32_t i = 0; i < kShards; ++i) {
    char folder[] = "/tmp/frostshard-XXXXXX";
    ASSERT_NE(mkdtemp(folder), nullptr);
    nodes[i].folder = folder;
    nodes[i].start(i, kShards);
    peers.push_back(nodes[i].address);
  }
  CoordinatorService coordinator(peers, false);
  grpc::ServerContext context;

  api::ScenarioRequest story;
  story.set_name("ring");
  api::AddPaymentsReply added;
  ASSERT_TRUE(coordinator.RunScenario(&context, &story, &added).ok());
  EXPECT_EQ(added.added(), scenarioPayments("ring", 0).size());
  ASSERT_TRUE(coordinator.RunScenario(&context, &story, &added).ok());
  EXPECT_EQ(added.duplicates(), scenarioPayments("ring", 0).size());

  Ledger one;
  for (const Payment& p : scenarioPayments("ring", 0)) one.add(p);
  api::TraceQuery query;
  for (PayId id : scenario("ring").reports) query.add_reports(id);
  for (const char* rule : {"victims_first", "oldest_first", "proportional"}) {
    query.set_rule(rule);
    api::TraceReply whole, split;
    ASSERT_TRUE(traceWith(one, query, &whole).ok());
    ASSERT_TRUE(coordinator.Trace(&context, &query, &split).ok()) << rule;
    EXPECT_EQ(split.json(), whole.json()) << rule;
  }

  api::Stats stats;
  api::Empty empty;
  ASSERT_TRUE(coordinator.GetStats(&context, &empty, &stats).ok());
  EXPECT_EQ(stats.payments(), one.paymentCount());
  EXPECT_EQ(stats.state_hash(), hex(one.stateHash()));
  ASSERT_EQ(stats.shards_size(), 4);
  EXPECT_EQ(stats.state(), "ready");
  EXPECT_TRUE(stats.recovery().verified());
  api::AccountQuery who;
  who.set_no(910'000);
  api::Account account;
  ASSERT_TRUE(coordinator.GetAccount(&context, &who, &account).ok());
  EXPECT_EQ(account.balance(), one.balanceAt(910'000, kNoAsOf));

  // A shard by itself refuses what needs the whole ledger.
  api::TraceReply ignored;
  EXPECT_EQ(nodes[0].service->Trace(&context, &query, &ignored).error_message(), "ask_the_coordinator");
  EXPECT_EQ(nodes[0].service->RunScenario(&context, &story, &added).error_message(), "ask_the_coordinator");
  api::SimRequest sim;
  EXPECT_EQ(nodes[0].service->SimStart(&context, &sim, &empty).error_message(), "ask_the_coordinator");

  // One shard down: unavailable, or the whole answer; never part of one.
  const uint32_t victimShard = shardOf(910'000 + 1, kShards);
  nodes[victimShard].stop();
  query.set_rule("victims_first");
  api::TraceReply reply;
  const grpc::Status status = coordinator.Trace(&context, &query, &reply);
  EXPECT_EQ(status.error_code(), StatusCode::UNAVAILABLE) << reply.json();
  api::Stats without;  // a fresh reply, as every real call gets
  ASSERT_TRUE(coordinator.GetStats(&context, &empty, &without).ok());
  ASSERT_EQ(without.shards_size(), 4);
  EXPECT_EQ(without.state(), "recovering");  // the totals are not the whole ledger
  EXPECT_EQ(without.shards(int(victimShard)).state(), "down");
  EXPECT_LT(without.payments(), one.paymentCount());

  // It comes back with its log, and everything answers again.
  nodes[victimShard].start(victimShard, kShards);
  api::TraceReply whole;
  ASSERT_TRUE(traceWith(one, query, &whole).ok());
  api::TraceReply back;
  grpc::Status again = coordinator.Trace(&context, &query, &back);
  for (int i = 0; i < 100 && !again.ok(); ++i) {
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
    again = coordinator.Trace(&context, &query, &back);
  }
  EXPECT_EQ(back.json(), whole.json());
  for (Node& node : nodes) node.stop();
}
