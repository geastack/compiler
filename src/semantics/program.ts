import { taggedRestReads } from './tagged-rest-reads.js'
import { closedDynamicImports } from './closed-dynamic-imports.js'
import { delegatedYields } from './delegated-yields.js'
import { closedNamespaceValues } from './closed-namespace-values.js'
import { explicitResources } from './explicit-resources.js'
import { localInstanceHooks } from './local-instance-hook.js'
import { privateMetatableMethods } from './private-metatable-methods.js'
import { prepareNativeLuaOperators, type LuaModuleArguments } from './native-lua-operators.js'
import { luaExternalImports } from './lua-external-modules.js'
import { prepareClassicJsx } from './classic-jsx.js'
import { prepareStandardDecorators, remainingDecorators, unsupportedDecoratorCode } from './standard-decorators.js'
import { prepareFixedPoint } from './fixed-point.js'
import type { PackageSource } from './package-sources.js'
import ts from '#typescript'
import { withStableTypeQueries } from './stable-checker.js'
import { sharedDeclarationReader } from './shared-declaration-files.js'
import { basename, dirname, join, resolve } from 'node:path'
import { isBuiltin } from 'node:module'
import { createModuleResolver, isDeclarationPath, mappedTypeScriptSource, moduleExtension, typeOnlyModuleUse } from './module-resolution.js'
import type { CommonJsWrapperDeclaration } from '../plugins/model.js'
import { createCommonJsRequireCensus, createCommonJsRequireTargetCensus, type CommonJsRequireCensus } from './normalize/commonjs-require.js'
import { withoutBareWrapperRedeclarations } from './commonjs-wrapper.js'
import { withoutModuleAmbientGlobalRedeclarations } from './ambient.js'
import { resolveHostMethod, type HostMethodBindingTable } from './host-methods.js'
import { diagnosticSourcePreparation, type DiagnosticSourcePreparationAudit } from './diagnostic-source-preparation.js'
import { createFrontendTiming, type FrontendTiming } from './frontend-timing.js'
import { isUncheckedGuardCopyArtifact, uncheckedGuardArgumentCopies } from './unchecked-guard-argument-copies.js'
import { knownCallerPredicateParameters } from './known-caller-predicate-parameters.js'
import { uncheckedWriteMemberDeclarations } from './unchecked-write-member-declarations.js'
import type { SourceTransform, SourceTransformProtocol, SourceTransformModule } from './source-transform-protocol.js'
import { linkTransformedCapture } from './source-transform-capture.js'
import { bindingIdentifier, resolveSourceTransformExport, sourceTransformExportStatus } from './source-transform-exports.js'
import type { HostMethodBinding } from './host-methods.js'

/**
 * The TypeScript program host.
 *
 * This is the only place the compiler opens a file. Everything downstream reads
 * the sealed semantic graph, so a later layer physically cannot reach back to
 * the AST to answer a question the frontend already answered differently.
 */

/** Disk probes before an overlay is applied. Missing candidates matter too:
 * a file added ahead of an old resolution changes what an import means. */
export type ResolutionProbe = (kind: 'file' | 'directory', path: string, exists: boolean) => void

export interface ProgramInput {
  readonly resolutionProbe?: ResolutionProbe
  /** Package checkouts prepared by the project loader; the compiler discovers their implementation entries. */
  readonly packageSources?: readonly PackageSource[]
  readonly dynamicFallback?: boolean
  /** Module specifiers implemented by an installed native host, including explicit package/* claims. */
  readonly declarationModules?: ReadonlySet<string>
  readonly rootFileNames: readonly string[]
  readonly options: ts.CompilerOptions
  /**
   * File text this program uses in place of what is on disk, by absolute path.
   *
   * A build pipeline does not always hand a compiler the files a user wrote.
   * The gea vite pipeline captures each module at a chosen point in its own
   * transform chain and compiles THOSE, so the text for a path can differ from
   * the file at that path -- and one module (`@gea-virtual/...`) has no file at
   * all. Both are the same fact: the caller, not the filesystem, is the
   * authority on a module's text. The paths stay the real ones because import
   * resolution is done against them.
   */
  readonly sourceOverlay?: ReadonlyMap<string, string>
  /**
   * How an importing file's own specifiers resolve, when the caller knows and
   * ordinary resolution cannot. A bundler's virtual module (`virtual:...`) and
   * an alias it invented have no on-disk meaning; the build that created them
   * is the only authority on where they point.
   */
  readonly moduleResolution?: ReadonlyMap<string, ReadonlyMap<string, string>>
  /** Explicit targets for CommonJS calls when they differ from import resolution. */
  readonly requireModuleResolution?: ReadonlyMap<string, ReadonlyMap<string, string>>
  /**
   * Packages the build installs for their TYPES only: the checker reads their
   * declarations, but the binary carries none of their code. An application's
   * devDependencies are exactly this -- `npm install --omit=dev`, the install
   * a deployed Node server runs from, leaves them out -- and a package with
   * optional peers is the case that needs it: its typed source imports the
   * TYPES of those peers, so the app installs them as devDependencies, and
   * loads their code with a guarded `require` that a production Node answers
   * with MODULE_NOT_FOUND. Compiling that `require` against the dev install
   * instead pulls the peer's whole dependency stack into a program that never
   * runs it. A runtime `require` of one of these names is therefore
   * an absent package (`absentRequirePackageOf`) and never a module edge.
   */
  readonly typesOnlyPackages?: ReadonlySet<string>
  /** Exact host-owned declarations whose static calls are CommonJS loaders. */
  readonly commonJsGlobals?: ReadonlyMap<string, CommonJsWrapperDeclaration>
  /** Host-owned method declarations used to authenticate builtin record lookups. */
  readonly hostMethodBindings?: HostMethodBindingTable
  /** Accepted runtime lookup spellings, mapped to canonical builtin names. */
  readonly commonJsBuiltinModules?: ReadonlyMap<string, string>
  /** Real implementation sources keyed by canonical builtin registry name. */
  readonly commonJsBuiltinModuleSources?: ReadonlyMap<string, string>
  /**
   * The project file whose options and file set define this program, or `null`
   * to compile the root files under `options` alone.
   *
   * A program is not just its entry points. A project's `include` pulls in the
   * ambient declarations that give a wildcard import (`import './App.css'`) a
   * module to resolve to, and its `paths` decide what a specifier means at all.
   * Compiling the entry points under this compiler's own defaults compiles a
   * *different program* than the one the application declares, and every
   * difference surfaces as a phantom defect in the application.
   */
  /**
   * Whether the CALLER has stated the module set (it compiled a module graph),
   * so the project must not add modules of its own.
   *
   * A project's `include` and a module graph answer two different questions. A
   * glob says what a typechecker should be willing to look at; a graph says
   * what this application actually is. On the module-graph path the staged
   * project is written beside the entry and its `include` is a wildcard, so it
   * sweeps up every sibling left in the staging directory -- files the bundler
   * shook out, and untransformed originals whose specifiers only ever meant
   * something to the bundler. Compiled as roots, their unresolved imports are
   * reported as defects of an application that does not contain them.
   *
   * The project still contributes everything it is the authority on: its
   * options, its `paths`, and its ambient DECLARATIONS -- which is what the
   * comment above is about, and what a wildcard import still needs. Only its
   * implementation files are dropped, because the graph already named those.
   */
  readonly statedModuleSet?: boolean
  /**
   * The caller guarantees that this program contains every classic script
   * that can execute in its lexical realm, including any evaluated source.
   * Absent, another script may read or write top-level lexical bindings.
   * This does not close global-object properties, host effects, or objects
   * held by lexical bindings. It is independent of ESM module completeness
   * and C++ symbol isolation, neither of which supplies this guarantee.
   */
  readonly closedScriptScope?: boolean
  readonly nativeInstanceHooks?: true
  readonly luaExtensions?: 'native' | 'private-tables'
  readonly luaModuleArguments?: LuaModuleArguments
  readonly luaExternalModules?: ReadonlySet<string>
  readonly luaDecoratorClassNames?: boolean
  readonly preserveLuaDecoratorContext?: boolean
  /** TSTL loaders report an empty JSON document when its module executes. */
  readonly throwOnEmptyJson?: boolean
  readonly mergeScriptEnums?: boolean
  /** The embedding host can inspect top-level script bindings after execution. */
  readonly observableScriptBindings?: boolean
  readonly luaSetmetatable?: true
  readonly immediateImports?: boolean
  /** Hosts whose JSON loader binds a namespace import to the document itself. */
  readonly jsonNamespaceAsDefault?: boolean
  readonly projectFileName?: string | null
  /**
   * Rewrites a plugin performs on a file's text before this program parses it
   * (`PluginInstance.transformSource`), applied in installation order.
   *
   * The only place a transform can run and still change what the CHECKER sees,
   * which is the whole reason the hook exists: a library whose meaning the type
   * system cannot express -- AppKit's JSX, whose elements the language types as
   * `JSX.Element` and whose attributes it does not check at all -- has to
   * become ordinary TypeScript before checking, not after. Empty is the normal
   * case and costs nothing.
   */
  readonly sourceTransforms?: readonly SourceTransform[]
  readonly onUnsupportedDecorator?: (d: ts.Decorator) => void
  readonly acceptSourceTransform?: (file: ts.SourceFile, protocols: readonly SourceTransformProtocol[]) => boolean
}

