#pragma once
// Shards over the network: the service a shard offers, and the client the coordinator uses.
#include <memory>
#include <string>

#include "frostline.grpc.pb.h"
#include "frostline/cluster.hpp"

namespace frost {

class ShardReaderService : public frostline::v1::ShardReader::Service {
 public:
  ShardReaderService(DurableLedger& ledger, const std::atomic<bool>& ready) : ledger_(ledger), ready_(ready) {}

  grpc::Status FindPayment(grpc::ServerContext*, const frostline::v1::PaymentQuery*, frostline::v1::FoundPayment*) override;
  grpc::Status OutflowsAfter(grpc::ServerContext*, const frostline::v1::OutflowsAfterQuery*, frostline::v1::Outflows*) override;
  grpc::Status OutflowsInRange(grpc::ServerContext*, const frostline::v1::OutflowsInRangeQuery*, frostline::v1::Outflows*) override;
  grpc::Status InflowStart(grpc::ServerContext*, const frostline::v1::InflowStartQuery*, frostline::v1::Money*) override;
  grpc::Status BalanceAt(grpc::ServerContext*, const frostline::v1::BalanceAtQuery*, frostline::v1::Money*) override;

 private:
  DurableLedger& ledger_;
  const std::atomic<bool>& ready_;
};

class GrpcShard : public ShardClient {
 public:
  explicit GrpcShard(const std::string& address);

  bool add(const std::vector<Payment>& payments, AddOutcome& out) override;
  bool findPayment(PayId id, bool& found, Payment& out) override;
  bool outflowsAfter(AcctNo acct, Key after, TimeMs asOf, uint32_t limit, bool withBalance,
                     std::vector<Outflow>& out) override;
  bool outflowsInRange(AcctNo acct, Paise lo, Paise hi, TimeMs asOf, std::vector<Outflow>& out) override;
  bool inflowStart(AcctNo acct, Key k, Paise& out) override;
  bool balanceAt(AcctNo acct, TimeMs asOf, Paise& out) override;
  // False if the shard cannot be reached.
  bool stats(frostline::v1::Stats& out);
  bool account(const frostline::v1::AccountQuery& query, frostline::v1::Account& out);

 private:
  std::unique_ptr<frostline::v1::Engine::Stub> engine_;
  std::unique_ptr<frostline::v1::ShardReader::Stub> reader_;
};

}  // namespace frost
