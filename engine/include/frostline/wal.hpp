#pragma once
// The append-only log (SERVER S2). Files wal-<first LSN>.log, each a 32-byte header followed
// by records. LSN = number of payments before this one.
#include <functional>
#include <span>
#include <string>

#include "frostline/disk.hpp"
#include "frostline/types.hpp"

namespace frost {

inline constexpr size_t kWalHeader = 32;
inline constexpr size_t kRecordPrefix = 8;   // u32 length, u32 crc32c(body)
inline constexpr size_t kBodyHeader = 24;    // u32 count, u32 zero, u64 firstLsn, u64 stateHash
inline constexpr size_t kMaxRecordPayments = 40'000;  // about 1.6 MB, above any group
inline constexpr uint64_t kWalFileLimit = 256ull << 20;

std::string walName(uint64_t firstLsn);

struct LogContents {
  std::string error;  // empty if the log is sound
  uint64_t payments = 0;
  uint64_t tornBytes = 0;  // half-written data cut from the end of the last file
  uint64_t stateHash = 0;  // as written in the last record
};

// Reads every payment in LSN order, checking every checksum. A half-written write at the end
// of the last file is cut off; anything wrong anywhere else is an error.
LogContents readLog(Disk& disk, const std::function<void(const Payment&)>& each);

class LogWriter {
 public:
  // Continues a log that readLog has accepted and that holds `payments` payments.
  LogWriter(Disk& disk, uint64_t payments, uint64_t fileLimit = kWalFileLimit);

  // Writes one record, without forcing it to disk. False if it could not be written; the log
  // is then exactly as it was. `broken()` says if even that could not be guaranteed.
  bool append(std::span<const Payment> payments, uint64_t stateHashAfter);
  bool sync();
  uint64_t payments() const { return lsn_; }
  bool broken() const { return broken_; }

 private:
  bool startFile();

  Disk& disk_;
  uint64_t lsn_, limit_;
  uint64_t end_ = 0;  // bytes of good data in the current file
  std::unique_ptr<File> file_;
  std::string buffer_;
  bool broken_ = false;
};

}  // namespace frost
