// Loops over runs of 16-bit lanes (`ir/lane-loops.ts`), eight turns at a time.
//
// The compiler describes such a loop as a `Program`: what it loads, what it
// works out and what it stores. On the ESP32-S3 and the ESP32-S31 the whole body
// becomes one asm loop at compile time, with its values in the q registers from the first load
// to the last store. Everywhere else, and for the turns that do not fill a
// vector, the same program runs one turn at a time on `std::int32_t`. The
// compiler admits only programs whose every value is exact in 16 bits, so both
// give the same bits as the loop they stand for.
//
// On the ESP32-S31 only core 1 has the vector unit. FreeRTOS moves a task to
// core 1, for good and without a message, at its first vector instruction on
// core 0.
#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <type_traits>

#if defined(CONFIG_IDF_TARGET_ESP32S3) && defined(__XTENSA__)
#define GEA_LANES_PIE 1
#elif defined(CONFIG_IDF_TARGET_ESP32S31) && defined(__riscv)
#define GEA_LANES_PIE 2
#else
#define GEA_LANES_PIE 0
#endif

// Clang vectorizes the plain loop itself, so elsewhere that loop is the better
// one, and `run` declines. The tests want the scalar program all the same.
#ifndef GEA_LANES
#define GEA_LANES GEA_LANES_PIE
#endif

// Loops over a program are gone after compiling: every one of its numbers is a
// constant, once such a loop is unrolled.
#if defined(__GNUC__) && !defined(__clang__)
#define GEA_LANES_UNROLL _Pragma("GCC unroll 64")
#else
#define GEA_LANES_UNROLL
#endif

namespace gea::lanes {

enum class Element : std::uint8_t { i16, u16, u8, i8 };

enum class Op : std::uint8_t {
  load,      // element `value` of the loop's streams
  splat,     // the invariant `value`
  constant,  // the number `value`
  add,
  sub,
  min,
  max,
  bitAnd,
  bitOr,
  bitXor,
  product,  // (a * b) >> value
  sum,      // saturated (`count` terms from `a` on) >> value
  greater,  // all ones where a > b
  equal,
  select,  // a ? b : c
  gather,  // table `value` at a, which is never above c
  first,   // of the two elements a turn has in stream `value`
  second,  // the other one, of the `first` at a
  store,   // a into stream `value`
  both,    // a and b into the two elements of stream `value`
  scatter  // b and c added to the two elements of the pair a names in a table: tableOf, mostOf
};

struct Node {
  Op op{};
  std::int16_t a = -1;
  std::int16_t b = -1;
  std::int16_t c = -1;
  std::int32_t value = 0;
};

// node[a] * node[b], or node[a] * weight where b is negative.
struct Term {
  std::int16_t a = -1;
  std::int16_t b = -1;
  std::int32_t weight = 1;
};

// What one load or one store walks along: each has its own, even in the same
// array. It starts `lead` elements after window `base`, so how far apart two of
// one base are is known here. A turn moves it on by `stride` elements, one or
// two. Where `every` is above one, each group of eight turns starts that many
// groups after the one before it, and others fill the room between.
struct Stream {
  Element element{};
  bool written = false;
  std::int32_t lead = 0;
  std::int32_t stride = 1;
  std::int32_t every = 1;
  std::int32_t base = 0;
};

template <std::size_t Nodes, std::size_t Terms, std::size_t Streams, std::size_t Scalars, std::size_t Tables, std::size_t Bases>
struct Program {
  Node nodes[Nodes]{};
  Term terms[Terms + 1]{};
  Stream streams[Streams]{};
  Element tables[Tables + 1]{};
  static constexpr int nodeCount = static_cast<int>(Nodes);
  static constexpr int termCount = static_cast<int>(Terms);
  static constexpr int streamCount = static_cast<int>(Streams);
  static constexpr int scalarCount = static_cast<int>(Scalars);
  static constexpr int tableCount = static_cast<int>(Tables);
  static constexpr int baseCount = static_cast<int>(Bases);
};

struct Window {
  void *data;
  std::ptrdiff_t size;
  std::ptrdiff_t offset;
};

struct Table {
  const void *data;
  std::ptrdiff_t size;
};

// No array has an element here, and no lane holds it as a value.
inline constexpr std::ptrdiff_t kNowhere = -0x40000000;

// Up to seven numbers added up in the width of a pointer, or `kNowhere` when
// one of them is so large that the sum might not fit. One test answers for all.
struct Sum {
  std::ptrdiff_t at;
  std::uint32_t wide;
  int terms;

  [[gnu::always_inline]] constexpr explicit Sum(std::int64_t constant) : at(static_cast<std::ptrdiff_t>(constant)), wide(widthOf(constant)), terms(1) {}

  template <typename Number>
  [[gnu::always_inline]] constexpr Sum plus(Number x) const {
    Sum next = *this;
    next.at = static_cast<std::ptrdiff_t>(static_cast<std::uintptr_t>(at) + lowOf(x));
    next.wide |= widthOf(x);
    ++next.terms;
    return next;
  }
  template <typename Number>
  [[gnu::always_inline]] constexpr Sum minus(Number x) const {
    Sum next = *this;
    next.at = static_cast<std::ptrdiff_t>(static_cast<std::uintptr_t>(at) - lowOf(x));
    next.wide |= widthOf(x);
    ++next.terms;
    return next;
  }
  [[gnu::always_inline]] constexpr std::ptrdiff_t value() const { return terms > 7 || (wide >> 29) != 0 ? kNowhere : at; }
  // Only these bits of the sum, which are right however large it is.
  [[gnu::always_inline]] constexpr std::ptrdiff_t low(std::int32_t mask) const { return static_cast<std::int32_t>(static_cast<std::uint32_t>(at)) & mask; }

