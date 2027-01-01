interface Ledge {
  edge: readonly (readonly [x: number, y: number, out: number])[]
  side: -1 | 0 | 1
  limit?: number
}

function shade(ledges: readonly Ledge[]): void {
  for (const ledge of ledges) ledge.edge.forEach(([x, y, out]) => console.log(x, y, out))
}

function buildShade(): void {
  const profile = [
    [1, 2],
    [3, 4],
    [5, 6]
  ] as const
  const ledges: Ledge[] = []
  const up = (x: number, rows: readonly (readonly [number, number])[]): Ledge['edge'] => [
    ...rows.map(([out, y]) => [x, y, out] as const),
    [x, rows.at(-1)![1] + 1, 0]
  ]
  for (const s of [-1, 1] as const) {
    ledges.push(
      ...(s < 0
        ? [{ edge: up(-2, profile), side: 1, limit: -3 } as const]
        : [{ edge: [[2, 1, 7] as const, ...up(2, profile.slice(2))], side: -1, limit: 3 } as const])
    )
  }
  shade(ledges)
}
buildShade()

//! expect: -2 2 1
//! expect: -2 4 3
//! expect: -2 6 5
//! expect: -2 7 0
//! expect: 2 1 7
//! expect: 2 6 5
//! expect: 2 7 0
