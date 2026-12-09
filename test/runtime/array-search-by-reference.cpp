// indexOf, lastIndexOf and includes compare an ordinary array's elements where
// they lie. Each comparison used to take a copy of the element, and a string past
// the small-string size made that copy a heap allocation per element visited.
#include "gea_runtime.h"
#include <cassert>
#include <cmath>
#include <cstdlib>
#include <string>

static bool counting = false;
static unsigned allocations = 0;
void* operator new(std::size_t n) {
  if (counting) ++allocations;
  if (auto* p = std::malloc(n ? n : 1)) return p;
  throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }

namespace array = gea::runtime::array;

int main() {
  auto strings = gea::makeRef<gea::ArrayObject<std::string>>();
  for (int i = 0; i < 64; ++i) strings->push("an element long enough to live on the heap " + std::to_string(i));
  strings->push("\xF0\x9F\x98\x80 an astral element long enough to live on the heap");
  const std::string first = strings->at(0);
  const std::string last = strings->at(63);
  const std::string astral = strings->at(64);
  const std::string missing = "an element long enough to live on the heap 99";
  auto named = gea::makeRef<gea::ArrayObject<gea::Optional<std::string>>>();
  for (int i = 0; i < 64; ++i) named->push(i % 2 ? gea::Optional<std::string>{} : gea::Optional<std::string>{strings->at(i)});
  auto holey = gea::makeRef<gea::ArrayObject<std::string>>();
  holey->push(first);
  holey->setElementAtIndex(3, last);
  assert(!holey->holes.empty());
  allocations = 0; counting = true;
  for (int i = 0; i < 100; ++i) {
    assert(array::indexOf(strings, last) == 63 && array::indexOf(strings, missing) == -1);
    assert(array::indexOf(strings, first, 1) == -1 && array::indexOf(strings, astral, -1) == 64);
    assert(array::lastIndexOf(strings, first) == 0 && array::lastIndexOf(strings, missing) == -1);
    assert(array::lastIndexOf(strings, last, -2) == 63 && array::lastIndexOf(strings, last, 62) == -1);
    assert(array::includes(strings, astral) && !array::includes(strings, missing) && !array::includes(strings, first, 1e9));
    assert(array::includesPresent(named, strings->at(62)) && !array::includesPresent(named, last));
    assert(array::indexOf(holey, last) == 3 && array::lastIndexOf(holey, first) == 0 && array::indexOf(holey, missing) == -1);
  }
  counting = false; assert(allocations == 0);

  auto numbers = gea::makeRef<gea::ArrayObject<double>>();
  for (double value : {1.0, double(NAN), -0.0, 0.0, 2.0}) numbers->push(value);
  assert(array::indexOf(numbers, NAN) == -1 && array::includes(numbers, NAN) && array::lastIndexOf(numbers, NAN) == -1);
  assert(array::indexOf(numbers, 0.0) == 2 && array::indexOf(numbers, -0.0) == 2 && array::lastIndexOf(numbers, -0.0) == 3);
  assert(array::includes(numbers, -0.0, -2) && !array::includes(numbers, 1.0, -4));

  // A hole's cell holds the default element, which a search for it must not find.
  assert(array::indexOf(holey, std::string()) == -1 && array::lastIndexOf(holey, std::string()) == -1);
  auto sparse = gea::makeRef<gea::ArrayObject<double>>();
  sparse->push(1.0);
  sparse->setElementAtIndex(3, 2.0);
  assert(!sparse->holes.empty());
  assert(array::indexOf(sparse, 0.0) == -1 && array::lastIndexOf(sparse, 0.0) == -1 && array::indexOf(sparse, 2.0) == 3);

  // Indexed descriptors send every search down the general walk, which must
  // answer as the scan over cells does.
  numbers->createIndexedDescriptors();
  sparse->createIndexedDescriptors();
  named->createIndexedDescriptors();
  assert(!numbers->hasOrdinaryDenseStorage());
  assert(array::indexOf(numbers, NAN) == -1 && array::includes(numbers, NAN) && array::lastIndexOf(numbers, NAN) == -1);
  assert(array::indexOf(numbers, -0.0) == 2 && array::lastIndexOf(numbers, 0.0) == 3 && array::lastIndexOf(numbers, 1.0, -5) == 0);
  assert(array::indexOf(numbers, 2.0, 5) == -1 && array::includes(numbers, -0.0, -2) && !array::includes(numbers, 1.0, -4));
  assert(array::indexOf(sparse, 0.0) == -1 && array::lastIndexOf(sparse, 0.0) == -1 && array::lastIndexOf(sparse, 1.0) == 0);
  assert(array::includesPresent(named, strings->at(62)) && !array::includesPresent(named, last));
}
