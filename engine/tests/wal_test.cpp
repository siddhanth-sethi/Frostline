// TESTING T9: the log.
#include <gtest/gtest.h>

#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#include "fake_disk.hpp"
#include "frostline/crc32c.hpp"
#include "frostline/wal.hpp"

using namespace frost;
using test::FakeDisk;

namespace {

Payment pay(PayId id) { return {id, 100 + id % 7, 200 + id % 5, Paise(id * 3 + 1), TimeMs(1000 + id)}; }

std::vector<Payment> batch(PayId from, size_t n) {
  std::vector<Payment> out;
  for (size_t i = 0; i < n; ++i) out.push_back(pay(from + i));
  return out;
}

// Writes records of the given sizes and returns the file contents after each.
void writeRecords(Disk& disk, std::initializer_list<size_t> sizes, uint64_t limit = kWalFileLimit) {
  LogWriter log(disk, 0, limit);
  PayId id = 1;
  uint64_t hash = 0;
  for (size_t n : sizes) {
    const std::vector<Payment> b = batch(id, n);
    for (const Payment& p : b) hash ^= hashPayment(p);
    ASSERT_TRUE(log.append(b, hash));
    ASSERT_TRUE(log.sync());
    id += n;
  }
}

struct Loaded {
  LogContents contents;
  std::vector<PayId> ids;
};
Loaded load(Disk& disk) {
  Loaded out;
  out.contents = readLog(disk, [&](const Payment& p) { out.ids.push_back(p.id); });
  return out;
}
constexpr size_t recordSize(size_t n) { return kRecordPrefix + kBodyHeader + 40 * n; }

}  // namespace

TEST(Crc32c, MatchesTheStandardCheckValue) {
  EXPECT_EQ(crc32c("123456789", 9), 0xE3069283u);
  EXPECT_EQ(crc32c("", 0), 0u);
}

TEST(Log, WritesAHeaderAndRecordsThatReadBack) {
  FakeDisk disk;
  writeRecords(disk, {3, 2});
  ASSERT_EQ(disk.list(), std::vector<std::string>{walName(0)});
  EXPECT_EQ(walName(0), "wal-00000000000000000000.log");
  const std::string& file = disk.files[walName(0)];
  EXPECT_EQ(file.size(), kWalHeader + recordSize(3) + recordSize(2));
  EXPECT_EQ(file.substr(0, 8), "PTWAL001");

  const Loaded l = load(disk);
  ASSERT_EQ(l.contents.error, "");
  EXPECT_EQ(l.ids, (std::vector<PayId>{1, 2, 3, 4, 5}));
  EXPECT_EQ(l.contents.payments, 5u);
  EXPECT_EQ(l.contents.tornBytes, 0u);
  uint64_t hash = 0;
  for (PayId id = 1; id <= 5; ++id) hash ^= hashPayment(pay(id));
  EXPECT_EQ(l.contents.stateHash, hash);
}

TEST(Log, CuttingTheLastRecordAtEveryByteKeepsTheEarlierOnes) {
  FakeDisk whole;
  writeRecords(whole, {2, 3});
  const std::string full = whole.files[walName(0)];
  const size_t firstEnds = kWalHeader + recordSize(2);
  for (size_t cut = firstEnds; cut < full.size(); ++cut) {
    FakeDisk disk;
    disk.files[walName(0)] = full.substr(0, cut);
    const Loaded l = load(disk);
    ASSERT_EQ(l.contents.error, "") << "cut at " << cut;
    ASSERT_EQ(l.ids, (std::vector<PayId>{1, 2})) << "cut at " << cut;
    ASSERT_EQ(l.contents.tornBytes, cut - firstEnds) << "cut at " << cut;
    ASSERT_EQ(disk.files[walName(0)].size(), firstEnds) << "cut at " << cut;
    // Cutting once is enough: reading again finds a clean log.
    ASSERT_EQ(load(disk).contents.tornBytes, 0u);
  }
}

