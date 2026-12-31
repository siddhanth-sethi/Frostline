#pragma once
// The slow checker (tests only): replays every payment in order with full state for every
// account. It shares nothing with the fast tracer but the two split functions.
#include <vector>

#include "frostline/trace.hpp"

namespace frost::test {

TraceResult slowTrace(std::vector<Payment> payments, const TraceRequest& request);

}  // namespace frost::test
