import type { DeclarationId, FunctionId, IrValueId } from '../identity/ids.js'
import type { ClassLayout, ClassMethod } from '../projection/classes.js'
import { abiOfCallee } from '../projection/callee.js'
import {
  classDynamicMethodShadowOf,
  classFamilyOverridesOf,
  classPresentMethodArmsOf,
  classPrototypeMethodKeysOf,
  classPrototypeMethodValueArmsOf
} from '../projection/dispatch.js'
import { classMemberOf, classMethodOverrideOf } from '../projection/fields.js'
import { heldMethodCopyOf, publishedMethodCopyOf } from '../projection/method-values.js'
import { nativeUnboundMethodContractOf } from '../conversion/native-method.js'
import type { CallableAbi, Representation } from '../representation/model.js'
import { representationKey } from '../representation/model.js'
import { allOperationsOf, type GetOperation, type IrBody, type IrOperation } from './model.js'
import { hostTemplateFrameOf } from './call-entry.js'
import { hostTemplateOfRead, type HostTemplate } from '../representation/host-templates.js'
import { operandsOfIrOperation } from './queries.js'

/** Immediate native calls can consume the method selection without building a Function object. */
const deferredMethodValues = new WeakMap<IrBody, ReadonlySet<IrValueId>>()

export const deferredMethodValuesOf = (body: IrBody): ReadonlySet<IrValueId> => {
  const remembered = deferredMethodValues.get(body)
  if (remembered !== undefined) return remembered
  const immediate = new Set<IrValueId>()
  const escaped = new Set<IrValueId>()
  // Reuse the sole-use walk. Bodies without these static names need no
  // extra maps. hostTemplateOfRead and the checked frame decide eligibility.
  let keys: Map<IrValueId, string> | undefined
  let reads: Map<IrValueId, HostTemplate> | undefined
  let consumed: Set<IrValueId> | undefined
  for (const block of body.blocks.values())
    for (const operation of allOperationsOf(block)) {
      if (
        operation.kind === 'constant' &&
        operation.literal === 'string' &&
        (operation.text === 'from' || operation.text === 'fromEntries')
      )
        (keys ??= new Map()).set(operation.result.id, operation.text)
      if (
        keys &&
        operation.kind === 'get' &&
        operation.receiver.representation.kind === 'native-handle' &&
        !operation.hostMethod &&
        !escaped.has(operation.result.id)
      ) {
        const name = keys.get(operation.key.value)
        const template = name && hostTemplateOfRead(operation.receiver.representation, name, operation.result.representation)
        if (template === 'array-from' || template === 'object-from-entries') (reads ??= new Map()).set(operation.result.id, template)
      }
      if (operation.kind === 'call') {
        const value = operation.callee.value
        if (reads?.has(value)) {
          if (reads.get(value) === operation.hostTemplate && hostTemplateFrameOf(operation, undefined, null, null) === true)
            (consumed ??= new Set()).add(value)
          else reads.delete(value)
        }
        const target = operation.target
        if (target !== undefined && target.kind !== 'unresolved') immediate.add(operation.callee.value)
        else escaped.add(operation.callee.value)
      }
      for (const operand of operandsOfIrOperation(operation)) {
        if (
          operation.kind === 'call' &&
          operand.value === operation.callee.value &&
          operation.receiver?.value !== operand.value &&
          !operation.arguments.some((argument) => argument.value === operand.value)
        )
          continue
        escaped.add(operand.value)
        reads?.delete(operand.value)
      }
    }
  const values = new Set([...immediate].filter((value) => !escaped.has(value)))
  if (consumed) {
    for (const value of consumed) if (!reads?.has(value)) consumed.delete(value)
    deferredIterables.set(body, consumed)
  }
  deferredMethodValues.set(body, values)
  return values
}

// A deferred host read used only by its native template is not
// materialized. Keep every argument and the actual result in the inventory,
// but not the ambient Iterable<T> function signature that has no C++ slot.
const deferredIterables = new WeakMap<IrBody, ReadonlySet<IrValueId>>()
const noIterables: ReadonlySet<IrValueId> = new Set()
export const iterableTemplateReadsOf = (body: IrBody): ReadonlySet<IrValueId> => {
  deferredMethodValuesOf(body)
  return deferredIterables.get(body) ?? noIterables
}

