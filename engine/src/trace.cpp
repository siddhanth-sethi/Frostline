#include "frostline/trace.hpp"

#include <algorithm>

namespace frost {

std::vector<Paise> splitProportional(std::span<const Paise> parts, Paise take) {
  std::vector<Paise> out(parts.size(), 0);
  using U = unsigned __int128;
  U total = 0;
  for (Paise p : parts) total += U(p);
  if (take <= 0 || total == 0) return out;

  struct Rem {
    U r;
    size_t i;
  };
  std::vector<Rem> rems;
  Paise given = 0;
  for (size_t i = 0; i < parts.size(); ++i) {
    const U num = U(parts[i]) * U(take);
    out[i] = Paise(num / total);
    given += out[i];
    rems.push_back({num % total, i});
  }
  std::sort(rems.begin(), rems.end(),
            [](const Rem& a, const Rem& b) { return a.r != b.r ? a.r > b.r : a.i < b.i; });
  for (size_t k = 0; given < take; ++k) {
    ++out[rems[k].i];
    ++given;
  }
  return out;
}

std::vector<Paise> firstHolds(Paise balance, std::span<const Paise> disputed) {
  Paise left = std::max<Paise>(balance, 0);
  std::vector<Paise> holds;
  for (Paise d : disputed) {
    const Paise hold = std::clamp<Paise>(d, 0, left);
    holds.push_back(hold);
    left -= hold;
  }
  return holds;
}

}  // namespace frost
