//! expect-refusal: merged enum declarations require shared conditional object initialization

enum State {
  First = 1
}
namespace State {
  export const Last = 2
}
console.log(State.First, State.Last)
