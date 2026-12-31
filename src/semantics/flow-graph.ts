import ts from '#typescript'

export { FlowFlags } from './ts-internals.js'

// A switch clause's flow `node` is the clause's data record, not a syntax
// node. Stated as its own arm so each reader selects the one it expects: a
// syntax node has no conversion into a record natively.
type SwitchClauseData = { readonly switchStatement: ts.SwitchStatement }

export type Flow = {
  readonly flags: number
  readonly antecedent?: Flow | readonly Flow[]
  readonly node?: ts.Node | SwitchClauseData
}

export const flowOf = (node: ts.Node): Flow | undefined => (node as ts.Node & { readonly flowNode?: Flow }).flowNode

export const switchStatementOf = (flow: Flow): ts.SwitchStatement | undefined => {
  const data = flow.node
  return data !== undefined && 'switchStatement' in data ? data.switchStatement : undefined
}

// No syntax node carries a `switchStatement`, so this never hides one.
export const syntaxOf = (flow: Flow): ts.Node | undefined => {
  const node = flow.node
  return node === undefined || 'switchStatement' in node ? undefined : node
}

export const predecessorsOf = (flow: Flow): readonly Flow[] => {
  const antecedent = flow.antecedent
  if (antecedent === undefined) return []
  return 'flags' in antecedent ? [antecedent] : antecedent
}