 private:
  template <typename Number>
  static constexpr bool fitsSigned32 = std::is_integral_v<Number> && (sizeof(Number) < 4 || (sizeof(Number) == 4 && std::is_signed_v<Number>));
  template <typename Number>
  [[gnu::always_inline]] static constexpr std::uintptr_t lowOf(Number x) {
    if constexpr (fitsSigned32<Number>) return static_cast<std::uintptr_t>(static_cast<std::intptr_t>(x));
    else return static_cast<std::uintptr_t>(static_cast<std::int64_t>(x));
  }
  // Bits from the 29th on are set unless x lies within 2^28 of zero.
  template <typename Number>
  [[gnu::always_inline]] static constexpr std::uint32_t widthOf(Number x) {
    if constexpr (fitsSigned32<Number>) return static_cast<std::uint32_t>(static_cast<std::int32_t>(x)) + 0x10000000u;
    else {
      const auto whole = static_cast<std::int64_t>(x);
      return whole >= -0x10000000 && whole < 0x10000000 ? 0u : 0x20000000u;
    }
  }
};

// What a typed array holds. One that is empty or detached has no data to name.
template <typename Array>
[[gnu::always_inline]] inline Window windowOf(Array &array, std::ptrdiff_t offset) {
  const auto size = static_cast<std::ptrdiff_t>(array.size());
  return {size == 0 ? nullptr : static_cast<void *>(array.attachedData()), size, offset};
}

// The table from `base` on, or an empty one where that is outside the array.
template <typename Array>
[[gnu::always_inline]] inline Table tableOf(Array &array, std::ptrdiff_t base) {
  const auto size = static_cast<std::ptrdiff_t>(array.size());
  if (base < 0 || base >= size) return {nullptr, 0};
  return {static_cast<const void *>(array.attachedData() + base), size - base};
}

[[gnu::always_inline]] constexpr int bytesOf(Element element) { return element == Element::i16 || element == Element::u16 ? 2 : 1; }
// What a turn moves a stream on by, and what a group does.
[[gnu::always_inline]] constexpr int stepOf(const Stream &stream) { return bytesOf(stream.element) * stream.stride; }
[[gnu::always_inline]] constexpr int groupOf(const Stream &stream) { return 8 * stepOf(stream) * stream.every; }
// The turn's place along the stream.
[[gnu::always_inline]] constexpr std::ptrdiff_t placeOf(const Stream &stream, std::ptrdiff_t i) { return stream.every == 1 ? i : i + (i & -8) * (stream.every - 1); }
// From the first element to the last one, in bytes.
[[gnu::always_inline]] constexpr std::ptrdiff_t spanOf(const Stream &stream, std::ptrdiff_t count) { return (placeOf(stream, count - 1) + 1) * stepOf(stream); }
template <auto P>
constexpr bool jumps() {
  for (int s = 0; s < P.streamCount; ++s)
    if (P.streams[s].every != 1) return true;
  return false;
}
// A scatter's table, and the highest pair any lane names in it.
constexpr int tableOf(const Node &node) { return node.value & 15; }
constexpr std::ptrdiff_t mostOf(const Node &node) { return node.value >> 4; }
// One bit for each table that is added to.
template <auto P>
consteval std::uint32_t scattered() {
  std::uint32_t all = 0;
  for (int n = 0; n < P.nodeCount; ++n)
    if (P.nodes[n].op == Op::scatter) all |= 1u << tableOf(P.nodes[n]);
  return all;
}
// The sums a loop leaves in tables, in the order of its statements. Four in a
// row that one lane counts, each in a table of its own, are the corners around
// a cell: those are added in one go, `four` says from which one on.
template <auto P>
struct Sums {
  int count = 0;
  int of[P.nodeCount]{};
  bool four[P.nodeCount]{};
};

template <auto P>
consteval Sums<P> sumsOf() {
  Sums<P> out{};
  for (int n = 0; n < P.nodeCount; ++n)
    if (P.nodes[n].op == Op::scatter) out.of[out.count++] = n;
  for (int j = 0; j + 3 < out.count; ++j) {
    bool corners = true;
    for (int i = 1; i < 4; ++i) {
      corners = corners && P.nodes[out.of[j + i]].a == P.nodes[out.of[j]].a;
      for (int k = 0; k < i; ++k) corners = corners && tableOf(P.nodes[out.of[j + i]]) != tableOf(P.nodes[out.of[j + k]]);
    }
    if (!corners) continue;
    out.four[j] = true;
    j += 3;
  }
  return out;
}
constexpr bool isLoad(Op op) { return op == Op::load || op == Op::first; }
constexpr bool isStore(Op op) { return op == Op::store || op == Op::both; }

namespace detail {

inline std::int32_t read(Element element, const void *from, std::ptrdiff_t at) {
  switch (element) {
    case Element::i16: return static_cast<const std::int16_t *>(from)[at];
    case Element::u16: return static_cast<const std::uint16_t *>(from)[at];
    case Element::u8: return static_cast<const std::uint8_t *>(from)[at];
    default: return static_cast<const std::int8_t *>(from)[at];
  }
}

constexpr std::int32_t saturate(std::int64_t value) {
  return value > 32767 ? 32767 : value < -32768 ? -32768 : static_cast<std::int32_t>(value);
}

// GCC 15 fails on a fold over the terms inside a lambda, hence the recursion.
template <auto P, int K, int End>
[[gnu::always_inline]] inline std::int64_t terms(const std::int32_t *v) {
  if constexpr (K == End) return 0;
  else {
    constexpr Term term = P.terms[K];
    std::int32_t by = term.weight;
    if constexpr (term.b >= 0) by = v[term.b];
    return static_cast<std::int64_t>(v[term.a]) * by + terms<P, K + 1, End>(v);
  }
}

template <auto P, int N>
[[gnu::always_inline]] inline void turn(std::int32_t *v, void *const *streams, const std::int32_t *scalars, const Table *tables,
                                        std::ptrdiff_t i) {
  constexpr Node node = P.nodes[N];
  if constexpr (node.op == Op::load) v[N] = read(P.streams[node.value].element, streams[node.value], placeOf(P.streams[node.value], i));
  else if constexpr (node.op == Op::first) v[N] = read(P.streams[node.value].element, streams[node.value], i * 2);
  else if constexpr (node.op == Op::second) v[N] = read(P.streams[P.nodes[node.a].value].element, streams[P.nodes[node.a].value], i * 2 + 1);
  else if constexpr (node.op == Op::splat) v[N] = scalars[node.value];
  else if constexpr (node.op == Op::constant) v[N] = node.value;
  else if constexpr (node.op == Op::add) v[N] = saturate(v[node.a] + v[node.b]);
  else if constexpr (node.op == Op::sub) v[N] = saturate(v[node.a] - v[node.b]);
  else if constexpr (node.op == Op::min) v[N] = v[node.a] < v[node.b] ? v[node.a] : v[node.b];
  else if constexpr (node.op == Op::max) v[N] = v[node.a] > v[node.b] ? v[node.a] : v[node.b];
  else if constexpr (node.op == Op::bitAnd) v[N] = v[node.a] & v[node.b];
  else if constexpr (node.op == Op::bitOr) v[N] = v[node.a] | v[node.b];
  else if constexpr (node.op == Op::bitXor) v[N] = v[node.a] ^ v[node.b];
  else if constexpr (node.op == Op::product) v[N] = (v[node.a] * v[node.b]) >> node.value;
  else if constexpr (node.op == Op::greater) v[N] = v[node.a] > v[node.b] ? -1 : 0;
  else if constexpr (node.op == Op::equal) v[N] = v[node.a] == v[node.b] ? -1 : 0;
  else if constexpr (node.op == Op::select) v[N] = v[node.a] ? v[node.b] : v[node.c];
  else if constexpr (node.op == Op::gather) v[N] = read(P.tables[node.value], tables[node.value].data, v[node.a]);
  else if constexpr (node.op == Op::sum) {
    v[N] = saturate(terms<P, node.a, node.a + node.b>(v) >> node.value);
  } else if constexpr (node.op == Op::store) {
    if constexpr (bytesOf(P.streams[node.value].element) == 2)
      static_cast<std::int16_t *>(streams[node.value])[placeOf(P.streams[node.value], i)] = static_cast<std::int16_t>(v[node.a]);
    else static_cast<std::uint8_t *>(streams[node.value])[placeOf(P.streams[node.value], i)] = static_cast<std::uint8_t>(v[node.a]);
  } else if constexpr (node.op == Op::both) {
    static_cast<std::int16_t *>(streams[node.value])[i * 2] = static_cast<std::int16_t>(v[node.a]);
    static_cast<std::int16_t *>(streams[node.value])[i * 2 + 1] = static_cast<std::int16_t>(v[node.b]);
  } else if constexpr (node.op == Op::scatter) {
    auto *const pair = static_cast<std::int16_t *>(const_cast<void *>(tables[tableOf(node)].data)) + v[node.a] * 2;
    if constexpr (node.b >= 0) pair[0] = static_cast<std::int16_t>(saturate(pair[0] + v[node.b]));
    if constexpr (node.c >= 0) pair[1] = static_cast<std::int16_t>(saturate(pair[1] + v[node.c]));
  }
}

template <auto P, int N>
[[gnu::always_inline]] inline void body(std::int32_t *v, void *const *streams, const std::int32_t *scalars, const Table *tables,
                                        std::ptrdiff_t i) {
  if constexpr (N < P.nodeCount) {
    turn<P, N>(v, streams, scalars, tables, i);
    body<P, N + 1>(v, streams, scalars, tables, i);
  }
}

template <auto P>
inline void turns(void *const *streams, const std::int32_t *scalars, const Table *tables, std::ptrdiff_t from, std::ptrdiff_t to) {
  for (std::ptrdiff_t i = from; i < to; ++i) {
    std::int32_t v[P.nodeCount];
    body<P, 0>(v, streams, scalars, tables, i);
  }
}

// Whether eight turns at once would see what eight turns one after another do.
// A group loads what comes before a store first and what follows it after, so
// only a stream that starts within a group of the store can tell. The answer
// for two streams, `distance` bytes from the store to the other one.
[[gnu::always_inline]] constexpr bool apart(const Stream &store, const Stream &other, bool before, bool after, std::intptr_t distance, std::ptrdiff_t count) {
  const std::intptr_t size = stepOf(store);
  const std::intptr_t width = stepOf(other);
  const std::intptr_t step = groupOf(store);
  if (store.every == 1 && other.every == 1 && width == size) {
    // Behind a store by less than a group, ahead of it, or either.
    const std::intptr_t least = after ? 1 : 1 - 8 * size;
    const std::intptr_t most = before || after ? least + 8 * size - 1 : least + 16 * size - 1;
    return distance == 0 || distance < least || distance >= most;
  }
  if (width == size && groupOf(other) == step) {
    if (distance == 0) return true;
    // Both take the same steps: do their groups lie side by side?
    const std::intptr_t between = ((distance % step) + step) % step;
    if (between >= 8 * size && between <= step - 8 * size) return true;
  }
  return distance >= spanOf(store, count) || -distance >= spanOf(other, count);
}

// Which node a stream belongs to: that is where it comes in the order of a turn.
template <auto P>
consteval int nodeOf(int s) {
  for (int n = 0; n < P.nodeCount; ++n)
    if ((isLoad(P.nodes[n].op) || isStore(P.nodes[n].op)) && P.nodes[n].value == s) return n;
  return -1;
}

template <auto P, int Store, int Other>
[[gnu::always_inline]] inline bool apartFrom(void *const *streams, std::ptrdiff_t count) {
  constexpr Stream store = P.streams[Store];
  constexpr Stream other = P.streams[Other];
  constexpr bool before = !other.written && nodeOf<P>(Other) < nodeOf<P>(Store);
  constexpr bool after = !other.written && nodeOf<P>(Other) > nodeOf<P>(Store);
  if constexpr (store.base == other.base && store.element == other.element) {
    constexpr std::intptr_t between = static_cast<std::intptr_t>(other.lead - store.lead) * bytesOf(store.element);
    // The common case, settled here for any number of turns.
    if constexpr (apart(store, other, before, after, between, 1 << 20)) return true;
    else return apart(store, other, before, after, between, count);
  } else
    return apart(store, other, before, after, reinterpret_cast<std::intptr_t>(streams[Other]) - reinterpret_cast<std::intptr_t>(streams[Store]),
                 count);
}

// A store and another stream, for all of them that are on bases A and B.
template <auto P>
struct Pairs {
  int count = 0;
  int store[P.streamCount * P.streamCount]{};
  int other[P.streamCount * P.streamCount]{};
};

template <auto P, int A, int B>
consteval Pairs<P> pairsOf() {
  Pairs<P> out{};
  for (int s = 0; s < P.streamCount; ++s)
    for (int t = 0; t < P.streamCount; ++t) {
      const Stream &one = P.streams[s];
      const Stream &other = P.streams[t];
      // Two stores need looking at once.
      if (s == t || !one.written || (other.written && t < s)) continue;
      if (!((one.base == A && other.base == B) || (one.base == B && other.base == A))) continue;
      out.store[out.count] = s;
      out.other[out.count++] = t;
    }
  return out;
}

template <auto P, int A, int B, int K = 0>
[[gnu::always_inline]] inline bool pairsApart(void *const *streams, std::ptrdiff_t count) {
  if constexpr (K == pairsOf<P, A, B>().count) return true;
  else
    return apartFrom<P, pairsOf<P, A, B>().store[K], pairsOf<P, A, B>().other[K]>(streams, count) && pairsApart<P, A, B, K + 1>(streams, count);
}

// Of the streams that go along together, only the first can start before the
// array and only the last can end after it: one bit for each such stream.
template <auto P>
consteval std::uint32_t outermost(bool last) {
  std::uint32_t all = 0;
  for (int s = 0; s < P.streamCount; ++s) {
    bool is = true;
    for (int t = 0; t < P.streamCount; ++t) {
      const Stream &one = P.streams[s];
      const Stream &other = P.streams[t];
      if (t == s || other.base != one.base || other.stride != one.stride || other.every != one.every) continue;
      if (other.lead == one.lead ? t < s : (other.lead > one.lead) == last) is = false;
    }
    if (is) all |= 1u << s;
  }
  return all;
}

// Everything a loop touches from one base lies between these.
template <auto P, int Base, int S = 0>
[[gnu::always_inline]] inline std::uintptr_t lowOf(void *const *streams) {
  if constexpr (S == P.streamCount) return ~std::uintptr_t{0};
  else if constexpr (P.streams[S].base != Base || !(outermost<P>(false) >> S & 1u)) return lowOf<P, Base, S + 1>(streams);
  else {
    const auto at = reinterpret_cast<std::uintptr_t>(streams[S]);
    const auto rest = lowOf<P, Base, S + 1>(streams);
    return at < rest ? at : rest;
  }
}

template <auto P, int Base, int S = 0>
[[gnu::always_inline]] inline std::uintptr_t highOf(void *const *streams, std::ptrdiff_t count) {
  if constexpr (S == P.streamCount) return 0;
  else if constexpr (P.streams[S].base != Base || !(outermost<P>(true) >> S & 1u)) return highOf<P, Base, S + 1>(streams, count);
  else {
    const auto at = reinterpret_cast<std::uintptr_t>(streams[S]) + static_cast<std::uintptr_t>(spanOf(P.streams[S], count));
    const auto rest = highOf<P, Base, S + 1>(streams, count);
    return at > rest ? at : rest;
  }
}

template <auto P, int A = 0, int B = 0>
[[gnu::always_inline]] inline bool independent(void *const *streams, std::ptrdiff_t count) {
  if constexpr (A == P.baseCount) return true;
  else if constexpr (B == P.baseCount) return independent<P, A + 1, A + 1>(streams, count);
  else if constexpr (pairsOf<P, A, B>().count == 0) return independent<P, A, B + 1>(streams, count);
  else {
    // Bases that keep clear of each other altogether need no closer look.
    const bool clear =
        A != B && (highOf<P, A>(streams, count) <= lowOf<P, B>(streams) || highOf<P, B>(streams, count) <= lowOf<P, A>(streams));
    return (clear || pairsApart<P, A, B>(streams, count)) && independent<P, A, B + 1>(streams, count);
  }
}

// Where each stream starts, unless one would leave its array. Those of one base
// that take the same steps stay as far apart as they are.
template <auto P>
consteval int alongside(int s) {
  for (int t = 0; t < s; ++t) {
    const Stream &one = P.streams[s];
    const Stream &other = P.streams[t];
    if (other.base == one.base && other.stride == one.stride && other.every == one.every && other.element == one.element) return t;
  }
  return -1;
}

template <auto P, int S = 0>
[[gnu::always_inline]] inline bool placed(const Window *windows, std::ptrdiff_t begin, std::ptrdiff_t count, void **streams) {
  if constexpr (S == P.streamCount) return true;
  else {
    constexpr Stream stream = P.streams[S];
    constexpr int bytes = bytesOf(stream.element);
    constexpr int known = alongside<P>(S);
    const Window &window = windows[stream.base];
    // Wherever an offset is this large, the array ends before it.
    if constexpr (known < 0)
      if (static_cast<std::uintptr_t>(window.offset + 0x10000000) > 0x20000000u) return false;
    const auto from = window.offset + placeOf(stream, begin) * stream.stride;
    if constexpr (outermost<P>(false) >> S & 1u)
      if (from + stream.lead < 0) return false;
    if constexpr (outermost<P>(true) >> S & 1u)
      if (from + stream.lead + spanOf(stream, count) / bytes > window.size) return false;
    if constexpr (known < 0) streams[S] = static_cast<char *>(window.data) + (from + stream.lead) * bytes;
    else streams[S] = static_cast<char *>(streams[known]) + (stream.lead - P.streams[known < 0 ? 0 : known].lead) * bytes;
    return placed<P, S + 1>(windows, begin, count, streams);
  }
}

// Gathers read whole tables, which a store may not touch.
template <auto P, int S = 0, int T = 0>
[[gnu::always_inline]] inline bool untouched(void *const *streams, const Table *tables, std::ptrdiff_t count) {
  if constexpr (S == P.streamCount) return true;
  else if constexpr (!P.streams[S].written || T == P.tableCount) return untouched<P, S + 1, 0>(streams, tables, count);
  else {
    constexpr Stream stream = P.streams[S];
    const auto at = reinterpret_cast<std::uintptr_t>(streams[S]);
    const auto from = reinterpret_cast<std::uintptr_t>(tables[T].data);
    if (at < from + static_cast<std::uintptr_t>(tables[T].size) * bytesOf(P.tables[T]) &&
        from < at + static_cast<std::uintptr_t>(spanOf(stream, count)))
      return false;
    return untouched<P, S, T + 1>(streams, tables, count);
  }
}

// A table that is added to shares no memory with a stream or a table that is
// looked up: eight turns load and look up before any of them adds.
template <auto P, int T = 0, int S = 0>
[[gnu::always_inline]] inline bool alone(void *const *streams, const Table *tables, std::ptrdiff_t count) {
  if constexpr (T == P.tableCount) return true;
  else if constexpr (!(scattered<P>() >> T & 1u) || S == P.streamCount + P.tableCount) return alone<P, T + 1, 0>(streams, tables, count);
  // Two that are added to may be one array: those sums come in the order of the turns.
  else if constexpr (S >= P.streamCount && (scattered<P>() >> (S >= P.streamCount ? S - P.streamCount : 0) & 1u)) return alone<P, T, S + 1>(streams, tables, count);
  else {
    const auto from = reinterpret_cast<std::uintptr_t>(tables[T].data);
    const auto to = from + static_cast<std::uintptr_t>(tables[T].size) * bytesOf(P.tables[T]);
    std::uintptr_t at = 0;
    std::uintptr_t end = 0;
    if constexpr (S < P.streamCount) {
      at = reinterpret_cast<std::uintptr_t>(streams[S]);
      end = at + static_cast<std::uintptr_t>(spanOf(P.streams[S], count));
    } else {
      at = reinterpret_cast<std::uintptr_t>(tables[S - P.streamCount].data);
      end = at + static_cast<std::uintptr_t>(tables[S - P.streamCount].size) * bytesOf(P.tables[S - P.streamCount]);
    }
    if (at < to && from < end) return false;
    return alone<P, T, S + 1>(streams, tables, count);
  }
}

// Corners that are added in one go are four different words.
template <auto P, int J = 0, int I = 1, int K = 0>
[[gnu::always_inline]] inline bool spread(const Table *tables) {
  if constexpr (J >= sumsOf<P>().count) return true;
  else if constexpr (!sumsOf<P>().four[J] || I == 4) return spread<P, J + 1, 1, 0>(tables);
  else if constexpr (K == I) return spread<P, J, I + 1, 0>(tables);
  else
    return tables[tableOf(P.nodes[sumsOf<P>().of[J + I]])].data != tables[tableOf(P.nodes[sumsOf<P>().of[J + K]])].data &&
           spread<P, J, I, K + 1>(tables);
}

// The vector unit adds to a table a word at a time, so its pairs are words.
template <auto P, int T = 0>
[[gnu::always_inline]] inline bool square(const Table *tables) {
  if constexpr (T == P.tableCount) return spread<P>(tables);
  else if constexpr (!(scattered<P>() >> T & 1u)) return square<P, T + 1>(tables);
  else return (reinterpret_cast<std::uintptr_t>(tables[T].data) & 3u) == 0 && square<P, T + 1>(tables);
}

// The streams that are on the vector unit's boundary whenever S is, one bit for
// each load and the highest bit for a store; none where an earlier one answers.
template <auto P>
consteval std::uint32_t slantedWith(int s) {
  std::uint32_t all = 0;
  for (int t = 0; t < P.streamCount; ++t) {
    const Stream &one = P.streams[s];
    const Stream &other = P.streams[t];
    if (other.base != one.base || other.stride != one.stride || other.element != one.element || (other.lead - one.lead) % 8 != 0) continue;
    if (t < s) return 0;
    all |= 1u << (other.written ? 31 : t);
  }
  return all;
}

// The loads that are off the boundary where the group at `head` begins.
template <auto P, int S = 0>
[[gnu::always_inline]] inline std::uint32_t slanted(void *const *streams, std::ptrdiff_t head) {
  if constexpr (S == P.streamCount) return 0;
  else if constexpr (slantedWith<P>(S) == 0) return slanted<P, S + 1>(streams, head);
  else {
    constexpr Stream stream = P.streams[S];
    const auto at = reinterpret_cast<std::uintptr_t>(streams[S]) + static_cast<std::uintptr_t>(head * stepOf(stream));
    const bool off = (at & (8u * static_cast<unsigned>(bytesOf(stream.element)) - 1u)) != 0;
    return (off ? slantedWith<P>(S) : 0u) | slanted<P, S + 1>(streams, head);
  }
}

// How far a loop may start from zero, and how many turns it may take: far more
// than any array has elements, few enough that no place along a stream overflows.
template <auto P>
consteval std::ptrdiff_t reachOf() {
  int most = 1;
  for (int s = 0; s < P.streamCount; ++s) most = P.streams[s].stride * P.streams[s].every > most ? P.streams[s].stride * P.streams[s].every : most;
  return 0x8000000 / most;
}

template <auto P>
[[gnu::always_inline]] inline bool within(std::ptrdiff_t begin, std::ptrdiff_t count) {
  constexpr std::ptrdiff_t reach = reachOf<P>();
  return static_cast<std::uintptr_t>(count) - 1u < static_cast<std::uintptr_t>(reach) &&
         static_cast<std::uintptr_t>(begin + reach) <= static_cast<std::uintptr_t>(2 * reach);
}

// Whether every invariant fits a lane and every table reaches as far as it is read.
template <auto P>
[[gnu::always_inline]] inline bool fits(const std::ptrdiff_t *invariants, const Table *tables) {
  GEA_LANES_UNROLL
  for (int k = 0; k < P.scalarCount; ++k)
    if (invariants[k] != static_cast<std::int16_t>(invariants[k])) return false;
  GEA_LANES_UNROLL
  for (int n = 0; n < P.nodeCount; ++n)
    if (P.nodes[n].op == Op::gather && P.nodes[n].c >= tables[P.nodes[n].value].size) return false;
  GEA_LANES_UNROLL
  for (int n = 0; n < P.nodeCount; ++n)
    if (P.nodes[n].op == Op::scatter && mostOf(P.nodes[n]) * 2 + 1 >= tables[tableOf(P.nodes[n])].size) return false;
  return true;
}

}  // namespace detail

#if GEA_LANES_PIE

namespace pie {

// The instructions a body is made of. Up to `vmin` each also exists joined with
// an aligned load or store of another register.
enum class Is : std::uint8_t {
  vadds,
  vsubs,
  vmul,
  vmax,
  vmin,
  mulas,   // qacc += a * b
  smulas,  // qacc += a * lane `imm` of b
  andq,
  orq,
  xorq,
  notq,
  gt,
  eq,
  zeroq,
  zeroacc,
  srcmb,  // d = qacc >> ar p, or >> a3 where that is none
  shift,  // a3 = imm
  ssai,
  vld,    // aligned, on by imm
  vst,
  usar,   // the first of an unaligned load
  next,   // the second, without moving on
  src,    // both joined into d
  half,   // eight bytes, on by imm
  sthalf,
  back,   // ar p += imm
  zip8,
  unzip8,
  zip16,
  unzip16,
  zip32,
  bcast,  // d = the halfword at ar p, on by imm
  ldq,    // d = the 16 bytes at frame offset imm
  stq,
  pick,   // gathers lane `imm` of the scratch run from the table at ar p, and the
          // next lane as well where ar b is free to hold it
  word,   // lane `imm` >> 3 of d, two elements wide = the word that lane `imm` & 7
          // of a counts from ar p
  put,    // and that lane of a to the word that lane `imm` & 7 of b counts
  none
};

struct Ins {
  Is is = Is::none;
  std::int8_t d = -1;
  std::int8_t a = -1;
  std::int8_t b = -1;
  std::int8_t p = -1;
  std::int16_t imm = 0;
  // A load or store joined to an instruction above.
  std::int8_t with = -1;
  std::int8_t at = -1;
  bool stores = false;
  Element element{};
};

// The RISC-V cores have the same vectors under other names.
inline constexpr bool kRiscv = GEA_LANES_PIE == 2;

inline constexpr int kMaxIns = 240;
inline constexpr int kPointers = 11;
// Pointer registers that vectors are loaded through: on RISC-V only eight can,
// one of them for the pointers beyond the other seven to pass through.
inline constexpr int kNear = kRiscv ? 7 : kPointers;
inline constexpr int kPool = 40;
inline constexpr int kAside = 20;

// Where the asm finds its inputs.
template <int Aside>
struct alignas(16) Frame {
  std::int16_t weights[8];
  std::int16_t scratch[8];
  // Values that had to make room for others.
  std::int16_t aside[Aside + 1][8];
  // Values that are the same in every lane, in the order the body takes them.
  std::int16_t pool[kPool];
  const void *at[kPointers];
};

struct Body {
  Ins ins[kMaxIns]{};
  int count = 0;
  // Fills registers that stay the same: runs once.
  int before = 0;
  bool ok = true;
  // Pointer registers: the streams, the tables, then what is left of them for
  // the pool and for shift counts.
  int pointers = 0;
  int poolAt = -1;
  int pool = 0;
  std::int32_t poolValue[kPool]{};
  bool poolScalar[kPool]{};
  // One for a table that starts in the middle of a word, `poolValue` says which.
  bool poolOdd[kPool]{};
  int shifts = 0;
  std::int32_t shift[kPointers]{};
  std::int8_t shiftAt[kPointers]{};
  // One that is free for anything within a turn.
  int spare = -1;
  int weights = 0;
  std::int32_t weight[8]{};
  bool weightScalar[8]{};
  // How many values are aside at once.
  int asides = 0;

