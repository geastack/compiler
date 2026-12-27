import ts from '#typescript'
import type { DeclarationId } from '../../identity/ids.js'
import { normalCompletion } from '../../semantics/model/operands.js'
import type { SemanticOperation } from '../../semantics/model/operations.js'
import type { CensusCandidate } from '../../semantics/normalize/census.js'
import type { CandidateContribution, FamilyProducer } from '../../semantics/normalize/contribution.js'
import type { ProducerContext } from '../../semantics/normalize/producer-context.js'
import { createClassLifecycleProducer } from '../../semantics/normalize/producers/class-lifecycle.js'
import { mintOperationId, mintResult, operand } from '../../semantics/normalize/producers/mint.js'
import {
  derivesFromGeaComponent,
  derivesFromGeaStore,
  geaMountedElementMemberName,
  geaRenderMemberName,
  type GeaProviderAuthority
} from './contract.js'

/**
 * Which classes are gea's, by declaration -- not by the shape of one element
 * that happened to construct one.
 *
 * `contract.ts`'s own `derivesFromGeaComponent` is already the one symbol-
 * identity test for "is this class one of gea's"; every existing caller asks
 * it about a *constructed instance*, because every existing caller starts from
 * a JSX tag (`producer.ts`'s `createGeaElementProducer`). The render bridge
 * (`render-bridge.ts`) starts from the opposite end -- an ordinary property
 * read, `instance.render(root, depth)`, on a class that may never once appear
 * as a JSX tag in the whole program (`primitives.ts`'s `mount()` reads its own
 * root component this way, and a root is rarely also written as `<App/>`
 * somewhere) -- so nothing upstream has asked gea's question for it yet.
 *
 * This producer asks it once per class declaration, the same way
 * `createGeaElementProducer` asks `elementFactsOf` once per element: delegate
 * to the core class-lifecycle producer for the operations every consumer of
 * the graph reads, and record gea's own answer to a question the language
 * itself has no member for, alongside it rather than inside it.
 */
/**
 * Whether the class this member is declared in derives from the named gea base.
 *
 * Reached through the class's own *symbol*, never through a value expression
 * that references it: a class *declaration*'s type carries no construct
 * signatures at all, so `getDeclaredTypeOfSymbol` is the only way to the
 * instance type from here. An anonymous class expression has no name to
 * resolve a symbol from and is left unclaimed rather than guessed at -- the
 * same rule, and the same reason, as the `template` lookup below.
 */
const enclosingClassDerives = (
  context: ProducerContext,
  node: ts.Node,
  test: (checker: ts.TypeChecker, instance: ts.Type) => boolean
): boolean => {
  const classNode = node.parent
  if (!ts.isClassLike(classNode) || !classNode.name) return false
  const symbol = context.checker.getSymbolAtLocation(classNode.name)
  const instance = symbol && context.checker.getDeclaredTypeOfSymbol(symbol)
  return instance !== undefined && instance !== null && test(context.checker, instance)
}

/**
 * Every own field of every class that extends one of gea's reactive bases,
 * keyed by the class.
 *
 * Recorded for ALL such fields, with no filter on what the field holds. Which
 * of them can actually be held in a reactive cell is a question about the
 * field's physical carrier, and no carrier exists yet at this point in the
 * pipeline -- deciding it here would mean guessing from syntax what
 * `derive.ts` has not yet been asked. The target makes that call where
 * carriers are known (`records.ts`), and a field whose carrier cannot be
 * celled is left a plain member there rather than being silently dropped from
 * a set this producer had already narrowed.
 *
 * Own fields only, because that is all a `define-field` event names: a base's
 * fields are the base's, and its own evaluation publishes them under its own
 * class. The layout walk that reads this back (`classMemberOf`) already goes
 * down the chain, so an inherited reactive field is found under the class that
 * really declares it -- which is also the class whose struct declares its
 * storage, and therefore the only class whose struct may cell it.
 */
export type GeaReactiveFields = Map<DeclarationId, Set<string>>

