import type { SemanticGraph } from '../../semantics/model/graph.js'
import { operandOf } from '../../semantics/model/operands.js'
import { promiseHelpers } from './promises.js'
import { errorResultShapes, errorRepresentation, errorHelpers, errorProperties, errorProtocols, errorInvocations } from './errors.js'
import { functionProperties, symbolInvocations } from './functions.js'
import { collectionHelpers, collectionProperties, collectionRepresentation, collectionProtocols } from './collections.js'
import { objectRepresentation, objectHelpers, objectProperties, objectInvocations, objectProtocols } from './objects.js'
import { mathHelpers, mathProperties, mathInvocations, mathProtocols, mathRepresentation } from './math.js'
import { stringHelpers, stringProperties } from './strings.js'
import { arrayRepresentation, arrayHelpers, arrayProperties } from './arrays.js'
import { recordRepresentation, recordHelpers, recordProperties } from './records.js'
import type { TargetRuntimeManifest } from '../../preflight/obligations.js'
import { representationKey, type Representation } from '../../representation/model.js'
import type { SealedRepresentationPlan } from '../../representation/plan.js'

// Modules expose live exports or a host factory for a single entry class.
// Calls carry an explicit receiver. There is no JS library or boxed fallback.
const spellable = (r: Representation): boolean => {
  if (
    errorRepresentation(r) ||
    collectionRepresentation(r) ||
    objectRepresentation(r) ||
    mathRepresentation(r) ||
    recordRepresentation(r) ||
    arrayRepresentation(r)
  )
    return true
  switch (r.kind) {
    case 'native-handle':
      return ['SymbolConstructor', 'ArrayConstructor', 'StringConstructor', 'Console', 'PromiseConstructor'].includes(r.protocol)
    case 'promise':
      return spellable(r.value)
    case 'dynamic':
      return r.reason === 'untyped-callable' || r.reason === 'thrown-error-carrier' || r.reason === 'declared-any-never-narrowed'
    case 'iterator':
      return spellable(r.element)
    case 'symbol':
      return true
    case 'optional':
      return spellable(r.payload)
    case 'tagged-union':
      return r.arms.every((a) => spellable(a.value))
    case 'null':
    case 'undefined':
    case 'string':
    case 'void':
    case 'class-ref':
    case 'constructor-identity':
    case 'constructor-family':
    case 'function-value-dispatch':
      return true
    case 'scalar':
      return r.domain === 'boolean' || r.domain === 'number'
    default:
      return false
  }
}