  constexpr void add(Ins next) {
    if (count == kMaxIns) {
      ok = false;
      return;
    }
    ins[count++] = next;
  }
};

template <auto P>
struct Builder {
  static constexpr int N = P.nodeCount;
  Body body{};
  std::uint32_t unaligned = 0;
  int kept = 0;
  int reg[N]{};
  int last[N]{};
  bool forever[N]{};
  bool used[8]{};
  int turn = 0;
  int weightsIn = -1;
  // The pointer register of each stream, and how far an access moves it. Stores
  // that fill the room between each other's groups share one.
  int pointer[P.streamCount]{};
  int by[P.streamCount]{};
  int tablesAt = 0;
  // Whether values may be put aside in memory, which of them are, the node being
  // built and the registers it holds.
  bool spills = false;
  int slot[N]{};
  bool slots[kAside]{};
  int now = 0;
  std::uint32_t held = 0;

  // Goes round, so that a load rarely wants the register the instruction before
  // it still reads: then the two can be one.
  constexpr int take() {
    for (int k = 0; k < 8; ++k) {
      const int q = (turn + k) & 7;
      if (used[q]) continue;
      used[q] = true;
      turn = q + 1;
      held |= 1u << q;
      return q;
    }
    const int q = spills ? clear() : -1;
    if (q < 0) {
      body.ok = false;
      return 0;
    }
    held |= 1u << q;
    return q;
  }