/**
 * Which class fields are reactive cells, collected while the program is normalized.
 *
 * A `Store` is shared state any component may read from anywhere, so every one of
 * its own fields is a cell (`stated`). A component -- `Component` and
 * `ReactiveComponent` alike, which are one class -- cells a field only when a
 * template can read it: a field no render reads has nothing to notify, and a
 * component pays for a cell only where its screen depends on one. Before this,
 * a plain `Component` celled nothing and `ReactiveComponent` everything, so the
 * same TSX behaved differently on native than on the web, where every component
 * field is reactive: `this.dragging = true` in a handler changed a knob's class
 * in the browser and did nothing on the device.
 *
 * "A template can read it" is answered by NAME, over every component's template
 * (`templateReadNames`): a field is a cell when any template, or anything a
 * template calls or reads as a getter, reads a property spelled like it. By name
 * rather than by declaration because a parent's template reads a child's field
 * (`this.panel.open`) and a subclass's template reads its base's, and a name
 * covers both without asking which. It may over-approximate -- a field that only
 * shares a name with one read elsewhere pays for a cell it does not need -- and
 * must never under-approximate, which would leave a binding with nothing to
 * subscribe to.
 *
 * A component's read fields are also `gated`: the compiler keeps one a cell
 * only when the lowered program can change it after the component is built
 * (`ir/mutated-class-fields.ts`). That half is answered from the IR, by type and
 * through aliases, rather than here from names.
 *
 * Resolved when first read (`fields`), which is after normalization has seen
 * every template.
 */
export class GeaReactiveFieldCensus {
  readonly stated: GeaReactiveFields = new Map()
  readonly candidates: GeaReactiveFields = new Map()
  readonly readNames = new Set<string>()
  private resolved: GeaReactiveFields | null = null
  private gatedResolved: GeaReactiveFields | null = null

  get fields(): ReadonlyMap<DeclarationId, ReadonlySet<string>> {
    if (this.resolved !== null) return this.resolved
    const fields: GeaReactiveFields = new Map()
    for (const [declaration, keys] of this.stated) fields.set(declaration, new Set(keys))
    for (const [declaration, keys] of this.candidates) {
      const read = [...keys].filter((key) => this.readNames.has(key))
      if (read.length === 0) continue
      const owned = fields.get(declaration) ?? new Set<string>()
      for (const key of read) owned.add(key)
      fields.set(declaration, owned)
    }
    this.resolved = fields
    return fields
  }

  /** The component entries of `fields`: kept cells only if the program changes them after construction. */
  get gated(): ReadonlyMap<DeclarationId, ReadonlySet<string>> {
    if (this.gatedResolved !== null) return this.gatedResolved
    const gated: GeaReactiveFields = new Map()
    for (const [declaration, keys] of this.candidates) {
      const read = [...keys].filter((key) => this.readNames.has(key) && this.stated.get(declaration)?.has(key) !== true)
      if (read.length > 0) gated.set(declaration, new Set(read))
    }
    this.gatedResolved = gated
    return gated
  }
}

/**
 * A read-only map whose entries are the census's, resolved on first use: the
 * plugin hands its capabilities over before any producer has run, and the
 * target reads them only after.
 */
export class GeaReactiveFieldMap implements ReadonlyMap<DeclarationId, ReadonlySet<string>> {
  constructor(
    private readonly census: GeaReactiveFieldCensus,
    private readonly view: 'fields' | 'gated' = 'fields'
  ) {}
  private get map(): ReadonlyMap<DeclarationId, ReadonlySet<string>> {
    return this.view === 'fields' ? this.census.fields : this.census.gated
  }
  get size(): number {
    return this.map.size
  }
  get(key: DeclarationId): ReadonlySet<string> | undefined {
    return this.map.get(key)
  }
  has(key: DeclarationId): boolean {
    return this.map.has(key)
  }
  forEach(callback: (value: ReadonlySet<string>, key: DeclarationId, map: ReadonlyMap<DeclarationId, ReadonlySet<string>>) => void): void {
    this.map.forEach((value, key) => callback(value, key, this))
  }
  entries(): MapIterator<[DeclarationId, ReadonlySet<string>]> {
    return this.map.entries()
  }
  keys(): MapIterator<DeclarationId> {
    return this.map.keys()
  }
  values(): MapIterator<ReadonlySet<string>> {
    return this.map.values()
  }
  [Symbol.iterator](): MapIterator<[DeclarationId, ReadonlySet<string>]> {
    return this.map.entries()
  }
}

/**
 * Every property name a template reads, into `names`: its own body, the getters
 * it reads, and the methods and functions it CALLS, transitively.
 *
 * A handler is not followed. An arrow written as an attribute's value
 * (`click={() => ...}`) or a method a template only names (`pointerdown={this.startDrag}`)
 * runs on an event, not during a render, so what it reads decides nothing on
 * screen. A method the template calls (`{this.rows()}`) runs during the render,
 * and so does a getter it reads, so both are walked. A destructured read off a
 * receiver (`const { open } = this`) names its fields as binding elements. A
 * plain assignment's target is a write, not a read.
 */