TEST(Log, AFlippedByteBeforeTheLastRecordStopsTheLoad) {
  FakeDisk whole;
  writeRecords(whole, {2, 3, 1});
  const std::string full = whole.files[walName(0)];
  const size_t lastStarts = kWalHeader + recordSize(2) + recordSize(3);
  for (size_t at = 0; at < lastStarts; ++at) {
    FakeDisk disk;
    std::string bytes = full;
    bytes[at] ^= 0x40;
    disk.files[walName(0)] = bytes;
    const Loaded l = load(disk);
    // The unused zero bytes of the header are the only ones that may change unnoticed.
    if (at >= 20 && at < kWalHeader) continue;
    ASSERT_NE(l.contents.error, "") << "flipped byte " << at;
    ASSERT_EQ(disk.files[walName(0)], bytes) << "nothing may be cut: byte " << at;
  }
}

TEST(Log, AFlippedByteInTheLastRecordIsAHalfWrittenWrite) {
  FakeDisk disk;
  writeRecords(disk, {2, 3});
  disk.files[walName(0)].back() ^= 1;
  const Loaded l = load(disk);
  EXPECT_EQ(l.contents.error, "");
  EXPECT_EQ(l.ids.size(), 2u);
  EXPECT_EQ(l.contents.tornBytes, recordSize(3));
}

TEST(Log, AnEmptyFolderAndAHeaderOnlyFileHoldNothing) {
  FakeDisk disk;
  EXPECT_EQ(load(disk).contents.error, "");
  writeRecords(disk, {});
  ASSERT_EQ(disk.files[walName(0)].size(), kWalHeader);
  const Loaded l = load(disk);
  EXPECT_EQ(l.contents.error, "");
  EXPECT_EQ(l.contents.payments, 0u);
}

TEST(Log, AFileCutShortWhileBeingCreatedIsRemoved) {
  for (size_t length : {0u, 5u, 31u}) {
    FakeDisk disk;
    writeRecords(disk, {2});
    FakeDisk other;
    LogWriter next(other, 2);  // writes the header a second file would start with
    disk.files[walName(2)] = other.files[walName(2)].substr(0, length);
    const Loaded l = load(disk);
    ASSERT_EQ(l.contents.error, "") << length;
    EXPECT_EQ(l.ids.size(), 2u);
    EXPECT_EQ(disk.files.count(walName(2)), 0u);
  }
}

TEST(Log, ShortOrZeroFilledEndsAreCut) {
  FakeDisk disk;
  writeRecords(disk, {2});
  disk.files[walName(0)] += std::string(100, '\0');  // space the file system had set aside
  const Loaded l = load(disk);
  EXPECT_EQ(l.contents.error, "");
  EXPECT_EQ(l.contents.tornBytes, 100u);
}

TEST(Log, AMissingMiddleFileAWrongVersionAndABadNameAreErrors) {
  FakeDisk disk;
  writeRecords(disk, {1, 1, 1}, kWalHeader + recordSize(1));  // one record per file
  ASSERT_EQ(disk.list().size(), 3u);
  FakeDisk missing;
  missing.files = disk.files;
  missing.files.erase(walName(1));
  EXPECT_NE(load(missing).contents.error.find("missing"), std::string::npos);

  FakeDisk version;
  version.files = disk.files;
  version.files[walName(0)].replace(0, 8, "PTWAL002");
  EXPECT_NE(load(version).contents.error.find("version"), std::string::npos);

  FakeDisk early;
  early.files = disk.files;
  early.files[walName(0)].resize(10);  // only the last file may be unfinished
  EXPECT_NE(load(early).contents.error, "");

  FakeDisk renamed;
  renamed.files = disk.files;
  renamed.files[walName(7)] = renamed.files[walName(2)];
  EXPECT_NE(load(renamed).contents.error, "");

  FakeDisk other;
  other.files = disk.files;
  other.files["notes.txt"] = "not part of the log";
  EXPECT_EQ(load(other).contents.error, "");
}

TEST(Log, ARecordWithImpossibleContentsIsAnError) {
  // A record whose checksum is right but whose count does not match its length.
  FakeDisk disk;
  writeRecords(disk, {2, 2});
  std::string& file = disk.files[walName(0)];
  file[kWalHeader + kRecordPrefix] = 9;  // count
  const uint32_t crc = crc32c(file.data() + kWalHeader + kRecordPrefix, kBodyHeader + 80);
  std::memcpy(file.data() + kWalHeader + 4, &crc, 4);
  EXPECT_NE(load(disk).contents.error, "");
}

