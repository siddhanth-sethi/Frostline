#include "frostline/json.hpp"

namespace frost {
namespace {

// Everything written here is a number or a fixed word, so nothing needs escaping.
template <class Number>
void field(std::string& out, const char* name, Number value) {
  out += '"';
  out += name;
  out += "\":";
  out += std::to_string(value);
}

void list(std::string& out, const std::vector<Paise>& values) {
  out += "\"byReport\":[";
  for (size_t i = 0; i < values.size(); ++i) {
    if (i) out += ',';
    out += std::to_string(values[i]);
  }
  out += ']';
}

}  // namespace

const char* ruleName(Rule rule) {
  switch (rule) {
    case Rule::VictimsFirst: return "victims_first";
    case Rule::OldestFirst: return "oldest_first";
    case Rule::Proportional: return "proportional";
  }
  return "victims_first";
}

bool parseRule(std::string_view name, Rule& out) {
  for (Rule rule : {Rule::VictimsFirst, Rule::OldestFirst, Rule::Proportional}) {
    if (name == ruleName(rule)) {
      out = rule;
      return true;
    }
  }
  return false;
}

std::string toJson(const TraceRequest& req, const TraceResult& r) {
  if (!r.error.empty()) return "{\"error\":\"" + r.error + "\"}";
  std::string out = "{\"rule\":\"";
  out += ruleName(req.rule);
  out += "\",\"asOf\":";
  out += req.asOf == kNoAsOf ? "null" : std::to_string(req.asOf);

  Paise followed = 0, held = 0, withdrawn = 0, balances = 0;
  out += ",\"reports\":[";
  for (size_t v = 0; v < r.followed.size(); ++v) {
    Paise kept = 0;
    for (const TracedAccount& a : r.accounts) kept += a.byReport[v];
    followed += r.followed[v];
    held += kept;
    withdrawn += r.withdrawn[v];
    if (v) out += ',';
    out += '{';
    field(out, "paymentId", req.reports[v]);
    out += ',';
    field(out, "followed", r.followed[v]);
    out += ',';
    field(out, "held", kept);
    out += ',';
    field(out, "withdrawn", r.withdrawn[v]);
    out += '}';
  }

  out += "],\"accounts\":[";
  for (size_t i = 0; i < r.accounts.size(); ++i) {
    const TracedAccount& a = r.accounts[i];
    balances += a.balance;
    if (i) out += ',';
    out += '{';
    field(out, "no", a.no);
    out += ',';
    field(out, "layer", a.layer);
    out += ',';
    field(out, "balance", a.balance);
    out += ',';
    field(out, "received", a.received);
    out += ',';
    field(out, "stolen", a.stolen);
    out += ',';
    list(out, a.byReport);
    out += '}';
  }

  out += "],\"payments\":[";
  for (size_t i = 0; i < r.payments.size(); ++i) {
    const TracedPayment& t = r.payments[i];
    if (i) out += ',';
    out += '{';
    field(out, "id", t.pay.id);
    out += ',';
    field(out, "from", t.pay.from);
    out += ',';
    field(out, "to", t.pay.to);
    out += ',';
    field(out, "amount", t.pay.amount);
    out += ',';
    field(out, "ts", t.pay.ts);
    out += ',';
    field(out, "stolen", t.stolen);
    out += ',';
    list(out, t.byReport);
    out += '}';
  }

  out += "],\"totals\":{";
  field(out, "followed", followed);
  out += ',';
  field(out, "held", held);
  out += ',';
  field(out, "withdrawn", withdrawn);
  out += ',';
  field(out, "balances", balances);
  out += "},";
  field(out, "events", r.events);
  out += ",\"truncated\":";
  out += r.truncated ? "true" : "false";
  out += '}';
  return out;
}

}  // namespace frost
