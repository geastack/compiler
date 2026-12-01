import ts from '#typescript'
import type { PluginSourceFile } from '../model.js'
import { geaRenderMemberName } from './contract.js'
import { isReactiveComponentChild, openingOf, namesAComponent } from './reactive-slots.js'

/**
 * A component invocation whose reactive props only ever WRITE PROPERTIES,
 * rewritten into the element the component would have built.
 *
 * ## The defect
 *
 * `reactive-slots.ts` claims `<ClockHand angle={clock.secondAngle}/>` whole,
 * because a props record plus a call is the only re-runnable unit it can name:
 * the field is read once into a plain `double`, the callee sees an ordinary
 * parameter, and there is no member pointer for the emitter to take through a
 * call it cannot see inside. `emit-jsx.ts` then writes `reactiveNodeApply`,
 * which on every change builds a WHOLE NEW SUBTREE, inserts it, and destroys
 * the old one.
 *
 * For a clock face that is three nodes replaced per second for a value that
 * only ever changes one style property. It is not merely wasteful: the node the
 * program had is GONE, so every local-refresh path the engine has -- the one
 * that rerecords one node's display commands instead of rebuilding the display
 * list -- is skipped, and the engine's local-refresh test fails on exactly that
 * (`expected hand transform update to rerecord the second-hand commands`, the
 * captured id having been destroyed rather than left dirty).
 *
 * ## Why the cure is an inline and not a fourth apply
 *
 * The in-place write already exists: `reactiveStyleApply`/`reactivePropApply`
 * re-run `styleProperty`/`prop` on the node that is already there. What they
 * need is a thunk over the VALUE, and the component invocation has none -- the
 * value is computed inside the callee, out of a parameter. Synthesising one
 * would mean slicing the callee's body into a second function, in the emitter,
 * behind the checker's back.
 *
 * The same fact, said the other way, is that the callee is a FUNCTION OF ITS
 * PROPS with a JSX expression for a body. Substituting the arguments into that
 * body is the whole of "seeing through the call" -- and it hands the element,
 * its attributes, and its style members to the machinery that already binds
 * each of them at its own granularity. Nothing new is emitted, no new runtime
 * helper exists, and the decision stays where the component-element decision
 * already lives: one source transform, before the checker, producing ordinary
 * TypeScript.
 *
 * ## What is proven before an invocation is inlined
 *
 * The claim is NODE IDENTITY: after the rewrite, every element the component
 * body builds is created once and never replaced, whatever its reactive inputs
 * do. That holds when every reference to a prop -- and to every local the body
 * computes from one -- lands in a position that writes a value into an existing
 * node:
 *
 *   - a JSX ATTRIBUTE of an intrinsic element (`prop`, `styleProperty`), or
 *   - a CHILD expression that contains no JSX of its own (`child`, whose
 *     reactive forms set text on the node that is already there), or
 *   - the body of a function that IS an attribute's value -- an event handler
 *     such as `onClick={() => props.onPick()}`. The handler is installed once
 *     on the node that stays; reading the prop when it fires reads its current
 *     value, which is what a fine-grained binding means by it.
 *
 * A call site may hand a prop three kinds of expression, and each is allowed
 * only where moving it is still the same program:
 *
 *   - an effect-free expression (property reads, operators, literals) may be
 *     read any number of times, anywhere above;
 *   - a function literal (`onPick={() => showFilter('all')}`) may be read only
 *     as a handler's callee or as an attribute's whole value: creating it has no
 *     effect, and those are the positions that use it as a function;
 *   - anything that calls (`label={playLabel(store.position)}`) must be read
 *     EXACTLY ONCE, outside a handler -- then it is evaluated once per change,
 *     exactly as the subtree re-run evaluated it, and never at a different time.
 *
 * A prop reaching anywhere else is refused, and the invocation keeps
 * `reactiveNodeApply`. A conditional element, a list, a nested component, an
 * attribute spread, `this` -- each is a position where a re-run can CHOOSE or
 * COUNT elements, which is the whole of what subtree replacement is for.
 *
 * Being wrong in this direction costs a rebuild. Being wrong in the other
 * direction is a silently stale screen, so every question below is asked so
 * that "I cannot tell" and "no" give the same answer.
 */

