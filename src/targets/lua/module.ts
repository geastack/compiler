import type { LuaAmbientBinding, LuaReceiverFrame } from '../../semantics/lua-receiver-diagnostics.js'
import { wellKnownSymbolMemberOfKey } from '../../representation/well-known-symbols.js'
import type { LuaBundle, LuaModuleVarargs } from '../../semantics/model/lua-operators.js'
import { compactFrame } from './compact.js'
import { localDefinitionsOf } from '../../ir/body-operation-index.js'
import { operandsOfIrOperation } from '../../ir/queries.js'
import { checkedTupleTags, checkedIteratorTags, checkedMultipleFields, checkedRecordFields } from './conversions.js'
import { operatorExtensions, multiplePrelude } from './extensions.js'
import { forwardedMultiple, identityDefault } from './forwarding.js'
import { emitDelegate } from './delegation.js'
import { emitError, errorShapes, errorPreludeFor, isErrorProtocol, mappedTracebackPrelude } from './errors.js'
import {
  functionArguments,
  declaredReceiver,
  receiverPrelude,
  receiverlessPrelude,
  usesFunctionSource,
  emitFunction,
  functionPrelude,
  usesFunctionMetadata,
  withFunctionMetadata,
  usesSymbols,
  symbolPrelude
} from './functions.js'
import { protectedEntry, generatorPrelude, iteratorPrelude, iterablePrelude } from './control.js'
import { emitPromise, promisePrelude, usesPromises } from './promises.js'
import { emitCollection, collectionPreludeFor, collectionRepresentation } from './collections.js'
import { objectPrototypeMethods, emitObject, objectRuntimeNeeded, objectPreludeFor, objectRepresentation } from './objects.js'
import type { ConversionCensus } from '../../conversion/nodes.js'
import { toNumberConversion, emitMath, mathPreludeFor, mathNeedsNumberText, numberTextPrelude } from './math.js'
import { emitString, stringPreludeFor, needsNumberText } from './strings.js'
import type { ConversionRuntimeRegistry } from '../../conversion/registry.js'
import type { BindingPlacement } from '../../projection/bindings.js'
import { writeOnlyPushPacks, arrayElementReads, arrayRepresentation, emitArray, arrayPreludeFor } from './arrays.js'
import { recordRepresentation, emitRecord } from './records.js'
import { boolean, dynamicNumberAddition, numeric, primitive, dynamicTruth, luaOperator } from './operators.js'
import type { DeclarationId, FunctionId, IrValueId, RegionId, SemanticResultId } from '../../identity/ids.js'
import { declarationOfFunction, functionId, isRegionId, withoutSpecialization } from '../../identity/ids.js'
import { createLuaSourceMap, type LuaSourceMap, type LuaSourceLocator } from './source-map.js'
import type { CapabilityCertificate } from '../../ir/certificate.js'
import type { IrCertification } from '../../ir/certify.js'
import type { IrBlockId, IrBody, IrOperand, IrOperation } from '../../ir/model.js'
import type { ClassLayout } from '../../projection/classes.js'
import { representationKey, type Representation } from '../../representation/model.js'
import { mergeConversionPlanMatches } from '../../ir/merge-conversions.js'

const refuse = (detail: string): never => {
  throw new Error('Lua target: ' + detail)
}

const lexicalName = (name: string) =>
  /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) &&
  !/^(?:and|break|do|else|elseif|end|false|for|function|goto|if|in|local|nil|not|or|repeat|return|then|true|until|while|_ENV)$/.test(name)

function literalText(op: Extract<IrOperation, { kind: 'constant' }>): string {
  if (op.literal === 'undefined') return 'nil'
  if (op.literal === 'null') return 'null'
  if (op.literal === 'string') return quote(op.text)
  if (op.literal === 'boolean' && (op.text === 'true' || op.text === 'false')) return op.text
  if (op.literal === 'number') {
    const value = Number(op.text)
    if (Math.abs(value) === Infinity) return value < 0 ? '-math.huge' : 'math.huge'
    if (Number.isFinite(value)) {
      const n = String(value)
      return /[.e]/.test(n) ? n : n + '.0'
    }
  }
  return refuse('constant ' + op.literal)
}

// A module containing only single writes of non-null primitive literals
// needs neither mutable cells nor one getter closure per export. Keep the
// same read-only namespace, including pairs() and aliases of each binding.
function literalNamespace(body: IrBody, exports: ReadonlyMap<string, DeclarationId>, sourceMap?: LuaSourceMap) {
  const block = body.blocks.get(body.entry)
  if (!block || body.blocks.size !== 1 || block.terminator.kind !== 'return' || block.terminator.value) return
  const values = new Map<DeclarationId, string>()
  for (let i = 0; i < block.operations.length; i += 2) {
    const op = block.operations[i]
    const write = block.operations[i + 1]
    if (
      op?.kind !== 'constant' ||
      op.literal === 'null' ||
      op.literal === 'undefined' ||
      write?.kind !== 'binding-write' ||
      write.value.value !== op.result.id ||
      write.conversionRecipes?.length ||
      values.has(write.declaration)
    )
      return
    values.set(write.declaration, literalText(op))
  }
  const lines = ['local values = {']
  for (const [name, id] of exports) {
    const value = values.get(id)
    if (value === undefined) return
    const key = lexicalName(name) ? name : '[' + quote(name) + ']'
    lines.push((sourceMap?.declaration(id, true) ?? '') + key + ' = ' + value + ',')
  }
  return [
    ...lines,
    '}',
    'local function nextExport(_,prev) return next(values,prev) end',
    'return setmetatable({}, {__pairs=function() return nextExport,nil,nil end, __index=function(_,k) return values[k] end, __newindex=function() error("read-only module") end})'
  ]
}

interface LocalFunction {
  name: string
  definition?: string
}

// Escape control characters as three decimal digits even before another digit.
// Lua and JS strings agree on Unicode scalars, but not lone UTF-16 surrogates.
const quote = (value: string): string => {
  let text = '"'
  for (const c of value) {
    const n = c.codePointAt(0)!
    if (n >= 0xd800 && n <= 0xdfff) {
      text += '\\237\\' + (128 + ((n >> 6) & 63)) + '\\\\'.slice(0, 1) + (128 + (n & 63))
      continue
    }
    text += n < 32 ? '\\' + String(n).padStart(3, '0') : c === '"' || c === '\\' ? '\\' + c : c
  }
  return text + '"'
}

// Enum initializers write numeric reverse keys. Literal reads may already
// carry their string spelling, so use JS property keys for both operations.
const numericRecordKey = (op: IrOperation) =>
  (op.kind === 'get' || op.kind === 'set') &&
  op.receiver.representation.kind === 'native-record-ref' &&
  op.receiver.representation.native === null &&
  numeric(op.key.representation)

const supported = (r: Representation): boolean =>
  primitive(r) ||
  (r.kind === 'dynamic' && (r.reason === 'untyped-callable' || r.reason === 'declared-any-never-narrowed')) ||
  r.kind === 'symbol' ||
  collectionRepresentation(r) ||
  objectRepresentation(r) ||
  r.kind === 'native-record-ref' ||
  r.kind === 'iterator' ||
  (r.kind === 'promise' && (r.value.kind === 'void' || supported(r.value))) ||
  recordRepresentation(r) ||
  arrayRepresentation(r) ||
  r.kind === 'undefined' ||
  r.kind === 'null' ||
  r.kind === 'function-value-dispatch' ||
  r.kind === 'class-ref' ||
  r.kind === 'constructor-identity' ||
  r.kind === 'constructor-family' ||
  (r.kind === 'optional' && supported(r.payload)) ||
  (r.kind === 'tagged-union' && r.arms.every((a) => supported(a.value)))

const luaTypeTag = (x: string) => `((${x}==nil or ${x}==null) and "undefined" or type(${x})=="table" and "object" or type(${x}))`

interface Program {
  portableJumps: boolean
  isContinue?: (lineage: SemanticResultId) => boolean
  // One module write becomes a known arity once its closure is planned.
  debugCalls?: Map<DeclarationId, IrOperation | number | null>
  directSpans: ReadonlySet<IrOperation>
  typeTags: { used: boolean }
  constructors?: ReadonlyMap<DeclarationId, string>
  sourceMap?: LuaSourceMap | undefined
  ambientBindings: ReadonlyMap<DeclarationId, LuaAmbientBinding>
  ambientMemberName?: (lineage: SemanticResultId) => string | undefined
  varargs: LuaModuleVarargs | undefined
  classes: ReadonlyMap<DeclarationId, ClassLayout>
  placements: ReadonlyMap<DeclarationId, BindingPlacement>
  globals: ReadonlyMap<DeclarationId, string>
  scriptKeys?: ReadonlySet<string>
  captures: ReadonlyMap<IrBody, DeclarationId[]>
  registry: ConversionRuntimeRegistry
  conversions: ConversionCensus
  errorShapes: ReadonlySet<string>
  functionSource: boolean
  metadata: boolean
  objects: boolean
  trackReceivers: boolean
  extensions: ReturnType<typeof operatorExtensions>
  pushPacks: ReadonlyMap<IrOperation, IrOperand>
  tstlPromises: boolean
  tstlTables: boolean
  arrayLiteral?: (lineage: SemanticResultId) => boolean
  receiverFrame?: (site: SemanticResultId | { method: DeclarationId }) => LuaReceiverFrame | undefined
  factory?: IrOperation
}