  constexpr void point() {
    for (int s = 0; s < P.streamCount; ++s) {
      const Stream &stream = P.streams[s];
      by[s] = groupOf(stream) / stream.stride;
      int first = -1;
      int last = -1;
      for (int t = 0; t < s; ++t) {
        const Stream &other = P.streams[t];
        const int distance = stream.lead - other.lead;
        if (!stream.written || !other.written || stream.every == 1 || other.every != stream.every || other.base != stream.base ||
            other.element != stream.element || distance % 8 != 0 || distance >= 8 * stream.every || -distance >= 8 * stream.every)
          continue;
        if (first < 0) first = t;
        if (pointer[t] == pointer[first]) last = t;
      }
      if (first < 0) {
        pointer[s] = body.pointers++;
        continue;
      }
      // From the one before to this one, and from this one to the first again.
      pointer[s] = pointer[first];
      by[last] = (stream.lead - P.streams[last].lead) * bytesOf(stream.element);
      by[s] = groupOf(stream) - (stream.lead - P.streams[first].lead) * bytesOf(stream.element);
    }
  }

  constexpr bool uses(const Node &node, int n) const {
    if (isLoad(node.op) || node.op == Op::second || node.op == Op::constant || node.op == Op::splat) return false;
    if (node.op != Op::sum)
      return node.a == n || (node.op != Op::store && node.op != Op::gather && node.b == n) ||
             ((node.op == Op::select || node.op == Op::scatter) && node.c == n);
    for (int k = node.a; k < node.a + node.b; ++k)
      if (P.terms[k].a == n || P.terms[k].b == n) return true;
    return false;
  }

  // Empties the register whose value is wanted last. One that never changes is
  // read from the pool again, any other goes to memory and comes back.
  constexpr int clear() {
    int best = -1;
    int distance = -1;
    for (int n = 0; n < N; ++n) {
      if (reg[n] < 0 || forever[n] || (held >> reg[n] & 1u)) continue;
      int next = now;
      while (next < N && !uses(P.nodes[next], n)) ++next;
      const int far = (next - now) * (isWeight(n) || slot[n] >= 0 ? 2 : 1);
      if (far <= distance) continue;
      distance = far;
      best = n;
    }
    if (best < 0) return -1;
    const int q = reg[best];
    if (!isWeight(best) && slot[best] < 0) {
      int free = 0;
      while (free < kAside && slots[free]) ++free;
      if (free == kAside) return -1;
      slots[free] = true;
      if (free >= body.asides) body.asides = free + 1;
      slot[best] = free;
      body.add({.is = Is::stq, .a = static_cast<std::int8_t>(q), .imm = asideAt(free)});
    }
    reg[best] = -1;
    return q;
  }

  static constexpr std::int16_t asideAt(int k) { return static_cast<std::int16_t>(offsetof(Frame<0>, aside) + 16 * static_cast<std::size_t>(k)); }

  constexpr void forget(int n) {
    if (slot[n] >= 0) slots[slot[n]] = false;
    slot[n] = -1;
  }

  constexpr bool isWeight(int n) const { return P.nodes[n].op == Op::constant || P.nodes[n].op == Op::splat; }

  constexpr int weightLane(std::int32_t value, bool scalar) {
    for (int k = 0; k < body.weights; ++k)
      if (body.weight[k] == value && body.weightScalar[k] == scalar) return k;
    if (body.weights == 8) return -1;
    body.weight[body.weights] = value;
    body.weightScalar[body.weights] = scalar;
    return body.weights++;
  }

  constexpr int weightOf(const Term &term) {
    return term.b < 0 ? weightLane(term.weight, false) : weightLane(P.nodes[term.b].value, P.nodes[term.b].op == Op::splat);
  }

  // The register that holds a shift count for the whole loop, or none where they
  // have run out: then each turn sets it.
  constexpr int shiftIn(std::int32_t value) {
    for (int k = 0; k < body.shifts; ++k)
      if (body.shift[k] == value) return body.shiftAt[k];
    if (body.pointers >= kNear) return -1;
    body.shift[body.shifts] = value;
    body.shiftAt[body.shifts] = static_cast<std::int8_t>(body.pointers++);
    return body.shiftAt[body.shifts++];
  }

  // The uses of a node by the ones after it. A constant that is only ever a
  // factor of a sum sits in a lane of the weights instead.
  constexpr void uses() {
    for (int n = 0; n < N; ++n) last[n] = -1;
    for (int n = 0; n < N; ++n) {
      const Node &node = P.nodes[n];
      // Sums left in tables are all emitted where the last of them stands.
      const int user = node.op == Op::scatter ? lastScatter() : n;
      const auto touch = [&](int a) {
        if (a >= 0 && last[a] < user) last[a] = user;
      };
      if (node.op == Op::sum) {
        for (int k = node.a; k < node.a + node.b; ++k) {
          const Term &term = P.terms[k];
          touch(term.a);
          if (term.b >= 0 && !isWeight(term.b)) touch(term.b);
        }
        continue;
      }
      if (isLoad(node.op) || node.op == Op::second || isWeight(n)) continue;
      touch(node.a);
      if (node.op != Op::store && node.op != Op::gather) touch(node.b);
      if (node.op == Op::select || node.op == Op::scatter) touch(node.c);
    }
  }

  constexpr void broadcast(std::int32_t value, bool scalar, int q) {
    if (body.pool == kPool) {
      body.ok = false;
      return;
    }
    body.poolScalar[body.pool] = scalar;
    body.poolValue[body.pool++] = value;
    body.add({.is = Is::bcast, .d = static_cast<std::int8_t>(q), .p = static_cast<std::int8_t>(body.poolAt), .imm = 2});
  }

  // Whether the entries of a table are read by lanes that count whole words. The
  // largest number must still fit a lane when one is added.
  static constexpr bool wordy(int table) {
    if (bytesOf(P.tables[table]) != 2 || (scattered<P>() >> table & 1u)) return false;
    for (int n = 0; n < N; ++n)
      if (P.nodes[n].op == Op::gather && P.nodes[n].value == table && P.nodes[n].c >= 32767) return false;
    return true;
  }

  // One bit for each such table.
  static consteval std::uint32_t words() {
    std::uint32_t all = 0;
    for (int t = 0; t < P.tableCount; ++t)
      if (wordy(t)) all |= 1u << t;
    return all;
  }

  // What the products around node `n` are shifted by, so that one more there does
  // not have to set it again.
  static constexpr int shiftNear(int n) {
    int after = 1;
    for (int m = N - 1; m > n; --m)
      if (P.nodes[m].op == Op::product && P.nodes[m].value > 0 && P.nodes[m].value < 16) after = P.nodes[m].value;
    for (int m = n - 1; m >= 0; --m)
      if (P.nodes[m].op == Op::product && P.nodes[m].value > 0 && P.nodes[m].value < 16) return P.nodes[m].value;
    return after;
  }

  // Reads the word each entry is in, the first four and the last four, parts
  // them into the entries before and those after the middle, and picks one of
  // the two by whether the number is odd.
  constexpr void look(int n) {
    const Node &node = P.nodes[n];
    const auto at = static_cast<std::int8_t>(take());
    const int entry = body.pool;
    broadcast(node.value, false, at);
    if (body.ok) body.poolOdd[entry] = true;
    body.add({.is = Is::vadds, .d = at, .a = static_cast<std::int8_t>(get(node.a)), .b = at});
    drop(node.a, n);
    const auto odd = static_cast<std::int8_t>(take());
    const auto low = static_cast<std::int8_t>(take());
    const int by = shiftNear(n);
    broadcast(1, false, low);
    body.add({.is = Is::andq, .d = odd, .a = at, .b = low});
    body.add({.is = Is::eq, .d = odd, .a = odd, .b = low});
    if (by > 1) broadcast(1 << (by - 1), false, low);
    body.add({.is = Is::ssai, .imm = static_cast<std::int16_t>(by)});
    body.add({.is = Is::vmul, .d = at, .a = at, .b = low});
    const auto high = static_cast<std::int8_t>(take());
    for (int lane = 0; lane < 8; ++lane)
      body.add({.is = Is::word,
                .d = lane < 4 ? low : high,
                .a = at,
                .p = static_cast<std::int8_t>(tablesAt + node.value),
                .imm = static_cast<std::int16_t>(lane + 8 * (lane & 3))});
    body.add({.is = Is::unzip16, .d = low, .a = high});
    body.add({.is = Is::xorq, .d = high, .a = high, .b = low});
    body.add({.is = Is::andq, .d = high, .a = high, .b = odd});
    body.add({.is = Is::xorq, .d = high, .a = high, .b = low});
    used[at] = used[odd] = used[low] = false;
    reg[n] = high;
  }

  static constexpr int lastScatter() {
    for (int n = N - 1; n >= 0; --n)
      if (P.nodes[n].op == Op::scatter) return n;
    return -1;
  }

  // Adds what each turn has for its pairs to the words its lanes count. A sum
  // stops at the ends of 16 bits, so the order counts where two name the same
  // word: one turn after another, and within a turn one statement after
  // another. Half a pair adds nothing to the other half.
  constexpr void leave(int end) {
    const Sums<P> sums = sumsOf<P>();
    const int count = sums.count;
    const int *const of = sums.of;
    int lanes = 0;
    for (int j = 0; j < count; ++j) {
      bool known = false;
      for (int i = 0; i < j; ++i) known = known || P.nodes[of[i]].a == P.nodes[of[j]].a;
      if (!known) ++lanes;
    }
    // The words of the first four turns and of the last four, the lanes and the
    // word at hand: what is too many of the last four waits in memory.
    int aside = 2 * count + lanes + 1 - 8;
    if (aside < 0) aside = 0;
    if (aside > count || count + lanes + 1 > 8) {
      body.ok = false;
      return;
    }
    // Every register is wanted here, the one with the weights of the sums too:
    // it comes back from memory afterwards.
    if (weightsIn >= 0) used[weightsIn] = false;
    std::int8_t words[2][N]{};
    int kept[N]{};
    // Whether a value is wanted again, so that its register is not the one to
    // turn into words.
    const auto again = [&](int value, int j, bool upper) {
      for (int i = 0; i < count; ++i) {
        const Node &other = P.nodes[of[i]];
        if (other.a == value || (i > j && (other.b == value || other.c == value))) return true;
      }
      return upper && P.nodes[of[j]].b == value;
    };
    for (int j = 0; j < count; ++j) {
      const Node &node = P.nodes[of[j]];
      held = 0;
      if (node.b >= 0) get(node.b);
      if (node.c >= 0) get(node.c);
      const auto half = [&](int value, bool upper) {
        if (value >= 0) return own(value, again(value, j, upper) ? -1 : end);
        const auto q = static_cast<std::int8_t>(take());
        body.add({.is = Is::zeroq, .d = q});
        return q;
      };
      // Out of registers: the loop is tried again with fewer of them kept.
      if (!body.ok) return;
      words[1][j] = half(node.c, true);
      words[0][j] = half(node.b, false);
      if (!body.ok) return;
      body.add({.is = Is::zip16, .d = words[0][j], .a = words[1][j]});
      kept[j] = -1;
      if (j >= aside) continue;
      int free = 0;
      while (free < kAside && slots[free]) ++free;
      if (free == kAside) {
        body.ok = false;
        return;
      }
      slots[free] = true;
      if (free >= body.asides) body.asides = free + 1;
      kept[j] = free;
      body.add({.is = Is::stq, .a = words[1][j], .imm = asideAt(free)});
      used[words[1][j]] = false;
    }
    held = 0;
    const auto word = static_cast<std::int8_t>(take());
    if (!body.ok) return;
    for (int part = 0; part < 2; ++part) {
      std::int8_t *const now = words[part];
      if (part == 1)
        for (int j = 0; j < count; ++j) {
          used[words[0][j]] = false;
          if (kept[j] < 0) continue;
          now[j] = static_cast<std::int8_t>(take());
          body.add({.is = Is::ldq, .d = now[j], .imm = asideAt(kept[j])});
          slots[kept[j]] = false;
        }
      // The four corners of each turn instead of four turns of each corner.
      for (int j = 0; j < count; ++j)
        if (sums.four[j]) {
          body.add({.is = Is::zip32, .d = now[j], .a = now[j + 2]});
          body.add({.is = Is::zip32, .d = now[j + 1], .a = now[j + 3]});
          body.add({.is = Is::zip32, .d = now[j], .a = now[j + 1]});
          body.add({.is = Is::zip32, .d = now[j + 2], .a = now[j + 3]});
        }
      held = 1u << word;
      std::int8_t at[N]{};
      for (int j = 0; j < count; ++j) at[j] = static_cast<std::int8_t>(get(P.nodes[of[j]].a));
      if (!body.ok) return;
      const auto reach = [&](Is is, int j, int lane, int to) {
        const auto p = static_cast<std::int8_t>(tablesAt + tableOf(P.nodes[of[j]]));
        const auto which = static_cast<std::int16_t>(lane + 8 * to);
        if (is == Is::word) body.add({.is = is, .d = word, .a = at[j], .p = p, .imm = which});
        else body.add({.is = is, .a = word, .b = at[j], .p = p, .imm = which});
      };
      for (int lane = part * 4; lane < part * 4 + 4; ++lane)
        for (int j = 0; j < count; ++j) {
          const int corners = sums.four[j] ? 4 : 1;
          for (int i = 0; i < corners; ++i) reach(Is::word, j + i, lane, corners == 4 ? i : lane & 3);
          body.add({.is = Is::vadds, .d = word, .a = word, .b = now[corners == 4 ? j + (lane & 3) : j]});
          for (int i = 0; i < corners; ++i) reach(Is::put, j + i, lane, corners == 4 ? i : lane & 3);
          j += corners - 1;
        }
    }
    for (int j = 0; j < count; ++j) used[words[1][j]] = false;
    used[word] = false;
    for (int j = 0; j < count; ++j) drop(P.nodes[of[j]].a, end);
    if (weightsIn < 0) return;
    for (int n = 0; n < N; ++n)
      if (reg[n] == weightsIn) {
        // A value still in hand moves out of the way.
        held = 1u << weightsIn;
        const int to = take();
        body.add({.is = Is::orq, .d = static_cast<std::int8_t>(to), .a = static_cast<std::int8_t>(weightsIn), .b = static_cast<std::int8_t>(weightsIn)});
        reg[n] = to;
      }
    used[weightsIn] = true;
    body.add({.is = Is::ldq, .d = static_cast<std::int8_t>(weightsIn), .imm = 0});
  }