/**
 * The two ways a program spells a component this rewrite can read.
 *
 * A plain function of its props is one. The other is the shape the embedded
 * compat pipeline produces from exactly that source -- `class ClockHand extends
 * Component { template({ ... }) { return <div/> } }` -- and it is the one the
 * device build and the native pipeline test actually compile, so a rewrite that
 * only knew the function form would be measured green by the corpus and change
 * nothing on the target.
 */
type ComponentBody = ts.FunctionDeclaration | ts.ArrowFunction | ts.MethodDeclaration

/**
 * One prop: the attribute that supplies it at the call site, and the key its
 * reads are found under -- the local's name for a destructured prop, `.label`
 * for a `props.label` read (a key no identifier can spell).
 */
interface ComponentParameter {
  readonly attribute: string
  readonly key: string
}

/** Where one read of a prop lands, after locals are seen through. */
type ReadPosition = 'prop' | 'whole-prop' | 'child' | 'handler'

/** One `const` the body computes before returning, inlined at each of its references. */
interface ComponentLocal {
  readonly name: string
  readonly initializer: ts.Expression
}

interface InlinableComponent {
  readonly parameters: readonly ComponentParameter[]
  /** The name of a whole-props parameter (`function C(props)`), or `null` for the destructured form. */
  readonly propsName: string | null
  readonly locals: readonly ComponentLocal[]
  readonly element: ts.JsxElement | ts.JsxSelfClosingElement
  /** Names the body reads but neither declares nor receives; they must still resolve where the body is moved to. */
  readonly free: ReadonlySet<string>
  /** Names bound INSIDE the element (handler parameters, their locals); an argument reading one would be captured. */
  readonly bound: ReadonlySet<string>
  /** Every position each prop is read in, keyed by its attribute, one entry per read. */
  readonly uses: ReadonlyMap<string, readonly ReadPosition[]>
}

const unwrapParentheses = (expression: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(expression) ? unwrapParentheses(expression.expression) : expression

const holdsJsx = (node: ts.Node): boolean => {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return true
  let found = false
  ts.forEachChild(node, (child) => {
    if (!found && holdsJsx(child)) found = true
  })
  return found
}

const isFunctionLike = (node: ts.Node): boolean =>
  ts.isArrowFunction(node) ||
  ts.isFunctionExpression(node) ||
  ts.isFunctionDeclaration(node) ||
  ts.isMethodDeclaration(node) ||
  ts.isGetAccessorDeclaration(node) ||
  ts.isSetAccessorDeclaration(node) ||
  ts.isConstructorDeclaration(node)

/**
 * Whether an expression can be moved, and duplicated, without changing what the
 * program does.
 *
 * A prop's expression is written once at the call site and read wherever the
 * body reads that prop -- possibly more than once, possibly in a different
 * order. That is only the same program when evaluating it has no effect and no
 * result that depends on when it runs, so anything that calls, constructs,
 * assigns, awaits, or yields refuses the whole invocation. Property reads stay
 * in: they are what a reactive prop IS, and re-reading one is the point.
 */
const isPureExpression = (node: ts.Node): boolean => {
  if (
    ts.isCallExpression(node) ||
    ts.isNewExpression(node) ||
    ts.isTaggedTemplateExpression(node) ||
    ts.isAwaitExpression(node) ||
    ts.isYieldExpression(node) ||
    ts.isDeleteExpression(node) ||
    ts.isPostfixUnaryExpression(node) ||
    ts.isClassExpression(node) ||
    ts.isSpreadAssignment(node) ||
    holdsJsx(node) ||
    isFunctionLike(node)
  ) {
    return false
  }
  if (ts.isPrefixUnaryExpression(node)) {
    if (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) return false
  }
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind
    if (operator >= ts.SyntaxKind.FirstAssignment && operator <= ts.SyntaxKind.LastAssignment) return false
  }
  let pure = true
  ts.forEachChild(node, (child) => {
    if (pure && !isPureExpression(child)) pure = false
  })
  return pure
}

