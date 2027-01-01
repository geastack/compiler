//! expect: 1 1
//! expect: 1 -1
//! expect: 2 1
//! expect: 2 -1
const nums = [1, 2]
const pairs = nums.flatMap(
  (r) =>
    [
      [r, 1],
      [r, -1]
    ] as const
)
for (const [x, y] of pairs) console.log(x, y)
