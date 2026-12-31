#pragma once
// --name value pairs. Anything unknown or unreadable stops the program with a message.
#include <cstdio>
#include <cstdlib>
#include <map>
#include <string>

namespace frost {

class Flags {
 public:
  // `switches` lists the flags that take no value.
  Flags(int argc, char** argv, std::map<std::string, std::string> defaults, const std::string& switches = "")
      : values_(std::move(defaults)) {
    for (int i = 1; i < argc; ++i) {
      std::string name = argv[i];
      if (!name.starts_with("--") || !values_.contains(name.substr(2))) fail("unknown flag " + name);
      name = name.substr(2);
      if (switches.find(" " + name + " ") != std::string::npos) {
        values_[name] = "yes";
      } else {
        if (++i >= argc) fail("--" + name + " needs a value");
        values_[name] = argv[i];
      }
    }
  }
  const std::string& text(const std::string& name) const { return values_.at(name); }
  uint64_t number(const std::string& name) const {
    const std::string& v = values_.at(name);
    char* end = nullptr;
    const uint64_t n = std::strtoull(v.c_str(), &end, 10);
    if (v.empty() || *end) fail("--" + name + " must be a number, not " + v);
    return n;
  }
  bool on(const std::string& name) const { return values_.at(name) == "yes"; }

 private:
  [[noreturn]] static void fail(const std::string& why) {
    std::fprintf(stderr, "%s\n", why.c_str());
    std::exit(2);
  }
  std::map<std::string, std::string> values_;
};

}  // namespace frost
