// Deleting a Map's or Set's oldest entry must not shift every later entry:
// a queue drained from the front, or an LRU evicting its oldest key, paid a
// shift of the whole storage per delete. Moves of an instrumented value count
// the work, so the bound below holds however fast the machine is.
#include "gea_runtime.h"
#include <bit>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <string>
#include <vector>

struct Counted {
  static inline std::size_t moves = 0;
  // Live instances, dead slots included: the slots the storage holds.
  static inline std::size_t alive = 0;
  double value = 0;
  Counted() { ++alive; }
  explicit Counted(double value) : value(value) { ++alive; }
  Counted(const Counted& other) : value(other.value) { ++alive; }
  Counted(Counted&& other) noexcept : value(other.value) {
    ++alive;
    ++moves;
  }
  ~Counted() { --alive; }
  Counted& operator=(const Counted&) = default;
  Counted& operator=(Counted&& other) noexcept {
    value = other.value;
    ++moves;
    return *this;
  }
};

struct Payload {
  static inline int live = 0;
  Payload() { ++live; }
  ~Payload() { --live; }
  friend void geaTraceRefs(const Payload&, gea::detail::RefVisitor&) {}
};

struct Member;
using Registry = gea::Map<gea::Ref<Member>, gea::Ref<Member>>;
using Roster = gea::Set<gea::Ref<Member>>;

struct Member {
  static inline int live = 0;
  gea::Ref<Registry> registry;
  gea::Ref<Roster> roster;
  Member() { ++live; }
  ~Member() { --live; }
  friend void geaTraceRefs(const Member& member, gea::detail::RefVisitor& visitor) {
    gea::detail::traceRefs(member.registry, visitor);
    gea::detail::traceRefs(member.roster, visitor);
  }
};

// A Set<bool> read through a view (`Set::items` returns the view's members).
struct BoolSource final : gea::detail::SetViewSource<bool> {
  gea::Set<bool> members;
  double size() const override { return members.size(); }
  bool has(const bool& key) const override { return members.has(key); }
  const bool* itemAfter(std::uint64_t& serial) const override { return members.itemAfter(serial); }
  std::span<const bool> items() const override { return members.items(); }
  const void* identity() const override { return this; }
  void trace(gea::detail::RefVisitor&) const override {}
};

template <typename Items>
static std::vector<bool> boolsOf(const Items& items) {
  std::vector<bool> out;
  for (bool item : items) out.push_back(item);
  return out;
}

template <typename Map>
static std::vector<double> keysOf(const Map& map) {
  std::vector<double> keys;
  std::uint64_t serial = 0;
  while (const auto* entry = map.entryAfter(serial)) keys.push_back(entry->first);
  return keys;
}