/**
 * The name an identifier READS, or `null` when it names a declaration, a
 * property, an attribute, or a tag rather than a value in scope.
 *
 * Substitution is by reference site, so a node that merely SPELLS a name --
 * `{ angle: 1 }`'s key, `x.angle`'s member, `angle={...}`'s attribute -- must
 * not be mistaken for a read of it.
 */
const readNameOf = (node: ts.Node): string | null => {
  if (!ts.isIdentifier(node)) return null
  const parent = node.parent
  if (!parent) return null
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return null
  if (ts.isQualifiedName(parent) && parent.right === node) return null
  if (ts.isPropertyAssignment(parent) && parent.name === node) return null
  if (ts.isJsxAttribute(parent) && parent.name === node) return null
  if (ts.isJsxNamespacedName(parent)) return null
  if (ts.isBindingElement(parent) && (parent.propertyName === node || parent.name === node)) return null
  if (ts.isVariableDeclaration(parent) && parent.name === node) return null
  if (ts.isParameter(parent) && parent.name === node) return null
  if (ts.isFunctionDeclaration(parent) && parent.name === node) return null
  if (ts.isClassDeclaration(parent) && parent.name === node) return null
  if (ts.isEnumMember(parent) && parent.name === node) return null
  if (ts.isMetaProperty(parent)) return null
  if ((ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent) || ts.isJsxClosingElement(parent)) && parent.tagName === node)
    return null
  return node.text
}

/** Every identifier under `root` that reads a name, in source order. */
const readsUnder = (root: ts.Node): readonly ts.Identifier[] => {
  const reads: ts.Identifier[] = []
  const visit = (node: ts.Node): void => {
    if (readNameOf(node) !== null) reads.push(node as ts.Identifier)
    ts.forEachChild(node, visit)
  }
  visit(root)
  return reads
}

const propKey = (attribute: string): string => `.${attribute}`

/** The prop a `props.label` read names, or `null` when `node` is not one. */
const propsMemberOf = (node: ts.Node, propsName: string | null): string | null => {
  if (propsName === null || !ts.isPropertyAccessExpression(node) || node.questionDotToken) return null
  if (!ts.isIdentifier(node.expression) || node.expression.text !== propsName || !ts.isIdentifier(node.name)) return null
  return node.name.text
}

interface KeyedRead {
  readonly node: ts.Node
  readonly key: string
}

/**
 * Every read under `root` keyed for substitution: `props.label` as `.label`,
 * any other name as itself. `null` when the props object is used WHOLE --
 * passed on, spread, indexed -- which is a value no call site supplies.
 */
const keyedReadsUnder = (root: ts.Node, propsName: string | null): readonly KeyedRead[] | null => {
  const reads: KeyedRead[] = []
  let whole = false
  const visit = (node: ts.Node): void => {
    if (whole) return
    const member = propsMemberOf(node, propsName)
    if (member !== null) {
      reads.push({ node, key: propKey(member) })
      return
    }
    const name = readNameOf(node)
    if (name !== null) {
      if (name === propsName) {
        whole = true
        return
      }
      reads.push({ node, key: name })
    }
    ts.forEachChild(node, visit)
  }
  visit(root)
  return whole ? null : reads
}

/** Whether a read is the target of a write, which a substituted expression could not be. */
const isWriteTarget = (node: ts.Node): boolean => {
  const parent = node.parent
  if (!parent) return false
  if (ts.isBinaryExpression(parent) && parent.left === node) {
    const operator = parent.operatorToken.kind
    return operator >= ts.SyntaxKind.FirstAssignment && operator <= ts.SyntaxKind.LastAssignment
  }
  if (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) {
    return parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken
  }
  return ts.isDeleteExpression(parent)
}

/**
 * Whether a function is an attribute's whole value -- a handler the element
 * installs once. One that builds JSX is a render callback, whose result is
 * elements, and is not one.
 */
const isAttributeHandler = (node: ts.Node): boolean => {
  if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) return false
  if (holdsJsx(node)) return false
  let parent: ts.Node | undefined = node.parent
  while (parent && ts.isParenthesizedExpression(parent)) parent = parent.parent
  return !!parent && ts.isJsxExpression(parent) && !!parent.parent && ts.isJsxAttribute(parent.parent)
}

