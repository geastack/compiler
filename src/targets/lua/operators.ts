import type { ComputeOperation, IrOperand, IrOperation, TestOperation } from '../../ir/model.js'
import type { Representation } from '../../representation/model.js'

export const numeric = (r: Representation) => r.kind === 'scalar' && r.domain === 'number'
export const stringNumberUnion = (r: Representation) =>
  r.kind === 'tagged-union' &&
  r.arms.some(({ value }) => value.kind === 'string') &&
  r.arms.some(({ value }) => numeric(value)) &&
  r.arms.every(({ value }) => value.kind === 'string' || numeric(value))
// Both prototypes supply these properties. Select the function at the
// property read, preserving the original method's identity and receiver.
export const commonStringNumberMethod = (r: Representation, name: string | undefined) =>
  (name === 'toString' || name === 'valueOf') && stringNumberUnion(r)
export const boolean = (r: Representation) => r.kind === 'scalar' && r.domain === 'boolean'
// A guarded optional call reads the method on a narrowed operand but
// passes the original receiver as this, including its absent alternatives.
export function presentReceiver(r: Representation, match: (r: Representation) => boolean): boolean {
  if (r.kind === 'optional') return presentReceiver(r.payload, match)
  if (r.kind === 'tagged-union') {
    const present = r.arms.filter((a) => a.value.kind !== 'undefined' && a.value.kind !== 'null')
    return present.length > 0 && present.every((a) => presentReceiver(a.value, match))
  }
  return match(r)
}
export const primitive = (r: Representation) => numeric(r) || boolean(r) || r.kind === 'string'

// Primitive addition involving dynamic values can produce exactly two primitive domains.
// The dynamic operand is evaluated once and classified before coercion.
export function dynamicNumberAddition(op: IrOperation): boolean {
  if (op.kind !== 'compute' || op.form !== 'binary' || op.operator !== '+' || op.operands.length !== 2) return false
  const result = op.result.representation
  return (
    ((result.kind === 'dynamic' && result.reason === 'declared-any-never-narrowed') ||
      (result.kind === 'tagged-union' &&
        result.arms.length === 2 &&
        result.arms.every((a) => a.runtimeDiscriminator.kind === 'carrier') &&
        result.arms.some((a) => a.value.kind === 'string') &&
        result.arms.some((a) => numeric(a.value)))) &&
    op.operands.every(
      (p) => numeric(p.representation) || (p.representation.kind === 'dynamic' && p.representation.reason === 'declared-any-never-narrowed')
    ) &&
    op.operands.some((p) => p.representation.kind === 'dynamic' && p.representation.reason === 'declared-any-never-narrowed')
  )
}

export function numericInput(r: Representation): boolean {
  return (
    primitive(r) ||
    r.kind === 'undefined' ||
    r.kind === 'null' ||
    (r.kind === 'optional' && primitive(r.payload)) ||
    (r.kind === 'record' && !r.fields.length && !r.accessors.length)
  )
}

// Operands are already evaluated SSA locals. Duplicating the reference here
// must never cause the source operation (e.g. a call or update) to run twice.
export const dynamicTruth = (v: string): string =>
  '(' + v + ' ~= nil and ' + v + ' ~= null and ' + v + ' ~= false and ' + v + ' ~= 0 and ' + v + ' ~= "" and ' + v + ' == ' + v + ')'
const truth = (r: Representation, x: string): string | null => {
  if (boolean(r)) return x
  // A typed Lua iterator returns nil on exhaustion, even when its declared yield is a primitive.
  if (numeric(r)) return '(' + x + ' ~= nil and ' + x + ' ~= 0 and ' + x + ' == ' + x + ')'
  if (r.kind === 'string') return '(' + x + ' ~= nil and ' + x + ' ~= "")'
  return null
}

// Keep bit patterns in the VM's integer domain. On a float32 Lua build
// adding 2^31 before reduction erases even 1 | 2, and converting a result
// back to float discards the low bits before a subsequent mask.
export const wordPrelude = `local function jsWord(x)
  if math.type(x) == "integer" then return (x & 0x7fffffff) - (x & 0x80000000) end
  if not (math.abs(x) < math.huge) then return 0 end
  if x < -2147483648.0 or x >= 2147483648.0 then
    x = math.fmod(x,4294967296.0)
    x = math.modf(x)
    if x < -2147483648.0 then x = x + 4294967296.0
    elseif x >= 2147483648.0 then x = x - 4294967296.0 end
  end
  return (math.modf(x))
end`

const word = (x: string) => 'jsWord(' + x + ')'

