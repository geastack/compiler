import type { IrOperation, IrOperand } from '../../ir/model.js'

// next() called as an ordinary TS method returns the complete IteratorResult.
// Keep it separate from for-of's iterator-next operation, which projects
// only the yielded value and retains the done bit on the iterator.
export function emitDelegate(
  op: IrOperation,
  value: (o: IrOperand) => string,
  key: (o: IrOperand) => string | undefined,
  put: (expr: string) => void,
  lines: string[],
  refuse: (reason: string) => never
): boolean {
  if (op.kind === 'get') {
    const receiver = op.receiver.representation
    const name = key(op.key)
    if (receiver.kind === 'iterator') {
      if (name !== 'next' || op.result.representation.kind !== 'function-value-dispatch') return refuse('unsupported iterator member')
      put(value(op.receiver) + '.next')
      return true
    }
    if (
      receiver.kind === 'tagged-union' &&
      (name === 'done' || name === 'value') &&
      receiver.arms.every((a) => a.value.kind === 'native-record-ref' && a.value.native === null)
    ) {
      put(value(op.receiver) + '.' + name)
      return true
    }
  }
  if (op.kind === 'call' && op.thisArgument?.representation.kind === 'iterator') {
    if (
      op.target ||
      (op.receiver && op.receiver.value !== op.thisArgument.value) ||
      op.callee.representation.kind !== 'function-value-dispatch' ||
      op.arguments.length > 1
    )
      return refuse('unsupported iterator invocation')
    const call = value(op.callee) + '(' + [op.thisArgument, ...op.arguments].map(value).join(',') + ')'
    if (op.result) put(call)
    else lines.push(call)
    return true
  }
  return false
}
