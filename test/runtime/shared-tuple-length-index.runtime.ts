//! expect: bus 3.2 3.82
//! expect: bus 23.2 23.82
//! expect: bus 40.2 40.86
const turning = [
  ['bus', 3.2, 3.82],
  ['bus', 23.2, 23.82],
  ['bus', 40.2, 40.86]
] as const
function turn(which: number) {
  const row = turning[((which % turning.length) + turning.length) % turning.length]!
  console.log(row[0], row[1], row[2])
}
turn(0)
turn(1)
turn(-1)