// A binding cell belongs to the defining frame, even when only a closure reads it.
function storageOwnedBy(placement: BindingPlacement | undefined, body: IrBody) {
  const storage = placement?.storage
  return (storage?.kind === 'local' || storage?.kind === 'region') && storage.owner === body.sourceOwner
}
const planBody = (
  body: IrBody,
  program: Program,
  method: boolean,
  functions: ReadonlyMap<FunctionId, IrBody>,
  outer: ReadonlyMap<DeclarationId, string> = new Map(),
  depth = 0,
  home?: ClassLayout,
  localFunction?: LocalFunction
): string[] => {
  if (depth > 32) refuse('excessive closure nesting')
  const args = body.abi?.parameters ?? []
  const ids = new Map<IrValueId, string>()
  const cells = new Map<DeclarationId, string>()
  // A local without an initializer can be used solely by a nested body.
  // Reserve its nil cell in the owning frame even if no IR write survives.
  for (const id of program.captures.get(body) ?? []) cells.set(id, 'c' + depth + '_' + cells.size)
  const definitions = localDefinitionsOf(body)
  let counts: Map<IrValueId, number> | undefined
  const usedOnce = (id: IrValueId) => {
    if (!counts) {
      counts = new Map()
      for (const block of body.blocks.values())
        for (const op of [...block.operations, block.terminator])
          for (const arg of operandsOfIrOperation(op)) counts.set(arg.value, (counts.get(arg.value) ?? 0) + 1)
    }
    return counts.get(id) === 1
  }
  // A constructor parameter can supply the base of a class expression
  // without admitting arbitrary dynamic construction. Prove the unaliased
  // parameter -> local cell -> heritage path in a straight-line factory.
  let checkedHeritage: IrValueId | undefined
  const heritageParameter = (ordinal: number) => {
    if (checkedHeritage || body.blocks.size !== 1) return false
    const block = body.blocks.get(body.entry)!
    if (block.terminator.kind !== 'return') return false
    const parameter = block.operations.find((op) => op.kind === 'parameter' && op.ordinal === ordinal)
    if (parameter?.kind !== 'parameter' || !usedOnce(parameter.result.id)) return false
    const write = block.operations.find((op) => op.kind === 'binding-write' && op.value.value === parameter.result.id)
    if (write?.kind !== 'binding-write' || program.captures.get(body)?.includes(write.declaration)) return false
    let read: IrValueId | undefined
    for (const op of block.operations) {
      if ((op.kind === 'binding-write' || op.kind === 'binding-renew') && op.declaration === write.declaration && op !== write) return false
      if (op.kind === 'binding-read' && op.declaration === write.declaration) {
        if (read || !usedOnce(op.result.id)) return false
        read = op.result.id
      }
    }
    if (!read || !block.operations.some((op) => op.kind === 'allocate-constructor' && op.heritage?.value === read)) return false
    checkedHeritage = read
    return true
  }
  if (
    (!body.abi && !isRegionId(body.sourceOwner)) ||
    args.some((p, index) => !supported(p.value) && !(p.value.kind === 'constructor-value-dispatch' && heritageParameter(index))) ||
    (body.abi && body.abi.result.kind !== 'void' && !supported(body.abi.result))
  )
    refuse('unsupported method ABI')
  const keys = new Map<IrValueId, string>()
  const inlineTags = program.tstlTables ? new Set<IrValueId>() : undefined
  const labels = new Map(body.blockOrder.map((id, i) => [id, 'b' + i]))
  for (const [id] of body.values) ids.set(id, 'v' + ids.size)
  const value = (op: IrOperand) => ids.get(op.value) ?? refuse('unknown SSA value')
  const renewed = new Set<DeclarationId>()
  const localName = (id: DeclarationId) => cells.get(id) ?? outer.get(id) ?? program.globals.get(id) ?? refuse('nonlocal binding')
  const cell = (id: DeclarationId) => localName(id) + (renewed.has(id) ? '.value' : '')
  const label = (id: IrBlockId) => labels.get(id) ?? refuse('unknown block')
  let continuationCount = 0
  for (const block of body.blocks.values()) {
    const term = block.terminator
    if (term.kind === 'jump' && term.lineage && program.isContinue?.(term.lineage) && labels.get(term.target)?.startsWith('b'))
      labels.set(term.target, '__continue' + continuationCount++)
    for (const op of block.operations) {
      if (op.kind === 'constant' && op.literal === 'string') keys.set(op.result.id, op.text)
      if (inlineTags && op.kind === 'compute' && op.form === 'equality' && op.operands.length === 2) {
        for (const [index, operand] of op.operands.entries()) {
          const producer = definitions.get(operand.value)
          if (producer?.kind !== 'compute' || producer.form !== 'typeof') continue
          const other = definitions.get(op.operands[1 - index]!.value)
          if (other?.kind === 'constant' && other.literal === 'string') inlineTags.add(operand.value)
        }
      }
      if (op.kind === 'binding-renew') renewed.add(op.declaration)
      if (
        (op.kind === 'binding-write' || (op.kind === 'binding-read' && storageOwnedBy(program.placements.get(op.declaration), body))) &&
        !cells.has(op.declaration) &&
        !outer.has(op.declaration)
      ) {
        if (program.globals.has(op.declaration)) continue
        cells.set(op.declaration, 'c' + depth + '_' + cells.size)
      }
    }
  }
  const arrayElements = arrayElementReads(body, keys)
  const loopCloses = (body.iteratorCloseRegions ?? []).filter((region) => {
    const acquisition = definitions.get(region.iterator.value)
    return region.bodyEntry !== null && acquisition?.kind === 'get-iterator' && acquisition.method !== null
  })
  const guarded = body.tryRegions.length > 0 || loopCloses.length > 0
  // Promise resolution accepts one value. Unpacking here would silently
  // discard every tuple element after the first in the coroutine wrapper.
  const unpackReturn = program.extensions.multiple && !body.async
  const receivesVarargs = isRegionId(body.sourceOwner) && program.varargs?.modules.has(body.sourceOwner)
  const forwarding = !guarded && unpackReturn ? forwardedMultiple(body, program.captures.get(body), usedOnce) : undefined
  const unchanged = !guarded && args.length ? identityDefault(body, usedOnce) : undefined
  const forwardsVarargs = (operand: IrOperand) => {
    if (operand === forwarding?.argument) return true
    if (!receivesVarargs || guarded) return false
    const pack = definitions.get(operand.value)
    const spread = pack?.kind === 'allocate-array-object' && pack.elements.length === 1 ? pack.elements[0] : undefined
    const read = spread?.kind === 'spread' && spread.from === 0 ? definitions.get(spread.value.value) : pack
    return read?.kind === 'binding-read' && !!program.varargs?.bindings.has(read.declaration)
  }
  const lines: string[] = guarded ? ['local blocks = {}'] : []
  const mark = program.sourceMap?.statements(lines)
  // All storage precedes the first label so jumps cannot enter a local scope.
  // Reserve registers for helper expressions and give each oversized invocation
  // its own spill table. Cells get priority so ordinary closures never retain
  // the frame's temporary values. Distinct depths must not shadow outer cells.
  const budget = 190 - args.length
  const compact =
    !guarded && !program.sourceMap?.debugName && !program.tstlTables && !forwarding && !program.extensions.multiple
      ? compactFrame(body)
      : undefined
  const homes = compact?.registers ?? ids
  const registers = new Map([...homes.values()].map((name) => [name, name]))
  if (registers.size + cells.size <= budget) {
    if (registers.size || cells.size) lines.push('local ' + [...registers.values(), ...cells.values()].join(','))
  } else {
    if (budget < 1) refuse('too many Lua function parameters')
    const locals: string[] = []
    const frame = '__spill' + depth
    let slot = 0
    const allocate = <K>(names: Map<K, string>) => {
      for (const [id, name] of names) {
        if (locals.length < budget - 1) locals.push(name)
        else names.set(id, frame + '[' + ++slot + ']')
      }
    }
    allocate(cells)
    allocate(registers)
    lines.push('local ' + frame + ' = {}')
    if (locals.length) lines.push('local ' + locals.join(','))
  }
  for (const [id, name] of homes) ids.set(id, registers.get(name)!)
  if (compact) for (const [id, target] of compact.omit) ids.set(id, ids.get(target)!)
  for (const id of renewed) lines.push(localName(id) + '={}')
  // Keep the iteration cell alive across renewals. Two functions created
  // in the same iteration must still see mutations from each other.
  const nestedClosure = (nested: IrBody, takesSelf: boolean, local?: LocalFunction) => {
    const scope = new Map([...outer, ...cells])
    const names: string[] = [],
      refs: string[] = []
    for (const id of renewed) {
      const name = 'r' + depth + '_' + names.length
      names.push(name)
      refs.push(localName(id))
      scope.set(id, name + '.value')
    }
    const fn = planBody(
      nested,
      program,
      takesSelf,
      functions,
      scope,
      depth + 1,
      nested.facts?.capturedReceiver ? home : undefined,
      local
    ).join('\n')
    const wrapped = program.trackReceivers && takesSelf ? 'withReceiver(' + fn + ')' : fn
    return names.length ? '(function(' + names.join(',') + ') return ' + wrapped + ' end)(' + refs.join(',') + ')' : wrapped
  }
  const checkAssertion = (operand: IrOperand, target: Representation) => {
    const source = operand.representation
    if ((source.kind === 'record' && target.kind === 'array-object') || (source.kind === 'array-object' && target.kind === 'record')) {
      const producer = definitions.get(operand.value)
      if (producer?.kind !== 'call' || (source.kind === 'record' && producer.luaOperator?.name !== 'MultiFunction')) return false
      const tags = source.kind === 'array-object' ? checkedTupleTags(source, target) : checkedTupleTags(target, source)
      if (!tags || !program.registry.recasting(source, target)?.materializer.domain.startsWith('lua-tag:multiple:')) return false
      const name = value(operand)
      const tests = tags.map((tag, i) => 'type(' + name + '[' + i + '])~=' + quote(tag))
      lines.push(
        'if not array.isArray(' +
          name +
          ') or ' +
          name +
          '.length~=' +
          tags.length +
          ' or ' +
          tests.join(' or ') +
          ' then error("Invalid multiple return tuple",0) end'
      )
      return true
    }
    const tags = checkedIteratorTags(operand.representation, target)
    if (tags && program.registry.recasting(operand.representation, target)?.materializer.id === 'lua-check-yield') {
      const closure = definitions.get(operand.value)
      if (closure?.kind !== 'allocate-callable') return false
      const nested = functions.get(closure.functionId)
      if (
        !nested ||
        ![...nested.blocks.values()].some((b) =>
          b.operations.some((op) => op.kind === 'call' && op.luaOperator?.name === 'MultiFunction' && op.luaOperator.spread)
        )
      )
        return false
      // Only a freshly returned closure may acquire this boundary. Do
      // not wrap an alias already visible to the source program.
      if (!usedOnce(operand.value)) return false
      const name = value(operand)
      const checks = tags.map((tag, i) => 'type(a[' + (i + 1) + '])~=' + quote(tag))
      lines.push(
        name +
          '=(function(step) return function() local a=table.pack(step()); if a[1]==nil then return nil end; if a.n~=' +
          tags.length +
          ' or ' +
          checks.join(' or ') +
          ' then error("Invalid iterator tuple",0) end; return table.unpack(a,1,a.n) end end)(' +
          name +
          ')'
      )
      return true
    }
    const packed = checkedMultipleFields(source, target)
    if (packed && program.registry.recasting(source, target)?.materializer.domain.startsWith('lua-tag:multiple-fields:')) {
      const producer = definitions.get(operand.value)
      if (
        producer?.kind !== 'call' ||
        producer.luaOperator?.name !== 'MultiFunction' ||
        producer.luaOperator.spread ||
        target.kind !== 'record' ||
        producer.arguments.length !== target.fields.length
      )
        return false
      for (const check of packed)
        lines.push(
          'if type(' + value(operand) + '[' + check.key + '])~="' + check.tag + '" then error("Invalid multiple return value",0) end'
        )
      return true
    }
    const checks = checkedRecordFields(operand.representation, target)
    if (checks) {
      for (const check of checks)
        lines.push(
          'if type(rawget(' +
            value(operand) +
            ',' +
            quote(check.key) +
            '))~="' +
            check.tag +
            '" then error("Expected ' +
            check.tag +
            '") end'
        )
      return true
    }
    if (operand.representation.kind !== 'dynamic') return false
    if (target.kind === 'undefined' || target.kind === 'null') {
      lines.push(
        'if ' + value(operand) + '~=' + (target.kind === 'null' ? 'null' : 'nil') + ' then error("Expected ' + target.kind + '") end'
      )
      return true
    }
    const payload = target.kind === 'optional' ? target.payload : target
    if (
      operand.representation.reason === 'declared-any-never-narrowed' &&
      payload.kind === 'array-object' &&
      !payload.recursive &&
      payload.extension === null &&
      payload.element.kind === 'dynamic' &&
      payload.element.reason === 'declared-any-never-narrowed'
    ) {
      const input = value(operand)
      const guard = target.kind === 'optional' ? input + '~=' + (target.absence === 'null' ? 'null' : 'nil') + ' and ' : ''
      lines.push('if ' + guard + 'not array.isArray(' + input + ') then error("Expected array") end')
      return true
    }
    const tag =
      payload.kind === 'scalar'
        ? payload.domain
        : payload.kind === 'string'
          ? 'string'
          : (payload.kind === 'dynamic' && payload.reason === 'untyped-callable') ||
              (payload.kind === 'function-value-dispatch' && program.registry.functionValueDispatchMaterializer(payload.abi))
            ? 'function'
            : null
    if (tag !== 'number' && tag !== 'boolean' && tag !== 'string' && tag !== 'function') return false
    const guard = target.kind === 'optional' ? value(operand) + '~=' + (target.absence === 'null' ? 'null' : 'nil') + ' and ' : ''
    lines.push('if ' + guard + 'type(' + value(operand) + ')~="' + tag + '" then error("Expected ' + tag + '") end')
    return true
  }
  // Lua 5.0/5.1 have no goto. Dispatch one block per iteration and
  // preserve the same phi moves and continue destinations as direct jumps.
  const portable = program.portableJumps && !guarded
  const entryKind = body.blocks.get(body.entry)?.terminator.kind
  const dispatch = portable && (body.blockOrder.length > 1 || (entryKind !== 'return' && entryKind !== 'throw'))
  const pc = '__continue' + depth
  // Only direct Lua control flow can fall through. Guarded blocks return
  // a continuation, and mapped programs retain their statement boundaries.
  const direct = !guarded && !portable && !program.sourceMap && !unchanged
  const targets = new Set<IrBlockId>()
  const labelLines = new Map<number, IrBlockId>()
  let following: IrBlockId | undefined
  // Move all incoming phi values simultaneously, including back edges.
  function edge(from: IrBlockId, to: IrBlockId, fall = false): string {
    const assignments = body.blocks.get(to)!.operations.flatMap((op) => {
      if (op.kind !== 'phi') return []
      const arm = op.incoming.find((item) => item.block === from) ?? refuse('missing phi input')
      return [{ dest: ids.get(op.result.id)!, source: value(arm.value) }]
    })
    const moves = assignments.length
      ? assignments.map((a) => a.dest).join(',') + ' = ' + assignments.map((a) => a.source).join(',') + '; '
      : ''
    if (fall && direct && to === following) return moves
    targets.add(to)
    return moves + (guarded ? 'return ' + quote(label(to)) : dispatch ? pc + ' = ' + quote(label(to)) : 'goto ' + label(to))
  }
  const fallthrough =
    body.blockOrder[0] === body.entry && (!program.sourceMap || (body.blockOrder.length === 1 && !program.sourceMap.debugName))
  const straight = fallthrough && body.blockOrder.length === 1 && (entryKind === 'return' || entryKind === 'throw')
  if (dispatch) lines.push('local ' + pc + ' = ' + quote(label(body.entry)), 'while true do')
  else if (!guarded && !portable && !fallthrough) lines.push('goto ' + label(body.entry))
  let firstBlock = true
  if (!fallthrough) targets.add(body.entry)
  blocks: for (const [index, id] of body.blockOrder.entries()) {
    following = body.blockOrder[index + 1]
    if (unchanged && (id === unchanged.term.whenTrue || id === unchanged.term.whenFalse)) continue
    const block = body.blocks.get(id)!
    let returnedCall: string | undefined
    let returnedLiteral: string | undefined
    let inverted: IrOperand | undefined
    if (dispatch) {
      lines.push((firstBlock ? 'if ' : 'elseif ') + pc + ' == ' + quote(label(id)) + ' then')
      firstBlock = false
    } else if (!portable && (guarded || !straight)) {
      if (direct) labelLines.set(lines.length, id)
      lines.push(guarded ? 'blocks.' + label(id) + ' = function(caught)' : '::' + label(id) + '::')
    }
    for (const op of block.operations) {
      if (op === unchanged?.test || forwarding?.skip.has(op)) continue
      mark?.(op)
      const rawPush = program.pushPacks.get(op)
      if (rawPush && op.kind === 'allocate-array-object') {
        lines.push(ids.get(op.result.id)! + ' = array.append(array.new(),' + value(rawPush) + ',0,true)')
        continue
      }
      // Object.assign can add named fields outside the typed array element
      // carrier. Validate the stored value after the read, before any use.
      const field = op.conversionRecipes?.length === 1 ? op.conversionRecipes[0] : undefined
      if (
        op.kind === 'get' &&
        ((op.receiver.representation.kind === 'dynamic' &&
          op.receiver.representation.reason === 'declared-any-never-narrowed' &&
          op.result.representation.kind === 'function-value-dispatch') ||
          op.receiver.representation.kind === 'array-object' ||
          op.receiver.representation.kind === 'class-ref' ||
          op.receiver.representation.kind === 'record' ||
          (op.receiver.representation.kind === 'native-record-ref' && op.receiver.representation.native === null)) &&
        op.key.representation.kind === 'string' &&
        field?.role === 'field-read' &&
        field.source.kind === 'dynamic' &&
        field.source.reason === 'declared-any-never-narrowed' &&
        representationKey(field.target) === representationKey(op.result.representation) &&
        !program.registry.staticRecipe(field.source, field.target)
      ) {
        const slot = { value: op.result.id, representation: field.source }
        const receiver = value(op.receiver),
          key = value(op.key)
        const get = op.receiver.representation.kind === 'dynamic' ? 'object.dynamicGet' : 'object.get'
        lines.push(value(slot) + ' = ' + (program.objects ? get + '(' + receiver + ',' + key + ')' : receiver + '[' + key + ']'))
        if (!checkAssertion(slot, field.target)) return refuse('unsupported field conversion')
        continue
      }
      let multiCheck: string | undefined
      for (const r of op.conversionRecipes ?? []) {
        if (program.registry.staticRecipe(r.source, r.target)) continue
        // dynamicNumberAddition emits a primitive tag test. Its arms yield
        // exactly string concatenation or numeric addition.
        if (
          op.kind === 'compute' &&
          r.role === 'compute-result' &&
          dynamicNumberAddition(op) &&
          r.source.kind === 'dynamic' &&
          r.source.reason === 'opt-in-fallback' &&
          representationKey(r.target) === representationKey(op.result.representation)
        )
          continue
        if (
          op.kind === 'call' &&
          (op.callee.representation.kind === 'dynamic' ||
            (op.target?.kind === 'direct' &&
              op.callee.representation.kind === 'function-value-dispatch' &&
              op.callee.representation.abi.result.kind === 'dynamic')) &&
          op.luaMultiResult &&
          op.luaMultiResult.arity !== null &&
          r.role === 'call-result' &&
          r.source.kind === 'dynamic' &&
          op.result?.representation.kind === 'array-object' &&
          representationKey(op.result.representation.element) === representationKey(r.target)
        ) {
          const tag = r.target.kind === 'scalar' ? r.target.domain : r.target.kind
          if (tag !== 'number' && tag !== 'boolean' && tag !== 'string') return refuse('uncheckable Lua multiple result element')
          multiCheck = tag
          continue
        }
        if (
          op.kind === 'define-own-property' &&
          r.role === 'field-write' &&
          representationKey(r.source) === representationKey(op.value.representation) &&
          checkAssertion(op.value, r.target)
        )
          continue
        // The prototype never invokes its callback on an empty literal.
        // Require the same SSA receiver and verify emptiness after evaluating
        // all arguments before relying on this fact.
        if (
          op.kind === 'call' &&
          (r.role === 'prototype-callback' || r.role === 'prototype-result') &&
          op.thisArgument?.representation.kind === 'array-object'
        ) {
          const receiver = op.thisArgument
          const array = definitions.get(receiver.value)
          const getter = definitions.get(op.callee.value)
          if (
            array?.kind === 'allocate-array-object' &&
            array.elements.length === 0 &&
            getter?.kind === 'get' &&
            getter.receiver.value === receiver.value &&
            ['map', 'filter', 'every', 'some', 'forEach'].includes(keys.get(getter.key.value) ?? '')
          ) {
            lines.push('if ' + value(receiver) + '.length~=0 then error("Expected empty callback receiver") end')
            continue
          }
        }
        // An empty collection initializer never runs the per-element
        // seed conversion. Check the SSA definition and enforce that
        // it has not been mutated between allocation and construction.
        if (
          op.kind === 'construct' &&
          r.role === 'collection-seed' &&
          op.arguments.length === 1 &&
          op.callee.representation.kind === 'native-handle' &&
          collectionRepresentation(op.callee.representation)
        ) {
          const seed = op.arguments[0]!
          const literal = definitions.get(seed.value)
          if (literal?.kind === 'allocate-array-object' && literal.elements.length === 0) {
            lines.push('if ' + value(seed) + '.length~=0 then error("Expected empty collection initializer") end')
            continue
          }
        }
        // A race over the empty tuple has no completion to convert.
        if (
          op.kind === 'call' &&
          r.role === 'host-promise-completion' &&
          r.source.kind === 'undefined' &&
          r.target.kind === 'void' &&
          r.target.bottom &&
          op.thisArgument?.representation.kind === 'native-handle' &&
          op.thisArgument.representation.protocol === 'PromiseConstructor' &&
          op.arguments.length === 1
        ) {
          const method = definitions.get(op.callee.value)
          const items = definitions.get(op.arguments[0]!.value)
          if (
            method?.kind === 'get' &&
            keys.get(method.key.value) === 'race' &&
            items?.kind === 'allocate-array-object' &&
            items.elements.length === 0
          ) {
            lines.push('if ' + value(op.arguments[0]!) + '.length~=0 then error("Expected empty tuple") end')
            continue
          }
        }
        refuse('conversion in ' + op.kind)
      }
      const resultExpression = (call: string) => {
        if (op.kind !== 'call' || !op.luaMultiResult) return call
        if (!multiCheck) return 'packMultiple(' + call + ')'
        const n = op.luaMultiResult.arity
        if (n === null) return refuse('multiple result arity required')
        return (
          '(function(...) if select("#",...)~=' +
          n +
          ' then error("Invalid multiple return count",0) end; for i=1,' +
          n +
          ' do if type((select(i,...)))~=' +
          quote(multiCheck) +
          ' then error("Invalid multiple return value",0) end end; return packMultiple(...) end)(' +
          call +
          ')'
        )
      }
      const put = (expr: string) => {
        if (!('result' in op) || !op.result) return refuse('missing operation result')
        if (compact?.constants.has(op.result.id)) {
          ids.set(op.result.id, expr)
          return
        }
        if (compact?.omit.has(op.result.id)) return
        const data = compact?.groups.get(op)
        if (data) {
          const fields = data.map((d) => {
            const key = keys.get(d.key.value)!
            const name = lexicalName(key) && value(d.key) === quote(key) ? key : '[' + value(d.key) + ']'
            return name + '=' + value(d.value)
          })
          expr = '{' + fields.join(',') + '}'
          if (program.objects) expr = 'object.data(' + expr + ',{' + data.map((d) => value(d.key)).join(',') + '})'
        }
        lines.push(ids.get(op.result.id)! + ' = ' + expr)
      }
      // Source globals share a private table with declared global var cells.
      // Keep host globals out of property lookup, including computed names.
      if (
        (op.kind === 'get' || op.kind === 'set' || op.kind === 'has-property') &&
        definitions.get(op.receiver.value)?.kind === 'global-this'
      ) {
        const name = keys.get(op.key.value)
        if (name === undefined) return refuse('computed realm property')
        const slot = (program.scriptKeys?.has(name) ? '_ENV[' : 'realm[') + quote(name) + ']'
        if (op.kind === 'get') put(slot)
        else if (op.kind === 'has-property') put('realmKeys[' + quote(name) + '] == true or ' + slot + ' ~= nil')
        else {
          lines.push('realmKeys[' + quote(name) + '] = true')
          lines.push(slot + ' = ' + value(op.value))
          if (op.result) put('realm')
        }
        continue
      }
      // Destructuring and optional chains can project a non-nullable
      // payload only after the presence guard. False and zero are present.
      if (op.kind === 'compute' && (op.form === 'require-object-coercible' || op.form === 'require-iterable-present')) {
        const input = op.operands[0] ?? refuse('missing presence operand')
        const v = value(input)
        lines.push('if ' + v + '==nil or ' + v + '==null then error("Cannot destructure null or undefined") end')
        put(v)
        continue
      }
      if (program.extensions.emit(op, value, put, lines)) continue
      const keyOf = (operand: IrOperand) => keys.get(operand.value)
      const storage = op.kind === 'binding-read' ? program.placements.get(op.declaration)?.storage : undefined
      if (op.kind === 'call' && op.callee.representation.kind === 'undefined' && !op.target && !op.argumentsAreSpread) {
        // A proven missing method still evaluates its arguments, then throws
        // at the invocation. Keep Lua's own nil-call error in table mode.
        if (program.tstlTables) {
          const call = '(' + value(op.callee) + ')(' + op.arguments.map(value).join(',') + ')'
          if (op.result) put(call)
          else lines.push('do ' + call + ' end')
        } else lines.push('error("Value is not callable")')
        continue
      }
      if (op.kind === 'call' && op.callee.representation.kind === 'dynamic') {
        if (
          !['declared-any-never-narrowed', 'untyped-callable'].includes(op.callee.representation.reason) ||
          op.target ||
          op.argumentsAreSpread ||
          (op.receiver &&
            (op.receiver.value !== op.thisArgument?.value ||
              (op.receiver.representation.kind !== 'keyed-collection' &&
                (op.receiver.representation.kind !== 'dynamic' || op.receiver.representation.reason !== 'declared-any-never-narrowed')))) ||
          (op.result && op.result.representation.kind !== 'dynamic' && op.result.representation.kind !== 'void' && !multiCheck)
        )
          return refuse('unsupported dynamic call frame')
        const fn = value(op.callee)
        // Preserve the original method identity across the SSA lookup.
        // Lua otherwise reports the private dispatch parameter "f".
        if (program.tstlTables && op.receiver) {
          const method = definitions.get(op.callee.value)
          const key = method?.kind === 'get' && method.receiver.value === op.receiver.value ? keyOf(method.key) : undefined
          if (key !== undefined)
            lines.push('if ' + fn + '==nil then error(' + quote("attempt to call a nil value (method '" + key + "')") + ',0) end')
        }
        // In table compatibility mode a missing member should produce
        // the host's own nil-call error at the invocation point.
        lines.push(
          'if ' + (program.tstlTables ? fn + '~=nil and ' : '') + 'type(' + fn + ')~="function" then error("Value is not callable") end'
        )
        // A lexical alias gives Lua's debugger the original callee name.
        // Only bypass dispatch for a single, fixed receiver-free closure.
        if (program.debugCalls && !op.thisArgument && !op.receiver && !op.luaMultiResult) {
          const read = definitions.get(op.callee.value)
          if (read?.kind === 'binding-read') {
            const arity = program.debugCalls.get(read.declaration)
            const name = typeof arity === 'number' && program.sourceMap?.debugName?.(read.declaration)
            if (typeof arity === 'number' && name && lexicalName(name) && !/^(?:v|__spill)\d+$/.test(name)) {
              const args = op.arguments.map((arg, i) => {
                const input = definitions.get(arg.value)
                const literal = input?.kind === 'convert' ? definitions.get(input.source.value) : input
                if (literal?.kind !== 'constant' || literal.literal !== 'number') return value(arg)
                const n = Number(literal.text)
                if (!Number.isSafeInteger(n) || Object.is(n, -0)) return value(arg)
                // Lua integers can overflow. Only parameters outside the
                // physical frame are guaranteed unobservable in arithmetic.
                return String(n) + (i < arity ? '.0' : '')
              })
              lines.push('do local ' + name + ' = ' + fn)
              const call = name + '(' + args.join(',') + ')'
              if (op.result) put(call)
              else lines.push(call)
              lines.push('end')
              continue
            }
          }
        }
        const frame = program.receiverFrame?.(op.lineage)
        const self = frame === 'realm' ? 'realm' : op.thisArgument ? value(op.thisArgument) : 'nil'
        const call =
          frame === 'absent'
            ? 'invokeReceiverless(' + [fn, ...op.arguments.map(value)].join(',') + ')'
            : 'invokeWithReceiver(' + [fn, self, ...op.arguments.map(value)].join(',') + ')'
        if (op.result) put(resultExpression(call))
        else lines.push(call)
        continue
      }
      // Explicit .call and .apply forward to the original closure. The
      // receiver's type must never select a String/Array/etc. intrinsic.
      if (op.kind === 'call' && op.forwardedBuiltin && op.callee.representation.kind === 'function-value-dispatch') {
        if (op.builtinShadowGuard || op.stockArrayPushApply || op.argumentsAreSpread) return refuse('unsupported forwarded builtin')
        const frame = op.callee.representation.abi
        if (frame.receiver && (!op.receiver || representationKey(op.receiver.representation) !== representationKey(frame.receiver)))
          return refuse('incompatible forwarded receiver')
        const args = functionArguments(op, value, refuse, forwardsVarargs)
        const self = op.receiver ?? op.thisArgument
        const call = 'invokeWithReceiver(' + [value(op.callee), self ? value(self) : 'nil', ...args].join(',') + ')'
        if (op.result) put(call)
        else lines.push(call)
        continue
      }
      if (emitError(op, value, keyOf, put, lines, refuse, storage, program.errorShapes, program.tstlTables ? definitions : undefined))
        continue
      if (emitDelegate(op, value, keyOf, put, lines, refuse)) continue
      if (emitFunction(op, value, keyOf, put, lines, refuse)) continue
      if (emitPromise(op, value, keyOf, put, lines, refuse, program.tstlPromises)) continue
      if (emitCollection(op, value, keyOf, put, lines, refuse, storage)) continue
      if (
        op.kind === 'allocate-record' &&
        !op.ordinaryObjectPrototype &&
        !op.objectRest &&
        op.result.representation.kind === 'record' &&
        op.fields.every((f, i) => f.key === String(i))
      ) {
        const literal =
          'array.literal({length=' + op.fields.length + '.0,' + op.fields.map((f, i) => '[' + i + ']=' + value(f.value)).join(',') + '})'
        put(program.arrayLiteral?.(op.lineage) ? 'array.sequence(' + literal + ')' : literal)
        continue
      }
      if (
        emitObject(
          op,
          value,
          keyOf,
          put,
          lines,
          refuse,
          quote,
          program.objects,
          (id) => {
            const nested = functions.get(id) ?? refuse('missing accessor')
            return nestedClosure(nested, true)
          },
          body
        )
      )
        continue
      if (emitMath(op, value, keyOf, put, lines, refuse, storage)) continue
      if (op.kind === 'call' && op.thisArgument?.representation.kind === 'dynamic') {
        // A source assertion on the method base creates a checked value
        // while the JS receiver still cites the unconverted operand.
        const get = definitions.get(op.callee.value)
        if (get?.kind === 'get' && get.receiver.representation.kind === 'string') {
          const cast = definitions.get(get.receiver.value)
          if (
            cast?.kind === 'convert' &&
            cast.source.value === op.thisArgument.value &&
            emitString({ ...op, thisArgument: get.receiver }, value, keyOf, put, lines, refuse)
          )
            continue
        }
      }
      if (op.kind === 'compute' && program.directSpans.has(op)) {
        put(value(op.operands[0]!))
        continue
      }
      if (emitString(op, value, keyOf, put, lines, refuse, program.tstlTables)) continue
      if (emitArray(op, value, keyOf, put, lines, refuse, quote, arrayElements, program.tstlTables, program.arrayLiteral)) continue
      if (
        emitRecord(
          op,
          value,
          keyOf,
          put,
          lines,
          refuse,
          quote,
          !!compact?.groups.has(op) || ('result' in op && !!op.result && !!compact?.omit.has(op.result.id))
        )
      )
        continue
      switch (op.kind) {
        case 'get-iterator': {
          const source = value(op.receiver)
          if (op.protocol !== 'iterator') return refuse('iteration protocol ' + op.protocol)
          if (op.luaIteration === 'Range') put(source)
          else if (op.luaIteration === 'StateIterable') {
            const r = op.receiver.representation
            if (
              r.kind !== 'record' ||
              r.fields.length !== 3 ||
              r.fields[0]?.value.kind !== 'function-value-dispatch' ||
              r.fields[0].value.abi.parameters.length !== 2 ||
              op.result.representation.kind !== 'iterator' ||
              representationKey(r.fields[0].value.abi.result) !== representationKey(op.result.representation.element)
            )
              return refuse('Lua iterator state requires matching typed step and yield')
            put(
              '(function(t) local f,s,k=t[0],t[1],t[2];return {next=function() k=f(s,k); return {done=k==nil,value=k} end} end)(' +
                source +
                ')'
            )
          } else if (op.luaIteration === 'Iterable' || op.luaIteration === 'MultiIterable') {
            const r = op.receiver.representation
            if (
              r.kind !== 'function-value-dispatch' ||
              r.abi.parameters.length ||
              r.abi.receiver ||
              op.result.representation.kind !== 'iterator' ||
              representationKey(r.abi.result) !== representationKey(op.result.representation.element)
            )
              return refuse('Lua iterable requires a stateless function with the declared yield type')
            if (op.luaIteration === 'MultiIterable')
              put(
                '(function(f) return {next=function() local v=packMultiple(f()); return {done=v[0]==nil,value=v} end} end)(' + source + ')'
              )
            else put('(function(f) return {next=function() local v=f(); return {done=v==nil,value=v} end} end)(' + source + ')')
          } else if (op.luaIteration === 'PairsKey')
            put(
              '(function(t) local f,s,k=pairs(t); return {next=function() k=f(s,k); return {done=k==nil,value=k} end} end)(' + source + ')'
            )
          else if (op.luaIteration === 'Pairs')
            put(
              '(function(t) local f,s,k=pairs(t); return {next=function() local v; k,v=f(s,k); if k==nil then return {done=true} end return {done=false,value=array.literal({[0]=k,[1]=v,length=2.0})} end} end)(' +
                source +
                ')'
            )
          else if (op.receiver.representation.kind === 'string') put('stringIterator(' + source + ')')
          else if (op.receiver.representation.kind === 'iterator') put(source)
          else if (op.receiver.representation.kind === 'dynamic' && op.receiver.representation.reason === 'declared-any-never-narrowed')
            put('dynamicIterator(' + source + ')')
          else if (op.receiver.representation.kind === 'array-object' || op.receiver.representation.kind === 'record')
            put('array.iterator(' + source + ')')
          else refuse('iteration source')
          break
        }
        case 'iterator-next': {
          const it = value(op.iterator)
          if (op.settlesValue) return refuse('asynchronous iterator')
          lines.push(it + '.step = ' + it + ':next(' + (op.value ? value(op.value) : '') + ')')
          put(it + '.step.value')
          break
        }
        case 'iterator-done':
          put(value(op.iterator) + '.step.done')
          break
        case 'iterator-close': {
          const it = value(op.iterator)
          lines.push('if ' + it + '.close and not (' + it + '.step and ' + it + '.step.done) then ' + it + ':close() end')
          if (op.result) put('nil')
          break
        }
        case 'yield': {
          const call = 'coroutine.yield(' + (op.operand ? value(op.operand) : '') + ')'
          if (op.result) put(call)
          else lines.push(call)
          break
        }
        case 'catch-binding':
          if (!guarded) refuse('catch outside protected region')
          put('caught')
          break
        case 'allocate-record':
          if (op.result.representation.kind !== 'native-record-ref' || op.accessorImplementations?.length)
            return refuse('unsupported record')
          put('{' + op.fields.map((f) => '[' + quote(f.key) + ']=' + value(f.value)).join(',') + '}')
          break
        case 'allocate-callable': {
          const nested = functions.get(op.functionId) ?? refuse('missing closure body')
          const takesSelf = !!nested.abi?.receiver && !nested.facts?.capturedReceiver
          // A named local lives only at the allocation site. Functions
          // capturing iteration cells need the original wrapper's scope.
          const name =
            !renewed.size && !nested.async && !nested.generator
              ? program.sourceMap?.debugName?.(declarationOfFunction(op.functionId))
              : null
          const local: LocalFunction | undefined =
            name && lexicalName(name) && !/^(?:v\d+|__spill\d+|functionInfo|withReceiver|withOmittedReceiver)$/.test(name)
              ? { name }
              : undefined
          const closure = nestedClosure(nested, takesSelf, local)
          if (local?.definition) lines.push('do', local.definition)
          put(!takesSelf && program.receiverFrame?.(op.lineage) === 'implicit' ? 'withOmittedReceiver(' + closure + ')' : closure)
          if (local?.definition) lines.push('end')
          break
        }
        case 'allocate-constructor': {
          const layout = program.classes.get(op.declaration) ?? refuse('missing class')
          const definition = emitClass(
            layout,
            program,
            functions,
            new Map([...outer, ...[...cells.keys()].map((id) => [id, cell(id)] as const)]),
            depth + 1,
            op.heritage ? value(op.heritage) : undefined,
            program.constructors?.get(op.declaration),
            checkedHeritage !== undefined && checkedHeritage === op.heritage?.value
          )
          // Lua introduces this local only after evaluating the RHS, so
          // class initialization still resolves helpers in its outer scope.
          const name = program.sourceMap?.debugName?.(op.declaration)
          if (name && lexicalName(name) && !/^(?:v|__spill)\d+$/.test(name)) {
            const identifier = program.sourceMap?.declaration(op.declaration, true) ?? ''
            lines.push('do', 'local ' + identifier + name + ' = ' + definition)
            put(name)
            lines.push('end')
          } else put(definition)
          break
        }
        case 'super-initialize':
          if (!method) return refuse('super outside constructor')
          lines.push('parent.initialize(self' + op.arguments.map((a) => ',' + value(a)).join('') + ')')
          if (!home?.fieldsAfter) lines.push('initializeFields(self)')
          break
        case 'construct': {
          // A closed constructor choice retains the selected class table.
          // Call that SSA value once, after evaluating the argument list.
          const target = op.callee.representation
          const choice =
            target.kind === 'tagged-union' &&
            target.arms.length > 0 &&
            target.arms.every(
              ({ value: arm }) =>
                arm.kind === 'constructor-family' && arm.members.length > 0 && arm.members.every((id) => program.classes.has(id))
            )
          if ((target.kind !== 'constructor-family' && !choice) || op.newTarget.value !== op.callee.value)
            return refuse('unresolved constructor')
          const call = value(op.callee) + '(' + op.arguments.map(value).join(',') + ')'
          if (program.factory === op) lines.push('entry = ' + value(op.callee))
          else if (op.result) put(call)
          else lines.push(call)
          break
        }
        case 'merge-live-arm-rebuild': {
          // Lua stores tagged values directly. A guard may discard an arm
          // without changing the others, e.g. x = null distinguishes an
          // omitted argument from an explicit null. No truthiness coercion.
          const source = op.source.representation
          const plan = op.mergeConversionPlan
          if (
            source.kind !== 'tagged-union' ||
            !plan ||
            !mergeConversionPlanMatches(op, null, program.conversions) ||
            !plan.arms.every(
              (arm) =>
                arm.mode === 'value' &&
                program.registry.staticRecipe(source.arms[arm.index]!.value, op.result.representation)?.id === 'lua-same-value'
            )
          )
            return refuse('unsupported live union conversion')
          put(value(op.source))
          break
        }
        case 'convert': {
          if (toNumberConversion(op, program.conversions)) {
            put((op.source.representation.kind === 'dynamic' ? 'numericPrimitive(' : 'numberFrom(') + value(op.source) + ')')
            break
          }
          const from = op.source.representation
          if (!checkAssertion(op.source, op.result.representation) && !program.registry.staticRecipe(from, op.result.representation))
            refuse('unsupported conversion from ' + representationKey(from) + ' to ' + representationKey(op.result.representation))
          if (op.presence === 'checked')
            lines.push('if ' + value(op.source) + ' == nil or ' + value(op.source) + ' == null then error("absent value") end')
          put(value(op.source))
          break
        }
        case 'phi':
          break
        case 'unresolvable-reference': {
          const error = op.temporalDeadZone
            ? 'error(jsError.ReferenceError("Cannot access binding before initialization"),0)'
            : 'error(jsError.ReferenceError("Unresolvable reference"),0)'
          // typeof on a missing name has already become an undefined
          // constant in shared lowering. All remaining GetValue sites throw.
          // In a straight-line body there is no continuation or handler
          // to observe a later operation, including class initialization
          // whose base was the unresolved reference.
          if (
            body.blockOrder.length === 1 &&
            block.terminator.kind === 'return' &&
            !guarded &&
            !body.iteratorCloseRegions?.length &&
            !body.async &&
            !body.generator
          ) {
            lines.push(error)
            mark?.(null)
            continue blocks
          }
          put(error)
          break
        }
        case 'global-this':
          // Lua's environment supplies the realm identity. It must not be
          // exposed as a JS dictionary with unrelated host globals.
          for (const candidate of body.blocks.values())
            for (const use of [...candidate.operations, candidate.terminator])
              if (
                !(use.kind === 'compute' && use.form === 'equality' && use.operator.length === 3) &&
                !(
                  (use.kind === 'get' || use.kind === 'set' || use.kind === 'has-property') &&
                  use.receiver.value === op.result.id &&
                  use.key.value !== op.result.id &&
                  (use.kind !== 'set' || use.value.value !== op.result.id)
                ) &&
                !(
                  use.kind === 'call' &&
                  use.thisArgument?.value === op.result.id &&
                  use.callee.representation.kind === 'function-value-dispatch' &&
                  !use.callee.representation.abi.receiver &&
                  !use.arguments.some((a) => a.value === op.result.id)
                ) &&
                operandsOfIrOperation(use).some((operand) => operand.value === op.result.id)
              )
                return refuse('globalThis escapes identity comparison')
          put(program.tstlTables && program.receiverFrame ? 'realm' : '_ENV')
          break
        case 'receiver':
          if (!method && !body.facts?.capturedReceiver) refuse('receiver in module function')
          put('self')
          break
        case 'parameter':
          put('p' + op.ordinal)
          break
        case 'binding-renew':
          lines.push(localName(op.declaration) + '={value=' + cell(op.declaration) + '}')
          break
        case 'binding-write': {
          if (program.debugCalls?.get(op.declaration) === op) {
            const input = definitions.get(op.value.value)
            const closure = input?.kind === 'convert' ? definitions.get(input.source.value) : input
            if (closure?.kind === 'allocate-callable' && program.receiverFrame?.(closure.lineage) !== 'implicit') {
              const target = functions.get(closure.functionId)
              const abi = target?.abi
              if (target && abi && !abi.receiver && abi.restFrom === null && !target.async && !target.generator)
                program.debugCalls.set(op.declaration, abi.parameters.length)
            }
          }
          const destination = cell(op.declaration)
          const source = value(op.value)
          // A scoped local is visible to a debugger at the initialization
          // step without changing the lifetime or capture of the real cell.
          const name = program.sourceMap?.debugVariable?.(op) ? program.sourceMap.debugName?.(op.declaration) : null
          if (name && lexicalName(name) && !destination.includes(name)) {
            const identifier = program.sourceMap!.declaration(op.declaration, true)
            lines.push('do local ' + identifier + name + ' = ' + source, destination + ' = ' + name, 'end')
          } else lines.push(destination + ' = ' + source)
          break
        }
        case 'binding-read':
          if (receivesVarargs && program.varargs?.bindings.has(op.declaration)) put('moduleArguments')
          else if (storage?.kind === 'external' && program.ambientBindings.has(op.declaration)) {
            const { mode, linkage } = program.ambientBindings.get(op.declaration)!
            const host = '_ENV[' + quote(mode === 'require' ? 'require' : (linkage ?? storage.linkageName)) + ']'
            if (mode === 'array') {
              if (op.result.representation.kind !== 'array-object') return refuse('ambient array storage')
              put('array.fromHost(hostBindings[' + quote(storage.linkageName) + ']())')
            } else if (mode === 'traceback') put('mappedDebug')
            else if (mode === 'scalar') put('hostBindings[' + quote(storage.linkageName) + ']()')
            else put(mode === 'implicit' ? 'withReceiver(' + host + ')' : host)
          } else put(cell(op.declaration))
          break
        case 'constant':
          // A literal returned directly needs no intermediate assignment.
          // This keeps the return expression at the return's mapped line.
          if (
            program.sourceMap?.debugName &&
            op.literal === 'string' &&
            block.operations.length === 1 &&
            block.terminator.kind === 'return' &&
            block.terminator.value?.value === op.result.id &&
            block.terminator.lineage === op.lineage &&
            !block.terminator.conversionRecipes?.length &&
            !guarded &&
            !program.extensions.multiple
          )
            returnedLiteral = quote(op.text)
          else {
            const link = op.literal === 'string' && op.lineage ? program.ambientMemberName?.(op.lineage) : undefined
            put(link === undefined ? literalText(op) : quote(link))
          }
          break
        case 'get':
        case 'set': {
          if (op.receiver.representation.kind === 'native-record-ref' && op.receiver.representation.native === null) {
            const property = numericRecordKey(op) ? 'numberText(' + value(op.key) + ')' : value(op.key)
            const slot = value(op.receiver) + '[' + property + ']'
            if (op.kind === 'get') put(slot)
            else {
              lines.push(slot + ' = ' + value(op.value))
              if (op.result) put(value(op.value))
            }
            break
          }
          const carrier = op.receiver.representation
          const key = keys.get(op.key.value)
          if (key === undefined) {
            if (carrier.kind !== 'class-ref' || op.key.representation.kind !== 'string') return refuse('computed property')
            const property = value(op.receiver) + '[' + value(op.key) + ']'
            if (op.kind === 'get') put(property)
            else {
              lines.push(property + ' = ' + value(op.value))
              if (op.result) put(value(op.receiver))
            }
            break
          }
          // A constructor identity is the live class of this instance,
          // including a subclass seen through a base-typed variable.
          if (
            op.kind === 'get' &&
            carrier.kind === 'class-ref' &&
            key === 'constructor' &&
            op.result.representation.kind === 'constructor-identity'
          ) {
            put('getmetatable(' + value(op.receiver) + ').class')
            break
          }
          if (op.kind === 'get' && carrier.kind === 'constructor-identity' && (key === 'name' || key === 'length')) {
            put(value(op.receiver) + '[' + quote(key) + ']')
            break
          }
          if (
            op.kind === 'get' &&
            carrier.kind === 'tagged-union' &&
            carrier.arms.length > 0 &&
            carrier.arms.every(({ value: arm }) => arm.kind === 'class-ref' && program.classes.has(arm.declaration))
          ) {
            // Each class instance dispatches its own fields through its metatable.
            put(value(op.receiver) + '[' + quote(key) + ']')
            break
          }
          if (carrier.kind !== 'class-ref' && carrier.kind !== 'constructor-family') return refuse('foreign receiver ' + carrier.kind)
          const slot = value(op.receiver) + '[' + quote(key) + ']'
          // A static super reference carries the base constructor's
          // convention, but its receiver still evaluates to the subclass.
          if (
            op.kind === 'get' &&
            carrier.kind === 'constructor-family' &&
            carrier.members.length === 1 &&
            home?.base &&
            carrier.members[0] === home.base &&
            definitions.get(op.receiver.value)?.kind === 'receiver' &&
            program.classes.get(home.base)?.staticMethods.some((method) => method.key === key)
          ) {
            put('parent.class[' + quote(key) + ']')
            break
          }
          // A super reference has the base carrier but the live derived
          // receiver. Look the descriptor up from the lexical base so a
          // derived getter or setter cannot recursively dispatch to itself.
          if (
            carrier.kind === 'class-ref' &&
            home?.base === carrier.declaration &&
            definitions.get(op.receiver.value)?.kind === 'receiver'
          ) {
            let base = program.classes.get(carrier.declaration)
            while (base && !base.accessors.some((a) => a.key === key) && !base.methods.some((m) => m.key === key))
              base = base.base ? program.classes.get(base.base) : undefined
            const descriptor = base?.accessors.find((a) => a.key === key)
            if (descriptor) {
              if (op.kind === 'get') put(descriptor.getter ? 'parent.getters[' + quote(key) + '](' + value(op.receiver) + ')' : 'nil')
              else {
                if (!descriptor.setter) return refuse('missing super setter')
                lines.push('parent.setters[' + quote(key) + '](' + value(op.receiver) + ',' + value(op.value) + ')')
                if (op.result) put(value(op.receiver))
              }
              break
            }
          }
          if (op.kind === 'get') {
            const exact = op.closedCallable
            const owner = exact?.kind === 'exact' && carrier.kind === 'class-ref' ? program.classes.get(carrier.declaration) : undefined
            const binding = owner && program.globals.get(owner.declaration)
            // A super read starts at the lexical parent even for classes
            // allocated in a function. Reading self[key] here re-enters
            // the overriding method. The call still passes the live self.
            if (
              owner &&
              home?.base === owner.declaration &&
              definitions.get(op.receiver.value)?.kind === 'receiver' &&
              exact?.kind === 'exact' &&
              owner.methods.some((m) => m.callable === exact.functionId && m.key === key)
            )
              put('parent.methods[' + quote(key) + ']')
            else if (binding && exact?.kind === 'exact' && owner?.methods.some((m) => m.callable === exact.functionId && m.key === key))
              put('classInfo[' + binding + '].methods[' + quote(key) + ']')
            else put(slot)
          } else {
            lines.push(slot + ' = ' + value(op.value))
            if (op.kind === 'set' && home?.fieldsAfter === op.lineage) lines.push('initializeFields(self)')
            if (op.result) put(value(op.receiver))
          }
          break
        }
        case 'test':
        case 'compute': {
          // A branch consuming the only use of a negated boolean can
          // exchange successors instead of materializing a temporary.
          if (
            op.kind === 'compute' &&
            op.form === 'unary' &&
            op.operator === '!' &&
            op.operands[0] &&
            boolean(op.operands[0].representation) &&
            block.terminator.kind === 'branch' &&
            block.terminator.condition.value === op.result.id &&
            usedOnce(op.result.id) &&
            !op.conversionRecipes?.length
          ) {
            inverted = op.operands[0]
            break
          }
          if (op.kind === 'compute' && op.form === 'instanceof' && op.operands[0] && op.operands[1]) {
            const rhs = op.operands[1],
              r = rhs.representation,
              x = value(op.operands[0])
            if (r.kind === 'constructor-family') put('isInstance(' + x + ',' + value(rhs) + ')')
            else if (r.kind === 'native-handle' && r.protocol === 'ObjectConstructor') put('object.instance(' + x + ')')
            else if (definitions.get(rhs.value)?.kind === 'constant')
              put('error(jsError.TypeError("Right-hand side of \'instanceof\' is not an object"),0)')
            else return refuse('unsupported instanceof constructor')
          } else if (op.kind === 'compute' && op.form === 'typeof' && op.operands[0]) {
            const x = value(op.operands[0])
            if (program.tstlTables) {
              if (inlineTags?.has(op.result.id)) put(luaTypeTag(x))
              else {
                program.typeTags.used = true
                put('__TS__TypeOf(' + x + ')')
              }
              break
            }
            put(
              '(' +
                x +
                ' == nil and "undefined" or type(' +
                x +
                ') == "table" and (classInfo[' +
                x +
                '] and "function" or "object") or type(' +
                x +
                '))'
            )
          } else if (op.kind === 'compute' && op.nativeEquality) {
            // Raw equality tests the Lua tag and payload without invoking
            // a host table's __eq when the typed operand is a symbol.
            const [a, b] = op.operands.map(value)
            put((op.nativeEquality.negate ? 'not ' : '') + 'rawequal(' + a + ',' + b + ')')
          } else if (op.kind === 'test' && !primitive(op.value.representation)) {
            const v = value(op.value)
            put(
              op.predicate === 'is-defined'
                ? v + ' ~= nil'
                : op.predicate === 'is-present'
                  ? v + ' ~= nil and ' + v + ' ~= null'
                  : dynamicTruth(v)
            )
          } else if (
            op.kind === 'compute' &&
            op.form === 'equality' &&
            op.operands.length === 2 &&
            op.operands.some((x) => !primitive(x.representation))
          ) {
            const [a, b] = op.operands.map(value)
            if (op.operator.length === 2 && !op.operands.some((x) => ['undefined', 'null', 'class-ref'].includes(x.representation.kind)))
              refuse('coercive equality')
            const test =
              op.operator.length === 2
                ? '(' + a + ' == ' + b + ' or ((' + a + ' == nil or ' + a + ' == null) and (' + b + ' == nil or ' + b + ' == null)))'
                : '(' + a + ' == ' + b + ')'
            put((op.operator[0] === '!' ? 'not ' : '') + test)
          } else if (
            op.kind === 'compute' &&
            op.form === 'require-object-coercible' &&
            ['class-ref', 'constructor-family'].includes(op.operands[0]?.representation.kind ?? '')
          )
            put(value(op.operands[0]!))
          else put(luaOperator(op, value) ?? refuse('unsupported ' + (op.kind === 'test' ? op.predicate : op.operator)))
          break
        }
        case 'call': {
          const target = op.target
          const callee = op.callee.representation.kind === 'optional' ? op.callee.representation.payload : op.callee.representation
          const receiver = op.receiver ?? (op.thisArgument?.representation.kind === 'constructor-family' ? op.thisArgument : undefined)
          // The dispatch pass also publishes a singleton static arm for
          // methods that do not observe this. The evaluated class member
          // still supplies the concrete Lua function and its receiver flag.
          const staticDispatch =
            target?.kind === 'union-arm' &&
            target.arms.length > 0 &&
            target.arms.every((arm) => arm.static && functions.has(arm.functionId)) &&
            callee.kind === 'function-value-dispatch' &&
            !callee.abi.receiver &&
            program.trackReceivers
          if (receiver) {
            if (
              !declaredReceiver(op) &&
              receiver.representation.kind !== 'class-ref' &&
              receiver.representation.kind !== 'constructor-family'
            )
              return refuse('foreign method call')
          } else if (
            (op.thisArgument &&
              !(
                callee.kind === 'function-value-dispatch' &&
                !callee.abi.receiver &&
                (op.thisArgument.representation.kind === 'class-ref' ||
                  (op.thisArgument.representation.kind === 'dynamic' &&
                    op.thisArgument.representation.reason === 'declared-any-never-narrowed' &&
                    program.trackReceivers &&
                    program.registry.functionValueDispatchMaterializer(callee.abi)))
              )) ||
            (target
              ? !staticDispatch && (target.kind !== 'direct' || !functions.has(target.functionId))
              : callee.kind !== 'function-value-dispatch')
          ) {
            return refuse('foreign function call')
          }
          const values = functionArguments(op, value, refuse, forwardsVarargs)
          const dynamicFrame = program.trackReceivers
          const self = receiver ?? op.thisArgument
          const frame = program.receiverFrame?.(op.lineage)
          const receiverless = frame === 'absent'
          if (receiverless) values.unshift(value(op.callee))
          else if (dynamicFrame) values.unshift(value(op.callee), frame === 'realm' ? 'realm' : self ? value(self) : 'nil')
          else if (receiver) values.unshift(value(receiver))
          const invoke = receiverless ? 'invokeReceiverless' : dynamicFrame ? 'invokeWithReceiver' : value(op.callee)
          const call = invoke + '(' + values.join(',') + ')'
          if (forwarding && !forwarding.tail && op === forwarding.call)
            lines.push(ids.get(forwarding.result)! + ' = select(' + forwarding.position + ',' + call + ')')
          else if (op.result) put(resultExpression(call))
          else if (block.terminator.kind === 'return' && block.terminator.voidSource === op.lineage && block.operations.at(-1) === op)
            returnedCall = '(' + call + ')'
          else lines.push(call)
          break
        }
        default:
          refuse('operation ' + op.kind)
      }
    }
    const term = block.terminator
    mark?.(term)
    for (const recipe of term.conversionRecipes ?? []) {
      if (program.registry.staticRecipe(recipe.source, recipe.target)) continue
      if (term.kind === 'return' && term.value && checkAssertion(term.value, recipe.target)) continue
      refuse('conversion in ' + term.kind)
    }
    switch (term.kind) {
      case 'switch':
        if (dispatch && term.cases.length) {
          for (const [i, arm] of term.cases.entries())
            lines.push((i ? 'elseif ' : 'if ') + value(term.discriminant) + ' == ' + value(arm.test) + ' then ' + edge(id, arm.target))
          lines.push('else ' + edge(id, term.defaultTarget) + ' end')
          break
        }
        for (const arm of term.cases)
          lines.push('if ' + value(term.discriminant) + ' == ' + value(arm.test) + ' then ' + edge(id, arm.target) + ' end')
        lines.push(edge(id, term.defaultTarget))
        break
      case 'throw':
        lines.push('error(' + value(term.value) + ',0)')
        break
      case 'branch':
        if (!boolean(term.condition.representation)) refuse('non-boolean condition')
        if (unchanged?.term === term) {
          lines.push(edge(term.whenTrue, unchanged.join))
          break
        }
        {
          const yes = edge(id, inverted ? term.whenFalse : term.whenTrue, true)
          const no = edge(id, inverted ? term.whenTrue : term.whenFalse, true)
          const test = value(inverted ?? term.condition)
          if (!yes && no) lines.push('if not (' + test + ') then ' + no + ' end')
          else if (yes) lines.push('if ' + test + ' then ' + yes + (no ? ' else ' + no : '') + ' end')
        }
        break
      case 'jump': {
        const jump = edge(id, term.target, true)
        if (jump) lines.push(jump)
        break
      }
      case 'return':
        if (forwarding?.tail) {
          lines.push('do return ... end')
          break
        }
        lines.push(
          (guarded ? 'do return nil,' : 'do return') +
            (returnedLiteral
              ? ' ' + returnedLiteral
              : term.value
                ? ' ' + (!guarded && unpackReturn ? 'returnMultiple(' + value(term.value) + ')' : value(term.value))
                : returnedCall
                  ? ' ' + returnedCall
                  : guarded
                    ? 'nil'
                    : '') +
            ' end'
        )
        break
      default:
        refuse('terminator ' + term.kind)
    }
    mark?.(null)
    if (guarded) lines.push('end')
  }
  if (labelLines.size) {
    let write = 0
    for (const [index, line] of lines.entries()) {
      const block = labelLines.get(index)
      if (block === undefined || targets.has(block)) lines[write++] = line
    }
    lines.length = write
  }
  mark?.(null, true)
  if (dispatch) lines.push('end', 'end')
  if (guarded)
    lines.push(
      protectedEntry(
        body,
        label,
        unpackReturn,
        loopCloses.map((region) => ({ region, cursor: value(region.iterator) }))
      )
    )
  const wrapper = body.generator ? 'generator' : body.async ? 'promise.async' : ''
  const rest = body.abi?.restFrom ?? null
  const params = [...(method ? ['self'] : []), ...args.map((_, i) => (rest === i ? '...' : 'p' + i))]
  if (receivesVarargs) {
    params.push('...')
    lines.unshift(
      'local moduleArguments=array.new({length=select("#",...)})',
      'for i=1,moduleArguments.length do array.write(moduleArguments,i-1,(select(i,...))) end'
    )
  }
  if (rest !== null) {
    if (rest !== args.length - 1) return refuse('invalid rest position')
    const name = 'p' + rest
    if (!forwarding)
      lines.unshift(
        'local ' + name + '=array.new({length=select("#",...)})',
        'for i=1,' + name + '.length do array.write(' + name + ',i-1,(select(i,...))) end'
      )
  }
  const result = [(wrapper ? wrapper + '(' : '') + 'function(' + params.join(',') + ')', ...lines, wrapper ? 'end)' : 'end']
  if (program.sourceMap && !isRegionId(body.sourceOwner)) {
    const declaration = declarationOfFunction(body.sourceOwner as FunctionId)
    const anchor = program.sourceMap.declaration(declaration)
    // Local function declarations bind recursively. A collision with any
    // helper or captured name inside the body must keep the anonymous form.
    if (localFunction && !lines.some((line) => line.includes(localFunction.name))) {
      const identifier = program.sourceMap.declaration(declaration, true)
      localFunction.definition = [
        'local ' + anchor + 'function ' + identifier + localFunction.name + '(' + params.join(',') + ')',
        ...lines,
        anchor + 'end'
      ].join('\n')
      const reference = [localFunction.name]
      return program.metadata ? withFunctionMetadata(body, reference, quote, program.functionSource) : reference
    }
    result[0] = anchor + result[0]
    result[result.length - 1] = anchor + result[result.length - 1]
  }
  return program.metadata ? withFunctionMetadata(body, result, quote, program.functionSource) : result
}