export interface CompiledProgram {
  readonly program: ts.Program
  readonly checker: ts.TypeChecker
  /**
   * The program host's runtime-module answer for a literal specifier.
   *
   * CommonJS `require("...")` is not a TypeScript module-specifier node, so
   * its argument has no checker module symbol.  This keeps resolution on the
   * configured program host, including overlays, package-source rewrites, and
   * caller-stated module graphs, instead of letting a producer re-resolve it.
   */
  readonly runtimeModuleTargetOf: (specifier: string, containingFile: string, mode: 'import' | 'require') => string | null
  /**
   * Whether a CommonJS `require` of this literal specifier provably names a
   * package this build does not contain -- see `absentRequirePackageOf`.
   */
  readonly absentRequirePackageOf: (specifier: string, containingFile: string) => boolean
  /** The Program's canonical source-file object for a resolved path. */
  readonly sourceFileOf: (fileName: string) => ts.SourceFile | null
  /** Existing source-export resolver over this Program's canonical runtime graph.
   * Only missing proves absence; unsupported exports remain conservative. */
  readonly runtimeExportOf: (
    fileName: string,
    name: string
  ) => { readonly kind: 'binding'; readonly symbol: ts.Symbol } | { readonly kind: 'missing' | 'refused' }
  /** Source files reached only through authenticated static CommonJS require edges. */
  readonly commonJsSourceFiles: readonly ts.SourceFile[]
  /** The files the compiler is responsible for, excluding ambient declarations. */
  readonly sourceFiles: readonly ts.SourceFile[]
  /**
   * The files the caller asked to compile, as this program's own source files.
   *
   * A program is not just its entry points -- `ProgramInput.projectFileName`
   * says why -- but the difference between the two is exactly what
   * `censusReachability` (normalize/reachability.ts) needs, and only this file
   * can state it: a root arrives as whatever path the caller wrote, and
   * turning one into a `ts.SourceFile` is module resolution, which is this
   * file's job and no later layer's. Empty means the roots could not be
   * resolved, and reachability then prunes nothing.
   */
  readonly entryFiles: readonly ts.SourceFile[]
  /** Syntactic and semantic errors TypeScript itself reports. */
  readonly diagnostics: readonly ts.Diagnostic[]
  /** Exact stale package-source directives blanked before the final checker pass. */
  readonly sourcePreparations: readonly DiagnosticSourcePreparationAudit[]
  readonly luaExternalLoaders?: ReadonlyMap<string, string>
  readonly luaExternalOrigins?: ReturnType<typeof luaExternalImports>['origins']
  readonly sourceTransformProtocols?: ReadonlyMap<ts.SourceFile, readonly SourceTransformProtocol[]>
}

// Typed at the literal, not through `Object.freeze`'s inferred argument, so
// the options are built as `CompilerOptions` rather than converted to it.
const defaultOptions: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  allowJs: true,
  checkJs: true,
  maxNodeModuleJsDepth: 100,
  noEmit: true,
  skipLibCheck: true,
  // A default for a program compiled without a project file, and nothing more.
  // Leaving the option unset is the one answer that is always wrong: every JSX
  // expression then becomes a checker error typed `any`, which is how a whole
  // application silently turns into a boxed program. `preserve` is the choice
  // that assumes least -- it keeps what the author wrote -- but a project that
  // states its own setting overrides this, and must: whether `<C/>` reaches
  // this compiler as an element or as a `jsx(type, props)` call is the
  // library's decision, expressed where every other TypeScript tool reads it.
  jsx: ts.JsxEmit.Preserve
}
export const defaultCompilerOptions: ts.CompilerOptions = Object.freeze(defaultOptions)

/**
 * The nearest project file at or above a directory, or `null`.
 *
 * This walks the filesystem, which looks like the source-shaped authority the
 * architecture forbids -- it is not. The forbidden thing is deciding a value's
 * *semantics* from a path. Finding the project that declares a program is how
 * every TypeScript toolchain establishes what the program even is, and the
 * answer feeds `ts.parseJsonConfigFileContent`, never a semantic decision.
 */
export const findProjectFile = (fromDirectory: string): string | null =>
  ts.findConfigFile(fromDirectory, ts.sys.fileExists, 'tsconfig.json') ?? null

/**
 * Options this compiler fixes regardless of what a project asks for.
 *
 * Each one changes what the *checker* reports rather than what the program
 * means: emit settings are irrelevant to a compiler that emits C++.
 *
 * `jsx` is the one that deserves suspicion, because overriding a project here
 * silently discards what it asked for -- a project setting `react-jsx` is
 * compiled as `preserve` with nothing said. It is pinned because the element
 * tree is the input a template-compiling plugin reads (see
 * `defaultCompilerOptions`), and it should stop being pinned as soon as a
 * plugin exists that wants the factory form instead.
 */
/**
 * The one option a project may not decide, because it is not about the program.
 *
 * `noEmit` says this compiler is not asking TypeScript to write JavaScript --
 * it reads the checker and emits C++ itself. Everything else, `jsx` included,
 * comes from the project: overriding a project's JSX setting would mean this
 * compiler deciding on the author's behalf whether their elements survive as
 * elements or arrive already rewritten into factory calls, which is exactly the
 * choice a library makes and states in its own tsconfig.
 */
const fixedOptions: ts.CompilerOptions = { noEmit: true }

/**
 * The options that say "JavaScript is part of this program", carried onto a
 * project's own settings rather than replaced by them.
 *
 * A caller that hands in JavaScript sources is stating a fact about the
 * program, not expressing a preference a project may overrule: with `allowJs`
 * off, every resolved `.js` module is reported as "could not find a declaration
 * file ... implicitly has an `any` type" and the module is not compiled at all.
 * That is how a staged project -- which no author wrote, and which therefore
 * says nothing about vendor JavaScript -- silently removed a JavaScript
 * package's real source modules from every application that imports them.
 *
 * Carried, never invented: the values are the caller's own
 * (`frontend.ts` sets them from `javaScriptSources`), so a compilation that
 * states no JavaScript adds nothing here and a project's settings pass through
 * untouched.
 */
const javaScriptAdmission = (options: ts.CompilerOptions): ts.CompilerOptions => ({
  ...(options.allowJs === undefined ? {} : { allowJs: options.allowJs }),
  ...(options.checkJs === undefined ? {} : { checkJs: options.checkJs }),
  ...(options.maxNodeModuleJsDepth === undefined ? {} : { maxNodeModuleJsDepth: options.maxNodeModuleJsDepth })
})

/**
 * The script kind a file's extension declares.
 *
 * Asked only when a transform has already changed a file's text and the source
 * file has to be re-created from it. This is not a source-shaped semantic
 * decision -- it is the same extension-to-syntax mapping TypeScript itself
 * performs to decide whether `<` opens a JSX element or a type argument list,
 * and getting it wrong would reparse a rewritten `.tsx` as `.ts`.
 */
const scriptKindOf = (fileName: string): ts.ScriptKind => {
  if (fileName.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (fileName.endsWith('.jsx')) return ts.ScriptKind.JSX
  if (fileName.endsWith('.js') || fileName.endsWith('.mjs') || fileName.endsWith('.cjs')) return ts.ScriptKind.JS
  // `.json` falls through to here too, and that is deliberate -- see
  // `jsonModuleAsTypeScript`'s own comment for why a `.json` file's rewritten
  // text needs exactly this script kind and not `ts.ScriptKind.JSON`.
  return ts.ScriptKind.TS
}

/**
 * A `.json` module, rewritten as the ordinary TypeScript module
 * `resolveJsonModule` behaves as if it always were.
 *
 * This is a language feature (`tsconfig`'s `resolveJsonModule`, the same one
 * Node's own module loader implements), not a gea idiom, so it lives here
 * rather than behind a plugin's `transformSource` -- every program that turns
 * this option on gets it, with no plugin installed. A JSON document's grammar
 * is already a strict subset of a TypeScript object/array/string/number/
 * boolean/null literal, so wrapping the file's own text in `export default
 * ...;` is the WHOLE of what is needed: every later stage -- census,
 * `derive.ts`'s structural typing, emission's record/array-literal rendering
 * -- already knows how to carry a literal value, because that is exactly what
 * an ordinary `const x = {...}` already asks of them.
 *
 * Without this, the declaration a program's binding resolves to for
 * `import data from './x.json'` is the JSON `SourceFile` itself -- TypeScript's
 * own synthetic shape for a JSON module, with no expression a normal walk
 * recognizes. `isAmbientSymbol` correctly says it is not ambient (it is not a
 * `.d.ts` and carries no `declare`), so it is never treated as a host import
 * either -- it is simply never censused at all: no placement, local or
 * external, and a program that reads it hits `bindingReference`'s "this
 * program never introduces" refusal at every use.
 */
const jsonModuleAsTypeScript = (fileName: string, text: string, required: ReadonlySet<string>, throwOnEmpty: boolean): string | null => {
  if (!fileName.endsWith('.json')) return null
  // An empty document has no value expression. In the TSTL loader the error
  // belongs to module evaluation, so keep the same export and let its
  // initializer throw. Only a BOM and JSON whitespace can precede this EOF.
  // Keep a representable export slot for importers even though this
  // initializer never completes.
  if (throwOnEmpty && /^\uFEFF?[ \t\r\n]*$/.test(text)) {
    text = '((): undefined => { throw new SyntaxError("Unexpected end of JSON input"); })()'
  }
  // A JSON document a static `require` reaches is the CommonJS module Node's
  // own loader makes of it (`Module._extensions['.json']`: `module.exports =
  // JSONParse(text)`), whatever the enclosing package's `type`. `require`
  // answers `module.exports`, never an ES namespace, so the `export default`
  // spelling handed such a require a module whose exports nothing wrote -- the
  // literal was dead and `require('../package.json').version` read undefined.
  return required.has(resolve(fileName)) ? `module.exports = ${text};` : `export default ${text};`
}

/** A function-like node's own body, or `undefined` for one that declares none (a signature in a type, an overload). */
const functionBodyOf = (node: ts.SignatureDeclaration): ts.Node | undefined => {
  if (ts.isArrowFunction(node)) return node.body
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  ) {
    return node.body
  }
  return undefined
}

