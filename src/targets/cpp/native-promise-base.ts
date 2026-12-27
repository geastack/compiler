import type { Representation } from '../../representation/model.js'
import { representationKey } from '../../representation/model.js'
import { cppAbiParameterType, cppTypeOf } from './types.js'

/** One argument reaching a native promise base, already rendered as C++. */
export interface NativePromiseBaseArgument {
  readonly representation: Representation
  readonly text: string
}

type NativePromise = Extract<Representation, { readonly kind: 'promise' }>

/**
 * The checker flattens T | PromiseLike<T> when T is itself a union, and
 * factors out the absence when T also contains null or undefined. Rebuild
 * the two actual resolution choices for the runtime resolver. The original
 * executor still receives its own callable type, including deferred uses of
 * resolve and the original reject function.
 */
export const promiseExecutorText = (promise: NativePromise, executor: NativePromiseBaseArgument): string => {
  const carrier = executor.representation
  const payload = promise.value
  if (payload.kind !== 'optional' || (carrier.kind !== 'function' && carrier.kind !== 'function-value-dispatch')) return executor.text
  const frame = carrier.abi
  const resolver = frame.parameters[0]?.value
  if (
    (resolver?.kind !== 'function' && resolver?.kind !== 'function-value-dispatch') ||
    frame.receiver !== null ||
    frame.parameters.length > 2 ||
    frame.restFrom !== null ||
    resolver.abi.receiver !== null ||
    resolver.abi.parameters.length !== 1 ||
    resolver.abi.result.kind !== 'void'
  )
    return executor.text
  const parameter = resolver.abi.parameters[0]!
  const resolution = parameter.value
  if (resolution.kind !== 'optional' || resolution.absence !== payload.absence || resolution.payload.kind !== 'tagged-union')
    return executor.text
  const cases: string[] = []
  for (const [index, arm] of resolution.payload.arms.entries()) {
    const key = representationKey(arm.value)
    const source = `(*gea_input).get<${index}>()`
    let value: string
    if (key === representationKey(promise)) value = `gea_resolution::ofArm<1>(${source})`
    else {
      let immediate = source
      if (key !== representationKey(payload.payload)) {
        if (payload.payload.kind !== 'tagged-union') return executor.text
        const destination = payload.payload.arms.findIndex((entry) => representationKey(entry.value) === key)
        if (destination < 0) return executor.text
        immediate = `${cppTypeOf(payload.payload)}::ofArm<${destination}>(${source})`
      }
      value = `gea_resolution::ofArm<0>(${cppTypeOf(payload)}(${immediate}))`
    }
    cases.push(`if ((*gea_input).is<${index}>()) return gea_resolve.call(${value});`)
  }
  const rejecter = frame.parameters[1]
  const rejectType = rejecter ? `, ${cppAbiParameterType(rejecter)}` : ''
  return (
    `[&]() { using gea_resolution = gea::TaggedUnion<${cppTypeOf(payload)}, ${cppTypeOf(promise)}>; ` +
    'using gea_resolver = gea::CallableObject<void(gea_resolution)>; ' +
    `using gea_executor = gea::CallableObject<void(gea_resolver${rejectType})>; ` +
    `return gea_executor::adaptSource(${executor.text}, [](void* gea_env, gea_resolver gea_resolver_entry${rejecter ? rejectType + ' gea_reject' : ''}) { ` +
    `auto gea_adapted = ${cppTypeOf(resolver)}::adaptSource(std::move(gea_resolver_entry), [](void* gea_entry, ${cppAbiParameterType(parameter)} gea_input) { ` +
    'const auto& gea_resolve = *static_cast<gea_resolver*>(gea_entry); ' +
    `if (!gea_input.has_value()) return gea_resolve.call(gea_resolution::ofArm<0>(${cppTypeOf(payload)}{})); ` +
    `${cases.join(' ')} gea::host::unhomedUnionArm<void>((*gea_input).index()); }); ` +
    `static_cast<${cppTypeOf(carrier)}*>(gea_env)->call(std::move(gea_adapted)${rejecter ? ', gea_reject' : ''}); }); }()`
  )
}

/**
 * `super(executor)` against the intrinsic `Promise` base, as statements run
 * on a receiver that already exists -- shared by a written `super(...)` and
 * the implicit `constructor(...args) { super(...args) }`, for
 * `native-error-base.ts`'s reason: they are one language step.
 *
 * ECMA-262 27.2.3.1: the promise the resolving functions settle is the
 * derived struct's own base subobject, so every copy of the instance viewed
 * as its promise observes the settlement. The executor is the callable the
 * lowering already typed against `PromiseConstructor`'s construct signature,
 * which is the same carrier `new Promise(executor)` hands the runtime.
 */
export const nativePromiseBaseInitializeStatements = (
  receiverName: string,
  base: NativePromise,
  args: readonly (NativePromiseBaseArgument | undefined)[]
): readonly string[] | string => {
  const executor = args[0]
  // 27.2.3.1 step 2: an executor that is not callable is a TypeError; the
  // checker admits no call without one, so a missing or non-callable carrier
  // is a lowering this renderer refuses rather than a promise left pending.
  if (executor === undefined || args.length !== 1) {
    return `a Promise base is initialized with exactly one executor; this super call passes ${args.length}`
  }
  const carrier = executor.representation
  if (carrier.kind !== 'function' && carrier.kind !== 'function-value-dispatch') {
    return `a Promise base's executor is carried as "${representationKey(carrier)}", which is not a callable this runtime can run`
  }
  const target = `static_cast<${cppTypeOf(base)}&>(*${receiverName})`
  const helper = base.value.kind === 'void' ? 'initializeVoid' : `initialize<${cppTypeOf(base.value)}>`
  return [`gea::host::PromiseConstructor::${helper}(${target}, ${promiseExecutorText(base, executor)});`]
}
