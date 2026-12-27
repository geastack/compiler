#include "gea_runtime.h"
#include <cassert>
#include <cstdlib>
#include <cstring>

// A buffer on loan from its host goes back exactly once: with its last view,
// or as soon as its bytes have moved somewhere else.
static int returned = 0;
static void* last = nullptr;
static void giveBack(void* block) {
  ++returned;
  last = block;
  std::free(block);
}

static gea::Ref<gea::ArrayBuffer> lend(std::size_t bytes) {
  auto* block = static_cast<std::uint8_t*>(std::malloc(bytes));
  std::memset(block, 7, bytes);
  return gea::makeRef<gea::ArrayBuffer>(gea::ArrayBuffer::Lent{}, block, bytes, &giveBack);
}

using Lanes = gea::TypedArray<std::int16_t>;

int main() {
  static_assert(sizeof(gea::ArrayBuffer) == 64 + sizeof(std::vector<std::uint8_t>) + 3 * sizeof(void*));

  for (std::size_t bytes : {std::size_t{16}, std::size_t{4096}}) {
    returned = 0;
    void* block = nullptr;
    {
      gea::Ref<Lanes> second;
      {
        auto buffer = lend(bytes);
        block = buffer->data();
        auto first = gea::makeRef<Lanes>(Lanes::fromBuffer(buffer, 0, bytes / 2));
        second = gea::makeRef<Lanes>(Lanes::fromBuffer(first->buffer(), 8, 2));
        first->setElement(4, 99.0);
      }
      assert(returned == 0 && second->data()[0] == 99 && second->data()[1] == 0x0707);
    }
    assert(returned == 1 && last == block);

    // Transferring hands the receiver a copy and the host its block.
    returned = 0;
    {
      auto buffer = lend(bytes);
      block = buffer->data();
      const auto moved = buffer->detachBytes();
      assert(returned == 1 && last == block && buffer->detached() && buffer->size() == 0);
      assert(moved.size() == bytes && moved[0] == 7 && moved[bytes - 1] == 7);
    }
    assert(returned == 1);

    // So does growing.
    returned = 0;
    {
      auto buffer = lend(bytes);
      block = buffer->data();
      const std::uint8_t more[3] = {1, 2, 3};
      buffer->insert(buffer->end(), more, more + 3);
      assert(returned == 1 && last == block && buffer->size() == bytes + 3);
      assert(buffer->data()[bytes - 1] == 7 && buffer->data()[bytes + 2] == 3);
    }
    assert(returned == 1);
  }
}