/**
 * Whether a file's TOP LEVEL awaits -- outside every function, method,
 * accessor, constructor, static block and namespace body, which are the
 * scopes an `await` inside them belongs to instead.
 *
 * `await using` counts for the same reason `for await` does: both are the
 * `await` token in a position only a module body may hold. Checked through
 * the flag rather than the keyword because a declaration list carries it as
 * `NodeFlags.AwaitUsing`, with no `AwaitExpression` node anywhere.
 *
 * That flag is a COMPOSITE -- `AwaitUsing` is `Const | Using`, the value 6 --
 * so it has to be tested for every bit, not for any. Tested with `!== 0` it
 * matched every plain `const`, whose own flag is the `Const` bit inside it,
 * and so declared a top-level await in essentially every script file: it
 * appended `export {}` to a host's global-declaring script, turning a
 * deliberate SCRIPT into a module and deleting `Headers`/`Request`/`Response`
 * from the global scope every library file resolves them through. `tsc` on
 * the same project reported nothing, because the project is fine; only this
 * host's transformed copy was broken.
 */
const awaitsAtTopLevel = (file: ts.SourceFile): boolean => {
  const awaits = (node: ts.Node): boolean => {
    if (ts.isAwaitExpression(node)) return true
    if (ts.isForOfStatement(node) && node.awaitModifier !== undefined) return true
    if (ts.isVariableStatement(node) && (node.declarationList.flags & ts.NodeFlags.AwaitUsing) === ts.NodeFlags.AwaitUsing) return true
    // A static block and a namespace body are scopes of their own with no
    // outer part to look at.
    if (ts.isClassStaticBlockDeclaration(node) || ts.isModuleDeclaration(node)) return false
    // A function's BODY is its own scope; everything else about it -- a
    // computed method name, a decorator, a parameter default, a type -- is
    // evaluated where the function is DECLARED, so those stay in this walk.
    // Skipping the whole node instead missed `class C { [await key()]() {} }`,
    // whose await really is at the module's top level.
    if (ts.isFunctionLike(node)) {
      const body = functionBodyOf(node)
      return ts.forEachChild(node, (child) => (child === body ? false : awaits(child))) ?? false
    }
    return ts.forEachChild(node, awaits) ?? false
  }
  return ts.forEachChild(file, awaits) ?? false
}

/**
 * A FILE THAT AWAITS AT ITS TOP LEVEL IS A MODULE. THAT IS THE GRAMMAR, NOT A
 * PREFERENCE.
 *
 * ECMA-262 parses a source text under one of two goal symbols, and `await` in
 * an outermost statement is grammatical under exactly one of them: `Module`
 * (16.2.1.6.1 makes such a module `[[HasTLA]]`, and 27.7.5.3's `Await` is
 * defined for its body). A `Script` cannot hold one at all. So a file whose
 * top level awaits has already told the host which goal symbol it wants.
 *
 * TypeScript decides module-ness a different way -- by looking for an import
 * or an export -- and then reports the file's own `await` as an error whose
 * remedy it spells out: "Consider adding an empty 'export {}' to make this
 * file a module." That is TypeScript answering a POSITIONAL question the
 * language answers syntactically, the same shape of mismatch
 * `structural-layout-type.ts`'s `literalTokenType` records for a literal
 * token's type. This compiler is the host; deciding the goal symbol from the
 * grammar is its job, and the remedy the diagnostic names is a one-line
 * appendix to the text.
 *
 * Which is exactly what this returns -- `export {}`, appended, so every later
 * stage sees an ordinary external module and nothing downstream needs to know
 * this happened. `moduleEvaluationOrder` (`frontend.ts`) already orders module
 * bodies and the entry already calls them in that order
 * (`targets/cpp/translation-unit.ts`'s `entryDefinitionOf`), so an importer
 * observes the awaited exports and never a half-evaluated module -- 16.2.1.5.3
 * satisfied by construction rather than by a scheduler this runtime does not
 * have.
 *
 * It cannot change the meaning of a program that already compiled. Appending
 * an export turns script scope into module scope, which really does move
 * top-level names out of the global namespace -- but the only files this fires
 * on are files TypeScript refused outright, so there is no working program
 * whose scoping this can move. A file that is already an external module is
 * left exactly as it is.
 *
 * Not behind a plugin's `transformSource`, for `jsonModuleAsTypeScript`'s own
 * reason one function above: this is the language, so every program gets it
 * with no plugin installed. And not a text transform either -- "does this file
 * await at its top level" is a question about the parse tree, and answering it
 * off the characters is how a comment or a string containing the word would
 * decide it.
 */
const moduleMarkerForTopLevelAwait = (file: ts.SourceFile): string | null =>
  !file.isDeclarationFile && !ts.isExternalModule(file) && awaitsAtTopLevel(file) ? `${file.text}\nexport {}\n` : null

/** Names through which a program reaches the global object, or evaluates text against it. */
const globalObjectNames: ReadonlySet<string> = new Set(['globalThis', 'window', 'self', 'global', 'eval', 'Function'])

/** Whether `node` is the name a property or member is spelled with, rather than a reference. */
const isMemberName = (node: ts.Identifier, parent: ts.Node): boolean =>
  (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
  ((ts.isPropertyAssignment(parent) ||
    ts.isPropertyDeclaration(parent) ||
    ts.isMethodDeclaration(parent) ||
    ts.isAccessor(parent) ||
    ts.isEnumMember(parent)) &&
    parent.name === node)

/**
 * Whether a classic script could tell that it is not running as one.
 *
 * A classic script and a module differ in what reaches the global object:
 * the script's top-level `var` and function declarations are properties of
 * it, and its top-level `this` IS it. Every other difference the checker
 * already reports once the file is a module -- a global interface merge stops
 * merging, a typed `globalThis.name` read stops resolving -- so it cannot
 * change a program silently. What it cannot see is an untyped read: `(globalThis
 * as any).name`, `window[key]`, a top-level `this.name`, or text handed to
 * `eval`/`Function` that names a global. Each needs one of the names above or a
 * top-level `this`, so their absence from the parse tree is the guarantee.
 *
 * A top-level `declare` counts as well, and is not a type: in a classic script
 * `declare function f(): void` says the HOST defines a global `f`, and the
 * call links against it; in a module the same text declares a module-local
 * binding nothing defines, and the call is a ReferenceError.
 *
 * Over-approximate on purpose: a local `const self = this` counts too. Missing
 * a reference would miscompile; counting a harmless one only keeps the file a
 * classic script, which is what it was.
 */
const observesGlobalObject = (file: ts.SourceFile): boolean => {
  // The parent is carried rather than read off `node.parent`: a host may parse
  // without parent pointers, and this runs inside the host.
  const visit = (node: ts.Node, parent: ts.Node, thisIsGlobal: boolean): boolean => {
    if (node.kind === ts.SyntaxKind.ThisKeyword) return thisIsGlobal
    if (ts.isIdentifier(node)) return globalObjectNames.has(node.text) && !isMemberName(node, parent)
    // A type is erased, so `typeof globalThis` observes nothing -- but a class
    // heritage clause's expression is evaluated, and it is a type node too.
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return false
    // A non-arrow function, a field initializer and a static block bind `this`
    // themselves; their computed NAME is still evaluated in the outer scope.
    const bindsThis =
      (ts.isFunctionLike(node) && !ts.isArrowFunction(node)) || ts.isPropertyDeclaration(node) || ts.isClassStaticBlockDeclaration(node)
    const name = (node as { readonly name?: ts.Node }).name
    return ts.forEachChild(node, (child) => visit(child, node, child === name ? thisIsGlobal : thisIsGlobal && !bindsThis)) ?? false
  }
  const declaresGlobal = (statement: ts.Statement): boolean =>
    ts.canHaveModifiers(statement) &&
    (ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.DeclareKeyword) ?? false)
  return file.statements.some(declaresGlobal) || (ts.forEachChild(file, (child) => visit(child, file, true)) ?? false)
}

/**
 * Whether `file` is an AMBIGUOUS ENTRY POINT: the one root of a compilation
 * that has no project, written in TypeScript, with neither an import nor an
 * export to state its goal symbol.
 *
 * "Ambiguous" in the sense Babel's `sourceType: "unambiguous"` and Node's
 * syntax detection use: its grammar is valid under both of ECMA-262's goals,
 * so the host chooses. A project chooses for its files (`moduleDetection`), so
 * a program with one is left to it. JavaScript is excluded: a `.js` root is a
 * generated bundle (`cli-emit.ts`), written for classic-script scope.
 */
const isAmbiguousEntry = (file: ts.SourceFile, input: ProgramInput): boolean =>
  !input.projectFileName &&
  input.rootFileNames.length === 1 &&
  resolve(file.fileName) === resolve(input.rootFileNames[0]!) &&
  /\.[cm]?tsx?$/.test(file.fileName) &&
  !file.isDeclarationFile &&
  !ts.isExternalModule(file)

/**
 * AN AMBIGUOUS ENTRY POINT TAKES THE MODULE GOAL.
 *
 * A classic script shares one lexical scope with every other classic script in
 * its realm, which is the only thing script scope is for. An entry point
 * compiled alone has no other: nothing can read its top-level bindings, so the
 * script goal buys it nothing -- except collisions with every global the host's
 * declarations name. `class Node {}` in such a file is TS2300 against
 * `lib.dom.d.ts`'s `Node`, and every use of it then resolves to the DOM's; the
 * same file as a module is an ordinary program. Deno gives every file the
 * module goal for this reason, and TypeScript's `moduleDetection: "force"` does
 * the same per project.
 *
 * Unlike `moduleMarkerForTopLevelAwait`, this does fire on programs that
 * compiled, so the argument is not "TypeScript refused it" but that the goal is
 * unobservable:
 *
 * - Strictness does not move. No project means `defaultCompilerOptions`, whose
 *   `strict` implies `alwaysStrict`, so the script was already strict code.
 * - Anything that relied on the global namespace and is TYPED becomes a checker
 *   error, never a different program.
 * - Anything untyped needs the global object by name or a top-level `this`,
 *   which `observesGlobalObject` keeps a classic script.
 *
 * `export {}`, appended, for the same reason as its sibling: every later stage
 * then sees an ordinary module. One that exports nothing, which reachability
 * (`normalize/reachability.ts`) prunes exactly as it prunes a script, so the
 * never-called helpers of a program that compiled before still do not count.
 */
