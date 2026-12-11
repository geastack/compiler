// The preheader checks a dense loop's fast path relies on. A window the check
// passes is indexed without a bounds test, so every case where an endpoint
// leaves int64 or the safe integers must answer false, and a byte count that
// would wrap `size_t` must abort with a RangeError rather than allocate short.
#include "gea_runtime.h"
#include <cassert>
#include <cstring>
#include <limits>

static void scaledWindows() {
  // In range: counters 0..3 at a slope of 4 reach element 15 of 16.
  assert(gea::denseScaledIndexWindow(16, 0.0, 0.0, 4.0, 1.0, false, false, 4));
  assert(!gea::denseScaledIndexWindow(13, 0.0, 1.0, 4.0, 1.0, false, false, 4));
  assert(gea::denseScaledIndexWindow(16, std::int64_t{0}, std::int64_t{3}, std::int64_t{4}, 1, false, false, 3));
  // 2^48 * 2^16 = 2^64 wraps int64 to 0: the window is element 2^64, not 0.
  const double wraps = 281474976710656.0;
  assert(!gea::denseScaledIndexWindow(4, wraps, 0.0, wraps + 1, 1.0, false, false, 65536));
  assert(!gea::denseScaledIndexWindow(64, 4503599627370496.0, 1.0, 4503599627370497.0, 1.0, false, false, 4096));
  assert(!gea::denseScaledIndexWindow(4, std::int64_t{281474976710656}, std::int64_t{0}, std::int64_t{281474976710657}, 1, false, false, 65536));
  // 3002399751580333 * 3 = 2^53 + 7, which a Number rounds to 2^53 + 8: the
  // exact sum names element 15 of 16 and the loop's sum names element 16.
  assert(!gea::denseScaledIndexWindow(16, 3002399751580333.0, -9007199254740984.0, 3002399751580334.0, 1.0, false, false, 3));
  // A negative counter whose product stays inside the safe integers still checks.
  assert(gea::denseScaledIndexWindow(8, -2.0, 8.0, 0.0, 1.0, false, false, 4));
}

int main(int argc, char** argv) {
  if (argc > 1 && std::strcmp(argv[1], "length") == 0) {
    gea::detail::typedArrayLengthIndex(18446744073709551616.0);
    return 0;
  }
  if (argc > 1 && std::strcmp(argv[1], "buffer") == 0) {
    gea::makeRef<gea::ArrayBuffer>(std::numeric_limits<std::size_t>::max() - 3, std::uint8_t{0});
    return 0;
  }
  scaledWindows();
  assert(gea::detail::typedArrayLengthIndex(9007199254740991.0) == 9007199254740991ull);
  return 0;
}
