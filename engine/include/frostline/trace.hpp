#pragma once
#include <limits>
#include <span>
#include <string>
#include <vector>

#include "frostline/reader.hpp"

namespace frost {

inline constexpr size_t kMaxReports = 64;
inline constexpr TimeMs kNoAsOf = std::numeric_limits<TimeMs>::max();

struct TraceRequest {
  Rule rule = Rule::VictimsFirst;
  std::vector<PayId> reports;  // payments a victim says were fraud
  TimeMs asOf = kNoAsOf;       // ignore every payment after this time
  uint64_t maxEvents = 1'000'000;
};

struct TracedAccount {
  AcctNo no;
  uint32_t layer;  // steps from the victim; the first receiver is layer 1
  Paise balance = 0, received = 0, stolen = 0;
  std::vector<Paise> byReport;
};

struct TracedPayment {
  Payment pay;
  Paise stolen = 0;
  std::vector<Paise> byReport;
};

struct TraceResult {
  std::string error;  // empty, or one of no_reports, too_many_reports, duplicate_report, unknown_payment
  std::vector<TracedAccount> accounts;  // by layer, then stolen (most first), then number
  std::vector<TracedPayment> payments;  // by time, then id
  std::vector<Paise> followed, withdrawn;  // one per report
  uint64_t events = 0;
  bool truncated = false;
};

// Follows the reported money forward. Never throws: a bad request sets `error`.
TraceResult trace(LedgerReader& ledger, const TraceRequest& request);

// Shares `take` out in proportion to `parts`, using largest remainder so the shares add up
// exactly. Equal remainders: lower index first. Needs 0 <= take <= sum(parts).
std::vector<Paise> splitProportional(std::span<const Paise> parts, Paise take);

// What banks do first today: in complaint order, hold min(disputed, balance not yet held).
std::vector<Paise> firstHolds(Paise balance, std::span<const Paise> disputed);

}  // namespace frost
