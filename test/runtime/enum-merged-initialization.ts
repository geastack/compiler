//! expect: 1 2 Last 1
//! emitted-lacks: gea::Value::box

enum State {
  First = 1,
  Alias = 2
}
const original = State
enum State {
  Last = 2,
  Repeat = First
}
console.log(State.First, State.Last, original[2], State.Repeat)
