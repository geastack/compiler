import type { IrOperand, IrOperation } from '../../ir/model.js'
import { representationKey, type Representation } from '../../representation/model.js'
import { primitive } from './operators.js'

export const recordHelpers = ['allocation:object-literal:record']
export const recordProperties = ['record:define-own-property:false', 'record:get:false', 'record:set:false']

type RecordLayout = Extract<Representation, { kind: 'record' }>

function dataValue(r: Representation): boolean {
  if (r.kind === 'array-object') return !r.recursive && !r.extension && dataValue(r.element)
  return primitive(r) || recordRepresentation(r)
}

// A Lua table preserves the allocation through copies of a reference. A
// plain slot is faithful only for required data fields with no possible
// descriptor or missing-vs-undefined distinction.
export const recordRepresentation = (r: Representation): r is RecordLayout =>
  r.kind === 'record' && !r.accessors.length && r.fields.every(({ required, value }) => required && dataValue(value))

export function emitRecord(
  op: IrOperation,
  value: (operand: IrOperand) => string,
  key: (operand: IrOperand) => string | undefined,
  put: (expression: string) => void,
  lines: string[],
  refuse: (detail: string) => never,
  quote: (text: string) => string,
  folded = false
): boolean {
  function checkField(layout: RecordLayout, name: string, actual: Representation) {
    const field = layout.fields.find((field) => field.key === name)
    if (!field || representationKey(field.value) !== representationKey(actual)) refuse('incompatible record property ' + name)
  }
  if (op.kind === 'allocate-record' && op.result.representation.kind === 'record') {
    const layout = op.result.representation
    if (!op.ordinaryObjectPrototype || op.accessorImplementations?.length || !recordRepresentation(layout))
      return refuse('expected an ordinary object with required data properties')
    const fields = op.fields.map((field) => {
      checkField(layout, field.key, field.value.representation)
      return '[' + quote(field.key) + '] = ' + value(field.value)
    })
    put('{' + fields.join(', ') + '}')
    return true
  }
  if (op.kind === 'compute' && op.form === 'equality' && ['===', '!==', '==', '!='].includes(op.operator)) {
    const [left, right] = op.operands
    if (!left || !right || !recordRepresentation(left.representation) || !recordRepresentation(right.representation)) return false
    // A structural comparison would conflate equal fields with shared identity.
    put((op.operator[0] === '!' ? 'not ' : '') + 'rawequal(' + value(left) + ',' + value(right) + ')')
    return true
  }
  if (op.kind === 'compute' && op.form === 'require-object-coercible') {
    const operand = op.operands[0]
    if (!operand || !recordRepresentation(operand.representation)) return false
    put(value(operand))
    return true
  }
  if (op.kind !== 'get' && op.kind !== 'set' && op.kind !== 'define-own-property') return false
  const layout = op.receiver.representation
  if (layout.kind !== 'record') return false
  if (!recordRepresentation(layout)) return refuse('unsupported record layout')
  const name = key(op.key) ?? refuse('computed record property')
  const receiver = value(op.receiver)
  const slot = receiver + '[' + quote(name) + ']'
  if (op.kind === 'get') {
    checkField(layout, name, op.result.representation)
    put(slot)
  } else {
    if (op.kind === 'define-own-property') {
      const { writable, enumerable, configurable } = op.attributes
      if (!writable || !enumerable || !configurable) return refuse('custom record property attributes')
    }
    checkField(layout, name, op.value.representation)
    if (!folded) lines.push(slot + ' = ' + value(op.value))
    // Both operations thread their receiver. Assignment expressions
    // independently retain the RHS operand in the enclosing IR.
    if (op.result) put(receiver)
  }
  return true
}
