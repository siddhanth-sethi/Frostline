#pragma once
#include <string>
#include <string_view>

#include "frostline/trace.hpp"

namespace frost {

const char* ruleName(Rule rule);
bool parseRule(std::string_view name, Rule& out);

// A trace as JSON (fixtures/trace.schema.json), the same in the browser and the API. Amounts are in paise.
// A request that failed gives {"error":"<code>"}.
std::string toJson(const TraceRequest& request, const TraceResult& result);

}  // namespace frost
