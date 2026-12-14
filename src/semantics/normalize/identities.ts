import { sep } from 'node:path'
import ts from '#typescript'
import { declarationId, functionId, nodeId, type DeclarationId, type FunctionId, type NodeId } from '../../identity/ids.js'
import { isAmbientDeclaration } from '../ambient.js'
import { inheritedImplementationOf, mergedDeclarationOf } from './merged-declaration.js'
import { emptySpecializationCensus, genericSubjectOf, type SpecializationCensus } from './specialization.js'
import { createPathSubstitution } from './structural-generics.js'

/**
 * Minting identities from checker facts.
 *
 * Identity here is *structural position*, never a byte offset and never a file
 * path. A file is identified by its index in the program's sorted root list, and
 * a node by the ordinal it receives in a deterministic pre-order walk of that
 * file. Both are stable under reformatting, renaming a local, and moving a file
 * on disk -- which is exactly the property an offset does not have.
 *
 * Relative order is retained because JavaScript semantics depend on it:
 * declaration order, evaluation order, and hoisting are real behavior. What is
 * excluded is using a *particular* position as evidence that a particular
 * program is being compiled.
 */

/**
 * One link in the chain of monomorphized copies a node is being compiled
 * inside: which generic was instantiated, and which of its instantiations this
 * is.
 *
 * The owner travels with the ordinal because resolving a type parameter needs
 * both. An ordinal alone says "the first instantiation" without saying of what,
 * and a node inside two nested generics has two ordinals that mean nothing until
 * each is paired with the generic it indexes.
 */
export interface SpecializationStep {
  readonly owner: ts.Declaration
  readonly ordinal: number
}

/**
 * Which monomorphized copy an identity belongs to, outermost first.
 *
 * The empty path is a body that is not inside any generic, which is every body
 * in a program that declares none -- and its identities stay byte-identical to
 * what they were before monomorphization, because an empty path adds no suffix.
 */
export type SpecializationPath = readonly SpecializationStep[]

export const rootSpecialization: SpecializationPath = []

/**
 * The identity suffix for a path: the ordinals alone.
 *
 * The owner is deliberately left out. A node's own identity already pins where
 * it is, so which generics enclose it is not in question -- only which copy is,
 * and that is what the ordinals say. Putting the owner in as well would make the
 * suffix longer without making any two copies more distinguishable.
 */
export const specializationKey = (path: SpecializationPath): string => path.map((step) => step.ordinal).join('.')