  // Both halves of a run of pairs are loaded where the first of them is wanted.
  constexpr int pair(int n) {
    const int one = P.nodes[n].op == Op::first ? n : P.nodes[n].a;
    int two = -1;
    for (int k = one + 1; k < N; ++k)
      if (P.nodes[k].op == Op::second && P.nodes[k].a == one) two = k;
    const auto d = static_cast<std::int8_t>(take());
    const auto t = static_cast<std::int8_t>(take());
    const auto p = static_cast<std::int8_t>(pointer[P.nodes[one].value]);
    if (unaligned >> P.nodes[one].value & 1u) {
      const auto u = static_cast<std::int8_t>(take());
      body.add({.is = Is::usar, .d = d, .p = p});
      body.add({.is = kRiscv ? Is::usar : Is::vld, .d = t, .p = p, .imm = 16});
      body.add({.is = Is::next, .d = u, .p = p});
      body.add({.is = Is::src, .d = d, .a = d, .b = t});
      body.add({.is = Is::src, .d = t, .a = t, .b = u});
      used[u] = false;
    } else {
      body.add({.is = Is::vld, .d = d, .p = p, .imm = 16});
      body.add({.is = Is::vld, .d = t, .p = p, .imm = 16});
    }
    body.add({.is = Is::unzip16, .d = d, .a = t});
    if (last[one] >= 0) reg[one] = d;
    else used[d] = false;
    if (two >= 0 && last[two] >= 0) reg[two] = t;
    else used[t] = false;
    return reg[n];
  }

  // The register of a value, which is loaded where it is first wanted.
  constexpr int get(int n) {
    if (reg[n] >= 0) {
      held |= 1u << reg[n];
      return reg[n];
    }
    const Node &node = P.nodes[n];
    if (slot[n] >= 0) {
      reg[n] = take();
      body.add({.is = Is::ldq, .d = static_cast<std::int8_t>(reg[n]), .imm = asideAt(slot[n])});
      return reg[n];
    }
    if (node.op == Op::first || node.op == Op::second) return pair(n);
    const int q = take();
    const auto d = static_cast<std::int8_t>(q);
    reg[n] = q;
    if (node.op != Op::load) {
      broadcast(node.value, node.op == Op::splat, q);
      return q;
    }
    const auto p = static_cast<std::int8_t>(pointer[node.value]);
    const auto on = static_cast<std::int16_t>(by[node.value]);
    const Element element = P.streams[node.value].element;
    const bool narrow = bytesOf(element) == 1;
    if (unaligned >> node.value & 1u) {
      const auto t = static_cast<std::int8_t>(take());
      body.add({.is = Is::usar, .d = d, .p = p});
      body.add({.is = Is::next, .d = t, .p = p});
      if (on != 16) body.add({.is = Is::back, .p = p, .imm = static_cast<std::int16_t>(on - 16)});
      body.add({.is = Is::src, .d = d, .a = d, .b = t});
      used[t] = false;
    } else body.add({.is = narrow ? Is::half : Is::vld, .d = d, .p = p, .imm = on});
    if (narrow) {
      const auto t = static_cast<std::int8_t>(take());
      if (element == Element::u8) {
        body.add({.is = Is::zeroq, .d = t});
        body.add({.is = Is::zip8, .d = d, .a = t});
      } else body.ok = false;  // nothing extends a sign
      used[t] = false;
    }
    return q;
  }

  // A register with a value in it that may be overwritten: the value's own if
  // nothing reads it later.
  constexpr std::int8_t own(int n, int at) {
    if (last[n] == at && !forever[n]) {
      const int q = reg[n];
      forget(n);
      reg[n] = -1;
      last[n] = -2;
      return static_cast<std::int8_t>(q);
    }
    const auto q = static_cast<std::int8_t>(reg[n]);
    const auto t = static_cast<std::int8_t>(take());
    body.add({.is = Is::orq, .d = t, .a = q, .b = q});
    return t;
  }

  constexpr void drop(int n, int at) {
    if (n >= 0 && last[n] == at && !forever[n] && reg[n] >= 0) {
      used[reg[n]] = false;
      forget(n);
      reg[n] = -1;
      last[n] = -2;
    }
  }

  constexpr void build() {
    for (int n = 0; n < N; ++n) reg[n] = slot[n] = -1;
    uses();
    point();
    tablesAt = body.pointers;
    body.pointers += P.tableCount;
    // The pool comes before any shift count, which can do without a register.
    bool pooled = words() != 0;
    for (int n = 0; n < N; ++n)
      if (isWeight(n) && last[n] >= 0) pooled = true;
    // Eight weights live in one register for the whole loop, any others come from
    // the pool each time.
    for (int n = 0; n < N; ++n)
      if (P.nodes[n].op == Op::sum)
        for (int k = P.nodes[n].a; k < P.nodes[n].a + P.nodes[n].b; ++k)
          if ((P.terms[k].b < 0 || isWeight(P.terms[k].b)) && weightOf(P.terms[k]) < 0) pooled = true;
    if (pooled) body.poolAt = body.pointers++;
    if (body.pointers > kPointers) body.ok = false;
    // Two table reads side by side wait for no load. RISC-V has registers left for
    // four, none of which could be a pointer.
    bool picks = false;
    for (int t = 0; t < P.tableCount; ++t) picks = picks || !(wordy(t) || (scattered<P>() >> t & 1u));
    if (!kRiscv && picks && body.pointers < kPointers) body.spare = body.pointers++;
    if (body.weights > 0) {
      weightsIn = take();
      body.add({.is = Is::ldq, .d = static_cast<std::int8_t>(weightsIn), .imm = 0});
    }
    // Then as many of the values that never change as fit.
    int left = kept;
    for (int n = 0; n < N && left > 0; ++n)
      if (isWeight(n) && last[n] >= 0) {
        forever[n] = true;
        get(n);
        --left;
      }
    body.before = body.count;
    const int poolBefore = body.pool;
    for (int n = 0; n < N; ++n) {
      const Node &node = P.nodes[n];
      now = n;
      held = 0;
      if (isLoad(node.op) || node.op == Op::second || isWeight(n)) continue;
      if (node.op == Op::scatter) {
        if (n == lastScatter()) leave(n);
        continue;
      }
      if (last[n] < 0 && !isStore(node.op)) continue;
      if (isStore(node.op)) {
        // What was loaded before this store must not see it.
        for (int m = 0; m < n; ++m)
          if ((isLoad(P.nodes[m].op) || P.nodes[m].op == Op::second) && reg[m] < 0 && slot[m] < 0 && last[m] >= n && m != node.a && m != node.b) {
            held = 0;
            get(m);
          }
        const int q = get(node.a);
        const auto p = static_cast<std::int8_t>(pointer[node.value]);
        const auto on = static_cast<std::int16_t>(by[node.value]);
        if (node.op == Op::both) {
          get(node.b);
          // The same value twice takes a copy first, then the value's own.
          const auto two = own(node.b, node.a == node.b ? -1 : n);
          const auto one = own(node.a, n);
          body.add({.is = Is::zip16, .d = one, .a = two});
          body.add({.is = Is::vst, .a = one, .p = p, .imm = 16});
          body.add({.is = Is::vst, .a = two, .p = p, .imm = 16});
          used[one] = used[two] = false;
          continue;
        }
        if (bytesOf(P.streams[node.value].element) == 2) body.add({.is = Is::vst, .a = static_cast<std::int8_t>(q), .p = p, .imm = on});
        else {
          const auto t = static_cast<std::int8_t>(take());
          const auto u = static_cast<std::int8_t>(take());
          body.add({.is = Is::orq, .d = t, .a = static_cast<std::int8_t>(q), .b = static_cast<std::int8_t>(q)});
          body.add({.is = Is::zeroq, .d = u});
          body.add({.is = Is::unzip8, .d = t, .a = u});
          body.add({.is = Is::sthalf, .a = t, .p = p, .imm = on});
          used[t] = used[u] = false;
        }
        drop(node.a, n);
        continue;
      }
      if (node.op == Op::sum) {
        body.add({.is = Is::zeroacc});
        for (int k = node.a; k < node.a + node.b; ++k) {
          const Term &term = P.terms[k];
          held = 0;
          const auto a = static_cast<std::int8_t>(get(term.a));
          if (term.b < 0 || isWeight(term.b)) {
            const int lane = weightOf(term);
            if (lane < 0) {
              const int w = take();
              if (term.b < 0) broadcast(term.weight, false, w);
              else broadcast(P.nodes[term.b].value, P.nodes[term.b].op == Op::splat, w);
              body.add({.is = Is::mulas, .a = a, .b = static_cast<std::int8_t>(w)});
              used[w] = false;
            } else
              body.add({.is = Is::smulas,
                        .a = a,
                        .b = static_cast<std::int8_t>(weightsIn),
                        .imm = static_cast<std::int16_t>(lane)});
          } else body.add({.is = Is::mulas, .a = a, .b = static_cast<std::int8_t>(get(term.b))});
          bool again = false;
          for (int j = k + 1; j < node.a + node.b; ++j)
            if (P.terms[j].a == term.a || P.terms[j].b == term.a) again = true;
          if (!again) drop(term.a, n);
          if (term.b >= 0 && term.b != term.a && !isWeight(term.b)) {
            again = false;
            for (int j = k + 1; j < node.a + node.b; ++j)
              if (P.terms[j].a == term.b || P.terms[j].b == term.b) again = true;
            if (!again) drop(term.b, n);
          }
        }
        held = 0;
        reg[n] = take();
        const int by = shiftIn(node.value);
        if (by < 0) body.add({.is = Is::shift, .imm = static_cast<std::int16_t>(node.value)});
        body.add({.is = Is::srcmb, .d = static_cast<std::int8_t>(reg[n]), .p = static_cast<std::int8_t>(by)});
        continue;
      }
      if (node.op == Op::gather && wordy(node.value)) {
        look(n);
        continue;
      }
      if (node.op == Op::gather) {
        const auto a = static_cast<std::int8_t>(get(node.a));
        body.add({.is = Is::stq, .a = a, .imm = 16});
        drop(node.a, n);
        for (int lane = 0; lane < 8; lane += kRiscv ? 4 : body.spare < 0 ? 1 : 2)
          body.add({.is = Is::pick,
                    .b = static_cast<std::int8_t>(body.spare),
                    .p = static_cast<std::int8_t>(tablesAt + node.value),
                    .imm = static_cast<std::int16_t>(lane),
                    .element = P.tables[node.value]});
        reg[n] = take();
        body.add({.is = Is::ldq, .d = static_cast<std::int8_t>(reg[n]), .imm = 16});
        continue;
      }
      const auto a = static_cast<std::int8_t>(get(node.a));
      const auto b = static_cast<std::int8_t>(get(node.b));
      if (node.op == Op::select) {
        const auto c = static_cast<std::int8_t>(get(node.c));
        // ((b ^ c) & a) ^ c
        const auto t = static_cast<std::int8_t>(take());
        body.add({.is = Is::xorq, .d = t, .a = b, .b = c});
        body.add({.is = Is::andq, .d = t, .a = t, .b = a});
        body.add({.is = Is::xorq, .d = t, .a = t, .b = c});
        drop(node.a, n);
        drop(node.b, n);
        drop(node.c, n);
        reg[n] = t;
        continue;
      }
      drop(node.a, n);
      drop(node.b, n);
      const auto d = static_cast<std::int8_t>(take());
      reg[n] = d;
      if (node.op == Op::product) body.add({.is = Is::ssai, .imm = static_cast<std::int16_t>(node.value)});
      body.add({.is = node.op == Op::add       ? Is::vadds
                      : node.op == Op::sub     ? Is::vsubs
                      : node.op == Op::min     ? Is::vmin
                      : node.op == Op::max     ? Is::vmax
                      : node.op == Op::bitAnd  ? Is::andq
                      : node.op == Op::bitOr   ? Is::orq
                      : node.op == Op::bitXor  ? Is::xorq
                      : node.op == Op::product ? Is::vmul
                      : node.op == Op::greater ? Is::gt
                                               : Is::eq,
                .d = d,
                .a = a,
                .b = b});
    }
    // The pool pointer goes back to where a turn found it.
    if (body.pool > poolBefore)
      body.add({.is = Is::back,
                .p = static_cast<std::int8_t>(body.poolAt),
                .imm = static_cast<std::int16_t>(-2 * (body.pool - poolBefore))});
    if (body.ok) tidy();
  }

