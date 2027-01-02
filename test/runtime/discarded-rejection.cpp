#include "gea_runtime.h"

#include <cstdio>
#include <stdexcept>
#include <string>
#include <vector>

using Work = gea::Promise<void>;
using Listener = gea::CallableObject<void(double)>;
using Source = gea::CallableObject<Work(double)>;

static std::vector<std::string> reported;
static Work current;
static int failures = 0;

static Work returnCurrent(void*, double) { return current; }

static void drain() {
  gea::detail::drainPromiseJobs();
}

static void expect(const char* name, bool holds) {
  if (holds) return;
  ++failures;
  std::fprintf(stderr, "FAIL %s\n", name);
}

static void observeCall(const Listener& listener) {
  const gea::detail::DiscardedRejectionScope scope([](const std::exception_ptr& reason) {
    try {
      std::rethrow_exception(reason);
    } catch (const std::runtime_error& error) {
      reported.push_back(error.what());
    }
  });
  listener.call(0);
}

static std::exception_ptr failure(const char* message) { return std::make_exception_ptr(std::runtime_error(message)); }

int main() {
  const Listener listener{Source{&returnCurrent, nullptr}};

  current = Work::rejected_with(failure("already rejected"));
  observeCall(listener);
  drain();
  expect("already rejected", reported == std::vector<std::string>{"already rejected"});

  reported.clear();
  current = Work();
  observeCall(listener);
  current.reject(failure("rejected later"));
  drain();
  expect("rejected later", reported == std::vector<std::string>{"rejected later"});

  reported.clear();
  current = Work();
  current.observe([] {}, [](const std::exception_ptr&) {});
  observeCall(listener);
  current.reject(failure("consumed before"));
  drain();
  expect("consumed before", reported.empty());

  reported.clear();
  current = Work();
  observeCall(listener);
  current.observe([] {}, [](const std::exception_ptr&) {});
  current.reject(failure("consumed after"));
  drain();
  expect("consumed after", reported.empty());

  reported.clear();
  current = Work();
  observeCall(listener);
  current.resolve();
  drain();
  expect("fulfilled", reported.empty());

  reported.clear();
  current = Work::rejected_with(failure("outside a scope"));
  listener.call(0);
  drain();
  expect("outside a scope", reported.empty());

  return failures;
}
