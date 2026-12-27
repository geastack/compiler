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
  // A Number carried as `long long` adds in `faithfulIntegerSum`, which rounds
  // as a Number does, so 64-bit terms count like Number terms.
  const std::int64_t big = 9007199254740991;
  assert(!gea::detail::denseReaches(gea::denseBaseReach(std::uint64_t{1} << 63, std::int32_t{0}), 0));
  assert(!gea::denseIndexWindow(201, std::int64_t{0}, std::int64_t{0}, std::int64_t{201}, std::int64_t{1}, false, false,
                                gea::denseBaseReach(big, big)));
  assert(!gea::denseScaledIndexWindow(201, std::int64_t{0}, std::int64_t{0}, std::int64_t{51}, std::int64_t{1}, false, false,
                                      4, gea::denseBaseReach(big, big)));
  // Reach 2^53 - 1 - 200 lets a counter end at 200, not at 201.
  const std::int64_t half = (big - 200) / 2;
  assert(gea::denseIndexWindow(1000, std::int64_t{0}, std::int64_t{0}, std::int64_t{201}, std::int64_t{1}, false, false,
                               gea::denseBaseReach(half, -half - 1)));
  assert(!gea::denseIndexWindow(1000, std::int64_t{0}, std::int64_t{0}, std::int64_t{202}, std::int64_t{1}, false, false,
                                gea::denseBaseReach(half, -half - 1)));
  assert(gea::denseScaledIndexWindow(201, std::int64_t{0}, std::int64_t{0}, std::int64_t{51}, std::int64_t{1}, false, false,
                                     4, gea::denseBaseReach(std::int64_t{5}, std::int64_t{5})));
  // An integer base and counter answer to the reach too: the compiler widens
  // the terms (`denseTerm`), so a 64-bit base is checked whatever they were.
  assert(!gea::denseIndexWindow(201, std::int64_t{0}, std::int64_t{0}, std::int64_t{201}, std::int64_t{1}, false, false,
                                gea::denseBaseReach(big, big)));
  assert(!gea::denseScaledIndexWindow(201, std::int32_t{0}, std::int64_t{0}, std::int32_t{51}, std::int32_t{1}, false, false,
                                      4, gea::denseBaseReach(big, big)));
  assert(!gea::denseIndexWindow(201, 0.0, std::int64_t{0}, std::int64_t{201}, std::int64_t{1}, false, false,
                                gea::denseBaseReach(big, big)));
  assert(!gea::denseScaledIndexWindow(201, 0.0, std::int64_t{0}, std::int64_t{51}, std::int64_t{1}, false, false, 4,
                                      gea::denseBaseReach(big, big)));
}

// The base as the loop sums it. A `float` sum of 2^30 and 63 rounds to 2^30,
// and an `int32_t` difference of 2^31 - 1 and -1 overflows.
static void widenedTerms() {
  const float high = 1073741824.0f;
  const float low = 63.0f;
  assert(high + low == high);
  assert(gea::denseTerm(high) + gea::denseTerm(low) == 1073741887.0);
  const std::int32_t most = std::numeric_limits<std::int32_t>::max();
  assert(gea::denseTerm(most) - gea::denseTerm(std::int32_t{-1}) == std::int64_t{2147483648});
  assert(-gea::denseTerm(std::numeric_limits<std::int32_t>::min()) == std::int64_t{2147483648});
  static_assert(std::is_same_v<decltype(gea::denseTerm(low)), double>);
  static_assert(std::is_same_v<decltype(gea::denseTerm(std::int32_t{0})), std::int64_t>);
}

