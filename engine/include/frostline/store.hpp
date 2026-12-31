#pragma once
#include <ankerl/unordered_dense.h>

#include <memory>
#include <vector>

#include "frostline/types.hpp"

namespace frost {

struct Stored {
  PayId id;
  TimeMs ts;
  Paise amount;
  AcctIdx from;
  AcctIdx to;
};  // 32 bytes

// Payments live in fixed chunks, so an address stays valid for as long as the store does.
class PaymentStore {
 public:
  static constexpr uint32_t kChunk = 65536;

  PayIdx push(const Stored& p) {
    if (size_ % kChunk == 0) chunks_.push_back(std::make_unique_for_overwrite<Stored[]>(kChunk));
    chunks_[size_ / kChunk][size_ % kChunk] = p;
    return size_++;
  }
  const Stored& operator[](PayIdx i) const { return chunks_[i / kChunk][i % kChunk]; }
  uint32_t size() const { return size_; }

 private:
  std::vector<std::unique_ptr<Stored[]>> chunks_;
  uint32_t size_ = 0;
};

struct Entry {
  PayIdx pay = 0;
  Paise cum = 0;  // total of the earlier entries in this block
};
struct Block {
  Paise base = 0;  // total of the earlier blocks
  std::vector<Entry> e;  // never empty
};
struct Side {
  std::vector<Block> blocks;
  Paise total = 0;
  uint64_t count = 0;
};
struct Account {
  AcctNo no = 0;
  Side in, out;
};

class AccountBook {
 public:
  AcctIdx open(AcctNo no) {
    const auto [it, added] = index_.try_emplace(no, AcctIdx(accounts_.size()));
    if (added) accounts_.push_back({no, {}, {}});
    return it->second;
  }
  const Account* find(AcctNo no) const {
    const auto it = index_.find(no);
    return it == index_.end() ? nullptr : &accounts_[it->second];
  }
  Account& operator[](AcctIdx i) { return accounts_[i]; }
  const Account& operator[](AcctIdx i) const { return accounts_[i]; }
  uint32_t size() const { return uint32_t(accounts_.size()); }

 private:
  ankerl::unordered_dense::map<AcctNo, AcctIdx> index_;
  std::vector<Account> accounts_;
};

static_assert(sizeof(Stored) == 32);

}  // namespace frost