/** Whether `reference` is the entire value of `attribute`, not a part of a computation. */
const isWholeAttributeValue = (reference: ts.Node, attribute: ts.JsxAttribute): boolean => {
  const initializer = attribute.initializer
  return (
    !!initializer && ts.isJsxExpression(initializer) && !!initializer.expression && unwrapParentheses(initializer.expression) === reference
  )
}

/**
 * The kind of slot a reference sits in, or `null` when it sits somewhere a
 * re-run could change the shape of the tree.
 *
 * `prop` and `child` are the two positions whose reactive forms write into a
 * node that already exists. A child expression holding JSX is not one of them:
 * what it produces is elements, and re-running it produces DIFFERENT elements.
 * `handler` is a read inside a function that is an attribute's value, one level
 * deep: a function nested in the handler runs at a time nothing here can name.
 */
const slotPositionOf = (reference: ts.Node, root: ts.Node): ReadPosition | null => {
  let node: ts.Node = reference
  let inHandler = false
  while (node !== root) {
    const parent: ts.Node | undefined = node.parent
    if (!parent) return null
    if (isFunctionLike(parent) || ts.isClassLike(parent)) {
      if (inHandler || !isAttributeHandler(parent)) return null
      inHandler = true
    } else if (ts.isJsxAttribute(parent)) {
      if (inHandler) return 'handler'
      return isWholeAttributeValue(reference, parent) ? 'whole-prop' : 'prop'
    } else if (ts.isJsxExpression(node) && (ts.isJsxElement(parent) || ts.isJsxFragment(parent))) {
      return inHandler || holdsJsx(node) ? null : 'child'
    }
    node = parent
  }
  return null
}

/**
 * Whether the body builds a fixed tree of intrinsic elements.
 *
 * A nested component element is refused for the reason this whole rewrite
 * exists -- it is an invocation, not an element, and nothing here can see
 * through a second one. `this` means the body is a method, whose receiver the
 * call site has no expression for. A spread attribute names props this rewrite
 * cannot enumerate.
 */
const buildsFixedIntrinsicTree = (root: ts.JsxElement | ts.JsxSelfClosingElement): boolean => {
  let fixed = true
  const visit = (node: ts.Node): void => {
    if (!fixed) return
    if (node.kind === ts.SyntaxKind.ThisKeyword || ts.isJsxSpreadAttribute(node)) fixed = false
    else if ((ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) && namesAComponent(openingOf(node).tagName)) fixed = false
    else ts.forEachChild(node, visit)
  }
  visit(root)
  return fixed
}

/**
 * The props a component receives, or `null` for any parameter shape this
 * rewrite cannot supply.
 *
 * Two shapes: the destructured one names its props up front, and the whole
 * `props` one names them at each `props.x` read -- its parameters are found
 * from the body, and a body that hands `props` anywhere whole is refused there.
 */
const parametersOf = (
  parameters: ts.NodeArray<ts.ParameterDeclaration>
): { readonly parameters: readonly ComponentParameter[] | null; readonly propsName: string | null } | null => {
  if (parameters.length === 0) return { parameters: [], propsName: null }
  if (parameters.length > 1) return null
  const parameter = parameters[0]
  if (!parameter || parameter.dotDotDotToken || parameter.initializer) return null
  if (ts.isIdentifier(parameter.name)) return { parameters: null, propsName: parameter.name.text }
  if (!ts.isObjectBindingPattern(parameter.name)) return null
  const found: ComponentParameter[] = []
  for (const element of parameter.name.elements) {
    if (element.dotDotDotToken || element.initializer) return null
    if (!ts.isIdentifier(element.name)) return null
    const propertyName = element.propertyName
    if (propertyName !== undefined && !ts.isIdentifier(propertyName)) return null
    found.push({ attribute: propertyName ? propertyName.text : element.name.text, key: element.name.text })
  }
  return { parameters: found, propsName: null }
}

