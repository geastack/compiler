//! expect: cube pm cube
//! expect: pm cube
//! expect: rgba srgb rgba

// A factory function's closures with a defaulted parameter, handed out in an
// object and called through receivers the checker types `any` (as three.js's
// renderer calls `environments.get(tex, usePMREM)` and `utils.convert(f)`):
// some calls pass the argument as an untyped value, some leave it out.
function Environments(renderer) {
  let asked = 0
  function get(texture, usePMREM = false) {
    asked++
    if (texture === null) return 'none'
    return usePMREM ? 'pm' : 'cube'
  }
  function dispose() {
    asked = 0
  }
  return { get: get, dispose: dispose }
}

const NoColorSpace = ''
function Utils(gl, extensions) {
  function convert(p, colorSpace = NoColorSpace) {
    if (p === 1) return colorSpace === 'srgb' ? 'srgb' : 'rgba'
    return 'other'
  }
  return { convert: convert }
}

// @ts-ignore -- `new` on a factory that returns an object, as three does.
const environments = new Environments({})
// @ts-ignore
const utils = new Utils({}, {})

function render(material) {
  const usePMREM = material.isStandard || (material.isLambert && !material.envMap)
  return environments.get(material.envMap || material.environment, usePMREM)
}
function background(scene) {
  return environments.get(scene.background)
}

class Material {
  constructor(isStandard, envMap) {
    this.isStandard = isStandard
    this.isLambert = false
    this.envMap = envMap
    this.environment = null
  }
}
console.log(render(new Material(false, 't')), render(new Material(true, 't')), background({ background: 't' }))
const texture = JSON.parse('{"format": 1, "colorSpace": "srgb"}')
const flags = JSON.parse('{"pm": true}')
console.log(environments.get('t', flags.pm), environments.get('t', flags.none))
console.log(utils.convert(texture.format), utils.convert(texture.format, texture.colorSpace), utils.convert(1))