TEST(Log, StartsANewFileExactlyAtTheLimit) {
  const uint64_t limit = kWalHeader + recordSize(1) * 2;
  FakeDisk disk;
  writeRecords(disk, {1, 1}, limit);
  EXPECT_EQ(disk.list().size(), 1u);  // exactly full
  LogWriter log(disk, 2, limit);
  ASSERT_TRUE(log.append(batch(3, 1), 0));
  EXPECT_EQ(disk.list(), (std::vector<std::string>{walName(0), walName(2)}));
  EXPECT_EQ(load(disk).ids, (std::vector<PayId>{1, 2, 3}));
}

TEST(Log, AFullDiskLeavesTheLogAsItWas) {
  FakeDisk disk;
  LogWriter log(disk, 0);
  ASSERT_TRUE(log.append(batch(1, 2), 0));
  const std::string before = disk.files[walName(0)];
  disk.room = 17;  // the next write comes up short
  EXPECT_FALSE(log.append(batch(3, 2), 0));
  EXPECT_FALSE(log.broken());
  EXPECT_EQ(disk.files[walName(0)], before);
  EXPECT_EQ(log.payments(), 2u);
  disk.room = SIZE_MAX;
  EXPECT_TRUE(log.append(batch(3, 2), 0));
  EXPECT_EQ(load(disk).ids, (std::vector<PayId>{1, 2, 3, 4}));
}

TEST(Log, AFullDiskWhileStartingAFileRemovesTheHalfFile) {
  const uint64_t limit = kWalHeader + recordSize(1);
  FakeDisk disk;
  LogWriter log(disk, 0, limit);
  ASSERT_TRUE(log.append(batch(1, 1), 0));
  disk.room = 8;
  EXPECT_FALSE(log.append(batch(2, 1), 0));
  EXPECT_EQ(disk.list(), std::vector<std::string>{walName(0)});
  disk.room = SIZE_MAX;
  disk.failOpen = true;
  EXPECT_FALSE(log.append(batch(2, 1), 0));
  disk.failOpen = false;
  EXPECT_TRUE(log.append(batch(2, 1), 0));
  EXPECT_EQ(load(disk).ids, (std::vector<PayId>{1, 2}));
}

TEST(Log, SaysSoWhenAFailedWriteCannotBeUndone) {
  FakeDisk disk;
  LogWriter log(disk, 0);
  ASSERT_TRUE(log.append(batch(1, 1), 0));
  disk.room = 3;
  disk.failTruncate = true;
  EXPECT_FALSE(log.append(batch(2, 1), 0));
  EXPECT_TRUE(log.broken());
  EXPECT_FALSE(log.append(batch(2, 1), 0));  // nothing more is written
}

// The same, on a real folder.
TEST(Log, WorksOnARealDisk) {
  char folder[] = "/tmp/frostwal-XXXXXX";
  ASSERT_NE(mkdtemp(folder), nullptr);
  auto disk = openDisk(folder);
  writeRecords(*disk, {4, 4}, kWalHeader + recordSize(4));
  EXPECT_EQ(disk->list().size(), 2u);
  EXPECT_TRUE(disk->syncFolder());
  EXPECT_EQ(load(*disk).ids.size(), 8u);
  // Appending after a truncate lands at the new end.
  auto file = disk->open(walName(4));
  ASSERT_TRUE(file->truncate(kWalHeader));
  ASSERT_TRUE(file->write("x", 1));
  std::string bytes;
  ASSERT_TRUE(file->readAll(bytes));
  EXPECT_EQ(bytes.size(), kWalHeader + 1);
  EXPECT_TRUE(disk->remove(walName(4)));
  EXPECT_FALSE(disk->remove(walName(4)));
  EXPECT_TRUE(disk->remove(walName(0)));
  EXPECT_EQ(openDisk("/no/such/folder")->open("x"), nullptr);
}
