//! expect-refusal: #read-only-array: a contextual array reader has an unproved mutation or escape
// JavaScript is the input under test. An evolving array has a concrete
// element type at the caller but a dynamic one in the helpers.
// Both helpers push into the caller's array. A contextual read-only view
// would lose those writes, so this call must fail the mutation proof.
/** @param {unknown[]} array */
function appendKeyParameters(array, parameters) {
  array.push(parameters.precision)
  array.push(parameters.targetCount)
  array.push(parameters.combine)
}

/** @param {unknown[]} array */
function appendKeyBooleans(array, parameters) {
  if (parameters.instancing) array.push('instancing')
  if (parameters.alphaTest) array.push(true)
  array.push(parameters.mask)
}

function buildCacheKey(parameters) {
  var array = []

  array.push(parameters.shaderID)
  array.push(parameters.customVertexShaderID)
  array.push(parameters.customFragmentShaderID)

  appendKeyParameters(array, parameters)
  appendKeyBooleans(array, parameters)

  array.push(parameters.customKey)

  return array.join()
}

console.log(
  buildCacheKey({
    shaderID: 'basic',
    customVertexShaderID: undefined,
    customFragmentShaderID: undefined,
    precision: 'highp',
    targetCount: 0,
    combine: 'multiply',
    instancing: false,
    alphaTest: true,
    mask: 5,
    customKey: undefined
  })
)