const bitwise = (operator: string, a: string, b: string): string | null => {
  const x = word(a)
  const y = word(b)
  const shift = '(' + y + ' & 31)'
  switch (operator) {
    case '&':
    case '|':
    case '^':
      return '(' + x + ' ' + (operator === '^' ? '~' : operator) + ' ' + y + ')'
    case '<<':
      return word(x + ' << ' + shift)
    case '>>':
      return `(${x} < 0 and ~((~${x}) >> ${shift}) or (${x} >> ${shift}))`
    case '>>>':
      // Logical right shift fills with zeros on both 32- and 64-bit Lua.
      // Only a zero shift can leave a negative int32 needing unsigned promotion.
      return `(${shift} == 0 and ${x} < 0 and (${x} + 4294967296.0) or ((${x} & 0xffffffff) >> ${shift}))`
    default:
      return null
  }
}

export function luaOperator(op: ComputeOperation | TestOperation, value: (operand: IrOperand) => string): string | null {
  if (op.kind === 'test') {
    if (!primitive(op.value.representation)) return null
    return op.predicate === 'to-boolean' ? truth(op.value.representation, value(op.value)) : 'true'
  }
  // A void-returning call has already run but supplies no SSA operand.
  if (op.form === 'unary' && op.operator === 'void' && op.result.representation.kind === 'undefined') return 'nil'
  const [a, b] = op.operands
  if (!a) return null
  const x = value(a)
  const left = a.representation
  const operator = op.operator
  if (op.form === 'template' && op.operands.every((part) => part.representation.kind === 'string'))
    return op.operands.map(value).join(' .. ')
  if (op.operands.length === 1) {
    if (op.form === 'update' && numeric(left)) {
      if (operator === '++') return x + ' + 1.0'
      if (operator === '--') return x + ' - 1.0'
    }
    if (op.form !== 'unary') return null
    if (
      operator === 'ToNumeric' &&
      left.kind === 'dynamic' &&
      left.reason === 'declared-any-never-narrowed' &&
      numeric(op.result.representation)
    )
      return 'numericPrimitive(' + x + ')'
    if (operator === '!') {
      const predicate = truth(left, x)
      return 'not ' + (predicate ?? dynamicTruth(x))
    }
    if (!numeric(left)) return null
    if (operator === '-') return '-(' + x + ' * 1.0)'
    if (operator === '+') return x + ' * 1.0'
    if (operator === '~') return '(~' + word(x) + ')'
    return null
  }
  if (!b || op.operands.length !== 2) return null
  const y = value(b)
  const right = b.representation
  if (op.form === 'equality' && ['==', '===', '!=', '!=='].includes(operator)) {
    if (!(numeric(left) && numeric(right)) && !(boolean(left) && boolean(right)) && !(left.kind === 'string' && right.kind === 'string'))
      return null
    return x + (operator[0] === '!' ? ' ~= ' : ' == ') + y
  }
  if (op.form !== 'binary') return null
  if (operator === '+' && left.kind === 'string' && right.kind === 'string') return x + ' .. ' + y
  if (dynamicNumberAddition(op)) {
    if (left.kind === 'dynamic' && right.kind === 'dynamic')
      return `((type(${x})=="string" or type(${y})=="string") and (additionText(${x}) .. additionText(${y})) or (1.0 * numericPrimitive(${x}) + numericPrimitive(${y})))`
    const [dynamic, number] = numeric(left) ? [y, x] : [x, y]
    const joined = numeric(left) ? 'numberText(' + number + ') .. ' + dynamic : dynamic + ' .. numberText(' + number + ')'
    return '(type(' + dynamic + ')=="string" and (' + joined + ') or (numericPrimitive(' + dynamic + ') + 1.0 * ' + number + '))'
  }
  if (!numeric(left) || !numeric(right)) return null
  if (['<', '>', '<=', '>=', '/'].includes(operator)) return x + ' ' + operator + ' ' + y
  // Numeric parameters may arrive as Lua integers through the host boundary.
  // Force floating arithmetic even for integral arguments (including n % 0).
  if (['+', '-', '*'].includes(operator)) return x + ' * 1.0 ' + operator + ' ' + y
  if (operator === '%') return 'math.fmod(' + x + ' * 1.0,' + y + ' * 1.0)'
  if (operator === '**')
    return '(math.abs(' + x + ') == 1 and not (math.abs(' + y + ') < math.huge) and (0.0/0.0) or ' + x + ' ^ ' + y + ')'
  return bitwise(operator, x, y)
}