export const createLuaTargetManifest = (plan: SealedRepresentationPlan, graph: SemanticGraph): TargetRuntimeManifest => {
  const constructors = new Set<Representation>()
  for (const op of graph.operations.values()) {
    // A constructor carried into class heritage is a class table. planBody
    // verifies that its parameter never escapes the checked heritage use.
    if ((op.family === 'invocation' && op.luaTableNew) || (op.family === 'class-lifecycle' && op.event === 'evaluate-heritage')) {
      const source = operandOf(op, op.family === 'invocation' ? 'callee' : 'heritage')?.source
      const r = source?.kind === 'result' ? plan.selected.get(source.result) : undefined
      if (r?.kind === 'constructor-value-dispatch') constructors.add(r)
    }
  }
  const errors = errorResultShapes(plan.selected.values())
  const canSpell = (r: Representation) =>
    spellable(r) ||
    (r.kind === 'constructor-value-dispatch' && constructors.has(r)) ||
    (r.kind === 'native-record-ref' && errors.has(r.shapeId))
  const physicalTypes = new Set([...plan.selected.values()].filter(canSpell).map((r) => representationKey(r)))
  return {
    hasGenericCallPath: true,
    hasDynamicCallPath: true,
    functionAbis: new Set(),
    implicitConstructorAbis: new Set(),
    propertyRecipes: new Set([
      'iterator(next):get:false',
      'tagged-union:get:false',
      ...functionProperties,
      'function:get:checked-live-data',
      ...arrayProperties,
      ...objectProperties,
      ...collectionProperties,
      'promise:get:false',
      'record:get:source-prototype',
      'record:get:true',
      'record:set:true',
      'native-record-ref:get:false',
      'native-record-ref:get:true',
      'native-record-ref:set:false',
      'native-record-ref:set:true',
      ...stringProperties,
      ...errorProperties,
      ...mathProperties,
      'native-handle:get:false',
      'constructor-identity:get:false',
      'constructor-family:get:false',
      'constructor-family:set:false',
      ...recordProperties,
      'class-ref:get:false',
      'class-ref:get:true',
      'class-ref:set:true',
      'class-ref:set:false'
    ]),
    // Lua closures retain captured locals and receivers as shared upvalues.
    managedCaptures: new Set(['promise', 'iterator']),
    captureOwnershipSupport: new Set(['value', 'shared-refcount', 'managed-reference']),
    nativeProtocols: new Set([
      ...errorProtocols,
      ...mathProtocols,
      'SymbolConstructor@1',
      ...objectProtocols,
      ...collectionProtocols,
      'Console@1',
      'PromiseConstructor@1',
      'StringConstructor@1',
      'ArrayConstructor@1'
    ]),
    supportsExternalBindings: true,
    hostInvocations: new Set([
      'MapConstructor.groupBy',
      ...symbolInvocations,
      ...errorInvocations,
      ...mathInvocations,
      ...objectInvocations,
      ...['resolve', 'reject', 'all', 'race', 'allSettled', 'any'].map((k) => 'PromiseConstructor.' + k),
      ...['log', 'warn', 'error', 'trace', 'info', 'assert'].map((k) => 'Console.' + k),
      'StringConstructor.fromCharCode',
      'StringConstructor.fromCodePoint',
      'ArrayConstructor.isArray',
      'ArrayConstructor.from',
      'ArrayConstructor.of'
    ]),
    runtimeHelpers: new Set([
      ...promiseHelpers,
      ...arrayHelpers,
      ...collectionHelpers,
      ...objectHelpers,
      ...[
        'class-ref',
        'dynamic',
        'record',
        'native-record-ref',
        'tagged-union',
        'optional',
        'constant',
        'function-value-dispatch',
        'scalar',
        'string',
        'array-object',
        'constructor-family'
      ].flatMap((k) =>
        ['constructor-family', 'native-handle(ObjectConstructor)', 'constant'].map((rhs) => 'computation:instanceof:' + k + ':' + rhs)
      ),
      'control:await',
      'boundary:async-resume',
      'control:yield',
      'boundary:generator-resume',
      'boundary:exception-region',
      'allocation:array-literal:record',
      'allocation:object-literal:native-record-ref',
      'destructuring:array-pattern:record',
      'destructuring:rest-element:record',
      'destructuring:rest-element:native-record-ref',
      'destructuring:array-pattern:array-object',
      'destructuring:object-pattern:record',
      ...['array-object', 'record', 'iterator', 'string'].map((k) => 'protocol:iterator:get-iterator:' + k),
      'protocol:iterator:get-iterator:lua-StateIterable:record',
      'protocol:iterator:get-iterator:lua-Iterable:function-value-dispatch',
      'protocol:iterator:get-iterator:lua-MultiIterable:function-value-dispatch',
      'protocol:iterator:get-iterator:lua-Range:native-record-ref',
      ...['Pairs', 'PairsKey'].flatMap((kind) =>
        ['record', 'native-record-ref', 'class-ref'].map((carrier) => `protocol:iterator:get-iterator:lua-${kind}:${carrier}`)
      ),
      'protocol:iterator:next:iterator',
      'protocol:iterator:close:iterator',
      ...['number', 'boolean', 'string', 'symbol'].map((type) => 'computation:strict-equality:dynamic-' + type),
      // Literal operands are lowered directly, without a selected result in the plan.
      ...[...physicalTypes, 'scalar(number)', 'scalar(boolean)', 'string', 'null', 'undefined'].map((key) => 'computation:typeof:' + key),
      ...errorHelpers,
      ...mathHelpers,
      ...stringHelpers,
      'control:throw',
      'control:switch',
      ...[
        'optional',
        'dynamic',
        'native-record-ref',
        'tagged-union',
        'undefined',
        'null',
        'scalar',
        'string',
        'class-ref',
        'array-object',
        'record',
        'function-value-dispatch'
      ].flatMap((kind) => ['to-boolean', 'is-present', 'is-defined'].map((op) => 'conversion:' + op + ':' + kind)),
      ...recordHelpers,
      'allocation:class-constructor-object:constructor-family',
      'allocation:function-object:function-value-dispatch',
      'control:return',
      'conversion:to-boolean:scalar',
      'conversion:to-boolean:string',
      'conversion:is-present:scalar',
      'conversion:is-present:string',
      'destructuring:RequireObjectCoercible'
    ]),
    unsupportedRuntimeHelpers: new Set(),
    physicalTypes,
    spellable: canSpell,
    verifierRecipes: physicalTypes,
    emitterRecipes: physicalTypes,
    abruptEdgeHandlers: new Set(['return', 'throw', 'suspend'])
  }
}
