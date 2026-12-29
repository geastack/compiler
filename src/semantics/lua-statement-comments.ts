import ts from '#typescript'
import type { NodeId } from '../identity/ids.js'
import type { IdentityTable } from './normalize/identities.js'

export interface LuaStatementComments {
  readonly leading?: readonly (string | readonly string[])[]
  readonly trailing?: readonly (string | readonly string[])[]
}

// Visitors target a statement in a particular transformed source file.
// Keep groups by statement kind in TS printer order so that host declarations
// of other kinds and the reference preamble do not shift their identities.
export type LuaStatementInputs = ReadonlyMap<string, ReadonlyMap<string, readonly (LuaStatementComments | undefined)[]>>

export function luaStatementObserver(input: LuaStatementInputs, identities: IdentityTable) {
  const comments = new Map<NodeId, LuaStatementComments>()
  const owners = new Map<NodeId, readonly NodeId[]>()
  const counts = new Map<string, number>()
  let active: { end: number; ids: readonly NodeId[] }[] = []
  let file: ReturnType<LuaStatementInputs['get']>
  function observe(node: ts.Node) {
    if (ts.isSourceFile(node)) {
      file = input.get(node.fileName)
      counts.clear()
      active = []
    }
    if (!file) return
    while (active.length && node.pos >= active[active.length - 1]!.end) active.pop()
    if (ts.isStatement(node)) {
      const kind = ts.SyntaxKind[node.kind]!
      const entries = file.get(kind)
      if (entries) {
        const ordinal = counts.get(kind) ?? 0
        counts.set(kind, ordinal + 1)
        const entry = entries[ordinal]
        if (entry && identities.hasNodeIdentity(node)) {
          const id = identities.nodeIdOf(node)
          comments.set(id, entry)
          active.push({ end: node.end, ids: [...(active[active.length - 1]?.ids ?? []), id] })
        }
      }
    }
    const enclosing = active[active.length - 1]?.ids
    if (enclosing?.length && identities.hasNodeIdentity(node)) owners.set(identities.nodeIdOf(node), enclosing)
    // The function object is created by the surrounding statement, but
    // executing its body later does not execute that statement again.
    if (enclosing?.length && ts.isFunctionLike(node)) active.push({ end: node.end, ids: [] })
  }
  return { observe, comments, owners }
}