export function planLuaModule(
  certification: IrCertification,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  bodies: readonly IrBody[],
  placements: Program['placements'],
  order: readonly RegionId[],
  exports: ReadonlyMap<string, DeclarationId>,
  registry: ConversionRuntimeRegistry,
  conversions: ConversionCensus,
  languageIssues: ReadonlySet<string>,
  tstlPromises = false,
  tstlTables = false,
  ambientBindings: ReadonlyMap<DeclarationId, LuaAmbientBinding> = new Map(),
  uninitializedExports: ReadonlySet<DeclarationId> = new Set(),
  realmBindings: ReadonlyMap<DeclarationId, string> = new Map(),
  varargs?: LuaModuleVarargs,
  namespaces: ReadonlyMap<DeclarationId, ReadonlyMap<string, DeclarationId>> = new Map(),
  assignment?: DeclarationId,
  wellKnownSymbols: ReadonlyMap<DeclarationId, string> = new Map(),
  arrayLiteral?: Program['arrayLiteral'],
  locator?: LuaSourceLocator,
  receiverFrame?: Program['receiverFrame'],
  bundle?: LuaBundle,
  constructors?: Program['constructors'],
  languageVersion?: string,
  isContinue?: Program['isContinue'],
  sharedArrays = false,
  printModule?: (region: RegionId, code: string) => string,
  scriptBindings?: ReadonlyMap<DeclarationId, string>,
  enumExports?: ReadonlyMap<DeclarationId, ReadonlyMap<string, DeclarationId>>,
  ambientMemberName?: Program['ambientMemberName']
) {
  try {
    if (languageIssues.size) refuse([...languageIssues].join(', '))
    const sourceMap = locator ? createLuaSourceMap(locator) : undefined
    const arrayHelpers = sharedArrays ? new Map<string, string>() : undefined
    const fullPlan = modulePlan(
      classes,
      bodies,
      placements,
      order,
      exports,
      registry,
      conversions,
      tstlPromises,
      tstlTables,
      ambientBindings,
      uninitializedExports,
      realmBindings,
      varargs,
      namespaces,
      assignment,
      wellKnownSymbols,
      arrayLiteral,
      sourceMap,
      receiverFrame,
      bundle,
      constructors,
      languageVersion,
      isContinue,
      arrayHelpers,
      !!printModule,
      scriptBindings,
      enumExports,
      ambientMemberName
    )
    const plan =
      bodies.length === 1 &&
      order.length === 1 &&
      bodies[0]?.sourceOwner === order[0] &&
      exports.size &&
      !classes.size &&
      !assignment &&
      !namespaces.size &&
      !enumExports?.size &&
      !realmBindings.size &&
      !scriptBindings?.size &&
      !bundle &&
      !printModule &&
      !locator?.documentation?.size &&
      !locator?.statementComments?.size
        ? (literalNamespace(bodies[0]!, exports, sourceMap) ?? fullPlan)
        : fullPlan
    return {
      certification,
      render: (_certificate: CapabilityCertificate) => {
        const parts = printModule ? plan.map((part) => (typeof part === 'string' ? part : printModule(part.region, part.code))) : plan
        const luaSource = parts.join('\n') + '\n'
        const output = sourceMap ? sourceMap.render(luaSource) : { luaSource }
        return arrayHelpers?.size ? { ...output, luaArrayHelpers: arrayHelpers } : output
      }
    }
  } catch (error) {
    if (!(error instanceof Error) || !error.message.startsWith('Lua target:')) throw error
    const refusal = { stage: 'certify' as const, key: 'runtime-helper:lua:module' as const, reason: error.message, owner: 'lua' }
    return { certification: { ...certification, certified: false, refusals: [...certification.refusals, refusal] }, render: null }
  }
}

