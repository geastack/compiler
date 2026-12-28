import ts from '#typescript'
import { isAmbientDeclaration } from './ambient.js'
import { luaOperatorAt, luaTableNewAt, luaExtensionBrand, luaIterationAt, luaMultiPayload } from './normalize/lua-operators.js'
import { luaTableOperators } from './model/lua-operators.js'

interface Layout {
  key: string
  value: string
  map: boolean
}
function standardCarrier(checker: ts.TypeChecker, at: ts.Node, layout: Layout) {
  const name = layout.map ? 'Map' : 'Record'
  const symbol = checker.resolveName(name, at, ts.SymbolFlags.Type | (layout.map ? ts.SymbolFlags.Value : 0), false)
  return symbol?.declarations?.every((d) => d.getSourceFile().hasNoDefaultLib) === true
}
function layoutName(layout: Layout) {
  return layout.map ? `Map<${layout.key},${layout.value}>` : `Record<${layout.key},${layout.value}>`
}
function primitive(t: ts.Type) {
  if (t.flags & ts.TypeFlags.NumberLike) return 'number'
  if (t.flags & ts.TypeFlags.StringLike) return 'string'
  if (t.flags & ts.TypeFlags.BooleanLike) return 'boolean'
  return
}

export function privateTableAssertion(checker: ts.TypeChecker, init: ts.AsExpression) {
  const d = init.parent
  if (
    init.type.kind !== ts.SyntaxKind.AnyKeyword ||
    !ts.isVariableDeclaration(d) ||
    !ts.isIdentifier(d.name) ||
    !d.type ||
    d.initializer !== init ||
    !(d.parent.flags & ts.NodeFlags.Const) ||
    !ts.findAncestor(d, ts.isFunctionLike)
  )
    return false
  const type = checker.getTypeFromTypeNode(d.type)
  const marker = type.getProperty('__tstlIterable')
  const tag = marker && checker.getTypeOfSymbolAtLocation(marker, d)
  return !!tag?.isStringLiteral() && (tag.value === 'Pairs' || tag.value === 'PairsKey')
}

// A pair-producing ambient host is meaningful only with the actual Lua
// iteration and multi-return protocols. A local function named pairs is
// ordinary source and must still run.
export function privateSpreadSource(checker: ts.TypeChecker, node: ts.SpreadElement) {
  if (!ts.isArrayLiteralExpression(node.parent) || node.parent.elements.length !== 1) return
  const expr = node.expression
  if (ts.isIdentifier(expr)) {
    // A direct table spread can only consume a private constructor. Skip
    // the type and extension queries on ordinary array copies.
    const binding = checker.getSymbolAtLocation(expr)?.valueDeclaration
    if (
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      !binding.initializer ||
      !ts.isNewExpression(binding.initializer) ||
      binding.type ||
      !(binding.parent.flags & ts.NodeFlags.Const)
    )
      return
    const kind = luaIterationAt(checker, expr)
    if (kind === 'Pairs' || kind === 'PairsKey') return { receiver: expr, kind }
    return
  }
  if (!ts.isCallExpression(expr) || expr.questionDotToken || !ts.isIdentifier(expr.expression) || expr.arguments.length !== 1) return
  const name = expr.expression.text
  if (name !== 'pairs' && name !== 'ipairs') return
  const receiver = expr.arguments[0]!
  if (!ts.isIdentifier(receiver)) return
  const symbol = checker.getSymbolAtLocation(expr.expression)
  const fn = symbol?.valueDeclaration
  if (
    !fn ||
    symbol?.declarations?.length !== 1 ||
    !ts.isFunctionDeclaration(fn) ||
    !isAmbientDeclaration(fn) ||
    fn.parameters.length !== 2 ||
    !ts.isIdentifier(fn.parameters[0]!.name) ||
    fn.parameters[0]!.name.text !== 'this' ||
    fn.parameters[0]!.type?.kind !== ts.SyntaxKind.VoidKeyword ||
    luaIterationAt(checker, expr) !== 'MultiIterable'
  )
    return
  const result = checker.getTypeAtLocation(expr).getCallSignatures()[0]?.getReturnType()
  const tuple = result?.isIntersection() && luaMultiPayload(checker, result)
  if (!tuple || !checker.isTupleType(tuple) || checker.getTypeArguments(tuple as ts.TupleTypeReference).length !== 2) return
  if (checker.isArrayType(checker.getTypeAtLocation(receiver))) return { receiver, kind: 'array' }
  if (name === 'pairs' && luaIterationAt(checker, receiver) === 'Pairs') return { receiver, kind: 'Pairs' }
  return
}