const moduleGoalForAmbiguousEntry = (file: ts.SourceFile, input: ProgramInput): string | null =>
  !input.observableScriptBindings && input.options.alwaysStrict !== false && isAmbiguousEntry(file, input) && !observesGlobalObject(file)
    ? `${file.text}\nexport {}\n`
    : null

/**
 * The compiler host, with the installed plugins' source transforms -- and the
 * `.json`-module rewrite above, which every compilation gets regardless of
 * which plugins are installed -- in front of every file it opens.
 *
 * Wrapping `getSourceFile` rather than `readFile` because the default host does
 * not route one through the other: it closes over its own reader, so a
 * `readFile` override is simply never consulted for a program's own sources.
 *
 * A declaration file is offered to nothing. `.d.ts` declares and evaluates
 * nothing, so there is no expression in one for a transform to rewrite, and
 * handing the standard library to a plugin would be inviting exactly the kind
 * of reach a plugin should not have.
 *
 * A program with no plugins and no `.json` module parses every file exactly as
 * it always did: `jsonModuleAsTypeScript` answers `null` for anything that is
 * not `.json`, the plugin loop is empty, `text` never changes, and the early
 * `text === file.text` return hands back the original file object untouched.
 */
/**
 * The specifiers a caller states resolve to a real SOURCE module of this program.
 *
 * `.d.ts` targets are excluded: a stated declaration target is a declaration
 * target, and nothing about it is shadowed by another one.
 */
const statedSourceSpecifiers = (stated: ReadonlyMap<string, ReadonlyMap<string, string>>): ReadonlySet<string> => {
  const specifiers = new Set<string>()
  for (const answers of stated.values()) {
    for (const [specifier, target] of answers) if (!isDeclarationPath(target)) specifiers.add(specifier)
  }
  return specifiers
}

/**
 * Exact `paths` entries that resolve to program source rather than a
 * declaration file.
 *
 * `tsconfig`'s `paths` is just as explicit an authority over a specifier as
 * the caller's `moduleResolution` table.  TypeScript nevertheless loads an
 * ambient `declare module "node:events"` before the source module a project
 * maps that spelling to, unless the declaration block is removed below.  That
 * splits the program in two: emission evaluates the project's own mapped
 * event-emitter module, while the checker gives values the unrelated
 * ambient `@types/node` EventEmitter.
 *
 * Only non-pattern keys participate.  A `*` key describes an open family and
 * cannot prove one particular ambient module is shadowed; an exact key has a
 * resolved source target the project itself selected.  The resolver remains
 * TypeScript's -- this function merely records that already-resolved fact for
 * the declaration-file transform.
 */
const pathMappedSourceSpecifiers = (options: ts.CompilerOptions, host: ts.ModuleResolutionHost): ReadonlySet<string> => {
  const paths = options.paths
  if (!paths) return new Set()
  // `pathsBasePath` is preserved by TypeScript's config parser but omitted
  // from its public CompilerOptions declaration.  It is still the authority
  // for relative `paths` targets when present.
  const pathsBasePath = (options as ts.CompilerOptions & { readonly pathsBasePath?: string }).pathsBasePath
  const base = pathsBasePath ?? options.baseUrl ?? host.getCurrentDirectory?.() ?? ts.sys.getCurrentDirectory()
  const containingFile = resolve(base, '__gea_explicit_paths__.ts')
  const result = new Set<string>()
  for (const specifier of Object.keys(paths)) {
    if (specifier.includes('*')) continue
    const resolved = ts.resolveModuleName(specifier, containingFile, options, host).resolvedModule
    if (resolved && !isDeclarationPath(resolved.resolvedFileName)) result.add(specifier)
  }
  return result
}

/**
 * A declaration file with its ambient `declare module '<spec>'` blocks removed,
 * for every `<spec>` the CALLER states resolves to a real source module.
 *
 * TypeScript resolves a non-relative specifier against ambient module
 * declarations BEFORE it resolves files, so a single
 * `declare module 'some-package' { ... }` anywhere in the program decides
 * what the CHECKER thinks that import is -- while the emitter compiles the
 * module the caller's own resolution named. Two authorities for one specifier,
 * and the checker's loses every fact the real module states.
 *
 * The shape: an application's shim `.d.ts` declares
 * `export class Text extends Node` for a build where the npm package ships no
 * types, while the native module graph resolves the same specifier to a real
 * source module the program compiles. Two things go wrong at once, both
 * invisible: the ambient `Text` re-introduces a name the real module may
 * rename itself to avoid (gea maps the DOM `Text` onto `NodeHandle`, so the
 * objects are carried as DOM nodes), and the ambient class's `extends Node`
 * resolves -- from a `.d.ts`, whose own imports the caller states nothing
 * about -- to a separate type package, binding its classes as carrier-less
 * host protocols (`native-boundary:<Class>@1` rows at every member use).
 *
 * The caller's stated resolution wins, because it is the module the program
 * actually compiles and emits. The block is blanked rather than cut so every
 * other position in the file is unchanged: a declaration file holds unrelated
 * declarations (`declare module '*.woff'`), and shifting them would move
 * diagnostics and identities that have nothing to do with this.
 *
 * AMBIENT, never an AUGMENTATION. The hazard above is one a `declare module`
 * block can only pose from a GLOBAL declaration file: only there does the
 * block introduce a module identity of its own, ahead of file resolution, for
 * the checker to prefer. The same syntax inside a file that is itself a module
 * is an augmentation -- TypeScript requires the specifier to resolve to an
 * existing module and MERGES the block into it (it reports "Invalid module
 * name in augmentation" when it does not), so it cannot shadow anything and
 * there is nothing here to protect the program from. Blanking one deletes a
 * declaration the application made about the very module this compilation
 * resolved, and a path-mapped framework is exactly where an app states one:
 * an application's `env.d.ts` augments `@geastack/core` with a host shell's
 * own JSX tags, and with the block blanked every such custom tag in the app
 * was reported as not existing on `JSX.IntrinsicElements` -- an error about a
 * declaration this function had removed.
 */
/**
 * Whether a project declaration file augments a module (`declare module 'x'`
 * inside a file that is itself a module).
 *
 * TypeScript merges an augmentation that reaches its interface through a
 * re-export (`export * from './core/Object3D.js'` in the package entry) into a
 * clone of that interface, and a later augmentation made directly in the
 * defining module (a loader's own `declare module '../core/Object3D.js'`)
 * clones the ORIGINAL again and replaces the first merge: every field the
 * application declared through the entry disappears. Augmentations are merged
 * in file order, so a project's augmenting declaration files are rooted after
 * the program's own modules (whose augmentations are then already merged).
 */