// A class is a callable Lua table. Each evaluation gets its own method table,
// static state and accessor descriptors. Child methods inherit dynamically.
function emitClass(
  layout: ClassLayout,
  program: Program,
  functions: ReadonlyMap<FunctionId, IrBody>,
  scope: ReadonlyMap<DeclarationId, string>,
  depth: number,
  base?: string,
  customConstructor?: string,
  checkedHeritage = false
): string {
  if (checkedHeritage && (layout.base || layout.nativeBase || layout.constructor || customConstructor))
    return refuse('unsupported constructor parameter heritage')
  if (
    (layout.nativeBase && !isErrorProtocol(layout.nativeBase.protocol)) ||
    !!(layout.base || layout.nativeBase || checkedHeritage) !== !!base
  )
    return refuse('unsupported class heritage')
  const emit = (id: FunctionId | null, name: string, register = true) => {
    const body = id && functions.get(id)
    if (!body) return refuse('missing body for ' + name)
    const fn = planBody(body, program, true, functions, scope, depth, layout).join('\n')
    return register && program.trackReceivers ? 'withReceiver(' + fn + ')' : fn
  }
  const lines = ['(function(parent)', 'local class, methods, getters, setters = {}, {}, {}, {}']
  if (base) {
    const heritage = program.sourceMap?.heritage(layout.declaration) ?? ''
    if (checkedHeritage) lines.push(heritage + 'if not parent then error("Invalid class heritage",0) end')
    lines.push(
      heritage + 'setmetatable(methods,{__index=parent.methods})',
      heritage + 'setmetatable(getters,{__index=parent.getters})',
      heritage + 'setmetatable(setters,{__index=parent.setters})'
    )
  } else if (program.objects) lines.push('setmetatable(methods,{__index=objectPrototype})')
  const registerMethod = (slot: string, id: FunctionId | null) => {
    if (!program.trackReceivers) return
    const padded = id && program.receiverFrame?.({ method: declarationOfFunction(id) }) === 'absent'
    lines.push((padded ? 'withPaddedReceiver(' : 'withReceiver(') + slot + ')')
  }
  // An abstract declaration contributes a signature but installs neither
  // a prototype value nor an own-property descriptor. A concrete method
  // without a body must still fail in emit().
  const abstractOnly = (m: ClassLayout['methods'][number]) => m.abstract === true && m.callable === null
  for (const m of layout.methods) {
    if (abstractOnly(m)) continue
    const slot = 'methods[' + quote(m.key) + ']'
    lines.push(slot + ' = ' + emit(m.callable, m.key, false))
    registerMethod(slot, m.callable)
  }
  lines.push('local staticGet,staticSet={},{}')
  if (base) lines.push('setmetatable(staticGet,{__index=parent.staticGet})', 'setmetatable(staticSet,{__index=parent.staticSet})')
  for (const a of layout.staticAccessors) {
    if (a.getter) lines.push('staticGet[' + quote(a.key) + '] = ' + emit(a.getter, a.key))
    if (a.setter) lines.push('staticSet[' + quote(a.key) + '] = ' + emit(a.setter, a.key))
  }
  for (const m of layout.staticMethods) {
    const slot = 'class[' + quote(m.key) + ']'
    lines.push(slot + ' = ' + emit(m.callable, m.key, false))
    registerMethod(slot, m.callable)
  }
  for (const a of layout.accessors) {
    if (a.getter) lines.push('getters[' + quote(a.key) + '] = ' + emit(a.getter, a.key))
    if (a.setter) lines.push('setters[' + quote(a.key) + '] = ' + emit(a.setter, a.key))
  }
  lines.push(
    'local meta = {class=class,__index = function(t,k) if getters[k] then return getters[k](t) end return methods[k] end,',
    '__newindex = function(t,k,v) if setters[k] then setters[k](t,v) elseif getters[k] then error("read-only getter") else rawset(t,k,v) end end}'
  )
  for (const name of program.extensions.methodsFor(layout)) lines.push('meta.' + name + '=methods.' + name)
  lines.push('local function initializeFields(self)')
  for (const f of layout.fields) {
    if (f.representation && !supported(f.representation)) refuse('field ' + f.key)
    if (f.initializer) lines.push('self[' + quote(f.key) + '] = (' + emit(f.initializer, f.key) + ')(self)')
  }
  lines.push('end')
  if (layout.constructor) lines.push('local ctor = ' + emit(layout.constructor, 'constructor'))
  // The initializer implements the class's implicit constructor when
  // there is no constructor declaration to carry a body mapping.
  const constructorAnchor =
    program.sourceMap?.declaration(layout.constructor ? declarationOfFunction(layout.constructor) : layout.declaration) ?? ''
  lines.push(constructorAnchor + 'local function initialize(self,...)')
  if (!base || !layout.constructor) {
    if (base) lines.push('parent.initialize(self,...)')
    if (!layout.fieldsAfter) lines.push('initializeFields(self)')
  }
  if (layout.constructor) lines.push('ctor(self,...)')
  // Name and arity live on the constructor itself. Keep both out of
  // enumerable storage and allow user-defined static members to shadow them.
  const intrinsic = (key: string, value: string | null) =>
    value === null || [...layout.staticFields, ...layout.staticMethods, ...layout.staticAccessors].some((m) => m.key === key)
      ? ''
      : 'if k==' + quote(key) + ' then return ' + value + ' end '
  const metadata =
    intrinsic('name', layout.name === null ? null : quote(layout.name)) +
    intrinsic('length', layout.length === null ? null : String(layout.length))
  lines.push(
    'end',
    'class.prototype=methods',
    'classInfo[class] = {parent=parent,staticGet=staticGet,staticSet=staticSet,methods=methods,getters=getters,setters=setters,initialize=initialize}',
    (program.sourceMap?.declaration(layout.declaration) ?? '') +
      'setmetatable(class,{__index=function(t,k) if staticGet[k] then return staticGet[k](t) end ' +
      metadata +
      'if parent then return parent.class[k] end end,',
    '__newindex=function(t,k,v) if staticSet[k] then staticSet[k](t,v) elseif staticGet[k] then error("read-only getter") else rawset(t,k,v) end end,',
    constructorAnchor +
      (customConstructor
        ? '__call=function(_,...) return _ENV[' + quote(customConstructor) + '](...) end})'
        : '__call=function(_,...) local self=setmetatable({},meta) initialize(self,...) return self end})'),
    'classInfo[class].class=class'
  )
  if (program.objects) {
    for (const m of layout.methods) if (!abstractOnly(m)) lines.push('object.classMember(methods,' + quote(m.key) + ')')
    for (const m of layout.staticMethods) lines.push('object.classMember(class,' + quote(m.key) + ')')
    for (const a of layout.accessors) {
      const key = quote(a.key)
      lines.push('object.classMember(methods,' + key + ',rawget(getters,' + key + '),rawget(setters,' + key + '))')
    }
    for (const a of layout.staticAccessors) {
      const key = quote(a.key)
      lines.push('object.classMember(class,' + key + ',rawget(staticGet,' + key + '),rawget(staticSet,' + key + '))')
    }
  }
  // The module region owns static field evaluations and their side effects.
  lines.push('return class', 'end)(' + (base ? 'classInfo[' + base + ']' : 'nil') + ')')
  return lines.join('\n')
}