export interface IdentityTable {
  /**
   * The same table, minting identities for one monomorphized copy.
   *
   * A view rather than an argument on every method, for the same reason the
   * structural mapper has one: producers ask these questions from a hundred
   * places, and threading the copy through all of them would express, a hundred
   * times, one fact that belongs to the candidate being compiled.
   *
   * The view does NOT stamp the path onto every identity it mints. A body
   * inside a copy routinely names things outside it -- a module-scope constant,
   * an imported class -- and stamping those would mint a second identity for
   * one declaration, which is exactly the two-identities-for-one-thing defect
   * identities exist to prevent. What it stamps is the longest prefix of the
   * path whose generics actually contain the node, which is empty for anything
   * declared outside them.
   */
  readonly forSpecialization: (path: SpecializationPath) => IdentityTable
  /**
   * What distinguishes one monomorphized copy from another *as a copy*, owner
   * included.
   *
   * Deliberately not `specializationKey`, and the difference is load-bearing.
   * That one is an identity *suffix*, where the owner is redundant because a
   * node's own identity already says which generic encloses it. Here the owner
   * is the entire question: two unrelated generics each instantiated once both
   * have ordinal path `0`, so anything caching per copy under that key hands
   * the second generic the first one's answers -- including `prefixFor`'s
   * answer to "is this node inside a copy", which is `false` for every node of
   * the generic the cached view was not built for. Every identity minted
   * through such a view comes out unspecialized, so a body and the allocation
   * that gives it a calling convention end up naming different copies.
   */
  readonly copyKeyOf: (path: SpecializationPath) => string
  /**
   * How much of a copy's path applies to one node: the longest prefix whose
   * generics lexically contain it, empty for anything declared outside them.
   *
   * Exposed because composing a path is not something a caller may invent. A
   * use site inside one copy that names a generic declared *elsewhere* reaches
   * a copy of that other generic, and appending its step to this walk's whole
   * path would mint `decl|X@0.0` -- an id no census walk ever publishes, since
   * the census walks that generic from the scope it was declared in. The
   * composed path is this prefix plus the site's own step, and this is the one
   * function that says what the prefix is.
   */
  readonly prefixFor: (node: ts.Node, path: SpecializationPath) => SpecializationPath
  /**
   * The identity segment every declaration in one file is minted under.
   *
   * Exposed so the frontend can publish which file each identity's segment
   * names (`FrontendResult.sourceFileNames`) without any later stage learning
   * the rule this table uses to spell it.
   */
  readonly fileIdentityOf: (file: ts.SourceFile) => string
  /**
   * Every file the program holds, identity segment to file name. This is the
   * whole program -- library and ambient files included -- because a unit can
   * be owned by any file an identity was minted under, not only the compiled
   * sources. Display evidence for naming emitted units; nothing decides on it.
   */
  readonly sourceFileNames: ReadonlyMap<string, string>
  /** Does this witness occur in the canonical source walk? */
  readonly hasNodeIdentity: (node: ts.Node) => boolean
  readonly nodeIdOf: (node: ts.Node, path?: SpecializationPath) => NodeId
  readonly declarationIdOf: (declaration: ts.Declaration, path?: SpecializationPath) => DeclarationId
  readonly functionIdOf: (declaration: ts.Declaration, path?: SpecializationPath) => FunctionId
  /**
   * The declaration a symbol is *anchored* on: the one the structural walk
   * interns a shape under, and the one a nominal type is identified by.
   *
   * This is not always the declaration that supplies a value -- see
   * `valueDeclarationOfSymbol`, which answers the other question. Keeping them
   * apart is load-bearing rather than tidy: a merged ambient global is one
   * symbol with a type-space declaration and a value-space one, and the two
   * questions genuinely have different answers for it.
   */
  readonly declarationOfSymbol: (symbol: ts.Symbol) => ts.Declaration | null
  /**
   * The declaration that supplies a symbol's *value*, or `null` when it has
   * none.
   *
   * A merged ambient global -- `interface Error {}` for the type plus
   * `declare var Error: ErrorConstructor` for the value -- is one symbol with
   * two declarations, and only the second one holds anything. Asking the
   * anchor question instead returns the interface whenever it sorts first
   * (true for `Error`, `Math`, `Date`, `JSON` and every other merged global in
   * lib.es5.d.ts), which mints a binding read against a declaration nothing
   * ever introduces -- the emitter then refuses the read by name, after
   * preflight has already certified the program.
   *
   * `frontend.ts`'s `bindAmbientValue` resolves the host placement this exact
   * way, so a read minted here and the placement it must find are keyed by one
   * rule rather than two.
   */
  readonly valueDeclarationOfSymbol: (symbol: ts.Symbol) => ts.Declaration | null
  /**
   * The declaration whose type parameters a node's value writes down -- the
   * node monomorphized copies are keyed on.
   *
   * `specialization.ts` owns the rule; this is where the checker gets bound
   * into it, because one of its cases -- `const jsxs = jsx`, a generic named as
   * a value -- needs a name resolved to what it denotes. Every consumer has to
   * ask through here, or the census forks one node and the reads name another.
   */
  readonly genericSubjectOf: (declaration: ts.Declaration) => ts.Declaration
  /**
   * Identity of the symbol a name resolves to, following aliases to their
   * target.
   *
   * `at` is the node doing the naming, and it matters for exactly one reason:
   * a name that reaches a generic reaches one of its monomorphized copies, and
   * which one is decided by the instantiation the *use site* makes, not by
   * anything about the declaration. `identity(1)` and `identity('one')` name
   * two different functions through one symbol.
   */
  readonly symbolDeclarationId: (symbol: ts.Symbol, at?: ts.Node) => DeclarationId | null
  /**
   * Identity of the declaration a name's *value* comes from -- the same
   * question `symbolDeclarationId` asks, resolved through
   * `valueDeclarationOfSymbol` instead of the anchor.
   */
  readonly symbolValueDeclarationId: (symbol: ts.Symbol, at?: ts.Node) => DeclarationId | null
}

/**
 * A node's attached JSDoc, which the shipped declarations mark `@internal`.
 *
 * Named structurally rather than reached through `any`: the parser writes this
 * list, `ts.forEachChild` does not report it, and `ts.getJSDocTags` reports only
 * part of it (see `walkOrdinals`).
 */
interface JsDocCarrier {
  readonly jsDoc?: readonly ts.JSDoc[]
}

