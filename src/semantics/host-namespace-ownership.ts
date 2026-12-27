import ts from 'typescript'

import { hasExactHostDeclaration, hasSomeHostDeclaration } from './host-declaration-provenance.js'
import type { HostOwnedDeclaration } from '../plugins/model.js'

/** One installed host's claim on global names it owns as paths. */
export interface HostNamespaceClaim {
  readonly host: string
  readonly roots: ReadonlySet<string>
  readonly rootTypes: ReadonlyMap<string, string>
  readonly rootDeclarations: readonly HostOwnedDeclaration[]
}

/** A global whose declarations merge one host's own with another claimant's. */
export interface HostNamespaceConflict {
  readonly name: string
  readonly symbol: ts.Symbol
  readonly hosts: readonly string[]
}

export interface HostNamespaceOwnership {
  /** The namespace roots each claim gives up in this program, one set per claim. */
  readonly disowned: readonly ReadonlySet<string>[]
  readonly conflicts: readonly HostNamespaceConflict[]
}

/**
 * Which installed host owns each global that more than one of them claims.
 *
 * Two hosts can both declare one global: a UI host and Node both have
 * `performance`. The program's own declaration set says which of them it
 * means. A host that ties its claim to an exact declaration states that the
 * name is its own ONLY when it resolves there, so when NO declaration of the
 * name is that host's and another host claims it, the first host has nothing
 * to say about it: not its carrier, not its member paths, and not the mask its
 * exact row puts over name-only claims.
 *
 * A name whose declarations MERGE that host's own with someone else's is
 * neither host's object, and choosing one would be a guess about which
 * runtime the program reads. The exact row stays in force, so the name is
 * refused, and the conflict is reported with both hosts named. With no other
 * claimant the exact row also stays in force, as before.
 */
export const resolveHostNamespaceOwnership = (checker: ts.TypeChecker, claims: readonly HostNamespaceClaim[]): HostNamespaceOwnership => {
  const symbols = new Map<string, ts.Symbol | undefined>()
  const symbolOf = (name: string): ts.Symbol | undefined => {
    if (!symbols.has(name)) symbols.set(name, checker.resolveName(name, undefined, ts.SymbolFlags.Value, false))
    return symbols.get(name)
  }
  const rowsOf = (claim: HostNamespaceClaim, name: string): readonly HostOwnedDeclaration[] =>
    claim.rootDeclarations.filter((row) => row.declarationName === name)
  const owns = (claim: HostNamespaceClaim, name: string, symbol: ts.Symbol): boolean => {
    const rows = rowsOf(claim, name)
    return rows.length > 0 ? rows.some((row) => hasExactHostDeclaration(symbol, row)) : claim.roots.has(name)
  }
  const conflicts = new Map<string, HostNamespaceConflict>()
  const disowned = claims.map((claim, index) => {
    const names = new Set<string>()
    for (const { declarationName: name } of claim.rootDeclarations) {
      const symbol = symbolOf(name)
      if (!symbol || owns(claim, name, symbol)) continue
      const others = claims.filter((other, otherIndex) => otherIndex !== index && owns(other, name, symbol))
      if (others.length === 0) continue
      if (rowsOf(claim, name).some((row) => hasSomeHostDeclaration(symbol, row))) {
        const hosts = new Set([...(conflicts.get(name)?.hosts ?? []), claim.host, ...others.map((other) => other.host)])
        conflicts.set(name, { name, symbol, hosts: [...hosts] })
      } else names.add(name)
    }
    return names
  })
  return { disowned, conflicts: [...conflicts.values()] }
}

/** Whether a dotted host path starts at one of these roots. */
export const underHostNamespaceRoot = (path: string, roots: ReadonlySet<string>): boolean => {
  if (roots.size === 0) return false
  const dot = path.indexOf('.')
  return roots.has(dot < 0 ? path : path.slice(0, dot))
}

/** The first place the program's own source reads this global, or `null` when it never does. */
export const firstReferenceOf = (checker: ts.TypeChecker, files: readonly ts.SourceFile[], symbol: ts.Symbol): ts.Identifier | null => {
  let found: ts.Identifier | null = null
  const visit = (node: ts.Node): void => {
    if (found) return
    if (ts.isIdentifier(node) && node.text === symbol.name && checker.getSymbolAtLocation(node) === symbol) found = node
    else ts.forEachChild(node, visit)
  }
  for (const file of files) {
    if (file.isDeclarationFile) continue
    visit(file)
    if (found) break
  }
  return found
}
