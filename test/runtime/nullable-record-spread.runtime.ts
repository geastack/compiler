//! expect: 4 3 2
//! expect: 8 3 2
//! expect: 2
//! expect: 9
export {}

interface Override {
  strength?: number
  speed: number
}

function apply(pose: Override | null = null, speech?: { speed: number }) {
  const state = { strength: 4, speed: 1, ...speech, ...pose }
  console.log(state.strength, state.speed, Object.keys(state).length)
}

function collect(pose: Override | null) {
  const values: Record<string, number> = { speed: 2, ...pose }
  console.log(values.speed)
}

apply(null, { speed: 3 })
apply({ strength: 8, speed: 3 })
collect(null)
collect({ speed: 9 })