/**
 * Ordinals for every node of a file, in one deterministic order.
 *
 * Two passes, and the second one is not an afterthought: `ts.forEachChild` does
 * not descend into a node's attached JSDoc, and in a JavaScript source **JSDoc
 * is the type syntax**. `/** @type {{start:number,count:number}} *\/` parses to a
 * real `TypeLiteral` -- the declaration of an anonymous object type, exactly
 * what `const x: { start: number }` declares in TypeScript -- and the checker
 * hands that node back as a declaration like any other. Reached only through
 * `node.jsDoc`, it never entered the map, so `declarationIdOf` threw and every
 * producer that touched the type reported a failure instead of a type. For a JavaScript
 * library compiled from source that was about half of all diagnostics: its
 * JSDoc is load-bearing.
 *
 * The JSDoc pass runs *after* the whole child walk rather than inline with it,
 * so every ordinal a program already had keeps the value it had: JSDoc
 * identities are appended past the end, and nothing that did not need this
 * moves. Determinism is unaffected -- the second pass repeats the first pass's
 * order and visits each node's tags in source order.
 */
export const walkOrdinals = (file: ts.SourceFile): NodeOrdinals => {
  const known = ordinalWalks.get(file)
  if (known !== undefined) return known
  const walked = computeOrdinals(file)
  ordinalWalks.set(file, walked)
  return walked
}

/**
 * The walk is a pure function of the tree, and a declaration file's tree is
 * shared across compiles (`shared-declaration-files.ts`), so its walk is kept
 * with it -- weakly, so a source file's walk dies with the file. The returned
 * index is only ever read.
 */
const ordinalWalks = new WeakMap<ts.SourceFile, NodeOrdinals>()

/**
 * Every node of one file and its ordinal, as two flat lists rather than a map.
 *
 * A map entry per node of every file the program reaches was ~21 MB on a
 * 48K-line app, alive for the whole frontend. Here a node is one slot of the
 * ordinal-ordered list plus one 4-byte entry of a list ordered by source
 * position. Finding a node searches that second list for its position and
 * then compares identities among the few nodes that start there, so a node the
 * walk never reached still has no ordinal.
 */
export class NodeOrdinals {
  readonly #nodes: readonly ts.Node[]
  readonly #byPosition: Int32Array

  constructor(nodes: readonly ts.Node[]) {
    this.#nodes = nodes
    // Sorted as a number[] and then packed: the comparator is a total order,
    // so the packed result is the one `Int32Array.prototype.sort` would give,
    // and the native backend sorts arrays but has no typed-array `sort`.
    const order: number[] = []
    for (let ordinal = 0; ordinal < nodes.length; ordinal++) order.push(ordinal)
    order.sort((left, right) => nodes[left]!.pos - nodes[right]!.pos || left - right)
    const byPosition = new Int32Array(nodes.length)
    for (let index = 0; index < order.length; index++) byPosition[index] = order[index]!
    this.#byPosition = byPosition
  }

  /** How many nodes the walk reached: every ordinal is below this. */
  get size(): number {
    return this.#nodes.length
  }

  get(node: ts.Node): number | undefined {
    const nodes = this.#nodes
    const byPosition = this.#byPosition
    const position = node.pos
    let low = 0
    let high = byPosition.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (nodes[byPosition[middle]!]!.pos < position) low = middle + 1
      else high = middle
    }
    for (let at = low; at < byPosition.length; at++) {
      const ordinal = byPosition[at]!
      const candidate = nodes[ordinal]!
      if (candidate.pos !== position) break
      if (candidate === node) return ordinal
    }
    return undefined
  }

  /** Each node with its ordinal, in ordinal order. */
  *entries(): Generator<readonly [ts.Node, number]> {
    const nodes = this.#nodes
    for (let ordinal = 0; ordinal < nodes.length; ordinal++) yield [nodes[ordinal]!, ordinal]
  }
}

const computeOrdinals = (file: ts.SourceFile): NodeOrdinals => {
  // Membership only while walking: the walk can meet a node twice (a JSDoc
  // comment two hosts share), and the first meeting is its ordinal.
  const seen = new Set<ts.Node>()
  const nodes: ts.Node[] = []
  const assign = (node: ts.Node): void => {
    if (seen.has(node)) return
    seen.add(node)
    nodes.push(node)
  }
  const visit = (node: ts.Node): void => {
    assign(node)
    ts.forEachChild(node, visit)
  }
  visit(file)

  // The attached comments themselves, which `forEachChild` skips and no public
  // accessor reports in full: `ts.getJSDocTags` was tried first and drops whole
  // blocks -- a host carrying several comments, one of them a `@callback`, hands
  // back only the tags of the others, so every `JSDocSignature` such a
  // file declares stayed unreachable. `node.jsDoc` is the
  // parser's own list and is complete; it is `@internal` in the shipped
  // declarations, so the field is named here in a structural type rather than
  // reached through `any`. `forEachChild` DOES descend once inside a JSDoc node,
  // so one walk from each comment reaches every tag, type expression and
  // literal under it.
  const visitJsDoc = (node: ts.Node): void => {
    for (const comment of (node as ts.Node & JsDocCarrier).jsDoc ?? []) visit(comment)
    ts.forEachChild(node, visitJsDoc)
  }
  visitJsDoc(file)
  return new NodeOrdinals(nodes.slice())
}

