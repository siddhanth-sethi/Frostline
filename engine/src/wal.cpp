#include "frostline/wal.hpp"

#include <bit>
#include <cstdio>
#include <cstring>

#include "frostline/crc32c.hpp"

namespace frost {
namespace {

// The log is little-endian, and so is every machine this runs on: fields are copied as they are.
static_assert(std::endian::native == std::endian::little);
static_assert(sizeof(Payment) == 40);

constexpr char kMagic[8] = {'P', 'T', 'W', 'A', 'L', '0', '0', '1'};

template <class T>
T get(const std::string& bytes, size_t at) {
  T value;
  std::memcpy(&value, bytes.data() + at, sizeof value);
  return value;
}
template <class T>
void put(std::string& out, T value) {
  out.append(reinterpret_cast<const char*>(&value), sizeof value);
}

std::string header(uint64_t firstLsn) {
  std::string h(kMagic, sizeof kMagic);
  put(h, firstLsn);
  put(h, crc32c(h.data(), h.size()));
  h.resize(kWalHeader, '\0');
  return h;
}

// "wal-<20 digits>.log", or false for any other file in the folder.
bool parseName(const std::string& name, uint64_t& lsn) {
  if (name.size() != 28 || !name.starts_with("wal-") || !name.ends_with(".log")) return false;
  lsn = 0;
  for (size_t i = 4; i < 24; ++i) {
    if (name[i] < '0' || name[i] > '9') return false;
    lsn = lsn * 10 + uint64_t(name[i] - '0');
  }
  return true;
}

// The body length of a record at `at` whose checksum matches, or 0.
size_t soundRecord(const std::string& bytes, size_t at) {
  if (bytes.size() - at < kRecordPrefix + kBodyHeader) return 0;
  const size_t length = get<uint32_t>(bytes, at);
  if (length < kBodyHeader || length > kBodyHeader + 40 * kMaxRecordPayments) return 0;
  if (length > bytes.size() - at - kRecordPrefix) return 0;
  if (crc32c(bytes.data() + at + kRecordPrefix, length) != get<uint32_t>(bytes, at + 4)) return 0;
  return length;
}

// Whether a whole record lies somewhere after `at`. If one does, the damage at `at` is not
// just the unfinished end of the log. Records always start on a multiple of 8.
bool recordAfter(const std::string& bytes, size_t at, uint64_t lsn) {
  for (size_t q = at + 8; q + kRecordPrefix + kBodyHeader <= bytes.size(); q += 8) {
    const size_t length = get<uint32_t>(bytes, q);
    if (length < kBodyHeader || (length - kBodyHeader) % 40 != 0) continue;
    if (length > bytes.size() - q - kRecordPrefix) continue;
    if (get<uint64_t>(bytes, q + kRecordPrefix + 8) < lsn) continue;
    if (soundRecord(bytes, q)) return true;
  }
  return false;
}

}  // namespace

std::string walName(uint64_t firstLsn) {
  char name[32];
  std::snprintf(name, sizeof name, "wal-%020llu.log", static_cast<unsigned long long>(firstLsn));
  return name;
}

LogContents readLog(Disk& disk, const std::function<void(const Payment&)>& each) {
  LogContents out;
  std::vector<std::pair<std::string, uint64_t>> logs;
  for (const std::string& name : disk.list()) {
    uint64_t lsn = 0;
    if (parseName(name, lsn)) logs.emplace_back(name, lsn);
  }

  for (size_t i = 0; i < logs.size(); ++i) {
    const auto& [name, firstLsn] = logs[i];
    const bool last = i + 1 == logs.size();
    auto fail = [&](const std::string& why) {
      out.error = name + ": " + why;
      return out;
    };
    std::unique_ptr<File> file = disk.open(name);
    std::string bytes;
    if (!file || !file->readAll(bytes)) return fail("cannot be read");

    // A file that was still being created when the power went holds part of a header, or zeros.
    const bool zeros = bytes.find_first_not_of('\0') == std::string::npos;
    if (bytes.size() < kWalHeader || zeros) {
      const bool unfinished = zeros || header(firstLsn).starts_with(bytes);
      if (!last || !unfinished) return fail("is damaged: its header is incomplete");
      out.tornBytes += bytes.size();
      file.reset();
      if (!disk.remove(name) || !disk.syncFolder()) return fail("cannot be removed");
      break;
    }
    if (std::memcmp(bytes.data(), kMagic, sizeof kMagic) != 0) {
      return fail("has an unknown version or is not a log file");
    }
    if (crc32c(bytes.data(), 16) != get<uint32_t>(bytes, 16) || get<uint64_t>(bytes, 8) != firstLsn) {
      return fail("is damaged: its header does not match");
    }
    if (firstLsn != out.payments) {
      return fail("a log file is missing before this one: expected payment " + std::to_string(out.payments));
    }

    size_t at = kWalHeader;
    while (at < bytes.size()) {
      const size_t length = soundRecord(bytes, at);
      if (length == 0) {
        if (!last || recordAfter(bytes, at, out.payments)) {
          return fail("has a damaged record at byte " + std::to_string(at));
        }
        out.tornBytes += bytes.size() - at;
        if (!file->truncate(at) || !file->sync()) return fail("cannot be cut back");
        break;
      }
      const size_t body = at + kRecordPrefix;
      const uint64_t count = get<uint32_t>(bytes, body);
      // A matching checksum with contents that make no sense was not caused by a crash.
      if (length != kBodyHeader + 40 * count || get<uint32_t>(bytes, body + 4) != 0 ||
          get<uint64_t>(bytes, body + 8) != out.payments) {
        return fail("has an impossible record at byte " + std::to_string(at));
      }
      out.stateHash = get<uint64_t>(bytes, body + 16);
      for (uint64_t k = 0; k < count; ++k) each(get<Payment>(bytes, body + kBodyHeader + 40 * k));
      out.payments += count;
      at = body + length;
    }
  }
  return out;
}

LogWriter::LogWriter(Disk& disk, uint64_t payments, uint64_t fileLimit)
    : disk_(disk), lsn_(payments), limit_(fileLimit) {
  std::string latest;
  for (const std::string& name : disk.list()) {
    uint64_t lsn = 0;
    if (parseName(name, lsn)) latest = name;
  }
  if (latest.empty()) {
    startFile();
    return;
  }
  std::string bytes;
  file_ = disk.open(latest);
  if (file_ && file_->readAll(bytes)) {
    end_ = bytes.size();
  } else {
    file_.reset();
    broken_ = true;  // never write after data we cannot see
  }
}

bool LogWriter::startFile() {
  const std::string name = walName(lsn_);
  std::unique_ptr<File> file = disk_.open(name);
  if (!file) return false;
  const std::string h = header(lsn_);
  if (!file->write(h.data(), h.size()) || !file->sync() || !disk_.syncFolder()) {
    file.reset();
    disk_.remove(name);
    return false;
  }
  file_ = std::move(file);
  end_ = kWalHeader;
  return true;
}

bool LogWriter::append(std::span<const Payment> payments, uint64_t stateHashAfter) {
  if (broken_ || payments.size() > kMaxRecordPayments) return false;
  if (payments.empty()) return true;
  const size_t length = kBodyHeader + 40 * payments.size();
  const bool full = end_ > kWalHeader && end_ + kRecordPrefix + length > limit_;
  if ((!file_ || full) && !startFile()) return false;

  buffer_.clear();
  put(buffer_, uint32_t(length));
  put(buffer_, uint32_t(0));  // the checksum, filled in below
  put(buffer_, uint32_t(payments.size()));
  put(buffer_, uint32_t(0));
  put(buffer_, lsn_);
  put(buffer_, stateHashAfter);
  buffer_.append(reinterpret_cast<const char*>(payments.data()), 40 * payments.size());
  const uint32_t crc = crc32c(buffer_.data() + kRecordPrefix, length);
  std::memcpy(buffer_.data() + 4, &crc, sizeof crc);

  if (!file_->write(buffer_.data(), buffer_.size())) {
    // Cut the file back to its last good end.
    if (!file_->truncate(end_)) broken_ = true;
    return false;
  }
  end_ += buffer_.size();
  lsn_ += payments.size();
  return true;
}

bool LogWriter::sync() { return file_ && file_->sync(); }

}  // namespace frost
