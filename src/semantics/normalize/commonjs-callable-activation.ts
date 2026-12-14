import ts from '#typescript'
import type { ValueFlowIndex } from './flow/model.js'
import type { SourceCommonJsCallableInstallation, SourceCommonJsExportInstallation } from './flow/source-commonjs-exports.js'
import { isModuleExportedDeclaration, isTypePositionReference } from './flow/targets.js'
import { sourceBindingValuesOf } from './flow/value-provenance.js'
import { deferredIntrinsicProtocolLedgerOf, type IntrinsicProtocolRequirement } from './deferred-intrinsic-protocols.js'
import { outermostErasureOf } from './producers/erasure.js'

const watchedActivation = process.env['GEA_DEBUG_CJS_ACTIVATION']
  ?.split(',')
  .map((selector) => selector.trim())
  .filter(Boolean)
const reportedActivation = new WeakMap<ts.Node, Set<string>>()
export const reportCommonJsActivation = (installation: ts.Node, reason: string, witness?: ts.Node): void => {
  if (!watchedActivation?.length || !ts.isBinaryExpression(installation)) return
  const file = installation.getSourceFile()
  if (!file || (installation.left.flags & ts.NodeFlags.Synthesized) !== 0) return
  const left = installation.left.getText(file)
  if (!watchedActivation.some((selector) => left.includes(selector))) return
  let reasons = reportedActivation.get(installation)
  if (!reasons) reportedActivation.set(installation, (reasons = new Set()))
  if (reasons.has(reason)) return
  reasons.add(reason)
  const place = (node: ts.Node): string => {
    const file = node.getSourceFile()
    if (!file || (node.flags & ts.NodeFlags.Synthesized) !== 0) return `<synthetic ${ts.SyntaxKind[node.kind]}>`
    const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file))
    return `${file.fileName}:${line + 1}:${character + 1} ${node.getText(file).replace(/\s+/g, ' ').slice(0, 100)}`
  }
  process.stderr.write(`[CJS-ACTIVATION] ${place(installation.left)} ${reason}${witness ? ` at ${place(witness)}` : ''}\n`)
}

/** A published value can be used or passed on at any authenticated read. */
export const commonJsExportPublicationReads = (
  flow: ValueFlowIndex,
  publication: SourceCommonJsExportInstallation,
  initialStorePrecedes: (statement: ts.Statement, read: ts.Expression) => boolean,
  options: {
    readonly atObservation?: (requirement: IntrinsicProtocolRequirement) => IntrinsicProtocolRequirement
    readonly probesAreObservations?: boolean
  } = {}
): readonly ts.Expression[] | null => {
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (!publication.runtimeReadersClosed || !ledger) {
    reportCommonJsActivation(publication.requirement.location, publication.runtimeReadersClosed ? 'no ledger' : 'runtime readers open')
    return null
  }
  return ledger.guard(
    () => {
      const atObservation = options.atObservation ?? ((requirement: IntrinsicProtocolRequirement) => requirement)
      const store = atObservation(publication.requirement)
      if (!ledger.include([store])) {
        if (watchedActivation)
          reportCommonJsActivation(
            publication.requirement.location,
            ledger.accepts(store) ? 'publication store has no capture' : 'publication store revoked by replay'
          )
        return null
      }
      const observedProbes: ts.Expression[] = []
      for (const probe of publication.probes) {
        if (probe.initialStore && initialStorePrecedes(probe.initialStore, probe.read)) continue
        if (options.probesAreObservations) {
          // A getter can expose the wrapper when this read runs. For an
          // ordering proof, keep that possible entry at the actual Get.
          observedProbes.push(probe.read)
          continue
        }
        const absence = probe.captureAbsence ?? probe.absence
        if (!absence || !ledger.include([atObservation(absence)])) {
          reportCommonJsActivation(
            publication.requirement.location,
            absence ? 'startup probe rejected' : 'startup probe has no absence',
            probe.read
          )
          return null
        }
      }
      return observedProbes.length ? [...publication.reads, ...observedProbes] : publication.reads
    },
    (reads) => reads !== null
  )
}

/** Call sites for a callable placed on a closed CommonJS wrapper.
 * The installation and startup probes are separate from using the wrapper as
 * a lifetime value/lookup proof. An open alias keeps activation unknown. */
export const commonJsCallableActivationSites = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  publication: SourceCommonJsCallableInstallation,
  initialStorePrecedes: (statement: ts.Statement, read: ts.Expression) => boolean
): readonly ts.CallExpression[] | null => {
  if (!publication.runtimeReadersClosed) return null
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (!ledger) return null
  return ledger.guard(
    () => {
      const calls: ts.CallExpression[] = []
      const directCall = (source: ts.Expression): boolean => {
        const read = outermostErasureOf(source)
        const call = read.parent
        if (!ts.isCallExpression(call) || ts.isOptionalChain(call) || call.expression !== read) return false
        calls.push(call)
        return true
      }
      const readers = commonJsExportPublicationReads(flow, publication, initialStorePrecedes)
      if (!readers) return null
      for (const observed of readers) {
        const read = outermostErasureOf(observed)
        const holder = read.parent
        if (
          ts.isVariableDeclaration(holder) &&
          holder.initializer === read &&
          ts.isIdentifier(holder.name) &&
          !isModuleExportedDeclaration(checker, holder, null)
        ) {
          const values = sourceBindingValuesOf(checker, flow, holder)
          if (values?.length !== 1 || values[0] !== read) return null
          if (!flow.referencesToDeclaration(holder).every((use) => use === holder.name || isTypePositionReference(use) || directCall(use)))
            return null
        } else if (!directCall(observed)) return null
      }
      return calls
    },
    (calls) => calls !== null
  )
}
