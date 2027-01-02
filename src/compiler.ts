import type { LuaSyntaxDiagnostic } from './semantics/lua-syntax-diagnostics.js'
import type { LuaExtensionDiagnostic } from './semantics/normalize/lua-operators.js'
import type { LuaReceiverDiagnostic } from './semantics/lua-receiver-diagnostics.js'
import { languageSourceTransform } from './semantics/language-source-transform.js'
import { numericGlobalSlot } from './projection/numeric-global-slot.js'
import { numericUpdateSlot } from './targets/lua/math.js'
import { createLuaTargetManifest } from './targets/lua/manifest.js'
import { planLuaModule } from './targets/lua/module.js'
import type { LuaMapping } from './targets/lua/source-map.js'
import { createLuaConversions } from './targets/lua/conversions.js'
import { mergeNativeIterableProviders } from './plugins/native-iterable-providers.js'
import { programLiteralCellsOf } from './ir/literal-cells.js'
import { keepUnchangedBodies } from './ir/body-identity.js'
import type { NativeDebugInfo } from './targets/cpp/native-debug-source.js'
import { progress } from './semantics/frontend-timing.js'
import {
  declarationOfFunction,
  fileIdentityOf,
  isRegionId,
  nodeOfOperation,
  operationOfResult,
  withoutSpecialization
} from './identity/ids.js'
import { readFileSync } from 'fs'
import { join } from 'path'
import { writeHeapSnapshot } from 'v8'
import type { PackageSource } from './semantics/package-sources.js'
import type { ResolutionProbe } from './semantics/program.js'
import { projectAbis, type AbiProjectionBlocker } from './projection/abi.js'
import { publishConversionRecipes } from './ir/publish-conversion-recipes.js'
import { discardUnreadCallResults } from './ir/dead-values.js'
import { programConversionKey, publishProgramConversionRecipes, type ProgramConversionRecipe } from './ir/program-conversions.js'
import { publishDenseLoopPlan } from './ir/dense-loops.js'
import { plainFieldReadOf } from './ir/plain-field-read.js'
import { publishLogicalReceivers } from './ir/logical-receivers.js'
import { publishNativeHostMethodReads } from './ir/native-host-method-reads.js'
import { publishNativeCallablePrivateSlots } from './ir/native-callable-own-property.js'
import { publishNativeCallableDataSlots } from './ir/native-callable-data-slots.js'
import { publishNativeObjectDataSlots } from './ir/native-object-data-slots.js'
import { publishNativeDataDefinitions } from './ir/native-data-definition.js'
import { nativeOwnAssignmentNestedAllocationOf, publishNativeOwnAssignments } from './ir/native-own-assignment.js'
import { publishNativeAccessorDefinitions } from './ir/native-accessor-definition.js'
import { publishNativeFieldViewFacts } from './ir/publish-native-field-view-facts.js'
import { publishNativeArrayDescriptorSnapshots } from './ir/native-array-descriptor-snapshot.js'
import { hostDeclarationFileTable, projectBindingPlacements } from './projection/bindings.js'
import {
  physicalClassInstanceResolverOf,
  physicalClassLayoutsOf,
  projectClasses,
  type PhysicalClassLayoutPublication
} from './projection/classes.js'
import { isMaterializable } from './conversion/algebra.js'
import { recipeClosureOf } from './conversion/recipe-closure.js'
import { buildConversionGraph, resetNarrowingMemos, type ConversionGraph } from './conversion/build.js'
import { forgetRememberedCallableFlows, prepareCallableFlowForCertification } from './ir/callable-class-flow.js'
import { createConversionNodes, type ConversionCensus } from './conversion/nodes.js'
import type { ConversionRuntimeRegistry } from './conversion/registry.js'
import type { DiagnosticLocation, DiagnosticReport } from './diagnostics/model.js'
import { sweepDiagnostics } from './diagnostics/sweep.js'
import type { DeclarationId, FunctionId, NodeId, OperationFamily, PhysicalBodyId, RegionId, SemanticResultId } from './identity/ids.js'
import type { CallableAbi, Representation } from './representation/model.js'
import type { ClassLayout } from './projection/classes.js'
import type { BindingPlacement } from './projection/bindings.js'
import type { SlotHook } from './projection/slots.js'
import type { CapabilityCertificate } from './ir/certificate.js'
import { refusalsOf, type Refusal } from './ir/refusal.js'
import type { CensusRefusal } from './semantics/normalize/census-refusal.js'
import { mintCapabilityCertificate } from './ir/certificate.js'
import type { TargetRuntimeManifest } from './preflight/obligations.js'
import type { PreflightReport } from './preflight/run.js'
import { runPreflight } from './preflight/run.js'
import { typeofOperandRepresentationOf } from './ir/certify/typeof-operand.js'
import type { RepresentationPublication } from './representation/publish.js'
import { defaultOwnershipPolicy } from './representation/derive.js'
import { publishRepresentations } from './representation/publish.js'
import { valueRecordTypesOf } from './representation/value-records.js'
import { createAmbientTypeRealizationTransform, type AmbientTypeRealization } from './semantics/ambient-type-realization-transform.js'
import { declarationOverlayTransform } from './semantics/declaration-overlay-transform.js'
import { createImportMetaUrlTransform } from './semantics/import-meta-url-transform.js'
import { createSubclassMemberOverlayTransform, type DeclarerReader } from './semantics/subclass-member-overlay-transform.js'
import { aliasThisFieldDeclarationTransform } from './semantics/alias-this-field-declaration-transform.js'
import { definePropertySourceTransform } from './semantics/define-property-source-transform.js'
import { prototypeInstallSourceTransform } from './semantics/prototype-install-source-transform.js'
import { freshRecordFactorySourceTransform } from './semantics/fresh-record-factory-source-transform.js'
import { constructorFunctionClassSourceTransform } from './semantics/constructor-function-class-source-transform.js'
import { prototypeObjectClassSourceTransform } from './semantics/prototype-object-class-source-transform.js'
import { jsdocNamepathTransform } from './semantics/jsdoc-namepath-transform.js'
import { thisConstructorSourceTransform } from './semantics/this-constructor-source-transform.js'
import { symbolKeyedExpandoSourceTransform } from './semantics/symbol-keyed-expando-source-transform.js'
import { newCalleeClassTagSourceTransform } from './semantics/new-callee-class-tag-source-transform.js'
import {
  borrowedBuiltinCallBindSourceTransformWithProtocols,
  capturedObjectAssignSourceTransform,
  prototypeAssignReceiverSourceTransform
} from './semantics/borrowed-builtin-call-bind-source-transform.js'
import type { SourceTransform } from './semantics/source-transform-protocol.js'
import { borrowedMethodReceiverCopySourceTransform } from './semantics/borrowed-method-receiver-copy-source-transform.js'
import { weakCollectionFeatureSourceTransform } from './semantics/weak-collection-feature-source-transform.js'
import { reusedSwitchCallbackSourceTransform } from './semantics/reused-switch-callback-source-transform.js'
import { reusedPostfixBindingSourceTransform } from './semantics/reused-postfix-binding-source-transform.js'
import { reusedNumericLoopBindingSourceTransform } from './semantics/reused-numeric-loop-binding-source-transform.js'
import { privateAccessorOwnerSourceTransform } from './semantics/private-accessor-owner-source-transform.js'
import { runFrontend, type CensusAccounting, type FrontendInput } from './semantics/frontend.js'
import { underHostNamespaceRoot } from './semantics/host-namespace-ownership.js'
import type { CellFactsSummary } from './semantics/normalize/cells/index.js'
import type { DiagnosticSourcePreparationAudit } from './semantics/diagnostic-source-preparation.js'
import type { SemanticGraph } from './semantics/model/graph.js'
import { installedProducers } from './semantics/normalize/producers/installed.js'
import type { HostOwnedDeclaration } from './plugins/model.js'
import type { CompilerPlugin, PluginInstance, PluginOptions } from './plugins/model.js'
import { installedPlugins } from './plugins/installed.js'
import type { IrLoweringBlocker } from './ir/lower.js'
import type { SlotDrift } from './ir/lower-operands.js'
import { createSlotCensus } from './projection/slots.js'
import { hostMethodAliasDeclarations } from './projection/callee.js'
import { lowerToIr } from './ir/lower.js'
import { certifyIr, type IrCertification } from './ir/certify.js'
import { rewriteLiteralSetMembership } from './ir/literal-set-membership.js'
import { shareReadOnlyEmptyRecords } from './ir/shared-empty-records.js'
import { elideReadOnlySpreadCopies, plainRecordFieldsOf } from './ir/spread-copy-elision.js'
import { capturesNothing, publishCaptureFacts } from './ir/captures.js'
import { instanceReceiverBodyOwnersOf, instanceMethodOwnersOf, recordAccessorBodiesOf, recordLayoutOfShapeId } from './projection/fields.js'
import { fillCallDispatchTargets } from './ir/call-dispatch.js'
import type { IrBlockId, IrBody, IrOperation } from './ir/model.js'
import { virtualDispatchVerdictOf } from './projection/dispatch.js'
import { splitGeneratorBodies } from './ir/generator-split.js'
import { shakeProgram } from './ir/shake.js'
import { mutatedClassFieldsOf } from './ir/mutated-class-fields.js'
import { pruneProvenBranches } from './ir/proven-branches.js'
import { threadShortCircuitJoins } from './ir/short-circuit-threading.js'
import { codeFreeFieldReadOf, reuseFieldReads } from './ir/field-read-reuse.js'
import { programCellConstantsOf } from './ir/integers.js'
import { dropUnreadPureConversions } from './ir/pure-conversion-reuse.js'
import { publishEmissionRepresentationsOf, type EmissionRepresentationPublication } from './ir/emission-representations.js'
import { createReflectionAnalysis, finalizeTypedComputedReads, type ReflectionExposure } from './ir/reflection-demand.js'
import { confirmUnboxedMethodBinds } from './ir/boxed-bind-assumptions.js'
import { finalizeAbsentClassArms } from './ir/absent-class-arm.js'
import { closePhysicalClassReflection } from './ir/physical-class-reflection.js'
import { createCppTargetManifest, withCppIrOperandHelpers } from './targets/cpp/manifest.js'
import {
  coreHostConstants,
  coreHostFunctions,
  coreHostMembers,
  type HostMemberTable,
  type HostSpellings
} from './targets/cpp/host/host-members.js'
import { coreGlobalClasses, coreGlobalFunctions, coreGlobalSingletons, coreNativeTypes } from './targets/cpp/host/core-globals.js'
import { createCppConversionRegistry } from './targets/cpp/conversions.js'
import { forgetRecordRecastAnswers } from './targets/cpp/emit-narrowing.js'
import { forgetRecordViewPlans } from './targets/cpp/emit-record-view.js'
import type { PrinterDrift } from './targets/cpp/emit-narrowing.js'
import { recordLayoutPolicyOf } from './projection/fields.js'
import { nativeClassFieldUsesOf, projectNativeClassStorage } from './projection/class-storage.js'
import { finalizeNativeFieldOwnership } from './ir/native-field-owner.js'
import { withPresenceChecks } from './ir/presence-proof.js'
import type { ConvertOperation } from './ir/model.js'
import { cppDateType } from './targets/cpp/prototype/emit-prototype-date.js'
import { cppRegExpNativeTypes, cppStringObjectNativeType } from './targets/cpp/regexp-types.js'
import { cppErrorNativeType } from './targets/cpp/error-types.js'
import type { RenderedCppSource } from './targets/cpp/document.js'
import {
  renderTranslationUnit,
  type CppEmissionRefusal,
  type CppRenderedUnit,
  type CppTranslationUnitLayout
} from './targets/cpp/translation-unit.js'
import type { HostConstructor } from './targets/cpp/host/host-members.js'
import type { ReactiveDependency } from './targets/cpp/reactive-dependencies.js'

/**
 * The compilation pipeline.
 *
 * The stage order here is the architecture's mandatory publication order, and
 * every stage consumes only what the previous one sealed:
 *
 *   normalize -> publish carriers -> derive conversions -> preflight -> certify
 *   -> project ABIs -> lower to IR -> render
 *
 * Lowering is gated on the plan, emission on the certificate. A program whose
 * frontend, census and plan raised nothing (`DiagnosticReport.planClean`)
 * lowers whether or not preflight certified it, and every body lowering
 * cannot build is a `Refusal` row beside preflight's own; this is what lets
 * certification move onto the IR --
 * a check over operations that exist rather than a model of operations that
 * would. Text is still produced only under a certificate with every body
 * lowered: a stage that renders before the certificate exists can discover,
 * halfway through emission, that a capability it needed was never installed,
 * which is the failure mode preflight exists to remove.
 */

/** Copied element by element: a list of census refusals is not itself a list of `Refusal`. */
const censusRefusalsOf = (refusals: readonly CensusRefusal[]): readonly Refusal[] => {
  const all: Refusal[] = []
  for (const refusal of refusals) all.push(refusal)
  return all
}

export interface CompilationRequest {
  /** Classic factory options for virtual projects without a tsconfig. */
  readonly classicJsx?: FrontendInput['classicJsx']
  readonly experimentalDecorators?: boolean
  /** Limit automatically visible @types packages for virtual projects. */
  readonly ambientTypePackages?: readonly string[]
  /** Override implicit strict mode for scripts in a virtual project without a tsconfig. */
  readonly alwaysStrict?: boolean
  readonly strictNullChecks?: boolean
  readonly resolveJsonModule?: boolean
  /** Report an empty JSON file at module evaluation time, as a loader would. */
  readonly throwOnEmptyJson?: boolean
  /** Hosts whose JSON loader binds a namespace import to the document itself. */
  readonly jsonNamespaceAsDefault?: boolean
  readonly commonJs?: boolean
  readonly verbatimModuleSyntax?: boolean
  readonly useDefineForClassFields?: boolean
  readonly target?: 'cpp' | 'lua'
  /** Host names for the realm object, declared in source as typeof globalThis. */
  readonly globalThisAliases?: readonly string[]
  /** Use TSTL table conventions for sequence operations and string conversion. */
  readonly luaTstlTables?: boolean
  /** A closed Lua host shares script enum tables with importing modules. */
  readonly luaMergeScriptEnums?: boolean
  /** A TSTL script host explicitly owns named entry declarations as Lua globals. */
  readonly luaScriptGlobals?: boolean
  readonly luaLanguageVersion?: string
  /** TSTL hosts with yieldable protected calls can opt into async try on Lua 5.0/5.1. */
  readonly lua51AllowTryCatchInAsyncAwait?: boolean
  readonly luaExtensions?: true
  /** Native Lua extensions can specialize module varargs when the host
   * supplies the complete string argument list and names the entry module. */
  readonly luaModuleArguments?: FrontendInput['luaModuleArguments']
  /** TSTL gives an anonymous subclass returned by a class decorator the
   * original declaration's name. Native JS may observe an empty name. */
  readonly luaDecoratorClassNames?: boolean
  /** The host provides Lua's unmodified global setmetatable. */
  readonly luaSetmetatable?: true
  readonly luaTstlSyntax?: boolean
  /** TSTL bundle modules enter the require cache after successful evaluation. */
  readonly luaBundle?: boolean
  /** Apply a host file wrapper to each certified initializer before bundle assembly. */
  readonly luaBundlePrinter?: (file: string, code: string) => string
  /** Emit source positions for the final Lua text without changing its contents. */
  readonly luaSourceMap?: boolean
  /** Link shareable array methods from a host-provided lualib_bundle. */
  readonly luaSharedArrays?: boolean
  /** A Lua host supplies its adjusted line table in __TS__sourcemap. */
  readonly luaHostSourceMap?: boolean
  /** Preserve source-level local function names where the Lua scope permits it. */
  readonly luaDebugNames?: boolean
  /** Keep private entry declarations observable for debugging without exporting them. */
  readonly luaPreserveLocals?: boolean
  /** Preserve declaration JSDoc in mapped TSTL output, including pruned declarations. */
  readonly luaPreserveComments?: boolean
  /** Lua visitor metadata for statements in the transformed TypeScript input. */
  readonly luaStatementComments?: FrontendInput['luaStatementComments']
  /** Bare modules the embedding TSTL host resolves through Lua's require. */
  readonly luaExternalModules?: ReadonlySet<string>
  readonly luaAllowedConstantDiagnostics?: FrontendInput['luaAllowedConstantDiagnostics']
  readonly luaReceiverCheck?: { readonly noImplicitSelf?: boolean }
  /** TSTL exposes synchronous reactions and numeric PromiseState values. */
  readonly luaPromiseMode?: 'queued' | 'tstl'
  /** Package checkouts prepared by the project loader; the compiler discovers their implementation entries. */
  readonly packageSources?: readonly PackageSource[]
  /** Opt in to boxed C++ carriers where static specialization cannot select storage. */
  readonly dynamicFallback?: boolean
  readonly rootFileNames: readonly string[]
  /** The project file defining this program. `null` compiles the roots under this compiler's own defaults. */
  readonly projectFileName?: string | null
  /** The target's installed conversion primitives; empty means none are built yet. */
  readonly conversionRegistry?: ConversionRuntimeRegistry
  /** Libraries whose meaning this program depends on. Defaults to what this build installs. */
  readonly plugins?: readonly CompilerPlugin[]
  /** What the build told those libraries -- see `PluginOptions`. Empty when the caller passed none. */
  readonly pluginOptions?: PluginOptions
  /**
   * The C++ name the target starts this program at, or `null` to emit no entry.
   *
   * The gea runtimes call `__gea_top_level`, which is why that is the default:
   * `core/gea_app_entry.cpp` declares it and `Application::init` invokes it, so
   * an emitted unit links against the engine as it stands. A resident-app build
   * gives each app its own prefixed entry so several link together, and a
   * caller inspecting a unit rather than linking it can ask for none.
   */
  readonly entrySymbol?: string | null
  /**
   * The C++ name of an `extern "C"` function resetting every module cell, or
   * none when unset. A host that unloads a program and keeps running (the
   * ESP32 `.geapp` Home) calls it before the program's static destructors so
   * what the cells held can be collected while it is still intact.
   */
  readonly releaseGlobalsSymbol?: string | null
  /**
   * Legacy explicit JavaScript admission. JavaScript dependencies are now admitted automatically.
   *
   * The gea build pipeline hands its compiler a vite bundle, not the app's
   * TypeScript: plain JS with JSDoc annotations and a generated `.d.ts`
   * reference. Saying so is a statement about the input; what the checker is
   * then configured with is `semantics/`'s to decide (`FrontendInput`).
   */
  readonly javaScriptSources?: boolean
  /** File text this compilation uses instead of what is on disk, by absolute path. */
  readonly sourceOverlay?: ReadonlyMap<string, string>
  readonly resolutionProbe?: ResolutionProbe
  /** How each file's own import specifiers resolve, when the build is the authority. */
  readonly moduleResolution?: ReadonlyMap<string, ReadonlyMap<string, string>>
  /** Bundler-stated CommonJS edges, keyed by requiring file and specifier. */
  readonly requireModuleResolution?: ReadonlyMap<string, ReadonlyMap<string, string>>
  /** Packages installed for their types only -- see `ProgramInput.typesOnlyPackages`. */
  readonly typesOnlyPackages?: ReadonlySet<string>
  /** Whether this request states the module set -- see `ProgramInput.statedModuleSet`. */
  readonly statedModuleSet?: boolean
  /** Caller-stated classic-script lexical realm boundary; see `ProgramInput.closedScriptScope`. */
  readonly closedScriptScope?: boolean
  /** Script declarations for which this host explicitly supplies no global binding.
   * Direct reads throw ReferenceError and typeof reports undefined. */
  readonly unboundScriptGlobals?: ReadonlySet<string>
  /** Whether the emitted unit is one of several a single binary links -- see `TranslationUnitInput.isolateSymbols`. */
  readonly isolateSymbols?: boolean
  /** Give module cells and class statics one native instance per execution realm. */
  readonly realmStorage?: boolean
  /** Retain final IR in the result for diagnostics. Off by default so normal builds can release it. */
  readonly includeIr?: boolean
  /**
   * Return as soon as no translation unit can be emitted -- a diagnostic sweep
   * that is not clean, or a lowering with blocked bodies -- instead of running
   * the later stages to collect the certification's refusals as well. What a
   * build wants; a coverage or refusal census leaves it off.
   */
  readonly stopWhenUnemittable?: boolean
  /** Publish native DWARF-to-original-source display mappings. */
  readonly debugSource?: boolean
  /** Emit source frames for a native host built with GEA_TSTL_NATIVE_OBSERVER. */
  readonly luaNativeTrace?: boolean
  /**
   * How many C++ files the program becomes -- see `CppTranslationUnitLayout`.
   * `single` (the default) is one unit; `per-file` is one unit per source file
   * plus a shared header and a program unit.
   */
  readonly translationUnits?: CppTranslationUnitLayout
  /** Application graphs keep split linkage independent of internal AST ordinals. */
  readonly stableSplitLinkage?: boolean
  /**
   * The stem the emitted files are named from (`<stem>.cpp`, and under
   * `per-file` also `<stem>.hpp` and `<stem>.<module>.cpp`). The CLI passes the
   * input's own base name; the default is `unit`.
   */
  readonly unitBaseName?: string
}