int main() {
#if defined(GEA_EMBEDDED_CPP_BOARD)
  // A full vector must reuse its deleted prefix before allocating. Exercise
  // both a power-of-two boundary and a queue with some remaining capacity.
  for (int count : {64, 1000}) {
    gea::Map<double, double> map;
    gea::Set<double> set;
    for (int i = 0; i < count; ++i) {
      map.set(i + 0.5, i);
      set.add(i + 0.5);
    }
    // The embedded toolchains double capacity, leaving 0 or 24 spare
    // positions respectively. The next append must reuse the original base.
    const int period = std::bit_ceil(static_cast<unsigned>(count)) - count + 1;
    const auto* entries = map.entries().data();
    const auto* items = set.items().data();
    for (int i = 0; i < count * 2; ++i) {
      assert(map.remove(i + 0.5) && set.remove(i + 0.5));
      map.set(count + i + 0.5, i);
      set.add(count + i + 0.5);
      assert(map.entries().data() == entries + (i + 1) % period);
      assert(set.items().data() == items + (i + 1) % period);
      assert(!map.has(i + 0.5) && !set.has(i + 0.5));
    }
    for (int i = 0; i < count; ++i) {
      const auto key = count * 2 + i + 0.5;
      assert(map.has(key) && set.has(key));
      assert(map.entries()[i].first == key && set.items()[i] == key);
    }
  }
  // With spare room the move bound below still applies.
  constexpr int live = 513;
#else
  constexpr int live = 1000;
#endif
  constexpr int steps = 20000;
  gea::Map<std::string, Counted> queue;
  for (int key = 0; key < live; ++key) queue.set(std::to_string(key), Counted(key));
  Counted::moves = 0;
  for (int key = 0; key < steps; ++key) {
    assert(queue.remove(std::to_string(key)));
    queue.set(std::to_string(key + live), Counted(key + live));
    assert(Counted::alive <= 2 * static_cast<std::size_t>(live));
  }
  assert(Counted::moves <= 8 * static_cast<std::size_t>(steps));
  assert(queue.size() == live && !queue.has(std::to_string(steps - 1)) && queue.has(std::to_string(steps)));
  std::uint64_t serial = 0;
  for (int key = steps; key < steps + live; ++key) {
    const auto* entry = queue.entryAfter(serial);
    assert(entry != nullptr && entry->first == std::to_string(key) && entry->second.value == key);
  }
  assert(queue.entryAfter(serial) == nullptr);

  // A small collection drained from the front keeps the old erase: its
  // storage never holds a dead slot, so it never grows past the live entries.
  {
    gea::Map<double, double> recent;
    gea::Set<double> window;
    for (int key = 0; key < 7; ++key) {
      recent.set(key + 0.5, key);
      window.add(key + 0.5);
    }
    const auto* entriesStart = recent.entries().data();
    const auto* itemsStart = window.items().data();
    for (int key = 0; key < 1000; ++key) {
      assert(recent.remove(key + 0.5) && window.remove(key + 0.5));
      recent.set(key + 7.5, key + 7);
      window.add(key + 7.5);
      assert(recent.entries().data() == entriesStart && window.items().data() == itemsStart);
    }
    assert(recent.size() == 7 && !recent.has(999.5) && *recent.get(1000.5) == 1000 && window.size() == 7 && window.has(1006.5));
  }

  // Deletes after the head drop the dead slots once they are half the
  // storage, as a front delete does, so they never outnumber the live ones.
  {
    gea::Map<double, double> scores;
    gea::Set<double> seen;
    for (int key = 0; key < 100; ++key) {
      scores.set(key * 1.5, key);
      seen.add(key * 1.5);
    }
    const auto* entriesStart = scores.entries().data();
    const auto* itemsStart = seen.items().data();
    for (int key = 0; key < 49; ++key) assert(scores.remove(key * 1.5) && seen.remove(key * 1.5));
    assert(scores.entries().data() == entriesStart + 49 && seen.items().data() == itemsStart + 49);
    for (int key = 0; key < 100; ++key) assert(scores.has(key * 1.5) == (key >= 49) && seen.has(key * 1.5) == (key >= 49));
    assert(scores.remove(99 * 1.5) && seen.remove(99 * 1.5));
    assert(scores.entries().data() == entriesStart + 49 && seen.items().data() == itemsStart + 49);
    assert(scores.remove(98 * 1.5) && seen.remove(98 * 1.5));
    assert(scores.entries().data() == entriesStart && seen.items().data() == itemsStart);
    assert(scores.size() == 49 && seen.size() == 49 && !scores.has(0) && !seen.has(0) && !seen.has(48 * 1.5));
    assert(*scores.get(49 * 1.5) == 49 && seen.has(97 * 1.5) && keysOf(scores).front() == 49 * 1.5);
  }

  // A deleted Number member stays deleted: the hashed index drops it, and a
  // key type without the index scans from the head.
  {
    gea::Set<double> numbers;
    gea::Set<gea::Value> boxes;
    for (int i = 0; i < 40; ++i) {
      numbers.add(i * 1.5);
      boxes.add(gea::Value::box(gea::Value::Tag::Number, i * 1.5));
    }
    for (int i = 0; i < 10; ++i) {
      assert(numbers.remove(i * 1.5) && boxes.remove(gea::Value::box(gea::Value::Tag::Number, i * 1.5)));
    }
    for (int i = 0; i < 40; ++i) {
      assert(numbers.has(i * 1.5) == (i >= 10) && boxes.has(gea::Value::box(gea::Value::Tag::Number, i * 1.5)) == (i >= 10));
    }
    assert(numbers.size() == 30 && boxes.size() == 30);
  }

  // The hashed index outgrows its table while dead slots are held, and
  // rebuilds over the live entries only.
  {
    gea::Map<double, double> growing;
    for (int i = 0; i < 40; ++i) growing.set(i + 0.5, i);
    for (int i = 0; i < 10; ++i) assert(growing.remove(i + 0.5));
    for (int i = 40; i < 140; ++i) growing.set(i + 0.5, i);
    for (int i = 0; i < 140; ++i) assert(growing.has(i + 0.5) == (i >= 10));
    assert(growing.size() == 130 && keysOf(growing).front() == 10.5);
  }

  // A deleted number key stays deleted on the direct table, after the Map
  // leaves it for the hashed index, and below the index on the scan.
  gea::Map<double, double> ids;
  for (int id = 0; id < 40; ++id) ids.set(id, id);
  for (int id = 0; id < 10; ++id) assert(ids.remove(id));
  assert(!ids.has(0) && !ids.has(9) && ids.has(10) && ids.size() == 30);
  ids.set(0.5, 0.5);
  assert(!ids.has(0) && !ids.has(9) && ids.has(10) && ids.has(0.5));
  assert(ids.remove(25) && ids.remove(0.5) && !ids.has(25) && *ids.get(39) == 39);
  assert(keysOf(ids).size() == 29 && keysOf(ids).front() == 10 && keysOf(ids).back() == 39);
  // A delete after the head renumbers the direct table from the head, and a
  // Map that leaves the table with fewer than `indexFrom` live entries scans
  // from the head: a dead slot still holds its Number key.
  gea::Map<double, double> slots;
  for (int id = 0; id < 32; ++id) slots.set(id, id);
  for (int id = 0; id < 4; ++id) assert(slots.remove(id));
  for (int id = 31; id >= 10; --id) assert(slots.remove(id));
  assert(!slots.has(0) && !slots.has(3) && *slots.get(4) == 4 && *slots.get(9) == 9 && slots.size() == 6);
  slots.set(0.5, 0.5);
  assert(!slots.has(0) && !slots.has(3) && *slots.get(4) == 4 && slots.has(0.5) && slots.size() == 7);
  assert(keysOf(slots).front() == 4 && keysOf(slots).back() == 0.5);
  gea::Map<double, double> few;
  for (double key : {-1.0, -2.0, -3.0, -4.0}) few.set(key, key);
  assert(few.remove(-1.0) && !few.has(-1.0) && few.size() == 3 && keysOf(few).front() == -2.0);

  // The Set's next-oldest member stays where it is when the oldest leaves.
  gea::Set<std::string> members;
  for (int member = 0; member < 40; ++member) members.add("m" + std::to_string(member));
  const std::string* second = &members.items()[1];
  assert(members.remove("m0"));
  assert(&members.items()[0] == second && members.items().size() == 39 && !members.has("m0") && !members.has(""));
  for (int member = 1; member < 40; ++member) assert(members.remove("m" + std::to_string(member)));
  assert(members.size() == 0 && members.items().empty());
  members.add("again");
  std::uint64_t cursor = 0;
  assert(*members.itemAfter(cursor) == "again" && members.itemAfter(cursor) == nullptr);
  // The slot an oldest entry leaves behind lets go of what it held at the
  // delete, not at the later drop of the dead slots.
  {
    gea::Map<gea::Ref<Payload>, gea::Ref<Payload>> owners;
    gea::Ref<Payload> first = gea::makeRef<Payload>();
    owners.set(first, gea::makeRef<Payload>());
    for (int i = 0; i < 39; ++i) owners.set(gea::makeRef<Payload>(), gea::makeRef<Payload>());
    assert(owners.remove(first));
    first = gea::Ref<Payload>();
    assert(Payload::live == 78 && owners.size() == 39);
    gea::Map<double, gea::Value> boxed;
    for (int i = 0; i < 40; ++i) boxed.set(i, gea::Value::box(gea::Value::Tag::Object, gea::makeRef<Payload>()));
    assert(boxed.remove(0) && Payload::live == 78 + 39);
    gea::Map<double, gea::Optional<gea::Ref<Payload>>> maybe;
    for (int i = 0; i < 40; ++i) maybe.set(i, gea::Optional<gea::Ref<Payload>>(gea::makeRef<Payload>()));
    assert(maybe.remove(0) && Payload::live == 78 + 39 + 39);
    gea::Set<gea::Ref<Payload>> held;
    gea::Ref<Payload> oldest = gea::makeRef<Payload>();
    held.add(oldest);
    for (int i = 0; i < 39; ++i) held.add(gea::makeRef<Payload>());
    assert(held.remove(oldest));
    oldest = gea::Ref<Payload>();
    assert(Payload::live == 78 + 39 + 39 + 39 && !held.has(oldest));
  }
  assert(Payload::live == 0);

  // A collection traces its dead slots too; what the oldest entries left
  // there must neither keep a cycle alive nor count as an edge.
  {
    auto registry = gea::makeRef<Registry>();
    auto roster = gea::makeRef<Roster>();
    std::vector<gea::Ref<Member>> members;
    for (int i = 0; i < 40; ++i) {
      auto member = gea::makeRef<Member>();
      member->registry = registry;
      member->roster = roster;
      registry->set(member, member);
      roster->add(member);
      members.push_back(member);
    }
    for (int i = 0; i < 5; ++i) assert(registry->remove(members[i]) && roster->remove(members[i]));
    members.clear();
    assert(Member::live == 35 && registry->size() == 35 && roster->size() == 35);
    gea::collectCycles();
    assert(Member::live == 35 && registry->has(registry->entries().front().first) && roster->has(roster->items().front()));
    registry = gea::Ref<Registry>();
    roster = gea::Ref<Roster>();
    gea::collectCycles();
    assert(Member::live == 0);
  }
  // `std::vector<bool>` packs its members into bits, so it cannot back the
  // span `items()` returns or the pointer `itemAfter` returns. A Set<bool>
  // keeps insertion order like any other Set, on its own storage and through
  // a view. It never reaches `frontDeleteFrom` slots (two members at most);
  // a Map with bool values drained past it keeps its entries readable.
  {
    auto flags = gea::makeRef<gea::Set<bool>>();
    flags->add(true);
    flags->add(false);
    flags->add(true);
    assert(flags->size() == 2 && flags->has(true) && flags->has(false));
    assert((boolsOf(flags->items()) == std::vector<bool>{true, false}));
    assert(flags->remove(true) && !flags->has(true) && (boolsOf(flags->items()) == std::vector<bool>{false}));
    flags->add(true);
    assert((boolsOf(flags->items()) == std::vector<bool>{false, true}));
    std::uint64_t serial = 0;
    const bool* first = flags->itemAfter(serial);
    assert(first != nullptr && !*first);
    const bool* next = flags->itemAfter(serial);
    assert(next != nullptr && *next && flags->itemAfter(serial) == nullptr);
    for (int round = 0; round < 100; ++round) {
      const bool oldest = flags->items()[0];
      assert(flags->remove(oldest));
      flags->add(oldest);
      assert((boolsOf(flags->items()) == std::vector<bool>{!oldest, oldest}));
    }

    auto source = std::make_shared<BoolSource>();
    source->members.add(false);
    source->members.add(true);
    const gea::Set<bool> viewed(source);
    assert(viewed.size() == 2 && viewed.has(true) && (boolsOf(viewed.items()) == std::vector<bool>{false, true}));
    serial = 0;
    assert(!*viewed.itemAfter(serial) && *viewed.itemAfter(serial) && viewed.itemAfter(serial) == nullptr);

    const gea::Set<gea::Value> boxed(std::make_shared<const gea::detail::DynamicSetSource<bool>>(flags));
    std::vector<bool> unboxed;
    for (const gea::Value& item : boxed.items()) unboxed.push_back(gea::detail::DynamicCarrier<bool>::in(item, 0));
    assert((unboxed == std::vector<bool>{false, true}));
    flags->clear();
    assert(flags->size() == 0 && flags->items().empty() && boxed.items().empty());

    gea::Map<double, bool> parity;
    gea::Map<bool, double> counts;
    for (int key = 0; key < 100; ++key) parity.set(key, key % 2 == 1);
    for (int key = 0; key < 60; ++key) assert(parity.remove(key));
    double expected = 60;
    for (const auto& entry : parity.entries()) {
      assert(entry.first == expected && entry.second == (static_cast<int>(expected) % 2 == 1));
      counts.set(entry.second, (counts.has(entry.second) ? *counts.get(entry.second) : 0) + 1);
      ++expected;
    }
    assert(expected == 100 && parity.size() == 40 && *counts.get(false) == 20 && *counts.get(true) == 20);
    assert(counts.entries()[0].first == false && counts.entries()[1].first == true);
  }
  std::puts("map-set-fifo-delete: ok");
  return 0;
}