/** The body's `const`s and the element it returns, or `null` for any body that does more than that. */
const bodyOf = (
  declaration: ComponentBody
): { readonly locals: readonly ComponentLocal[]; readonly element: ts.JsxElement | ts.JsxSelfClosingElement } | null => {
  const body = declaration.body
  if (!body) return null
  if (!ts.isBlock(body)) {
    const expression = unwrapParentheses(body)
    if (!ts.isJsxElement(expression) && !ts.isJsxSelfClosingElement(expression)) return null
    return { locals: [], element: expression }
  }
  const locals: ComponentLocal[] = []
  const statements = body.statements
  for (let index = 0; index + 1 < statements.length; index += 1) {
    const statement = statements[index]
    if (!statement || !ts.isVariableStatement(statement)) return null
    if ((statement.declarationList.flags & ts.NodeFlags.Const) === 0) return null
    for (const variable of statement.declarationList.declarations) {
      if (!ts.isIdentifier(variable.name) || !variable.initializer) return null
      if (!isPureExpression(variable.initializer)) return null
      locals.push({ name: variable.name.text, initializer: variable.initializer })
    }
  }
  const last = statements[statements.length - 1]
  if (!last || !ts.isReturnStatement(last) || !last.expression) return null
  const returned = unwrapParentheses(last.expression)
  if (!ts.isJsxElement(returned) && !ts.isJsxSelfClosingElement(returned)) return null
  return { locals, element: returned }
}

/**
 * A component this rewrite can substitute into, or `null`.
 *
 * The positional check is the load-bearing one: every read of a prop, and every
 * read of a local (which may itself be computed from a prop), must sit in a
 * slot that writes a value into an existing node. A shorthand property
 * assignment is refused because the identifier there is both the key and the
 * value, and replacing its text would rename the key.
 */
const analyzeComponent = (declaration: ComponentBody): InlinableComponent | null => {
  if (declaration.typeParameters && declaration.typeParameters.length > 0) return null
  if (declaration.asteriskToken) return null
  const shape = parametersOf(declaration.parameters)
  if (shape === null) return null
  const { propsName } = shape
  const body = bodyOf(declaration)
  if (body === null) return null
  if (!buildsFixedIntrinsicTree(body.element)) return null

  const elementReads = keyedReadsUnder(body.element, propsName)
  if (elementReads === null) return null
  const localReads: (readonly KeyedRead[])[] = []
  for (const local of body.locals) {
    const reads = keyedReadsUnder(local.initializer, propsName)
    if (reads === null) return null
    localReads.push(reads)
  }

  const parameters: readonly ComponentParameter[] =
    shape.parameters ??
    [...new Set([...elementReads, ...localReads.flat()].map((read) => read.key).filter((key) => key.startsWith('.')))].map((key) => ({
      attribute: key.slice(1),
      key
    }))

  const supplied = new Set(parameters.map((parameter) => parameter.key))
  const declared = new Set(body.locals.map((local) => local.name))
  for (const name of declared) if (supplied.has(name) || name === propsName) return null
  const known = (key: string): boolean => supplied.has(key) || declared.has(key)

  // A local may read the props and the locals BEFORE it; a later one is a
  // temporal dead zone the substitution order cannot reproduce.
  const visible = new Set(supplied)
  for (const [index, local] of body.locals.entries()) {
    for (const read of localReads[index] ?? []) {
      if (declared.has(read.key) && !visible.has(read.key)) return null
      if (ts.isShorthandPropertyAssignment(read.node.parent) && known(read.key)) return null
    }
    visible.add(local.name)
  }

  const free = new Set<string>()
  const uses = new Map<string, ReadPosition[]>()
  const use = (key: string, positions: readonly ReadPosition[]): void => {
    const list = uses.get(key)
    if (list) list.push(...positions)
    else uses.set(key, [...positions])
  }
  for (const read of elementReads) {
    if (!known(read.key)) {
      free.add(read.key)
      continue
    }
    if (ts.isShorthandPropertyAssignment(read.node.parent) || isWriteTarget(read.node)) return null
    const position = slotPositionOf(read.node, body.element)
    if (position === null) return null
    use(read.key, [position])
  }
  // A local is substituted at each of its reads, so what it reads is read
  // there too. A whole-value read of a local is not a whole-value read of the
  // prop inside its initializer, so it is counted as an ordinary one.
  for (let index = body.locals.length - 1; index >= 0; index -= 1) {
    const local = body.locals[index]
    if (!local) continue
    const positions = (uses.get(local.name) ?? []).map((position): ReadPosition => (position === 'whole-prop' ? 'prop' : position))
    for (const read of localReads[index] ?? []) {
      if (known(read.key)) use(read.key, positions)
      else free.add(read.key)
    }
  }

  const bound = new Set<string>()
  collectBoundNames(body.element, bound)
  const usesByAttribute = new Map<string, readonly ReadPosition[]>()
  for (const parameter of parameters) usesByAttribute.set(parameter.attribute, uses.get(parameter.key) ?? [])
  return { parameters, propsName, locals: body.locals, element: body.element, free, bound, uses: usesByAttribute }
}