function modulePlan(
  classes: Program['classes'],
  bodies: readonly IrBody[],
  placements: Program['placements'],
  order: readonly RegionId[],
  exports: ReadonlyMap<string, DeclarationId>,
  registry: ConversionRuntimeRegistry,
  conversions: ConversionCensus,
  tstlPromises: boolean,
  tstlTables: boolean,
  ambientBindings: ReadonlyMap<DeclarationId, LuaAmbientBinding>,
  uninitializedExports: ReadonlySet<DeclarationId>,
  realmBindings: ReadonlyMap<DeclarationId, string>,
  varargs: LuaModuleVarargs | undefined,
  namespaces: ReadonlyMap<DeclarationId, ReadonlyMap<string, DeclarationId>>,
  assignment?: DeclarationId,
  wellKnownSymbols: ReadonlyMap<DeclarationId, string> = new Map(),
  arrayLiteral?: Program['arrayLiteral'],
  sourceMap?: LuaSourceMap,
  receiverFrame?: Program['receiverFrame'],
  bundle?: LuaBundle,
  constructors?: Program['constructors'],
  languageVersion?: string,
  isContinue?: Program['isContinue'],
  arrayHelpers?: Map<string, string>,
  retainModules = false,
  scriptBindings?: ReadonlyMap<DeclarationId, string>,
  enumExports?: ReadonlyMap<DeclarationId, ReadonlyMap<string, DeclarationId>>,
  ambientMemberName?: Program['ambientMemberName']
) {
  const functions = new Map<FunctionId, IrBody>()
  const debugCalls = sourceMap?.debugName && receiverFrame ? new Map<DeclarationId, IrOperation | number | null>() : undefined
  const modules = new Map<RegionId, IrBody>()
  const globals = new Map<DeclarationId, string>()
  for (const [id, key] of realmBindings) globals.set(id, 'realm[' + quote(key) + ']')
  // Use one live slot for source reads, writes and callbacks from the
  // embedding VM. Only top-level script declarations can be published.
  if (scriptBindings) for (const [id, key] of scriptBindings) globals.set(id, '_ENV[' + quote(key) + ']')
  for (const body of bodies) {
    if (isRegionId(body.sourceOwner)) {
      modules.set(body.sourceOwner, body)
      for (const block of body.blocks.values())
        for (const op of block.operations) {
          if (debugCalls && op.kind === 'binding-write' && !realmBindings.has(op.declaration) && !scriptBindings?.has(op.declaration))
            debugCalls.set(op.declaration, debugCalls.has(op.declaration) ? null : op)
          if (
            (op.kind === 'binding-write' || (op.kind === 'binding-read' && storageOwnedBy(placements.get(op.declaration), body))) &&
            !globals.has(op.declaration)
          )
            globals.set(op.declaration, 'cells[' + (globals.size + 1) + ']')
        }
    } else {
      if (functions.has(body.sourceOwner)) refuse('specialized bodies')
      functions.set(body.sourceOwner, body)
    }
  }
  const captures = new Map<IrBody, DeclarationId[]>()
  // Uninitialized module variables may have only exported or nested
  // consumers. Their live cell starts as nil even without a module write.
  for (const id of uninitializedExports) if (!globals.has(id)) globals.set(id, 'cells[' + (globals.size + 1) + ']')
  const captured = new Set(bodies.flatMap((b) => b.facts?.capturedDeclarations ?? []))
  // A region binding read only from a function may have no initializer
  // (and therefore no module operation). Region storage is shared even
  // when the function does not need to capture a lexical frame.
  for (const body of functions.values())
    for (const block of body.blocks.values())
      for (const op of block.operations) {
        if (op.kind === 'binding-read' && placements.get(op.declaration)?.storage.kind === 'region') captured.add(op.declaration)
        if (debugCalls && op.kind === 'binding-write') debugCalls.delete(op.declaration)
      }
  for (const id of captured) {
    const storage = placements.get(id)?.storage
    if (storage?.kind !== 'local' && storage?.kind !== 'region') continue
    if (isRegionId(storage.owner)) {
      if (modules.has(storage.owner) && !globals.has(id)) globals.set(id, 'cells[' + (globals.size + 1) + ']')
    } else {
      const owner = functions.get(storage.owner)
      if (!owner) continue
      const group = captures.get(owner) ?? []
      group.push(id)
      captures.set(owner, group)
    }
  }
  if (modules.size !== order.length) refuse('unexpected module regions')
  const objects = objectRuntimeNeeded(bodies)
  const errorLayouts = errorShapes(bodies)
  const metadata = usesFunctionMetadata(bodies) || objects || errorLayouts.size > 0
  const numericKeys = bodies.some((b) => [...b.blocks.values()].some((block) => block.operations.some(numericRecordKey)))
  const symbols = usesSymbols(bodies)
  // TypeScript can erase a this parameter on assignment. Preserve the
  // concrete function's calling convention and identity across such views.
  const hasInstance = [...classes.values()]
    .flatMap((layout) => [...layout.staticMethods, ...layout.staticAccessors])
    .find((m) => wellKnownSymbolMemberOfKey(wellKnownSymbols, m.key) === 'hasInstance')?.key
  const trackReceivers =
    !!hasInstance ||
    [...ambientBindings.values()].some(({ mode }) => mode === 'implicit') ||
    metadata ||
    objects ||
    bodies.some(
      (b) =>
        b.abi?.receiver?.kind === 'dynamic' ||
        [...b.blocks.values()].some((block) =>
          block.operations.some(
            (op) =>
              (op.kind === 'call' && (op.forwardedBuiltin || op.callee.representation.kind === 'dynamic')) ||
              (op.kind === 'get' &&
                op.receiver.representation.kind === 'keyed-collection' &&
                op.result.representation.kind === 'dynamic') ||
              (op.kind === 'get' &&
                (op.receiver.representation.kind === 'class-ref' || op.receiver.representation.kind === 'constructor-family') &&
                op.result.representation.kind === 'function-value-dispatch')
          )
        ) ||
        [...b.values.values()].some((r) => r.kind === 'function-value-dispatch' && !!r.abi.receiver)
    )
  const promises = usesPromises(bodies)
  const collections = collectionPreludeFor(bodies)
  const has = (protocol: string) =>
    bodies.some((b) => [...b.values.values()].some((r) => r.kind === 'native-handle' && r.protocol === protocol))
  const dynamicIteration = bodies.some((b) =>
    [...b.blocks.values()].some((block) =>
      block.operations.some((op) => op.kind === 'get-iterator' && op.receiver.representation.kind === 'dynamic')
    )
  )
  const iterables = dynamicIteration || objects || promises || has('MapConstructor') || has('AggregateErrorConstructor')
  const extensions = operatorExtensions(bodies, classes, placements, refuse)
  const usesArrays =
    extensions.multiple ||
    dynamicIteration ||
    bodies.some((body) =>
      [...body.blocks.values()].some((block) =>
        block.terminator.conversionRecipes?.some(
          ({ target }) => target.kind === 'array-object' || (target.kind === 'optional' && target.payload.kind === 'array-object')
        )
      )
    ) ||
    objects ||
    promises ||
    bodies.some((b) =>
      [...b.blocks.values()].some((block) => block.operations.some((o) => o.kind === 'allocate-record' && !o.ordinaryObjectPrototype))
    ) ||
    bodies.some((b) =>
      [...b.values.values()].some(
        (r) =>
          r.kind === 'keyed-collection' ||
          r.kind === 'array-object' ||
          (r.kind === 'optional' && r.payload.kind === 'array-object') ||
          r.kind === 'iterator' ||
          (r.kind === 'native-handle' && r.protocol === 'ArrayConstructor')
      )
    )
  // Capture host identifiers before any generated local can shadow
  // a lexical supplied by the embedding chunk. Resolve the current value
  // at each read, including globals installed after the module loads.
  const hostBindings: string[] = []
  for (const [id, { mode, linkage }] of ambientBindings) {
    if (mode !== 'array' && mode !== 'scalar') continue
    const storage = placements.get(id)?.storage
    if (storage?.kind !== 'external') continue
    const name = linkage ?? storage.linkageName
    const lexical = lexicalName(name)
    hostBindings.push('[' + quote(storage.linkageName) + ']=function() return ' + (lexical ? name : '_ENV[' + quote(name) + ']') + ' end')
  }
  const arrayLines = usesArrays
    ? arrayPreludeFor(bodies, trackReceivers, tstlTables, hostBindings.length > 0, arrayHelpers)
    : { lines: [], needsRangeError: false }
  const legacy = !!languageVersion && !['5.3', '5.4', '5.5'].includes(languageVersion)
  const directSpans = new Set<IrOperation>()
  const lines: (string | { region: RegionId; code: string })[] = [
    // Keep host globals untouched. A 5.1-compatible call frame needs both
    // operations and must retain nil arguments and the explicit end index.
    ...(legacy && usesArrays
      ? [
          'local table=setmetatable({unpack=table.unpack or unpack,pack=table.pack or function(...) return {n=select("#",...),...} end},{__index=table})'
        ]
      : []),
    ...(hostBindings.length ? ['local hostBindings={' + hostBindings.join(',') + '}'] : []),
    'local cells, classInfo, null = {}, {}, setmetatable({},{__name="null"})',
    ...(realmBindings.size ||
    (receiverFrame && trackReceivers) ||
    bodies.some((b) => [...b.blocks.values()].some((block) => block.operations.some((o) => o.kind === 'global-this')))
      ? [
          'local realm, realmKeys = {' +
            (sourceMap?.hostSourceMap ? '__TS__sourcemap=__TS__sourcemap' : '') +
            '}, {' +
            [...new Set(realmBindings.values())].map((name) => '[' + quote(name) + ']=true').join(',') +
            '}'
        ]
      : []),
    ...([...ambientBindings.values()].some(({ mode }) => mode === 'traceback') ? [mappedTracebackPrelude] : []),
    ...(usesArrays ? ['local array'] : []),
    ...(has('Console') || symbols || usesArrays || numericKeys || mathNeedsNumberText(bodies) || needsNumberText(bodies)
      ? numberTextPrelude
      : []),
    ...(trackReceivers ? receiverPrelude : []),
    ...(trackReceivers && receiverFrame ? receiverlessPrelude : []),
    ...(bodies.some((b) =>
      [...b.blocks.values()].some((block) => block.operations.some((o) => o.kind === 'compute' && o.form === 'instanceof'))
    )
      ? [
          'local function isInstance(x,c)',
          ...(hasInstance
            ? [
                'local hook=c[' + quote(hasInstance) + ']',
                'if hook~=nil and hook~=null then',
                '  local v=invokeWithReceiver(hook,c,x)',
                '  return v~=nil and v~=null and v~=false and v~=0 and v==v and v~=""',
                'end'
              ]
            : []),
          'local mt=getmetatable(x) local info=mt and classInfo[mt.class]',
          'while info do if info.class==c then return true end info=info.parent end',
          'return false end'
        ]
      : []),
    ...(metadata ? functionPrelude : []),
    ...(symbols ? symbolPrelude(tstlTables) : []),
    ...mathPreludeFor(bodies, placements, refuse, conversions, languageVersion),
    ...stringPreludeFor(bodies, usesArrays, legacy, directSpans, scriptBindings),
    ...(iterables ? ['local iterableItems', iteratorPrelude] : []),
    ...collections,
    ...(iterables ? [iterablePrelude(collections.length > 0)] : []),
    ...errorPreludeFor(bodies, arrayLines.needsRangeError, tstlTables, languageVersion),
    ...arrayLines.lines,
    ...(extensions.multiple ? [multiplePrelude] : []),
    ...(dynamicIteration
      ? [
          `local function dynamicIterator(source)
  if array.isArray(source) then return array.iterator(source) end
  if type(source)=="string" then return stringIterator(source) end
  ${collections.length ? 'if getmetatable(source)==collectionTag and not source.weak then return collection.iterator(source) end' : ''}
  error("Value is not iterable")
end`
        ]
      : []),
    ...objectPreludeFor(bodies, tstlTables, objects),
    ...(objects && classes.size
      ? ['local objectPrototype={' + [...objectPrototypeMethods].map((key) => key + '=withReceiver(object.' + key + ')').join(',') + '}']
      : []),
    ...(promises ? promisePrelude(tstlPromises) : []),
    ...(bodies.some((b) => b.generator) ? [generatorPrelude] : []),
    ...(!iterables &&
    bodies.some((b) =>
      [...b.blocks.values()].some((block) =>
        block.operations.some((o) => o.kind === 'get-iterator' && o.receiver.representation.kind === 'string')
      )
    )
      ? [iteratorPrelude]
      : [])
  ]
  // InkApp uses a single unexported class and a final new expression as its
  // factory entry. Ordinary ESM modules execute top-level statements once.
  const only = order.length === 1 && !exports.size && !assignment ? modules.get(order[0]!) : undefined
  // A Lua script can explicitly return a value. Preserve false and nil,
  // and drain pending jobs before handing the result back to its caller.
  const scriptResult = tstlTables && only && [...only.blocks.values()].some(({ terminator: t }) => t.kind === 'return' && t.value)
  const last = !scriptResult && only?.blocks.size === 1 ? only.blocks.get(only.entry)?.operations.at(-1) : undefined
  const factory =
    last?.kind === 'construct' && !last.arguments.length && last.callee.representation.kind === 'constructor-family' ? last : undefined
  const helperIndex = lines.length
  const program: Program = {
    directSpans,
    typeTags: { used: false },
    portableJumps: languageVersion === '5.0' || languageVersion === '5.1' || languageVersion === 'universal' || languageVersion === 'Luau',
    ...(isContinue ? { isContinue } : {}),
    ...(debugCalls ? { debugCalls } : {}),
    ...(sourceMap ? { sourceMap } : {}),
    varargs,
    ambientBindings,
    ...(ambientMemberName ? { ambientMemberName } : {}),
    pushPacks: writeOnlyPushPacks(bodies),
    extensions,
    errorShapes: errorLayouts,
    functionSource: usesFunctionSource(bodies),
    registry,
    conversions,
    metadata,
    objects,
    trackReceivers,
    tstlPromises,
    tstlTables,
    ...(arrayLiteral ? { arrayLiteral } : {}),
    ...(constructors ? { constructors } : {}),
    ...(trackReceivers && receiverFrame ? { receiverFrame } : {}),
    classes,
    placements,
    globals,
    ...(scriptBindings ? { scriptKeys: new Set(scriptBindings.values()) } : {}),
    captures,
    ...(factory ? { factory } : {})
  }
  if (scriptResult) lines.push('local scriptResult')
  if (factory) lines.push('local entry')
  // Bundle require records a module only after its initializer returns.
  // Preserve direct dependency order and re-entry during initialization.
  // Ordinary ESM retains its one-time, dependency-first evaluation order.
  const loaders = bundle?.imports.size ? new Map(order.map((id, i) => [id, i + 1])) : undefined
  const entryArgs = loaders && varargs && [...varargs.modules.values()].includes(null) ? '...' : ''
  const forwarded = entryArgs ? ',...' : ''
  if (loaders)
    lines.push(
      'local loaders,loaded={},{}',
      'local function loadModule(id' + forwarded + ')',
      'if loaded[id] then return end',
      'loaders[id](' + entryArgs + ')',
      'loaded[id]=true',
      'end'
    )
  for (const region of order) {
    const body = modules.get(region) ?? refuse('missing entry region')
    const moduleName = varargs?.modules.get(region)
    const supplied = moduleName === undefined ? '' : moduleName === null ? '...' : quote(moduleName)
    if (loaders && bundle) {
      lines.push('loaders[' + loaders.get(region) + ']=function(' + entryArgs + ')')
      for (const dependency of bundle.imports.get(region) ?? []) {
        const id = loaders.get(dependency)
        if (id !== undefined) lines.push('loadModule(' + id + forwarded + ')')
      }
    }
    const code =
      'do local run = ' +
      planBody(body, program, false, functions).join('\n') +
      (scriptResult ? '\nscriptResult = run(' : '\nrun(') +
      supplied +
      ') end'
    lines.push(retainModules ? { region, code } : code)
    if (loaders) lines.push('end')
  }
  if (loaders && bundle) {
    for (const region of new Set([...bundle.entries, ...order])) {
      const id = loaders.get(region)
      if (id !== undefined) lines.push('loadModule(' + id + forwarded + ')')
    }
  }
  if (promises) lines.push('promise.drain()')
  if (scriptResult) lines.push('return scriptResult')
  else if (factory) lines.push('local function create() return entry() end', 'return {create = create}')
  else {
    const views = new Map([...namespaces.keys()].map((id, i) => [id, 'views[' + (i + 1) + ']']))
    function exported(id: DeclarationId, name: string) {
      const view = views.get(id)
      if (view) return view
      const exact = globals.get(id)
      if (exact) return exact
      const copies = [...globals].filter(([key]) => withoutSpecialization(key) === id)
      if (copies.length === 1) return copies[0]![1]
      // Specialization may erase to exactly the same Lua closure. Expose one
      // existing cell only when every copy is initialized once, has no lexical
      // environment and emits the same function (including any metadata).
      if (copies.length > 1) {
        const initialized = new Set<DeclarationId>()
        const plans = new Set<string>()
        for (const owner of bodies) {
          for (const [blockId, block] of owner.blocks) {
            for (const op of block.operations) {
              if (op.kind !== 'binding-write' || withoutSpecialization(op.declaration) !== id) continue
              const fn = functionId(op.declaration)
              const body = functions.get(fn)
              if (
                initialized.has(op.declaration) ||
                !isRegionId(owner.sourceOwner) ||
                blockId !== owner.entry ||
                !body ||
                body.abi?.receiver ||
                !body.facts ||
                body.facts.capturedReceiver ||
                body.facts.capturedDeclarations.length ||
                !block.operations.some(
                  (a) => a.kind === 'allocate-callable' && a.functionId === fn && a.result.id === op.value.value && !a.captures.length
                )
              )
                return refuse('ambiguous export ' + name)
              initialized.add(op.declaration)
              // Compare the executable closure alone. Distinct source
              // locations do not make equivalent specializations different.
              const executable = sourceMap ? { ...program, sourceMap: undefined } : program
              plans.add(planBody(body, executable, false, functions, new Map(), 1).join('\n'))
            }
          }
        }
        if (plans.size === 1 && copies.every(([key]) => initialized.has(key))) return copies[0]![1]
      }
      return refuse('missing or ambiguous export ' + name)
    }
    if (assignment) lines.push((sourceMap?.declaration(assignment, true) ?? '') + 'return ' + exported(assignment, 'export ='))
    else {
      const getters = (members: ReadonlyMap<string, DeclarationId>, owner?: string) => {
        const entries: string[] = []
        const names = enumExports && new Set<string>()
        const field = (name: string, id: DeclarationId, value: string) => {
          if (names?.has(name)) return refuse('ambiguous namespace export ' + name)
          names?.add(name)
          const key = owner
            ? owner + (lexicalName(name) ? '.' + name : '[' + quote(name) + ']') + ' = '
            : tstlTables && lexicalName(name)
              ? name + ' = '
              : '[' + quote(name) + ']='
          entries.push((sourceMap?.declaration(id, true) ?? '') + key + 'function() return ' + value + ' end')
        }
        for (const [name, id] of members) {
          const value = exported(id, name)
          const fields = enumExports?.get(id)
          if (fields) for (const [key, member] of fields) field(key, member, value + '[' + quote(key) + ']')
          else field(name, id, value)
        }
        return entries
      }
      const table = (members: ReadonlyMap<string, DeclarationId>) => '{' + getters(members).join(',') + '}'
      lines.push(
        'local function namespace(exports)',
        'local function nextExport(_,prev) local k,get=next(exports,prev) if k~=nil then return k,get() end end',
        'return setmetatable({}, {__pairs=function() return nextExport,nil,nil end, __index=function(_,k) if exports[k] then return exports[k]() end end, __newindex=function() error("read-only module") end})',
        'end'
      )
      if (views.size) lines.push('local views={}')
      for (const [id, members] of namespaces) {
        const name = sourceMap?.debugName?.(id)
        const anchor = sourceMap?.declaration(id, true) ?? ''
        const key = scriptBindings?.get(id)
        if (key !== undefined && !members.size) {
          // TSTL script namespaces extend an existing host table. An empty
          // declaration has no getters to overlay or exports to replace.
          const global = '_ENV[' + quote(key) + ']'
          lines.push(anchor + global + '=' + global + ' or {}')
          continue
        }
        // The local is the getter table backing this live namespace view.
        // Generated references in its initializer must still resolve to
        // their original bindings.
        if (name && lexicalName(name) && !/^(?:cells|views|namespace|realm)$/.test(name)) {
          lines.push('do local ' + anchor + name + ' = {}')
          for (const getter of getters(members, name)) lines.push(getter)
          lines.push(views.get(id) + '=namespace(' + name + ') end')
        } else lines.push(anchor + views.get(id) + '=namespace(' + table(members) + ')')
        if (key !== undefined) lines.push('_ENV[' + quote(key) + ']=' + views.get(id))
      }
      lines.push('return namespace(' + table(exports) + ')')
    }
  }
  if (program.typeTags.used) lines.splice(helperIndex, 0, 'local function __TS__TypeOf(x) return ' + luaTypeTag('x') + ' end')
  return lines
}
