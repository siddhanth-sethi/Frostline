#include <dirent.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <algorithm>
#include <cerrno>

#include "frostline/disk.hpp"

namespace frost {
namespace {

class PosixFile : public File {
 public:
  explicit PosixFile(int fd) : fd_(fd) {}
  ~PosixFile() override { ::close(fd_); }

  bool write(const void* data, size_t size) override {
    const char* p = static_cast<const char*>(data);
    while (size > 0) {
      const ssize_t n = ::write(fd_, p, size);
      if (n < 0 && errno == EINTR) continue;
      if (n <= 0) return false;
      p += n;
      size -= size_t(n);
    }
    return true;
  }
  bool sync() override {
#ifdef __APPLE__
    return ::fsync(fd_) == 0;
#else
    return ::fdatasync(fd_) == 0;
#endif
  }
  bool truncate(uint64_t size) override { return ::ftruncate(fd_, off_t(size)) == 0; }
  bool readAll(std::string& out) override {
    struct stat st{};
    if (::fstat(fd_, &st) != 0) return false;
    out.resize(size_t(st.st_size));
    size_t done = 0;
    while (done < out.size()) {
      const ssize_t n = ::pread(fd_, out.data() + done, out.size() - done, off_t(done));
      if (n < 0 && errno == EINTR) continue;
      if (n <= 0) return false;
      done += size_t(n);
    }
    return true;
  }

 private:
  int fd_;
};

class PosixDisk : public Disk {
 public:
  explicit PosixDisk(std::string folder) : folder_(std::move(folder)) { ::mkdir(folder_.c_str(), 0700); }

  std::unique_ptr<File> open(const std::string& name) override {
    // O_APPEND: every write lands at the end, also after a truncate.
    const int fd = ::open(path(name).c_str(), O_RDWR | O_APPEND | O_CREAT | O_CLOEXEC, 0600);
    if (fd < 0) return nullptr;
    return std::make_unique<PosixFile>(fd);
  }
  std::vector<std::string> list() override {
    std::vector<std::string> names;
    if (DIR* dir = ::opendir(folder_.c_str())) {
      while (const dirent* entry = ::readdir(dir)) {
        if (entry->d_name[0] != '.') names.emplace_back(entry->d_name);
      }
      ::closedir(dir);
    }
    std::sort(names.begin(), names.end());
    return names;
  }
  bool remove(const std::string& name) override { return ::unlink(path(name).c_str()) == 0; }
  bool syncFolder() override {
    const int fd = ::open(folder_.c_str(), O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    if (fd < 0) return false;
    const bool ok = ::fsync(fd) == 0;
    ::close(fd);
    return ok;
  }

 private:
  std::string path(const std::string& name) const { return folder_ + "/" + name; }
  std::string folder_;
};

}  // namespace

std::unique_ptr<Disk> openDisk(const std::string& folder) { return std::make_unique<PosixDisk>(folder); }

}  // namespace frost