/**
 * The `template` method of a class whose ONLY member is that method, or `null`.
 *
 * "Only member" is the whole of the proof that such a class is a function of
 * its props: a field is state, another method is behaviour reachable from
 * elsewhere, a lifecycle hook is work the construction performs -- and this
 * rewrite deletes the construction. A class that declares any of them keeps its
 * invocation. What the class DERIVES from is deliberately not asked: the base
 * is ambient and contributes no body, and `template` is refused below if it so
 * much as mentions `this`, so there is nothing of an instance left to preserve.
 */
const soleTemplateOf = (declaration: ts.ClassDeclaration): ts.MethodDeclaration | null => {
  if (declaration.typeParameters && declaration.typeParameters.length > 0) return null
  if (declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AbstractKeyword)) return null
  if (declaration.members.length !== 1) return null
  const member = declaration.members[0]
  if (!member || !ts.isMethodDeclaration(member)) return null
  if (!ts.isIdentifier(member.name) || member.name.text !== geaRenderMemberName) return null
  if (member.modifiers && member.modifiers.length > 0) return null
  return member
}

/** Every module-scope component this file declares by name, with a duplicate name naming nothing. */
const namedComponentsOf = (file: ts.SourceFile): ReadonlyMap<string, ComponentBody> => {
  const found = new Map<string, ComponentBody>()
  const ambiguous = new Set<string>()
  const note = (name: string, declaration: ComponentBody): void => {
    if (found.has(name)) ambiguous.add(name)
    found.set(name, declaration)
  }
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) note(statement.name.text, statement)
    else if (ts.isClassDeclaration(statement) && statement.name) {
      const template = soleTemplateOf(statement)
      if (template) note(statement.name.text, template)
      else ambiguous.add(statement.name.text)
    } else if (ts.isVariableStatement(statement)) {
      for (const variable of statement.declarationList.declarations) {
        if (!ts.isIdentifier(variable.name) || !variable.initializer) continue
        const initializer = unwrapParentheses(variable.initializer)
        if (ts.isArrowFunction(initializer)) note(variable.name.text, initializer)
      }
    }
  }
  for (const name of ambiguous) found.delete(name)
  return found
}

const collectBoundNames = (root: ts.Node, into: Set<string>): void => {
  const noteBindingName = (name: ts.BindingName): void => {
    if (ts.isIdentifier(name)) {
      into.add(name.text)
      return
    }
    for (const element of name.elements) if (!ts.isOmittedExpression(element)) noteBindingName(element.name)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) noteBindingName(node.name)
    else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) into.add(node.name.text)
    else if (ts.isCatchClause(node) && node.variableDeclaration) noteBindingName(node.variableDeclaration.name)
    ts.forEachChild(node, visit)
  }
  visit(root)
}

/**
 * Names that are bound somewhere between this element and module scope.
 *
 * The body is moved into the call site's scope, so a name it reads freely --
 * an import, a module constant, another component -- must still mean what it
 * meant where it was written. A local of the same name at the destination would
 * silently capture it, so any collision refuses the invocation. Every name
 * bound anywhere in an enclosing function counts, not only the ones visible at
 * this point: over-refusing costs a rebuild, under-refusing reads the wrong
 * value.
 */
const namesBoundAround = (element: ts.Node): ReadonlySet<string> => {
  const names = new Set<string>()
  let node: ts.Node | undefined = element.parent
  while (node) {
    if (isFunctionLike(node)) collectBoundNames(node, names)
    node = node.parent
  }
  return names
}

