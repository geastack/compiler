#include "gea_runtime.h"
#include <cassert>
#include <cstdlib>

// The emitter prints a constant operand of `<`, `>`, `<=` and `>=` as a bare
// string literal. Comparing against one must not build a `std::string`: past
// the inline buffer (15 bytes in libstdc++, 22 in libc++) that is a heap
// allocation on every comparison.
static bool counting = false;
static unsigned allocations = 0;
void* operator new(std::size_t n) {
  if (counting) ++allocations;
  if (auto* p = std::malloc(n ? n : 1)) return p;
  throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }

int main() {
  using namespace gea::runtime::string;
  const std::string stamp = "2026-06-01T12:00:00";
  const std::string word = "abcdefghij\xEF\xBF\xBF";
  counting = true;
  const bool answers[] = {
    isGreaterThanOrEqual(stamp, "2026-01-01T00:00:00"),
    isLessThan(stamp, "2026-12-31T23:59:59.999Z, past any inline buffer"),
    isLessThan(word, "abcdefghij\xF0\x9F\x98\x80 and enough text to leave the inline buffer"),
    isGreaterThan("abcdefghij\xF0\x9F\x98\x80 and enough text to leave the inline buffer", word),
    isLessThanOrEqual("abcdefghij\xF0\x9F\x98\x80 and enough text to leave the inline buffer", word),
    isGreaterThanOrEqual(word, "abcdefghij\xF0\x9F\x98\x80 and enough text to leave the inline buffer")
  };
  counting = false;
  assert(allocations == 0);
  assert(answers[0] && answers[1] && !answers[2] && !answers[3] && answers[4] && answers[5]);
}
