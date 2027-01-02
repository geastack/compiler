//! expect: 10 22
type Pair = readonly [number, number]
const palette = {
  light: [
    [1, 2],
    [3, 4]
  ],
  dark: [
    [5, 6],
    [5, 6]
  ]
} as const
const sum = ([a, b]: Pair) => a + b
const combine = ([left, right]: readonly [Pair, Pair]) => sum([left[0], right[0]]) + sum([left[1], right[1]])
console.log(combine(palette.light), combine(palette.dark))
