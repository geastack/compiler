#include "gea_runtime.h"
#include <cassert>
#include <cstdlib>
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
  using Local = gea::LocalDictionaryCursor<double>;
  struct PreviousLayout {
    gea::Iterator<std::string>::DictionaryCursor<double> state;
    bool done;
  };
  static_assert(sizeof(Local) <= sizeof(PreviousLayout));
  auto headers = gea::makeRef<gea::Dictionary<double>>();
  headers->definePropertyFrom("content-type", 1, true, true, true);
  allocations = 0; counting = true;
  Local original(headers);
  counting = false;
  if constexpr (sizeof(void*) >= 8) assert(allocations == 0);
  Local removed(headers);
  (*headers)["added"] = 2;
  Local moved;
  moved = std::move(original);
  assert(moved.arrayNext() == "content-type" && !moved.done());
  assert(moved.arrayNext().empty() && moved.done());
  headers->erase("content-type");
  assert(removed.arrayNext().empty() && removed.done());
  (*headers)["content-type"] = 3;
  assert(removed.arrayNext().empty() && removed.done());
  auto special = gea::makeRef<gea::Dictionary<double>>();
  (*special)[""] = 1;
  Local emptyKey(special);
  assert(emptyKey.arrayNext().empty() && !emptyKey.done());
  assert(emptyKey.arrayNext().empty() && emptyKey.done());
  special->defineProperty("", 1, {true, false, true});
  Local hiddenKey(special);
  assert(hiddenKey.arrayNext().empty() && hiddenKey.done());

  {
    struct Cell { int n = 0; };
    using Handle = gea::Ref<Cell>;
    using Result = gea::Optional<Handle>;
    gea::Dictionary<Handle> a, b;
    for (int i = 0; i < 32; ++i) {
      auto x = gea::makeRef<Cell>(), y = gea::makeRef<Cell>();
      x->n = i;
      y->n = -i;
      a["key" + std::to_string(i)] = x;
      b["key" + std::to_string(31 - i)] = y;
    }
    const auto read = [](const gea::Dictionary<Handle>& d, const std::string& key) {
      return gea::dictionary::readIfPresent<Result>(d, key);
    };
    const auto keys = a.enumerableKeySnapshot();
    allocations = 0;
    counting = true;
    for (int pass = 0; pass < 10; ++pass) {
      int i = 0;
      for (const auto& k : *keys) {
        assert((*read(a, k))->n == i);
        ++i;
      }
    }
    counting = false;
    assert(allocations == 0);
    // Warm a sequential run and mutate the predicted slot before reading it.
    for (int i = 0; i < 9; ++i) assert((*read(a, "key" + std::to_string(i)))->n == i);
    auto replacement = gea::makeRef<Cell>();
    replacement->n = 99;
    a["key9"] = replacement;
    assert((*read(a, "key9"))->n == 99);
    a.erase("key10");
    assert(!read(a, "key10").has_value());
    a["key10"] = replacement;
    assert((*read(a, "key10"))->n == 99);
    for (int i = 11; i < 20; ++i) assert((*read(a, "key" + std::to_string(i)))->n == i);
    // The following key is in another table at a different position.
    assert((*read(b, "key20"))->n == -11);
    for (int i = 19; i > 0; --i) assert((*read(b, "key" + std::to_string(i)))->n == i - 31);
    for (int i = 0; i < 29; ++i) b.erase("key" + std::to_string(i));
    assert(!read(b, "key0").has_value());
    assert((*read(b, "key29"))->n == -2);
  }
  auto table = gea::makeRef<gea::Dictionary<double>>();
  (*table)["directionalLightShadows"] = 3;
  (*table)["ambientLightColor"] = 4;
  (*table)["10"] = 10;
  (*table)["2"] = 2;
  auto before = table->enumerableKeySnapshot();
  assert((*before == std::vector<std::string>{"2", "10", "directionalLightShadows", "ambientLightColor"}));
  allocations = 0; counting = true;
  for (int i = 0; i < 10000; ++i) {
    assert(table->has("directionalLightShadows") && table->read("directionalLightShadows") == 3);
    assert(!table->has("missingPropertyLongEnoughForAHeapString"));
    const auto keys = table->enumerableKeySnapshot();
    assert(keys == before);
  }
  counting = false; assert(allocations == 0);
  table->setProperty("ambientLightColor", 5);
  assert(table->enumerableKeySnapshot() == before);
  (*table)["newProperty"] = 6;
  auto after = table->enumerableKeySnapshot();
  assert(before->size() == 4 && after->size() == 5 && after != before);
  table->defineProperty("10", 10, {true, false, true});
  auto hidden = table->enumerableKeySnapshot();
  assert(hidden->size() == 4 && (*hidden)[0] == "2" && after->size() == 5);
  table->defineProperty("10", 10, {true, true, true});
  assert(table->enumerableKeySnapshot()->size() == 5);
  auto copy = *table;
  copy.erase("2");
  assert(table->has("2") && !copy.has("2") && copy.enumerableKeySnapshot()->size() == 4);
  typename gea::Iterator<std::string>::template DictionaryCursor<double> cursor(table);
  table->erase("2");
  (*table)["later"] = 1;
  std::string key;
  std::vector<std::string> walked;
  while (decltype(cursor)::next(&cursor, key)) walked.push_back(key);
  assert((walked == std::vector<std::string>{"10", "directionalLightShadows", "ambientLightColor", "newProperty"}));
  gea::Dictionary<double> single;
  single["onlyLongPropertyName"] = 1;
  const auto one = single.enumerableKeySnapshot();
  single.erase("onlyLongPropertyName");
  assert(one->size() == 1 && single.enumerableKeySnapshot()->empty());
  single["nextLongPropertyName"] = 2;
  assert(single.enumerableKeySnapshot()->at(0) == "nextLongPropertyName");
}
