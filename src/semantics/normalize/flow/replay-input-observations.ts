export const sameReplayOrder = <T>(left: Iterable<T>, right: Iterable<T>): boolean => {
  const values = right[Symbol.iterator]()
  for (const item of left) {
    const next = values.next()
    if (next.done || next.value !== item) return false
  }
  return values.next().done === true
}

/** Iteration depends on the complete order. Point lookup depends on its
 * result, including a miss. The source maps are immutable during a replay. */
export const replayMapObservations = <K, V>(input: ReadonlyMap<K, V>, equal: (left: V | undefined, right: V | undefined) => boolean) => {
  const lookups = new Set<K>()
  let keysRead = false
  let valuesRead = false
  return {
    get(key: K): V | undefined {
      lookups.add(key)
      return input.get(key)
    },
    keys() {
      keysRead = true
      return input.keys()
    },
    [Symbol.iterator]() {
      keysRead = true
      valuesRead = true
      return input[Symbol.iterator]()
    },
    matches(candidate: ReadonlyMap<K, V>): boolean {
      if (keysRead && !sameReplayOrder(input.keys(), candidate.keys())) return false
      for (const key of valuesRead ? input.keys() : lookups) if (!equal(input.get(key), candidate.get(key))) return false
      return true
    }
  }
}

export const replaySetObservations = <T>(input: ReadonlySet<T>) => {
  const lookups = new Set<T>()
  let iterated = false
  return {
    has(value: T): boolean {
      lookups.add(value)
      return input.has(value)
    },
    [Symbol.iterator]() {
      iterated = true
      return input[Symbol.iterator]()
    },
    presentCount(): number {
      if (iterated) return input.size
      let count = 0
      for (const value of lookups) if (input.has(value)) count++
      return count
    },
    matches(candidate: ReadonlySet<T>): boolean {
      if (iterated && !sameReplayOrder(input, candidate)) return false
      for (const value of lookups) if (input.has(value) !== candidate.has(value)) return false
      return true
    }
  }
}