export const createIdentityTable = (
  program: ts.Program,
  checker: ts.TypeChecker,
  specializations: SpecializationCensus = emptySpecializationCensus
): IdentityTable => {
  // Sorting by the program's own file names gives a deterministic index without
  // that name ever reaching an identity: only the index does.
  //
  // Ambient declaration files are indexed too. They are not compiled, but every
  // program references declarations that live in them -- `Array`, `Promise`,
  // `Record` -- and a declaration the compiler can reach must have an identity
  // wherever it was declared. Excluding them makes `declarationIdOf` throw the
  // first time any real program mentions a library type.
  //
  // The order is the same on every host. TypeScript names the files it found
  // `C:/x/a.ts` on Windows but keeps a root file as given -- `C:\x\a.ts` -- and
  // a backslash sorts after every letter, so the root's index, and every
  // identity minted in a later file, differed from a POSIX host's. The sort
  // key spells every name with forward slashes and an upper-case drive letter;
  // on POSIX hosts it is the name itself.
  const sortKey = (file: ts.SourceFile): string =>
    sep === '/'
      ? file.fileName
      : file.fileName
          .split(sep)
          .join('/')
          .replace(/^[a-z](?=:\/)/, (drive) => drive.toUpperCase())
  const keys = new Map(program.getSourceFiles().map((file) => [file, sortKey(file)]))
  const files = program
    .getSourceFiles()
    .slice()
    .sort((left, right) => {
      const leftKey = keys.get(left) ?? left.fileName
      const rightKey = keys.get(right) ?? right.fileName
      return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0
    })
  const fileIndex = new Map<ts.SourceFile, string>()
  files.forEach((file, index) => fileIndex.set(file, `f${index}`))

  const ordinalsByFile = new Map<ts.SourceFile, NodeOrdinals>()
  const hasNodeIdentity = (node: ts.Node): boolean => {
    const file = node.getSourceFile()
    return file !== undefined && fileIndex.has(file) && walkOrdinals(file).get(node) !== undefined
  }
  const ordinalOf = (node: ts.Node): { file: string; ordinal: number } => {
    const file = node.getSourceFile()
    const identity = fileIndex.get(file)
    if (identity === undefined) throw new Error('node belongs to a source file outside the compiled program')
    let ordinals = ordinalsByFile.get(file)
    if (!ordinals) {
      ordinals = walkOrdinals(file)
      ordinalsByFile.set(file, ordinals)
    }
    const ordinal = ordinals.get(node)
    if (ordinal === undefined) throw new Error('node was not reached by the deterministic walk of its source file')
    return { file: identity, ordinal }
  }

  const fileIdentityOf = (file: ts.SourceFile): string => {
    const identity = fileIndex.get(file)
    if (identity === undefined) throw new Error('source file is outside the compiled program')
    return identity
  }
  const sourceFileNames: ReadonlyMap<string, string> = new Map(files.map((file) => [fileIdentityOf(file), file.fileName]))

  const nodeIdOf = (node: ts.Node, path: SpecializationPath = rootSpecialization): NodeId => {
    const { file, ordinal } = ordinalOf(node)
    const id = nodeId(file, ts.SyntaxKind[node.kind], ordinal, specializationKey(path))
    return id
  }

  const declarationIdOf = (declaration: ts.Declaration, path: SpecializationPath = rootSpecialization): DeclarationId => {
    const { file, ordinal } = ordinalOf(declaration)
    const id = declarationId(file, ordinal, specializationKey(path))
    return id
  }

  const functionIdOf = (declaration: ts.Declaration, path: SpecializationPath = rootSpecialization): FunctionId =>
    functionId(declarationIdOf(declaration, path))

  /**
   * The symbol a reference denotes once import aliases are followed.
   *
   * `import { f } from './m'` and a direct reference to `f` are the same
   * binding, and treating them as two would let one operation acquire two
   * identities. Checked JavaScript's `const f = require('./m')` is ALSO an
   * alias to the checker -- that is how it types `f.x` from the target's
   * `module.exports` -- but at run time it is a local cell the loader's
   * result is stored into, and its declaration is the variable, not the
   * target module's `module.exports = ...` assignment. Following it named a
   * declaration the program never introduces (`native-boundary:external-
   * binding` on a `const Compiler = require(...)` cell). An alias whose
   * own declaration is a variable or a binding element is that cell.
   */
  const aliasTargetOf = (symbol: ts.Symbol): ts.Symbol => {
    if ((symbol.flags & ts.SymbolFlags.Alias) === 0) return symbol
    if ((symbol.declarations ?? []).some((declaration) => ts.isVariableDeclaration(declaration) || ts.isBindingElement(declaration)))
      return symbol
    return selfExpandoRootOf(checker.getAliasedSymbol(symbol))
  }

  /**
   * The value an `export =` function hands out under one of its own names.
   *
   * `prep.prep = prep; prep.default = prep; export = prep` (a common CommonJS
   * package shape) makes `import { prep }` resolve to the
   * EXPANDO property, whose declaration is the assignment's left side -- a
   * property of a function object, no binding cell anywhere, so every read of
   * the import named a declaration this program never introduces. Every
   * statement of that property is the assignment of the root itself, so the
   * import IS the exported function: the same identity, read through the one
   * binding that holds it. Any other shape (a property assigned something else,
   * or not the module's `export =`) keeps the checker's answer.
   */
  const selfExpandoRootOf = (target: ts.Symbol): ts.Symbol => {
    if ((target.flags & ts.SymbolFlags.Property) === 0) return target
    const declarations = target.getDeclarations() ?? []
    if (declarations.length === 0) return target
    let root: ts.Symbol | undefined
    for (const declaration of declarations) {
      if (!ts.isPropertyAccessExpression(declaration) || !ts.isIdentifier(declaration.expression)) return target
      const assignment = declaration.parent
      if (
        !ts.isBinaryExpression(assignment) ||
        assignment.left !== declaration ||
        assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isIdentifier(assignment.right)
      )
        return target
      const owner = checker.getSymbolAtLocation(declaration.expression)
      if (!owner || owner !== checker.getSymbolAtLocation(assignment.right) || (root !== undefined && owner !== root)) return target
      root = owner
    }
    if (root === undefined) return target
    const file = declarations[0]!.getSourceFile()
    const exported = file.statements.some(
      (statement) =>
        ts.isExportAssignment(statement) &&
        statement.isExportEquals === true &&
        ts.isIdentifier(statement.expression) &&
        checker.getSymbolAtLocation(statement.expression) === root
    )
    return exported ? root : target
  }

  const declarationOfSymbol = (symbol: ts.Symbol): ts.Declaration | null => {
    const resolved = aliasTargetOf(symbol)
    // A merged ambient global -- `interface Error {}` for the type plus
    // `declare var Error: ErrorConstructor` for the value -- is one symbol with
    // two declarations, and this returns the first. For a *value* reference
    // that is the wrong one whenever the interface sorts earlier: the name then
    // anchors on a type-space declaration that has no constructor, which is why
    // `new Error(...)` finds no callable.
    //
    // Preferring `valueDeclaration` here is NOT the fix, and it was measured:
    // both the unconditional form and one narrowed to the interface-first merge
    // sent a whole family of corpus programs into unbounded recursion.
    // The reason is that this one function answers two questions. The same
    // declaration is the nominal ANCHOR the structural walk interns a shape
    // under, and moving `Error`'s anchor onto its `var` makes that anchor's type
    // `ErrorConstructor`, whose `prototype: Error` closes the cycle the anchor
    // existed to break.
    //
    // So the value declaration belongs to the caller that is resolving a value,
    // not to this shared resolution. Splitting the two is the fix, and it is not
    // a one-line one.
    return mergedDeclarationOf(resolved)
  }

  /**
   * The value half of the question `declarationOfSymbol` answers.
   *
   * The body of an overloaded function creates its one runtime binding;
   * otherwise `valueDeclaration` is TypeScript's answer to which declaration
   * holds the value. The fallback matters: a symbol with no
   * value declaration at all -- a pure type -- keeps the anchor's answer, which
   * is what every caller that is *not* resolving a value already relies on.
   */
  const valueDeclarationOfSymbol = (symbol: ts.Symbol): ts.Declaration | null => {
    const resolved = aliasTargetOf(symbol)
    // Overload signatures introduce no function object. TypeScript's value
    // declaration can be the first signature, but every read must name the
    // implementation binding that FunctionDeclarationInstantiation creates.
    const implementation = resolved
      .getDeclarations()
      ?.find((declaration) => ts.isFunctionDeclaration(declaration) && declaration.body !== undefined)
    if (implementation) return implementation
    const inherited = inheritedImplementationOf(checker, resolved)
    if (inherited) return inherited.valueDeclaration ?? declarationOfSymbol(inherited)
    return resolved.valueDeclaration ?? declarationOfSymbol(resolved)
  }

  /**
   * `genericSubjectOf` with the checker bound in, and memoized.
   *
   * Memoized because `prefixFor` asks it once per step per node -- the hottest
   * path in the whole table -- and the identifier case costs a symbol
   * resolution. The answer is a pure function of the node, so caching it is
   * caching a fact rather than a decision.
   */
  const subjects = new Map<ts.Declaration, ts.Declaration>()
  const targetOfName = (name: ts.Identifier): ts.Declaration | null => {
    const symbol = checker.getSymbolAtLocation(name)
    return symbol ? valueDeclarationOfSymbol(symbol) : null
  }
  const subjectOf = (declaration: ts.Declaration): ts.Declaration => {
    // Only an unannotated `const alias = name` costs a symbol resolution;
    // every other declaration answers from its own syntax at once, and
    // memoizing those held an entry per declaration the table ever named
    // (~14 MB on a 48K-line app) to save a few property reads.
    if (
      !ts.isVariableDeclaration(declaration) ||
      declaration.initializer === undefined ||
      declaration.type !== undefined ||
      !ts.isIdentifier(declaration.initializer)
    )
      return genericSubjectOf(declaration, targetOfName)
    const known = subjects.get(declaration)
    if (known !== undefined) return known
    const subject = genericSubjectOf(declaration, targetOfName)
    subjects.set(declaration, subject)
    return subject
  }

  /**
   * Which copy a use site reaches, when the thing it names is a generic this
   * program instantiates.
   *
   * The site recorded by the specialization census is the call or the type
   * reference itself, so a name in callee position asks about its parent. A
   * name that reaches no instantiation answers `null` and falls back to the
   * lexical rule, which is what every non-generic reference wants.
   *
   * `substitute` is what the copy doing the naming binds a type parameter to. A
   * site inside a generic is routinely written with that generic's own
   * parameter -- `extends Component<Root>` -- and its arguments are concrete
   * only once they have been substituted for this copy. Without it such a site
   * reads as "no instantiation" and the name falls back to the unspecialized
   * declaration, which is a class the census never published.
   */
  const useSitePath = (
    declaration: ts.Declaration,
    at: ts.Node | undefined,
    substitute?: (type: ts.Type) => ts.Type
  ): SpecializationPath | null => {
    // A host implements one ambient binding. Its call signature can be
    // instantiated, but neither an explicit call-site copy nor the sole-copy
    // fallback below creates another binding the program introduces.
    if (isAmbientDeclaration(declaration)) return null
    // The node the census keys copies on, which for `const f = <T>...` is the
    // arrow rather than the declaration naming it -- see `genericSubjectOf`.
    // Both the comparison and the path entry use it, so a name resolves to the
    // very entry `census.ts` pushed when it forked.
    const subject = subjectOf(declaration)
    for (const node of [at, at?.parent]) {
      const site = node ? specializations.specializationAt(node, substitute) : null
      if (site && site.declaration === subject) return [{ owner: subject, ordinal: site.ordinal }]
    }
    // No site, and a `const f = <T>...` with exactly ONE copy: that copy is the
    // only thing the name can mean. The root identity is not an alternative --
    // `census.ts` records this declaration per copy and never at the root, so
    // falling back to it names a declaration the program does not introduce,
    // which the emitter then refuses by name at the read.
    //
    // This is `instantiation.ts`'s own rule one level up: a hole filled the
    // same way everywhere has one answer, and taking it is exact rather than
    // an approximation. Two or more copies has no single answer -- `const jsxs
    // = jsx` genuinely denotes a template, which C++ has no value for -- and
    // falls through to be refused rather than answered with a guess.
    //
    // ⛔ NARROW ON PURPOSE -- but the line is AMBIENT, not the spelling.
    //
    // The first cut of this rule was `if (subject === declaration) return
    // null`, which admitted only the `const f = <T>...` spelling, where the
    // subject is the arrow and the declaration the variable naming it.
    // Applied to every generic instead, it re-keyed names that were resolving
    // to the root correctly and had every right to: measured over the corpus,
    // one program lost its certificate to a `return-conversion:
    // native-handle(GeaEmbeddedImage) -> native-record-ref` that did not
    // exist before, another stopped emitting on a `SetConstructor` handle
    // that "carries no [[Construct]] convention", and a third stopped
    // compiling.
    //
    // Every one of those is a declaration a HOST owns: `Set`, `Map`,
    // `GeaEmbeddedImage`. A host's protocol is keyed on the root, because the
    // host implements the thing once and this program never forks it, so
    // answering a copy for one breaks the binding rather than fixing one.
    // That is the real line, and `semantics/ambient.ts` already draws it --
    // "declared, never defined" is exactly "the root is the only id there
    // is".
    //
    // A generic this program DEFINES is the other side: `census.ts` records
    // it per copy and never at the root, so a name that falls back to the
    // root names a declaration the program does not introduce, which the
    // emitter then refuses by name at the read. A program reaches this with
    // `new Request<P>(...)` of its own generic class (introduced as
    // `decl|fN|M@0`, read as `decl|fN|M`) and with a plain generic function
    // declaration called from one of its own copies.
    const copies = specializations.specializationsOf(subject)
    const only = copies.length === 1 ? copies[0] : undefined
    if (only) return [{ owner: subject, ordinal: only.ordinal }]
    return null
  }

  const symbolDeclarationId = (symbol: ts.Symbol, at?: ts.Node): DeclarationId | null => {
    const declaration = declarationOfSymbol(symbol)
    if (!declaration) return null
    return declarationIdOf(declaration, useSitePath(declaration, at) ?? rootSpecialization)
  }

  const symbolValueDeclarationId = (symbol: ts.Symbol, at?: ts.Node): DeclarationId | null => {
    const declaration = valueDeclarationOfSymbol(symbol)
    if (!declaration) return null
    return declarationIdOf(declaration, useSitePath(declaration, at) ?? rootSpecialization)
  }

  /**
   * How much of a copy's path applies to one node.
   *
   * A node is inside a generic when that generic is one of its ancestors. The
   * path lists the copies enclosing the *candidate*, outermost first, so the
   * answer for any other node is the longest prefix of that list whose owners
   * are all ancestors of it -- full path for a node in the copy's own body,
   * empty for one declared outside every enclosing generic, and a proper prefix
   * for one in an outer generic but not an inner.
   */
  const contains = (ancestor: ts.Node, node: ts.Node): boolean => {
    for (let current: ts.Node | undefined = node; current; current = current.parent) if (current === ancestor) return true
    return false
  }
  /**
   * Whether one copy's step applies to this node.
   *
   * Ancestry is the usual answer: a node inside a generic's body belongs to
   * whichever copy of it is being walked. `const f = <T>(x: T) => x` is the one
   * shape where the relation runs the other way -- the copy is keyed on the
   * arrow, which is the declaration's CHILD, so ancestry says no for the
   * declaration that names it while `census.ts` has already recorded that
   * declaration under the copy's path. Two answers for one node, and the read
   * then names an identity the program never introduces.
   */
  /**
   * Whether `node` sits in a variable declaration whose subject is this step's
   * owner.
   *
   * `census.ts` walks a forked declaration's WHOLE subtree under the copy's
   * path -- the name, the type annotation, and for `const jsxs = jsx` the
   * initializer that names the subject. Agreeing only about the declaration
   * node itself leaves every node under it minted at the root while the census
   * recorded it in the copy, which is a dangling citation for any of them that
   * produces a cited result: the alias's own initializer read is exactly that,
   * and it withheld the declaration that cites it.
   *
   * The first enclosing variable declaration is the answer, not the first
   * MATCHING one. A node inside a nested declaration belongs to that one; if it
   * also belongs to this copy it is reached by ancestry below, which is the
   * ordinary rule.
   */
  const inDeclarationOf = (owner: ts.Node, node: ts.Node): boolean => {
    for (let current: ts.Node | undefined = node; current !== undefined; current = current.parent) {
      if (ts.isVariableDeclaration(current)) return subjectOf(current) === owner
      if (ts.isSourceFile(current)) return false
    }
    return false
  }
  const stepApplies = (owner: ts.Node, node: ts.Node): boolean => inDeclarationOf(owner, node) || contains(owner, node)
  const prefixFor = (node: ts.Node, path: SpecializationPath): SpecializationPath => {
    let length = 0
    while (length < path.length) {
      const step = path[length]
      if (!step || !stepApplies(step.owner, node)) break
      length += 1
    }
    return length === path.length ? path : path.slice(0, length)
  }

  const copyKeyOf = (path: SpecializationPath): string => path.map((step) => `${nodeIdOf(step.owner)}#${step.ordinal}`).join('/')

  const views = new Map<string, IdentityTable>()
  const forSpecialization = (path: SpecializationPath): IdentityTable => {
    const key = copyKeyOf(path)
    const cached = views.get(key)
    if (cached) return cached
    // What this copy binds each type parameter to, which is what turns a site
    // written with an enclosing generic's own parameter (`extends
    // Component<Root>`) into the concrete arguments that name one copy. Built
    // once per view, for the same reason the view itself exists.
    const substituteInPath = createPathSubstitution(declarationOfSymbol, specializations, path)
    // An INLINE generic callable -- `memoizeOne(<T extends JSDocType>(kind) =>
    // ...)` -- is its own copy's subject, and the census records its
    // allocation under that copy (`census.ts` forks at the arrow) while the
    // call holding it asks from the enclosing path. The site the census keyed
    // on the arrow itself (`specialization.ts`'s `fromValueUse`) names the
    // copy, exactly as `useSitePath` resolves a NAME to one; without it the
    // caller cited an allocation minted under a path it never spelled.
    const pathOf = (node: ts.Node): SpecializationPath => {
      const prefix = prefixFor(node, path)
      if (!(ts.isArrowFunction(node) || ts.isFunctionExpression(node))) return prefix
      if (prefix.some((step) => step.owner === node)) return prefix
      const site = specializations.specializationAt(node, substituteInPath)
      return site && site.declaration === node ? [...prefix, { owner: node, ordinal: site.ordinal }] : prefix
    }
    /**
     * `useSitePath` under this copy, with the enclosing copies a LEXICAL
     * generic's binding lives in.
     *
     * `useSitePath` answers the copy step alone, which is the whole path for a
     * generic declared at module level. One declared inside another generic
     * function -- `const read = <T>(...) => ...` in the body of `settle<F>` --
     * is introduced by `census.ts` once per enclosing copy, under
     * `[settle@k, read@n]`, so reading it as `[read@n]` named a binding the
     * program never introduces. A local binding is only nameable inside its
     * enclosing function, so the enclosing copy is necessarily the one doing
     * the naming: its steps are this path's prefix for the declaration. A
     * method is left alone -- it is reached through a receiver, whose class
     * copy is not the naming copy's.
     */
    const lexicalSitePath = (declaration: ts.Declaration, at: ts.Node | undefined): SpecializationPath | null => {
      const site = useSitePath(declaration, at, substituteInPath)
      if (site === null) return null
      const subject = subjectOf(declaration)
      if (!(ts.isFunctionDeclaration(subject) || ts.isArrowFunction(subject) || ts.isFunctionExpression(subject))) return site
      const enclosing = prefixFor(declaration, path).filter((step) => step.owner !== subject)
      return enclosing.length === 0 ? site : [...enclosing, ...site]
    }
    const view: IdentityTable = {
      forSpecialization,
      copyKeyOf,
      prefixFor,
      fileIdentityOf,
      sourceFileNames,
      hasNodeIdentity,
      nodeIdOf: (node, override) => nodeIdOf(node, override ?? pathOf(node)),
      declarationIdOf: (declaration, override) => declarationIdOf(declaration, override ?? pathOf(declaration)),
      functionIdOf: (declaration, override) => functionIdOf(declaration, override ?? pathOf(declaration)),
      declarationOfSymbol,
      valueDeclarationOfSymbol,
      genericSubjectOf: subjectOf,
      symbolDeclarationId: (symbol, at) => {
        const declaration = declarationOfSymbol(symbol)
        if (!declaration) return null
        return declarationIdOf(declaration, lexicalSitePath(declaration, at) ?? prefixFor(declaration, path))
      },
      symbolValueDeclarationId: (symbol, at) => {
        const declaration = valueDeclarationOfSymbol(symbol)
        if (!declaration) return null
        return declarationIdOf(declaration, lexicalSitePath(declaration, at) ?? prefixFor(declaration, path))
      }
    }
    views.set(key, view)
    return view
  }

  return {
    forSpecialization,
    copyKeyOf,
    prefixFor,
    fileIdentityOf,
    sourceFileNames,
    hasNodeIdentity,
    nodeIdOf,
    declarationIdOf,
    functionIdOf,
    declarationOfSymbol,
    valueDeclarationOfSymbol,
    genericSubjectOf: subjectOf,
    symbolDeclarationId,
    symbolValueDeclarationId
  }
}