export const templateReadNames = (checker: ts.TypeChecker, template: ts.Node, names: Set<string>): void => {
  const walked = new Set<ts.Node>()
  const bodyOf = (declaration: ts.Declaration | undefined, called: boolean): ts.Node | null => {
    if (!declaration || declaration.getSourceFile().isDeclarationFile) return null
    if (ts.isGetAccessorDeclaration(declaration)) return declaration.body ?? null
    if (!called) return null
    if (ts.isMethodDeclaration(declaration) || ts.isFunctionDeclaration(declaration)) return declaration.body ?? null
    if ((ts.isPropertyDeclaration(declaration) || ts.isVariableDeclaration(declaration)) && declaration.initializer) {
      const initializer = declaration.initializer
      if (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) return initializer.body
    }
    return null
  }
  const follow = (node: ts.Node, called: boolean): void => {
    const symbol = checker.getSymbolAtLocation(node)
    const target = symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol
    for (const declaration of target?.declarations ?? []) {
      const body = bodyOf(declaration, called)
      if (body) visit(body)
    }
  }
  // `ref={this.inputEl}` names where the node goes, and `pointerdown={this.startDrag}` hands over a handler: neither
  // is a value the render shows.
  const namesAHandlerOrRef = (access: ts.PropertyAccessExpression): boolean => {
    // Through the thunk `reactive-slots.ts` wrapped the value in: `pointerdown={(() => (this.startDrag))()}`.
    let container: ts.Node = access.parent
    let inner: ts.Node = access
    while (
      ts.isParenthesizedExpression(container) ||
      (ts.isArrowFunction(container) && container.body === inner) ||
      (ts.isCallExpression(container) && container.expression === inner && container.arguments.length === 0)
    ) {
      inner = container
      container = container.parent
    }
    if (!ts.isJsxExpression(container) || !ts.isJsxAttribute(container.parent)) return false
    const attribute = container.parent
    if (ts.isIdentifier(attribute.name) && attribute.name.text === 'ref') return true
    const symbol = checker.getSymbolAtLocation(access.name)
    return (symbol?.declarations ?? []).some(
      (declaration) =>
        ts.isMethodDeclaration(declaration) ||
        (ts.isPropertyDeclaration(declaration) &&
          declaration.initializer !== undefined &&
          (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer)))
    )
  }
  const visit = (node: ts.Node): void => {
    if (walked.has(node)) return
    walked.add(node)
    if (
      (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
      ts.isJsxExpression(node.parent) &&
      ts.isJsxAttribute(node.parent.parent)
    )
      return
    if (ts.isPropertyAccessExpression(node)) {
      // `this.onDeltaFn = props.onDelta` in a template body writes the field and reads nothing off it.
      const written =
        ts.isBinaryExpression(node.parent) && node.parent.left === node && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
      if (!written && !namesAHandlerOrRef(node)) names.add(node.name.text)
      follow(node.name, ts.isCallExpression(node.parent) && node.parent.expression === node)
    } else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
      names.add(node.argumentExpression.text)
    } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
      const key = node.propertyName ?? node.name
      if (ts.isIdentifier(key)) names.add(key.text)
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      follow(node.expression, true)
    }
    ts.forEachChild(node, visit)
  }
  visit(template)
}

/**
 * The `define-field` event `Component`'s own `el` never publishes.
 *
 * `el` is a declared TypeScript member -- `readonly el: RootElement | null`
 * (`core/packages/core/index.d.ts:611`) -- and every component class inherits
 * it. What it has never had is an *event*: `Component` is ambient, an ambient
 * body is interned data-only, and `projection/classes.ts` assembles a layout
 * from the events a class's evaluation published. So the member the checker
 * reports and the member the layout carries disagreed, and `this.el` refused
 * with "not a field, accessor, or method" -- while the mount bridge had a real
 * node in hand and nowhere to put it.
 *
 * Published here rather than by widening the core producer to ambient bases,
 * because it is gea that decides a mounted component holds its root: the field
 * exists for `render-bridge.ts` to write and for `onAfterRender()` to read, and
 * both of those are this plugin's. The event is minted from the same ordinal
 * counter the core producer just used for this node, so the identity cannot
 * collide with one it published; the key, descriptor and effects are exactly
 * what `class-lifecycle.ts` builds for an instance field declared without an
 * initializer, because that is what this is.
 *
 * The declaration cited is `Component.el`'s own -- the member really is
 * declared once, on the base -- so a read of `this.el` resolves to the same
 * declaration this event installs, and `derive.ts` reads the carrier off the
 * declared type (`RootElement | null`) rather than off anything invented here.
 */