  static constexpr bool joins(Is is) { return is <= Is::smulas; }
  static constexpr bool touches(const Ins &ins, int q) { return ins.d == q || ins.a == q || ins.b == q; }

  // Joins arithmetic with an aligned load or store beside it, and drops shift
  // counts that are already set.
  constexpr void tidy() {
    int set = -1;
    Body out = body;
    out.count = 0;
    // A single shift for all products is set once, before the loop.
    int only = -1;
    bool one = true;
    for (int i = body.before; i < body.count; ++i)
      if (body.ins[i].is == Is::ssai) {
        if (only >= 0 && only != body.ins[i].imm) one = false;
        only = body.ins[i].imm;
      }
    for (int i = 0; i < body.count; ++i) {
      if (i == body.before) {
        if (one && only >= 0) {
          out.add({.is = Is::ssai, .imm = static_cast<std::int16_t>(only)});
          set = only;
        }
        out.before = out.count;
      }
      Ins ins = body.ins[i];
      if (ins.is == Is::ssai) {
        if (ins.imm == set) continue;
        set = ins.imm;
      }
      if (out.count > out.before && i > body.before) {
        Ins &last = out.ins[out.count - 1];
        const bool memory = (ins.is == Is::vld || ins.is == Is::vst) && ins.imm == 16 && ins.p < kNear;
        const int q = ins.is == Is::vld ? ins.d : ins.a;
        if (memory && joins(last.is) && last.with < 0 && !touches(last, q) && !(ins.is == Is::vst && last.is >= Is::mulas)) {
          last.with = static_cast<std::int8_t>(q);
          last.at = ins.p;
          last.stores = ins.is == Is::vst;
          continue;
        }
        const bool held = (last.is == Is::vld || last.is == Is::vst) && last.imm == 16 && last.p < kNear;
        const int r = last.is == Is::vld ? last.d : last.a;
        if (held && joins(ins.is) && !touches(ins, r) && !(last.is == Is::vst && ins.is >= Is::mulas)) {
          ins.with = static_cast<std::int8_t>(r);
          ins.at = last.p;
          ins.stores = last.is == Is::vst;
          last = ins;
          continue;
        }
      }
      out.add(ins);
    }
    if (body.count == body.before) out.before = out.count;
    body = out;
  }
};

// The pointer registers of the streams, and the first one of the tables.
template <auto P>
struct Pointers {
  int of[P.streamCount]{};
  int tables = 0;
};

template <auto P>
consteval Pointers<P> pointersOf() {
  Builder<P> builder{};
  builder.point();
  Pointers<P> out{};
  for (int s = 0; s < P.streamCount; ++s) out.of[s] = builder.pointer[s];
  out.tables = builder.body.pointers;
  return out;
}

template <auto P, std::uint32_t Unaligned>
consteval Body bodyOf() {
  int steady = 0;
  for (int n = 0; n < P.nodeCount; ++n)
    if (P.nodes[n].op == Op::constant || P.nodes[n].op == Op::splat) ++steady;
  if (steady > 6) steady = 6;
  for (int kept = steady; kept >= 0; --kept) {
    Builder<P> builder{};
    builder.unaligned = Unaligned;
    builder.kept = kept;
    builder.build();
    if (builder.body.ok) return builder.body;
  }
  // Only with some values in memory: whichever way takes the fewest instructions.
  Body best{};
  best.ok = false;
  int least = 1 << 30;
  for (int kept = steady < 4 ? steady : 4; kept >= 0; --kept) {
    Builder<P> builder{};
    builder.unaligned = Unaligned;
    builder.kept = kept;
    builder.spills = true;
    builder.build();
    if (!builder.body.ok) continue;
    const Body &body = builder.body;
    int size = 0;
    for (int i = body.before; i < body.count; ++i) size += body.ins[i].is == Is::ldq || body.ins[i].is == Is::stq ? 2 : 1;
    if (size >= least) continue;
    least = size;
    best = body;
  }
  return best;
}

struct Text {
  char data[12000]{};
  int size = 0;
  constexpr void put(const char *text) {
    while (*text) data[size++] = *text++;
  }
  constexpr void num(int value) {
    if (value < 0) {
      data[size++] = '-';
      value = -value;
    }
    char digits[12]{};
    int n = 0;
    do {
      digits[n++] = static_cast<char>('0' + value % 10);
      value /= 10;
    } while (value);
    while (n) data[size++] = digits[--n];
  }
  constexpr void q(int n) {
    put("q");
    num(n);
  }
  constexpr void ar(int n) {
    constexpr int names[kPointers] = {8, 9, 10, 11, 12, 13, 14, 15, 4, 5, 6};
    // x10 is the one that the others pass through; x28 to x31 look up tables.
    constexpr int numbers[kPointers] = {11, 12, 13, 14, 15, 8, 9, 5, 6, 7, 16};
    put(kRiscv ? "x" : "a");
    num(kRiscv ? numbers[n] : names[n]);
  }
  // Where a vector is loaded from or stored to: brings a far pointer near.
  constexpr void reach(int n) {
    if (n < kNear) return;
    put("mv x10, ");
    ar(n);
    put("\n");
  }
  constexpr void near(int n) {
    if (n < kNear) ar(n);
    else put("x10");
  }
  // Moves a far pointer on, which only its copy did.
  constexpr void leave(int n, int by) {
    if (n < kNear || by == 0) return;
    put("\naddi ");
    ar(n);
    put(", ");
    ar(n);
    put(", ");
    num(by);
  }
};

constexpr const char *nameOf(Is is) {
  switch (is) {
    case Is::vadds: return "ee.vadds.s16";
    case Is::vsubs: return "ee.vsubs.s16";
    case Is::vmul: return "ee.vmul.s16";
    case Is::vmax: return "ee.vmax.s16";
    case Is::vmin: return "ee.vmin.s16";
    case Is::mulas: return "ee.vmulas.s16.qacc";
    case Is::smulas: return "ee.vsmulas.s16.qacc";
    case Is::andq: return "ee.andq";
    case Is::orq: return "ee.orq";
    case Is::xorq: return "ee.xorq";
    case Is::gt: return "ee.vcmp.gt.s16";
    case Is::eq: return "ee.vcmp.eq.s16";
    default: return "";
  }
}

constexpr void print(Text &out, const Ins &ins) {
  const auto comma = [&] { out.put(", "); };
  switch (ins.is) {
    case Is::vadds:
    case Is::vsubs:
    case Is::vmul:
    case Is::vmax:
    case Is::vmin:
      out.put(nameOf(ins.is));
      out.put(ins.with < 0 ? " " : ins.stores ? ".st.incp " : ".ld.incp ");
      if (ins.with >= 0) {
        out.q(ins.with);
        comma();
        out.ar(ins.at);
        comma();
      }
      out.q(ins.d);
      comma();
      out.q(ins.a);
      comma();
      out.q(ins.b);
      break;
    case Is::mulas:
    case Is::smulas:
      out.put(nameOf(ins.is));
      if (ins.with >= 0) {
        out.put(ins.is == Is::mulas ? ".ld.ip " : ".ld.incp ");
        out.q(ins.with);
        comma();
        out.ar(ins.at);
        out.put(ins.is == Is::mulas ? ", 16, " : ", ");
      } else out.put(" ");
      out.q(ins.a);
      comma();
      out.q(ins.b);
      if (ins.is == Is::smulas) {
        comma();
        out.num(ins.imm);
      }
      break;
    case Is::andq:
    case Is::orq:
    case Is::xorq:
    case Is::gt:
    case Is::eq:
      out.put(nameOf(ins.is));
      out.put(" ");
      out.q(ins.d);
      comma();
      out.q(ins.a);
      comma();
      out.q(ins.b);
      break;
    case Is::notq:
      out.put("ee.notq ");
      out.q(ins.d);
      comma();
      out.q(ins.a);
      break;
    case Is::zeroq:
      out.put("ee.zero.q ");
      out.q(ins.d);
      break;
    case Is::zeroacc: out.put("ee.zero.qacc"); break;
    case Is::srcmb:
      out.put("ee.srcmb.s16.qacc ");
      out.q(ins.d);
      comma();
      if (ins.p < 0) out.put("a3");
      else out.ar(ins.p);
      out.put(", 0");
      break;
    case Is::shift:
      out.put("movi a3, ");
      out.num(ins.imm);
      break;
    case Is::ssai:
      out.put("ssai ");
      out.num(ins.imm);
      break;
    case Is::vld:
    case Is::next:
    case Is::half:
      out.put(ins.is == Is::half ? "ee.vld.l.64.ip " : "ee.vld.128.ip ");
      out.q(ins.d);
      comma();
      out.ar(ins.p);
      comma();
      out.num(ins.imm);
      break;
    case Is::usar:
      out.put("ee.ld.128.usar.ip ");
      out.q(ins.d);
      comma();
      out.ar(ins.p);
      out.put(", 16");
      break;
    case Is::src:
      out.put("ee.src.q ");
      out.q(ins.d);
      comma();
      out.q(ins.a);
      comma();
      out.q(ins.b);
      break;
    case Is::vst:
    case Is::sthalf:
      out.put(ins.is == Is::vst ? "ee.vst.128.ip " : "ee.vst.l.64.ip ");
      out.q(ins.a);
      comma();
      out.ar(ins.p);
      comma();
      out.num(ins.imm);
      break;
    case Is::back:
      out.put("addi ");
      out.ar(ins.p);
      comma();
      out.ar(ins.p);
      comma();
      out.num(ins.imm);
      break;
    case Is::zip8:
    case Is::unzip8:
    case Is::zip16:
    case Is::unzip16:
    case Is::zip32:
      out.put(ins.is == Is::zip8 || ins.is == Is::zip16 || ins.is == Is::zip32 ? "ee.vzip." : "ee.vunzip.");
      out.put(ins.is == Is::zip8 || ins.is == Is::unzip8 ? "8 " : ins.is == Is::zip32 ? "32 " : "16 ");
      out.q(ins.d);
      comma();
      out.q(ins.a);
      break;
    case Is::bcast:
      out.put("ee.vldbc.16.ip ");
      out.q(ins.d);
      comma();
      out.ar(ins.p);
      comma();
      out.num(ins.imm);
      break;
    case Is::ldq:
    case Is::stq:
      // The frame's own register never moves: an offset of its own address.
      out.put("addi a3, %[frame], ");
      out.num(ins.imm);
      out.put(ins.is == Is::ldq ? "\nee.vld.128.ip " : "\nee.vst.128.ip ");
      out.q(ins.is == Is::ldq ? ins.d : ins.a);
      out.put(", a3, 0");
      break;
    case Is::pick: {
      const bool wide = bytesOf(ins.element) == 2;
      const int lanes = ins.b < 0 ? 1 : 2;
      const char *const read = ins.element == Element::i16 ? "l16si " : ins.element == Element::u16 ? "l16ui " : "l8ui ";
      const auto name = [&](int k) {
        if (k == 0) out.put("a3");
        else out.ar(ins.b);
      };
      for (int step = 0; step < 4; ++step)
        for (int k = 0; k < lanes; ++k) {
          if (step + k > 0) out.put("\n");
          out.put(step == 0 ? "l16ui " : step == 1 ? (wide ? "addx2 " : "add ") : step == 2 ? read : "s16i ");
          name(k);
          comma();
          if (step == 1 || step == 2) name(k);
          else out.put("%[frame]");
          comma();
          if (step == 1) out.ar(ins.p);
          else out.num(step == 2 ? 0 : 16 + (ins.imm + k) * 2);
        }
      break;
    }
    case Is::word:
    case Is::put:
      out.put(ins.is == Is::word ? "ee.ldxq.32 " : "ee.stxq.32 ");
      out.q(ins.is == Is::word ? ins.d : ins.a);
      comma();
      out.q(ins.is == Is::word ? ins.a : ins.b);
      comma();
      out.ar(ins.p);
      comma();
      out.num(ins.imm >> 3);
      comma();
      out.num(ins.imm & 7);
      break;
    case Is::none: break;
  }
  out.put("\n");
}

constexpr const char *riscvNameOf(Is is) {
  switch (is) {
    case Is::vadds: return "esp.vadd.s16";
    case Is::vsubs: return "esp.vsub.s16";
    case Is::vmul: return "esp.vmul.s16";
    case Is::vmax: return "esp.vmax.s16";
    case Is::vmin: return "esp.vmin.s16";
    case Is::mulas: return "esp.vmulas.s16.qacc";
    case Is::smulas: return "esp.vsmulas.s16.qacc";
    case Is::andq: return "esp.andq";
    case Is::orq: return "esp.orq";
    case Is::xorq: return "esp.xorq";
    case Is::gt: return "esp.vcmp.gt.s16";
    case Is::eq: return "esp.vcmp.eq.s16";
    case Is::zip8: return "esp.vzip.8";
    case Is::unzip8: return "esp.vunzip.8";
    case Is::zip16: return "esp.vzip.16";
    case Is::unzip16: return "esp.vunzip.16";
    case Is::zip32: return "esp.vzip.32";
    case Is::vld: return "esp.vld.128.ip";
    case Is::vst: return "esp.vst.128.ip";
    // An address off the boundary is for these alone.
    case Is::usar:
    case Is::next: return "esp.ld.128.usar.ip";
    case Is::half: return "esp.vld.l.64.ip";
    case Is::sthalf: return "esp.vst.l.64.ip";
    case Is::bcast: return "esp.vldbc.16.ip";
    default: return "";
  }
}

constexpr void printRiscv(Text &out, const Ins &ins) {
  const auto comma = [&] { out.put(", "); };
  const auto three = [&] {
    out.q(ins.d);
    comma();
    out.q(ins.a);
    comma();
    out.q(ins.b);
  };
  switch (ins.is) {
    case Is::vadds:
    case Is::vsubs:
    case Is::vmul:
    case Is::vmax:
    case Is::vmin:
      out.put(riscvNameOf(ins.is));
      out.put(ins.with < 0 ? " " : ins.stores ? ".st.incp " : ".ld.incp ");
      if (ins.with >= 0) {
        out.q(ins.with);
        comma();
        out.ar(ins.at);
        comma();
      }
      three();
      break;
    case Is::mulas:
    case Is::smulas:
      out.put(riscvNameOf(ins.is));
      if (ins.with >= 0) {
        out.put(ins.is == Is::mulas ? ".ld.ip " : ".ld.incp ");
        out.q(ins.with);
        comma();
        out.ar(ins.at);
        out.put(ins.is == Is::mulas ? ", 16, " : ", ");
      } else out.put(" ");
      out.q(ins.a);
      comma();
      out.q(ins.b);
      if (ins.is == Is::smulas) {
        comma();
        out.num(ins.imm);
      }
      break;
    case Is::andq:
    case Is::orq:
    case Is::xorq:
    case Is::gt:
    case Is::eq:
      out.put(riscvNameOf(ins.is));
      out.put(" ");
      three();
      break;
    case Is::notq:
      out.put("esp.notq ");
      out.q(ins.d);
      comma();
      out.q(ins.a);
      break;
    case Is::zeroq:
      out.put("esp.zero.q ");
      out.q(ins.d);
      break;
    case Is::zeroacc: out.put("esp.zero.qacc"); break;
    case Is::srcmb:
      // The 1 makes it saturate; with a 0 it drops what does not fit.
      out.put("esp.srcmb.s16.qacc ");
      out.q(ins.d);
      comma();
      if (ins.p < 0) out.put("x10");
      else out.ar(ins.p);
      out.put(", 1");
      break;
    case Is::shift:
    case Is::ssai:
      out.put("li x10, ");
      out.num(ins.imm);
      if (ins.is == Is::ssai) out.put("\nesp.movx.w.sar x10");
      break;
    case Is::vld:
    case Is::vst:
    case Is::usar:
    case Is::next:
    case Is::half:
    case Is::sthalf:
    case Is::bcast: {
      const int by = ins.is == Is::usar ? 16 : ins.is == Is::next ? 0 : ins.imm;
      out.reach(ins.p);
      out.put(riscvNameOf(ins.is));
      out.put(" ");
      out.q(ins.is == Is::vst || ins.is == Is::sthalf ? ins.a : ins.d);
      comma();
      out.near(ins.p);
      comma();
      out.num(ins.p < kNear ? by : 0);
      out.leave(ins.p, by);
      break;
    }
    case Is::src:
      out.put("esp.src.q ");
      three();
      break;
    case Is::back:
      out.put("addi ");
      out.ar(ins.p);
      comma();
      out.ar(ins.p);
      comma();
      out.num(ins.imm);
      break;
    case Is::zip8:
    case Is::unzip8:
    case Is::zip16:
    case Is::unzip16:
    case Is::zip32:
      out.put(riscvNameOf(ins.is));
      out.put(" ");
      out.q(ins.d);
      comma();
      out.q(ins.a);
      break;
    case Is::ldq:
    case Is::stq:
      out.put("addi x10, %[frame], ");
      out.num(ins.imm);
      out.put(ins.is == Is::ldq ? "\nesp.vld.128.ip " : "\nesp.vst.128.ip ");
      out.q(ins.is == Is::ldq ? ins.d : ins.a);
      out.put(", x10, 0");
      break;
    case Is::pick: {
      const bool wide = bytesOf(ins.element) == 2;
      const char *const read = ins.element == Element::i16 ? "lh " : ins.element == Element::u16 ? "lhu " : "lbu ";
      for (int step = 0; step < 4; ++step)
        for (int k = 0; k < 4; ++k) {
          if (step + k > 0) out.put("\n");
          const auto name = [&] {
            out.put("x");
            out.num(28 + k);
          };
          out.put(step == 0 ? "lhu " : step == 1 ? (wide ? "sh1add " : "add ") : step == 2 ? read : "sh ");
          name();
          comma();
          if (step == 1) {
            name();
            comma();
            out.ar(ins.p);
            continue;
          }
          out.num(step == 2 ? 0 : 16 + (ins.imm + k) * 2);
          out.put("(");
          if (step == 2) name();
          else out.put("%[frame]");
          out.put(")");
        }
      break;
    }
    case Is::word:
    case Is::put:
      out.reach(ins.p);
      out.put(ins.is == Is::word ? "esp.ldxq.32 " : "esp.stxq.32 ");
      out.q(ins.is == Is::word ? ins.d : ins.a);
      comma();
      out.q(ins.is == Is::word ? ins.a : ins.b);
      comma();
      out.near(ins.p);
      comma();
      out.num(ins.imm >> 3);
      comma();
      out.num(ins.imm & 7);
      break;
    case Is::none: break;
  }
  out.put("\n");
}

template <auto P, std::uint32_t Unaligned>
consteval Text textOf() {
  constexpr Body body = bodyOf<P, Unaligned>();
  Text out{};
  const auto each = [&](int from, int to) {
    for (int i = from; i < to; ++i) {
      if constexpr (kRiscv) printRiscv(out, body.ins[i]);
      else print(out, body.ins[i]);
    }
  };
  out.put("# gea lanes: ");
  out.num(body.count - body.before);
  out.put(" instructions\n");
  for (int p = 0; p < body.pointers; ++p) {
    if (p == body.spare) continue;
    bool shift = false;
    for (int k = 0; k < body.shifts; ++k)
      if (body.shiftAt[k] == p) {
        out.put(kRiscv ? "li " : "movi ");
        out.ar(p);
        out.put(", ");
        out.num(body.shift[k]);
        shift = true;
      }
    if (!shift) {
      out.put(kRiscv ? "lw " : "l32i ");
      out.ar(p);
      out.put(kRiscv ? ", " : ", %[frame], ");
      out.num(static_cast<int>(offsetof(Frame<body.asides>, at)) + p * 4);
      if (kRiscv) out.put("(%[frame])");
    }
    out.put("\n");
  }
  each(0, body.before);
  int size = 0;
  for (int i = body.before; i < body.count; ++i) size += body.ins[i].is == Is::pick ? (body.spare < 0 ? 12 : 24) : body.ins[i].is == Is::ldq || body.ins[i].is == Is::stq ? 6 : 4;
  // The hardware loop reaches 256 bytes; a longer body counts for itself.
  const bool hardware = !kRiscv && size < 250;
  out.put(hardware ? "loopnez %[groups], 1f\n" : "0:\n");
  each(body.before, body.count);
  out.put(hardware ? "1:\n" : "addi %[groups], %[groups], -1\nbnez %[groups], 0b\n");
  return out;
}

template <auto P, std::uint32_t Unaligned>
struct Compiled {
  static constexpr Body body = bodyOf<P, Unaligned>();
  static constexpr Text text = textOf<P, Unaligned>();
  struct View {
    constexpr const char *data() const { return text.data; }
    constexpr std::size_t size() const { return static_cast<std::size_t>(text.size); }
  };
};

template <auto P>
consteval bool leads(int s) {
  const Pointers<P> pointers = pointersOf<P>();
  for (int t = 0; t < s; ++t)
    if (pointers.of[t] == pointers.of[s]) return false;
  return true;
}

// Sets the pointers of the streams, or moves them on by `done` groups.
template <auto P, int S = 0>
[[gnu::always_inline]] inline void point(const void **at, void *const *streams, std::ptrdiff_t from) {
  if constexpr (S < P.streamCount) {
    if constexpr (leads<P>(S)) at[pointersOf<P>().of[S]] = static_cast<const char *>(streams[S]) + from * stepOf(P.streams[S]);
    point<P, S + 1>(at, streams, from);
  }
}

template <auto P, int S = 0>
[[gnu::always_inline]] inline void moveOn(const void **at, int done) {
  if constexpr (S < P.streamCount) {
    if constexpr (leads<P>(S)) {
      constexpr int p = pointersOf<P>().of[S];
      at[p] = static_cast<const char *>(at[p]) + done * groupOf(P.streams[S]);
    }
    moveOn<P, S + 1>(at, done);
  }
}

// Both cores of an ESP32 share one small instruction cache, and code past it
// comes from flash a line at a time. Two busy cores keep evicting each other's
// loops, and a loop that is entered hundreds of times a frame then waits for
// flash on every entry, for longer than it runs. With GEA_LANES_ON_CHIP=1 the
// loops are in the chip's own memory, which nothing evicts: some 250 bytes each.
#if defined(GEA_LANES_ON_CHIP) && GEA_LANES_ON_CHIP && defined(ESP_PLATFORM)
#define GEA_LANES_PLACED , gnu::section(".iram1.gea_lanes")
#else
#define GEA_LANES_PLACED
#endif

// Kept out of its caller: it takes most of the address registers.
template <auto P, std::uint32_t Unaligned>
[[gnu::noinline GEA_LANES_PLACED]] void groups(Frame<Compiled<P, Unaligned>::body.asides> &frame, int count) {
  using Code = Compiled<P, Unaligned>;
#if GEA_LANES_PIE == 2
  // Whoever preempts this saves the vectors.
  asm volatile((typename Code::View{})
               : [groups] "+r"(count)
               : [frame] "r"(&frame)
               : "memory", "x5", "x6", "x7", "x8", "x9", "x10", "x11", "x12", "x13", "x14", "x15", "x16", "x28", "x29", "x30", "x31");
#else
  // The q registers do not survive a preemption, so interrupts wait, for no
  // more than a few microseconds at a time.
  constexpr int most = 2400 / (Code::body.count + 1) + 1;
  while (count > 0) {
    int run = count < most ? count : most;
    const int done = run;
    unsigned state;
    asm volatile("rsil %0, 3" : "=a"(state) : : "memory");
    asm volatile((typename Code::View{})
                 : [groups] "+a"(run)
                 : [frame] "a"(&frame)
                 : "memory", "a3", "a4", "a5", "a6", "a8", "a9", "a10", "a11", "a12", "a13", "a14", "a15");
    asm volatile("wsr.ps %0\nrsync" : : "a"(state) : "memory");
    count -= done;
    if (count > 0) moveOn<P>(frame.at, done);
  }
#endif
}

template <auto P, std::uint32_t Unaligned, typename Scalar>
[[gnu::always_inline]] inline void start(void *const *streams, const Scalar *scalars, const Table *tables, std::ptrdiff_t from, int count) {
  constexpr const Body &body = Compiled<P, Unaligned>::body;
  Frame<Compiled<P, Unaligned>::body.asides> frame;
  GEA_LANES_UNROLL
  for (int k = 0; k < body.weights; ++k)
    frame.weights[k] = static_cast<std::int16_t>(body.weightScalar[k] ? scalars[body.weight[k]] : body.weight[k]);
  GEA_LANES_UNROLL
  for (int k = 0; k < body.pool; ++k)
    frame.pool[k] = static_cast<std::int16_t>(body.poolOdd[k]      ? reinterpret_cast<std::uintptr_t>(tables[body.poolValue[k]].data) >> 1 & 1u
                                              : body.poolScalar[k] ? scalars[body.poolValue[k]]
                                                                   : body.poolValue[k]);
  point<P>(frame.at, streams, from);
  constexpr int tablesAt = pointersOf<P>().tables;
  constexpr std::uint32_t words = Builder<P>::words();
  GEA_LANES_UNROLL
  for (int t = 0; t < P.tableCount; ++t) {
    const auto data = reinterpret_cast<std::uintptr_t>(tables[t].data);
    frame.at[tablesAt + t] = reinterpret_cast<const void *>(words >> t & 1u ? data & ~std::uintptr_t{3} : data);
  }
  if constexpr (body.poolAt >= 0) frame.at[body.poolAt] = frame.pool;
  groups<P, Unaligned>(frame, count);
}

}  // namespace pie

#endif

#if GEA_LANES_PIE
namespace detail {

template <auto P>
consteval int firstStore() {
  for (int s = 0; s < P.streamCount; ++s)
    if (P.streams[s].written) return s;
  return 0;
}

// The loads that lie off the boundary if every run starts on one.
template <auto P>
consteval std::uint32_t expectedOff() {
  std::uint32_t off = 0;
  for (int s = 0; s < P.streamCount; ++s)
    if (!P.streams[s].written && ((P.streams[s].lead - P.streams[firstStore<P>()].lead) & 7) != 0) off |= 1u << s;
  return off;
}

// Whether there is one asm loop for the case that every run starts on a boundary.
template <auto P>
consteval bool even() {
  if (P.streamCount == 0) return false;
  for (int s = 0; s < P.streamCount; ++s)
    if (P.streams[s].written && ((P.streams[s].lead - P.streams[firstStore<P>()].lead) & 7) != 0) return false;
  return pie::Compiled<P, expectedOff<P>()>::body.ok;
}

// The low bits of where each base puts the first store: none if all are even.
template <auto P, int S = 0>
[[gnu::always_inline]] inline std::uintptr_t unevenness(void *const *streams) {
  if constexpr (S == P.streamCount) return 0;
  else if constexpr (alongside<P>(S) >= 0) return unevenness<P, S + 1>(streams);
  else {
    constexpr Stream stream = P.streams[S];
    constexpr int bytes = bytesOf(stream.element);
    constexpr int ahead = (P.streams[firstStore<P>()].lead - stream.lead) & 7;
    return ((reinterpret_cast<std::uintptr_t>(streams[S]) + static_cast<std::uintptr_t>(ahead * bytes)) & (8u * static_cast<unsigned>(bytes) - 1u)) |
           unevenness<P, S + 1>(streams);
  }
}

}  // namespace detail
#endif

// Any loop there is an asm loop for, and any other one turn at a time.
template <auto P>
[[gnu::noinline, gnu::cold]] bool anyhow(std::ptrdiff_t begin, std::ptrdiff_t end, const std::array<Window, static_cast<std::size_t>(P.baseCount)> &windows,
                                         const std::array<std::ptrdiff_t, static_cast<std::size_t>(P.scalarCount)> &invariants,
                                         const std::array<Table, static_cast<std::size_t>(P.tableCount)> &tables) {
  const std::ptrdiff_t count = end - begin;
  if (!detail::within<P>(begin, count)) return false;
  // Groups are counted from zero.
  if constexpr (jumps<P>())
    if ((begin & 7) != 0) return false;
  void *streams[P.streamCount];
  if (!detail::placed<P>(windows.data(), begin, count, streams) || !detail::fits<P>(invariants.data(), tables.data()) ||
      !detail::alone<P>(streams, tables.data(), count))
    return false;
  std::array<std::int32_t, static_cast<std::size_t>(P.scalarCount)> scalars{};
  for (std::size_t k = 0; k < scalars.size(); ++k) scalars[k] = static_cast<std::int32_t>(invariants[k]);
#if GEA_LANES_PIE
  constexpr std::uint32_t loads = [] {
    std::uint32_t all = 0;
    for (int s = 0; s < P.streamCount; ++s)
      if (!P.streams[s].written) all |= 1u << s;
    return all;
  }();
  constexpr int first = detail::firstStore<P>();
  constexpr std::uint32_t expected = detail::expectedOff<P>();
  if (count >= 8 && detail::independent<P>(streams, count) && detail::untouched<P>(streams, tables.data(), count) &&
      detail::square<P>(tables.data())) {
    constexpr int size = stepOf(P.streams[first]);
    constexpr unsigned boundary = 8u * static_cast<unsigned>(bytesOf(P.streams[first].element));
    const auto head = static_cast<std::ptrdiff_t>((0u - reinterpret_cast<std::uintptr_t>(streams[first])) & (boundary - 1u)) / size;
    const std::uint32_t off = detail::slanted<P>(streams, head);
    const auto whole = static_cast<int>((count - head) >> 3);
    if ((off >> 31) == 0 && whole > 0 && (!jumps<P>() || head == 0)) {
      const auto rest = [&](int groups) {
        detail::turns<P>(streams, scalars.data(), tables.data(), head + groups * 8, count);
        return true;
      };
      if constexpr (pie::Compiled<P, expected>::body.ok)
        if (off == expected) {
          detail::turns<P>(streams, scalars.data(), tables.data(), 0, head);
          pie::start<P, expected>(streams, scalars.data(), tables.data(), head, whole);
          return rest(whole);
        }
      // Reads one block past an aligned run, so the last group stays out.
      if constexpr (expected != loads && pie::Compiled<P, loads>::body.ok)
        if (whole > 1) {
          detail::turns<P>(streams, scalars.data(), tables.data(), 0, head);
          pie::start<P, loads>(streams, scalars.data(), tables.data(), head, whole - 1);
          return rest(whole - 1);
        }
    }
  }
#endif
  detail::turns<P>(streams, scalars.data(), tables.data(), 0, count);
  return true;
}

// Runs turns [begin, end) of a loop, or none if one of them would leave an
// array or a value would not fit a lane; the loop itself then says what happens.
//
// Whole vectors that start on a boundary are what loops are written for. That
// case is settled in the calling function: the set-up of a loop is a good part
// of what it costs, in time and in room in the code cache.
template <auto P>
[[gnu::always_inline]] inline bool run(std::ptrdiff_t begin, std::ptrdiff_t end, std::array<Window, static_cast<std::size_t>(P.baseCount)> windows,
                                       std::array<std::ptrdiff_t, static_cast<std::size_t>(P.scalarCount)> invariants,
                                       std::array<Table, static_cast<std::size_t>(P.tableCount)> tables) {
#if !GEA_LANES
  return false;
#else
#if GEA_LANES_PIE
  if constexpr (detail::even<P>()) {
    const std::ptrdiff_t count = end - begin;
    void *streams[P.streamCount];
    if ((count & 7) == 0 && (!jumps<P>() || (begin & 7) == 0) && detail::within<P>(begin, count) &&
        detail::placed<P>(windows.data(), begin, count, streams) && detail::unevenness<P>(streams) == 0 &&
        detail::fits<P>(invariants.data(), tables.data()) && detail::independent<P>(streams, count) &&
        detail::untouched<P>(streams, tables.data(), count) && detail::alone<P>(streams, tables.data(), count) &&
        detail::square<P>(tables.data())) {
      pie::start<P, detail::expectedOff<P>()>(streams, invariants.data(), tables.data(), 0, static_cast<int>(count >> 3));
      return true;
    }
  }
#endif
  // Copies, so that the originals never have to be in memory.
  const auto windowsNow = windows;
  const auto invariantsNow = invariants;
  const auto tablesNow = tables;
  return anyhow<P>(begin, end, windowsNow, invariantsNow, tablesNow);
#endif
}

}  // namespace gea::lanes

#undef GEA_LANES_UNROLL