const augmentsModule = (fileName: string): boolean => {
  const text = ts.sys.readFile(fileName)
  if (text === undefined || !/\bdeclare\s+module\s+['"]/.test(text)) return false
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false)
  return (
    ts.isExternalModule(file) &&
    file.statements.some((statement) => ts.isModuleDeclaration(statement) && ts.isStringLiteral(statement.name))
  )
}

const withoutShadowedAmbientModules = (
  file: ts.SourceFile,
  shadowed: ReadonlySet<string>,
  version: ts.ScriptTarget | ts.CreateSourceFileOptions
): ts.SourceFile => {
  if (shadowed.size === 0 || file.hasNoDefaultLib || ts.isExternalModule(file)) return file
  const spans: { readonly at: number; readonly end: number }[] = []
  for (const statement of file.statements) {
    if (!ts.isModuleDeclaration(statement) || !ts.isStringLiteral(statement.name)) continue
    if (!shadowed.has(statement.name.text)) continue
    spans.push({ at: statement.getStart(file), end: statement.getEnd() })
  }
  if (spans.length === 0) return file
  let text = file.text
  for (const span of [...spans].sort((a, b) => b.at - a.at)) {
    const blanked = text.slice(span.at, span.end).replace(/[^\n]/g, ' ')
    text = text.slice(0, span.at) + blanked + text.slice(span.end)
  }
  return ts.createSourceFile(file.fileName, text, version, true, scriptKindOf(file.fileName))
}

/** The text each file's source transforms last produced, with the inputs that produced it. */
type TransformOutputs = Map<
  string,
  {
    readonly input: string
    readonly declarationFileName: string | undefined
    readonly output: string
    readonly protocols: readonly SourceTransformProtocol[]
  }
>

/**
 * The host's `fileExists`/`directoryExists`, each answered from the filesystem
 * once per path for the life of this host.
 *
 * Module resolution asks the same paths over and over: every specifier walks
 * the importer's ancestors for `node_modules`, and the type-reference, module
 * and runtime-view resolvers each keep a separate cache, so one runtime test
 * made 5,900 filesystem calls of which 4,200 repeated an earlier one -- 11% of
 * a whole gate shard's CPU was `stat`. A host lives for one compile, and the
 * compile writes nothing a probe could observe (package sources are prepared
 * before it starts), so within it the answer cannot change. Nothing outlives
 * the host: a later compile asks the filesystem again.
 */
const memoizeExistenceProbes = (host: ts.CompilerHost, probe?: ResolutionProbe): void => {
  if (probe) {
    // The resolver can read a package manifest without testing it first.
    const readFile = host.readFile.bind(host)
    host.readFile = (name) => {
      const text = readFile(name)
      probe('file', name, text !== undefined)
      return text
    }
  }
  const fileExists = host.fileExists.bind(host)
  const files = new Map<string, boolean>()
  host.fileExists = (fileName) => {
    let exists = files.get(fileName)
    if (exists === undefined) {
      exists = fileExists(fileName)
      files.set(fileName, exists)
      probe?.('file', fileName, exists)
    }
    return exists
  }
  const directoryExists = host.directoryExists?.bind(host)
  if (directoryExists === undefined) return
  const directories = new Map<string, boolean>()
  host.directoryExists = (directoryName) => {
    let exists = directories.get(directoryName)
    if (exists === undefined) {
      exists = directoryExists(directoryName)
      directories.set(directoryName, exists)
      probe?.('directory', directoryName, exists)
    }
    return exists
  }
}

const transformingHost = (
  input: ProgramInput,
  options: ts.CompilerOptions,
  resolutionDiagnostics: { readonly literal: ts.StringLiteralLike; readonly diagnostic: ts.Diagnostic }[],
  preparedSourceText: ReadonlyMap<string, string>,
  timing: FrontendTiming,
  requiredJsonFiles: ReadonlySet<string> = new Set<string>(),
  transformed: TransformOutputs = new Map()
): ts.CompilerHost => {
  const transforms = input.sourceTransforms ?? []
  const throwOnEmptyJson = !!input.throwOnEmptyJson && !!options.resolveJsonModule
  const overlay = input.sourceOverlay
  const host = ts.createCompilerHost(options, true)
  memoizeExistenceProbes(host, input.resolutionProbe)
  // Declaration files (`lib.*.d.ts`, `@types`) are parsed once per process; see `shared-declaration-files.ts`.
  const read = sharedDeclarationReader(host.getSourceFile.bind(host), options, host.getDefaultLibFileName(options))
  // An overlaid path must answer every question the filesystem would, not just
  // the one that reads it: module resolution asks `fileExists` first and never
  // reaches `getSourceFile` for a path it believes is absent, which is exactly
  // how a virtual module disappears from a program that imports it.
  if (overlay) {
    const exists = host.fileExists.bind(host)
    const readFile = host.readFile.bind(host)
    const directoryExists = host.directoryExists?.bind(host)
    const overlayDirectories = new Set<string>()
    for (const file of overlay.keys()) {
      for (let directory = dirname(file); !overlayDirectories.has(directory); directory = dirname(directory)) {
        overlayDirectories.add(directory)
        if (dirname(directory) === directory) break
      }
    }
    host.directoryExists = (directory) => overlayDirectories.has(resolve(directory)) || (directoryExists?.(directory) ?? false)
    host.fileExists = (fileName) => overlay.has(resolve(fileName)) || exists(fileName)
    host.readFile = (fileName) => overlay.get(resolve(fileName)) ?? readFile(fileName)
  }
  const stated = input.moduleResolution
  const shadowedSpecifiers = new Set([
    ...(stated ? statedSourceSpecifiers(stated) : new Set<string>()),
    ...pathMappedSourceSpecifiers(options, host)
  ])
  const resolver = createModuleResolver(host, options, input.declarationModules, input.packageSources)
  // A host that resolves module literals itself gets no resolution cache from
  // `ts.createProgram`, and so no package.json cache either: every source file
  // re-read and re-parsed its package scope's manifest to decide its module
  // format (one test read `@types/node/package.json` 71 times). The program
  // only consults this cache's package.json table -- resolution stays ours --
  // and it lives as long as the host, one compile.
  const programCache = ts.createModuleResolutionCache(host.getCurrentDirectory(), (file) => host.getCanonicalFileName(file), options)
  host.getModuleResolutionCache = () => programCache
  const declarations = new Map<string, string>()
  host.resolveModuleNameLiterals = (literals, containingFile, _redirected, compilerOptions, containingSource) => {
    const importer = resolve(containingFile)
    const answers = stated?.get(importer)
    const requireAnswers = input.requireModuleResolution?.get(importer)
    // TypeScript keeps ONE resolution per (specifier, mode) in a file and the
    // last literal's answer wins, so `import { Client } from 'pkg'`
    // followed by `import type { Document } from 'pkg'` bound the VALUE
    // import to the declaration file too: every class it named became a
    // carrier-less host protocol (`native-boundary:Client@1`). A specifier
    // is type-only in a file only when every one of its literals there is.
    const modeOf = (literal: ts.StringLiteralLike): ts.ResolutionMode =>
      ts.getModeForUsageLocation(containingSource, literal, compilerOptions)
    const valueUses = new Set(
      literals.filter((literal) => !typeOnlyModuleUse(literal)).map((literal) => `${modeOf(literal)}\0${literal.text}`)
    )
    return literals.map((literal) => {
      const mode = modeOf(literal)
      const parent = literal.parent
      const isRequire =
        ts.isExternalModuleReference(parent) ||
        (ts.isCallExpression(parent) && ts.isIdentifier(parent.expression) && parent.expression.text === 'require')
      const target = (isRequire ? requireAnswers?.get(literal.text) : undefined) ?? answers?.get(literal.text)
      const result = resolver.resolve(literal.text, containingFile, mode, target)
      const typeOnly = typeOnlyModuleUse(literal) && !valueUses.has(`${mode}\0${literal.text}`)
      if (typeOnly && result.declaration && target === undefined) return { resolvedModule: result.declaration }
      let implementation = result.implementation
      if (implementation && target === undefined) {
        const source = mappedTypeScriptSource(implementation.resolvedFileName, host)
        if (source) implementation = { ...implementation, resolvedFileName: source, extension: moduleExtension(source) }
      }
      if (implementation && result.declaration && !isDeclarationPath(implementation.resolvedFileName)) {
        declarations.set(resolve(implementation.resolvedFileName), result.declaration.resolvedFileName)
      }
      if (!implementation && result.declaration && !result.native && !isDeclarationPath(containingFile) && !typeOnly) {
        resolutionDiagnostics.push({
          literal,
          diagnostic: {
            category: ts.DiagnosticCategory.Error,
            code: 95001,
            file: containingSource,
            start: literal.getStart(containingSource),
            length: literal.getWidth(containingSource),
            messageText: `Module '${literal.text}' has declarations but no resolvable implementation or registered native binding.`
          }
        })
      }
      return { resolvedModule: implementation ?? result.declaration }
    })
  }
  host.getSourceFile = (fileName, languageVersionOrOptions, onError, shouldCreateNewSourceFile) => {
    const prepared = preparedSourceText.get(resolve(fileName))
    if (prepared !== undefined) return ts.createSourceFile(fileName, prepared, languageVersionOrOptions, true, scriptKindOf(fileName))
    const overlaid = overlay?.get(resolve(fileName))
    const file =
      overlaid === undefined
        ? read(fileName, languageVersionOrOptions, onError, shouldCreateNewSourceFile)
        : ts.createSourceFile(fileName, overlaid, languageVersionOrOptions, true, scriptKindOf(fileName))
    if (!file) return file
    if (file.isDeclarationFile) return withoutShadowedAmbientModules(file, shadowedSpecifiers, languageVersionOrOptions)
    const original = jsonModuleAsTypeScript(fileName, file.text, requiredJsonFiles, throwOnEmptyJson) ?? file.text
    const declarationFileName = declarations.get(resolve(fileName))
    let text = original
    // The transforms are a pure function of (file, text, declaration): every
    // program the preparation loop rebuilds re-reads the same unchanged files,
    // and re-running 17 transforms over 1650 of them is 1.5 s a program. Only
    // the TEXT is reused -- each program parses its own SourceFile below.
    const remembered = transformed.get(fileName)
    if (remembered && remembered.input === original && remembered.declarationFileName === declarationFileName) text = remembered.output
    else {
      const protocols: SourceTransformProtocol[] = []
      for (const [index, transform] of transforms.entries()) {
        const output = timing.measure(`transform:${index}:${transform.name}`, () =>
          transform({
            fileName,
            text,
            ...(index === 0 && file.text === text ? { sourceFile: file } : {}),
            ...(declarationFileName ? { declarationFileName } : {})
          })
        )
        if (typeof output === 'string') text = output
        else if (output !== null) {
          if (output.protocolVersion !== 1) throw new Error('source transform returned an unsupported intrinsic protocol version')
          if (input.acceptSourceTransform?.(file, output.protocols) === false) continue
          text = output.text
          protocols.push(...output.protocols)
        }
      }
      transformed.set(fileName, { input: original, declarationFileName, output: text, protocols })
    }
    const transformedFile =
      text === file.text ? file : ts.createSourceFile(fileName, text, languageVersionOrOptions, true, scriptKindOf(fileName))
    // Asked of the TRANSFORMED file, not the one on disk: a plugin (or the
    // `.json` rewrite above) can add the import or export that already makes
    // the file a module, and can equally introduce the top-level `await` that
    // asks for one. Either way the question is about the text this program
    // actually compiles.
    const marked = moduleMarkerForTopLevelAwait(transformedFile) ?? moduleGoalForAmbiguousEntry(transformedFile, input)
    if (marked === null) return transformedFile
    return ts.createSourceFile(fileName, marked, languageVersionOrOptions, true, scriptKindOf(fileName))
  }
  return host
}

interface ConfiguredProgram {
  readonly program: ts.Program
  readonly runtimeModuleTargetOf: CompiledProgram['runtimeModuleTargetOf']
  readonly absentRequirePackageOf: CompiledProgram['absentRequirePackageOf']
  readonly commonJsTargetPaths: readonly string[]
}

/**
 * A literal CommonJS require is a runtime module edge even though TypeScript
 * does not treat its string argument as a module-specifier node.  Admit only
 * calls whose resolved callee is an EXACT declaration the installed host owns;
 * a local function, caller ambient, or a merged declaration coincidentally
 * called `require` remains ordinary source and cannot pull a second module
 * graph into this program.
 */
/** The package a bare specifier names (`'@scope/name/sub'` -> `'@scope/name'`), or null for anything that is not one. */
const packageNameOf = (specifier: string): string | null => {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('#') || specifier.includes(':')) return null
  const segments = specifier.split('/')
  const packageName = specifier.startsWith('@') ? (segments.length >= 2 ? `${segments[0]}/${segments[1]}` : '') : (segments[0] ?? '')
  return packageName === '' || packageName.startsWith('@/') || packageName.endsWith('/') ? null : packageName
}