// Use dictionaries for one primitive key domain, and identity maps for
// object keys. Never coerce an object or mixed number/string key to text.
export function nativeLuaTables(
  checker: ts.TypeChecker,
  file: ts.SourceFile,
  objectMembers: Set<string>,
  privateTablesOnly: boolean,
  collectors: ((node: ts.Node) => void)[]
) {
  const layouts = new Map<ts.Node, Layout>()
  const calls = new Map<ts.CallExpression, { name: keyof typeof luaTableOperators | 'Length'; args: ts.Expression[] }>()
  function declared(type: ts.Type, at: ts.Node): Layout | undefined {
    type = checker.getNonNullableType(type)
    const marker = type.getProperty('__tstlIterable')
    const iteration = marker && checker.getTypeOfSymbolAtLocation(marker, at)
    if (!iteration?.isStringLiteral() || (iteration.value !== 'Pairs' && iteration.value !== 'PairsKey')) return
    for (const member of type.getProperties()) {
      const method = checker.getTypeOfSymbolAtLocation(member, at)
      const tag = luaExtensionBrand(checker, method, at)
      if (tag !== 'TableAddKeyMethod' && tag !== 'TableSetMethod') continue
      const sig = method.getCallSignatures()[0]
      if (!sig?.parameters[0]) continue
      const keyType = checker.getTypeOfSymbolAtLocation(sig.parameters[0], at)
      const key =
        primitive(keyType) ??
        (keyType.flags & ts.TypeFlags.Object ? checker.typeToString(keyType, at, ts.TypeFormatFlags.NoTruncation) : undefined)
      const value =
        tag === 'TableAddKeyMethod' ? 'boolean' : sig.parameters[1] && primitive(checker.getTypeOfSymbolAtLocation(sig.parameters[1], at))
      if (key && value) return { key, value, map: key !== 'string' && key !== 'number' }
    }
    return
  }
  function missing(node: ts.Expression) {
    const symbol = ts.isIdentifier(node) && checker.getSymbolAtLocation(node)
    return !!symbol && checker.isUndefinedSymbol(symbol)
  }
  function allocation(node: ts.Expression) {
    if (ts.isIdentifier(node)) {
      const d = checker.getSymbolAtLocation(node)?.valueDeclaration
      if (!d || !ts.isVariableDeclaration(d) || !d.initializer || !(d.parent.flags & ts.NodeFlags.Const) || d.getSourceFile() !== file)
        return
      node = d.initializer
    }
    let base = node
    while (ts.isAsExpression(base) || ts.isParenthesizedExpression(base)) base = base.expression
    if (missing(base) || ts.isObjectLiteralExpression(base) || (ts.isNewExpression(base) && luaTableNewAt(checker, base)))
      return { node, base }
    return
  }
  const inferred = new Map<ts.Node, { keys: Set<string>; values: Set<string> }>()
  const uses = new Map<string, ts.Identifier[]>()
  const spreads = new Map<ts.Node, NonNullable<ReturnType<typeof privateSpreadSource>>>()
  function collect(node: ts.Node) {
    if (ts.isSpreadElement(node)) {
      const source = privateSpreadSource(checker, node)
      if (source) spreads.set(node.parent, source)
      return
    }
    if (ts.isIdentifier(node)) {
      const reads = uses.get(node.text)
      if (reads) reads.push(node)
      else uses.set(node.text, [node])
      return
    }
    if (ts.isNewExpression(node) && luaTableNewAt(checker, node)) {
      const known =
        declared(checker.getTypeAtLocation(node), node) ??
        (checker.getContextualType(node) && declared(checker.getContextualType(node)!, node))
      if (known) layouts.set(node, known)
    }
    if (!ts.isCallExpression(node) || node.questionDotToken) return
    const op = luaOperatorAt(checker, node, new Set())
    if (!op || (!Object.hasOwn(luaTableOperators, op.name) && op.name !== 'Length')) return
    const args = [...node.arguments]
    const callee = node.expression
    if (ts.isElementAccessExpression(callee) && !ts.isStringLiteralLike(callee.argumentExpression)) return
    if (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) {
      if (op.method) args.unshift(callee.expression)
      else {
        if (!ts.isIdentifier(callee.expression)) return
        const base = checker.getSymbolAtLocation(callee.expression)?.valueDeclaration
        if (
          !base ||
          !(
            isAmbientDeclaration(base) ||
            (ts.isVariableDeclaration(base) &&
              base.initializer &&
              base.parent.flags & ts.NodeFlags.Const &&
              base.end < node.getStart(file) &&
              base.getSourceFile() === file &&
              ts.findAncestor(base, ts.isFunctionLike) === ts.findAncestor(node, ts.isFunctionLike))
          )
        )
          return
      }
    }
    const receiver = args[0]!,
      key = args[1],
      value = args[2]
    if (
      ts.isOptionalChain(node) &&
      (!op.method ||
        !ts.isIdentifier(receiver) ||
        !(ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) ||
        !callee.questionDotToken)
    )
      return
    const table = allocation(receiver)
    const name = op.name as keyof typeof luaTableOperators | 'Length'
    if (name === 'Length' && !declared(checker.getTypeAtLocation(receiver), receiver)) return
    if (!table && !declared(checker.getTypeAtLocation(receiver), receiver)) return
    calls.set(node, { name, args })
    if (!table || layouts.has(table.node)) return
    const facts = inferred.get(table.node) ?? { keys: new Set<string>(), values: new Set<string>() }
    if (key) facts.keys.add(primitive(checker.getTypeAtLocation(key)) ?? '')
    if (value) facts.values.add(primitive(checker.getTypeAtLocation(value)) ?? '')
    if (name === 'TableAddKey') facts.values.add('boolean')
    if (name === 'TableGet') {
      const result = checker.getTypeAtLocation(node)
      if (!(result.flags & ts.TypeFlags.Any)) facts.values.add(primitive(result) ?? '')
    }
    if (ts.isObjectLiteralExpression(table.base)) {
      for (const field of table.base.properties) {
        if (!ts.isPropertyAssignment(field) || ts.isComputedPropertyName(field.name)) {
          facts.keys.add('')
          continue
        }
        facts.keys.add(ts.isNumericLiteral(field.name) ? 'number' : 'string')
        facts.values.add(primitive(checker.getTypeAtLocation(field.initializer)) ?? '')
      }
    }
    inferred.set(table.node, facts)
  }
  collectors.push(collect)
  return function prepare() {
    for (const [node, facts] of inferred) {
      if (facts.keys.size > 1 || facts.keys.has('') || facts.values.has('')) continue
      const key = [...facts.keys][0] ?? 'string'
      if (key === 'string' || key === 'number') layouts.set(node, { key, value: [...facts.values].join('|') || 'never', map: false })
    }
    // An unparameterized table asserted from a private literal has no
    // useful carrier in its declaration. Use the same inferred layout as
    // its allocation only when the table cannot escape through another use.
    const annotations = new Map<ts.TypeNode, string>()
    const asserted = new Set<ts.Node>()
    const receivers = new Map([...calls.values()].map((call) => [call.args[0]!, call]))
    for (const [init, shape] of layouts) {
      const d = init.parent
      if (
        !ts.isVariableDeclaration(d) ||
        !ts.isIdentifier(d.name) ||
        !d.type ||
        !ts.isAsExpression(init) ||
        !privateTableAssertion(checker, init) ||
        !standardCarrier(checker, d, shape)
      )
        continue
      const symbol = checker.getSymbolAtLocation(d.name)
      if (!symbol) continue
      if (
        uses
          .get(d.name.text)
          ?.some(
            (node) =>
              node !== d.name &&
              !receivers.has(node) &&
              (checker.getSymbolAtLocation(node) === symbol ||
                (ts.isShorthandPropertyAssignment(node.parent) && checker.getShorthandAssignmentValueSymbol(node.parent) === symbol))
          )
      )
        continue
      asserted.add(init)
      annotations.set(d.type, layoutName(shape) + (missing(allocation(init)!.base) ? '|undefined' : ''))
    }
    const spreadResults = new Map<ts.Node, string>()
    for (const [literal, { receiver, kind }] of spreads) {
      const symbol = checker.getSymbolAtLocation(receiver)
      const binding = symbol?.valueDeclaration
      if (
        !symbol ||
        !binding ||
        !ts.isVariableDeclaration(binding) ||
        !binding.initializer ||
        !ts.isIdentifier(binding.name) ||
        binding.type ||
        !(binding.parent.flags & ts.NodeFlags.Const) ||
        binding.getSourceFile() !== file ||
        binding.end >= literal.getStart(file) ||
        !ts.findAncestor(binding, ts.isFunctionLike)
      )
        continue
      const init = binding.initializer
      // Only the spread and the already validated table operations may
      // reach this local. A dense literal then has no holes or added keys.
      if (
        uses
          .get(receiver.text)
          ?.some(
            (n) =>
              n !== binding.name &&
              n !== receiver &&
              !(kind !== 'array' && receivers.has(n)) &&
              (checker.getSymbolAtLocation(n) === symbol ||
                (ts.isShorthandPropertyAssignment(n.parent) && checker.getShorthandAssignmentValueSymbol(n.parent) === symbol))
          )
      )
        continue
      const base = receiver.getText(file)
      if (kind === 'array') {
        if (
          !ts.isArrayLiteralExpression(init) ||
          !init.elements.length ||
          init.elements.some((e) => ts.isSpreadElement(e) || ts.isOmittedExpression(e))
        )
          continue
        const element = checker.getTypeAtLocation(receiver).getNumberIndexType()
        const type = element && primitive(element)
        if (!type || !init.elements.every((e) => primitive(checker.getTypeAtLocation(e)) === type)) continue
        spreadResults.set(
          literal,
          `((items:${type}[])=>{const out:[number,${type}][]=[];for(let i=0;i<items.length;i++)out[i]=[i+1,items[i]];return out})(${base})`
        )
        continue
      }
      let shape = layouts.get(init)
      // LuaSet's default key constraint is {}, which includes both primitive
      // and object keys. Specialize the private allocation only when all of
      // its operations add strings. Other key domains keep their Map storage.
      if (kind === 'PairsKey' && shape?.map && ts.isNewExpression(init) && !init.typeArguments) {
        let keys = 0
        for (const id of uses.get(receiver.text) ?? []) {
          if (id === receiver || id === binding.name || checker.getSymbolAtLocation(id) !== symbol) continue
          const call = receivers.get(id)
          if (call?.name !== 'TableAddKey' || call.args.length !== 2 || primitive(checker.getTypeAtLocation(call.args[1]!)) !== 'string') {
            keys = 0
            break
          }
          keys++
        }
        if (keys) shape = { key: 'string', value: 'boolean', map: false }
      }
      if (
        !ts.isNewExpression(init) ||
        init.arguments?.length ||
        !shape ||
        shape.map ||
        shape.key !== 'string' ||
        !standardCarrier(checker, init, shape)
      )
        continue
      const object = checker.resolveName('Object', literal, ts.SymbolFlags.Value, false)
      if (!object?.declarations?.every((d) => d.getSourceFile().hasNoDefaultLib)) continue
      // Lua declarations overload entries/keys themselves. Keep these
      // snapshots on the authenticated intrinsic hasOwn path instead.
      const pairs = kind === 'Pairs'
      const item = pairs ? '[string,' + shape.value + ']' : 'string'
      const value = pairs ? '[key,source[key]]' : 'key'
      layouts.set(init, shape)
      objectMembers.add('hasOwn')
      asserted.add(init)
      spreadResults.set(
        literal,
        `((source:${layoutName(shape)})=>{
        const out:${item}[]=[]
        for(const key in source)if(Object.hasOwn(source,key))out[out.length]=${value}
        return out
      })(${base})`
      )
    }
    if (privateTablesOnly && !asserted.size && !spreadResults.size) return
    return (node: ts.Node, render: (node: ts.Node) => string): string | undefined => {
      if (ts.isArrayLiteralExpression(node) && spreadResults.has(node)) return spreadResults.get(node)
      if (ts.isTypeNode(node) && annotations.has(node)) return annotations.get(node)
      if (!privateTablesOnly && ts.isTypeReferenceNode(node)) {
        const layout = declared(checker.getTypeFromTypeNode(node), node)
        if (layout && standardCarrier(checker, node, layout)) return layoutName(layout)
      }
      const layout = privateTablesOnly && !asserted.has(node) ? undefined : layouts.get(node)
      if (layout && ts.isExpression(node) && standardCarrier(checker, node, layout)) {
        const alloc = allocation(node)
        if (!alloc) return
        if (missing(alloc.base)) return '(undefined as ' + layoutName(layout) + '|undefined)'
        if (layout.map) return 'new ' + layoutName(layout) + '()'
        const literal = ts.isObjectLiteralExpression(alloc.base) ? render(alloc.base) : '{}'
        return '(' + literal + ' as ' + layoutName(layout) + ')'
      }
      if (!ts.isCallExpression(node)) return
      const call = calls.get(node)
      if (!call) return
      const receiver = call.args[0]!
      const alloc = allocation(receiver)
      if (privateTablesOnly && (!alloc || !asserted.has(alloc.node))) return
      const shape = alloc ? layouts.get(alloc.node) : declared(checker.getTypeAtLocation(receiver), receiver)
      if (!shape || !standardCarrier(checker, node, shape)) return
      const [base, key, value] = call.args.map(render)
      const target = '(' + base + ')'
      const slot = target + '[' + key + ']'
      const guard = (code: string) => (ts.isOptionalChain(node) ? `(${target}==null?undefined:${code})` : code)
      if (!shape.map && ['TableGet', 'TableHas', 'TableIsEmpty', 'Length'].includes(call.name)) {
        const object = checker.resolveName('Object', node, ts.SymbolFlags.Value, false)
        if (!object?.declarations?.every((d) => d.getSourceFile().hasNoDefaultLib)) return
        objectMembers.add('hasOwn')
      }
      switch (call.name) {
        case 'Length':
          // Lua permits a table border adjacent to a hole. Walk the positive
          // integer prefix so that the answer is always a valid border.
          if (shape.key === 'number')
            return guard(`((table:${layoutName(shape)})=>{let i=0;while(Object.hasOwn(table,i+1))i++;return i})(${base})`)
          return
        case 'TableSet':
          return guard(shape.map ? `void ${target}.set(${key},${value})` : `void (${slot}=${value})`)
        case 'TableGet':
          return guard(
            shape.map
              ? `${target}.get(${key})`
              : `((table:${layoutName(shape)},key:${shape.key})=>Object.hasOwn(table,key)?table[key]:undefined)(${base},${key})`
          )
        case 'TableHas':
          return guard(shape.map ? `${target}.has(${key})` : `Object.hasOwn(${target},${key})`)
        case 'TableAddKey':
          return guard(shape.map ? `void ${target}.set(${key},true)` : `void (${slot}=true)`)
        case 'TableDelete':
          return guard(shape.map ? `(${target}.delete(${key}),true)` : `(delete ${slot})`)
        case 'TableIsEmpty':
          return guard(
            shape.map
              ? `(${target}.size===0)`
              : `((table:${layoutName(shape)})=>{for(const key in table)if(Object.hasOwn(table,key))return false;return true})(${base})`
          )
      }
    }
  }
}
