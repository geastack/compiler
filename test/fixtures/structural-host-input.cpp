#include <functional>
#include <memory>
#include <string>

struct TestControl {
  struct State {
    bool checked = true;
    bool disabled = false;
    std::string value = "5";
    std::function<void()> callback;
  };
  std::shared_ptr<State> state;
  explicit operator bool() const { return bool(state); }
  template<class Callback> void listen(Callback handler) const {
    state->callback = [handler]() mutable { handler(); };
  }
};

TestControl toggle{std::make_shared<TestControl::State>()};
TestControl distance{std::make_shared<TestControl::State>()};
TestControl strength{std::make_shared<TestControl::State>()};

#include "structural-host-input.hpp"

int main() {
  __gea_top_level();
  if (toggle.state->checked || distance.state->value != "4" || !distance.state->disabled) return 1;
  if (!toggle.state->callback || !distance.state->callback || !strength.state->callback) return 2;
  toggle.state->checked = true;
  toggle.state->callback();
  if (distance.state->disabled) return 3;
  distance.state->value = "6";
  distance.state->callback();
  strength.state->value = "7";
  strength.state->callback();
}
