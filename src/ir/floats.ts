import type { DeclarationId, IrValueId } from '../identity/ids.js'
import type { CallOperation, IrBody, IrOperand, IrResult } from './model.js'
import { allOperationsOf } from './model.js'
import { operandsOfIrOperation } from './queries.js'
import { canonicalIndexLiteral } from '../representation/array-index.js'

/**
 * Which `number` values one body may hold in a C++ `float`, and which of its
 * additions, subtractions, multiplications and divisions may be computed in
 * one.
 *
 * A Number is a double, and every value here is still exactly that double: a
 * value joins only when it is a float32 value by construction -- a
 * `Math.fround` result, a `Float32Array` element, a negation of one, or a
 * float32 constant -- so `float` storage holds it without loss and promoting
 * it back to `double` wherever a double is needed is exact.
 *
 * Arithmetic is the one place the representation changes what is computed,
 * and it is admitted on one condition: both operands are float32 values and
 * EVERY use of the result rounds it to float32 straight away (a
 * `Math.fround` argument or a `Float32Array` element store). For `+ - * /`
 * on two float32 operands, rounding the exact double result to float32 gives
 * the same value as the single-precision operation, because a double carries
 * more than twice float32's significand plus two bits (Figueroa, "When is
 * double rounding innocuous?", 1995). So `Math.fround(a * b)` computed as a
 * `float` multiply is the value ECMA-262 asks for, and an unrounded `a * b`
 * stays a double operation.
 *
 * The point is a core with a single-precision FPU and no double one (the
 * ESP32-S31 is `rv32imafc`): there every double operation is a software
 * routine, and a Gray-Scott step written the way such loops are written --
 * every intermediate wrapped in `Math.fround` -- ran forty of them per cell.
 */
export interface Float32Narrowing {
  /** SSA values whose C++ storage may be `float`. */
  readonly values: ReadonlySet<IrValueId>
  /** Binding cells whose C++ storage may be `float`. Every read of one is in `values`. */
  readonly bindings: ReadonlySet<DeclarationId>
  /** Binary compute results evaluated as single-precision arithmetic. */
  readonly arithmetic: ReadonlySet<IrValueId>
}

export const emptyFloat32Narrowing: Float32Narrowing = { values: new Set(), bindings: new Set(), arithmetic: new Set() }

const roundedOperators: ReadonlySet<string> = new Set(['+', '-', '*', '/'])
const int32ResultOperators: ReadonlySet<string> = new Set(['<<', '>>', '|', '&', '^'])

const isNumberScalar = (operand: { readonly representation: { readonly kind: string; readonly domain?: string } }): boolean =>
  operand.representation.kind === 'scalar' && operand.representation.domain === 'number'

/** A Number the program declared `f32`: its carrier is already a `float`. */
const isFloat32Carrier = (operand: { readonly representation: { readonly kind: string; readonly floatWidth?: string } }): boolean =>
  operand.representation.kind === 'scalar' && operand.representation.floatWidth === 'float32'

/** A number literal that is its own float32 rounding: storing it in a `float` loses nothing. */
const isFloat32Literal = (text: string): boolean => {
  const value = Number(text)
  return Number.isFinite(value) && Math.fround(value) === value
}

/**
 * @param admitsCell whether a cell's storage is this body's to choose -- a
 *   cell another frame shares, or one declared outside this body, keeps the
 *   double its carrier spells.
 * @param excluded values another census already gave a storage of its own
 *   (the integer census's `long long`s).
 * @param declared bindings annotated `f32`/`float32`
 *   (`semantics/declared-integers.ts`). The annotation is the program
 *   accepting single precision for them, as `int` accepts wrapping: a store
 *   into one rounds to float32 whatever is written, a read of one is a float32
 *   value, and `+ - * /` DERIVED from one -- every operand a float32 value,
 *   at least one reached from a declared read -- computes in single precision
 *   even where its result is not rounded straight away. That is the contract
 *   that lets `zi = 2 * zr * zi + ci` run on a single-precision FPU without a
 *   `Math.fround` around every operator. Undeclared values keep the exact
 *   double-rounding rule above.
 * @param int32Values values an `i32` annotation holds in an `int32_t`. In
 *   arithmetic derived from a declared float32 they are float32 operands, as an
 *   `int` is a `float` operand in C: `x0 + x * step` with `x: i32` and
 *   `step: f32` is a single-precision multiply-add, where the exact rule would
 *   leave it a double product because `x` is not provably below 2^24.
 */
