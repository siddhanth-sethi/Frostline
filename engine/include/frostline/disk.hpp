#pragma once
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

namespace frost {

// All file access of the server goes through these two, so tests can make any of it fail.
class File {
 public:
  virtual ~File() = default;
  // Appends at the end. False if not all of it was written (a full disk, say).
  virtual bool write(const void* data, size_t size) = 0;
  // Forces what was written onto the disk. After a failure the data may be gone.
  virtual bool sync() = 0;
  virtual bool truncate(uint64_t size) = 0;
  virtual bool readAll(std::string& out) = 0;
};

class Disk {
 public:
  virtual ~Disk() = default;
  // Opens a file in the data folder, creating it if needed. Null on failure.
  virtual std::unique_ptr<File> open(const std::string& name) = 0;
  virtual std::vector<std::string> list() = 0;  // file names, sorted
  virtual bool remove(const std::string& name) = 0;
  // Makes newly created or removed names durable.
  virtual bool syncFolder() = 0;
};

// The real file system.
std::unique_ptr<Disk> openDisk(const std::string& folder);

}  // namespace frost
