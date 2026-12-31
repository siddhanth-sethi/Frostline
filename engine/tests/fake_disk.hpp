#pragma once
// A disk in memory that can be told to fail, and remembers what was done to it.
#include <map>
#include <mutex>
#include <string>
#include <vector>

#include "frostline/disk.hpp"

namespace frost::test {

struct FakeDisk : Disk {
  std::map<std::string, std::string> files;
  std::vector<std::string> events;  // "write", "sync", and whatever a test adds
  // Failures to inject.
  size_t room = SIZE_MAX;  // bytes that can still be written; then writes come up short
  bool failSync = false, failTruncate = false, failOpen = false;
  std::mutex mutex;

  void note(const std::string& what) {
    std::lock_guard lock(mutex);
    events.push_back(what);
  }

  struct Handle : File {
    FakeDisk& disk;
    std::string name;
    Handle(FakeDisk& d, std::string n) : disk(d), name(std::move(n)) {}
    bool write(const void* data, size_t size) override {
      disk.note("write");
      const size_t n = std::min(size, disk.room);
      disk.files[name].append(static_cast<const char*>(data), n);
      if (disk.room != SIZE_MAX) disk.room -= n;
      return n == size;
    }
    bool sync() override {
      disk.note("sync");
      return !disk.failSync;
    }
    bool truncate(uint64_t size) override {
      if (disk.failTruncate) return false;
      disk.files[name].resize(size);
      return true;
    }
    bool readAll(std::string& out) override {
      out = disk.files[name];
      return true;
    }
  };

  std::unique_ptr<File> open(const std::string& name) override {
    if (failOpen) return nullptr;
    files.try_emplace(name);
    return std::make_unique<Handle>(*this, name);
  }
  std::vector<std::string> list() override {
    std::vector<std::string> names;
    for (const auto& [name, data] : files) names.push_back(name);
    return names;
  }
  bool remove(const std::string& name) override { return files.erase(name) == 1; }
  bool syncFolder() override { return true; }
};

}  // namespace frost::test