export interface CompilationResult {
  readonly luaExtensionDiagnostics?: readonly LuaExtensionDiagnostic[]
  readonly luaSyntaxDiagnostics?: readonly LuaSyntaxDiagnostic[]
  readonly luaReceiverDiagnostics?: readonly LuaReceiverDiagnostic[]
  readonly luaSource?: string
  /** Entry interpreter line without its newline. Only file writers prepend
   * it. Embedded chunks and their mappings start at the first Lua line. */
  readonly luaShebang?: string
  readonly luaArrayHelpers?: ReadonlyMap<string, string>
  readonly luaMappings?: readonly LuaMapping[]
  readonly dynamicFallback: { readonly enabled: boolean; readonly valueCount: number }
  /**
   * Where a node identity is, for display -- the frontend's own identity walk
   * (`FrontendResult.locationOfNode`). Exposed so a reader of the plan can put
   * a carrier at a place in the program: the diagnostic sweep already does this
   * for every failing row, and `cli-coverage.ts` asks the same question of the
   * rows that did NOT fail -- which carriers boxed, and where.
   */
  readonly locationOfNode: (node: NodeId) => DiagnosticLocation | null
  /** `locationOfNode`'s twin for a DeclarationId (`FrontendResult.locationOfDeclaration`) -- see `AbiProjectionBlocker.location`. */
  readonly locationOfDeclaration: (declaration: DeclarationId) => DiagnosticLocation | null
  /** The node's source text, for display (`FrontendResult.textOfNode`). */
  readonly textOfNode: (node: NodeId) => string | null
  readonly graph: SemanticGraph
  /** Stable file identities used in declaration and function ids, mapped to display paths. */
  readonly sourceFileNames: ReadonlyMap<string, string>
  /** Diagnostic-proven stale package-source directives removed before the final checker pass. */
  readonly sourcePreparations: readonly DiagnosticSourcePreparationAudit[]
  readonly representations: RepresentationPublication
  readonly manifest: TargetRuntimeManifest
  readonly preflight: PreflightReport
  /** Non-null only when every mandatory obligation was satisfied. */
  readonly certificate: CapabilityCertificate | null
  readonly diagnostics: DiagnosticReport
  readonly uninstalledFamilies: readonly OperationFamily[]
  /** What each write-discovery census bound and why it refused the rest -- see `FrontendOutput.censusAccounting`. */
  readonly censusAccounting: ReadonlyMap<string, CensusAccounting>
  /**
   * The frontend's per-cell fact summary, forwarded verbatim (`FrontendResult.cellFacts`).
   * Exposed so a caller can ask `cellFacts.table.twoOwnerClaims` -- the cells two
   * independent write-discovery censuses both claimed -- without threading a new
   * field through every stage that already forwards `frontend.graph` the same way.
   */
  readonly cellFacts: CellFactsSummary
  /**
   * The derived conversion graph, keyed by carrier.
   *
   * Exposed because a `conversion-capability` obligation carries only its
   * predicate STRING -- `return-conversion:<source key>-><target key>` -- and
   * a bare "absent" says nothing about why. The node's own `capability` holds
   * the `never` REASON the derivation stated, which is the actual root: dozens
   * of distinct carrier pairs in one large program have collapsed to a handful
   * of reasons the first time this was asked, after being ranked as separate
   * problems by pair key.
   */
  readonly conversionNodes: ConversionGraph['nodes']
  /**
   * The conversion census over the same registry: one node per carrier
   * pair, the eager graph's where it minted one and otherwise minted on
   * demand from the registry's tables (`conversion/nodes.ts`). This is the
   * authority the lowering's `convert` instructions name.
   */
  readonly conversionCensus: ConversionCensus
  /** Physical carrier dependencies and reflection demands of the final emitted program. */
  readonly emissionRepresentations: EmissionRepresentationPublication | null
  readonly reflection: ReflectionExposure | null
  /** Final IR supplied to certification, including published callable identities. Null unless requested by includeIr. */
  readonly irBodies: readonly IrBody[] | null
  readonly physicalClasses: PhysicalClassLayoutPublication | null
  /**
   * The program as one unit. Non-null only when a certificate was minted,
   * every body lowered, and the layout is `single`; under `per-file` the
   * program is `units`, and there is no one text that is all of it.
   */
  readonly source: RenderedCppSource | null
  /** Every C++ file the layout produced, named and in write order; empty whenever `source` would be null for a `single` layout. */
  readonly units: readonly CppRenderedUnit[]
  readonly debugInfo?: NativeDebugInfo
  /** Bodies the IR refused, each naming what has no primitive yet. */
  readonly loweringBlockers: readonly IrLoweringBlocker[]
  /** Every refusal past the plan -- ABI, lowering and printer -- as one list (`ir/refusal.ts`). */
  /** The IR certification's verdict, or `null` for a program that did not lower; `certificate` is minted from it. */
  readonly certification: IrCertification | null
  readonly refusals: readonly Refusal[]
  /** Slots lowering left unconverted because the conversion census has no node for the pair (`ir/lower-operands.ts`'s `SlotDrift`). */
  readonly slotDrift: readonly SlotDrift[]
  /** Every chain call the printer still made on a pair lowering had not aligned; `emit-narrowing.ts`'s `PrinterDrift`. */
  readonly printerDrift: readonly PrinterDrift[]
  /** Functions whose calling convention could not be projected, each naming why. */
  readonly abiBlockers: readonly AbiProjectionBlocker[]
  /** Bodies the C++ emitter refused, each naming the capability it lacked. */
  readonly emissionRefusals: readonly CppEmissionRefusal[]
  /** The whole-program projections lowering consumes, published so the slot census can be asked outside the pipeline. */
  readonly projection: {
    readonly abis: ReadonlyMap<FunctionId, CallableAbi>
    readonly constructs: ReadonlyMap<FunctionId, CallableAbi>
    readonly callableOrigins: ReadonlyMap<SemanticResultId, FunctionId>
    readonly classes: ReadonlyMap<DeclarationId, ClassLayout>
    readonly placements: ReadonlyMap<DeclarationId, BindingPlacement>
    readonly slotHooks: readonly SlotHook[]
  }
  /**
   * The installed plugins' own `writeArtifacts`, for the caller to run against
   * its output directory once it has written a unit.
   *
   * Returned rather than called here because this function does not know where
   * -- or whether -- anything is written. `compile` produces a result; the CLI
   * decides that the result is worth putting on disk and where it goes, and an
   * artifact a plugin's host requires beside the unit is part of that same
   * decision. Empty for every compilation whose plugins state one.
   */
  readonly artifacts: readonly ((outDir: string) => void)[]
  /**
   * Header paths the caller's `generated_support.hpp` must state, unioned from
   * the installed plugins -- see `PluginCapabilities.generatedSupportIncludes`.
   * Returned for the same reason `artifacts` is: this function does not write
   * files, and what a unit is compiled against is a fact of the compilation
   * rather than of the directory it lands in.
   */
  readonly generatedSupportIncludes: readonly string[]
}

/**
 * The entry symbol the gea runtimes call, and so this compiler's default.
 *
 * `core/gea_app_entry.cpp` declares `extern void __gea_top_level();` and
 * `Application::init` calls it; v1's compiler emits that name for the same
 * reason. Defaulting to it is what makes an emitted unit start when the engine
 * starts, rather than being a set of functions with a working program inside
 * that nothing reaches.
 */
const defaultEntrySymbol = '__gea_top_level'

const union = (base: ReadonlySet<string>, added: readonly string[]): ReadonlySet<string> => new Set([...base, ...added])

/**
 * Every source transform a compilation applies, in order, for a given set of
 * instantiated plugins.
 *
 * Exported because a PROBE that builds its own `ts.Program` to map results
 * back to source must parse the files exactly the way the compilation did.
 * Node identity is positional: the first transform that splices text into a
 * file shifts every node after it, so a probe running a SHORTER list silently
 * attributes a result to the wrong syntax and reads as a confident, wrong
 * answer rather than as an error. That has already cost a full investigation
 * here. One list, one home, cited by both.
 */
/**
 * How the subclass overlay reads a declarer: disk text, through this
 * compilation's plugin transforms -- the same statements the checker will see
 * for that file. See `DeclarerReader` for why the index cannot read raw disk
 * text, and why only the plugin transforms apply. A plugin that throws on a
 * file (an anchor it never compiled against) states nothing about it, so that
 * file reads as it sits on disk.
 */
const declarerReaderFor = (plugins: readonly PluginInstance[]): DeclarerReader => {
  const transforms = plugins.flatMap((plugin) => (plugin.transformSource ? [plugin.transformSource] : []))
  return (filePath) => {
    const disk = readFileSync(filePath, 'utf8')
    let text = disk
    try {
      for (const transform of transforms) text = transform({ fileName: filePath, text }) ?? text
    } catch {
      return disk
    }
    return text
  }
}

const ambientTypeRealizationsOf = (plugins: readonly PluginInstance[]): ReadonlyMap<string, AmbientTypeRealization> => {
  const realizations = new Map<string, AmbientTypeRealization>()
  // A `for...of` rather than `forEach`: a native build has no erased receiver
  // protocol for a host `forEach` callback over a plugin-supplied map.
  for (const plugin of plugins)
    for (const [name, realization] of plugin.capabilities.ambientTypeRealizations) realizations.set(name, realization)
  return realizations
}

export const sourceTransformsFor = (
  plugins: readonly PluginInstance[],
  rootFileNames: readonly string[],
  dynamicFallback = false,
  projectFileName?: string | null
): readonly SourceTransform[] => [
  createImportMetaUrlTransform(projectFileName ?? rootFileNames[0]),
  // Authenticate the capture's original module prefix before class rewrites
  // insert declarations into it. The final ledger still owns intrinsic integrity.
  capturedObjectAssignSourceTransform,
  prototypeAssignReceiverSourceTransform,
  freshRecordFactorySourceTransform,
  privateAccessorOwnerSourceTransform,
  reusedPostfixBindingSourceTransform,
  reusedSwitchCallbackSourceTransform,
  ...(!dynamicFallback &&
  plugins.every(({ capabilities }) => !capabilities.absentGlobals.has('WeakMap') && !capabilities.absentGlobals.has('WeakSet'))
    ? [weakCollectionFeatureSourceTransform]
    : []),
  // A pre-class constructor function and its `F.prototype.m = function` methods
  // become the class they are, before anything below reads either as a class.
  constructorFunctionClassSourceTransform,
  // A prototype object instantiated with `Object.create` becomes its class
  // first, so the installs and re-parenting below see a class prototype.
  prototypeObjectClassSourceTransform,
  definePropertySourceTransform,
  // After it, so a descriptor it already turned into an assignment is not
  // read again: methods and getters a script installs onto its own class
  // become the class members they install (see the transform's comment).
  prototypeInstallSourceTransform,
  // `thisConstructorSourceTransform` runs right after: it is also a
  // language-level rewrite of a call the checker has no special knowledge of
  // (`new this.constructor(...)`, see the transform's own module comment),
  // not a host's or plugin's data, so it applies to every compilation
  // unconditionally, in the same tier as `definePropertySourceTransform`.
  thisConstructorSourceTransform,
  // `symbolKeyedExpandoSourceTransform` is the third language-level rewrite in
  // this tier: it keeps the checker from crashing on a JS expando the binder
  // cannot late-bind (see the transform's module comment). It only ever adds
  // two parentheses, so it changes no other node's text and states no type.
  symbolKeyedExpandoSourceTransform,
  // `newCalleeClassTagSourceTransform` is the fourth: a plain JS function the
  // program constructs with `new` is tagged `@class` so the checker's own
  // constructor inference runs on it (see the transform's module comment).
  newCalleeClassTagSourceTransform,
  // `borrowedBuiltinCallBindSourceTransform` is the fifth: a borrowed built-in
  // method (`Function.prototype.call.bind(Array.prototype.push)`, or the
  // bare `Array.prototype.push.call(xs, v)` it also covers) receives a supported
  // native call spelling. Object own queries preserve algorithm identity and
  // carry mandatory original/replacement protocols to the final ledger.
  borrowedBuiltinCallBindSourceTransformWithProtocols,
  // A program class's method borrowed onto an unrelated class's `this`
  // (`Owner.prototype.m.call(this, ...)`) becomes a call to a copy of the
  // method placed in that class, which the checker then types against the
  // receiver -- see the transform's own module comment.
  borrowedMethodReceiverCopySourceTransform,
  // `jsdocNamepathTransform` runs before the overlay: it respells a name the
  // source already stated into one the checker can bind, so the overlay --
  // which reads the source's own tags to decide what it must bring into
  // scope -- sees the name the program meant rather than a fragment
  // TypeScript stopped reading halfway.
  jsdocNamepathTransform,
  // `declarationOverlayTransform` runs next, and for the same reason: a
  // package's own `.d.ts` stating its JS module's parameter types is shipped
  // DATA, not a host's vocabulary. It never overrides what the source itself
  // says -- a parameter already annotated, or already carrying a `@param`, is
  // left exactly as written -- so it speaks only where the program was silent.
  declarationOverlayTransform,
  // The subclass overlay runs on the overlay's output and before the ambient
  // realization, so a member it declares is respelled too. It is given the
  // program's roots so what it reads is this program's own module graph.
  createSubclassMemberOverlayTransform(declarerReaderFor(plugins), rootFileNames),
  // The alias-this field declaration runs after the subclass overlay so its
  // "already declared" check sees any member the overlay just added, and
  // never fights it over the same name. It states no type -- only that a
  // field exists -- so ordering relative to the ambient realization below
  // does not matter for it either way.
  aliasThisFieldDeclarationTransform,
  // `ambientTypeRealizationTransform` runs after the overlay so it sees the
  // types that transform just injected, not only the program's own source. A
  // package states, as data, that an ambient name a library documents is
  // realised by a concrete class the package ships; nothing here names one.
  createAmbientTypeRealizationTransform(ambientTypeRealizationsOf(plugins)),
  ...plugins.flatMap((plugin) => (plugin.transformSource ? [plugin.transformSource] : [])),
  // A live-range split renames a reassigned local only so the checker types
  // each range on its own, and it reads any spelling of the function. A
  // plugin's package adaptation instead asserts the library's exact text
  // (three's `RenderTarget` reassigns its `options` parameter), so the split
  // runs on the adapted file rather than ahead of the adaptation.
  reusedNumericLoopBindingSourceTransform
]

