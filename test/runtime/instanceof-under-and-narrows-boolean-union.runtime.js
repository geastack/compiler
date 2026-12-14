//! expect: probe 7|skip|none|probe 9|none

// three's `WebGLRenderer.setProgram` first replaces
// `materialProperties.lightProbeGrid` with the grid found for the object, and
// later reads it back into a local and guards the read:
//
//   const volume = materialProperties.lightProbeGrid;
//   if ( materialProperties.needsLights && volume instanceof NativeLightProbeGrid )
//     m_uniforms.probesSH.value = volume.texture;
//
// `materialProperties` reaches the function untyped, so the checker can only
// call the local `any`, and the census completes it from the stores instead:
// `boolean | Grid | null`. That writer union is the cell's storage, not the
// value at the guarded read, and it was handed out as the read's type, so
// `volume.texture` was asked of the boolean arms too and refused ("reaches an
// arm carried as scalar(boolean) with no native property recipe"). The
// instanceof is a runtime guard: the read is the grid.

class Node3 {
  constructor() {
    this.visible = true
  }
}

class Grid extends Node3 {
  /** @param {number} texture */
  constructor(texture) {
    super()
    this.texture = texture
  }
}

class Properties {
  constructor() {
    /** @type {boolean | undefined} */
    this.needsLights = undefined
    /** @type {boolean | Grid | null} */
    this.grid = null
  }
}

/** @param {Grid[]} grids @return {Grid | null} */
const findGrid = (grids) => (grids.length > 0 ? (grids[0] ?? null) : null)

/** @type {any} */
const uniforms = JSON.parse('{"probesSH":{"value":null}}')

function setProgram(properties, grids, needsLights) {
  properties.needsLights = needsLights
  if (properties.needsLights) {
    const found = findGrid(grids)
    if (properties.grid !== found) properties.grid = found
  } else if (grids.length === 0) properties.grid = false
  const volume = properties.grid
  if (properties.needsLights && volume instanceof Grid) {
    uniforms.probesSH.value = volume.texture
    return 'probe ' + String(uniforms.probesSH.value)
  }
  return properties.needsLights ? 'none' : 'skip'
}

const shared = new Properties()
console.log(
  [
    setProgram(shared, [new Grid(7)], true),
    setProgram(new Properties(), [new Grid(8)], false),
    setProgram(new Properties(), [], true),
    setProgram(shared, [new Grid(9)], true),
    setProgram(shared, [], true)
  ].join('|')
)