const staticCommonJsTargetsOf = (
  program: ts.Program,
  globals: ReadonlyMap<string, CommonJsWrapperDeclaration>,
  targetOf: CompiledProgram['runtimeModuleTargetOf'],
  requireCensus: CommonJsRequireCensus | null = null,
  runtimeRoots?: readonly ts.SourceFile[]
): readonly string[] => {
  if (globals.size === 0) return []
  const checker = program.getTypeChecker()
  requireCensus ??= createCommonJsRequireCensus(checker, program.getSourceFiles(), globals)
  const targets = new Set<string>()
  const runtimeFiles = runtimeRoots ? new Set(runtimeRoots) : null
  const include = (literal: ts.StringLiteralLike, sourceFile: ts.SourceFile, mode: 'import' | 'require'): void => {
    const target = targetOf(literal.text, sourceFile.fileName, mode)
    if (target === null) return
    if (mode === 'require') targets.add(target)
    if (runtimeFiles !== null) {
      const source = program.getSourceFile(target)
      if (source && !source.isDeclarationFile) runtimeFiles.add(source)
    }
  }
  const verbatim = program.getCompilerOptions().verbatimModuleSyntax
  const visit = (node: ts.Node, sourceFile: ts.SourceFile): void => {
    const argument = ts.isCallExpression(node) && node.arguments.length === 1 ? node.arguments[0] : undefined
    if (ts.isCallExpression(node) && argument && ts.isStringLiteralLike(argument) && requireCensus.statusOf(node.expression) === 'static') {
      include(argument, sourceFile, 'require')
    } else if (runtimeFiles !== null) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        const literal = node.moduleSpecifier
        if (literal && ts.isStringLiteralLike(literal) && !typeOnlyModuleUse(literal, checker, verbatim))
          include(literal, sourceFile, 'import')
      } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
        const literal = node.moduleReference.expression
        if (ts.isStringLiteralLike(literal) && !typeOnlyModuleUse(literal, checker, verbatim)) include(literal, sourceFile, 'require')
      } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const literal = node.arguments[0]
        if (literal && ts.isStringLiteralLike(literal)) include(literal, sourceFile, 'import')
      }
    }
    ts.forEachChild(node, (child) => visit(child, sourceFile))
  }
  for (const sourceFile of runtimeFiles ?? program.getSourceFiles()) if (!sourceFile.isDeclarationFile) visit(sourceFile, sourceFile)
  return [...targets]
}

/**
 * `getBuiltinModule` is a native, dynamic lookup, not a source import.  A
 * literal call is nevertheless enough evidence to retain the host's stated
 * implementation source and register its ModuleRecord before the call runs.
 * The method binding, loader spelling map, and source map are all host data;
 * this program layer does not recognize a Process spelling on its own.
 */
const staticBuiltinModuleTargetsOf = (
  program: ts.Program,
  bindings: HostMethodBindingTable,
  names: ReadonlyMap<string, string>,
  sources: ReadonlyMap<string, string>
): readonly string[] => {
  if (bindings.size === 0 || names.size === 0 || sources.size === 0) return []
  const checker = program.getTypeChecker()
  const targets = new Set<string>()
  const visit = (node: ts.Node): void => {
    const argument = ts.isCallExpression(node) && node.arguments.length === 1 ? node.arguments[0] : undefined
    if (
      ts.isCallExpression(node) &&
      argument &&
      ts.isStringLiteralLike(argument) &&
      (ts.isPropertyAccessExpression(node.expression) || ts.isElementAccessExpression(node.expression))
    ) {
      const method = resolveHostMethod(checker, bindings, node.expression)
      const name = method?.builtinModuleLookup ? names.get(argument.text) : undefined
      const source = name === undefined ? undefined : sources.get(name)
      if (source !== undefined) targets.add(resolve(source))
    }
    ts.forEachChild(node, visit)
  }
  for (const sourceFile of program.getSourceFiles()) if (!sourceFile.isDeclarationFile) visit(sourceFile)
  return [...targets]
}

const configuredProgram = (
  input: ProgramInput,
  resolutionDiagnostics: { readonly literal: ts.StringLiteralLike; readonly diagnostic: ts.Diagnostic }[],
  preparedSourceText: ReadonlyMap<string, string>,
  timing: FrontendTiming,
  transformed: TransformOutputs
): ConfiguredProgram => {
  const typesOnlyPackageOf = (specifier: string): boolean => {
    if (!input.typesOnlyPackages || isBuiltin(specifier)) return false
    const packageName = packageNameOf(specifier)
    return packageName !== null && input.typesOnlyPackages.has(packageName)
  }
  const runtimeModuleTargetOf = (host: ts.CompilerHost, options: ts.CompilerOptions): CompiledProgram['runtimeModuleTargetOf'] => {
    const resolver = createModuleResolver(host, options, input.declarationModules, input.packageSources)
    return (specifier, containingFile, mode) => {
      const importer = resolve(containingFile)
      const statedTarget =
        (mode === 'require' ? input.requireModuleResolution?.get(importer)?.get(specifier) : undefined) ??
        input.moduleResolution?.get(importer)?.get(specifier)
      if (mode === 'require' && statedTarget === undefined && typesOnlyPackageOf(specifier)) return null
      const result = resolver.resolve(specifier, containingFile, mode === 'require' ? ts.ModuleKind.CommonJS : undefined, statedTarget)
      let implementation = result.implementation
      if (implementation && !statedTarget) {
        const source = mappedTypeScriptSource(implementation.resolvedFileName, host)
        if (source) implementation = { ...implementation, resolvedFileName: source, extension: moduleExtension(source) }
      }
      return implementation ? resolve(implementation.resolvedFileName) : null
    }
  }
  /**
   * A bare package specifier (`'socks'`, `'@scope/name/sub'`) for which no
   * directory of that package's name exists in ANY `node_modules` Node's
   * CommonJS resolution walks from the requiring file, and which nothing in
   * this build (a caller-stated graph, `paths`, a host module, a compiled
   * package source) resolves either. Node answers such a `require` with a
   * catchable `MODULE_NOT_FOUND` error, and a compiled binary contains exactly
   * the modules its build found, so throwing that same error is the faithful
   * lowering -- optional dependencies (`try { require('x') } catch {}`) rely
   * on it. Everything else stays unanswered here, because Node would NOT
   * throw `MODULE_NOT_FOUND` for it: a builtin, a relative or absolute path
   * (a `.json` or `.node` file the resolver does not model still loads), a
   * `#import` or URL, and above all an INSTALLED package the resolver could
   * not map to an implementation (an ESM-only package, a blocked subpath) --
   * Node loads or rejects those for other reasons, so they stay a refusal.
   * A package the caller installed for its types only (`typesOnlyPackages`)
   * is absent however it is installed: the deployed install lacks it.
   */
  const absentRequirePackageOf = (
    host: ts.CompilerHost,
    targetOf: CompiledProgram['runtimeModuleTargetOf']
  ): CompiledProgram['absentRequirePackageOf'] => {
    const directoryExists = host.directoryExists?.bind(host) ?? ts.sys.directoryExists
    return (specifier, containingFile) => {
      if (isBuiltin(specifier)) return false
      const packageName = packageNameOf(specifier)
      if (packageName === null) return false
      const importer = resolve(containingFile)
      if (input.requireModuleResolution?.get(importer)?.has(specifier) || input.moduleResolution?.get(importer)?.has(specifier))
        return false
      if (input.typesOnlyPackages?.has(packageName)) return true
      if (targetOf(specifier, containingFile, 'require') !== null) return false
      for (let directory = dirname(resolve(containingFile)); ; directory = dirname(directory)) {
        if (basename(directory) !== 'node_modules' && directoryExists(join(directory, 'node_modules', packageName))) return false
        if (dirname(directory) === directory) return true
      }
    }
  }
  const projectFileName = input.projectFileName
  // The `.json` files a static require reaches, filled by `buildProgram` as it
  // discovers them and read by the host when it spells each one.
  const requiredJsonFiles = new Set<string>()
  const buildProgram = (rootNames: readonly string[], options: ts.CompilerOptions, host: ts.CompilerHost): ConfiguredProgram => {
    const targetOf = runtimeModuleTargetOf(host, options)
    const roots = new Set(rootNames)
    const commonJsTargetPaths = new Set<string>()
    const builtinTargetPaths = new Set<string>()
    let program = timing.measure('create-program', () => ts.createProgram({ rootNames: [...roots], options, host }))
    const globals = input.commonJsGlobals ?? new Map<string, CommonJsWrapperDeclaration>()
    for (;;) {
      // A program this iteration is about to replace is never read again, so
      // the full census (0.7-1 s, and a checker warm-up only the kept program
      // needs) is spent only when no rebuild follows from the static requires.
      const leanCensus = createCommonJsRequireTargetCensus(program.getTypeChecker(), program.getSourceFiles(), globals)
      const leanTargets = leanCensus ? staticCommonJsTargetsOf(program, globals, targetOf, leanCensus) : null
      const rebuildFollows = (found: readonly string[]): boolean =>
        found.some((target) => !roots.has(target) && program.getSourceFile(target) === undefined) ||
        found.some((target) => target.endsWith('.json') && !requiredJsonFiles.has(target) && program.getSourceFile(target) !== undefined)
      const builtinTargets = staticBuiltinModuleTargetsOf(
        program,
        input.hostMethodBindings ?? new Map<string, ReadonlyMap<string, HostMethodBinding>>(),
        input.commonJsBuiltinModules ?? new Map<string, string>(),
        input.commonJsBuiltinModuleSources ?? new Map<string, string>()
      )
      for (const target of builtinTargets) builtinTargetPaths.add(target)
      const targets = [
        ...(leanTargets !== null && rebuildFollows(leanTargets) ? leanTargets : staticCommonJsTargetsOf(program, globals, targetOf)),
        ...builtinTargets
      ]
      for (const target of targets) commonJsTargetPaths.add(target)
      // A JSON target already parsed in its ES spelling (an `import` reached it
      // first) is re-read in its CommonJS one: the host decides the spelling
      // per file, so the next program must be built rather than reused.
      const respelled = targets.filter((target) => target.endsWith('.json') && !requiredJsonFiles.has(target))
      for (const target of respelled) requiredJsonFiles.add(target)
      const added = targets.filter((target) => !roots.has(target) && program.getSourceFile(target) === undefined)
      if (added.length === 0 && respelled.some((target) => program.getSourceFile(target) !== undefined)) {
        program = timing.measure('rebuild-program', () => ts.createProgram({ rootNames: [...roots], options, host }))
        continue
      }
      if (added.length === 0) break
      for (const target of added) {
        roots.add(target)
      }
      program = timing.measure('rebuild-program', () => ts.createProgram({ rootNames: [...roots], options, host }))
    }
    const runtimeEntries = input.statedModuleSet && !input.dynamicFallback ? entryFilesOf(program, input.rootFileNames) : []
    // Keep the entire checker's dependency graph, but only treat a require as
    // a runtime root if its importer can evaluate in the stated program.
    const runtimeTargets = runtimeEntries.length
      ? new Set([
          ...staticCommonJsTargetsOf(program, globals, targetOf, null, [
            ...runtimeEntries,
            ...entryFilesOf(program, [...builtinTargetPaths])
          ]),
          ...builtinTargetPaths
        ])
      : commonJsTargetPaths
    return {
      program,
      runtimeModuleTargetOf: targetOf,
      absentRequirePackageOf: absentRequirePackageOf(host, targetOf),
      commonJsTargetPaths: [...runtimeTargets]
    }
  }
  if (!projectFileName) {
    const options: ts.CompilerOptions = { ...input.options, ...(input.dynamicFallback ? { noImplicitAny: false, checkJs: false } : {}) }
    const host = transformingHost(input, options, resolutionDiagnostics, preparedSourceText, timing, requiredJsonFiles, transformed)
    const rootNames = [
      ...new Set([
        ...input.rootFileNames,
        ...(input.commonJsGlobals ? [...input.commonJsGlobals.values()].map((entry) => entry.declarationFileName) : [])
      ])
    ]
    // `host` is omitted rather than passed as `undefined`: under
    // `exactOptionalPropertyTypes` the two are different, and the option is
    // "the caller supplies a host" -- not "the caller supplies no host".
    return buildProgram(rootNames, options, host ?? ts.createCompilerHost(options, true))
  }

  const read = ts.readConfigFile(projectFileName, ts.sys.readFile)
  if (read.error) {
    throw new Error(`project file ${projectFileName} could not be read: ${ts.flattenDiagnosticMessageText(read.error.messageText, ' ')}`)
  }
  // The base directory must be absolute. `parseJsonConfigFileContent` resolves
  // `include` globs against it by asking the filesystem, and a relative base
  // silently matches nothing -- which reads as a project that declares no files
  // rather than as an error, so every ambient declaration disappears and every
  // wildcard import in the program becomes an unresolved specifier.
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, resolve(dirname(projectFileName)))
  // The roots the caller named are added to the project's own file set rather
  // than replacing it: a caller compiling one file of a project still needs the
  // project's ambient declarations, and the project still needs to be told which
  // file the caller cares about in case `include` does not cover it.
  // Declarations only when the caller stated the module set: see
  // `ProgramInput.statedModuleSet` for why a staged project's wildcard
  // `include` is not this application's module list.
  const projectFiles = input.statedModuleSet ? parsed.fileNames.filter(isDeclarationPath) : parsed.fileNames
  // Augmenting declaration files last: see `augmentsModule`.
  const augmenting = new Set(projectFiles.filter((name) => isDeclarationPath(name) && augmentsModule(name)))
  const rootNames = [
    ...new Set([
      ...projectFiles.filter((name) => !augmenting.has(name)),
      ...input.rootFileNames,
      ...augmenting,
      ...(input.commonJsGlobals ? [...input.commonJsGlobals.values()].map((entry) => entry.declarationFileName) : [])
    ])
  ]
  const options: ts.CompilerOptions = {
    ...parsed.options,
    ...javaScriptAdmission(input.options),
    // A project's explicit choice controls reporting for JavaScript. The
    // module graph still needs allowJs and depth to read the source itself.
    ...(parsed.options.checkJs === undefined ? {} : { checkJs: parsed.options.checkJs }),
    ...fixedOptions,
    ...(input.dynamicFallback ? { noImplicitAny: false, checkJs: false } : {})
  }
  const host = transformingHost(input, options, resolutionDiagnostics, preparedSourceText, timing, requiredJsonFiles, transformed)
  return buildProgram(rootNames, options, host ?? ts.createCompilerHost(options, true))
}