const compileRequest = (request: CompilationRequest): CompilationResult => {
  resetNarrowingMemos()
  // One instance per compilation. A plugin that learns something from a program
  // and acts on it later has to remember it in between, and a registry of
  // long-lived instances would let a fact derived from one program be read back
  // while compiling another -- a defect that reproduces only in the order the
  // programs happened to be compiled in.
  // `GEA_STAGE_TIMING=1` prints what each stage of the pipeline below costs.
  //
  // There was no way to ask this. The stages are named in the header comment
  // and nothing measured them, so "where does a compile spend its time" could
  // only be answered by a CPU profile -- which attributes to FUNCTIONS, and
  // therefore cannot say what share belongs to the frontend as against
  // emission. A program that certifies and one that does not (stopping
  // before lowering) spend their time in completely different places, and that
  // difference was invisible.
  const stageStartedAt = process.env['GEA_STAGE_TIMING'] ? { at: performance.now() } : null
  // `GEA_STOP_AFTER_STAGE=<name>` exits the process once that stage finishes.
  // A debugging aid: it lets `node --cpu-prof` profile the stages up to a late
  // one of a compile whose whole run would not fit the time budget (the
  // profile is written on exit).
  const stopAfterStage = process.env['GEA_STOP_AFTER_STAGE']
  const stage = (name: string): void => {
    progress(`stage ${name} finished`)
    if (stageStartedAt) {
      const now = performance.now()
      // Heap beside time: a compile that runs out of memory names the stage
      // that grew, which a time column alone never could.
      // `GEA_STAGE_TIMING=gc` (with `node --expose-gc`) collects first, so the
      // heap column is what the stage RETAINS rather than what it left behind.
      const collect = (globalThis as { gc?: () => void }).gc
      if (process.env['GEA_STAGE_TIMING'] === 'gc' && collect) collect()
      const { heapUsed, rss } = process.memoryUsage()
      const gb = (bytes: number): string => (bytes / 1073741824).toFixed(2)
      process.stderr.write(`[STAGE] ${name.padEnd(16)} ${(now - stageStartedAt.at).toFixed(0)}ms heap ${gb(heapUsed)}GB rss ${gb(rss)}GB\n`)
      stageStartedAt.at = now
    }
    // `GEA_HEAP_SNAPSHOT_AFTER=<name>` writes a V8 heap snapshot (into
    // `GEA_HEAP_SNAPSHOT_DIR`, default the working directory) once that stage
    // finishes: what a stage RETAINS, and through which references, is a
    // question only the retainer graph answers.
    if (process.env['GEA_HEAP_SNAPSHOT_AFTER'] === name) {
      const directory = process.env['GEA_HEAP_SNAPSHOT_DIR'] ?? process.cwd()
      process.stderr.write(`[STAGE] heap snapshot ${writeHeapSnapshot(join(directory, `after-${name}.heapsnapshot`))}\n`)
    }
    if (stopAfterStage === name) process.exit(0)
  }
  const statedPlugins = request.plugins ?? installedPlugins
  const plugins = statedPlugins.map((plugin) => plugin.instantiate(request.pluginOptions ?? new Map<string, string>()))
  // Which declared type names the installed hosts own, unioned once. It reaches
  // the frontend because only the frontend can turn a name into a declaration
  // identity, and it reaches the manifest below because only the manifest can
  // say whether the target implements one.
  // The backend's own carriers for the standard library's native classes,
  // unioned into the same map an installed host's stated carriers arrive in --
  // the identical union `coreHostMembers` and `coreGlobalFunctions` get, and
  // for the identical reason: one map means one claim set and one member key
  // space. A plugin row wins a collision, because a target that implements
  // `TextDecoder` itself is describing its own platform.
  const nativeTypes = new Map([...coreNativeTypes, ...plugins.flatMap((plugin) => [...plugin.capabilities.nativeTypes])])
  const nativeTypesByDeclaration = new Map(
    plugins.flatMap((plugin) => [
      ...(plugin.capabilities.nativeTypesByDeclaration == null ? [] : [...plugin.capabilities.nativeTypesByDeclaration])
    ])
  )
  const hostNamespaceRootDeclarations = plugins.flatMap((plugin) => plugin.capabilities.hostNamespaceRootDeclarations ?? [])
  const hostPropertyPresence = new Map(plugins.flatMap((plugin) => [...(plugin.capabilities.hostPropertyPresence ?? [])]))
  const hostNamedPropertyPresence = new Map(plugins.flatMap((plugin) => [...(plugin.capabilities.hostNamedPropertyPresence ?? [])]))
  // The backend row wins a collision. Inference and certification see the
  // same host table, including properties backed by ordinary own storage.
  const hostMembers: HostMemberTable = new Map([...plugins.flatMap((plugin) => [...plugin.capabilities.hostMembers]), ...coreHostMembers])
  const hostNativeMethodKeys = new Set([...hostMembers].flatMap(([key, member]) => (member.kind === 'method' ? [key] : [])))
  const hostConditionalMethodKeys = new Set(
    [...hostMembers].flatMap(([key, member]) =>
      member.kind === 'method' &&
      member.arity !== 'call-site' &&
      member.arity !== 'pass-through' &&
      member.arity !== 'variadic' &&
      member.receiverPresenceTest !== undefined
        ? [key.slice(key.lastIndexOf('.') + 1)]
        : []
    )
  )
  const hostSidecarMembers = new Set(
    [...hostMembers].flatMap(([key, member]) =>
      member.kind === 'property' && member.sidecar && member.emit !== null && member.store !== null ? [key] : []
    )
  )
  const hostScalarGetterResults = new Map<string, 'boolean' | 'number' | 'string'>()
  const hostOptionalStringGetterAbsences = new Map<string, 'null' | 'undefined'>()
  const hostWritableScalarGetters = new Set<string>()
  const hostPropertySetters = new Set<string>()
  const hostHandleGetterResults = new Map<string, string>()
  const hostNullableHandleGetterBackings = new Map<string, string>()
  for (const [key, member] of hostMembers) {
    if (member.kind !== 'property' || member.sidecar) continue
    if (member.store !== null) hostPropertySetters.add(key)
    if (member.emit === null) continue
    const result = member.resultRepresentation ?? member.unionResultRepresentation
    if (result?.kind === 'string') hostScalarGetterResults.set(key, 'string')
    if (result?.kind === 'optional' && result.payload.kind === 'string') hostOptionalStringGetterAbsences.set(key, result.absence)
    if (result?.kind === 'scalar' && (result.domain === 'boolean' || result.domain === 'number'))
      hostScalarGetterResults.set(key, result.domain)
    if (member.store !== null && hostScalarGetterResults.has(key)) hostWritableScalarGetters.add(key)
    if (result?.kind === 'native-handle' && result.native) hostHandleGetterResults.set(key, result.protocol)
    if (member.nullableNativeResult) hostNullableHandleGetterBackings.set(key, member.nullableNativeResult.backing)
  }
  const hostStringPropertyPresence = new Map(plugins.flatMap((plugin) => [...(plugin.capabilities.hostStringPropertyPresence ?? [])]))
  const hostProvidedNames = new Set([
    ...(request.globalThisAliases ?? []),
    ...coreHostFunctions.keys(),
    ...coreHostConstants.keys(),
    ...plugins.flatMap((plugin) => [
      ...plugin.capabilities.hostFunctions.keys(),
      ...plugin.capabilities.nativeConstants.keys(),
      ...[...plugin.capabilities.hostFunctionsByDeclaration.values()].flatMap((names) => [...names.keys()]),
      ...[...plugin.capabilities.hostConstantsByDeclaration.values()].flatMap((names) => [...names.keys()]),
      // A namespace root or singleton is equally the host's by name: the
      // framework states `declare const __gea_Panel: {...}` module-locally
      // for a root its host table claims, and no global declares it.
      ...plugin.capabilities.hostNamespaces.roots,
      ...[...plugin.capabilities.hostNamespaceRootsByDeclaration.values()].flatMap((names) => [...names]),
      ...plugin.capabilities.hostSingletons,
      ...[...plugin.capabilities.hostSingletonsByDeclaration.values()].flatMap((names) => [...names])
    ])
  ])
  const hostGlobalFunctionDeclarations = new Map<string, HostOwnedDeclaration>()
  for (const plugin of plugins) {
    for (const [file, functions] of plugin.capabilities.hostFunctionsByDeclaration) {
      for (const declarationName of functions.keys()) {
        const configured = hostGlobalFunctionDeclarations.get(declarationName)
        const declaration = { declarationName, declarationFileName: file }
        if (!configured) hostGlobalFunctionDeclarations.set(declarationName, declaration)
        else if (
          configured.declarationFileName !== file &&
          !configured.compatibleDeclarations?.some((known) => known.declarationFileName === file)
        )
          hostGlobalFunctionDeclarations.set(declarationName, {
            ...configured,
            compatibleDeclarations: [...(configured.compatibleDeclarations ?? []), declaration]
          })
      }
    }
  }
  const registries = plugins.map((plugin) => plugin.capabilities.sourceEventRegistry)
  const registryOwners = registries.filter((registry) => registry?.role === 'owner')
  const registry = registryOwners.length === 1 ? registryOwners[0] : undefined
  const closedSourceEventRegistry = registry && registries.every((peer) => peer?.domain === registry.domain) ? registry.domain : undefined
  const languageIssues = new Set<string>()
  const frontend = runFrontend({
    hostGlobalFunctionDeclarations,
    nativeFunctionDeclarations: plugins.flatMap((plugin) => plugin.capabilities.nativeFunctionDeclarations ?? []),
    ...(request.packageSources ? { packageSources: request.packageSources } : {}),
    declarationModules: new Set(
      plugins.flatMap((plugin) => [...(plugin.capabilities.declarationModules == null ? [] : [...plugin.capabilities.declarationModules])])
    ),
    ...(request.experimentalDecorators === undefined ? {} : { experimentalDecorators: request.experimentalDecorators }),
    ...(request.ambientTypePackages ? { ambientTypePackages: request.ambientTypePackages } : {}),
    ...(request.alwaysStrict === undefined ? {} : { alwaysStrict: request.alwaysStrict }),
    ...(request.strictNullChecks === undefined ? {} : { strictNullChecks: request.strictNullChecks }),
    ...(request.jsonNamespaceAsDefault ? { jsonNamespaceAsDefault: true } : {}),
    ...(request.resolveJsonModule ? { resolveJsonModule: true } : {}),
    ...(request.throwOnEmptyJson ? { throwOnEmptyJson: true } : {}),
    ...(request.commonJs ? { commonJs: true } : {}),
    ...(request.verbatimModuleSyntax === undefined ? {} : { verbatimModuleSyntax: request.verbatimModuleSyntax }),
    ...(request.useDefineForClassFields === undefined ? {} : { useDefineForClassFields: request.useDefineForClassFields }),
    ...(request.classicJsx ? { classicJsx: request.classicJsx } : {}),
    rootFileNames: request.rootFileNames,
    projectFileName: request.projectFileName ?? null,
    javaScriptSources: request.javaScriptSources ?? false,
    dynamicFallback: request.dynamicFallback ?? false,
    ...(request.sourceOverlay ? { sourceOverlay: request.sourceOverlay } : {}),
    ...(request.resolutionProbe ? { resolutionProbe: request.resolutionProbe } : {}),
    ...(request.moduleResolution ? { moduleResolution: request.moduleResolution } : {}),
    ...(request.requireModuleResolution ? { requireModuleResolution: request.requireModuleResolution } : {}),
    ...(request.typesOnlyPackages ? { typesOnlyPackages: request.typesOnlyPackages } : {}),
    ...(request.statedModuleSet ? { statedModuleSet: true } : {}),
    ...(request.unboundScriptGlobals?.size ? { unboundScriptGlobals: request.unboundScriptGlobals } : {}),
    ...(request.closedScriptScope ? { closedScriptScope: true } : {}),
    ...(closedSourceEventRegistry === undefined ? {} : { closedSourceEventRegistry }),
    producers: installedProducers((context) => plugins.flatMap((plugin) => plugin.producers(context))),
    hostTypedArrayDeclarations: plugins.flatMap((plugin) => plugin.capabilities.typedArrayDeclarations ?? []),
    nativeTypes,
    nativeIterableProviders: mergeNativeIterableProviders(plugins.map((plugin) => plugin.capabilities.nativeIterableProviders)),
    nativeTypesByDeclaration,
    hostSingletonDeclarations: new Map(
      plugins.flatMap((plugin) => [
        ...(plugin.capabilities.hostSingletonDeclarations == null ? [] : [...plugin.capabilities.hostSingletonDeclarations])
      ])
    ),
    standardClasses: new Set(coreNativeTypes.keys()),
    // An optional feature cannot erase a global another installed host
    // actually supplies (for example WebGL absence versus Gea worker self).
    absentGlobals: new Set(
      plugins.flatMap((plugin) => [...plugin.capabilities.absentGlobals]).filter((name) => !hostProvidedNames.has(name))
    ),
    // The members the installed hosts reach on their own, unioned the same way
    // every other plugin table here is. `reachability.ts` keeps an instance
    // method only when live code names it, and a name only a lowering
    // synthesizes is one no walk over the source can see.
    reactiveReceiver: (context, type) => plugins.some((plugin) => plugin.capabilities.reactiveReceiver?.(context, type)),
    exposeInstanceMembers: request.target === 'lua',
    luaHostVariables: request.target === 'lua',
    luaAllowedConstantDiagnostics: request.target === 'lua' ? (request.luaAllowedConstantDiagnostics ?? []) : [],
    ...(request.target === 'lua' && request.luaLanguageVersion ? { luaLanguageVersion: request.luaLanguageVersion } : {}),
    ...(request.target === 'lua' && request.lua51AllowTryCatchInAsyncAwait ? { lua51AllowTryCatchInAsyncAwait: true } : {}),
    ...(request.luaExtensions ? { luaExtensions: true as const } : {}),
    ...(request.luaPromiseMode === 'tstl' ? { immediateImports: true } : {}),
    ...(request.luaDecoratorClassNames ? { luaDecoratorClassNames: true } : {}),
    ...(request.luaSetmetatable ? { luaSetmetatable: true } : {}),
    ...(request.luaModuleArguments ? { luaModuleArguments: request.luaModuleArguments } : {}),
    luaTstlSyntax: request.target === 'lua' && !!request.luaTstlSyntax,
    ...(request.luaMergeScriptEnums ? { luaMergeScriptEnums: true } : {}),
    ...(request.luaBundle ? { luaBundle: true } : {}),
    ...(request.target === 'lua' && request.luaTstlSyntax && request.luaSourceMap && request.luaHostSourceMap
      ? { luaHostSourceMap: true }
      : {}),
    ...(request.target === 'lua' && request.luaTstlSyntax && request.luaScriptGlobals
      ? { preserveEntryDeclarations: true, luaScriptGlobals: true }
      : request.target === 'lua' && request.luaSourceMap && request.luaPreserveLocals
        ? { preserveEntryDeclarations: true }
        : {}),
    ...(request.target === 'lua' && request.luaSourceMap && request.luaDebugNames && request.luaTstlSyntax ? { luaCustomNames: true } : {}),
    ...(request.target === 'lua' && request.luaSourceMap && request.luaPreserveComments && request.luaTstlSyntax
      ? { luaPreserveComments: true, ...(request.luaStatementComments?.size ? { luaStatementComments: request.luaStatementComments } : {}) }
      : {}),
    ...(request.target === 'lua' && request.luaTstlSyntax && request.luaExternalModules?.size
      ? { luaExternalModules: request.luaExternalModules }
      : {}),
    ...(request.target === 'lua' && request.luaReceiverCheck
      ? { luaReceiverCheck: { noImplicitSelf: request.luaReceiverCheck.noImplicitSelf ?? false } }
      : {}),
    ...(request.target === 'lua' ? { luaOperatorIssues: languageIssues } : {}),
    hostReachedMemberKeys: new Set(plugins.flatMap((plugin) => [...plugin.capabilities.reachedMemberKeys])),
    hostProvidedNames,
    hostNamespaceRoots: new Set(['Reflect', ...plugins.flatMap((plugin) => [...plugin.capabilities.hostNamespaces.roots])]),
    hostNamespaceRootDeclarations,
    hostNamespaceClaims: plugins.map((plugin, index) => ({
      host: statedPlugins[index]?.name ?? `plugin ${index + 1}`,
      roots: plugin.capabilities.hostNamespaces.roots,
      rootTypes: plugin.capabilities.hostNamespaceRootTypes,
      rootDeclarations: plugin.capabilities.hostNamespaceRootDeclarations ?? []
    })),
    hostEffectDeclarations: plugins.flatMap((plugin) => plugin.capabilities.hostEffectDeclarations ?? []),
    // Every leaf path a plugin's own namespace tables publish -- see
    // `FrontendInput.hostNamespacePaths` for what the frontend does with it.
    // Threaded from the identical `hostNamespaces.methods`/`.properties` maps
    // `hosts.namespaces` below is built from, so the frontend and the emitter
    // agree on what counts as a namespace path without a second table stating
    // it twice.
    hostNamespacePaths: new Set([
      'Reflect.get',
      'Reflect.set',
      'Reflect.has',
      'Reflect.deleteProperty',
      'Reflect.getOwnPropertyDescriptor',
      'Reflect.ownKeys',
      ...plugins.flatMap((plugin) => [
        ...plugin.capabilities.hostNamespaces.methods.keys(),
        ...plugin.capabilities.hostNamespaces.properties.keys()
      ])
    ]),
    // The type each host carries the one object behind its own roots in. The
    // frontend is where it has to land, for the same reason `nativeTypes` does:
    // only the frontend can turn a name a plugin states into the structural
    // type the checker resolved that name's value to, which is the key
    // `representation/derive.ts` can actually read.
    hostPropertyPresence,
    hostNamespaceRootTypes: new Map([
      ['Reflect', 'gea::ReflectNamespace'],
      ...plugins.flatMap((plugin) => [...plugin.capabilities.hostNamespaceRootTypes])
    ]),
    commonJsGlobals: new Map(
      plugins.flatMap((plugin) => [...(plugin.capabilities.commonJsGlobals == null ? [] : [...plugin.capabilities.commonJsGlobals])])
    ),
    commonJsBuiltinModules: new Map(
      plugins.flatMap((plugin) => [
        ...(plugin.capabilities.commonJsBuiltinModules == null ? [] : [...plugin.capabilities.commonJsBuiltinModules])
      ])
    ),
    commonJsBuiltinModuleSources: new Map(
      plugins.flatMap((plugin) => [
        ...(plugin.capabilities.commonJsBuiltinModuleSources == null ? [] : [...plugin.capabilities.commonJsBuiltinModuleSources])
      ])
    ),
    hostMethodBindings: new Map(
      plugins.flatMap((plugin) => [...(plugin.capabilities.hostMethodBindings == null ? [] : [...plugin.capabilities.hostMethodBindings])])
    ),
    // `definePropertySourceTransform` runs first and unconditionally: it is a
    // language-level rewrite (`Object.defineProperty`/`defineProperties` into
    // the assignment they define), not a host's data, so it applies to every
    // compilation the same way `fixedOptions` does in `program.ts`, ahead of
    // whatever a plugin adds. In installation order after that, so a file
    // offered to two plugins is offered to the second the way the first left
    // it. Only a plugin that installs one appears here, so a compilation whose
    // plugins state only data parses each file once past this first pass.
    hostNativeMethodKeys,
    hostConditionalMethodKeys,
    hostSidecarMembers,
    hostScalarGetterResults,
    hostOptionalStringGetterAbsences,
    hostWritableScalarGetters,
    hostPropertySetters,
    hostHandleGetterResults,
    hostNullableHandleGetterBackings,
    sourceTransforms: [
      ...(request.target === 'lua' ? [languageSourceTransform(languageIssues, request.experimentalDecorators === undefined)] : []),
      ...sourceTransformsFor(plugins, request.rootFileNames, request.dynamicFallback, request.projectFileName)
    ]
  })
  const extensionDiagnostics = frontend.luaExtensionDiagnostics ?? []
  const receiverDiagnostics = frontend.luaReceiverDiagnostics ?? []
  // The frontend's host-protocol census reaches the deriver as a policy rather
  // than as a table the deriver reads: `derive.ts` may not know what a JSX
  // element is, and the frontend may not know what a carrier is. The policy is
  // the whole of what crosses between them.
  // Which record types this program never mutates, never identity-tests and
  // never hands across a boundary -- the proof that carrying one BY VALUE is
  // unobservable. Computed here, over the sealed graph, because it is a
  // whole-program fact and `derive.ts` sees one type at a time.
  const valueRecords = valueRecordTypesOf(frontend.graph)
  // What each host says its own types derive from, unioned across the installed
  // plugins by the same rule every other host table here is (`hosts` below).
  // The rows are immediate base to immediate base; the walk to a full chain is
  // done once, here, so the carrier states the transitive answer and nobody
  // downstream has to walk anything (see `Representation`'s `native-handle`).
  const hostBases = new Map(plugins.flatMap((plugin) => [...plugin.capabilities.nativeBases]))
  const hostReferenceIdentities = new Set(
    plugins.flatMap((plugin) => [
      ...(plugin.capabilities.nativeReferenceIdentities == null ? [] : [...plugin.capabilities.nativeReferenceIdentities])
    ])
  )
  const nativeNonNullableCarriers = new Set(plugins.flatMap((plugin) => [...(plugin.capabilities.nativeNonNullableCarriers ?? [])]))
  const hostViews = new Map(
    plugins.flatMap((plugin) => [...(plugin.capabilities.nativeViews == null ? [] : [...plugin.capabilities.nativeViews])])
  )
  const hostBaseChain = (native: string | null): readonly string[] => {
    const chain: string[] = []
    const seen = new Set<string>()
    let current = native === null ? null : (hostBases.get(native) ?? null)
    // A cycle is a host that stated one, and it is not this compiler's to
    // resolve: the walk stops at the first carrier it has already seen, so a
    // malformed table costs a shorter chain rather than a hang.
    while (current !== null && !seen.has(current)) {
      chain.push(current)
      seen.add(current)
      current = hostBases.get(current) ?? null
    }
    return chain
  }
  stage('frontend')
  const representations = publishRepresentations(
    frontend.graph,
    {
      // Only the OBJECT shape itself: a declared name for one reaches the same
      // carrier by delegation inside the deriver, and answering `owned` for the
      // NAME would make a `native-record-ref` -- a deliberately unexpanded
      // layout -- a by-value incomplete type. A TUPLE's by-value ownership is
      // decided inside `deriveTuple` itself, off this same `valueRecords` set,
      // and scoped there to the one case this campaign proved -- a HOMOGENEOUS
      // closed tuple that would otherwise widen to `array-object` -- rather
      // than here, which would also flip every already-shipped HETEROGENEOUS
      // tuple-as-record from `shared-refcount` to `owned` unconditionally.
      forShape: (shape, id) => (shape.kind === 'object' && valueRecords.has(id) ? 'owned' : defaultOwnershipPolicy.forShape(shape, id)),
      forParameter: defaultOwnershipPolicy.forParameter
    },
    {
      forDeclaration: (declaration) => frontend.hostProtocols.get(declaration) ?? null,
      basesOf: (native) => hostBaseChain(native),
      referenceIdentityOf: (native) => native !== null && hostReferenceIdentities.has(native),
      nonNullableCarrierOf: (native) => native !== null && nativeNonNullableCarriers.has(native),
      viewsInto: (native) => (native === null ? new Map<string, string>() : (hostViews.get(native) ?? new Map<string, string>()))
    },
    {
      forDeclaration: (declaration) => frontend.typedArrayElements.get(declaration) ?? null
    },
    // `Promise<T>`'s own declaration identity, resolved once by the frontend
    // independent of whether the program's own text ever names `Promise`
    // (`frontend.ts`'s `promiseDeclarationOf`) -- an `async` function's
    // return type mentions it with no textual reference the ambient-value
    // seed walk that finds `hostProtocols`/`typedArrayElements` could ever
    // pick up. `PromiseLike<T>` is the same carrier (`promiseLikeDeclaration`).
    {
      forDeclaration: (declaration) => declaration === frontend.promiseDeclaration || declaration === frontend.promiseLikeDeclaration
    },
    // `Map`/`Set`/`WeakMap`/`WeakSet`, resolved by the frontend the same way
    // and for the same reason `promiseDeclaration` is -- see
    // `keyedCollectionDeclarationsOf` (semantics/host-protocols.ts). It is a
    // policy rather than a table for the reason stated above this call: the
    // deriver may not know what the standard library is, and the frontend may
    // not know what a carrier is.
    {
      forDeclaration: (declaration) => frontend.keyedCollections.get(declaration) ?? null,
      symbolReferenceIdentity: request.target === 'lua' ? true : 'collection-keys',
      isReadOnlyView: (declaration) => frontend.readOnlyKeyedCollections.has(declaration)
    },
    // `ArrayBuffer`/`DataView`, resolved by the frontend the same way and for
    // the same reason -- see `standardBufferDeclarationsOf`
    // (semantics/host-protocols.ts).
    {
      forDeclaration: (declaration) => frontend.standardBuffers.get(declaration) ?? null
    },
    // What carries a host namespace ROOT. Keyed by structural type, not by
    // declaration, and that is not a stylistic difference from its four
    // siblings above: a root is a VALUE, and `window`'s value type is the
    // intersection `Window & typeof globalThis`, which names no declaration at
    // all. See `HostNamespaceRootPolicy` (representation/policies.ts).
    {
      forType: (type) => frontend.hostNamespaceRoots.get(type) ?? null
    },
    // `Date`'s own declaration identity, resolved by the frontend the same way
    // and for the same reason `promiseDeclaration` is (`dateDeclarationOf`,
    // semantics/host-protocols.ts) -- a program can receive a Date through an
    // imported signature and never name the type itself.
    //
    // This is the one policy that carries a C++ SPELLING, and the join is
    // here on purpose: the declaration is the frontend's answer, the spelling
    // is the backend's (`targets/cpp/prototype/emit-prototype-date.ts` owns every Date
    // spelling this compiler has), and `derive.ts` may know neither. Date is
    // an ECMAScript builtin from `lib.es5`, not a gea host protocol, so its
    // spelling belongs to the compiler's own tables and never to a plugin
    // package's `nativeTypes`.
    {
      forDeclaration: (declaration) => (declaration === frontend.dateDeclaration ? cppDateType : null)
    },
    // `Generator<T, TReturn, TNext>`'s own declaration identity, resolved once
    // by the frontend for the identical reason `promiseDeclaration` is: a
    // `function*`'s return type mentions it with no textual reference the
    // ambient-value seed walk could pick up.
    {
      forDeclaration: (declaration: DeclarationId) =>
        declaration === frontend.generatorDeclaration ||
        declaration === frontend.asyncGeneratorDeclaration ||
        declaration === frontend.mapIteratorDeclaration ||
        declaration === frontend.setIteratorDeclaration ||
        declaration === frontend.arrayIteratorDeclaration,
      isSequence: (declaration: DeclarationId) =>
        declaration === frontend.setIteratorDeclaration ||
        declaration === frontend.mapIteratorDeclaration ||
        declaration === frontend.arrayIteratorDeclaration,
      isAsync: (declaration: DeclarationId) => declaration === frontend.asyncGeneratorDeclaration
    },
    // `RegExp`/`RegExpExecArray`/`RegExpMatchArray`, resolved by the frontend
    // the same way `promiseDeclaration` and `keyedCollections` are, and
    // installed here for the same reason: the deriver may not know what the
    // standard library is, and the frontend may not know what a carrier is.
    //
    // This is the one policy that is COMPOSED here rather than forwarded. The
    // frontend answers which declaration it is; `cppRegExpNativeTypes`
    // (targets/cpp/regexp-types.ts) answers what this target spells it, and
    // `src/representation/` may not name a C++ type at all. This function is
    // already the composition root that defaults the conversion registry to
    // the C++ one, so it is the place the two authorities meet.
    {
      forDeclaration: (declaration) => {
        const kind = frontend.regexpDeclarations.get(declaration)
        return kind ? { kind, native: cppRegExpNativeTypes[kind] } : null
      }
    },
    // `String`, the wrapper OBJECT interface, resolved by the frontend the
    // same way `Date` is and composed here for the identical reason `RegExp`
    // immediately above is: the frontend answers WHICH declaration it is
    // (`frontend.stringObjectDeclaration`, `stringObjectDeclarationOf`),
    // `cppStringObjectNativeType` (targets/cpp/regexp-types.ts) answers
    // what this target spells it, and `src/representation/` may not name a
    // C++ type at all.
    {
      forDeclaration: (declaration) => (declaration === frontend.stringObjectDeclaration ? cppStringObjectNativeType : null)
    },
    // The bare `Function` interface's own declaration identity, resolved once
    // by the frontend for the identical reason `generatorDeclaration` is: a
    // program reaches the type constantly (`typeof x === 'function'`,
    // `x.constructor`) with no textual reference the ambient-value seed walk
    // could pick up. Forwarded rather than composed -- unlike `Date`/`String`,
    // the carrier names no C++ type for this target to spell.
    {
      forDeclaration: (declaration: DeclarationId) => declaration === frontend.functionDeclaration
    },
    // Class heritage, forwarded from the frontend's own checker-answered walk
    // (`classHeritageOf`, semantics/class-heritage.ts). Forwarded rather than
    // composed for the same reason the generator declaration is: the answer
    // names declarations, not C++ types, so this target has nothing to add.
    {
      forDeclaration: (declaration: DeclarationId) => frontend.classHeritage.get(declaration) ?? [],
      constructorSlotSubclassesOf: (declaration: DeclarationId) => frontend.constructorSlotSubclasses.get(declaration) ?? [],
      overridesNativeCollection: (declaration: DeclarationId) => frontend.nativeCollectionOverrides.has(declaration),
      overridesNativeError: (declaration: DeclarationId) => frontend.nativeErrorOverrides.has(declaration),
      forCopy: (declaration: DeclarationId, ordinal: number | null) => frontend.classCopyHeritage.get(declaration)?.get(ordinal) ?? null
    },
    { forType: (id) => valueRecords.has(id) },
    // The classes this program declares as each interface's implementations,
    // forwarded from the frontend for the same reason class heritage is: the
    // answer names declarations, and it is read off `implements` clauses,
    // which only the semantic layer may look at.
    {
      forDeclaration: (declaration: DeclarationId) => frontend.interfaceImplementors.get(declaration) ?? []
    },
    {
      forDeclaration: (declaration: DeclarationId) => (frontend.errorDeclarations.has(declaration) ? cppErrorNativeType : null)
    },
    request.dynamicFallback ?? false,
    frontend.dynamicFallbackTypes,
    frontend.dynamicFallbackCallables,
    frontend.dynamicWrittenTypes,
    // The copies of every generic class whose copies can differ in layout,
    // forwarded from the frontend's typing for the deriver to group into
    // physical classes (`physicalClassDeclarationOf`).
    { copiesOf: (declaration: DeclarationId) => frontend.classCopies.get(declaration) ?? [] }
  )
  // The backend's own registry is the default, not `empty`: a compilation that
  // asked for no registry is asking this compiler to use the target it has, and
  // handing it an empty one made every conversion an uninstalled capability
  // regardless of what the target could really do. A caller may still pass its
  // own -- that is what measuring a target with a capability removed looks like.
  // This projection depends only on the sealed graph and representation plan.
  // Build it before conversions so the C++ registry can certify structural
  // class-to-interface views from the same member table emission later uses.
  const declaredClasses = projectClasses({
    graph: frontend.graph,
    plan: representations.plan,
    deriver: representations.deriver,
    uninstantiable: frontend.uninstantiableClasses,
    staticFieldCarriers: representations.staticFieldCarriers
  })
  // `createCppTargetManifest` (targets/cpp/manifest.ts) is the permanent home
  // for every backend capability row, this one included, and it should move
  // there outright the next time that file is free to edit. The claim is not
  // provisional in the meantime: `bindingReference` (targets/cpp/emit-context.ts)
  // and the extern declarations `translation-unit.ts` renders both go through
  // one carrier-derived, uniform recipe for every ambient value binding, never
  // a per-declaration one, so this backend genuinely has the capability for
  // any ambient global a program names, not only the one that motivated it.
  // The spellings that render the host protocols, unioned here rather than in
  // the emitter, so a protocol's claim and its template are admitted by one
  // step over one set of plugins. A backend entry wins a collision: a plugin
  // may add a host the backend does not have, and may not redefine one it
  // does, for the same reason it cannot remove a capability row. Built before
  // the manifest because the manifest publishes this table's keys
  // (`hostMembers`) for certification to check host member reads against.
  // Listed, not generated: an iterator is not the `Iterable` the manifest
  // declares. The manifest reads the typeof operands before the ObjectTag ones
  // and derives nothing first, so the derivation order is unchanged.
  const typeofOperands: Representation[] = []
  for (const operation of frontend.graph.operations.values()) {
    if (operation.family !== 'computation' || operation.form !== 'typeof') continue
    const representation = typeofOperandRepresentationOf(operation, representations.plan, representations.deriver)
    if (representation !== undefined) typeofOperands.push(representation)
  }
  const objectTagOperands: Representation[] = []
  for (const operation of frontend.graph.operations.values()) {
    if (operation.family !== 'computation' || operation.operator !== 'ObjectTag') continue
    const representation = typeofOperandRepresentationOf(operation, representations.plan, representations.deriver)
    if (representation !== undefined) objectTagOperands.push(representation)
  }
  const lua = request.target === 'lua'
  const backend = lua
    ? createLuaTargetManifest(representations.plan, frontend.graph)
    : createCppTargetManifest(
        representations.plan,
        undefined,
        typeofOperands,
        coreHostMembers,
        objectTagOperands,
        new Map(plugins.flatMap((plugin) => [...(plugin.capabilities.hostInstanceTests ?? new Map<string, string>())])),
        hostPropertyPresence,
        hostStringPropertyPresence,
        hostNamedPropertyPresence
      )
  // A plugin's capabilities are unioned in, never allowed to remove a row. A
  // plugin installs a runtime of its own -- helpers the backend alone does not
  // carry -- but it cannot make the backend able to do less than it can, and a
  // merge that let it would turn preflight's answer into a negotiation.
  const manifest: TargetRuntimeManifest = lua
    ? backend
    : {
        ...backend,
        supportsExternalBindings: true,
        runtimeHelpers: union(
          backend.runtimeHelpers,
          plugins.flatMap((plugin) => [...plugin.capabilities.runtimeHelpers])
        ),
        propertyRecipes: union(
          backend.propertyRecipes,
          plugins.flatMap((plugin) => [...plugin.capabilities.propertyRecipes])
        ),
        // Claimed by CARRIER, not by declared name: the runtime type is the thing a
        // target either has or does not, and thirty-nine names resolving to
        // twenty-six carriers means twenty-six claims. A per-name claim set would
        // let two names for one runtime type be admitted separately and then
        // disagree, which is the whole failure the join key exists to prevent.
        nativeProtocols: union(backend.nativeProtocols, [
          ...plugins.flatMap((plugin) => [...plugin.capabilities.nativeProtocols]),
          ...(request.dynamicFallback ? ['FunctionConstructor@1'] : []),
          ...[...new Set([...nativeTypes.values(), ...[...nativeTypesByDeclaration.values()].map((row) => row.native)])].map(
            (carrier) => `${carrier}@1`
          )
        ]),
        hostInvocations: new Set(
          plugins.flatMap((plugin) => [...(plugin.capabilities.hostInvocations ?? new Map<string, HostConstructor>()).keys()])
        ),
        hostConstructors: union(
          backend.hostConstructors ?? new Set(),
          plugins.flatMap((plugin) => [...plugin.capabilities.hostConstructors.keys()])
        ),
        hostMembers: new Set(hostMembers.keys())
      }
  // The reflectable member list per protocol NAME, collected out of this
  // program's own host-protocol census (`frontend.hostProtocols`, keyed by
  // DECLARATION) rather than a table this file states -- see
  // `HostProtocolBinding.members`'s own comment for why the list has to come
  // from there. Two declarations could in principle bind the same protocol
  // name; the later one wins, which is the identical last-write precedence
  // every other table on `hosts` already takes for a collision.
  const intrinsicMembers = new Map(
    [...frontend.hostProtocols.values()].flatMap(({ protocol, members }) =>
      members
        ? [
            [
              protocol,
              members.filter(({ name }) => {
                const row = hostMembers.get(`${protocol}.${name}`)
                // This declaration describes a writable extension, not an initial own property.
                return row?.kind !== 'property' || !row.sidecar
              })
            ] as const
          ]
        : []
    )
  )
  // The construct half of the same union. There is no core table to merge on
  // top: the protocols this backend constructs itself (`Error`, `String`,
  // `Number`) are rendered by `hostInvocations` in `emit-host-invoke.ts`, whose
  // spellings depend on the call's own static types and so are code rather than
  // a template. A plugin row and a backend renderer for one protocol would be
  // two authorities, which is why the renderer is consulted only when no row
  // claims the protocol.
  const reactiveClassFields = new Map<DeclarationId, ReadonlySet<string>>(
    plugins.flatMap((plugin) => [...plugin.capabilities.reactiveClassFields])
  )
  // A host that lost a global to another host in this program states nothing
  // under it: its member paths would otherwise win the name-keyed union below
  // by plugin order alone. See `semantics/host-namespace-ownership.ts`.
  const ownedNamespaceEntries = <Value>(table: (plugin: (typeof plugins)[number]) => Iterable<readonly [string, Value]>) =>
    plugins.flatMap((plugin, index) => {
      const disowned = frontend.disownedHostNamespaceRoots[index]
      const entries = [...table(plugin)]
      return disowned?.size ? entries.filter(([path]) => !underHostNamespaceRoot(path, disowned)) : entries
    })
  const hosts: HostSpellings = {
    tstlPromiseFields: request.luaPromiseMode === 'tstl',
    tstlTables: request.luaTstlTables === true,
    members: hostMembers,
    nativeSingletonFieldReaders: new Set(plugins.flatMap((plugin) => [...(plugin.capabilities.nativeSingletonFieldReaders ?? [])])),
    propertyPresence: hostPropertyPresence,
    namedPropertyPresence: hostNamedPropertyPresence,
    stringPropertyPresence: hostStringPropertyPresence,
    intrinsicMembers,
    voidResults: new Set(plugins.flatMap((plugin) => [...plugin.capabilities.hostMemberVoidResults])),
    constructors: new Map(plugins.flatMap((plugin) => [...plugin.capabilities.hostConstructors])),
    invocations: new Map(
      plugins.flatMap((plugin) => [...(plugin.capabilities.hostInvocations == null ? [] : [...plugin.capabilities.hostInvocations])])
    ),
    instanceTests: new Map(
      plugins.flatMap((plugin) => [...(plugin.capabilities.hostInstanceTests == null ? [] : [...plugin.capabilities.hostInstanceTests])])
    ),
    // The language's own global functions (`parseInt`, `isNaN`, ...) unioned on
    // top of the plugins' the same way `hostMembers` is above, and with the same
    // precedence rule: a plugin may add a global the backend does not have, and
    // may not redefine one it does. They are ECMAScript's, present in every
    // conforming environment, so the backend is where they belong.
    arraySnapshotFunctions: new Set(
      plugins.flatMap((plugin) => [
        ...(plugin.capabilities.hostArraySnapshotFunctions == null ? [] : [...plugin.capabilities.hostArraySnapshotFunctions])
      ])
    ),
    nativeArrayFunctions: new Set(
      plugins.flatMap((plugin) => [
        ...(plugin.capabilities.hostNativeArrayFunctions == null ? [] : [...plugin.capabilities.hostNativeArrayFunctions])
      ])
    ),
    functions: new Map([...plugins.flatMap((plugin) => [...plugin.capabilities.hostFunctions]), ...coreHostFunctions]),
    // Unioned the same way, one table per question. Two plugins claiming the
    // same global would be two hosts claiming one name, which is a
    // configuration this compiler cannot resolve and does not pretend to: the
    // later row wins, exactly as it does for every other table here.
    namespaces: {
      roots: new Set(['Reflect', ...plugins.flatMap((plugin) => [...plugin.capabilities.hostNamespaces.roots])]),
      typeofs: new Map(ownedNamespaceEntries((plugin) => plugin.capabilities.hostNamespaces.typeofs)),
      methods: new Map([
        ['Reflect.get', { kind: 'path', text: 'gea::reflectGet', arguments: 'dynamic', result: 'dynamic' }],
        ['Reflect.set', { kind: 'path', text: 'gea::reflectSet', arguments: 'dynamic' }],
        ['Reflect.has', { kind: 'path', text: 'gea::reflectHas', arguments: 'dynamic' }],
        ['Reflect.deleteProperty', { kind: 'path', text: 'gea::reflectDelete', arguments: 'dynamic' }],
        [
          'Reflect.getOwnPropertyDescriptor',
          { kind: 'path', text: 'gea::reflectOwnDescriptor', arguments: 'dynamic', result: 'dynamic', freshResult: true }
        ],
        // The key-array carrier belongs to this call's native recipe; there
        // is no single runtime function ABI to materialize for this template.
        ['Reflect.ownKeys', { kind: 'template', emit: 'gea::reflectOwnKeys({arg0})' }],
        ['Reflect.construct', { kind: 'path', text: 'gea::reflectConstruct', arguments: 'dynamic', result: 'dynamic' }],
        ...ownedNamespaceEntries((plugin) => plugin.capabilities.hostNamespaces.methods)
      ]),
      properties: new Map(ownedNamespaceEntries((plugin) => plugin.capabilities.hostNamespaces.properties)),
      propertySetters: new Map(ownedNamespaceEntries((plugin) => plugin.capabilities.hostNamespaces.propertySetters))
    },
    singletons: new Set(plugins.flatMap((plugin) => [...plugin.capabilities.hostSingletons])),
    preambles: new Map(plugins.flatMap((plugin) => [...plugin.capabilities.hostPreambles])),
    includes: new Map(plugins.flatMap((plugin) => [...plugin.capabilities.nativeIncludes])),
    // One answer, not a union: a fragment is one node, so two hosts that both
    // had one would be two hosts claiming one syntax. The last plugin to state
    // one wins, exactly as the later row wins in every table above, and a
    // configuration with none leaves fragments refused by name.
    fragment: plugins.reduce<string | null>((claimed, plugin) => plugin.capabilities.elementFragment ?? claimed, null),
    // Unioned like every other table here, and read AFTER `runFrontend` above
    // has finished: a plugin fills this one while normalizing (a class
    // declaration is not known before the program is read), and shares the
    // live map rather than a copy, so flattening it here sees the whole
    // answer. See `PluginCapabilities.reactiveClassFields`.
    reactive: {
      // Narrowed in place after call dispatch, once the lowered program can say
      // which gated fields it changes -- see `mutatedClassFieldsOf` below.
      fields: reactiveClassFields,
      // One answer, not a union, for the same reason `fragment` is one: a field
      // is held in one cell type. The last plugin to state one wins, and a
      // configuration with none leaves every field a plain member.
      cell: plugins.reduce<string | null>((claimed, plugin) => plugin.capabilities.nativeReactiveCell ?? claimed, null),
      // Unioned rather than last-wins, unlike `cell`: two plugins each naming a
      // header is two headers a unit needs, not a disagreement about one.
      cellPreamble: [...new Set(plugins.flatMap((plugin) => [...plugin.capabilities.nativeReactiveCellPreamble]))],
      // Empty here, filled by `translation-unit.ts`: the answer is read off the
      // lowered IR, which does not exist yet at this point in the pipeline.
      dependencies: new Map<FunctionId | RegionId, readonly ReactiveDependency[]>(),
      nodeDependencies: new Map<FunctionId | RegionId, readonly ReactiveDependency[]>(),
      projections: new Map<FunctionId | RegionId, ReactiveDependency>(),
      revisions: new Map<string, ReadonlySet<string>>(),
      celled: new Map<string, ReadonlySet<string>>(),
      boundRecordFields: new Map<string, ReadonlySet<string>>(),
      revisionBoundRecordFields: new Map<string, ReadonlySet<string>>()
    }
  }
  stage('representations')
  const preflight = runPreflight({ semanticGraph: frontend.graph, representationPlan: representations.plan, manifest })
  stage('preflight')
  const diagnostics = sweepDiagnostics({
    graph: frontend.graph,
    representations,
    preflight,
    frontend: [...frontend.checkerDiagnostics, ...frontend.intrinsicProtocolDiagnostics],
    locationOfNode: frontend.locationOfNode
  })

  // The ABI projection runs after preflight and before any body lowers:
  // a body reads its own frame, and a frame that is decided per body is a frame
  // two bodies can disagree about.
  const abis = projectAbis({
    graph: frontend.graph,
    plan: representations.plan,
    deriver: representations.deriver,
    locationOfDeclaration: frontend.locationOfDeclaration
  })
  const placements = projectBindingPlacements({
    graph: frontend.graph,
    plan: representations.plan,
    externals: frontend.externalBindings,
    absentBindings: frontend.absentBindings,
    externalFiles: frontend.externalBindingFiles,
    // `NaN`/`Infinity` and `parseInt`/`parseFloat`/`isNaN`/`isFinite`, unioned
    // on top of the plugins' tables by the same rule as `hosts` above. Without
    // them these names fall through to the ordinary external-cell case, and the
    // unit declares an `extern` for a symbol no object file defines.
    hostConstants: new Map([...plugins.flatMap((plugin) => [...plugin.capabilities.nativeConstants]), ...coreHostConstants]),
    // Per-declaration-file, unioned the same way `hostFunctionsByDeclaration`
    // is: each plugin's own table is keyed by ITS declaration files, so a
    // union of the per-plugin maps cannot let one plugin's file collide with
    // another's.
    hostConstantsByDeclaration: hostDeclarationFileTable(plugins.flatMap((plugin) => [...plugin.capabilities.hostConstantsByDeclaration])),
    hostFunctions: new Map([...plugins.flatMap((plugin) => [...plugin.capabilities.hostFunctions]), ...coreHostFunctions]),
    hostFunctionsByDeclaration: hostDeclarationFileTable(plugins.flatMap((plugin) => [...plugin.capabilities.hostFunctionsByDeclaration])),
    // The backend's own table, unioned in the same way `coreHostMembers` is
    // above and for the same reason: `btoa`/`encodeURIComponent` are language
    // builtins, so a plugin row for one would make an ECMAScript global
    // conditional on which host is installed. Passed separately rather than
    // merged into `hostFunctions`, because the two are admitted differently --
    // see `BindingPlacementInput.coreGlobalFunctions`.
    coreGlobalFunctions,
    coreGlobalClasses,
    coreGlobalSingletons,
    standardLibraryExternals: frontend.standardLibraryBindings,
    hostNamespaces: hosts.namespaces,
    hostNamespaceRootsByDeclaration: hostDeclarationFileTable(
      plugins.flatMap((plugin) => [...plugin.capabilities.hostNamespaceRootsByDeclaration])
    ),
    hostNamespaceBindings: frontend.hostNamespaceBindings,
    exactHostNamespaceNames: new Set(
      plugins.flatMap((plugin, index) =>
        (plugin.capabilities.hostNamespaceRootDeclarations ?? [])
          .map((row) => row.declarationName)
          .filter((name) => !frontend.disownedHostNamespaceRoots[index]?.has(name))
      )
    ),
    hostSingletons: hosts.singletons,
    hostSingletonsByDeclaration: hostDeclarationFileTable(
      plugins.flatMap((plugin) => [...plugin.capabilities.hostSingletonsByDeclaration])
    ),
    hostSingletonBindings: frontend.hostSingletonBindings
  })
  stage('diagnostics+abi')
  const slotHooks = plugins.flatMap((plugin) => (plugin.slotOf ? [plugin.slotOf] : []))
  slotHooks.push(numericGlobalSlot(frontend.standardLibraryBindings))
  if (lua) slotHooks.push(numericUpdateSlot)
  const slotsForClasses = (classes: ReadonlyMap<DeclarationId, ClassLayout>) =>
    createSlotCensus({
      graph: frontend.graph,
      plan: representations.plan,
      deriver: representations.deriver,
      abis: abis.abis,
      constructs: abis.constructs,
      callableOrigins: abis.callableOrigins,
      classes,
      placements,
      hostMembers,
      hostIntrinsicProtocols: new Set(hosts.intrinsicMembers.keys()),
      hostMethodAliasDeclarations: hostMethodAliasDeclarations(frontend.graph, representations.plan, representations.deriver, hostMembers),
      slotHooks,
      nativeCallableData: representations.nativeCallableData
    })
  const nativeClassStorage = projectNativeClassStorage(
    declaredClasses,
    representations.deriver,
    nativeClassFieldUsesOf(frontend.graph, representations.plan, representations.deriver, declaredClasses, slotsForClasses(declaredClasses))
  )
  const classes = new Map(
    [...declaredClasses].map(([declaration, layout]) => {
      const nativeStorage = nativeClassStorage.get(declaration)
      return [declaration, nativeStorage === undefined ? layout : { ...layout, nativeStorage }]
    })
  )
  const conversionRegistry = lua
    ? createLuaConversions(
        frontend.graph,
        frontend.wellKnownSymbols,
        representations.deriver,
        representations.plan.selected.values(),
        classes
      )
    : (request.conversionRegistry ??
      // No heritage policy: a `class-ref` carrier now STATES its own ancestors
      // (`representation/model.ts`), so the upcast/downcast admissions read the
      // fact off the carrier instead of asking a second authority for it.
      createCppConversionRegistry(
        recordLayoutPolicyOf(representations.deriver, classes, frontend.wellKnownSymbols, (callable) => abis.abis.get(callable) ?? null)
      ))
  // Inline constants have no published result in the plan, but lowering
  // still converts them when they enter a merge or another typed slot. Listed
  // rather than generated, like the manifest's operands: the graph reads them
  // first, before deriving anything itself.
  const constantOperands: Representation[] = []
  for (const operation of frontend.graph.operations.values()) {
    for (const operand of operation.operands) {
      if (operand.source.kind === 'constant') constantOperands.push(representations.deriver.derive(operand.type))
    }
  }
  const conversions = buildConversionGraph(representations.plan, conversionRegistry, constantOperands)
  const conversionCensus = createConversionNodes({ registry: conversionRegistry, nodes: conversions.nodes })
  // A build stops here once no translation unit can come out of it
  // (`CompilationRequest.stopWhenUnemittable`): a sweep that is not clean
  // mints no certificate, and a blocked body leaves the program incomplete,
  // so every later stage -- minutes and most of the heap on a large program --
  // could only add rows to a report the build already fails on.
  const unemittable = (loweringBlockers: readonly IrLoweringBlocker[]): CompilationResult => {
    stage('stopped')
    return {
      dynamicFallback: {
        enabled: request.dynamicFallback ?? false,
        valueCount: [...representations.plan.selected.values()].filter(
          (value) => value.kind === 'dynamic' && value.reason === 'opt-in-fallback'
        ).length
      },
      locationOfNode: frontend.locationOfNode,
      locationOfDeclaration: frontend.locationOfDeclaration,
      textOfNode: frontend.textOfNode,
      graph: frontend.graph,
      sourceFileNames: frontend.sourceFileNames,
      sourcePreparations: frontend.sourcePreparations,
      representations,
      manifest,
      preflight,
      certificate: null,
      ...(extensionDiagnostics.length ? { luaExtensionDiagnostics: extensionDiagnostics } : {}),
      ...(frontend.luaSyntaxDiagnostics?.length ? { luaSyntaxDiagnostics: frontend.luaSyntaxDiagnostics } : {}),
      ...(receiverDiagnostics.length ? { luaReceiverDiagnostics: receiverDiagnostics } : {}),
      diagnostics,
      uninstalledFamilies: frontend.uninstalledFamilies,
      censusAccounting: frontend.censusAccounting,
      cellFacts: frontend.cellFacts,
      conversionNodes: conversions.nodes,
      conversionCensus,
      source: null,
      units: [],
      loweringBlockers,
      certification: null,
      refusals: refusalsOf(censusRefusalsOf(frontend.censusRefusals), abis.blocked, loweringBlockers, [], []),
      slotDrift: [],
      printerDrift: [],
      abiBlockers: abis.blocked,
      emissionRefusals: [],
      artifacts: plugins.flatMap((plugin) => (plugin.writeArtifacts ? [plugin.writeArtifacts] : [])),
      generatedSupportIncludes: [...new Set(plugins.flatMap((plugin) => plugin.capabilities.generatedSupportIncludes))].sort(),
      projection: {
        abis: abis.abis,
        constructs: abis.constructs,
        callableOrigins: abis.callableOrigins,
        classes,
        placements,
        slotHooks
      },
      emissionRepresentations: null,
      reflection: null,
      irBodies: null,
      physicalClasses: null
    }
  }
  if (request.stopWhenUnemittable && !diagnostics.clean) return unemittable([])
  // Lowering runs on the plan's verdict alone. An uncertified program lowers
  // too, so its refusals are rows beside preflight's rather than a stage that
  // never ran; only emission waits for the certificate (see the header).
  // Every pass from here to certification rebuilds the bodies it is handed, so
  // each generation is a whole copy of the program's IR. `compile` runs in one
  // interpreted frame, which keeps every local it names until it returns, so a
  // generation held by a `const` lived through every later stage: nine copies
  // at certification on a large program. Each generation is therefore a `let`,
  // dropped once the next one is built, and the long-lived results (`lowered`,
  // `shaken`) keep only their facts, not their bodies.
  // Every step that consumes a generation runs through `inFrame`, reading the
  // generation from this frame's context instead of taking it as an argument
  // here: argument and literal registers of `compile`'s own frame outlive the
  // call they were made for, and one of them kept the pre-shake generation
  // alive through certification -- the compile's heap floor.
  const inFrame = <T>(step: () => T): T => step()
  const loopSources = frontend.luaStatements ? new Map<IrBlockId, NodeId>() : undefined
  function luaOperationNode(op: IrOperation) {
    if (op.lineage !== null) return nodeOfOperation(operationOfResult(op.lineage))
    return op.kind === 'jump' ? loopSources?.get(op.target) : undefined
  }
  let loweredProgram = diagnostics.planClean
    ? lowerToIr({
        graph: frontend.graph,
        ...(loopSources
          ? {
              onLoopHeader: (header, operation) => {
                loopSources.set(header, nodeOfOperation(operation))
              }
            }
          : {}),
        ...(frontend.cyclicEsm ? { cyclicModuleOrder: frontend.moduleOrder } : {}),
        plan: representations.plan,
        deriver: representations.deriver,
        abis: abis.abis,
        unenteredCallableBodies: frontend.unenteredCallableBodies,
        unallocatedCallableBodies: frontend.unallocatedCallableBodies,
        constructs: abis.constructs,
        callableOrigins: abis.callableOrigins,
        callableOwnPropertyWrites: abis.callableOwnPropertyWrites,
        functionPrototypePropertyWrites: abis.functionPrototypePropertyWrites,
        abiBlockers: new Map(abis.blocked.map((blocker) => [blocker.functionId, blocker.reason])),
        classes,
        slots: slotsForClasses(classes),
        conversions: conversionCensus,
        plugins
      })
    : null

  const lowered = loweredProgram && { blocked: loweredProgram.blocked, slotDrift: loweredProgram.slotDrift }
  forgetRecordViewPlans()
  forgetRecordRecastAnswers()
  stage('lowering')
  // A partially lowered program renders a partially correct file, which is
  // worse than rendering none: the missing half is invisible in the output.
  // So text is produced only when every body lowered, and the blockers travel
  // back either way so the caller can say which ones did not.
  const complete = lowered !== null && lowered.blocked.length === 0
  if (request.stopWhenUnemittable && !complete) return unemittable(lowered?.blocked ?? [])
  // A generator whose formals need real work (a default, or a destructured
  // pattern) was lowered as one body with a marker `ir/lower.ts` left on it
  // (`IrBody.generatorPrologueBoundary`); this carves that one body into the
  // ordinary/coroutine pair ECMA-262's own timing needs -- see
  // `ir/generator-split.ts`. Run once here, after lowering and before both
  // consumers of the body list, so the shaker and the emitter agree on which
  // bodies -- and which placements, since a bridged cell mints its own -- the
  // program actually has.
  let split = complete && loweredProgram ? inFrame(() => splitGeneratorBodies(loweredProgram!.bodies, placements)) : null
  let splitBodies: ReadonlyMap<PhysicalBodyId, IrBody> | null = inFrame(
    () => split?.bodies ?? loweredProgram?.bodies ?? new Map<PhysicalBodyId, IrBody>()
  )
  const splitPlacements = inFrame(() => split?.placements ?? placements)
  loweredProgram = null
  split = null
  // Pruning is per body, and a body lowering blocked on is absent rather than
  // half built, so an incomplete program is pruned too. Gating it on
  // `complete` certified the proven-dead arms of every OTHER body whenever one
  // body blocked: a guarded `this.flag && ...` write of a field's only value,
  // `null`, into a `Buffer` slot was refused as a missing conversion exactly
  // while an unrelated file's lowering was blocked, and vanished whenever it
  // was not.
  stage('generator-split')
  let provenPruned: { bodies: ReadonlyMap<PhysicalBodyId, IrBody>; slotDrift: readonly SlotDrift[] } | null = inFrame(() =>
    lowered ? pruneProvenBranches(splitBodies!, frontend.graph, lowered.slotDrift) : { bodies: splitBodies!, slotDrift: [] }
  )
  splitBodies = null
  const prunedSlotDrift = inFrame(() => provenPruned!.slotDrift)
  // Run after the set rewrite so a body it left alone is still judged on its own;
  // the copy elision needs the placements to prove its cell is frame-local.
  //
  // One statement per pass, each overwriting `bodies`, and never one nested
  // call expression: a nested call parks every inner result in a register of
  // this closure's interpreted frame, and those registers stay live until the
  // closure returns, so the outermost pass ran with all eight earlier
  // generations of the program's IR still reachable. The order the passes and
  // their other arguments are evaluated in is the nested expression's own.
  let prunedBodies: ReadonlyMap<PhysicalBodyId, IrBody> | null = inFrame(() => {
    let bodies = provenPruned!.bodies
    provenPruned = null
    bodies = threadShortCircuitJoins(bodies)
    bodies = reuseFieldReads(bodies, classes, representations.deriver)
    bodies = rewriteLiteralSetMembership(bodies)
    bodies = elideReadOnlySpreadCopies(bodies, splitPlacements, representations.deriver)
    // The two literal-taking passes run in frames of their own: a literal's
    // register here would outlive its call, pinning the generation it carries
    // through every later pass.
    bodies = inFrame(() =>
      publishNativeCallablePrivateSlots({
        bodies,
        placements: splitPlacements,
        conversions: conversionCensus,
        deriver: representations.deriver,
        classes,
        graph: frontend.graph
      })
    )
    bodies = inFrame(() =>
      publishNativeCallableDataSlots({
        bodies,
        placements: splitPlacements,
        conversions: conversionCensus,
        deriver: representations.deriver,
        classes,
        calleeRendering: slotsForClasses(classes).input,
        graph: frontend.graph,
        nativeCallableData: representations.nativeCallableData,
        programConversions: null
      })
    )
    bodies = publishNativeHostMethodReads(bodies, slotsForClasses(classes).input, hosts.members)
    return publishLogicalReceivers(bodies, splitPlacements, classes, conversionCensus, representations.deriver, hosts)
  })
  stage('prune')
  // What the entry can reach, computed once over the whole lowered program.
  //
  // Placed here rather than inside emission because emission is a renderer:
  // which bodies a program HAS is a question about the program, and the answer
  // has to be the same one every artifact of the unit is built from -- the
  // capture index, the reactive dependencies, the forward signatures and the
  // thunks all read the body list, and two of them disagreeing about it is a
  // symbol declared and never defined. See `ir/shake.ts` for the rules and for
  // why the cut is after lowering rather than before it.
  let shakeResult =
    complete && lowered
      ? inFrame(() =>
          shakeProgram({
            exposeInstanceMembers: lua,
            preserveReceiverReads: lua && request.luaSourceMap === true && request.luaPreserveLocals === true,
            ...(frontend.entryExports
              ? {
                  entryExportCells: [
                    ...frontend.entryExports.values(),
                    ...(frontend.debugCells ?? []),
                    ...(frontend.entryExportAssignment ? [frontend.entryExportAssignment] : []),
                    ...[...(frontend.entryNamespaces?.values() ?? [])].flatMap((members) => [...members.values()])
                  ]
                }
              : {}),
            bodies: prunedBodies!,
            placements: splitPlacements,
            classes,
            unobservedClasses: frontend.unobservedClasses,
            conversions: conversionCensus,
            deriver: representations.deriver,
            trackedRecordAllocations: new Set(
              [...frontend.graph.operations.values()].flatMap((operation) => {
                if (operation.family === 'property' && operation.nativeOwnSlot?.sealedOrdinaryRead)
                  return operation.nativeOwnSlot.roots.map(({ allocation }) => allocation)
                if (operation.family !== 'invocation' || !operation.nativeOwnAssignment) return []
                const copy = operation.nativeOwnAssignment
                const donors = copy.sources.flatMap((source) => source.roots)
                const values = [...donors, ...copy.targetSlots].flatMap((root) => root.slots.flatMap((slot) => slot.values))
                return [
                  ...donors.map((root) => root.allocation),
                  ...values.flatMap((value) => {
                    const origin = nativeOwnAssignmentNestedAllocationOf(frontend.graph, value)
                    return origin === null ? [] : [origin]
                  })
                ]
              })
            ),
            // A computed class read keeps only methods the C++ callable
            // conversion authority can actually publish at that read's ABI.
            // Passing the question in keeps the generic IR shaker free of C++
            // spellings while making pruning and emission share one answer.
            computedMethodCanFill: (callable, target) => {
              const abi = abis.abis.get(callable)
              // A read the checker typed `any` boxes whatever method the key
              // selects; the boxing conversion is the same authority, asked
              // against the `dynamic` carrier.
              if (abi === undefined || (target.kind !== 'function-value-dispatch' && target.kind !== 'dynamic')) return false
              const source = { kind: 'function-value-dispatch' as const, abi }
              const node = conversionCensus.nativeMethodFor(source, target) ?? conversionCensus.nodeFor(source, target)
              return [...recipeClosureOf([node], conversionCensus.nodeById).values()].every(
                (recipe) => conversionCensus.nodeById(recipe.id) === recipe && isMaterializable(recipe.capability)
              )
            }
          })
        )
      : null
  // An incomplete program has no shaken list, so it certifies the pruned one.
  if (shakeResult) prunedBodies = null
  const executableSlotDrift = inFrame(() => {
    if (!shakeResult || shakeResult.refused !== null || shakeResult.droppedBodies === 0 || prunedSlotDrift.length === 0)
      return prunedSlotDrift
    // A drift row can outlive the entire block that recorded it. Follow the
    // same physical block inventory as emission, keeping every surviving row.
    const pending = new Set(prunedSlotDrift.map((row) => row.block))
    const live = new Set<IrBlockId>()
    for (const body of shakeResult.bodies.values()) {
      for (const block of body.blockOrder) {
        if (pending.delete(block)) live.add(block)
      }
      if (pending.size === 0) return prunedSlotDrift
    }
    return prunedSlotDrift.filter((row) => live.has(row.block))
  })
  let shakenBodies = inFrame(() => shakeResult?.bodies ?? null)
  // Named field by field rather than spread and overwritten: a spread copy
  // would first hold the body map in a slot typed `null`.
  const shaken = inFrame(
    () =>
      shakeResult && {
        bodies: null,
        classes: shakeResult.classes,
        unreferencedCells: shakeResult.unreferencedCells,
        droppedBodies: shakeResult.droppedBodies,
        droppedOperations: shakeResult.droppedOperations,
        retiredRecordAllocations: shakeResult.retiredRecordAllocations,
        refused: shakeResult.refused
      }
  )
  shakeResult = null
  stage('shake')
  // Which cells a closure captures, and whether a captured cell is boxed
  // (a program fact, so it belongs to the IR), computed once here from the
  // FINAL, shaken body set -- not the pre-shake one `split` produced -- so a
  // relay edge through a callable `shakeProgram` removed as dead cannot
  // widen a surviving owner's environment past what
  // `targets/cpp/captures.ts` used to compute from this same, already-shaken
  // list at render time. `renderTranslationUnit` reads the published fact
  // off each body instead of re-deriving it from a fresh walk.
  //
  // The shaken generation is spent once its capture facts are published:
  // every later reader took `dispatchedBodies ?? shakenBodies`, and the first
  // is set whenever the second is, so holding it kept a whole generation of
  // the program's IR alive through every call/reflection round.
  const captureFactsOf = (): ReadonlyMap<PhysicalBodyId, IrBody> =>
    publishCaptureFacts(
      shakenBodies!,
      splitPlacements,
      recordAccessorBodiesOf([...representations.plan.selected.values()], representations.deriver),
      new Map([...instanceReceiverBodyOwnersOf(shaken!.classes), ...instanceMethodOwnersOf(shaken!.classes)])
    )
  let captureFacts = shakenBodies ? captureFactsOf() : null
  shakenBodies = null
  // `CallOperation.target` (a fact moved out of the target): which
  // FunctionId a call's callee resolves to statically, so the target reads a
  // fact instead of re-deriving it from a whole-unit capture index at render
  // time. This is the SAME rewrite-after-the-shake step captures itself
  // needed, applied to operations rather than bodies
  // (`ir/generator-split.ts`'s pattern, `ir/call-dispatch.ts`) -- it has to
  // run here because the capture-freedom test every branch of the target
  // bottoms out in (`IrBody.facts`) does not exist until `captureFacts`
  // above has published it, and every `call` operation was already built by
  // `lowerToIr`, long before that.
  //
  // The dispatchability verdict this needs for its `virtual` branch
  // (`projection/dispatch.ts`'s `virtualDispatchVerdictOf`) is computed here
  // from `shaken.classes` -- the SAME, already-pruned layout map
  // `renderTranslationUnit` is handed below -- so this pass and
  // `translation-unit.ts`'s own (separate, render-time) call to the same
  // pure function can never disagree: both read the identical classes,
  // ABIs, capture facts and conversion census.
  stage('captures')
  const bodyFactsBySourceOwner = new Map(
    captureFacts ? [...captureFacts.values()].map((body) => [String(body.sourceOwner), body.facts] as const) : []
  )
  const capturesNothingOf = (callable: FunctionId): boolean => capturesNothing(bodyFactsBySourceOwner.get(String(callable)))
  const dispatchVerdict = shaken
    ? virtualDispatchVerdictOf(shaken.classes, (callable) => abis.abis.get(callable) ?? null, capturesNothingOf, conversionCensus)
    : null
  const adapterBoundaries = dispatchVerdict?.families.flatMap((verdict) => verdict.protocolBoundaries ?? []) ?? []
  let nativeProgramConversions: readonly ProgramConversionRecipe[] | undefined
  // Method provenance follows the exact adapter entries a Get will execute.
  // Publish those recipes before settling dispatch, then publish again after
  // the final rewrites so certification authenticates the operations printed.
  // Each pass below rebuilds every body, so the chain is a sequence of
  // assignments rather than one nested expression: nested, every intermediate
  // generation stays in an argument or object-literal register of this frame
  // until the outermost call returns -- nine copies of the program's IR alive
  // at once, inside a round that is already the compile's peak.
  //
  // Handed a taker rather than the generation itself, and run as one frame
  // from the conversion recipes on: an argument stays in the caller's
  // register until that frame returns, so the generation a caller handed in,
  // or held between two of these steps, lived through every pass after it.
  const publishNativeOperationFacts = (
    take: () => ReadonlyMap<PhysicalBodyId, IrBody>,
    operationClasses: ReadonlyMap<DeclarationId, ClassLayout>,
    loopPlanning: 'provisional' | 'with-program-constants'
  ): ReadonlyMap<PhysicalBodyId, IrBody> => {
    const calleeRendering = slotsForClasses(operationClasses).input
    // Taken into `bodies` first, not passed inline: an inline call's result
    // sits in a register of this frame that nothing below is sure to
    // overwrite, which would pin the generation through every pass here.
    let bodies = take()
    bodies = keepUnchangedBodies(bodies, discardUnreadCallResults(bodies))
    bodies = keepUnchangedBodies(
      bodies,
      publishConversionRecipes({
        calleeRendering,
        loopPlanning,
        wellKnownSymbols: frontend.wellKnownSymbols,
        bodies,
        placements: splitPlacements,
        classes: operationClasses,
        abis: abis.abis,
        deriver: representations.deriver,
        conversions: conversionCensus,
        hosts
      })
    )
    bodies = keepUnchangedBodies(
      bodies,
      publishNativeCallablePrivateSlots({
        bodies,
        placements: splitPlacements,
        conversions: conversionCensus,
        deriver: representations.deriver,
        classes: operationClasses,
        graph: frontend.graph
      })
    )
    bodies = keepUnchangedBodies(
      bodies,
      publishNativeCallableDataSlots({
        bodies,
        placements: splitPlacements,
        conversions: conversionCensus,
        deriver: representations.deriver,
        classes: operationClasses,
        calleeRendering: slotsForClasses(operationClasses).input,
        graph: frontend.graph,
        nativeCallableData: representations.nativeCallableData,
        programConversions: nativeProgramConversions ?? null
      })
    )
    bodies = keepUnchangedBodies(
      bodies,
      publishNativeObjectDataSlots({
        bodies,
        placements: splitPlacements,
        conversions: conversionCensus,
        deriver: representations.deriver,
        graph: frontend.graph
      })
    )
    bodies = keepUnchangedBodies(
      bodies,
      publishNativeOwnAssignments({
        bodies,
        graph: frontend.graph,
        deriver: representations.deriver,
        conversions: conversionCensus,
        placements: splitPlacements,
        selected: representations.plan.selected,
        calleeRendering: slotsForClasses(operationClasses).input,
        ...(shaken?.retiredRecordAllocations ? { retiredRecordAllocations: shaken.retiredRecordAllocations } : {})
      })
    )
    bodies = keepUnchangedBodies(
      bodies,
      publishNativeArrayDescriptorSnapshots({
        bodies,
        placements: splitPlacements,
        classes: operationClasses,
        conversions: conversionCensus,
        deriver: representations.deriver,
        calleeRendering: slotsForClasses(operationClasses).input
      })
    )
    bodies = keepUnchangedBodies(
      bodies,
      publishNativeFieldViewFacts({
        bodies,
        graph: frontend.graph,
        placements: splitPlacements,
        classes: operationClasses,
        conversions: conversionCensus,
        deriver: representations.deriver,
        ...(shaken?.retiredRecordAllocations ? { retiredRecordAllocations: shaken.retiredRecordAllocations } : {}),
        ...(nativeProgramConversions ? { programConversions: nativeProgramConversions } : {})
      })
    )
    bodies = keepUnchangedBodies(
      bodies,
      publishNativeDataDefinitions({
        bodies,
        classes: operationClasses,
        deriver: representations.deriver,
        conversions: conversionCensus,
        graph: frontend.graph,
        calleeRendering: slotsForClasses(operationClasses).input
      })
    )
    // In its own frame: the literal it is handed would otherwise stay in a
    // register here, pinning the generation before it through the last pass.
    bodies = keepUnchangedBodies(
      bodies,
      inFrame(() =>
        publishNativeAccessorDefinitions({
          bodies,
          graph: frontend.graph,
          abis: abis.abis,
          conversions: conversionCensus,
          calleeRendering: slotsForClasses(operationClasses).input
        })
      )
    )
    return keepUnchangedBodies(
      bodies,
      publishLogicalReceivers(bodies, splitPlacements, operationClasses, conversionCensus, representations.deriver, hosts)
    )
  }
  let dispatchedBodies = captureFacts
  captureFacts = null
  const takeDispatched = (): ReadonlyMap<PhysicalBodyId, IrBody> => {
    const taken = dispatchedBodies!
    dispatchedBodies = null
    return taken
  }
  // Every step of the call/reflection rounds below runs in a frame of its own
  // and reads the current generation from `dispatchedBodies` rather than
  // taking it as an argument: argument and literal registers of `compile`'s
  // own frame outlive the call they were made for, and each kept a generation
  // of the program's IR -- or an array or iterator over one -- alive through
  // every later round and on into certification.
  const dispatchRound = (exposure: ReflectionExposure | undefined): void => {
    const started = stageStartedAt ? performance.now() : null
    const recipes = publishNativeOperationFacts(takeDispatched, shaken!.classes, 'provisional')
    const published = stageStartedAt ? performance.now() : null
    if (started !== null && published !== null) process.stderr.write(`[DISPATCH] native-facts ${(published - started).toFixed(0)}ms\n`)
    dispatchedBodies = keepUnchangedBodies(
      recipes,
      fillCallDispatchTargets(
        recipes,
        splitPlacements,
        shaken!.classes,
        (callable) => abis.abis.get(callable) ?? null,
        capturesNothingOf,
        dispatchVerdict!,
        representations.deriver,
        conversionCensus,
        exposure
      )
    )
    if (published !== null) process.stderr.write(`[DISPATCH] fill-targets ${(performance.now() - published).toFixed(0)}ms\n`)
  }
  if (dispatchedBodies && shaken && dispatchVerdict) dispatchRound(undefined)
  stage('call-dispatch')
  // A component field a template reads is a cell only if the program can
  // change it after construction (`PluginCapabilities.mutationGatedReactiveClassFields`).
  // Decided on the final bodies, before any struct renders, so every reader of
  // `hosts.reactive.fields` downstream sees one answer.
  if (dispatchedBodies && shaken) {
    const gated = new Map<DeclarationId, ReadonlySet<string>>(
      plugins.flatMap((plugin) => [
        ...(plugin.capabilities.mutationGatedReactiveClassFields ?? new Map<DeclarationId, ReadonlySet<string>>())
      ])
    )
    if (gated.size > 0) {
      const changed = mutatedClassFieldsOf(dispatchedBodies.values(), shaken.classes, gated)
      for (const [owner, keys] of gated) {
        const stated = reactiveClassFields.get(owner)
        if (stated === undefined) continue
        const kept = new Set([...stated].filter((key) => !keys.has(key) || changed.get(owner)?.has(key) === true))
        if (kept.size === 0) reactiveClassFields.delete(owner)
        else reactiveClassFields.set(owner, kept)
      }
    }
  }
  // Physical emission dependencies come from the final program. The sealed
  // plan stays intact as carrier authority and as the incomplete-shake fallback.
  const resolveClassRef = physicalClassInstanceResolverOf(
    shaken?.classes ?? classes,
    frontend.graph.structuralTypes,
    representations.deriver
  )
  const emissionRepresentationsOf = (): ReturnType<typeof publishEmissionRepresentationsOf> =>
    publishEmissionRepresentationsOf({
      bodies: dispatchedBodies!,
      placements: splitPlacements,
      classes: shaken!.classes,
      resolveClassRef,
      deriver: representations.deriver,
      conversions: conversionCensus,
      omitGlobals: shaken!.unreferencedCells,
      complete: shaken!.refused === null,
      fallbackRoots: [...representations.plan.selected.values()]
    })
  let emissionRepresentations = shaken ? emissionRepresentationsOf() : undefined
  stage('emission-carriers')
  // Candidate native reads become executable only after the one reflection
  // census proves their layouts stay closed across the reachable program.
  // Keep the existing stage timer intact so totals stay comparable with
  // earlier builds. The sub-timers do not trigger another GC or snapshot.
  const reflectionPart = <T>(name: string, run: () => T): T => {
    if (!stageStartedAt) return run()
    const start = performance.now()
    const value = run()
    process.stderr.write(`[REFLECTION] ${name} ${(performance.now() - start).toFixed(0)}ms\n`)
    return value
  }
  let reflectionAnalysis = shaken ? createReflectionAnalysis(shaken.classes, representations.deriver) : null
  const firstReflectionOf = (): ReflectionExposure =>
    reflectionAnalysis!([...dispatchedBodies!.values()], {
      representations: emissionRepresentations?.representations ?? [...representations.plan.selected.values()],
      wellKnownSymbols: frontend.wellKnownSymbols,
      physicalClasses: physicalClassLayoutsOf(
        shaken!.classes,
        emissionRepresentations?.representations ?? [...representations.plan.selected.values()]
      ).layouts,
      placements: splitPlacements,
      conversions: conversionCensus,
      adapterBoundaries,
      trace: request.includeIr === true,
      shakeComplete: shaken!.refused === null && emissionRepresentations?.complete === true
    })
  let reflection = shaken ? reflectionPart('exposure', firstReflectionOf) : undefined
  // Closed containers can transport callable records through their native
  // fields. Newly authenticated calls can close further containers. Grow the
  // same call/reflection censuses to a fixed point before ownership or emission
  // consumes either publication; no printer derives this provenance.
  if (shaken && dispatchedBodies && reflection && dispatchVerdict) {
    const closedFactsOf = (): number => {
      let count = 0
      for (const body of dispatchedBodies!.values())
        for (const block of body.blocks.values())
          for (const operation of block.operations)
            if (
              operation.kind === 'get' || operation.kind === 'binding-read'
                ? operation.closedCallable !== undefined
                : operation.kind === 'call' && operation.closedCallee !== undefined
            )
              count++
      return count
    }
    let count = closedFactsOf()
    const programRecipesOf = (exposure: ReflectionExposure): readonly ProgramConversionRecipe[] =>
      publishProgramConversionRecipes({
        bodies: [...dispatchedBodies!.values()],
        classes: shaken.classes,
        deriver: representations.deriver,
        conversions: conversionCensus,
        reflection: exposure,
        representations: emissionRepresentations?.representations ?? [...representations.plan.selected.values()]
      })
    const nextReflectionOf = (emission: NonNullable<typeof emissionRepresentations>): ReflectionExposure =>
      reflectionAnalysis!([...dispatchedBodies!.values()], {
        representations: emission.representations,
        wellKnownSymbols: frontend.wellKnownSymbols,
        physicalClasses: physicalClassLayoutsOf(shaken.classes, emission.representations).layouts,
        placements: splitPlacements,
        conversions: conversionCensus,
        programConversions: nativeProgramConversions!,
        adapterBoundaries,
        trace: request.includeIr === true,
        shakeComplete: shaken.refused === null && emission.complete
      })
    let programSignature = ''
    for (;;) {
      const current = reflection
      nativeProgramConversions = reflectionPart('recipes', () => programRecipesOf(current))
      const nextProgramSignature = JSON.stringify(
        // Joined before sorting: the default order compares each entry's
        // string form, and a pair's is exactly this join.
        nativeProgramConversions.map((recipe) => `${programConversionKey(recipe)},${recipe.conversion.id}`).sort()
      )
      const programChanged = nextProgramSignature !== programSignature
      programSignature = nextProgramSignature
      reflectionPart('dispatch', () => dispatchRound(current))
      const nextCount = closedFactsOf()
      stage('reflection-round')
      if (nextCount <= count && !programChanged) break
      count = nextCount
      emissionRepresentations = emissionRepresentationsOf()
      reflection = reflectionPart('exposure', () => nextReflectionOf(emissionRepresentations!))
    }
  }
  reflectionAnalysis = null
  // Two statements rather than one nested call, so the dispatched generation
  // is released before the finalizing pass runs (see the prune stage above).
  let finalizedReads =
    shaken && reflection
      ? inFrame(() => {
          const confirmed = confirmUnboxedMethodBinds(dispatchedBodies!, reflection!, shaken.classes)
          dispatchedBodies = null
          return finalizeTypedComputedReads(confirmed, reflection!)
        })
      : null
  dispatchedBodies = null
  let fieldOwnership =
    shaken && reflection && finalizedReads
      ? inFrame(() =>
          finalizeNativeFieldOwnership(finalizedReads!, shaken.classes, representations.deriver, conversionCensus, reflection!, (reads) =>
            nativeClassFieldUsesOf(frontend.graph, representations.plan, representations.deriver, classes, slotsForClasses(classes), reads)
          )
        )
      : null
  // Presence is the census's to prove, not the checker's to assert: a load out
  // of an `optional` that no program fact proves present tests before it reads
  // (`ir/presence-proof.ts`). Which loads read unchecked is the conversion
  // census's fact -- `targets/cpp/conversions.ts` installs `operator*` as the
  // `present-optional` materializer.
  const readsUnchecked = (operation: ConvertOperation): boolean => {
    const node = conversionCensus.nodeById(operation.conversionUse)
    return (
      (node?.capability.kind === 'atom' || node?.capability.kind === 'static') && node.capability.materializer.domain === 'present-optional'
    )
  }
  // Exact callable identities are available only after the call/reflection
  // fixed point. A closed body's actual normal return can now prove an edge
  // impossible without treating its declared return type as a runtime fact.
  let normalResultPruned: { bodies: ReadonlyMap<PhysicalBodyId, IrBody> | null; slotDrift: readonly SlotDrift[] } | null =
    fieldOwnership || finalizedReads
      ? inFrame(() => {
          // Nothing reads the pre-ownership generation past this point when
          // the ownership pass produced its own.
          const input = fieldOwnership?.bodies ?? finalizedReads!
          finalizedReads = null
          return pruneProvenBranches(input, frontend.graph, executableSlotDrift, {
            conversions: conversionCensus,
            placements: splitPlacements
          })
        })
      : { bodies: null, slotDrift: executableSlotDrift }
  const normalResultSlotDrift = inFrame(() => normalResultPruned!.slotDrift)
  let finalizedBodies = inFrame(() => (normalResultPruned!.bodies ? withPresenceChecks(normalResultPruned!.bodies, readsUnchecked) : null))
  normalResultPruned = null
  finalizedReads = null
  const executableClasses = inFrame(() => fieldOwnership?.classes ?? shaken?.classes ?? classes)
  if (shaken && fieldOwnership && fieldOwnership.classes !== shaken.classes) {
    // Relocation preserves every lowered field carrier, but changes which
    // native layouts and dispatch identities the emitted program requires.
    emissionRepresentations = inFrame(() =>
      publishEmissionRepresentationsOf({
        bodies: fieldOwnership!.bodies,
        placements: splitPlacements,
        classes: executableClasses,
        resolveClassRef: physicalClassInstanceResolverOf(executableClasses, frontend.graph.structuralTypes, representations.deriver),
        deriver: representations.deriver,
        conversions: conversionCensus,
        omitGlobals: shaken.unreferencedCells,
        complete: shaken.refused === null,
        fallbackRoots: [...representations.plan.selected.values()]
      })
    )
  }
  fieldOwnership = null
  const physicalClasses =
    shaken && emissionRepresentations ? physicalClassLayoutsOf(executableClasses, emissionRepresentations.representations) : undefined
  if (reflection && physicalClasses) reflection = closePhysicalClassReflection(reflection, physicalClasses.layouts)
  // A union read's class arm that provably lacks the key reads `undefined`;
  // only the CLOSED exposure can say its class never gained a dynamic protocol.
  let absentArmBodies = inFrame(() =>
    finalizedBodies && reflection ? finalizeAbsentClassArms(finalizedBodies, reflection, executableClasses) : finalizedBodies
  )
  finalizedBodies = null
  // Last, so the call targets it follows into a callee are the final ones.
  let sharedEmptyBodies = absentArmBodies
    ? inFrame(() =>
        shareReadOnlyEmptyRecords(absentArmBodies!, {
          placements: splitPlacements,
          declaresField: (shapeId, key) => {
            const layout = recordLayoutOfShapeId(representations.deriver, shapeId)
            return layout !== null && layout.fields.some((field) => field.key === key)
          },
          plainSharedRecord: (representation) => {
            if (representation.kind !== 'record' && representation.kind !== 'native-record-ref') return false
            return representation.ownership === 'shared-refcount' && plainRecordFieldsOf(representation, representations.deriver) !== null
          }
        })
      )
    : absentArmBodies
  absentArmBodies = null
  // Before the recipes and certification that read the final operation list:
  // a selection an `instanceof` no longer reads (`call-dispatch.ts`) goes.
  let emittedBodies = inFrame(() =>
    sharedEmptyBodies ? dropUnreadPureConversions(sharedEmptyBodies, conversionCensus) : sharedEmptyBodies
  )
  sharedEmptyBodies = null
  // Release superseded solutions before certification. The last program
  // flow may still match when finalization only marked checked conversions
  // and shared empty records.
  prepareCallableFlowForCertification(executableClasses)
  stage('reflection')
  // Certification is a walk of the IR lowering actually built
  // (one question, one census): every capability the printer
  // will need is read off the operation that needs it and looked up in the
  // manifest's own sets, so nothing the printer asks for was left unasked.
  //
  // It runs on the SHAKEN bodies, after the generator split and after
  // `publishCaptureFacts`, because the certificate has to describe the
  // program that is printed. Certifying the pre-shake list demanded
  // capabilities for bodies the shaker then deleted -- a refusal in code the
  // unit never emits -- and it ran before `IrBody.facts` existed, which is
  // why captures went uncertified and were refused at print instead. An
  // incomplete program has no shaken list at all, so it certifies the bodies
  // lowering did build: its refusals are the point of running at all, and
  // dropping them would hide why it did not lower.
  let unsealedBodies = inFrame(() => emittedBodies ?? (lowered ? prunedBodies : null))
  emittedBodies = null
  prunedBodies = null
  // Each step from here to certification is called through a closure that
  // reads its generation from this frame's context: an argument object or
  // iterator built in this frame stays in one of its registers until the
  // frame returns, and kept every spent generation alive through the
  // certification walk -- the compile's heap floor.
  const programRecipesOver = (bodies: () => readonly IrBody[]): readonly ProgramConversionRecipe[] =>
    publishProgramConversionRecipes({
      bodies: bodies(),
      classes: executableClasses,
      deriver: representations.deriver,
      conversions: conversionCensus,
      representations: emissionRepresentations?.representations ?? [...representations.plan.selected.values()],
      ...(reflection ? { reflection } : {})
    })
  nativeProgramConversions = unsealedBodies ? programRecipesOver(() => [...unsealedBodies!.values()]) : undefined
  const takeUnsealed = (): ReadonlyMap<PhysicalBodyId, IrBody> => {
    const taken = unsealedBodies!
    unsealedBodies = null
    return taken
  }
  // The earlier dispatch recipes must carry loop citations through
  // dropUnreadPureConversions. From here the first reader is certification,
  // which uses the final operations and their program constants below.
  let operationBodies = unsealedBodies ? publishNativeOperationFacts(takeUnsealed, executableClasses, 'with-program-constants') : null
  unsealedBodies = null
  const finalRecipesOf = (): ReadonlyMap<PhysicalBodyId, IrBody> => {
    const taken = operationBodies!
    operationBodies = null
    return publishConversionRecipes({
      calleeRendering: slotsForClasses(executableClasses).input,
      loopPlanning: 'with-program-constants',
      wellKnownSymbols: frontend.wellKnownSymbols,
      bodies: taken,
      placements: splitPlacements,
      classes: executableClasses,
      abis: abis.abis,
      deriver: representations.deriver,
      conversions: conversionCensus,
      hosts
    })
  }
  let finalRecipeBodies = operationBodies ? finalRecipesOf() : null
  operationBodies = null
  const denseLoopPlannedOf = (): Map<PhysicalBodyId, IrBody> => {
    const taken = finalRecipeBodies!
    finalRecipeBodies = null
    const plainFieldRead = plainFieldReadOf(executableClasses, representations.deriver)
    const codeFreeFieldRead = codeFreeFieldReadOf([...taken.values()], executableClasses, representations.deriver)
    // The same bodies the emitter's integer census reads its program
    // constants from, so this plan hoists no read the final one keeps.
    const programConstants = programCellConstantsOf([...taken.values()])
    return new Map(
      [...taken].map(([id, body]) => [
        id,
        publishDenseLoopPlan(body, splitPlacements, conversionCensus, plainFieldRead, codeFreeFieldRead, programConstants)
      ])
    )
  }
  const certifiedBodies = finalRecipeBodies ? denseLoopPlannedOf() : null
  finalRecipeBodies = null
  const programConversionRecipes = certifiedBodies ? programRecipesOver(() => [...certifiedBodies.values()]) : []
  const parallelRegionEntries = new Set(
    plugins.flatMap((plugin) => [
      ...(plugin.capabilities.parallelRegionEntries == null ? [] : [...plugin.capabilities.parallelRegionEntries])
    ])
  )
  const certificationManifest = !lua && certifiedBodies ? withCppIrOperandHelpers(manifest, certifiedBodies.values()) : manifest
  const irCertification: IrCertification | null =
    lowered && certifiedBodies
      ? certifyIr({
          wellKnownSymbols: frontend.wellKnownSymbols,
          calleeRendering: slotsForClasses(executableClasses).input,
          bodies: certifiedBodies,
          programConversionRecipes,
          representations: emissionRepresentations?.representations ?? [...representations.plan.selected.values()],
          placements: splitPlacements,
          slotDrift: normalResultSlotDrift,
          blocked: lowered.blocked,
          manifest: certificationManifest,
          conversions: conversionCensus,
          deriver: representations.deriver,
          classes: executableClasses,
          abis: abis.abis,
          ...(shaken?.retiredRecordAllocations ? { retiredRecordAllocations: shaken.retiredRecordAllocations } : {}),
          hosts,
          ...(reflection ? { reflection } : {}),
          externalBindings: new Set(frontend.externalBindings.keys()),
          ...(parallelRegionEntries.size > 0
            ? {
                parallelRegionEntries,
                parallelRegionSource: {
                  nameOfDeclaration: frontend.nameOfDeclaration,
                  locationOfLineage: (lineage: SemanticResultId) => {
                    const location = frontend.locationOfNode(nodeOfOperation(operationOfResult(lineage)))
                    return location === null ? null : `${location.file}:${location.line}:${location.column}`
                  }
                }
              }
            : {}),
          deadTypeofGuards: frontend.deadTypeofGuards,
          graph: frontend.graph,
          nativeCallableData: representations.nativeCallableData
        })
      : null
  for (const d of extensionDiagnostics) languageIssues.add(d.kind + ' at ' + d.fileName + '@' + d.start)
  for (const d of frontend.luaSyntaxDiagnostics ?? []) languageIssues.add(d.kind + ' at ' + d.fileName + '@' + d.start)
  for (const d of receiverDiagnostics) languageIssues.add(d.kind + ' at ' + d.fileName + '@' + d.start)
  const luaPlan =
    lua && irCertification?.certified && certifiedBodies && complete && shaken
      ? planLuaModule(
          irCertification,
          executableClasses,
          [...certifiedBodies.values()],
          splitPlacements,
          frontend.moduleOrder,
          frontend.entryExports ?? new Map(),
          conversionRegistry,
          conversionCensus,
          languageIssues,
          request.luaPromiseMode === 'tstl',
          request.luaTstlTables === true,
          frontend.luaAmbientBindings,
          frontend.uninitializedExports,
          frontend.realmBindings,
          frontend.luaModuleVarargs,
          frontend.entryNamespaces,
          frontend.entryExportAssignment,
          frontend.wellKnownSymbols,
          request.luaTstlTables
            ? (lineage) => {
                const producer = frontend.graph.operations.get(operationOfResult(lineage))
                return producer?.family === 'allocation' && producer.allocated === 'array-literal'
              }
            : undefined,
          request.luaSourceMap
            ? {
                hostSourceMap: request.luaHostSourceMap === true,
                operation: (op) => {
                  const node = luaOperationNode(op)
                  if (!node) return null
                  if (op.kind === 'constant') {
                    const initializer = frontend.debugInitializers?.get(node)
                    if (initializer) return frontend.locationOfNode(initializer)
                  }
                  if (op.kind === 'binding-write' || op.kind === 'parameter') {
                    const named = frontend.namedLocationOfNode(node)
                    if (named) return named
                  }
                  const location = frontend.locationOfNode(node)
                  if (location && (op.kind === 'binding-read' || op.kind === 'receiver')) {
                    // A transformed import can read a synthetic loader or
                    // temporary. Its use has an origin, its declaration does
                    // not. Publish only names with a source declaration.
                    const name = op.kind === 'receiver' ? 'this' : frontend.namedLocationOfDeclaration(op.declaration)?.name
                    if (name && name === frontend.textOfNode(node)) return { ...location, name }
                  }
                  return location
                },
                declaration: (id, named) => (named ? frontend.namedLocationOfDeclaration(id) : null) ?? frontend.locationOfDeclaration(id),
                ...(frontend.debugHeritage
                  ? {
                      heritage: (id: DeclarationId) => {
                        const clause = frontend.debugHeritage!.get(withoutSpecialization(id))
                        return clause ? frontend.locationOfNode(clause) : null
                      }
                    }
                  : {}),
                ...(frontend.luaDocumentation ? { documentation: frontend.luaDocumentation } : {}),
                ...(frontend.luaStatements
                  ? {
                      statementComments: frontend.luaStatements.comments,
                      statementLocation: frontend.locationOfNode,
                      statementOwners: (op) => {
                        const node = luaOperationNode(op)
                        return node && frontend.luaStatements!.owners.get(withoutSpecialization(node))
                      }
                    }
                  : {}),
                ...(frontend.debugInitializers && request.luaDebugNames
                  ? {
                      debugVariable: (op) =>
                        op.lineage !== null && frontend.debugInitializers!.has(nodeOfOperation(operationOfResult(op.lineage)))
                    }
                  : {}),
                ...(request.luaDebugNames
                  ? {
                      debugName: (id: DeclarationId) =>
                        frontend.luaCustomNames?.get(withoutSpecialization(id)) ?? frontend.nameOfDeclaration(id)
                    }
                  : {})
              }
            : undefined,
          frontend.luaReceiverFrames
            ? (site) =>
                frontend.luaReceiverFrames?.get(
                  withoutSpecialization(typeof site === 'string' ? nodeOfOperation(operationOfResult(site)) : site.method)
                )
            : undefined,
          frontend.luaBundle,
          frontend.luaConstructors,
          request.luaLanguageVersion,
          request.luaLanguageVersion
            ? (lineage) => {
                const op = frontend.graph.operations.get(operationOfResult(lineage))
                return op?.family === 'control' && op.form === 'continue'
              }
            : undefined,
          request.luaSharedArrays,
          request.luaBundle && request.luaBundlePrinter
            ? (region, code) => {
                const file = frontend.sourceFileNames.get(fileIdentityOf(region))
                if (!file) throw Error('Missing source file for Lua bundle region ' + region)
                return request.luaBundlePrinter!(file, code)
              }
            : undefined,
          frontend.luaScriptBindings,
          frontend.luaEnumExports,
          frontend.luaAmbientMemberNames
            ? (site) => frontend.luaAmbientMemberNames!.get(withoutSpecialization(nodeOfOperation(operationOfResult(site))))
            : undefined
        )
      : null
  const certification = luaPlan?.certification ?? irCertification
  stage('certify')
  // Certification requires a clean sweep as well as a clean IR walk, and the
  // difference is not academic. The walk reads the bodies lowering built, so a
  // family whose producer never ran lowers nothing, demands nothing, and leaves
  // the walk vacuously clean -- a green answer for a program that was never
  // normalized at all. The sweep is what sees the census blockers, the plan's
  // guard violations and the checker's own errors, so it is the honest gate.
  //
  // The certificate itself is minted from the actual plan, graph, manifest and
  // demanded-key census rather than from a caller-supplied identity, so a
  // caller cannot hand in a name and acquire authority it did not earn.
  const certificate =
    diagnostics.clean && certification
      ? mintCapabilityCertificate(certification, {
          plan: representations.plan,
          semanticSnapshot: frontend.graph,
          manifest: certificationManifest
        })
      : null
  const rendered =
    !lua && complete && certificate && shaken
      ? renderTranslationUnit({
          plan: representations.plan,
          ...(request.luaNativeTrace
            ? {
                nativeFrameName: (owner: FunctionId | RegionId) => {
                  if (isRegionId(owner)) return frontend.sourceFileNames.get(fileIdentityOf(owner)) ?? owner
                  const id = withoutSpecialization(declarationOfFunction(owner))
                  const name = frontend.nameOfDeclaration(id) ?? '<anonymous>'
                  const location = frontend.locationOfDeclaration(id)
                  return location ? `${location.file}:${location.line}: in ${name}` : name
                }
              }
            : {}),
          structuralTypes: frontend.graph.structuralTypes,
          bodies: [...certifiedBodies!.values()],
          programConversionRecipes,
          omitGlobals: shaken.unreferencedCells,
          placements: splitPlacements,
          // The SHAKEN layouts. Emission renders a class's methods and
          // accessors from its layout, so a member whose body the shake
          // dropped has to be gone from here too -- see `ir/shake.ts`'s
          // `prunedClass`. Identical to `classes` whenever the pass declines.
          classes: executableClasses,
          ...(physicalClasses ? { physicalClasses: physicalClasses.layouts } : {}),
          hosts,
          runtimeDefinitions: [
            ...plugins.flatMap((plugin) => [...plugin.capabilities.runtimeDefinitions]),
            ...frontend.nativeFunctionSignatures.assertions.map((text) => ({ text, requires: null }))
          ],
          moduleOrder: frontend.moduleOrder,
          ...(frontend.luaBundle ? { luaBundle: frontend.luaBundle } : {}),
          entrySymbol: request.entrySymbol === undefined ? defaultEntrySymbol : request.entrySymbol,
          releaseGlobalsSymbol: request.releaseGlobalsSymbol ?? null,
          // `'preferred'` rather than `false`: a unit that is the whole program
          // has nothing to collide with, but internal linkage is still what
          // lets the C++ compiler see a function is never called from
          // elsewhere. See `CppSymbolIsolation`.
          isolateSymbols: request.isolateSymbols === true ? 'required' : 'preferred',
          realmStorage: request.realmStorage === true,
          literalCells: programLiteralCellsOf(frontend.graph, [...certifiedBodies!.values()]),
          ...(parallelRegionEntries.size > 0 ? { parallelRegions: true } : {}),
          ...(frontend.declaredIntegers.size > 0 ? { declaredIntegers: frontend.declaredIntegers } : {}),
          ...(frontend.declaredFloats.size > 0 ? { declaredFloats: frontend.declaredFloats } : {}),
          nativeCallbackParameters: frontend.nativeFunctionSignatures.callbackParameters,
          layout: request.translationUnits ?? 'single',
          stableSplitLinkage: request.stableSplitLinkage === true,
          unitBaseName: request.unitBaseName ?? 'unit',
          sourceFileNames: frontend.sourceFileNames,
          ...(request.debugSource === true
            ? {
                debugLocations: new Map(
                  [...frontend.graph.results.keys()].flatMap((lineage) => {
                    const location = frontend.locationOfNode(nodeOfOperation(operationOfResult(lineage)))
                    return location === null ? [] : [[lineage, location] as const]
                  })
                )
              }
            : {}),
          wellKnownSymbols: frontend.wellKnownSymbols,
          // The one deriver this compilation built, so emission asks the same
          // authority the plan did. See `RepresentationPublication.deriver`.
          deriver: representations.deriver,
          conversions: conversionCensus,
          ...(emissionRepresentations ? { emissionRepresentations: emissionRepresentations.representations } : {}),
          ...(reflection ? { reflection } : {}),
          certificate
        })
      : null

  stage('emit')
  return {
    dynamicFallback: {
      enabled: request.dynamicFallback ?? false,
      valueCount: [...representations.plan.selected.values()].filter(
        (value) => value.kind === 'dynamic' && value.reason === 'opt-in-fallback'
      ).length
    },
    locationOfNode: frontend.locationOfNode,
    locationOfDeclaration: frontend.locationOfDeclaration,
    textOfNode: frontend.textOfNode,
    graph: frontend.graph,
    sourceFileNames: frontend.sourceFileNames,
    sourcePreparations: frontend.sourcePreparations,
    representations,
    manifest: certificationManifest,
    preflight,
    certificate,
    diagnostics,
    uninstalledFamilies: frontend.uninstalledFamilies,
    censusAccounting: frontend.censusAccounting,
    cellFacts: frontend.cellFacts,
    conversionNodes: conversions.nodes,
    conversionCensus,
    ...(extensionDiagnostics.length ? { luaExtensionDiagnostics: extensionDiagnostics } : {}),
    ...(frontend.luaSyntaxDiagnostics?.length ? { luaSyntaxDiagnostics: frontend.luaSyntaxDiagnostics } : {}),
    ...(receiverDiagnostics.length ? { luaReceiverDiagnostics: receiverDiagnostics } : {}),
    ...(certificate && luaPlan?.render ? luaPlan.render(certificate) : {}),
    ...(certificate && luaPlan?.render && frontend.luaShebang ? { luaShebang: frontend.luaShebang } : {}),
    source: rendered?.source ?? null,
    units: rendered?.units ?? [],
    ...(rendered?.debugInfo === undefined ? {} : { debugInfo: rendered.debugInfo }),
    loweringBlockers: lowered?.blocked ?? [],
    certification,
    refusals: refusalsOf(
      censusRefusalsOf(frontend.censusRefusals),
      abis.blocked,
      lowered?.blocked ?? [],
      certification?.refusals ?? [],
      rendered?.refused ?? []
    ),
    slotDrift: normalResultSlotDrift,
    printerDrift: rendered?.printerDrift ?? [],
    abiBlockers: abis.blocked,
    emissionRefusals: rendered?.refused ?? [],
    artifacts: plugins.flatMap((plugin) => (plugin.writeArtifacts ? [plugin.writeArtifacts] : [])),
    generatedSupportIncludes: [...new Set(plugins.flatMap((plugin) => plugin.capabilities.generatedSupportIncludes))].sort(),
    projection: {
      abis: abis.abis,
      constructs: abis.constructs,
      callableOrigins: abis.callableOrigins,
      classes: new Map(
        [...classes].map(([id, layout]) => {
          const storage = executableClasses.get(id)?.nativeStorage
          return [id, storage === undefined ? layout : { ...layout, nativeStorage: storage }]
        })
      ),
      placements: splitPlacements,
      slotHooks
    },
    emissionRepresentations: emissionRepresentations ?? null,
    reflection: reflection ?? null,
    irBodies: request.includeIr && certifiedBodies ? [...certifiedBodies.values()] : null,
    physicalClasses: physicalClasses ?? null
  }
}

export const compile = (request: CompilationRequest): CompilationResult => {
  try {
    return compileRequest(request)
  } finally {
    forgetRememberedCallableFlows()
  }
}