const receiverArmsOf = (receiver: Representation): readonly Representation[] =>
  receiver.kind === 'optional'
    ? receiverArmsOf(receiver.payload)
    : receiver.kind === 'tagged-union'
      ? receiver.arms.flatMap((arm) => receiverArmsOf(arm.value))
      : [receiver]

export interface NativeMethodFrameInput {
  readonly source: Representation
  readonly target: Representation
}

export interface NativeMethodSourceInput extends NativeMethodFrameInput {
  readonly key: string
  readonly callable: FunctionId | null
  readonly origin: 'prototype' | 'own'
}

/** Match the source-proven lookup choices to the class layout consumed by the emitter. */
export const exactComputedPrototypeMethodsOf = (
  operation: GetOperation,
  classes: ReadonlyMap<DeclarationId, ClassLayout>
): readonly { readonly key: string; readonly method: ClassMethod | null }[] | null => {
  const proof = operation.exactComputedPrototypeMethods
  const receiver = operation.receiver.representation
  const result = operation.result.representation
  const keys = operation.provenKeyTexts
  if (
    !proof ||
    receiver.kind !== 'class-ref' ||
    receiver.declaration !== proof.owner ||
    operation.key.representation.kind !== 'string' ||
    result.kind !== 'optional' ||
    result.absence !== 'undefined' ||
    result.payload.kind !== 'function-value-dispatch' ||
    !keys?.length ||
    proof.methods.length !== keys.length
  )
    return null
  const methods: { key: string; method: ClassMethod | null }[] = []
  for (const key of keys) {
    const choice = proof.methods.find((item) => item.key === key)
    if (!choice) return null
    const member = classMemberOf(classes, proof.owner, key)
    if (choice.callable === null && member === null) methods.push({ key, method: null })
    else if (member?.kind === 'method' && member.method.callable === choice.callable) methods.push({ key, method: member.method })
    else return null
  }
  return methods
}

/** A selected prototype method is present. Adapt the function before injecting
 * it into the optional property value, keeping absence and own shadows separate. */
export const prototypeMethodCarrierOf = (published: Representation): Representation =>
  published.kind === 'optional' && published.absence === 'undefined' && published.payload.kind === 'function-value-dispatch'
    ? published.payload
    : published

