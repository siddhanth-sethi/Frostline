// frostline-engine: the server edition (SERVER S1). Roles other than single come in Phase 9.
#include <grpcpp/grpcpp.h>

#include <cstdio>
#include <memory>

#include "flags.hpp"
#include "service.hpp"

using namespace frost;

int main(int argc, char** argv) {
  const Flags flags(argc, argv,
                    {{"role", "single"}, {"listen", "0.0.0.0:50051"}, {"data", "/data"}, {"commit-ms", "2"},
                     {"wal-limit-mib", "256"}, {"demo", ""}},
                    " demo ");
  if (flags.text("role") != "single") {
    std::fprintf(stderr, "unknown role: %s\n", flags.text("role").c_str());
    return 2;
  }

  std::unique_ptr<Disk> disk = openDisk(flags.text("data"));
  DurableOptions options;
  options.commit = std::chrono::milliseconds(flags.number("commit-ms"));
  options.fileLimit = flags.number("wal-limit-mib") << 20;
  DurableLedger ledger(*disk, options);
  EngineService service(ledger, flags.on("demo"));

  grpc::ServerBuilder builder;
  int port = 0;
  builder.AddListeningPort(flags.text("listen"), grpc::InsecureServerCredentials(), &port);
  builder.RegisterService(&service);
  std::unique_ptr<grpc::Server> server = builder.BuildAndStart();
  if (!server || port == 0) {
    std::fprintf(stderr, "cannot listen on %s\n", flags.text("listen").c_str());
    return 1;
  }

  // Listening already, so that stats can say "recovering" while the log is replayed.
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
