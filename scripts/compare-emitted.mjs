// A changed hash tells us which output to review. A compiler exception or
// an input that used to emit C++ and now fails is a separate failure.
export function compareEmitted(before, after, uncertified, strict) {
  const moved = [...after.keys()].filter((file) => before.has(file) && before.get(file) !== after.get(file))
  const gained = [...after.keys()].filter((file) => !before.has(file))
  const lost = [...before.keys()].filter((file) => !after.has(file))
  const errors = []
  for (const row of uncertified.split(/\r?\n/)) {
    if (!row) continue
    const [name, reason] = row.split('\t')
    if (reason?.startsWith('threw ') || before.has(name + '.cpp')) errors.push(row)
  }
  const changed = moved.length + gained.length + lost.length > 0
  return { moved, gained, lost, errors, changed, failed: errors.length > 0 || (strict && changed) }
}