/** The physical methods selected by the same allocation and copy rules as a native property read. */
export const nativeMethodSourceInputsOf = (
  operation: GetOperation,
  keyText: string | null,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  abis: ReadonlyMap<FunctionId, CallableAbi>,
  body?: IrBody,
  definitionOf?: (value: IrValueId) => IrOperation | null
): readonly NativeMethodSourceInput[] => {
  if (body && deferredMethodValuesOf(body).has(operation.result.id)) return []
  const target = operation.result.representation
  const held = abiOfCallee(target)
  const inputs = new Map<string, NativeMethodSourceInput>()
  const add = (key: string, callable: FunctionId | null, origin: 'prototype' | 'own', source: Representation): void => {
    const carrier = origin === 'prototype' ? prototypeMethodCarrierOf(target) : target
    inputs.set(`${origin}:${key}:${callable ?? ''}:${representationKey(source)}->${representationKey(carrier)}`, {
      key,
      callable,
      origin,
      source,
      target: carrier
    })
  }
  const definition =
    definitionOf ??
    ((value: IrValueId): IrOperation | null => {
      if (body === undefined) return null
      for (const block of body.blocks.values())
        for (const candidate of allOperationsOf(block)) if ('result' in candidate && candidate.result?.id === value) return candidate
      return null
    })
  const abiOf = (callable: FunctionId): CallableAbi | null => abis.get(callable) ?? null
  const exact = exactComputedPrototypeMethodsOf(operation, classes)
  if (exact !== null) {
    for (const { key, method } of exact) {
      if (!method?.callable || (keyText !== null && keyText !== key)) continue
      const abi = abiOf(method.callable)
      if (abi !== null) add(key, method.callable, 'prototype', { kind: 'function-value-dispatch', abi })
    }
    return [...inputs.values()]
  }
  // A shadow a dynamic write installed is read out of the expando table as the
  // slot would have held it: the method's own convention, without a receiver
  // (`ClassLayout.dynamicMethodShadows`).
  const shadowOf = (abi: CallableAbi): Representation => ({ kind: 'function-value-dispatch', abi: { ...abi, receiver: null } })
  const shadows: Representation[] = []
  const union = operation.receiver.representation.kind === 'tagged-union'
  for (const receiver of receiverArmsOf(operation.receiver.representation)) {
    if (receiver.kind !== 'class-ref') continue
    const staticDispatch =
      definition(operation.receiver.value)?.kind === 'receiver' &&
      body?.abi?.receiver?.kind === 'class-ref' &&
      body.abi.receiver.declaration !== receiver.declaration
    const keys =
      keyText === null
        ? (operation.provenKeyTexts ?? (target.kind === 'dynamic' ? classPrototypeMethodKeysOf(classes, receiver.declaration) : []))
        : [keyText]
    for (const key of keys) {
      const member = classMemberOf(classes, receiver.declaration, key)
      if (target.kind === 'dynamic' && !staticDispatch) {
        const arms = classPrototypeMethodValueArmsOf(classes, receiver.declaration, key)
        for (const arm of arms ?? []) {
          const method = arm.method
          const abi = method === null ? null : abiOf(method.callable)
          if (abi !== null) add(key, method!.callable, 'prototype', { kind: 'function-value-dispatch', abi })
          const own = classMethodOverrideOf(classes, arm.allocation, key)
          if (own !== null) add(key, null, 'own', own.value)
          else if (abi !== null && classDynamicMethodShadowOf(classes, arm.allocation, key)) add(key, null, 'own', shadowOf(abi))
        }
        continue
      }
      if (member?.kind !== 'method') continue
      const overridden = !staticDispatch && classFamilyOverridesOf(classes, receiver.declaration, key).length > 0
      // Filled element by element rather than joined from `arms.map(...)` and
      // `[member.method]`: a native build carries those two arrays as different
      // layouts of `ClassMethod[]`, and the join's store into the declared type
      // selected one arm unchecked and read the other's records through it.
      const methods: ClassMethod[] = []
      if (overridden) for (const arm of classPresentMethodArmsOf(classes, receiver.declaration, key) ?? []) methods.push(arm.method)
      else methods.push(member.method)
      for (const method of methods) {
        const selected = union
          ? publishedMethodCopyOf(classes, abiOf, method, key, target)
          : held !== null
            ? heldMethodCopyOf(classes, abiOf, method, key, held)
            : method
        const abi = selected.callable === null ? null : abiOf(selected.callable)
        if (abi !== null) add(key, selected.callable, 'prototype', { kind: 'function-value-dispatch', abi })
        if (abi !== null && !staticDispatch && classDynamicMethodShadowOf(classes, receiver.declaration, key)) shadows.push(shadowOf(abi))
      }
      const own = staticDispatch ? null : classMethodOverrideOf(classes, receiver.declaration, key)
      if (own !== null) add(key, null, 'own', own.value)
      else for (const shadow of shadows.splice(0)) add(key, null, 'own', shadow)
      shadows.length = 0
    }
  }
  return [...inputs.values()]
}

/** Non-contextual physical frames remain ordinary census demands, including unsupported pairs. */
export const nativeMethodFrameInputsOf = (
  operation: GetOperation,
  keyText: string | null,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  abis: ReadonlyMap<FunctionId, CallableAbi>,
  body?: IrBody,
  definitionOf?: (value: IrValueId) => IrOperation | null
): readonly NativeMethodFrameInput[] => {
  const inputs = new Map<string, NativeMethodFrameInput>()
  const published = operation.result.representation
  for (const { source, target } of nativeMethodSourceInputsOf(operation, keyText, classes, abis, body, definitionOf)) {
    if (target !== published)
      inputs.set(`${representationKey(target)}->${representationKey(published)}`, { source: target, target: published })
    if (nativeUnboundMethodContractOf(source, target) !== null || representationKey(source) === representationKey(target)) continue
    inputs.set(`${representationKey(source)}->${representationKey(target)}`, { source, target })
  }
  return [...inputs.values()]
}
