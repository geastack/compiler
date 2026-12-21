// SPDX-License-Identifier: Apache-2.0
#pragma once

// Included only after the generated program header, never in the PCH.
#if defined(GEA_SPLIT_RUNTIME) && defined(_WIN32) && defined(_MSC_VER) && defined(__clang__)
namespace gea::detail {
[[gnu::noreturn]] inline void throwBoxedImpl(Value value) {
  throw std::move(value);
}

// Multiple isolated programs can share one executable. Give the linker one
// identical, constant-initialized owner to select across their program units.
__declspec(selectany) constinit ValueThrower const throwBoxed = &throwBoxedImpl;
}
#endif
