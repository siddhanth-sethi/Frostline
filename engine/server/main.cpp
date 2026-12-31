// frostline-engine: the server edition (SERVER S1). One binary, three roles:
//   single       one engine with the whole ledger (the default)
//   shard        one of --shards engines, holding the accounts that hash to --shard-id
//   coordinator  no ledger of its own; it splits work between the engines in --peers
#include <grpcpp/grpcpp.h>

#include <cstdio>
#include <memory>
#include <sstream>

#include "coordinator.hpp"
#include "flags.hpp"
#include "service.hpp"
#include "shard_grpc.hpp"

using namespace frost;

namespace {

std::unique_ptr<grpc::Server> listen(const std::string& address, const std::vector<grpc::Service*>& services) {
  grpc::ServerBuilder builder;
  int port = 0;
  builder.AddListeningPort(address, grpc::InsecureServerCredentials(), &port);
  builder.SetMaxReceiveMessageSize(64 * 1024 * 1024);
  for (grpc::Service* service : services) builder.RegisterService(service);
  std::unique_ptr<grpc::Server> server = builder.BuildAndStart();
  if (!server || port == 0) {
    std::fprintf(stderr, "cannot listen on %s\n", address.c_str());
    std::exit(1);
  }
  return server;
}

}  // namespace

int main(int argc, char** argv) {
  const Flags flags(argc, argv,
                    {{"role", "single"}, {"listen", "0.0.0.0:50051"}, {"data", "/data"}, {"commit-ms", "2"},
                     {"wal-limit-mib", "256"}, {"demo", ""}, {"shard-id", "0"}, {"shards", "1"}, {"peers", ""}},
                    " demo ");
  const std::string role = flags.text("role");

  if (role == "coordinator") {
    std::vector<std::string> peers;
    std::stringstream list(flags.text("peers"));
    for (std::string one; std::getline(list, one, ',');) {
      if (!one.empty()) peers.push_back(one);
    }
    if (peers.empty()) {
      std::fprintf(stderr, "a coordinator needs --peers\n");
      return 2;
    }
    CoordinatorService service(peers, flags.on("demo"));
    auto server = listen(flags.text("listen"), {&service});
    std::fprintf(stderr, "coordinating %zu shards\n", peers.size());
    server->Wait();
    return 0;
  }
  if (role != "single" && role != "shard") {
    std::fprintf(stderr, "unknown role: %s\n", role.c_str());
    return 2;
  }

  const bool shard = role == "shard";
  const uint32_t id = uint32_t(flags.number("shard-id")), shards = uint32_t(flags.number("shards"));
  if (shard && (shards == 0 || id >= shards)) {
    std::fprintf(stderr, "--shard-id must be below --shards\n");
    return 2;
  }
  std::unique_ptr<Disk> disk = openDisk(flags.text("data"));
  DurableOptions options;
  options.commit = std::chrono::milliseconds(flags.number("commit-ms"));
  options.fileLimit = flags.number("wal-limit-mib") << 20;
  if (shard) options.owns = [id, shards](AcctNo a) { return shardOf(a, shards) == id; };
  DurableLedger ledger(*disk, options);
  EngineService service(ledger, flags.on("demo"), shard);
  ShardReaderService reader(ledger, service.isReady());

  std::vector<grpc::Service*> services{&service};
  if (shard) services.push_back(&reader);
  // Listening already, so that stats can say "recovering" while the log is replayed.
  auto server = listen(flags.text("listen"), services);

  const std::string error = ledger.open();
  if (!error.empty()) {
    std::fprintf(stderr, "cannot start: %s\n", error.c_str());
    return 1;
  }
  const RecoveryInfo& r = ledger.recovery();
  std::fprintf(stderr, "ready: %llu payments in %llu ms, %llu torn bytes, %s\n",
               static_cast<unsigned long long>(r.payments), static_cast<unsigned long long>(r.millis),
               static_cast<unsigned long long>(r.tornBytes), r.verified ? "hash matches" : "HASH DOES NOT MATCH");
  service.ready();
  server->Wait();
  return 0;
}
