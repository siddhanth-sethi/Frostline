// loadgen: sends payments to an engine, and answers questions about it for scripts.
//
//   loadgen --target host:port [--seconds n | --count n] [--streams n] [--batch n] [--ack-file f]
//   loadgen --target host:port --stats yes        prints: state payments hash verified
//   loadgen --hash n [--seed s]                   prints the hash of the first n payments
//   loadgen --target a --compare b [--traces n] [--allow-unavailable yes]
//       asks both engines the same n traces per rule, about payments loadgen sent, and
//       requires the same JSON from both
#include <grpcpp/grpcpp.h>

#include <atomic>
#include <chrono>
#include <cstdio>
#include <fstream>
#include <memory>
#include <set>
#include <thread>
#include <vector>

#include "flags.hpp"
#include "frostline.grpc.pb.h"
#include "frostline/loadgen.hpp"

using namespace frost;
namespace api = frostline::v1;

namespace {

std::unique_ptr<api::Engine::Stub> connect(const std::string& target) {
  return api::Engine::NewStub(grpc::CreateChannel(target, grpc::InsecureChannelCredentials()));
}

bool stats(api::Engine::Stub& stub, api::Stats& out) {
  grpc::ClientContext context;
  context.set_wait_for_ready(true);
  context.set_deadline(std::chrono::system_clock::now() + std::chrono::seconds(30));
  return stub.GetStats(&context, api::Empty{}, &out).ok();
}

// Asks both engines the same questions. With allowDown, `target` may say UNAVAILABLE for a
// trace (a shard is down), but it may never answer with something different.
int compare(api::Engine::Stub& target, api::Engine::Stub& reference, uint64_t seed, uint64_t count,
            uint64_t traces, bool allowDown) {
  Rng rng(seed + 99);
  uint64_t same = 0, down = 0, accounts = 0;
  for (const char* rule : {"victims_first", "oldest_first", "proportional"}) {
    for (uint64_t i = 0; i < traces; ++i) {
      api::TraceQuery query;
      query.set_rule(rule);
      // Mostly recent payments, whose trails are short, and some older ones with long trails.
      const uint64_t back = i % 10 == 0 ? std::min<uint64_t>(count, 30'000) : std::min<uint64_t>(count, 4'000);
      std::set<uint64_t> reports;
      for (uint64_t k = 0, n = 1 + rng.below(3); k < n; ++k) {
        reports.insert(loadPayment(seed, count - back + rng.below(back)).id);
      }
      for (uint64_t id : reports) query.add_reports(id);
      if (i % 3 == 0) query.set_as_of(loadPayment(seed, count - 1 - rng.below(std::min<uint64_t>(count, 2'000))).ts);

      grpc::ClientContext a, b;
      api::TraceReply mine, theirs;
      const grpc::Status expected = reference.Trace(&b, query, &theirs);
      const grpc::Status got = target.Trace(&a, query, &mine);
      if (!expected.ok()) {
        std::fprintf(stderr, "the reference failed: %s\n", expected.error_message().c_str());
        return 1;
      }
      if (!got.ok() && allowDown && got.error_code() == grpc::StatusCode::UNAVAILABLE) {
        ++down;
        continue;
      }
      if (!got.ok() || mine.json() != theirs.json()) {
        std::fprintf(stderr, "%s trace %llu differs: %s\n", rule, static_cast<unsigned long long>(i),
                     got.ok() ? "not the same JSON" : got.error_message().c_str());
        return 1;
      }
      ++same;
      for (size_t at = theirs.json().find("\"layer\""); at != std::string::npos; at = theirs.json().find("\"layer\"", at + 1)) {
        ++accounts;
      }
    }
  }
  std::printf("compared %llu traces: %llu identical, %llu unavailable, %llu accounts reached\n",
              static_cast<unsigned long long>(same + down), static_cast<unsigned long long>(same),
              static_cast<unsigned long long>(down), static_cast<unsigned long long>(accounts));
  // A comparison of empty answers would prove nothing, and neither would a test of a down
  // shard in which nothing was ever unavailable.
  return accounts > traces && (!allowDown || down > 0) ? 0 : 1;
}

}  // namespace

int main(int argc, char** argv) {
  const Flags flags(argc, argv,
                    {{"target", "localhost:50051"}, {"seed", "1"}, {"batch", "500"}, {"streams", "1"},
                     {"seconds", "0"}, {"count", "0"}, {"ack-file", ""}, {"hash", ""}, {"stats", ""},
                     {"compare", ""}, {"traces", "200"}, {"allow-unavailable", ""}});
  const uint64_t seed = flags.number("seed");
  if (!flags.text("hash").empty()) {
    std::printf("%016llx\n", static_cast<unsigned long long>(loadHash(seed, flags.number("hash"))));
    return 0;
  }
  auto stub = connect(flags.text("target"));
  if (!flags.text("compare").empty()) {
    auto reference = connect(flags.text("compare"));
    api::Stats theirs;
    if (!stats(*reference, theirs) || theirs.payments() == 0) {
      std::fprintf(stderr, "the engine to compare with is empty or cannot be reached\n");
      return 1;
    }
    return compare(*stub, *reference, seed, theirs.payments(), flags.number("traces"),
                   !flags.text("allow-unavailable").empty());
  }
  api::Stats before;
  // Wait until the engine has finished recovering.
  for (;;) {
    if (!stats(*stub, before)) {
      std::fprintf(stderr, "cannot reach %s\n", flags.text("target").c_str());
      return 1;
    }
    if (before.state() == "ready") break;
    std::this_thread::sleep_for(std::chrono::milliseconds(100));
  }
  if (!flags.text("stats").empty()) {
    std::printf("%s %llu %s %s\n", before.state().c_str(), static_cast<unsigned long long>(before.payments()),
                before.state_hash().c_str(), before.recovery().verified() ? "verified" : "unverified");
    return 0;
  }

  const uint64_t batch = std::min<uint64_t>(std::max<uint64_t>(flags.number("batch"), 1), 5000);
  const uint64_t streams = std::max<uint64_t>(flags.number("streams"), 1);
  const uint64_t seconds = flags.number("seconds"), count = flags.number("count");
  // Carry on after what the engine already has: with one stream, that is a prefix.
  std::atomic<uint64_t> next = before.payments();
  const uint64_t stopAt = count ? next + count : UINT64_MAX;
  std::atomic<uint64_t> acknowledged = before.payments();
  std::atomic<bool> failed = false;
  const auto started = std::chrono::steady_clock::now();
  const auto deadline = started + std::chrono::seconds(seconds ? seconds : 3600);

  auto send = [&] {
    auto own = connect(flags.text("target"));
    while (!failed && std::chrono::steady_clock::now() < deadline) {
      const uint64_t first = next.fetch_add(batch);
      if (first >= stopAt) break;
      const uint64_t end = std::min(first + batch, stopAt);
      api::AddPaymentsRequest request;
      for (uint64_t i = first; i < end; ++i) {
        const Payment p = loadPayment(seed, i);
        api::Payment* out = request.add_payments();
        out->set_id(p.id);
        out->set_from(p.from);
        out->set_to(p.to);
        out->set_amount(p.amount);
        out->set_ts(p.ts);
      }
      grpc::ClientContext context;
      api::AddPaymentsReply reply;
      if (!own->AddPayments(&context, request, &reply).ok()) {
        failed = true;
        break;
      }
      const uint64_t now = acknowledged.fetch_add(end - first) + (end - first);
      if (!flags.text("ack-file").empty()) std::ofstream(flags.text("ack-file")) << now << '\n';
    }
  };
  std::vector<std::thread> threads;
  for (uint64_t s = 0; s < streams; ++s) threads.emplace_back(send);
  for (std::thread& t : threads) t.join();

  const double took = std::chrono::duration<double>(std::chrono::steady_clock::now() - started).count();
  const uint64_t sent = acknowledged - before.payments();
  std::printf("sent %llu payments in %.2f s: %.0f a second\n", static_cast<unsigned long long>(sent), took,
              double(sent) / took);
  return failed ? 1 : 0;
}
