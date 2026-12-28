import ts from '#typescript'
import { nativePairs } from './native-lua-pairs.js'
import { nativeMultiIteration } from './native-lua-multi-iteration.js'
import { luaIterationAt, luaMultiPayload, luaOperatorAt, nativeRangeExpression } from './normalize/lua-operators.js'

// Lua's generic-for protocol calls the iterator once per step. A nil
// first result terminates the loop. A false value is still a yield.
export function nativeLuaIteration(
  checker: ts.TypeChecker,
  file: ts.SourceFile,
  objectMembers: Set<string>,
  collectors: ((node: ts.Node) => void)[]
) {
  const names = (file as ts.SourceFile & { identifiers?: ReadonlyMap<string, string> }).identifiers
  let index = 0
  function fresh() {
    while (names?.has('__geaLua' + index) ?? file.text.includes('__geaLua' + index)) index++
    return '__geaLua' + index++
  }
  const states = new Map<ts.AsExpression, { args: readonly ts.Expression[]; tuple: string }>()
  const doneReads = new Map<ts.ReturnStatement, ts.ElementAccessExpression>()
  function stateSlots(node: ts.Expression | ts.TypeNode) {
    if (luaIterationAt(checker, node) !== 'StateIterable') return
    const type = checker.getTypeAtLocation(node)
    const tuple = type.isIntersection() && luaMultiPayload(checker, type)
    if (!tuple || !checker.isTupleType(tuple)) return
    return checker
      .getTypeArguments(tuple as ts.TupleTypeReference)
      .map((t) => checker.typeToString(t, node, ts.TypeFormatFlags.NoTruncation))
  }
  // Recover the native step, state and control slots of a factory returning
  // a declared state iterator. The step's exhausted read must carry absence.
  function collect(node: ts.Node) {
    if (!ts.isAsExpression(node)) return
    let signature = node.type
    while (ts.isParenthesizedTypeNode(signature)) signature = signature.type
    if (!ts.isFunctionTypeNode(signature) || signature.parameters.length) return
    const slots = stateSlots(signature.type)
    if (!slots) return
    let fn = node.expression
    while (ts.isParenthesizedExpression(fn)) fn = fn.expression
    if (!ts.isArrowFunction(fn) || fn.parameters.length || fn.modifiers?.length || !ts.isCallExpression(fn.body)) return
    const args = fn.body.arguments
    if (args.length !== 3 || luaOperatorAt(checker, fn.body, new Set())?.name !== 'MultiFunction' || !ts.isIdentifier(args[0]!)) return
    const step = checker.getSymbolAtLocation(args[0]!)?.valueDeclaration
    if (
      !step ||
      !ts.isFunctionDeclaration(step) ||
      !step.body ||
      step.type ||
      step.getSourceFile() !== file ||
      step.body.statements.length !== 1
    )
      return
    const ret = step.body.statements[0]!
    if (!ts.isReturnStatement(ret) || !ret.expression || !ts.isElementAccessExpression(ret.expression) || !safeIndex(ret.expression)) return
    doneReads.set(ret, ret.expression)
    states.set(node, { args, tuple: `[typeof ${args[0]!.text},${slots[1]},${slots[2]}]` })
  }
  function safeIndex(read: ts.ElementAccessExpression) {
    return (
      !read.questionDotToken &&
      checker.isArrayType(checker.getTypeAtLocation(read.expression)) &&
      !!(checker.getTypeAtLocation(read.argumentExpression).flags & ts.TypeFlags.NumberLike)
    )
  }
  function guarded(read: ts.ElementAccessExpression, render: (n: ts.Node) => string) {
    const array = fresh(),
      key = fresh()
    return `const ${array}=(${render(read.expression)});
      const ${key}=(${render(read.argumentExpression)});
      return ${key}>=0 && ${key}<${array}.length && ${key}%1===0 ? ${array}[${key}] : undefined;`
  }
  collectors.push(collect)
  const multi = nativeMultiIteration(checker, collectors, fresh)
  return (node: ts.Node, render: (node: ts.Node) => string): string | undefined => {
    const pairs = nativePairs(checker, node, render, fresh, objectMembers)
    if (pairs !== undefined) return pairs
    const multiple = multi(node, render, guarded)
    if (multiple !== undefined) return multiple
    if (ts.isReturnStatement(node)) {
      const read = doneReads.get(node)
      if (read) return guarded(read, render)
    }
    if (ts.isAsExpression(node)) {
      const state = states.get(node)
      if (state) return `(():${state.tuple}=>[${state.args.map(render).join(',')}])`
    }
    if (
      ts.isVariableStatement(node) &&
      !node.modifiers &&
      node.declarationList.flags & ts.NodeFlags.Let &&
      node.declarationList.declarations.length === 1
    ) {
      const d = node.declarationList.declarations[0]!
      if (
        d.initializer &&
        !d.type &&
        ts.isArrayBindingPattern(d.name) &&
        d.name.elements.length === 3 &&
        d.name.elements.every((e) => ts.isBindingElement(e) && ts.isIdentifier(e.name) && !e.initializer && !e.dotDotDotToken)
      ) {
        const slots = stateSlots(d.initializer)
        if (slots) {
          const [step, state, control] = d.name.elements.map(render),
            initial = fresh()
          return `let [${step},${state},${initial}]=${render(d.initializer)};let ${control}:(${slots[2]})|undefined=${initial};`
        }
      }
    }
    if (ts.isTypeReferenceNode(node) && luaIterationAt(checker, node) === 'Iterable') {
      const type = checker.getTypeFromTypeNode(node)
      const result = checker.getReturnTypeOfSignature(type.getCallSignatures()[0]!)
      const name = checker.typeToString(result, node, ts.TypeFormatFlags.NoTruncation)
      return '(()=>(' + name + ')|undefined)'
    }
    if (ts.isAsExpression(node) && node.type.kind === ts.SyntaxKind.AnyKeyword && ts.isReturnStatement(node.parent)) {
      const owner = ts.findAncestor(node.parent, ts.isFunctionLike)
      if (!owner || !ts.isFunctionLike(owner) || !owner.type || luaIterationAt(checker, owner.type) !== 'Iterable') return
      let fn = node.expression
      while (ts.isParenthesizedExpression(fn)) fn = fn.expression
      if (!ts.isArrowFunction(fn) || fn.parameters.length || fn.modifiers?.length || !ts.isElementAccessExpression(fn.body)) return
      if (safeIndex(fn.body)) return `(()=>{${guarded(fn.body, render)}})`
    }
    if (!ts.isForOfStatement(node) || node.awaitModifier) return
    const expression = nativeRangeExpression(node.expression)
    const kind =
      expression !== node.expression && luaIterationAt(checker, expression) === 'Range' ? 'Range' : luaIterationAt(checker, node.expression)
    if (kind === 'Range') {
      if (
        !ts.isCallExpression(expression) ||
        luaOperatorAt(checker, expression, new Set(), node)?.name !== 'RangeFunction' ||
        ts.isLabeledStatement(node.parent) ||
        (!ts.isIdentifier(node.initializer) &&
          (!ts.isVariableDeclarationList(node.initializer) ||
            node.initializer.declarations.length !== 1 ||
            !ts.isIdentifier(node.initializer.declarations[0]!.name)))
      )
        return
      // Evaluate all three operands in source order before testing the
      // inclusive bound. Assignments to the visible binding do not alter
      // the numeric-for cursor; continue still runs the update.
      const [from, to, by = '1'] = expression.arguments.map(render)
      const first = fresh(),
        limit = fresh(),
        step = fresh(),
        cursor = fresh()
      return `{const ${first}:number=(${from}),${limit}:number=(${to}),${step}:number=(${by});
        if(${step}===0)throw "range step is zero";
        for(let ${cursor}=${first};${step}>0?${cursor}<=${limit}:${cursor}>=${limit};${cursor}+=${step}){
          ${render(node.initializer)}=${cursor};
          ${render(node.statement)}
        }
      }`
    }
    if (kind !== 'Iterable' && kind !== 'StateIterable' && kind !== 'MultiIterable') return
    if (kind === 'MultiIterable') {
      // The native iterator already returned one tuple. An identifier binds
      // that same value, after checking the first slot for exhaustion.
      const target = ts.isVariableDeclarationList(node.initializer) ? node.initializer.declarations[0]!.name : node.initializer
      if (!ts.isIdentifier(target) && !ts.isArrayBindingPattern(target) && !ts.isArrayLiteralExpression(target)) return
    }
    const iter = fresh(),
      item = fresh()
    const target = render(node.initializer)
    const binding = ts.isVariableDeclarationList(node.initializer) ? target + ' = ' + item : '(' + target + ' = ' + item + ')'
    if (kind === 'StateIterable') {
      if (ts.isLabeledStatement(node.parent)) return
      const state = fresh(),
        first = fresh(),
        last = fresh()
      return `{const [${iter},${state},${first}]=${render(node.expression)};
        let ${last}=${first};
        while(true){
          const ${item}=${iter}(${state},${last});
          if(${item}==null)break;
          ${last}=${item};
          ${binding};
          ${render(node.statement)}
        }
      }`
    }
    return `for(const ${iter}=(${render(node.expression)});;){
      const ${item}=${iter}();
      if(${item}==null${kind === 'MultiIterable' ? ' || ' + item + '[0]==null' : ''})break;
      ${binding};
      ${render(node.statement)}
    }`
  }
}
