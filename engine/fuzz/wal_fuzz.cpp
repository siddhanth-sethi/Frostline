// TESTING T7: any bytes in the log folder either load or give a clean error.
#include <cstddef>
#include <iterator>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include "fake_disk.hpp"
#include "frostline/wal.hpp"

using namespace frost;

extern "C" int LLVMFuzzerTestOneInput(const uint8_t* data, size_t size) {
  if (size == 0) return 0;
  // The first byte decides where to cut the rest into two log files, if at all.
  const uint8_t cut = data[0];
  const std::string bytes(reinterpret_cast<const char*>(data) + 1, size - 1);
  test::FakeDisk disk;
  if (cut % 2 == 1) {
    // A sound log, then damaged: random bytes alone almost never pass a checksum.
    LogWriter log(disk, 0, 200);
    PayId id = 1;
    for (size_t r = 0; r <= cut / 2 % 5; ++r) {
      std::vector<Payment> batch;
      for (size_t k = 0; k <= r % 3; ++k, ++id) batch.push_back({id, 3, 4, 5, TimeMs(id)});
      log.append(batch, id);
    }
    // Each three input bytes pick a file and a place, then flip it, or cut there.
    for (size_t i = 0; i + 2 < bytes.size() && i < 12; i += 3) {
      auto it = disk.files.begin();
      std::advance(it, uint8_t(bytes[i]) % disk.files.size());
      std::string& file = it->second;
      if (file.empty()) continue;
      const size_t at = (uint8_t(bytes[i + 1]) * 3u) % file.size();
      if (bytes[i + 2] == 0) {
        file.resize(at);
      } else {
        file[at] ^= bytes[i + 2];
      }
    }
  } else if (cut % 4 == 0 && bytes.size() > 40) {
    const size_t at = 32 + (bytes.size() - 32) * cut / 256;
    disk.files[walName(0)] = bytes.substr(0, at);
    disk.files[walName(cut / 4 % 3)] += bytes.substr(at);
  } else {
    disk.files[walName(0)] = bytes;
  }

  std::vector<Payment> first, again;
  const LogContents a = readLog(disk, [&](const Payment& p) { first.push_back(p); });
  if (!a.error.empty()) return 0;
  // Whatever loads once must load again, the same, with nothing left to cut.
  const LogContents b = readLog(disk, [&](const Payment& p) { again.push_back(p); });
  if (!b.error.empty() || b.tornBytes != 0 || b.payments != a.payments || first.size() != again.size()) {
    std::fprintf(stderr, "check failed: a log that loaded does not load again\n");
    std::abort();
  }
  // And a writer can carry on from it.
  LogWriter log(disk, a.payments);
  const Payment extra{1, 3, 4, 5, 6};
  if (log.append({&extra, 1}, 0)) {
    uint64_t count = 0;
    const LogContents c = readLog(disk, [&](const Payment&) { ++count; });
    if (!c.error.empty() || count != a.payments + 1) {
      std::fprintf(stderr, "check failed: a record appended to a sound log is lost\n");
      std::abort();
    }
  }
  return 0;
}