/**
 * Whether an expression that may CALL is still movable to one other place and
 * evaluated there once: no write, no `await`/`yield` (which belong to the
 * function they are written in), no JSX. A nested function is a value and is
 * not looked inside.
 */
const isEvaluableOnce = (node: ts.Node): boolean => {
  if (holdsJsx(node) || ts.isClassExpression(node)) return false
  if (isFunctionLike(node)) return true
  if (ts.isAwaitExpression(node) || ts.isYieldExpression(node) || ts.isDeleteExpression(node)) return false
  if (ts.isPostfixUnaryExpression(node)) return false
  if (ts.isPrefixUnaryExpression(node)) {
    if (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) return false
  }
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind
    if (operator >= ts.SyntaxKind.FirstAssignment && operator <= ts.SyntaxKind.LastAssignment) return false
  }
  let movable = true
  ts.forEachChild(node, (child) => {
    if (movable && !isEvaluableOnce(child)) movable = false
  })
  return movable
}

/**
 * A function literal whose parameters are all annotated. At the call site it
 * was typed against the prop's declared signature; moved into the body it is
 * typed by itself, and an unannotated parameter would become `any`.
 */
const isSelfTypedFunction = (node: ts.Expression): boolean =>
  (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
  !holdsJsx(node) &&
  node.parameters.every((parameter) => parameter.type !== undefined)

/** What a call site hands one prop: its text, how it may be moved, and the names it reads. */
interface ComponentArgument {
  readonly text: string
  readonly kind: 'pure' | 'function' | 'evaluated'
  readonly reads: ReadonlySet<string>
}

/** What an attribute supplies, or `null` when this rewrite cannot move it at all. */
const attributeArgument = (attribute: ts.JsxAttribute, file: ts.SourceFile): ComponentArgument | null => {
  const initializer = attribute.initializer
  if (initializer === undefined) return { text: 'true', kind: 'pure', reads: new Set() }
  if (ts.isStringLiteral(initializer)) {
    // A JSX attribute string is not a TypeScript string literal: it may hold a
    // raw backslash and it may hold an HTML entity, neither of which means what
    // it would mean once the same characters sit in an expression.
    const raw = initializer.getText(file)
    return raw.includes('\\') || raw.includes('&') ? null : { text: raw, kind: 'pure', reads: new Set() }
  }
  if (!ts.isJsxExpression(initializer) || initializer.dotDotDotToken || !initializer.expression) return null
  const expression = initializer.expression
  const reads = new Set(readsUnder(expression).map((read) => read.text))
  const text = expression.getText(file)
  if (isPureExpression(expression)) return { text, kind: 'pure', reads }
  const unwrapped = unwrapParentheses(expression)
  if (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped)) {
    return isSelfTypedFunction(unwrapped) ? { text, kind: 'function', reads } : null
  }
  if (isEvaluableOnce(expression)) return { text, kind: 'evaluated', reads }
  return null
}

/** What each prop is given at this call site, or `null` when the invocation cannot be inlined. */
const argumentsAt = (
  element: ts.JsxElement | ts.JsxSelfClosingElement,
  file: ts.SourceFile
): ReadonlyMap<string, ComponentArgument> | null => {
  if (ts.isJsxElement(element)) {
    for (const child of element.children) {
      if (ts.isJsxText(child) && child.containsOnlyTriviaWhiteSpaces) continue
      return null
    }
  }
  const given = new Map<string, ComponentArgument>()
  for (const attribute of openingOf(element).attributes.properties) {
    if (!ts.isJsxAttribute(attribute) || !ts.isIdentifier(attribute.name)) return null
    const argument = attributeArgument(attribute, file)
    if (argument === null) return null
    given.set(attribute.name.text, argument)
  }
  return given
}

/** Whether an argument of this kind may land in these positions. */
const argumentFits = (argument: ComponentArgument, positions: readonly ReadPosition[]): boolean => {
  if (argument.kind === 'pure') return true
  if (argument.kind === 'function') return positions.every((position) => position === 'handler' || position === 'whole-prop')
  return positions.length === 1 && positions[0] !== 'handler'
}

