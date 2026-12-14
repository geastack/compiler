import type ts from '#typescript'
import type { ValueFlowIndex } from './model.js'
import type { IntrinsicProtocolRequirement } from '../deferred-intrinsic-protocols.js'

/** Exact fixed-export identities authenticated by the CommonJS wrapper census.
 * The source session still closes every consumer and stored value separately.
 * @semanticCategory generic-primitive
 */
export interface SourceCommonJsExportIdentities {
  readonly scopes: ReadonlySet<ts.SourceFile>
  readonly values: ReadonlyMap<ts.Expression, ts.Expression>
  readonly publications: ReadonlyMap<ts.BinaryExpression, readonly ts.Expression[]>
  readonly exportInstallations?: ReadonlyMap<ts.BinaryExpression, SourceCommonJsExportInstallation>
  /** Entry allocation identities are separate from promises about individual export slots. */
  readonly wrapperObjects?: ReadonlyMap<ts.ObjectLiteralExpression, SourceCommonJsWrapperObject>
  readonly memberValues?: ReadonlyMap<ts.Expression, readonly ts.Expression[]>
  readonly requirements?: ReadonlyMap<ts.Expression, IntrinsicProtocolRequirement>
  readonly unreadCallableStores?: ReadonlyMap<ts.Statement, IntrinsicProtocolRequirement>
  readonly startupObserverReceipts?: ReadonlySet<IntrinsicProtocolRequirement>
  readonly initializationIsAcyclic?: (file: ts.SourceFile) => boolean
  readonly initializationPrecedesSite?: (file: ts.SourceFile, site: ts.Expression) => boolean
}

export interface SourceCommonJsWrapperObject {
  readonly references: readonly ts.Expression[]
  readonly openObservers: boolean
}

export interface SourceCommonJsExportInstallation {
  readonly callable?: ts.FunctionLikeDeclaration
  readonly reads: readonly ts.Expression[]
  /** Startup reads that could look past the wrapper into the prototype. */
  readonly probes: readonly SourceCommonJsActivationProbe[]
  readonly runtimeReadersClosed: boolean
  /** Guards wrapper stores only. A consumer using a namespace read, or
   * closing activation, must establish its lookup and other ingress effects. */
  readonly requirement: IntrinsicProtocolRequirement
}
export interface SourceCommonJsCallableInstallation extends SourceCommonJsExportInstallation {
  readonly callable: ts.FunctionLikeDeclaration
}
const hasCallable = (installation: SourceCommonJsExportInstallation): installation is SourceCommonJsCallableInstallation =>
  installation.callable !== undefined

export interface SourceCommonJsActivationProbe {
  readonly read: ts.Expression
  readonly initialStore?: ts.Statement
  readonly absence: IntrinsicProtocolRequirement | null
  /** Joint absence of sibling Gets needed only to close startup activation. */
  readonly captureAbsence?: IntrinsicProtocolRequirement
}

const identities = new WeakMap<ValueFlowIndex, SourceCommonJsExportIdentities>()

export const attachSourceCommonJsExportIdentities = (flow: ValueFlowIndex, source: SourceCommonJsExportIdentities): void => {
  identities.set(flow, source)
}

export const sourceCommonJsExportValueOf = (flow: ValueFlowIndex, expression: ts.Expression): ts.Expression | null =>
  identities.get(flow)?.values.get(expression) ?? null

export const sourceCommonJsWrapperObjectOf = (flow: ValueFlowIndex, root: ts.ObjectLiteralExpression): SourceCommonJsWrapperObject | null =>
  identities.get(flow)?.wrapperObjects?.get(root) ?? null

export const sourceCommonJsExportMemberValuesOf = (flow: ValueFlowIndex, expression: ts.Expression): readonly ts.Expression[] | null =>
  identities.get(flow)?.memberValues?.get(expression) ?? null

export const sourceCommonJsExportUsesOf = (flow: ValueFlowIndex, assignment: ts.BinaryExpression): readonly ts.Expression[] | null =>
  identities.get(flow)?.publications.get(assignment) ?? null

/** Structural publication evidence that survives a declined lifetime
 * namespace lookup. Consume the installation requirement before using it. */
export const sourceCommonJsExportInstallationOf = (
  flow: ValueFlowIndex,
  assignment: ts.BinaryExpression
): SourceCommonJsExportInstallation | null => identities.get(flow)?.exportInstallations?.get(assignment) ?? null

export const sourceCommonJsCallableInstallationOf = (
  flow: ValueFlowIndex,
  assignment: ts.BinaryExpression
): SourceCommonJsCallableInstallation | null => {
  const installation = sourceCommonJsExportInstallationOf(flow, assignment)
  return installation && hasCallable(installation) ? installation : null
}

export const sourceCommonJsExportRequirementOf = (flow: ValueFlowIndex, expression: ts.Expression): IntrinsicProtocolRequirement | null =>
  identities.get(flow)?.requirements?.get(expression) ?? null

export const sourceCommonJsScopeIsClosed = (flow: ValueFlowIndex, file: ts.SourceFile): boolean =>
  identities.get(flow)?.scopes.has(file) === true

export const sourceCommonJsUnreadCallableStoreOf = (flow: ValueFlowIndex, statement: ts.Statement): IntrinsicProtocolRequirement | null =>
  identities.get(flow)?.unreadCallableStores?.get(statement) ?? null

export const isRecordedCommonJsObserverReceipt = (flow: ValueFlowIndex, receipt: IntrinsicProtocolRequirement): boolean =>
  identities.get(flow)?.startupObserverReceipts?.has(receipt) === true

export const sourceModuleInitializationIsAcyclic = (flow: ValueFlowIndex, file: ts.SourceFile): boolean =>
  identities.get(flow)?.initializationIsAcyclic?.(file) === true

export const sourceModuleInitializationPrecedesSite = (flow: ValueFlowIndex, file: ts.SourceFile, site: ts.Expression): boolean =>
  identities.get(flow)?.initializationPrecedesSite?.(file, site) === true

/** The sealed identities attached to `flow`, for caches whose answers read them. */
export const sourceCommonJsExportIdentitiesOf = (flow: ValueFlowIndex): SourceCommonJsExportIdentities | null =>
  identities.get(flow) ?? null
