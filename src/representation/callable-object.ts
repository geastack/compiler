import type { Representation } from './model.js'

/** These carriers preserve a Function object's shared property-table identity. */
export const isNativeCallableCarrier = (kind: Representation['kind']): boolean =>
  kind === 'function' ||
  kind === 'function-family' ||
  kind === 'function-value-family' ||
  kind === 'function-value-dispatch' ||
  kind === 'function-and-constructor'

// Function constrains the callable itself, never the values in its
// argument list or its return value. The checker gives those slots any.
export function dynamicCallValue(callee: Representation): Representation {
  return callee.kind === 'dynamic' && callee.reason === 'untyped-callable'
    ? { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
    : callee
}
