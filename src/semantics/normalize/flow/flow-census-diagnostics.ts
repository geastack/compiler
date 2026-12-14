import type ts from '#typescript'
import type { ValueFlowIndex } from './model.js'

export const traceFlowCensus = process.env.GEA_DEBUG_FLOW_CENSUS !== undefined

interface CallLookups {
  readonly bySite: Set<ts.Node>
  readonly byDeclaration: Set<ts.Node>
}

let activeCallLookups: CallLookups | undefined
const failedCallLookups = new WeakMap<ValueFlowIndex, Map<ts.PropertyAccessExpression, CallLookups>>()

export const traceFailedCallLookups = <T extends { readonly value: unknown }>(
  flow: ValueFlowIndex,
  store: ts.PropertyAccessExpression,
  work: () => T
): T => {
  if (!traceFlowCensus) return work()
  const previous = activeCallLookups
  const lookups: CallLookups = { bySite: new Set(), byDeclaration: new Set() }
  activeCallLookups = lookups
  try {
    const result = work()
    if (result.value === null) {
      let failed = failedCallLookups.get(flow)
      if (!failed) failedCallLookups.set(flow, (failed = new Map()))
      failed.set(store, lookups)
    }
    return result
  } finally {
    activeCallLookups = previous
  }
}

export const noteFlowCallSiteLookup = (site: ts.Node): void => {
  activeCallLookups?.bySite.add(site)
}

export const noteFlowCallDeclarationLookup = (declaration: ts.Node): void => {
  activeCallLookups?.byDeclaration.add(declaration)
}

export const failedFlowCallLookupOverlaps = (
  flow: ValueFlowIndex,
  changedRows: ReadonlySet<ts.Node>,
  changedCandidateDeclarations: ReadonlySet<ts.Node>
) =>
  [...(failedCallLookups.get(flow) ?? [])].map(([store, lookups]) => ({
    member: store.name.text,
    siteLookups: lookups.bySite.size,
    changedSiteLookups: [...lookups.bySite].filter((site) => changedRows.has(site)).length,
    declarationLookups: lookups.byDeclaration.size,
    changedDeclarationLookups: [...lookups.byDeclaration].filter((declaration) => changedCandidateDeclarations.has(declaration)).length
  }))
