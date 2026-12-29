import type { DeclarationId, RegionId } from '../../identity/ids.js'
// The __tstlExtension literal is the language-extension protocol. The
// declaration, property and type alias carrying that protocol may be renamed.
export const luaOperators = {
  Addition: ['+', '__add'],
  Subtraction: ['-', '__sub'],
  Multiplication: ['*', '__mul'],
  Division: ['/', '__div'],
  Modulo: ['%', '__mod'],
  Power: ['^', '__pow'],
  FloorDivision: ['//', '__idiv'],
  BitwiseAnd: ['&', '__band'],
  BitwiseOr: ['|', '__bor'],
  BitwiseExclusiveOr: ['~', '__bxor'],
  BitwiseLeftShift: ['<<', '__shl'],
  BitwiseRightShift: ['>>', '__shr'],
  Concat: ['..', '__concat'],
  LessThan: ['<', '__lt'],
  GreaterThan: ['>', '__lt'],
  Negation: ['-', '__unm'],
  BitwiseNot: ['~', '__bnot'],
  Length: ['#', '__len']
} as const
export const luaTableOperators = { TableGet: 2, TableSet: 3, TableAddKey: 2, TableHas: 2, TableDelete: 2, TableIsEmpty: 1 } as const
export interface LuaMultiResult {
  readonly arity: number | null
}
export type LuaIteration = 'Pairs' | 'PairsKey' | 'Range' | 'Iterable' | 'MultiIterable' | 'StateIterable'
export type LuaOperator = {
  readonly name: keyof typeof luaOperators | keyof typeof luaTableOperators | 'RangeFunction' | 'MultiFunction'
  readonly spread?: true
  readonly method: boolean
}
export function luaArityMatches(name: LuaOperator['name'], count: number) {
  if (name === 'MultiFunction') return true
  if (name === 'RangeFunction') return count === 2 || count === 3
  if (name in luaTableOperators) return count === luaTableOperators[name as keyof typeof luaTableOperators]
  return count === (name === 'Negation' || name === 'BitwiseNot' || name === 'Length' ? 1 : 2)
}

/** Static module edges retained for a Lua bundle's require loader. */
export interface LuaBundle {
  readonly entries: readonly RegionId[]
  readonly imports: ReadonlyMap<RegionId, readonly RegionId[]>
}

export interface LuaModuleVarargs {
  readonly bindings: ReadonlySet<DeclarationId>
  readonly modules: ReadonlyMap<RegionId, string | null>
}
