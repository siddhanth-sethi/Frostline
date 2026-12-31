#pragma once
#include <cstddef>
#include <cstdint>

namespace frost {

// CRC-32C (Castagnoli), the checksum on every log record.
uint32_t crc32c(const void* data, size_t size);

}  // namespace frost
