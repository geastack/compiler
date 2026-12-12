// The preheader checks a dense loop's fast path relies on. A window the check
// passes is indexed without a bounds test, so every case where an endpoint
// leaves int64 or the safe integers must answer false, and a byte count that
// would wrap `size_t` must abort with a RangeError rather than allocate short.
#include "gea_runtime.h"
#include <cassert>
#include <cmath>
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

// A base of several terms, `x[a + i - b]`: the window sees only their sum.
static void termWindows() {
  constexpr double safe = 9007199254740991.0;
  // a = b = 2^53 - 1: the sum is 0 and the window [0, 201) passes, but the
  // loop's a + 200 rounds to 2^53 + 200, so it writes index 201.
  assert(gea::denseIndexWindow(201, 0.0, 0.0, 201.0, 1.0, false, false));
  assert(!gea::detail::denseReaches(gea::denseBaseReach(safe, safe), 0));
  assert(!gea::denseIndexWindow(201, 0.0, 0.0, 201.0, 1.0, false, false, gea::denseBaseReach(safe, safe)));
  assert(!gea::denseScaledIndexWindow(201, 0.0, 0.0, 51.0, 1.0, false, false, 4, gea::denseBaseReach(safe, safe)));
  assert(!gea::denseIndexWindow(201, 0.0, 0.0, 201.0, 1.0, false, false, gea::denseBaseReach(1152921504606846976.0, 1152921504606846976.0)));
  assert(!gea::denseIndexWindow(201, 0.0, 0.0, 201.0, 1.0, false, false, gea::denseBaseReach(0.5, 0.5)));
  // Terms that fit leave only the counter's reach: up to 2^53 - 1 in all.
  assert(gea::denseBaseReach(3.0, -3.0, 1.0) == 7);
  assert(gea::denseBaseReach(4503599627370496.0, -4503599627370495.0) == 9007199254740991);
  assert(!gea::detail::denseReaches(gea::denseBaseReach(4503599627370496.0, -4503599627370496.0), 0));
  assert(!gea::detail::denseReaches(gea::denseBaseReach(std::nan(""), 0.0), 0));
  assert(!gea::detail::denseReaches(gea::denseBaseReach(-HUGE_VAL, 0.0), 0));
  assert(gea::denseIndexWindow(1000, 0.0, 0.0, 201.0, 1.0, false, false, std::int64_t{9007199254740991 - 200}));
  assert(!gea::denseIndexWindow(1000, 0.0, 0.0, 202.0, 1.0, false, false, std::int64_t{9007199254740991 - 200}));
  assert(gea::denseScaledIndexWindow(1000, 0.0, 0.0, 51.0, 1.0, false, false, 4, std::int64_t{9007199254740991 - 200}));
  assert(!gea::denseScaledIndexWindow(1000, 0.0, 0.0, 52.0, 1.0, false, false, 4, std::int64_t{9007199254740991 - 200}));
  assert(!gea::denseScaledIndexWindow(1000, -51.0, 204.0, 0.0, 1.0, false, false, 4, std::int64_t{9007199254740991 - 200}));
  // In-range windows keep the fast path, an empty one answers as before.
  assert(gea::denseIndexWindow(201, 0.0, 0.0, 201.0, 1.0, false, false, gea::denseBaseReach(3.0, 3.0)));
  assert(!gea::denseIndexWindow(200, 0.0, 0.0, 201.0, 1.0, false, false, gea::denseBaseReach(3.0, 3.0)));
  assert(gea::denseIndexWindow(201, 0.0, 0.0, 0.0, 1.0, false, false, gea::denseBaseReach(3.0, 3.0)));
  assert(gea::denseScaledIndexWindow(201, 0.0, 0.0, 51.0, 1.0, false, false, 4, gea::denseBaseReach(5.0, 5.0)));
  // An integer base and counter add in integers, which do not round; an integer
  // term still counts once the counter is a Number.
  const std::int64_t big = 9007199254740991;
  assert(gea::denseBaseReach(std::int32_t{-5}, std::int32_t{5}) == 10);
  assert(!gea::detail::denseReaches(gea::denseBaseReach(std::uint64_t{1} << 63, std::int32_t{0}), 0));
  assert(gea::denseIndexWindow(201, std::int64_t{0}, std::int64_t{0}, std::int64_t{201}, std::int64_t{1}, false, false,
                               gea::denseBaseReach(big, big)));
  assert(gea::denseScaledIndexWindow(201, std::int64_t{0}, std::int64_t{0}, std::int64_t{51}, std::int64_t{1}, false, false,
                                     4, gea::denseBaseReach(big, big)));
  assert(!gea::denseIndexWindow(201, 0.0, std::int64_t{0}, std::int64_t{201}, std::int64_t{1}, false, false,
                                gea::denseBaseReach(big, big)));
  assert(!gea::denseScaledIndexWindow(201, 0.0, std::int64_t{0}, std::int64_t{51}, std::int64_t{1}, false, false, 4,
                                      gea::denseBaseReach(big, big)));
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
  termWindows();
  assert(gea::detail::typedArrayLengthIndex(9007199254740991.0) == 9007199254740991ull);
  return 0;
}
