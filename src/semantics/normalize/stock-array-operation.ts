import ts from '#typescript'
import type { IntrinsicProtocolRequirement } from './deferred-intrinsic-protocols.js'
import type { ValueFlowIndex } from './flow/model.js'
import { privateStartupObservationBoundary } from './property-key-domain.js'
import { unwrapErasedExpression } from './producers/erasure.js'
import { sourceObjectPrototypeAbsenceOf, sourcePrototypeAbsenceOf } from './source-object-prototype-absence.js'

export const stockLiteralStringSplitOf = (checker: ts.TypeChecker, call: ts.CallExpression, flow?: ValueFlowIndex) => {
  const callee = unwrapErasedExpression(call.expression)
  const [argument] = call.arguments
  if (
    ts.isOptionalChain(call) ||
    !ts.isPropertyAccessExpression(callee) ||
    ts.isOptionalChain(callee) ||
    callee.name.text !== 'split' ||
    call.arguments.length !== 1 ||
    !argument
  )
    return null
  const receiver = unwrapErasedExpression(callee.expression)
  const separator = unwrapErasedExpression(argument)
  if (!ts.isStringLiteralLike(receiver) || !ts.isStringLiteralLike(separator)) return null
  const stringAbsence = sourcePrototypeAbsenceOf(checker, 'String', ['@@split'], call)
  const objectAbsence = sourceObjectPrototypeAbsenceOf(checker, ['@@split'], call)
  if (!stringAbsence || !objectAbsence) return null
  const requirements: readonly IntrinsicProtocolRequirement[] = [
    stringAbsence,
    objectAbsence,
    { intrinsic: 'String', prototypeKeys: { names: ['split'] }, location: call }
  ]
  const atStartup = flow && privateStartupObservationBoundary(checker, flow, call)
  return {
    receiver,
    separator,
    requirements: atStartup ? requirements.map((requirement) => ({ ...requirement, prototypeStartupObserverFlow: flow })) : requirements
  }
}

export const stockArrayEffectMemberOf = (call: ts.CallExpression): ts.PropertyAccessExpression | null => {
  const access = unwrapErasedExpression(call.expression)
  if (!ts.isPropertyAccessExpression(access) || ts.isOptionalChain(access) || ts.isOptionalChain(call)) return null
  if (access.name.text === 'pop') return call.arguments.length === 0 ? access : null
  return access.name.text === 'push' && !call.arguments.some(ts.isSpreadElement) ? access : null
}

export const stockArrayPushApplySyntax = (call: ts.CallExpression) => {
  const apply = unwrapErasedExpression(call.expression)
  if (!ts.isPropertyAccessExpression(apply) || ts.isPropertyAccessChain(apply) || apply.name.text !== 'apply') return null
  const push = unwrapErasedExpression(apply.expression)
  if (!ts.isPropertyAccessExpression(push) || ts.isPropertyAccessChain(push) || push.name.text !== 'push') return null
  const [receiver, argumentsArray] = call.arguments
  if (
    ts.isCallChain(call) ||
    call.arguments.length !== 2 ||
    !receiver ||
    !argumentsArray ||
    ts.isSpreadElement(receiver) ||
    ts.isSpreadElement(argumentsArray)
  )
    return null
  return { push, receiver, argumentsArray }
}

/** Push and pop touch their own length and can reach inherited indexed
 * setters/getters. The receiver proof separately closes own descriptors. */
export const stockArrayEffectRealmRequirements = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  call: ts.CallExpression,
  method: string,
  protectsPrototypeSetter = true,
  indexedWrites?: readonly string[]
): readonly IntrinsicProtocolRequirement[] => {
  const atStartup = privateStartupObservationBoundary(checker, flow, call)
  const observation = atStartup ? { prototypeStartupObserverFlow: flow } : {}
  const names = [...(protectsPrototypeSetter ? ['__proto__'] : []), ...(indexedWrites ?? [])]
  const numeric = indexedWrites === undefined ? { numeric: true } : {}
  return [
    { intrinsic: 'Array', member: 'prototype', location: call },
    { intrinsic: 'Object', member: 'prototype', location: call },
    { intrinsic: 'Array', prototypeKeys: { names: [method, ...names], ...numeric }, location: call, ...observation },
    {
      intrinsic: 'Object',
      prototypeKeys: { ...(names.length ? { names } : {}), ...numeric },
      location: call,
      ...observation
    }
  ]
}