// An `i32` counter adds and multiplies in 32 bits, which wrap at 2^31.
static void narrowWindows() {
  // 32-bit terms and counter: magnitudes plus the counter's inside 2^31 - 1.
  const std::int32_t most = std::numeric_limits<std::int32_t>::max();
  assert(gea::detail::denseReaches(gea::denseBaseReach(std::int32_t{-5}, std::int32_t{5}), most - 10));
  assert(!gea::detail::denseReaches(gea::denseBaseReach(std::int32_t{-5}, std::int32_t{5}), most - 9));
  assert(!gea::detail::denseReaches(gea::denseBaseReach(most, std::int32_t{-1}), 0));
  // A 32-bit term beside a wider one is held the same way.
  assert(!gea::detail::denseReaches(gea::denseBaseReach(most, 0.0), 1));
  assert(gea::detail::denseReaches(gea::denseBaseReach(std::int64_t{most}, 0.0), 1));
  assert(gea::denseIndexWindow(201, std::int32_t{0}, gea::denseTerm(std::int32_t{3}) - gea::denseTerm(std::int32_t{3}), std::int32_t{201},
                               std::int32_t{1}, false, false, gea::denseBaseReach(std::int32_t{3}, std::int32_t{3})));
  assert(!gea::denseIndexWindow(201, std::int32_t{0}, gea::denseTerm(most) - gea::denseTerm(most), std::int32_t{201}, std::int32_t{1},
                                false, false, gea::denseBaseReach(most, most)));
  // `x[at + k]`, `x[k - off]`: a window past 2^31 is refused for a 32-bit
  // counter, which would wrap there, and kept for a 64-bit one.
  // 2^32 where `size_t` holds it; the largest `size_t` otherwise, still past 2^31.
  const std::size_t huge = sizeof(std::size_t) > 4 ? static_cast<std::size_t>(1ull << 32) : std::numeric_limits<std::size_t>::max();
  assert(gea::denseIndexWindow(huge, std::int32_t{0}, most - 8, std::int32_t{9}, std::int32_t{1}, false, false));
  assert(!gea::denseIndexWindow(huge, std::int32_t{0}, most - 7, std::int32_t{9}, std::int32_t{1}, false, false));
  assert(!gea::denseIndexWindow(huge, std::int32_t{0}, -gea::denseTerm(std::numeric_limits<std::int32_t>::min()), std::int32_t{9},
                                std::int32_t{1}, false, false));
  assert(gea::denseIndexWindow(huge, std::int64_t{0}, std::int64_t{most}, std::int64_t{9}, std::int64_t{1}, false, false));
  // `x[a + k * 9]`: a product past 2^31 - 1 wraps before a base of any width adds.
  assert(gea::denseScaledIndexWindow(201, std::int32_t{0}, 0.0, std::int32_t{22}, std::int32_t{1}, false, false, 9));
  assert(!gea::denseScaledIndexWindow(201, std::int32_t{238609294}, -2147483646.0, std::int32_t{238609297}, std::int32_t{1}, false,
                                      false, 9));
  assert(gea::denseScaledIndexWindow(201, std::int64_t{238609294}, -2147483646.0, std::int64_t{238609297}, std::int64_t{1}, false,
                                     false, 9));
  // A Number bound beside a 32-bit counter keeps the counter's rules.
  assert(gea::denseIndexWindow(huge, std::int32_t{0}, std::int32_t{most - 8}, 9.0, std::int32_t{1}, false, false));
  assert(!gea::denseIndexWindow(huge, std::int32_t{0}, std::int32_t{most - 4}, 9.0, std::int32_t{1}, false, false));
  assert(gea::denseIndexWindow(huge, std::int64_t{0}, std::int64_t{most - 4}, 9.0, std::int64_t{1}, false, false));
  assert(!gea::denseIndexWindow(huge, std::int32_t{0}, gea::denseTerm(most) + gea::denseTerm(std::int32_t{1}), 9.0, std::int32_t{1}, false,
                                false, gea::denseBaseReach(most, std::int32_t{1})));
  // The counter's last advance: `k <= 2^31 - 1` wraps and never ends, and so
  // does `k < n` with a negative base and `n` past 2^31 - 1.
  assert(!gea::denseIndexWindow(huge, std::int32_t{0}, 0, most, std::int32_t{1}, true, false));
  assert(gea::denseIndexWindow(huge, std::int32_t{0}, 0, most - 1, std::int32_t{1}, true, false));
  assert(!gea::denseIndexWindow(huge, std::int32_t{10}, -10, 2147483653.0, std::int32_t{1}, false, false));
  assert(!gea::denseScaledIndexWindow(huge, std::int32_t{0}, 0.0, 2147483647.0, std::int32_t{1}, true, false, 1));
  assert(gea::denseScaledIndexWindow(huge, std::int32_t{0}, 0.0, 2147483646.0, std::int32_t{1}, true, false, 1));
  // A base the loop sums in 32-bit wrapping arithmetic: a partial sum past
  // 2^31 - 1 is no reason to refuse, a window past 2^31 still is.
  assert(gea::denseIndexWindow(201, std::int32_t{0}, gea::denseTerm(most) - gea::denseTerm(std::int32_t{most - 46}), 9.0, std::int32_t{1},
                               false, false, gea::denseWrapped));
  assert(!gea::denseIndexWindow(huge, std::int32_t{0}, gea::denseTerm(most) - gea::denseTerm(std::int32_t{-5}), std::int32_t{9},
                                std::int32_t{1}, false, false, gea::denseWrapped));
  assert(gea::denseScaledIndexWindow(201, std::int32_t{0}, gea::denseTerm(most) - gea::denseTerm(std::int32_t{most - 46}), std::int32_t{9},
                                     std::int32_t{1}, false, false, 9, gea::denseWrapped));
  assert(!gea::denseScaledIndexWindow(201, std::int32_t{0}, gea::denseTerm(most) - gea::denseTerm(std::int32_t{most - 46}),
                                      std::int32_t{19}, std::int32_t{1}, false, false, 9, gea::denseWrapped));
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
  widenedTerms();
  narrowWindows();
  // The largest length this target can hold: 2^53 - 1, or SIZE_MAX if smaller.
  constexpr std::size_t maxLength = std::numeric_limits<std::size_t>::max() < 9007199254740991ull
                                        ? std::numeric_limits<std::size_t>::max()
                                        : static_cast<std::size_t>(9007199254740991ull);
  assert(gea::detail::typedArrayLengthIndex(static_cast<double>(maxLength)) == maxLength);
  return 0;
}
