#include <gtest/gtest.h>

#include <vector>

#include "frostline/store.hpp"

using namespace frost;

TEST(PaymentStore, PaymentsNeverMoveAsMoreArrive) {
  PaymentStore store;
  const PayIdx first = store.push({1, 10, 0, 0, 1});
  const Stored* address = &store[first];
  for (uint32_t i = 2; i <= 200'000; ++i) store.push({i, TimeMs(i), 1, 0, 1});
  EXPECT_EQ(&store[first], address);
  EXPECT_EQ(store.size(), 200'000u);
}

TEST(PaymentStore, KeepsEveryPaymentAcrossChunkEdges) {
  PaymentStore store;
  for (uint32_t i = 0; i < PaymentStore::kChunk * 2 + 3; ++i) store.push({i + 1, TimeMs(i), 5, 0, 1});
  for (PayIdx i : {0u, PaymentStore::kChunk - 1, PaymentStore::kChunk, PaymentStore::kChunk * 2 + 2}) {
    EXPECT_EQ(store[i].id, i + 1);
  }
}

TEST(AccountBook, GivesEachAccountNumberOneIndex) {
  AccountBook book;
  const AcctIdx a = book.open(900001);
  const AcctIdx b = book.open(900002);
  EXPECT_NE(a, b);
  EXPECT_EQ(book.open(900001), a);
  EXPECT_EQ(book.size(), 2u);
  EXPECT_EQ(book[a].no, 900001u);
  EXPECT_EQ(book.find(900002), &book[b]);
  EXPECT_EQ(book.find(5), nullptr);
}
