type Row = { tokens: number }
type Totals = { models: Row[] }

let shownTotal = 0
function show(tokens: number): void {
  shownTotal += tokens
}

function rest(t: Totals): number {
  const shown = Math.min(2, t.models.length)
  for (let i = 0; i < shown; i++) show(t.models[i]!.tokens)
  let remaining = 0
  if (t.models.length > shown) for (let i = shown; i < t.models.length; i++) remaining += t.models[i]!.tokens
  return remaining
}

console.log('rest', rest({ models: [{ tokens: 1 }, { tokens: 2 }, { tokens: 3 }, { tokens: 4 }] }), 'shown', shownTotal)
