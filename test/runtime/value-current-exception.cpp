// SPDX-License-Identifier: Apache-2.0
// Compile with clang-cl /std:c++20 /EHsc /O2 /MD /DGEA_SPLIT_RUNTIME:
//   /Ycgea_runtime.h (a source containing only #include "gea_runtime.h")
//   /Yugea_runtime.h /DGEA_TEST_THROWER
//   /Yugea_runtime.h
// Link all three objects in each order. Repeat with /DGEA_TEST_SECOND_PROGRAM
// on the thrower for two isolated programs. The selected exception metadata
// must own a real Value copy. Also test the two consumers without a PCH and
// without GEA_SPLIT_RUNTIME, or /DGEA_TEST_STANDALONE as a single unit.
#include "gea_runtime.h"

#if defined(GEA_SPLIT_RUNTIME) && (!defined(GEA_TEST_THROWER) || defined(GEA_TEST_SECOND_PROGRAM))
#include "gea_runtime_owner.h"
#endif

#include <cstdio>
#include <cstdlib>
#include <exception>
#include <type_traits>

static_assert(std::is_nothrow_copy_constructible_v<gea::Value>);
static_assert(std::is_nothrow_move_constructible_v<gea::Value>);

[[noreturn]] void raiseBoxedError(bool generated);

#if defined(GEA_TEST_THROWER) || defined(GEA_TEST_STANDALONE)

[[noreturn]] void raiseBoxedError(bool generated) {
  if (generated) {
    GEA_THROW(gea::Value::box(gea::Value::Tag::Object, gea::host::createRuntimeError(
        "TypeError", gea::Optional<std::string>("captured error outlives its original handler"))));
  }
  gea::host::throwRuntimeError("TypeError", "captured error outlives its original handler");
}

#endif

#if !defined(GEA_TEST_THROWER)

// Stop before touching a stale payload if an exception lost its last owner.
static void check(bool valid, const char* message) {
  if (valid) return;
  std::fprintf(stderr, "%s\n", message);
  std::_Exit(1);
}

static void checkRethrow(bool generated, bool rejection) {
  gea::WeakRef<gea::runtime::Error> original;
  std::exception_ptr captured;
  try {
    raiseBoxedError(generated);
  } catch (const gea::Value& value) {
    original = gea::host::runtimeErrorOf(value);
    check(!original.expired(), "missing original Error");
    captured = rejection ? gea::host::PromiseConstructor::rejectionReason(value) : std::current_exception();
  }
  check(captured && !original.expired(), "current_exception lost its Error");
  for (int i = 0; i != 3; ++i) {
    try {
      std::rethrow_exception(captured);
    } catch (const gea::Value& value) {
      const auto error = gea::host::runtimeErrorOf(value);
      check(error && error.get() == original.lock().get(), "rethrow changed Error identity");
      check(error->name == "TypeError" && error->message == "captured error outlives its original handler", "wrong Error payload");
      if (i == 1) captured = std::current_exception();
    }
    check(!original.expired(), "rethrow released the captured Error");
  }
  captured = nullptr;
  check(original.expired(), "last exception_ptr did not release its Error");
}

int main() {
  for (bool generated : {false, true}) {
    checkRethrow(generated, false);
    checkRethrow(generated, true);
  }
}

#endif
