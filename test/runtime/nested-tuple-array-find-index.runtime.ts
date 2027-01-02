//! expect: 2 6 9 -1
export {}
const points = [
  [0, 1],
  [2, 4],
  [4, 8],
  [6, 10],
  [8, 12]
] as const
function sample(x: number) {
  const i = Math.max(
    1,
    Math.min(
      points.length - 1,
      points.findIndex((p) => p[0] > x)
    )
  )
  const prior = points[i - 1]!,
    next = points[i]!
  return prior[1] + ((next[1] - prior[1]) * (x - prior[0])) / (next[0] - prior[0])
}
console.log(
  sample(2 / 3),
  sample(3),
  sample(5),
  points.findIndex((p) => p[0] > 10)
)