const mountedElementField = (
  context: ProducerContext,
  candidate: CensusCandidate,
  classDeclaration: DeclarationId,
  reference: ts.Identifier,
  instance: ts.Type
): SemanticOperation | null => {
  const property = context.checker.getPropertyOfType(instance, geaMountedElementMemberName)
  if (!property) return null
  const declaration = context.identities.symbolDeclarationId(property, reference)
  if (!declaration) return null
  const id = mintOperationId(context.ordinals, candidate.id, 'class-lifecycle')
  return {
    id,
    caller: candidate.caller,
    operands: [
      operand(
        'key',
        0,
        { kind: 'constant', text: geaMountedElementMemberName, literal: 'string' },
        context.table.intern({ kind: 'primitive', primitive: 'string' })
      )
    ],
    results: [mintResult(id, 'completion', context.table.intern({ kind: 'primitive', primitive: 'undefined' }))],
    completion: normalCompletion,
    effects: { readsMutableState: false, writesMutableState: true, allocates: false, callsUserCode: false },
    evaluationOrdinal: context.evaluationOrdinals.next(candidate.caller),
    family: 'class-lifecycle',
    event: 'define-field',
    declaration,
    classDeclaration,
    descriptor: { writable: true, enumerable: true, configurable: true },
    placement: 'own'
  }
}

export const createGeaComponentClassProducer = (
  context: ProducerContext,
  componentClasses: Set<DeclarationId>,
  reactiveFields: GeaReactiveFieldCensus,
  rawAuthority?: GeaProviderAuthority
): FamilyProducer => {
  const core = createClassLifecycleProducer(context)
  return {
    family: core.family,
    contribute: (candidate): CandidateContribution => {
      const contribution = core.contribute(candidate)
      if (contribution.kind !== 'operations') return contribution
      // Only a method literally named `template` can be the member gea's own
      // render bridge calls (`geaRenderMemberName`); every other class-lifecycle
      // event -- fields, accessors, static blocks, every other method -- is not
      // this question, so the checker work below only ever runs for the one
      // candidate shape that could possibly answer it.
      const node = candidate.node
      // A reactive class's own fields, recorded from the same producer for the
      // same reason the `template` answer is: this is the one pass that sees
      // every class-lifecycle candidate, and asking gea's question anywhere
      // else would mean a second walk that could disagree with this one about
      // which classes are gea's.
      if (ts.isPropertyDeclaration(node) && ts.isIdentifier(node.name)) {
        const key = node.name.text
        for (const operation of contribution.operations) {
          if (operation.family !== 'class-lifecycle' || operation.event !== 'define-field') continue
          const into = enclosingClassDerives(context, node, (checker, instance) => derivesFromGeaStore(checker, instance, rawAuthority))
            ? reactiveFields.stated
            : enclosingClassDerives(context, node, (checker, instance) => derivesFromGeaComponent(checker, instance, rawAuthority))
              ? reactiveFields.candidates
              : null
          if (into === null) continue
          const owned = into.get(operation.classDeclaration) ?? new Set<string>()
          owned.add(key)
          into.set(operation.classDeclaration, owned)
        }
        return contribution
      }
      if (!ts.isMethodDeclaration(node) || !ts.isIdentifier(node.name) || node.name.text !== geaRenderMemberName) {
        return contribution
      }
      const published: SemanticOperation[] = []
      for (const operation of contribution.operations) {
        if (operation.family !== 'class-lifecycle' || operation.event !== 'define-method') continue
        const classNode = node.parent
        if (!ts.isClassLike(classNode)) continue
        // A class *declaration*'s own type (`getTypeAtLocation` on the node
        // itself, verified empirically -- see `citations.md` section 3b) has
        // no construct signatures at all; the instance type is reached the
        // way `producers/jsx.ts`'s `childrenKeyOf` reaches a declared type
        // elsewhere in this codebase -- through the class's own *symbol*,
        // not through a value expression that references it. An anonymous
        // class expression has no name to resolve that symbol from, and is
        // left unclaimed rather than guessed at: gea's own convention names
        // every component class it constructs (`new App()`, `<App/>`), so
        // this narrows nothing the corpus needs.
        if (!classNode.name) continue
        const symbol = context.checker.getSymbolAtLocation(classNode.name)
        const instance = symbol && context.checker.getDeclaredTypeOfSymbol(symbol)
        if (instance && derivesFromGeaComponent(context.checker, instance, rawAuthority)) {
          componentClasses.add(operation.classDeclaration)
          templateReadNames(context.checker, node, reactiveFields.readNames)
          const mounted = mountedElementField(context, candidate, operation.classDeclaration, classNode.name, instance)
          if (mounted) published.push(mounted)
        }
      }
      return published.length === 0 ? contribution : { ...contribution, operations: [...contribution.operations, ...published] }
    }
  }
}