/**
 * The caller's root file names, resolved to this program's own source files.
 *
 * `getSourceFile` is asked before `resolve` so a caller that already handed in
 * an absolute path is answered without touching the filesystem; the second
 * attempt is what makes a relative root work. A name that resolves to nothing
 * contributes nothing rather than throwing -- the program still contains every
 * file the project declared, and the honest consequence of an unresolvable
 * root is that this compilation has no entry point to prune from.
 */
const entryFilesOf = (program: ts.Program, rootFileNames: readonly string[]): readonly ts.SourceFile[] => {
  const found: ts.SourceFile[] = []
  for (const name of rootFileNames) {
    const file = program.getSourceFile(name) ?? program.getSourceFile(resolve(name))
    if (file && !file.isDeclarationFile) found.push(file)
  }
  return found
}

export const createProgram = (input: ProgramInput): CompiledProgram => {
  const timing = createFrontendTiming('program')
  const resolutionDiagnostics: { readonly literal: ts.StringLiteralLike; readonly diagnostic: ts.Diagnostic }[] = []
  const transformOutputs: TransformOutputs = new Map()
  let configured = configuredProgram(input, resolutionDiagnostics, new Map<string, string>(), timing, transformOutputs)
  const preparation = timing.measure('diagnostic-source-preparation', () =>
    diagnosticSourcePreparation(configured.program, input.packageSources ?? [])
  )
  // A bare `var require` in a CommonJS module redeclares the wrapper's own
  // parameter; blanked here so the checker types the name from the host's
  // declaration instead of from an uninitialized local (`commonjs-wrapper.ts`).
  const redeclarations = withoutBareWrapperRedeclarations(
    configured.program,
    new Set(input.commonJsGlobals?.keys() ?? []),
    preparation.sourceText
  )
  // A module-local `declare const TextEncoder: ...` restates a global the
  // program already declares; blanked for the same reason, so the name is typed
  // and bound as that global (`withoutModuleAmbientGlobalRedeclarations`).
  const ambientRestatements = timing.measure('module-ambient-global-restatements', () =>
    withoutModuleAmbientGlobalRedeclarations(configured.program, new Map([...preparation.sourceText, ...redeclarations]))
  )
  let prepared = new Map<string, string>()
  if (preparation.audit.length > 0 || redeclarations.size > 0 || ambientRestatements.size > 0) {
    resolutionDiagnostics.length = 0
    prepared = new Map([...preparation.sourceText, ...redeclarations, ...ambientRestatements])
    configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
  }
  const externalLua = input.luaExternalModules?.size ? luaExternalImports(configured.program, input.luaExternalModules) : undefined
  if (externalLua?.sources.size) {
    resolutionDiagnostics.length = 0
    for (const [file, text] of externalLua.sources) prepared.set(resolve(file), text)
    configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
  }
  // JSON source files were prepared as default exports above. Only remap
  // namespace bindings that the checker actually resolved to one of them.
  if (input.jsonNamespaceAsDefault && configured.program.getCompilerOptions().resolveJsonModule) {
    const checker = configured.program.getTypeChecker()
    let changed = false
    for (const file of configured.program.getSourceFiles()) {
      if (file.isDeclarationFile) continue
      let text = file.text
      for (const statement of [...file.statements].reverse()) {
        if (!ts.isImportDeclaration(statement)) continue
        const clause = statement.importClause
        const binding = clause?.namedBindings
        if (!binding || !ts.isNamespaceImport(binding) || clause?.isTypeOnly || clause?.name) continue
        const target = checker.getSymbolAtLocation(statement.moduleSpecifier)?.valueDeclaration
        if (
          !target ||
          !ts.isSourceFile(target) ||
          !target.fileName.endsWith('.json') ||
          !target.statements.some((s) => ts.isExportAssignment(s) && !s.isExportEquals)
        )
          continue
        text = text.slice(0, binding.getStart(file)) + text.slice(binding.name.getStart(file))
      }
      if (text !== file.text) {
        changed = true
        prepared.set(resolve(file.fileName), text)
      }
    }
    if (changed) {
      resolutionDiagnostics.length = 0
      configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
    }
  }
  if (input.immediateImports) {
    const imports = closedDynamicImports(configured.program)
    if (imports.size) {
      resolutionDiagnostics.length = 0
      prepared = new Map([...prepared, ...imports])
      configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
    }
  }
  const namespaces = closedNamespaceValues(configured, input.closedScriptScope === true, input.mergeScriptEnums)
  if (namespaces.size) {
    resolutionDiagnostics.length = 0
    prepared = new Map([...prepared, ...namespaces])
    configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
  }
  const classicJsx = prepareClassicJsx(configured.program)
  if (classicJsx.size) {
    resolutionDiagnostics.length = 0
    prepared = new Map([...prepared, ...classicJsx])
    configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
  }
  const descriptorProtocols: readonly SourceTransformProtocol[] = [
    { intrinsic: 'Object', member: 'getOwnPropertyDescriptor' },
    { intrinsic: 'Object', member: 'defineProperty' }
  ]
  const descriptorFiles = new Set<string>()
  const decorators = prepareStandardDecorators(
    configured.program,
    (file) => {
      if (input.acceptSourceTransform?.(file, descriptorProtocols) === false) return false
      descriptorFiles.add(file.fileName)
      return true
    },
    input.luaDecoratorClassNames,
    input.preserveLuaDecoratorContext
  )
  if (decorators.size > 0) {
    resolutionDiagnostics.length = 0
    prepared = new Map([...prepared, ...decorators])
    configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
  }
  const restReads = taggedRestReads(configured.program)
  if (restReads.size) {
    resolutionDiagnostics.length = 0
    prepared = new Map([...prepared, ...restReads])
    configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
  }
  const yields = delegatedYields(configured.program)
  if (yields.size) {
    resolutionDiagnostics.length = 0
    prepared = new Map([...prepared, ...yields])
    configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
  }
  const resources = explicitResources(configured.program)
  if (resources.prepared.size) {
    resolutionDiagnostics.length = 0
    prepared = new Map([...prepared, ...resources.prepared])
    configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
  }
  if (input.luaSetmetatable) {
    const methods = privateMetatableMethods(configured.program, input.luaExtensions !== 'private-tables')
    if (methods.size) {
      resolutionDiagnostics.length = 0
      prepared = new Map([...prepared, ...methods])
      configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
    }
  }
  if (input.nativeInstanceHooks) {
    const hooks = localInstanceHooks(configured.program)
    if (hooks.size) {
      resolutionDiagnostics.length = 0
      prepared = new Map([...prepared, ...hooks])
      configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
    }
  }
  const nativeLuaDiagnostics: ts.Diagnostic[] = []
  const nativeLuaProtocols = new Map<string, readonly SourceTransformProtocol[]>()
  if (input.luaExtensions) {
    const operators = prepareNativeLuaOperators(
      configured.program,
      input.luaExtensions,
      nativeLuaDiagnostics,
      (file, protocols) => {
        if (!protocols.length) return true
        if (input.acceptSourceTransform?.(file, protocols) === false) return false
        nativeLuaProtocols.set(file.fileName, protocols)
        return true
      },
      input.luaModuleArguments
    )
    if (operators.size > 0) {
      resolutionDiagnostics.length = 0
      prepared = new Map([...prepared, ...operators])
      configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
    }
  }
  // Asked of the program the preparations above produced, so each rewritten
  // text already carries theirs (`unchecked-guard-argument-copies.ts`).
  const guardCopies = timing.measure('unchecked-guard-argument-copies', () =>
    uncheckedGuardArgumentCopies(configured.program, configured.program.getTypeChecker())
  )
  if (guardCopies.sourceText.size > 0) {
    resolutionDiagnostics.length = 0
    prepared = new Map([...prepared, ...guardCopies.sourceText])
    configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
  }
  // A declaration a write the checker does not check stores a value outside
  // of is restated to admit it (`unchecked-write-member-declarations.ts`). Asked last, of the text every
  // preparation above already produced, so its rewrite carries theirs.
  const uncheckedWriteMembers = timing.measure('unchecked-write-member-declarations', () =>
    uncheckedWriteMemberDeclarations(configured.program, configured.program.getTypeChecker())
  )
  if (uncheckedWriteMembers.size > 0) {
    resolutionDiagnostics.length = 0
    prepared = new Map([...prepared, ...uncheckedWriteMembers])
    configured = configuredProgram(input, resolutionDiagnostics, prepared, timing, transformOutputs)
  }
  // A private static predicate over `unknown` is restated over what its callers
  // pass (`known-caller-predicate-parameters.ts`). Asked of the final text.
  const predicateParameters = timing.measure('known-caller-predicate-parameters', () =>
    knownCallerPredicateParameters(configured.program, configured.program.getTypeChecker())
  )
  if (predicateParameters.size > 0) {
    resolutionDiagnostics.length = 0
    configured = configuredProgram(
      input,
      resolutionDiagnostics,
      new Map<string, string>([...prepared, ...predicateParameters]),
      timing,
      transformOutputs
    )
  }
  const fixed = prepareFixedPoint(configured.program)
  if (fixed.size) {
    resolutionDiagnostics.length = 0
    configured = configuredProgram(
      input,
      resolutionDiagnostics,
      new Map([...prepared, ...predicateParameters, ...fixed]),
      timing,
      transformOutputs
    )
  }
  const program = configured.program
  const checker = withStableTypeQueries(program.getTypeChecker(), program)
  const sourceFiles = program.getSourceFiles().filter((file) => !file.isDeclarationFile)
  const decoratorsLeft = remainingDecorators(sourceFiles)
  // Lua reports unsupported syntax through module certification. A target
  // with no syntax reporter still needs a blocking frontend diagnostic.
  if (input.onUnsupportedDecorator) decoratorsLeft.forEach(input.onUnsupportedDecorator)
  const diagnostics = [
    ...resources.diagnostics,
    ...nativeLuaDiagnostics,
    ...(input.onUnsupportedDecorator ? [] : decoratorsLeft).map((d): ts.Diagnostic => ({
      file: d.getSourceFile(),
      start: d.getStart(),
      length: d.getWidth(),
      code: unsupportedDecoratorCode,
      category: ts.DiagnosticCategory.Error,
      messageText: 'unsupported decorator'
    })),
    ...timing.measure('syntactic-diagnostics', () => program.getSyntacticDiagnostics()),
    ...timing
      .measure('semantic-diagnostics', () => program.getSemanticDiagnostics())
      .filter((diagnostic) => !isUncheckedGuardCopyArtifact(diagnostic, guardCopies.originalNames)),
    ...resolutionDiagnostics
      .filter(({ literal }) => !typeOnlyModuleUse(literal, checker, program.getCompilerOptions().verbatimModuleSyntax))
      .map(({ diagnostic }) => diagnostic)
  ]
  timing.report()
  const sourceTransformProtocols = new Map(
    sourceFiles.flatMap((file) => {
      const previous = transformOutputs.get(file.fileName)?.protocols
      const nativeLua = nativeLuaProtocols.get(file.fileName)
      const original = nativeLua ? [...(previous ?? []), ...nativeLua] : previous
      const protocols =
        descriptorFiles.has(file.fileName) && decorators.has(resolve(file.fileName))
          ? [...(original ?? []), ...descriptorProtocols]
          : original
      return protocols?.length ? [[file, protocols] as const] : []
    })
  )
  for (const [file, protocols] of sourceTransformProtocols) for (const protocol of protocols) linkTransformedCapture(file, protocol)
  // Read above for the last time. Every file's original and transformed text
  // was otherwise held to the end of the compile by this scope, which the
  // program's own lookups below keep alive; a host asked for a file again
  // runs its transforms again.
  transformOutputs.clear()
  const exportModules = new Map<string, SourceTransformModule>()
  const exportModuleOf = (fileName: string): SourceTransformModule | null => {
    const file = program.getSourceFile(fileName)
    if (!file) return null
    const previous = exportModules.get(file.fileName)
    if (previous) return previous
    const selected: SourceTransformModule = Object.freeze({
      fileName: file.fileName,
      text: file.text,
      declarationFileName: undefined,
      packageManifest: null,
      resolveSource: (specifier: string) => {
        const target = configured.runtimeModuleTargetOf(specifier, file.fileName, 'import')
        return target ? exportModuleOf(target) : null
      }
    })
    exportModules.set(file.fileName, selected)
    return selected
  }
  return {
    program,
    checker,
    runtimeModuleTargetOf: configured.runtimeModuleTargetOf,
    absentRequirePackageOf: configured.absentRequirePackageOf,
    sourceFileOf: (fileName) => program.getSourceFile(fileName) ?? null,
    runtimeExportOf: (fileName, name) => {
      const module = exportModuleOf(fileName)
      if (!module) return { kind: 'refused' }
      const status = sourceTransformExportStatus(module, name)
      if (status !== 'binding') return { kind: status }
      const binding = resolveSourceTransformExport(module, name)
      const file = binding ? program.getSourceFile(binding.module.fileName) : undefined
      if (!binding || !file) return { kind: 'refused' }
      // The barrel's checker export may denote a type-only shadow of the
      // actual runtime star export. Resolve only the resolver's terminal local
      // declaration, never the barrel alias or a same-spelled global symbol.
      const symbols = new Set<ts.Symbol>()
      for (const statement of file.statements) {
        if (
          (ts.isClassDeclaration(statement) ||
            ts.isFunctionDeclaration(statement) ||
            ts.isEnumDeclaration(statement) ||
            (ts.isModuleDeclaration(statement) &&
              ts.isIdentifier(statement.name) &&
              !(ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Ambient))) &&
          statement.name?.text === binding.localName
        ) {
          const symbol = checker.getSymbolAtLocation(statement.name)
          if (symbol) symbols.add(symbol)
        }
        if (ts.isVariableStatement(statement))
          for (const declaration of statement.declarationList.declarations) {
            const name = bindingIdentifier(declaration.name, binding.localName)
            const symbol = name && checker.getSymbolAtLocation(name)
            if (symbol) symbols.add(symbol)
          }
      }
      const [symbol] = symbols
      return symbols.size === 1 && symbol ? { kind: 'binding', symbol } : { kind: 'refused' }
    },
    commonJsSourceFiles: configured.commonJsTargetPaths.flatMap((fileName) => {
      const sourceFile = program.getSourceFile(fileName)
      return sourceFile ? [sourceFile] : []
    }),
    sourceFiles,
    entryFiles: entryFilesOf(program, input.rootFileNames),
    sourcePreparations: preparation.audit,
    ...(externalLua ? { luaExternalLoaders: externalLua.loaders, luaExternalOrigins: externalLua.origins } : {}),
    sourceTransformProtocols,
    // A program that does not typecheck has no well-defined semantics to port.
    // Collecting these here means the compiler can refuse before normalizing,
    // rather than normalizing a program the checker never validated.
    diagnostics
  }
}
