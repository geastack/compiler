//! expect: 3,5 6,6
const levels: readonly (readonly [number, number])[] = [
  [4, 2],
  [5, 1]
]
function ratios(use: boolean) {
  const rows = use
    ? [
        [1, 2],
        [2, 3]
      ]
    : levels
  return rows.map(([ratio, error]) => ratio + error)
}
console.log(ratios(true).join(','), ratios(false).join(','))
