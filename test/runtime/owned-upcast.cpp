#include "gea_runtime.h"
#include <cassert>

struct Parent { int value = 42; };
struct Child final : Parent {
  static inline int destroyed = 0;
  ~Child() { ++destroyed; }
};

int main() {
  auto child = gea::makeRef<Child>();
  auto* address = child.get();
  {
    gea::Ref<Parent> copy = child;
    assert(copy.get() == address && child.get() == address);
    assert(gea::detail::refCountsOf(address)->strong == 2);
  }
  try {
    gea::Ref<Parent> moved = std::move(child);
    assert(!child && moved.get() == address && moved->value == 42);
    assert(gea::detail::refCountsOf(address)->strong == 1);
    throw 7;
  } catch (int n) {
    assert(n == 7 && Child::destroyed == 1);
  }
  gea::Ref<Parent> absent = gea::Ref<Child>::undefined();
  gea::Ref<Parent> empty = gea::Ref<Child>{};
  assert(absent.isUndefined() && !empty && !empty.isUndefined());
}