const integerElements: ReadonlySet<string> = new Set(['int8', 'uint8', 'uint8-clamped', 'int16', 'uint16', 'int32'])

export const narrowableFloatsOf = (
  body: IrBody,
  admitsCell: (declaration: DeclarationId) => boolean,
  excluded: ReadonlySet<IrValueId>,
  exactIntegers: ReadonlySet<IrValueId> = new Set<IrValueId>(),
  declared: ReadonlySet<DeclarationId> = new Set<DeclarationId>(),
  int32Values: ReadonlySet<IrValueId> = new Set<IrValueId>()
): Float32Narrowing => {
  const stringKeys = new Map<IrValueId, string>()
  const float32Constants = new Set<IrValueId>()
  // Every number literal float32 can represent at all. In arithmetic an `f32`
  // binding reaches, an untyped literal takes the binding's precision, as it
  // does in Rust: `vx * 0.016` over an `f32` is a single-precision product, not
  // a double one because `0.016` is not exactly a float32. A Number variable
  // operand still promotes the operation to double.
  const literalConstants = new Set<IrValueId>()
  for (const block of body.blocks.values()) {
    for (const operation of block.operations) {
      if (operation.kind !== 'constant') continue
      if (operation.literal === 'string') stringKeys.set(operation.result.id, operation.text)
      else if (operation.literal === 'number') {
        if (isFloat32Literal(operation.text)) float32Constants.add(operation.result.id)
        if (Number.isFinite(Math.fround(Number(operation.text)))) literalConstants.add(operation.result.id)
      }
    }
  }

  // `Math.fround` authenticated by its native protocol, as `numericIntrinsicsOf`
  // authenticates `Math.imul`: a user object named Math has no such protocol.
  const froundCallees = new Set<IrValueId>()
  const sqrtCallees = new Set<IrValueId>()
  const absCallees = new Set<IrValueId>()
  for (const block of body.blocks.values()) {
    for (const operation of block.operations) {
      if (operation.kind !== 'get') continue
      const receiver = operation.receiver.representation
      if (receiver.kind !== 'native-handle' || receiver.native !== null || receiver.protocol !== 'Math') continue
      const key = stringKeys.get(operation.key.value)
      if (key === 'fround') froundCallees.add(operation.result.id)
      else if (key === 'sqrt') sqrtCallees.add(operation.result.id)
      else if (key === 'abs') absCallees.add(operation.result.id)
    }
  }
  const isFroundCall = (operation: CallOperation): boolean =>
    froundCallees.has(operation.callee.value) &&
    operation.arguments.length === 1 &&
    operation.arguments.every(isNumberScalar) &&
    operation.result !== null &&
    isNumberScalar(operation.result)

  // An element key: a computed one, or a literal that is a canonical index
  // (`view[0]` arrives as the string key "0"). Any other string names a
  // property (`length`, `buffer`), not an element.
  const isElementKey = (key: IrValueId): boolean => {
    const text = stringKeys.get(key)
    return text === undefined || canonicalIndexLiteral(text) !== null
  }
  type Definition =
    | { readonly kind: 'source' }
    | { readonly kind: 'negate'; readonly operand: IrValueId }
    | { readonly kind: 'sqrt'; readonly operand: IrValueId }
    | { readonly kind: 'arithmetic'; readonly operands: readonly IrValueId[] }
    | { readonly kind: 'phi'; readonly incoming: readonly IrValueId[] }
    | { readonly kind: 'cell'; readonly declaration: DeclarationId }
  const definitions = new Map<IrValueId, Definition>()
  const declaredSources = new Set<IrValueId>()
  // The Number view of an `i32` (`acc * k` reads `acc` through a widening
  // convert) is the same int32 operand: `targets/cpp` converts the int32_t
  // source to `float` directly (`integerWidenings`).
  const int32Operands = new Set<IrValueId>(int32Values)
  const optionalFloat32Reads = new Set<IrValueId>()
  // Values whose carrier is already `float` (an `f32` parameter, field, return,
  // or the Number view of one): exact float32 values the census need not prove.
  const carriers = new Set<IrValueId>()
  const cellWrites = new Map<DeclarationId, IrValueId[]>()
  /** Values every use of which rounds to float32; struck by any other use. */
  const roundedUses = new Map<IrValueId, boolean>()
  const use = (value: IrValueId, rounds: boolean): void => {
    roundedUses.set(value, (roundedUses.get(value) ?? true) && rounds)
  }

  for (const block of body.blocks.values()) {
    for (const operation of allOperationsOf(block)) {
      for (const operand of operandsOfIrOperation(operation) as readonly IrOperand[])
        if (isFloat32Carrier(operand)) carriers.add(operand.value)
      const produced = (operation as { readonly result?: IrResult | null }).result
      if (produced && isFloat32Carrier(produced)) carriers.add(produced.id)
      if (operation.kind === 'convert' && isNumberScalar(operation.result) && isFloat32Carrier(operation.source)) {
        definitions.set(operation.result.id, { kind: 'source' })
        declaredSources.add(operation.result.id)
        continue
      }
      if (operation.kind === 'convert' && isNumberScalar(operation.result) && optionalFloat32Reads.has(operation.source.value)) {
        definitions.set(operation.result.id, { kind: 'source' })
        use(operation.source.value, false)
        continue
      }
      if (operation.kind === 'convert' && isFloat32Carrier(operation.result) && isNumberScalar(operation.source)) {
        use(operation.source.value, true)
        continue
      }
      if (operation.kind === 'convert') {
        const source = operation.source.representation
        if (
          isNumberScalar(operation.result) &&
          source.kind === 'scalar' &&
          source.domain === 'number' &&
          (source.integerWidth === 'int32' || int32Values.has(operation.source.value))
        )
          int32Operands.add(operation.result.id)
        // `acc[o]!`: the element read's presence assertion is the same value.
        else if (isNumberScalar(operation.result) && int32Operands.has(operation.source.value)) int32Operands.add(operation.result.id)
      }
      // An element of an integer typed array is an integer no wider than an
      // int32, the operand an `i32` is: `acc[o] * scale` over an
      // `Int32Array` of sums and an `f32` scale is a single-precision product,
      // as `int * float` is in C, rather than a double one.
      if (
        operation.kind === 'get' &&
        operation.receiver.representation.kind === 'typed-array' &&
        integerElements.has(operation.receiver.representation.element) &&
        isElementKey(operation.key.value) &&
        (isNumberScalar(operation.result) ||
          (operation.result.representation.kind === 'optional' &&
            isNumberScalar({ representation: operation.result.representation.payload })))
      )
        int32Operands.add(operation.result.id)
      // `<<`, `>>`, `|`, `&` and `^` produce a ToInt32 result by definition
      // (ECMA-262 6.1.6.1.9-.11, .17-.19): an int32 operand like an `i32`'s,
      // so `v / (1 << e)` derived from an `f32` divides in single precision.
      if (
        operation.kind === 'compute' &&
        operation.form === 'binary' &&
        int32ResultOperators.has(operation.operator) &&
        excluded.has(operation.result.id)
      )
        int32Operands.add(operation.result.id)
      // `Math.abs` clears the sign and nothing else: a float32 operand gives a
      // float32 result, exactly as unary `-` does (`Math.abs(zr - pr)` in a
      // periodicity test stays in single precision). A square root additionally
      // requires a rounding use on every path. Even for a float input,
      // Math.floor(Math.sqrt(x)) must retain the full Number result.
      if (
        operation.kind === 'call' &&
        (absCallees.has(operation.callee.value) || sqrtCallees.has(operation.callee.value)) &&
        operation.arguments.length === 1 &&
        isNumberScalar(operation.arguments[0]!) &&
        operation.result !== null &&
        isNumberScalar(operation.result)
      ) {
        definitions.set(operation.result.id, {
          kind: sqrtCallees.has(operation.callee.value) ? 'sqrt' : 'negate',
          operand: operation.arguments[0]!.value
        })
        use(operation.arguments[0]!.value, false)
        use(operation.callee.value, false)
        continue
      }
      if (operation.kind === 'call' && isFroundCall(operation)) {
        definitions.set(operation.result!.id, { kind: 'source' })
        use(operation.arguments[0]!.value, true)
        use(operation.callee.value, false)
        continue
      }
      if (operation.kind === 'set' && operation.receiver.representation.kind === 'typed-array') {
        const elementStore =
          operation.receiver.representation.element === 'float32' && isElementKey(operation.key.value) && isNumberScalar(operation.value)
        use(operation.value.value, elementStore)
        use(operation.receiver.value, false)
        use(operation.key.value, false)
        continue
      }
      if (operation.kind === 'get' && operation.receiver.representation.kind === 'typed-array') {
        if (operation.receiver.representation.element === 'float32' && isElementKey(operation.key.value)) {
          if (isNumberScalar(operation.result)) definitions.set(operation.result.id, { kind: 'source' })
          // Under `noUncheckedIndexedAccess` the read is `T | undefined` and
          // its `!` converts it: that Number is the element or NaN, a float32
          // either way (`optionalFloat32Reads` below).
          else if (
            operation.result.representation.kind === 'optional' &&
            isNumberScalar({ representation: operation.result.representation.payload })
          )
            optionalFloat32Reads.add(operation.result.id)
        }
      } else if (operation.kind === 'compute' && isNumberScalar(operation.result)) {
        const operands = operation.operands
        if (operation.form === 'unary' && operation.operator === '-' && operands.length === 1 && isNumberScalar(operands[0]!))
          definitions.set(operation.result.id, { kind: 'negate', operand: operands[0]!.value })
        else if (
          operation.form === 'binary' &&
          roundedOperators.has(operation.operator) &&
          operands.length === 2 &&
          operands.every(isNumberScalar)
        )
          definitions.set(operation.result.id, { kind: 'arithmetic', operands: operands.map((operand) => operand.value) })
      } else if (operation.kind === 'phi' && isNumberScalar(operation.result)) {
        definitions.set(operation.result.id, { kind: 'phi', incoming: operation.incoming.map((incoming) => incoming.value.value) })
      } else if (operation.kind === 'binding-read' && isNumberScalar(operation.result)) {
        // A declared cell this body cannot store as a `float` (a module
        // global, a captured cell) still reads as a float32: the read rounds
        // what the double holds, which is what the store would have.
        if (declared.has(operation.declaration) && !admitsCell(operation.declaration))
          (definitions.set(operation.result.id, { kind: 'source' }), declaredSources.add(operation.result.id))
        else definitions.set(operation.result.id, { kind: 'cell', declaration: operation.declaration })
      } else if (operation.kind === 'binding-write') {
        const writes = cellWrites.get(operation.declaration) ?? []
        writes.push(operation.value.value)
        cellWrites.set(operation.declaration, writes)
        // A cell write is not a rounding: the cell is read back as a Number.
        // A declared cell's is: the annotation rounds every store.
        use(operation.value.value, declared.has(operation.declaration))
        continue
      }
      for (const operand of operandsOfIrOperation(operation) as readonly IrOperand[]) use(operand.value, false)
    }
  }

  // A phi joining int32 operands is one (`let m: i32` raised to a maximum
  // across branches): least fixpoint, so a loop-carried phi needs every
  // incoming value to be one.
  for (let growing = true; growing;) {
    growing = false
    for (const [value, definition] of definitions) {
      if (definition.kind !== 'phi' || int32Operands.has(value)) continue
      if (!definition.incoming.every((incoming) => int32Operands.has(incoming))) continue
      int32Operands.add(value)
      growing = true
    }
  }

  // Optimistic: every candidate is a float32 value until a premise fails, so a
  // loop-carried phi or a cell written from itself can settle at all.
  const values = new Set<IrValueId>([...definitions.keys()].filter((value) => !excluded.has(value)))
  const arithmetic = new Set<IrValueId>()
  const cells = new Set<DeclarationId>()
  for (const [declaration, writes] of cellWrites) if (admitsCell(declaration) && writes.length > 0) cells.add(declaration)
  for (const declaration of declared) if (admitsCell(declaration)) cells.add(declaration)
  const exact = (value: IrValueId): boolean =>
    values.has(value) || carriers.has(value) || float32Constants.has(value) || exactIntegers.has(value)
  // Reached forward from a declared read, through the operations that keep a
  // float32 a float32. Asked of the definitions alone: whether an operand is
  // still a float32 value is `exact`'s question, settled by `strike`.
  const derived = new Set<IrValueId>([...declaredSources, ...carriers])
  for (const [value, definition] of definitions) if (definition.kind === 'cell' && declared.has(definition.declaration)) derived.add(value)
  for (let growing = true; growing;) {
    growing = false
    for (const [value, definition] of definitions) {
      if (derived.has(value)) continue
      const operands =
        definition.kind === 'negate' || definition.kind === 'sqrt'
          ? [definition.operand]
          : definition.kind === 'arithmetic'
            ? definition.operands
            : definition.kind === 'phi'
              ? definition.incoming
              : []
      if (!operands.some((operand) => derived.has(operand))) continue
      derived.add(value)
      growing = true
    }
  }
  const strike = (): boolean => {
    let struck = false
    let changed = true
    while (changed) {
      changed = false
      for (const declaration of [...cells]) {
        if (declared.has(declaration) || (cellWrites.get(declaration) ?? []).every(exact)) continue
        cells.delete(declaration)
        changed = struck = true
      }
      for (const value of [...values]) {
        const definition = definitions.get(value)!
        const holds =
          definition.kind === 'source'
            ? true
            : definition.kind === 'negate' || definition.kind === 'sqrt'
              ? exact(definition.operand) && (definition.kind !== 'sqrt' || roundedUses.get(value) === true)
              : definition.kind === 'arithmetic'
                ? derived.has(value)
                  ? definition.operands.every((operand) => exact(operand) || int32Operands.has(operand) || literalConstants.has(operand))
                  : definition.operands.every(exact) && roundedUses.get(value) === true
                : definition.kind === 'phi'
                  ? definition.incoming.every(exact)
                  : cells.has(definition.declaration)
        if (holds) continue
        values.delete(value)
        changed = struck = true
      }
    }
    return struck
  }
  // Exact is not enough: a `let x = 0` written only with float32 constants is
  // exact too, and moving every such counter into a `float` would change the
  // storage of programs that never touch single precision. A value keeps
  // `float` storage only when a float32 source reaches it -- the least
  // fixpoint from `fround` results and `Float32Array` reads.
  const ground = (): boolean => {
    const grounded = new Set<IrValueId>()
    const groundedCells = new Set<DeclarationId>([...cells].filter((declaration) => declared.has(declaration)))
    let changed = true
    while (changed) {
      changed = false
      for (const value of values) {
        if (grounded.has(value)) continue
        const definition = definitions.get(value)!
        const reached =
          definition.kind === 'source' || definition.kind === 'arithmetic' || definition.kind === 'sqrt'
            ? true
            : definition.kind === 'negate'
              ? grounded.has(definition.operand)
              : definition.kind === 'phi'
                ? definition.incoming.some((incoming) => grounded.has(incoming))
                : groundedCells.has(definition.declaration)
        if (!reached) continue
        grounded.add(value)
        changed = true
      }
      for (const declaration of cells) {
        if (groundedCells.has(declaration) || !(cellWrites.get(declaration) ?? []).some((write) => grounded.has(write))) continue
        groundedCells.add(declaration)
        changed = true
      }
    }
    let removed = false
    for (const value of [...values]) if (!grounded.has(value)) (values.delete(value), (removed = true))
    for (const declaration of [...cells]) if (!groundedCells.has(declaration)) (cells.delete(declaration), (removed = true))
    return removed
  }
  strike()
  while (ground() && strike());

  for (const value of values) if (definitions.get(value)?.kind === 'arithmetic') arithmetic.add(value)
  return { values, bindings: cells, arithmetic }
}