/**
 * One expression's text with every prop and local read replaced by what it
 * stands for at the call site.
 *
 * A local's text is the substitution of ITS initializer, so a body that names
 * an intermediate value is the same program as one that repeats the
 * expression -- which is what makes `const textClass = active ? ... : ...`
 * inlinable at all. Purity is what allows the repetition; `isPureExpression`
 * is asked of both halves.
 */
const substituteInto = (node: ts.Node, file: ts.SourceFile, values: ReadonlyMap<string, string>, propsName: string | null): string => {
  const text = node.getText(file)
  const base = node.getStart(file)
  let out = ''
  let cursor = base
  for (const read of keyedReadsUnder(node, propsName) ?? []) {
    const value = values.get(read.key)
    if (value === undefined) continue
    const start = read.node.getStart(file)
    if (start < cursor) continue
    out += text.slice(cursor - base, start - base) + value
    cursor = read.node.end
  }
  return out + text.slice(cursor - base)
}

const inlinedText = (component: InlinableComponent, given: ReadonlyMap<string, ComponentArgument>, file: ts.SourceFile): string | null => {
  const values = new Map<string, string>()
  const consumed = new Set<string>()
  for (const parameter of component.parameters) {
    const positions = component.uses.get(parameter.attribute) ?? []
    const argument = given.get(parameter.attribute)
    if (argument === undefined) {
      // A prop the body never reads needs no argument; one it does read and
      // was not given would inline `undefined` in place of a value the
      // component's own declaration says it has.
      if (positions.length > 0) return null
      continue
    }
    if (!argumentFits(argument, positions)) return null
    if (positions.length > 0 && [...argument.reads].some((name) => component.bound.has(name))) return null
    consumed.add(parameter.attribute)
    values.set(parameter.key, `(${argument.text})`)
  }
  // An attribute that calls and that no read consumes would be evaluated by
  // the invocation and by nothing after the rewrite.
  for (const [attribute, argument] of given) if (argument.kind === 'evaluated' && !consumed.has(attribute)) return null
  for (const local of component.locals) values.set(local.name, `(${substituteInto(local.initializer, file, values, component.propsName)})`)
  return substituteInto(component.element, file, values, component.propsName)
}

/**
 * Every component invocation in this file that `reactive-slots.ts` would
 * otherwise wrap in a subtree-replacing thunk, rewritten as the element it
 * builds.
 *
 * Gated on `isReactiveComponentChild` and nothing wider, so the set of
 * invocations this touches is exactly the set that would otherwise take the
 * replacement path. An invocation whose props are constant is left alone: it
 * has no re-render to make cheaper, and inlining it would only duplicate the
 * body.
 */
export const geaComponentInlineTransform = ({ fileName, text }: PluginSourceFile): string | null => {
  if (!fileName.endsWith('.tsx') && !fileName.endsWith('.jsx')) return null
  if (!text.includes('<')) return null
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const declarations = namedComponentsOf(file)
  if (declarations.size === 0) return null
  const analyzed = new Map<string, InlinableComponent | null>()
  const componentNamed = (name: string): InlinableComponent | null => {
    const known = analyzed.get(name)
    if (known !== undefined) return known
    const declaration = declarations.get(name)
    const answer = declaration ? analyzeComponent(declaration) : null
    analyzed.set(name, answer)
    return answer
  }

  const rewrites: { readonly start: number; readonly end: number; readonly text: string }[] = []
  const visit = (node: ts.Node): void => {
    if (isReactiveComponentChild(node)) {
      const tag = openingOf(node).tagName
      const component = ts.isIdentifier(tag) ? componentNamed(tag.text) : null
      if (component) {
        const given = argumentsAt(node, file)
        const bound = namesBoundAround(node)
        const shadowed = [...component.free].some((name) => bound.has(name))
        const inlined = given && !shadowed ? inlinedText(component, given, file) : null
        if (inlined !== null) {
          rewrites.push({ start: node.getStart(file), end: node.end, text: inlined })
          return
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  if (rewrites.length === 0) return null

  rewrites.sort((left, right) => left.start - right.start)
  let out = ''
  let cursor = 0
  for (const rewrite of rewrites) {
    if (rewrite.start < cursor) continue
    out += text.slice(cursor, rewrite.start) + rewrite.text
    cursor = rewrite.end
  }
  return out + text.slice(cursor)
}
