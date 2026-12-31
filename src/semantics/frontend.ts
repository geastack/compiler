import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { invalidModuleArgumentSyntax, invalidRangeSyntax } from './native-lua-operators.js'
import { sideEffectScriptOf } from './module-resolution.js'
import type { LuaBundle, LuaModuleVarargs } from './model/lua-operators.js'
import { luaScriptKey, luaSourceDiagnostics, type LuaSyntaxDiagnostic } from './lua-syntax-diagnostics.js'
import {
  createLuaReceiverCheck,
  luaNamespaceOwner,
  luaAmbientGlobals,
  luaHostVariables,
  type LuaAmbientBinding,
  type LuaReceiverDiagnostic,
  type LuaReceiverFrame
} from './lua-receiver-diagnostics.js'
import { sourceNativeIterableOf } from './normalize/source-native-iterable.js'
import { transformedAssignmentCaptureOf, transformedAssignmentCaptureRequirement } from './source-transform-capture.js'
import type { NativeIterableProvider } from '../plugins/native-iterable-providers.js'
import {
  exactSourceInstanceTypeOf,
  exactSourceNominalValueTypeOf,
  sourceConstructorReturnValuesOf,
  sourceConstructorSelectionsOf
} from './normalize/flow/member-call-forwarding.js'
import type { PackageSource } from './package-sources.js'
import { withSharedArrayStorage } from './normalize/shared-array-storage.js'
import { deadEventCallsOf } from './normalize/dead-event-emissions.js'
import type {
  CommonJsWrapperDeclaration,
  HostNativeTypeDeclaration,
  HostOwnedDeclaration,
  NativeHostFunctionDeclaration
} from '../plugins/model.js'
import { censusNativeFunctionSignatures, type NativeFunctionSignatureCensus } from './native-function-signatures.js'
import { anyKeyedWriteTypes, prototypeMutatedConstructorTypes, proxyFallbackTypes } from './dynamic-fallback.js'
import ts from '#typescript'
import {
  luaOperatorAt,
  luaModuleNameOf,
  createLuaExtensionCheck,
  luaIterationAt,
  luaMultiPayload,
  luaVarargPayload,
  luaMultiAt,
  luaTableNewAt,
  type LuaExtensionDiagnostic
} from './normalize/lua-operators.js'
import { structuralShapeKey } from './model/structural-types.js'
import { checkerUnionOf } from './checker-union.js'
import { createPackageDeclarationNames, resolveHostMethod, type HostMethodBindingTable } from './host-methods.js'
import type { DeclarationId, FunctionId, NodeId, OperationFamily, RegionId, StructuralTypeId } from '../identity/ids.js'
import type { DiagnosticEvidence, DiagnosticLocation } from '../diagnostics/model.js'
import type { TypedArrayElementDomain } from '../representation/model.js'
import type { KeyedCollectionFamily, RegExpDeclarationKind, StandardBufferKind } from '../representation/policies.js'
import { componentId, positionKeyOfDeclaration, positionKeyOfNode, regionId } from '../identity/ids.js'
import type { SemanticGraph } from './model/graph.js'
import { createStructuralTypeTable } from './model/structural-type-table.js'
import { censusProgram } from './normalize/census.js'
import type { FamilyProducer } from './normalize/contribution.js'
import { luaStatementObserver, type LuaStatementInputs } from './lua-statement-comments.js'
import { createIdentityTable, rootSpecialization, walkOrdinals, type IdentityTable } from './normalize/identities.js'
import { censusDeclaredFloats, censusDeclaredIntegers, type DeclaredIntegerWidth } from './declared-integers.js'
import { gatingEdges } from './normalize/gating.js'
import { intrinsicGuardPresence } from './normalize/producers/optional-chain.js'
import { normalizeProgram } from './normalize/normalize.js'
import type { ProducerContext } from './normalize/producer-context.js'
import { sourcePrefixedPropertyKey, variableInitializationPrecedesRead } from './normalize/property-key-domain.js'
import { logicalMergeTypeOf } from './normalize/producers/logical-merge-type.js'
import {
  declaredHostGetterResultOf,
  leadingComparisonGetOwnerOf,
  nativeDomExtensionPrefixOf,
  nativeDomExtensionWriteOf
} from './normalize/producers/properties.js'
import { isDeferredPrototypeMethod } from './normalize/flow/source-prototype-method-identity.js'
import { intrinsicPropertyCallOf } from './normalize/intrinsic-property-call.js'
import { createStructuralMapper, type ClassCopyKey } from './normalize/structural.js'
import { createSloppyAbsenceCensus, noSloppyAbsence } from './normalize/sloppy-absence.js'
import { censusRecordStandInArms } from './normalize/record-stand-in-arms.js'
import { censusAssertedArgumentArms } from './normalize/asserted-argument-arms.js'
import { censusSymbolKeyedThisSlots } from './normalize/symbol-keyed-this-slots.js'
import { censusSuppressedWriteArms } from './normalize/suppressed-write-arms.js'
import { withOverrideFieldArms } from './normalize/override-field-arms.js'
import { withDeletedArrayElementArms } from './normalize/deleted-array-element-arms.js'
import { censusDeclaredMembers } from './normalize/structural-declarations.js'
import { bodyReadsThis } from './normalize/structural-receiver.js'
import { censusInstantiations } from './normalize/instantiation.js'
import { censusSpecializations } from './normalize/specialization.js'
import {
  attachAbsentGlobals,
  censusAbsentGlobals,
  emptyAbsentGlobalCensus,
  platformDeclarationTest,
  type AbsentGlobalCensus
} from './normalize/absent-globals.js'
import { censusDeadTypeofGuards, type DeadTypeofGuardCensus } from './normalize/dead-typeof-guards.js'
import { censusArgumentsObjects } from './normalize/arguments-objects.js'
import { censusUnresolvableNames, isTypeofOperand, noHostProvidedNames } from './normalize/unresolvable-names.js'
import { installedAugmentationsOf, installedGlobalPropertiesOf, realmBindingsOf } from './normalize/installed-global-properties.js'
import { censusGlobalHostMutations } from './normalize/global-host-mutations.js'
import { HostMutationTaint, type GlobalHostMutationTaint } from './normalize/host-mutation-keys.js'
import { createCensusComputedKeysOf } from './normalize/host-mutation-computed-keys.js'
import { closedArrayLengthComparisonIsFalse, closedCallableAuthorityOf } from './normalize/flow/callable-reach.js'
import { directGlobalReceiverOf } from './normalize/flow/source-global-binding.js'
import { sourceDescriptorOwnProtocolOf } from './normalize/flow/source-descriptor-protocol.js'
import { sourceAccessorDescriptorOf, sourceAccessorDescriptorOwnNamesOf } from './normalize/flow/source-accessor-descriptor.js'
import {
  computedCallableReadTypeOf,
  truthyComputedCallableReadTypeOf,
  computedPrimitiveReadTypeOf,
  deferSourceValueAdmissions,
  retireSourceValueSession,
  sameKeyComputedStoreDonorOf,
  shareSourceValueSession,
  sourceValueSessionOf,
  withUnenteredSourceBodies
} from './normalize/flow/source-value-session.js'
import { readsStatedDynamicValue } from './normalize/stated-dynamic-value.js'
import { isSourceCallableObject } from './normalize/flow/source-callable-own-data.js'
import { sourceExecutionGuardsOf } from './normalize/flow/private-initial-condition.js'
import { namedDeclarationAt, ordinarySourceClassInstanceTestOf } from './normalize/flow/member-call-forwarding.js'
import { runtimeParametersOf } from './normalize/flow/targets.js'
import { outermostErasureOf, unwrapErasedExpression } from './normalize/producers/erasure.js'
import { isBitwiseOperator } from './normalize/flow/number-completion.js'
import { sourceNativeClassAliasTypeAt } from './normalize/flow/source-native-class-alias.js'
import { sourceNativeExplicitInvocationTypeAt } from './normalize/flow/source-native-explicit-invocation.js'
import { createSpecializedSourceFrames } from './normalize/specialized-source-frames.js'
import {
  attachDeferredIntrinsicProtocolLedger,
  createDeferredIntrinsicProtocolLedger,
  sealSourceEventRegistrationRealm,
  failedIntrinsicProtocolRequirements,
  intrinsicProtocolValidator,
  intrinsicProtocolRequirementKind,
  intrinsicReplayAcceptance,
  type IntrinsicReplayAcceptance,
  type DeferredIntrinsicProtocolLedger,
  type IntrinsicProtocolRequirement,
  captureAnswer
} from './normalize/deferred-intrinsic-protocols.js'
import { keySetTouches, prototypeKeyQuerySignature } from './normalize/host-mutation-keys.js'
import { stringPrototypeStringResults } from '../representation/prototype-domains.js'
import { explainIntrinsicProtocolFailure } from './normalize/intrinsic-prototype.js'
import {
  attachSourceNativeGlobals,
  hasExactHostDeclaration,
  sourceNativeAbsentMemberOf,
  sourceNativeGlobalOf,
  sourceNativeGlobalResultMember,
  sourceNativeGlobalSymbol,
  sourceNativeOrdinaryResultPropertyKnown,
  sourceNativeResultMethodKnown,
  sourceNativeResultOrdinaryArgumentKnown,
  sourceNativeResultPropertyKnown,
  sourceNativeResultAbsenceKnown,
  sourceNativeOwningSingletonResultPropertyKnown,
  sourceNativeSingletonAbsenceKnown,
  sourceNativeSingletonAliasKnown,
  sourceUntypedNativeResultMemberKnown
} from './host-declaration-provenance.js'
import { isAmbientDeclaration } from './ambient.js'
import { createReassignedBindingCensus } from './normalize/reassigned-bindings.js'
import { createCommonJsRequireCensus, staticRequireOutcomeOf } from './normalize/commonjs-require.js'
import { censusCommonJsModuleRecords } from './normalize/commonjs-module-record.js'
import { reportCommonJsActivation } from './normalize/commonjs-callable-activation.js'
import { censusNamespacePaths, isSourceNamespace } from './normalize/namespace-paths.js'
import { arrayTypeWithElement, numericIndexAbsenceProven, closedLiteralMemberAbsenceProven } from './normalize/derived-expression-type.js'
import { logicalLeftObjectTruthyAt } from './normalize/logical-object-truthiness.js'
import { unreachableExpressionStatementsOf } from './normalize/return-paths.js'
import { sourceCallableReadonlySetOf } from './normalize/flow/source-callable-readonly-set.js'
import {
  censusParameterBindings,
  emptyParameterBindingCensus,
  indexParameterBindingProgram,
  omissionIsUntypedJavaScript,
  type ParameterBindingCensus
} from './normalize/parameter-bindings.js'
import { composeReturnBindings } from './normalize/return-bindings.js'
import type { ReturnBindingCensus } from './normalize/return-bindings.js'
import { isStableForInKeyRead, withLocalBindings } from './normalize/local-bindings.js'
import { withFieldBindings } from './normalize/field-bindings.js'
import { censusCollectionBindings, type CollectionBindingCensus } from './normalize/collection-bindings.js'
import { numericArrayStorageResolver } from './normalize/numeric-array-storage.js'
import { censusObjectBagBindings, emptyObjectBagCensus, type ObjectBagCensus } from './normalize/object-bag-bindings.js'
import { indexValueFlow, sameValueFlowContent } from './normalize/flow/value-flow.js'
import {
  dominatingBindingValueOf,
  functionLocalBindingWritesAreComplete,
  sequencedBindingValueOf,
  sourceBindingWritesAreComplete
} from './normalize/flow/value-provenance.js'
import type { ValueFlowIndex } from './normalize/flow/model.js'
import { attachClosedScriptScope, attachStatedModuleSet, type ClosedScriptScope, type StatedModuleSet } from './normalize/flow/targets.js'
import { censusRefusalCounts, type CensusRefusal } from './normalize/census-refusal.js'
import {
  createCellPolicyRegistry,
  defaultCellEvidencePolicies,
  buildCellFactsTable,
  cellFactsSummaryOf,
  publishCellFacts
} from './normalize/cells/index.js'
import type { CellFactsSummary } from './normalize/cells/index.js'
import type { StructuralDisagreement, StructuralFormViolation } from './normalize/structural-rules.js'
import { settleBindingCensus, type RoundCensus } from './normalize/binding-fixpoint.js'
import { withJsDocTypeNames } from './normalize/jsdoc-type-names.js'
import {
  censusReachability,
  hasDebugBinding,
  wholeProgram,
  fileEvaluates,
  moduleEvaluationOrder,
  nodeIsReachable,
  type ProgramReachability
} from './normalize/reachability.js'
import { luaExternalPosition, type LuaExternalOrigins } from './lua-external-modules.js'
import { createProgram, defaultCompilerOptions, type ProgramInput, type ResolutionProbe } from './program.js'
import { createJsxRuntimeModuleResolver } from './jsx-runtime-provider.js'
import { createFrontendTiming, progress, progressed } from './frontend-timing.js'
import type { DiagnosticSourcePreparationAudit } from './diagnostic-source-preparation.js'
// The ambient host-protocol census -- what this program's own declarations
// say a host owns -- lives in its own module purely for the architecture
// gate's 800-line ceiling; see that file's own header comment.
import { firstReferenceOf, resolveHostNamespaceOwnership, type HostNamespaceClaim } from './host-namespace-ownership.js'
import type { HostCensus, HostProtocolBinding, HostProtocolInput } from './host-protocols.js'
import { deadMethodCopiesOf } from './normalize/dead-method-copies.js'
import {
  classCopyHeritageOf,
  classHeritageOf,
  nativeCollectionOverridesOf,
  nativeErrorOverridesOf,
  type ClassCopyAncestor
} from './class-heritage.js'
import { constructorSlotSubclassesOf } from './constructor-slot-subclasses.js'
import { prototypeReparentingsOf } from './prototype-reparenting.js'
import { uninstantiableClassesOf, unobservedClassesAfterControlOf } from './uninstantiable-classes.js'
import { interfaceImplementorsOf } from './interface-implementors.js'
import { interfaceFamiliesOf } from './interface-families.js'
import { recordLinkFamiliesOf } from './normalize/record-link-families.js'
import {
  ambientHostBindings,
  bindNativeCallbackArrayElement,
  bindStandardClasses,
  dateDeclarationOf,
  stringObjectDeclarationOf,
  errorDeclarationsOf,
  functionDeclarationOf,
  generatorDeclarationOf,
  asyncGeneratorDeclarationOf,
  collectionIteratorDeclarationOf,
  arrayIteratorDeclarationOf,
  hostProtocolBindings,
  keyedCollectionDeclarationsOf,
  readOnlyKeyedCollectionDeclarationsOf,
  promiseDeclarationOf,
  regexpDeclarationsOf,
  standardBufferDeclarationsOf,
  typedArrayDeclarationsOf,
  typedArrayInstanceInterfaceNames,
  wellKnownSymbolDeclarationsOf
} from './host-protocols.js'
import type { HostMethodBinding } from './host-methods.js'

/**
 * The frontend boundary.
 *
 * This is the last place a TypeScript AST exists. Everything it returns is
 * target-neutral and sealed, so no later layer can reach back and answer a
 * question the frontend already answered differently.
 *
 * Producers are supplied by the caller rather than imported here, so installing
 * or withholding a family is an explicit decision visible at the call site --
 * and so a family with no producer is reported by the census instead of quietly
 * contributing nothing.
 */

export interface FrontendInput {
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
  readonly classicJsx?: { readonly jsxFactory?: string; readonly jsxFragmentFactory?: string }
  readonly nativeFunctionDeclarations?: readonly NativeHostFunctionDeclaration[]
  /** Package checkouts prepared by the project loader; the compiler discovers their implementation entries. */
  readonly packageSources?: readonly PackageSource[]
  readonly declarationModules?: ReadonlySet<string>
  readonly dynamicFallback?: boolean
  readonly hostMethodBindings?: HostMethodBindingTable
  /** Exact host declarations eligible for checker-derived TypedArray inheritance. */
  readonly hostTypedArrayDeclarations?: readonly HostOwnedDeclaration[]
  readonly rootFileNames: readonly string[]
  /** The project file defining this program, or `null` to use this compiler's defaults alone. */
  readonly projectFileName?: string | null
  /** Built from the context once the program exists, so producers share one counter. */
  readonly producers: (context: ProducerContext) => readonly FamilyProducer[]
  /**
   * The declared type names the installed hosts own, to the type their runtime
   * carries values of each in (`PluginCapabilities.nativeTypes`).
   *
   * Supplied rather than known, for the same reason `producers` is: a compiler
   * that carried this table itself would be hand-maintaining one library's
   * object model inside a language compiler. Absent, nothing binds by name and
   * this file behaves exactly as it did.
   */
  readonly nativeTypes?: ReadonlyMap<string, string>
  readonly nativeIterableProviders?: ReadonlyMap<string, NativeIterableProvider>
  /** Exact host-owned native type declarations; see `PluginCapabilities.nativeTypesByDeclaration`. */
  readonly nativeTypesByDeclaration?: ReadonlyMap<string, HostNativeTypeDeclaration>
  /** Exact host-owned singleton declarations; see `PluginCapabilities.hostSingletonDeclarations`. */
  readonly hostSingletonDeclarations?: ReadonlyMap<string, HostOwnedDeclaration>
  readonly hostGlobalFunctionDeclarations?: ReadonlyMap<string, HostOwnedDeclaration>

  /**
   * The ambient global names the installed hosts declare they do NOT provide
   * (`PluginCapabilities.absentGlobals`, unioned).
   *
   * Supplied rather than known, for exactly the reason `nativeTypes` is: which
   * globals a target lacks is a fact about that target, and a compiler that
   * carried the list itself would be asserting something about the program's
   * environment that nothing in the program says. Absent, every ambient
   * declaration keeps the treatment it has today. See `absent-globals.ts` for
   * the silent miscompile this exists to stop.
   */
  readonly absentGlobals?: ReadonlySet<string>

  /**
   * The standard library class names the backend implements natively, whose
   * carrier it states in `nativeTypes` above -- see `bindStandardClasses`
   * (semantics/host-protocols.ts) and `coreNativeTypes`
   * (targets/cpp/host/core-globals.ts). Empty means the target implements no
   * standard-library class of its own, which is the honest default: nothing
   * here is derived from a name this file knows.
   */
  readonly standardClasses?: ReadonlySet<string>
  /**
   * Class member names an installed host reaches without the program spelling
   * them -- see `PluginCapabilities.reachedMemberKeys`, and
   * `reachability.ts`'s `hostReachedMemberKeys` for what the walk does with
   * them.
   */
  readonly reactiveReceiver?: (context: Omit<ProducerContext, 'ordinals' | 'evaluationOrdinals'>, type: ts.Type) => boolean
  readonly exposeInstanceMembers?: boolean
  readonly luaTstlSyntax?: boolean
  readonly luaHostVariables?: boolean
  readonly luaMergeScriptEnums?: boolean
  readonly luaScriptGlobals?: boolean
  readonly luaBundle?: boolean
  readonly luaCustomNames?: boolean
  readonly luaHostSourceMap?: boolean
  readonly preserveEntryDeclarations?: boolean
  readonly luaPreserveComments?: boolean
  readonly luaStatementComments?: LuaStatementInputs
  readonly luaExternalModules?: ReadonlySet<string>
  readonly luaAllowedConstantDiagnostics?: readonly (2869 | 2871 | 2872)[]
  readonly luaReceiverCheck?: { readonly noImplicitSelf: boolean }
  readonly luaLanguageVersion?: string
  readonly lua51AllowTryCatchInAsyncAwait?: boolean
  readonly luaExtensions?: boolean
  readonly luaModuleArguments?: ProgramInput['luaModuleArguments']
  readonly luaDecoratorClassNames?: boolean
  readonly luaSetmetatable?: true
  readonly immediateImports?: boolean
  readonly luaOperatorIssues?: Set<string>
  readonly hostReachedMemberKeys?: ReadonlySet<string>
  /**
   * Every name an installed host defines by linkage -- the keys of its
   * `hostFunctions`/`nativeConstants` tables and their per-declaration
   * variants. A module-local `declare function` of one (a host HTTP
   * module's `__gea_http_serve`) is an external cell, not an unresolvable reference
   * (`isUnresolvableModuleAmbient`). Absent means no host defines anything.
   */
  readonly hostProvidedNames?: ReadonlySet<string>
  /**
   * The global names the installed hosts own as PATHS rather than as values
   * (`PluginCapabilities.hostNamespaces.roots`). Nothing about one is a host
   * protocol: `Window@1` for `window` demands a native boundary no plugin can
   * state, because there is no value to carry.
   */
  readonly hostNamespaceRoots?: ReadonlySet<string>
  /** Exact declaration-owned namespace roots; configured names mask name-only admission. */
  readonly hostNamespaceRootDeclarations?: readonly HostOwnedDeclaration[]
  /**
   * The same three namespace root tables, one entry per installed host in the
   * order they were merged. Where two hosts claim one global, the declaration
   * this program resolves it to decides which host's rows apply -- see
   * `host-namespace-ownership.ts`.
   */
  readonly hostNamespaceClaims?: readonly HostNamespaceClaim[]
  readonly hostEffectDeclarations?: readonly HostOwnedDeclaration[]
  /**
   * Every dotted path an installed host states a member under
   * (`PluginCapabilities.hostNamespaces.methods`/`.properties`' own keys, e.g.
   * `navigator.mediaDevices.getUserMedia`), so a path with one of these as a
   * prefix is itself a namespace SEGMENT and not a value either -- the same
   * fact `hostNamespaceRoots` states for a bare top-level name, one level
   * deeper. Without this, a member reached only as `navigator.mediaDevices`
   * (never spelled by the program, only implied by `Navigator`'s own
   * declaration) was admitted as an ordinary host protocol needing its own
   * native boundary -- `MediaDevices@1` -- when the host states no carrier for
   * it and never will: `navigator.mediaDevices.getUserMedia(...)` is a path to
   * one free function, the same shape `Display.getBrightness()` already is,
   * and the emitter's own `isHostNamespacePath` (`targets/cpp/host-members.ts`)
   * already resolves an arbitrarily long path this way -- this is the frontend
   * learning the identical fact so preflight stops demanding a boundary the
   * path never needed.
   */
  readonly hostNamespacePaths?: ReadonlySet<string>
  /**
   * The type an installed host carries the one object behind each of its
   * namespace roots in (`PluginCapabilities.hostNamespaceRootTypes`), keyed by
   * the root's own name -- `window` -> `gea::host::WindowFacade`.
   *
   * `hostNamespaceRoots` above says a root has no value to carry *as a cell*:
   * nothing named `window` is materialized, and every use of it resolves to a
   * spelling. It does not say the root is nothing -- `gea::host::window` is one
   * real object the host holds -- and a carrier still has to be selected for
   * the reference and the binding read the program publishes for it. Without
   * this, the only answer available is the root's ambient DOM declaration, and
   * `Window & typeof globalThis` flattens into a struct no host implements.
   * Absent, nothing is recorded and every root derives exactly as it did.
   */
  readonly hostNamespaceRootTypes?: ReadonlyMap<string, string>
  readonly hostPropertyPresence?: ReadonlyMap<string, ReadonlyMap<string, boolean>>
  readonly hostNativeMethodKeys?: ReadonlySet<string>
  readonly hostConditionalMethodKeys?: ReadonlySet<string>
  readonly hostSidecarMembers?: ReadonlySet<string>
  readonly hostScalarGetterResults?: ProducerContext['hostScalarGetterResults']
  readonly hostOptionalStringGetterAbsences?: ProducerContext['hostOptionalStringGetterAbsences']
  readonly hostWritableScalarGetters?: ReadonlySet<string>
  readonly hostPropertySetters?: ReadonlySet<string>
  readonly hostHandleGetterResults?: ProducerContext['hostHandleGetterResults']
  readonly hostNullableHandleGetterBackings?: ProducerContext['hostNullableHandleGetterBackings']
  /** Exact host-owned declarations that authenticate CommonJS wrapper state. */
  readonly commonJsGlobals?: ReadonlyMap<string, CommonJsWrapperDeclaration>
  /** Exact loader spellings a host build maps into its native builtin registry. */
  readonly commonJsBuiltinModules?: ReadonlyMap<string, string>
  /** Exact source implementation for each canonical runtime builtin. */
  readonly commonJsBuiltinModuleSources?: ReadonlyMap<string, string>
  /**
   * Rewrites the installed plugins perform on a file's text before this program
   * parses it (`PluginInstance.transformSource`), in installation order.
   *
   * Threaded rather than known, like `producers` and `nativeTypes`: what a
   * library's own syntax means is the library's to say, and the one place
   * saying it can still change what the checker sees is before the parse.
   */
  readonly sourceTransforms?: readonly import('./source-transform-protocol.js').SourceTransform[]
  /**
   * Whether the roots are JavaScript that carries its own types in JSDoc.
   *
   * Stated as a fact about the INPUT, not as a compiler-options passthrough:
   * `allowJs`/`checkJs` is how TypeScript spells it, and that spelling belongs
   * here, in the one layer allowed to name `typescript` at all. A caller
   * outside `semantics/` can say what its sources are; it cannot say how the
   * checker should be configured, because then two authorities would decide
   * what a program means.
   *
   * `checkJs` travels with `allowJs` and is not separable. Admitting a `.js`
   * root without checking it makes every JSDoc annotation invisible: the file
   * still compiles, every function becomes implicitly `any`, and a program that
   * is fully typed at its source turns into a boxed one with no diagnostic
   * saying why. The gea build pipeline's vite bundle is exactly this shape --
   * plain JS whose types are JSDoc plus a generated `.d.ts` reference -- so the
   * unchecked reading is never the one a caller wants.
   */
  readonly javaScriptSources?: boolean
  /** File text this compilation uses instead of what is on disk -- see `ProgramInput.sourceOverlay`. */
  readonly sourceOverlay?: ReadonlyMap<string, string>
  readonly resolutionProbe?: ResolutionProbe
  /** How each file's own import specifiers resolve -- see `ProgramInput.moduleResolution`. */
  readonly moduleResolution?: ReadonlyMap<string, ReadonlyMap<string, string>>
  readonly requireModuleResolution?: ReadonlyMap<string, ReadonlyMap<string, string>>
  /** Packages installed for their types only -- see `ProgramInput.typesOnlyPackages`. */
  readonly typesOnlyPackages?: ReadonlySet<string>
  /** Whether the caller stated the module set -- see `ProgramInput.statedModuleSet`. */
  readonly statedModuleSet?: boolean
  /** Caller-stated classic-script lexical realm boundary; see `ProgramInput.closedScriptScope`. */
  readonly closedScriptScope?: boolean
  readonly unboundScriptGlobals?: ReadonlySet<string>
  readonly closedSourceEventRegistry?: symbol
}

export interface FrontendResult {
  readonly dynamicFallbackTypes: ReadonlySet<StructuralTypeId>
  /** Object types written with values their declared fields cannot hold (`anyKeyedWriteTypes`); boxed in every mode. */
  readonly dynamicWrittenTypes: ReadonlySet<StructuralTypeId>
  /** Exact source functions whose own mutable Function-object table requires fallback storage. */
  readonly dynamicFallbackCallables: ReadonlySet<FunctionId>
  readonly graph: SemanticGraph
  /** Source-proven non-entry for the executable body, independent of callable-object liveness. */
  readonly unallocatedCallableBodies: ReadonlySet<FunctionId>
  readonly unenteredCallableBodies: ReadonlySet<FunctionId>
  readonly unobservedClasses: ReadonlySet<DeclarationId>
  readonly sourcePreparations: readonly DiagnosticSourcePreparationAudit[]
  /**
   * Declared types that are host handles rather than program-defined records.
   *
   * Only the frontend can answer this, because only the frontend can ask the
   * checker. It is not a lookup table of known names: `JSX.Element` is
   * whatever the checked program's own JSX namespace resolves it to, and the
   * checker is what resolves it -- exactly as it decides intrinsic-vs-component
   * from a tag's first character. A different program declaring a different
   * `JSX` namespace binds a different declaration, and a program with no JSX
   * binds nothing.
   */
  readonly hostProtocols: ReadonlyMap<DeclarationId, HostProtocolBinding>
  /** Standard well-known symbols, kept by declaration identity after their keys normalize to `sym(declaration)`. */
  readonly wellKnownSymbols: ReadonlyMap<DeclarationId, string>
  /**
   * The ABI name a host defines a cell under, for every ambient value this
   * program reads but never introduces -- an imported `mount`, a global
   * `Math`, a `declare const` in a framework's declaration file.
   *
   * `projectBindingPlacements` turns these into `BindingStorage.kind ===
   * 'external'`, which is the same placement an in-file `declare const`
   * already gets through `BindingOperation.external`. The two routes exist
   * because only one of them can: an in-file declaration is a census
   * candidate and publishes an introduction, while a declaration in a
   * declaration file is never walked at all, so nothing publishes one for it.
   */
  readonly externalBindings: ReadonlyMap<DeclarationId, string>
  /** Ambient declarations the installed host authenticated as CommonJS wrapper parameters. */
  readonly commonJsBindings: ReadonlyMap<DeclarationId, 'require' | 'exports' | 'module'>
  /** Ambient values authenticated as host singletons by complete declaration identity. */
  readonly hostSingletonBindings: ReadonlySet<DeclarationId>
  /** Namespace roots authenticated by their complete checker declaration identity. */
  readonly hostNamespaceBindings: ReadonlySet<DeclarationId>
  /**
   * Which of those an installed host declared it does NOT provide, so the
   * projection places a cell rather than an `extern`. See `absent-globals.ts`.
   */
  readonly absentBindings: ReadonlySet<DeclarationId>
  /**
   * Operations that sit inside a `typeof X !== 'undefined' && x instanceof X`
   * guard's consequent, where `X` resolves by symbol to a host-declared-absent
   * ambient value. See `dead-typeof-guards.ts` for the exact shape matched and
   * why this cannot be answered from any operand's type.
   */
  readonly deadTypeofGuards: DeadTypeofGuardCensus
  /** Bindings annotated `int`/`i32`: see `declared-integers.ts`. */
  readonly declaredIntegers: ReadonlyMap<DeclarationId, DeclaredIntegerWidth>
  /** Bindings annotated `f32`/`float32`: see `declared-integers.ts`'s `isDeclaredFloat32`. */
  readonly declaredFloats: ReadonlySet<DeclarationId>
  readonly nativeFunctionSignatures: NativeFunctionSignatureCensus
  /**
   * Where a node identity is in the source, or `null` for one this program
   * has no node for.
   *
   * ⛔ DISPLAY ONLY, and the reason it lives here rather than being recomputed
   * by a reporter: identities are ORDINALS from `identities.ts`'s own
   * deterministic walk, not positions, so the only honest way back to a line
   * number is that same walk -- and this is the layer that has it. A reporter
   * that guessed would print a plausible file and line for the wrong node,
   * which is worse than printing none.
   *
   * The index is built on the FIRST call and only then: a compilation with a
   * clean sweep never asks, and pays nothing.
   */
  readonly locationOfNode: (node: NodeId) => DiagnosticLocation | null
  /**
   * `locationOfNode`'s twin for a DeclarationId (and so, through
   * `declarationOfFunction`, a FunctionId) -- a stage past the frontend that
   * never had a `ts.Node` to mint a NodeId from, only the identity a
   * `function-object` allocation or a declaration census already published.
   * ⛔ DISPLAY ONLY, for the same reason `locationOfNode` is: resolved through
   * the SAME position index, never a second one.
   */
  readonly locationOfDeclaration: (declaration: DeclarationId) => DiagnosticLocation | null
  /** Position of an identifier declared by this node, when it has one. */
  readonly namedLocationOfNode: (node: NodeId) => (DiagnosticLocation & { readonly name: string }) | null
  readonly namedLocationOfDeclaration: (declaration: DeclarationId) => (DiagnosticLocation & { readonly name: string }) | null
  /** The source text of a node identity, through the same walk as `locationOfNode`, for display only. */
  readonly textOfNode: (node: NodeId) => string | null
  /** The name a declaration is spelled with in the source, through the same walk, for display only. */
  readonly nameOfDeclaration: (declaration: DeclarationId) => string | null
  /**
   * The file each of those declarations lives in.
   *
   * The name a host defines a cell under is not always enough to say *which*
   * cell: one host can declare the same name in two of its own files, meaning
   * two different things by it (Apple's `installRootView`, in UIKit and in
   * AppKit). The declaration is what tells them apart, and the file is the
   * coordinate a host states its own tables in -- so this carries it, and a host
   * with no such pair never looks at it.
   */
  readonly externalBindingFiles: ReadonlyMap<DeclarationId, string>
  /**
   * Which of those declarations the STANDARD LIBRARY declares, from
   * `SourceFile.hasNoDefaultLib` -- see `HostCensus.standardLibrary` for the
   * whole of why the distinction is needed and why that flag is the authority
   * rather than a file-path match.
   */
  readonly standardLibraryBindings: ReadonlySet<DeclarationId>
  /**
   * This program's module bodies, in the order ECMA-262 evaluates them.
   *
   * A module body is a region like any other, but unlike a function it is not
   * called by anything in the program: it RUNS, once, when the module graph is
   * evaluated. Nothing downstream of here could recover the order -- the graph
   * records each body's contents and its identity, not the import edges that
   * decide which runs first -- so the frontend, which has the checker and can
   * resolve a specifier to a file, is the only place that can state it.
   *
   * A target needs it to emit a program ENTRY: a `main`-shaped function that
   * runs the modules in order. Without one an emitted program is a set of
   * bodies nothing calls.
   */
  readonly luaExtensionDiagnostics?: readonly LuaExtensionDiagnostic[]
  readonly luaSyntaxDiagnostics?: readonly LuaSyntaxDiagnostic[]
  readonly luaReceiverDiagnostics?: readonly LuaReceiverDiagnostic[]
  readonly luaReceiverFrames?: ReadonlyMap<NodeId | DeclarationId, LuaReceiverFrame>
  readonly luaConstructors?: ReadonlyMap<DeclarationId, string>
  readonly debugCells?: readonly DeclarationId[]
  readonly luaScriptBindings?: ReadonlyMap<DeclarationId, string>
  readonly luaShebang?: string
  readonly luaEnumExports?: ReadonlyMap<DeclarationId, ReadonlyMap<string, DeclarationId>>
  readonly debugInitializers?: ReadonlyMap<NodeId, NodeId>
  readonly debugHeritage?: ReadonlyMap<DeclarationId, NodeId>
  readonly luaCustomNames?: ReadonlyMap<DeclarationId, string>
  readonly luaStatements?: Pick<ReturnType<typeof luaStatementObserver>, 'comments' | 'owners'>
  readonly luaDocumentation?: ReadonlyMap<DeclarationId, readonly (DiagnosticLocation & { readonly text: string })[]>
  readonly luaModuleVarargs?: LuaModuleVarargs
  readonly luaBundle?: LuaBundle
  readonly luaAmbientBindings?: ReadonlyMap<DeclarationId, LuaAmbientBinding>
  readonly luaAmbientMemberNames?: ReadonlyMap<NodeId, string>
  readonly realmBindings?: ReadonlyMap<DeclarationId, string>
  readonly uninitializedExports?: ReadonlySet<DeclarationId>
  readonly entryExportAssignment?: DeclarationId
  readonly entryNamespaces?: ReadonlyMap<DeclarationId, ReadonlyMap<string, DeclarationId>>
  readonly entryExports?: ReadonlyMap<string, DeclarationId>
  readonly moduleOrder: readonly RegionId[]
  readonly cyclicEsm?: true
  /**
   * The file each identity segment names, for every compiled (non-declaration)
   * source file: `f12` -> its `fileName`.
   *
   * Display evidence, not authority. The identities themselves carry only the
   * index (`identities.ts`), and nothing downstream may decide anything from
   * the name -- it exists so a target that lays a program out as one
   * translation unit per source file can NAME those units after the files
   * whose bodies they hold, which is the one thing an index cannot do.
   */
  readonly sourceFileNames: ReadonlyMap<string, string>
  /**
   * Declared types that are one of the eight standard TypedArray view
   * interfaces, keyed by the *instance* type's declaration and valued by the
   * element width/encoding that view stores -- `Uint8Array`'s declaration
   * maps to `'uint8'`, `Int32Array`'s to `'int32'`, and so on. See
   * `typedArrayElementBindings` for how this is found.
   */
  readonly typedArrayElements: ReadonlyMap<DeclarationId, TypedArrayElementDomain>
  /**
   * The declaration identity of the standard library's own `Promise<T>`
   * interface, or `null` if this compilation's `lib` does not install one.
   * See `promiseDeclarationOf` for how this is found independent of whether
   * the program's own text ever names `Promise`.
   */
  readonly promiseDeclaration: DeclarationId | null
  /**
   * The standard library's `PromiseLike<T>` interface, which derives as the
   * same `promise(T)` carrier `Promise<T>` does. Its one member is `then`, a
   * method, so as a record it seals EMPTY: nothing in it could carry the
   * promise an async body settles into a `PromiseLike` slot
   * (`AsyncDisposable[Symbol.asyncDispose]`), and awaiting it would resume at
   * once instead of adopting. Every value of it this compiler can produce is
   * a native promise -- an async body's result, `Promise.resolve`, a `then`.
   */
  readonly promiseLikeDeclaration: DeclarationId | null
  /**
   * The declaration identity of the standard library's own `Date` interface,
   * or `null` if this compilation's `lib` does not install one. See
   * `dateDeclarationOf`; resolved for the same reason `promiseDeclaration` is.
   */
  readonly dateDeclaration: DeclarationId | null
  /**
   * The declaration identity of the standard library's own `String` WRAPPER
   * OBJECT interface (`new String(x)`), or `null` if this compilation's `lib`
   * does not install one. See `stringObjectDeclarationOf`; resolved for the
   * same reason `dateDeclaration` is.
   */
  readonly stringObjectDeclaration: DeclarationId | null
  readonly errorDeclarations: ReadonlySet<DeclarationId>
  /**
   * The declaration identity of the bare `Function` interface -- what
   * `typeof x === 'function'` narrows to and what `Object.prototype.constructor`
   * is declared as -- or `null` if this compilation's `lib` does not install
   * one. See `functionDeclarationOf`, and `FunctionDeclarationPolicy`
   * (representation/policies.ts) for why it is carried dynamically rather than
   * as a host handle.
   */
  readonly functionDeclaration: DeclarationId | null
  /**
   * Which classes each class inherits from, transitively. See
   * `classHeritageOf` (class-heritage.ts) and `ClassHeritagePolicy`
   * (representation/policies.ts) for the two carrier questions that need it.
   */
  readonly classHeritage: ReadonlyMap<DeclarationId, readonly DeclarationId[]>
  /** `classHeritage` per class copy, naming the copy of each generic ancestor -- `classCopyHeritageOf`. */
  readonly classCopyHeritage: ReadonlyMap<DeclarationId, ReadonlyMap<number | null, readonly ClassCopyAncestor[]>>
  /** The native-collection members each class's family redeclares -- `nativeCollectionOverridesOf`. */
  readonly nativeCollectionOverrides: ReadonlyMap<DeclarationId, ReadonlySet<string>>
  /** The `Error` subclasses whose family answers one of the error's own members differently -- `nativeErrorOverridesOf`. */
  readonly nativeErrorOverrides: ReadonlySet<DeclarationId>
  /**
   * The derived classes the program stores into each base class's constructor
   * slot -- see `constructorSlotSubclassesOf` (constructor-slot-subclasses.ts).
   */
  readonly constructorSlotSubclasses: ReadonlyMap<DeclarationId, readonly DeclarationId[]>
  /** The classes no evaluation can instantiate -- see `uninstantiableClassesOf` (uninstantiable-classes.ts). */
  readonly uninstantiableClasses: ReadonlySet<DeclarationId>
  /**
   * The one class this program declares as each interface's implementation --
   * see `interfaceImplementorsOf` (interface-implementors.ts) and
   * `InterfaceImplementorPolicy` (representation/policies.ts). Resolved here,
   * beside `classHeritage`, for the same reason: it reads `implements`
   * clauses, and nothing below the semantic layer may import `typescript`.
   */
  readonly interfaceImplementors: ReadonlyMap<DeclarationId, readonly DeclarationId[]>
  /**
   * The declaration identity of the standard library's own `Generator<T,
   * TReturn, TNext>` interface -- what a `function*` returns -- or `null` if
   * this compilation's `lib` does not install one. See
   * `generatorDeclarationOf`, and `GeneratorDeclarationPolicy`
   * (representation/policies.ts) for why only this one interface and not
   * `IterableIterator`/`Iterator`.
   */
  readonly generatorDeclaration: DeclarationId | null
  /**
   * The declaration identity of the standard `AsyncGenerator<T, TReturn,
   * TNext>` interface -- what an `async function*` returns. Carried as the
   * same cursor `generatorDeclaration` is; see `asyncGeneratorDeclarationOf`.
   */
  readonly asyncGeneratorDeclaration: DeclarationId | null
  /** The standard `MapIterator<T>` returned by `Map.prototype.entries()`. */
  readonly mapIteratorDeclaration: DeclarationId | null
  readonly setIteratorDeclaration: DeclarationId | null
  /** The standard `ArrayIterator<T>` returned by `Array.prototype.entries()`/`keys()`/`values()`. */
  readonly arrayIteratorDeclaration: DeclarationId | null
  /**
   * The declaration identity of each standard `Map`/`Set`/`WeakMap`/`WeakSet`
   * interface this compilation's `lib` installs, valued by which family it is.
   * See `keyedCollectionDeclarationsOf` for why this is resolved by name
   * lookup rather than through the ambient-value census -- and for why the
   * census's own `Map` protocol binding is not the answer.
   */
  readonly keyedCollections: ReadonlyMap<DeclarationId, KeyedCollectionFamily>
  /** The subset of `keyedCollections` that are read-only views (`ReadonlyMap`) -- see `readOnlyKeyedCollectionDeclarationsOf`. */
  readonly readOnlyKeyedCollections: ReadonlySet<DeclarationId>
  /**
   * The declaration identity of each standard `RegExp`/`RegExpExecArray`/
   * `RegExpMatchArray` interface this compilation's `lib` installs, valued by
   * which role it plays. See `regexpDeclarationsOf` for why this is resolved by
   * name lookup rather than through the ambient-value census -- a regexp
   * LITERAL names `RegExp` nowhere -- and for why the census's own `RegExp`
   * protocol binding is not the answer.
   */
  readonly regexpDeclarations: ReadonlyMap<DeclarationId, RegExpDeclarationKind>
  /**
   * The declaration identity of the standard `ArrayBuffer` and `DataView`
   * interfaces this compilation's `lib` installs -- see
   * `standardBufferDeclarationsOf` for why this is resolved by name against
   * the standard library rather than found through the ambient-value census
   * (which reaches `ArrayBuffer` and binds it as an OPAQUE host protocol).
   */
  readonly standardBuffers: ReadonlyMap<DeclarationId, StandardBufferKind>
  /**
   * The structural type of every host namespace ROOT this program names, to
   * the C++ type the host carries that root's object in -- see
   * `HostCensus.namespaceRoots` for why this one census answer is keyed by
   * structural type rather than by declaration, and
   * `representation/policies.ts`'s `HostNamespaceRootPolicy` for what reads it.
   */
  readonly hostNamespaceRoots: ReadonlyMap<StructuralTypeId, string>
  /** The namespace roots each `hostNamespaceClaims` entry gave up to another host in this program. */
  readonly disownedHostNamespaceRoots: readonly ReadonlySet<string>[]
  /** Errors TypeScript itself reports, translated out of the checker's vocabulary. */
  readonly checkerDiagnostics: readonly DiagnosticEvidence[]
  /** Conditional inference requirements rejected by the final shared host census. */
  readonly intrinsicProtocolDiagnostics: readonly DiagnosticEvidence[]
  readonly uninstalledFamilies: readonly OperationFamily[]
  /**
   * What each write-discovery census bound and why it refused the rest.
   *
   * Every one of the six censuses already keeps this accounting -- each states
   * `boundCount` and a `refusals` map over its own reason vocabulary -- and
   * until now none of it left `semantics/`. The consequence was measurable: a
   * campaign whose whole object is "which cell had no answer" could see only
   * the SYNTACTIC shape of a boxed carrier from outside, and had to re-derive
   * the census's reason by rebuilding a `ts.Program` beside the compiler and
   * guessing. Ranking work by a guessed root is how two rounds went to the
   * wrong place (`docs/DEFECT-PATTERNS.md` section 8).
   *
   * Reported, not judged: a refusal is often the CORRECT answer (a cell whose
   * write set is genuinely open must stay dynamic), so a count here is a
   * question to ask, never a defect by itself.
   */
  readonly censusAccounting: ReadonlyMap<string, CensusAccounting>
  /**
   * The frontend's evidence-policy tables: the six write-discovery
   * censuses above (`parameters`/`returns`/`local`/`field` bindings, plus
   * `collections` and `bags`), restated as evidence policies over one shared
   * `CellFacts` table -- see `normalize/cells/`. Computed alongside the
   * existing composition from the SAME inputs (`identities`, the settled
   * `valueFlow`, the reachable program), published here, and read by NOTHING
   * downstream yet: `structural.ts`'s `typeAt` chain still answers every
   * question above exactly as it does today. `agreement` is the instrument
   * this phase's gate needs -- per program, how many declarations this table
   * answers identically to that chain, how many differently, and how many
   * neither answers nor can be compared (a collection/bag fact, whose domains
   * are not yet ported -- see `normalize/cells/policies/index.ts`'s own
   * header for exactly why). Phase 4.2: `table.refusals` restates each
   * `twoOwnerClaims` row as a typed `CellRefusal` (`normalize/cells/model.ts`)
   * -- still read by nothing downstream, same as the rest of this table.
   */
  readonly cellFacts: CellFactsSummary
  /**
   * Nodes for which two of `normalize/structural.ts`'s rules both had an
   * answer -- the frontend's own finding channel.
   *
   * Empty unless `GEA_STRUCTURAL_DISAGREEMENT` is set. Forwarded here rather
   * than left on the mapper for the same reason `cellFacts` is: a script that
   * only wants to know what the rule set disagrees about should not have to
   * reach into a specialization view to find out.
   */
  readonly structuralDisagreements: readonly StructuralDisagreement[]
  /**
   * The copies of every generic class whose copies can differ in layout --
   * `StructuralMapper.classCopies`, read once typing is done and forwarded
   * to the deriver as its `ClassCopyPolicy`.
   */
  readonly classCopies: ReadonlyMap<DeclarationId, readonly ClassCopyKey[]>
  /**
   * Rules that answered outside their declared forms -- the 4.3 port's own
   * gate. Empty unless `GEA_STRUCTURAL_FORM_AUDIT` is set; non-empty means a
   * `forms` list is a false claim and some rule is being skipped for a form it
   * can really answer for.
   */
  readonly structuralFormViolations: readonly StructuralFormViolation[]
  /**
   * Every write-discovery refusal, typed and carrying the cell it is about.
   *
   * `parameters` is the COMPOSED view, so its list already carries the return,
   * local, field and JSDoc layers it wraps; only the two censuses that are not
   * in that chain are concatenated beside it. `compiler.ts` folds this into
   * `CompileResult.refusals`, which is the point of the exercise: until now a
   * census refusal was a number in a side table, and no caller asking "what did
   * this compilation refuse" could see one (the frontend is replaced, not instrumented).
   */
  readonly censusRefusals: readonly CensusRefusal[]
}

/** One census's own accounting of what it answered and what it declined. */
export interface CensusAccounting {
  /** Declarations this census gave a type to. */
  readonly bound: number
  /**
   * Why the rest were declined, counted by refusal ROOT.
   *
   * DERIVED from the census's typed refusal list rather than maintained beside
   * it (`censusRefusalCounts`). A count kept in parallel with the refusals it
   * counts is free to drift from them, which is the two-authorities defect this
   * refactor removes, in miniature. Read `FrontendResult.censusRefusals` when
   * the question is WHICH cell rather than how many.
   */
  readonly refusals: ReadonlyMap<string, number>
}

/**
 * The synthetic component every pre-graph diagnostic belongs to.
 *
 * A checker error happens before any authority component exists, so it cannot
 * name a real one. Inventing a plausible-looking component id instead would let
 * a reader join these rows against the graph and get an answer that is wrong.
 */
/**
 * `ledger.capture(work)`, with `work`'s answer kept in a list of its own
 * type: the ledger's `capture` is one generic function value whose `value`
 * field merges every caller's answer type, so only the requirements are read
 * back from it. `capture` runs `work` exactly once.
 */
const capturedBy = <T>(
  ledger: DeferredIntrinsicProtocolLedger,
  work: () => T
): { readonly value: T; readonly requirements: readonly IntrinsicProtocolRequirement[] } => {
  const answers: T[] = []
  const requirements = captureAnswer(ledger, () => {
    answers.push(work())
  }).requirements
  return { value: answers[0]!, requirements }
}

const checkerComponent = componentId('op|checker|reference|0' as Parameters<typeof componentId>[0])

/**
 * Checker errors the reachability walk relies on being reported wherever they
 * occur. `reachability.ts` drops a statement whose only possible effect is a
 * temporal-dead-zone throw because TypeScript reports a same-file use before
 * declaration; a pruned statement carrying one of these would otherwise lose
 * the throw silently.
 */
const reachabilityPremiseDiagnosticCodes: ReadonlySet<number> = new Set([2448, 2449, 2450, 2454, 2474])

/** The innermost node of `file` whose span holds `position`. */
const nodeAtPosition = (file: ts.SourceFile, position: number): ts.Node => {
  let current: ts.Node = file
  for (;;) {
    const inner: ts.Node | undefined = ts.forEachChild(current, (child) =>
      child.getStart(file) <= position && position < child.getEnd() ? child : undefined
    )
    if (!inner) return current
    current = inner
  }
}

/**
 * Whether a checker error sits in code the program never runs.
 *
 * A package compiled from source is type-checked against the dependency
 * versions this build resolved, not the ones its authors built with:
 * an adapter package's handler can assign an object literal to a context
 * class whose newer source declares a private `#field` the literal cannot
 * supply. When that handler is pruned (`reachability.ts`, a closure factory
 * nothing reads) none of its types reach the compiled program, so its error
 * describes nothing this compiler emits. A syntax error is never waived, and neither is anything
 * outside a compiled source file or among the premises above.
 */
const diagnosticIsInPrunedCode = (
  diagnostic: ts.Diagnostic,
  reachable: ProgramReachability,
  compiledFiles: ReadonlySet<ts.SourceFile>,
  syntactic: ReadonlySet<ts.Diagnostic>
): boolean => {
  const file = diagnostic.file
  if (!file || diagnostic.start === undefined || syntactic.has(diagnostic) || !compiledFiles.has(file)) return false
  if (reachabilityPremiseDiagnosticCodes.has(diagnostic.code)) return false
  return !nodeIsReachable(reachable, nodeAtPosition(file, diagnostic.start))
}

/**
 * The checker's "implicitly has an `any` type" family: a declaration with no
 * annotation whose type the checker could not infer. Exists only under
 * `noImplicitAny`.
 */
const implicitAnyDiagnosticCodes: ReadonlySet<number> = new Set([7005, 7006, 7008, 7019, 7031, 7034])

/** "Object is possibly 'null'/'undefined'" and its invocation forms. Exist only under `strictNullChecks`. */
const possiblyNullishDiagnosticCodes: ReadonlySet<number> = new Set([2531, 2532, 2533, 18047, 18048, 18049, 2721, 2722, 2723])

const isJavaScriptFile = (fileName: string): boolean => /\.(?:js|mjs|cjs|jsx)$/.test(fileName)

/**
 * Whether a checker error exists only because the CONSUMER's strictness
 * reached a JavaScript package that was never written under it.
 *
 * `checkJs` is how JSDoc types are read at all, so a published JavaScript
 * package is checked with the project's own `strict`: a small untyped
 * dependency deep in a package's graph reports "implicitly has an
 * `any` type" for every parameter and "'arr' is possibly 'undefined'" where
 * their own control flow already guarantees the array. TypeScript has no
 * per-file strictness to say the package opted out, so the two options' own
 * diagnostics are waived in JavaScript under `node_modules` -- and nothing
 * else is:
 *
 * - The types do not change. The program is still checked strictly: an
 *   untyped parameter is `any` -- the dynamic boundary a program that declares
 *   nothing has, carried and counted as such -- and a possibly-`undefined`
 *   read keeps its `| undefined` type, so lowering it still has to be the
 *   checked access JavaScript performs, or it surfaces as a lowering root.
 * - Every other diagnostic in the same file stays a root, and so does every
 *   one of these in TypeScript or in JavaScript the project itself contains:
 *   there the annotation is the author's to write.
 */
const foreignStrictnessDiagnostic = (diagnostic: ts.Diagnostic): boolean => {
  const file = diagnostic.file
  if (!file || !isJavaScriptFile(file.fileName) || !/[\\/]node_modules[\\/]/.test(file.fileName)) return false
  return implicitAnyDiagnosticCodes.has(diagnostic.code) || possiblyNullishDiagnosticCodes.has(diagnostic.code)
}

/** A checked JavaScript loop can still get TS18047 when its guarded reader
 * is nested in a whole-cell assignment to the same variable. Only cross
 * wrappers that evaluate no user code before the property receiver. */
const immediatelyGuardedNullRead = (diagnostic: ts.Diagnostic, checker: ts.TypeChecker): boolean => {
  const { code, file, start } = diagnostic
  if (code !== 18047 || !file || start === undefined || !isJavaScriptFile(file.fileName)) return false
  const read = nodeAtPosition(file, start)
  if (!ts.isIdentifier(read)) return false
  const symbol = checker.getSymbolAtLocation(read)
  const binding = symbol?.valueDeclaration
  if (
    !binding ||
    !ts.isVariableDeclaration(binding) ||
    binding.type ||
    ts.getJSDocType(binding) ||
    !ts.findAncestor(binding.parent, ts.isFunctionLike) ||
    ts.findAncestor(read.parent, ts.isWithStatement)
  )
    return false
  let current: ts.Node = read.parent
  if ((!ts.isPropertyAccessExpression(current) && !ts.isElementAccessExpression(current)) || current.expression !== read) return false
  let parent = current.parent
  while (
    ts.isParenthesizedExpression(parent) ||
    (ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ((parent.left === current && current === read.parent) || (parent.right === current && ts.isIdentifier(parent.left))))
  ) {
    current = parent
    parent = current.parent
  }
  const condition =
    ts.isConditionalExpression(parent) && parent.whenFalse === current
      ? parent.condition
      : ts.isBinaryExpression(parent) && parent.right === current && parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
        ? parent.left
        : null
  if (!condition) return false
  const comparison = unwrapErasedExpression(condition)
  if (
    !ts.isBinaryExpression(comparison) ||
    comparison.operatorToken.kind !==
      (ts.isConditionalExpression(parent) ? ts.SyntaxKind.EqualsEqualsEqualsToken : ts.SyntaxKind.ExclamationEqualsEqualsToken)
  )
    return false
  const left = unwrapErasedExpression(comparison.left)
  const right = unwrapErasedExpression(comparison.right)
  const checked = left.kind === ts.SyntaxKind.NullKeyword ? right : right.kind === ts.SyntaxKind.NullKeyword ? left : null
  return checked !== null && ts.isIdentifier(checked) && checker.getSymbolAtLocation(checked) === symbol
}

/**
 * Whether an implicit-`any` error in a JavaScript file names a declaration the
 * binding census has typed.
 *
 * The error states one fact: the CHECKER has no type there. The census is the
 * authority that answers exactly that question from the declaration's own
 * writes and call sites, and every consumer asks it before the checker
 * (`censusedTypeAt`). When it has an answer that is not `any`, the program is
 * typed at that declaration and the error describes nothing the compiler
 * emits; otherwise the error stays a root, alongside the census's own
 * refusal. TypeScript files are never waived: there the annotation is the
 * author's to write.
 */
const implicitAnyTypedByCensus = (
  diagnostic: ts.Diagnostic,
  census: { readonly typeAt: (node: ts.Node) => ts.Type | null },
  checker: ts.TypeChecker
): boolean => {
  const file = diagnostic.file
  if (!file || diagnostic.start === undefined || !implicitAnyDiagnosticCodes.has(diagnostic.code)) return false
  if (!isJavaScriptFile(file.fileName)) return false
  let node: ts.Node | undefined = nodeAtPosition(file, diagnostic.start)
  for (let depth = 0; node !== undefined && depth < 4 && !ts.isSourceFile(node); depth++, node = node.parent) {
    const type = census.typeAt(node)
    if (type === null) continue
    return !/\bany\b/.test(checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation))
  }
  return false
}

/** The checker can keep the initializer type of an unannotated JavaScript
 * local after a later assignment. The write census owns the storage when it
 * proves disjoint alternatives for the same binding. Only a whole-cell
 * assignment, a for-in key store, or a case label matching that inferred
 * union can use the proof. */
const localUnionAdmitsDiagnostic = (
  diagnostic: ts.Diagnostic,
  census: Pick<ParameterBindingCensus, 'unionArmsAt'>,
  checker: ts.TypeChecker,
  flow: ValueFlowIndex
): boolean => {
  const { file, start } = diagnostic
  if (
    (diagnostic.code !== 2322 && diagnostic.code !== 2405 && diagnostic.code !== 2538 && diagnostic.code !== 2678) ||
    !file ||
    start === undefined ||
    !isJavaScriptFile(file.fileName)
  )
    return false
  const node = nodeAtPosition(file, start)
  let binding: ts.Expression
  let compared: ts.Expression | undefined
  let cases: ts.CaseBlock | undefined
  if (diagnostic.code === 2322 && ts.isBinaryExpression(node.parent)) {
    const assignment = node.parent
    if (assignment.left !== node || assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return false
    binding = assignment.left
    compared = assignment.right
  } else if (diagnostic.code === 2405 && ts.isIdentifier(node) && ts.isForInStatement(node.parent) && node.parent.initializer === node) {
    binding = node
  } else if (
    diagnostic.code === 2538 &&
    ts.isIdentifier(node) &&
    ts.isElementAccessExpression(node.parent) &&
    node.parent.argumentExpression === node
  ) {
    binding = node
  } else if (diagnostic.code === 2678 && ts.isCaseClause(node.parent) && node.parent.expression === node) {
    const statement = node.parent.parent.parent
    if (!ts.isSwitchStatement(statement)) return false
    binding = statement.expression
    compared = node.parent.expression
    cases = statement.caseBlock
  } else return false
  if (!ts.isIdentifier(binding)) return false
  const symbol = checker.getSymbolAtLocation(binding)
  const declaration = symbol?.valueDeclaration
  if (!declaration || !ts.isVariableDeclaration(declaration) || declaration.type || ts.getJSDocType(declaration)) return false
  const arms = census.unionArmsAt(cases || diagnostic.code === 2538 ? binding : declaration)
  if (!arms?.length) return false
  const stableIterationRead = () => isStableForInKeyRead(checker, flow, binding, declaration)
  if (diagnostic.code === 2538 && !stableIterationRead()) return false
  // TypeScript's narrowing inside a case still uses its original discriminant
  // type. This check only validates the label comparison against native storage.
  if (cases) {
    const name = binding.text
    const mentionsBinding = (child: ts.Node): boolean =>
      (ts.isIdentifier(child) && child.text === name && checker.getSymbolAtLocation(child) === symbol) ||
      ts.forEachChild(child, mentionsBinding) === true
    if (mentionsBinding(cases) && !stableIterationRead()) return false
  }
  const value = compared ? checker.getTypeAtLocation(compared) : checker.getStringType()
  if ((value.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) !== 0) return false
  return (value.isUnion() ? value.types : [value]).every((alternative) => arms.some((arm) => checker.isTypeAssignableTo(alternative, arm)))
}

/** An unannotated JavaScript record does not promise that replacing a
 * throwing placeholder will keep throwing. Storage and call admission still
 * have to account for the new function and every actual caller. */
const inferredThrowingSlotReplacement = (diagnostic: ts.Diagnostic, checker: ts.TypeChecker): boolean => {
  const { code, file, start } = diagnostic
  if (code !== 2322 || !file || start === undefined || !isJavaScriptFile(file.fileName)) return false
  const site = nodeAtPosition(file, start)
  const property = ts.findAncestor(site, ts.isPropertyAssignment)
  if (!property || !ts.isObjectLiteralExpression(property.parent) || !ts.isIdentifier(property.name)) return false
  if (start !== property.name.getStart(file) && start !== property.initializer.getStart(file)) return false
  const replacement = property.parent
  const assignment = replacement.parent
  if (
    !ts.isBinaryExpression(assignment) ||
    assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
    assignment.right !== replacement ||
    !ts.isPropertyAccessExpression(assignment.left)
  )
    return false
  let receiver = assignment.left.expression
  while (ts.isPropertyAccessExpression(receiver)) receiver = receiver.expression
  if (!ts.isIdentifier(receiver)) return false
  const binding = checker.getSymbolAtLocation(receiver)?.valueDeclaration
  if (!binding || !ts.isVariableDeclaration(binding) || binding.type || ts.getJSDocType(binding)) return false
  const expected = checker.getTypeAtLocation(assignment.left).getProperty(property.name.text)
  const old = expected?.valueDeclaration
  if (
    !old ||
    !ts.isPropertyAssignment(old) ||
    !isJavaScriptFile(old.getSourceFile().fileName) ||
    !ts.isFunctionExpression(old.initializer) ||
    old.initializer.parameters.length !== 0 ||
    old.initializer.type ||
    ts.getJSDocReturnType(old.initializer) ||
    old.initializer.body.statements.length !== 1 ||
    !ts.isThrowStatement(old.initializer.body.statements[0]!)
  )
    return false
  let source: ts.Node = old
  while (ts.isPropertyAssignment(source) || ts.isObjectLiteralExpression(source)) source = source.parent
  return (
    ts.isVariableDeclaration(source) &&
    source.initializer !== undefined &&
    !source.type &&
    !ts.getJSDocType(source) &&
    checker.getContextualType(source.initializer) === undefined &&
    checker.getTypeAtLocation(property.initializer).getCallSignatures().length > 0
  )
}

/** Old browser sources compare typeof with the legacy host spelling
 * "unknown". Modern typeof still evaluates its operand, then compares an
 * ordinary string; the checker's overlap diagnostic does not change that. */
const legacyTypeofComparisonDiagnostic = (diagnostic: ts.Diagnostic): boolean => {
  const { file, start, length } = diagnostic
  if (diagnostic.code !== 2367 || !file || start === undefined || length === undefined || !isJavaScriptFile(file.fileName)) return false
  const comparison = ts.findAncestor(nodeAtPosition(file, start), ts.isBinaryExpression)
  if (!comparison || comparison.getStart(file) !== start || comparison.end !== start + length) return false
  const { left, right, operatorToken } = comparison
  if (operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken && operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
    return false
  const [typeOf, expected] = ts.isTypeOfExpression(left) ? [left, right] : [right, left]
  return ts.isTypeOfExpression(typeOf) && ts.isStringLiteralLike(expected) && expected.text === 'unknown'
}

const absentGlobalGuardTruth = (guard: ts.Expression, name: string, hasNoCell: (node: ts.Node) => boolean): boolean | undefined => {
  if (ts.isParenthesizedExpression(guard)) return absentGlobalGuardTruth(guard.expression, name, hasNoCell)
  if (!ts.isBinaryExpression(guard)) return undefined
  const { left, right, operatorToken } = guard
  if (operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || operatorToken.kind === ts.SyntaxKind.BarBarToken) {
    const leftTruth = absentGlobalGuardTruth(left, name, hasNoCell)
    if (leftTruth === undefined) return undefined
    const continues = operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? leftTruth : !leftTruth
    return continues ? absentGlobalGuardTruth(right, name, hasNoCell) : leftTruth
  }
  const equal = operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
  if (!equal && operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return undefined
  const probe = ts.isTypeOfExpression(left) ? left : right
  const literal = probe === left ? right : left
  if (!ts.isTypeOfExpression(probe) || !ts.isIdentifier(probe.expression) || !ts.isStringLiteralLike(literal)) return undefined
  if (probe.expression.text !== name || !hasNoCell(probe.expression)) return undefined
  return (literal.text === 'undefined') === equal
}

// This uses the same bare typeof fact as the branch solver. Only uses of
// the name tested by the guard can consume this checker diagnostic exception.
const unreachableOptionalGlobalUse = (use: ts.Node, name: string, hasNoCell: (node: ts.Node) => boolean): boolean => {
  for (let child: ts.Node = use; child.parent; child = child.parent) {
    const parent = child.parent
    if (ts.isConditionalExpression(parent) || ts.isIfStatement(parent)) {
      const guard = ts.isIfStatement(parent) ? parent.expression : parent.condition
      const yes = ts.isIfStatement(parent) ? parent.thenStatement : parent.whenTrue
      const no = ts.isIfStatement(parent) ? parent.elseStatement : parent.whenFalse
      const truth = absentGlobalGuardTruth(guard, name, hasNoCell)
      if ((truth === false && child === yes) || (truth === true && child === no)) return true
    } else if (ts.isBinaryExpression(parent) && parent.right === child) {
      const operator = parent.operatorToken.kind
      if (operator !== ts.SyntaxKind.AmpersandAmpersandToken && operator !== ts.SyntaxKind.BarBarToken) continue
      const truth = absentGlobalGuardTruth(parent.left, name, hasNoCell)
      if (truth !== undefined && truth !== (operator === ts.SyntaxKind.AmpersandAmpersandToken)) return true
    }
  }
  return false
}

/** A hoisted local function can be defined before a feature guard yet
 * have every use within its dead arm, possibly through other local helpers.
 * A cycle is dead only if the complete walk finds no unguarded use out of it. */
const unreachableOptionalGlobalRead = (
  name: ts.Identifier,
  hasNoCell: (node: ts.Node) => boolean,
  checker: ts.TypeChecker,
  mutations: GlobalHostMutationTaint | null
): boolean => {
  const guarded = (use: ts.Node): boolean => unreachableOptionalGlobalUse(use, name.text, hasNoCell)
  if (guarded(name)) return true
  if (
    !mutations ||
    mutations.has('*') ||
    mutations.writtenGlobalNames.has(name.text) ||
    keySetTouches(mutations.surfaceKeys, { names: [name.text] })
  )
    return false
  const visited = new Set<ts.FunctionDeclaration>()
  const deadHelper = (use: ts.Node): boolean => {
    const helper = ts.findAncestor(use.parent, ts.isFunctionDeclaration)
    if (!helper?.name || !helper.body || !ts.isBlock(helper.parent)) return false
    const owner = helper.parent.parent
    if (!ts.isFunctionLike(owner) || !('body' in owner) || owner.body !== helper.parent) return false
    const symbol = checker.getSymbolAtLocation(helper.name)
    if (!symbol || symbol.declarations?.length !== 1) return false
    if (visited.has(helper)) return true
    visited.add(helper)
    const inspect = (node: ts.Node): boolean | undefined => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node !== helper.name && node.text === helper.name!.text) {
        const referenced = ts.isShorthandPropertyAssignment(node.parent)
          ? checker.getShorthandAssignmentValueSymbol(node.parent)
          : checker.getSymbolAtLocation(node)
        if (referenced === symbol && !guarded(node) && !deadHelper(node)) return true
      }
      return ts.forEachChild(node, inspect)
    }
    return !ts.forEachChild(owner, inspect)
  }
  return deadHelper(name)
}

const voidTruthinessCall = (diagnostic: ts.Diagnostic, checker: ts.TypeChecker, flow: ValueFlowIndex): ts.CallExpression | null => {
  const { code, file, start, length } = diagnostic
  if (code !== 1345 || !file || start === undefined || length === undefined || !isJavaScriptFile(file.fileName)) return null
  const tested = nodeAtPosition(file, start)
  // The checker reports the whole call, while the position lookup lands on
  // its first token. Use the full span to avoid selecting an enclosing call.
  const direct = ts.findAncestor(
    tested,
    (node): node is ts.CallExpression => ts.isCallExpression(node) && node.getStart(file) === start && node.end === start + length
  )
  if (direct) return direct
  if (!ts.isIdentifier(tested)) return null
  const declaration = checker.getSymbolAtLocation(tested)?.valueDeclaration
  if (!declaration || !ts.isVariableDeclaration(declaration) || declaration.type || ts.getJSDocType(declaration)) return null
  const initializer = declaration.initializer
  if (!initializer || !ts.isCallExpression(initializer)) return null
  const writes = flow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole')
  return writes.length === 1 && writes[0]?.edge === 'declaration-initializer' ? initializer : null
}

const javaScriptArityDiagnosticCall = (diagnostic: ts.Diagnostic, checker: ts.TypeChecker): ts.CallExpression | null => {
  const { code, file, start, length } = diagnostic
  if (code !== 2554 || !file || start === undefined || length === undefined || !isJavaScriptFile(file.fileName)) return null
  for (let node: ts.Node | undefined = nodeAtPosition(file, start); node && !ts.isStatement(node); node = node.parent) {
    if (!ts.isCallExpression(node) || node.arguments.some(ts.isSpreadElement)) continue
    const arity = checker.getResolvedSignature(node)?.getParameters().length
    if (arity === undefined || node.arguments.length === arity) continue
    if (node.arguments.length < arity) {
      const callee = node.expression
      const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee
      if (start + length === name.end && (start === name.getStart(file) || start === callee.getStart(file))) return node
      continue
    }
    const firstExtra = node.arguments[arity]!
    const lastExtra = node.arguments[node.arguments.length - 1]!
    if (start === firstExtra.getStart(file) && start + length === lastExtra.end) return node
  }
  return null
}

const javaScriptMissingProperty = (diagnostic: ts.Diagnostic): ts.PropertyAccessExpression | null => {
  const { code, file, start, length } = diagnostic
  if ((code !== 2339 && code !== 2551) || !file || start === undefined || length === undefined || !isJavaScriptFile(file.fileName))
    return null
  const name = nodeAtPosition(file, start)
  const access = name.parent
  if (!ts.isIdentifier(name) || !access || !ts.isPropertyAccessExpression(access) || access.name !== name || name.end !== start + length)
    return null
  return access
}

const javaScriptUnindexedElement = (diagnostic: ts.Diagnostic): ts.ElementAccessExpression | null => {
  const { code, file, start, length } = diagnostic
  if (code !== 7053 || !file || start === undefined || length === undefined || !isJavaScriptFile(file.fileName)) return null
  const access = ts.findAncestor(nodeAtPosition(file, start), ts.isElementAccessExpression)
  return access && access.getStart(file) === start && access.end === start + length ? access : null
}

const javaScriptSimplePropertyStore = (property: ts.PropertyAccessExpression | ts.ElementAccessExpression): boolean =>
  ts.isBinaryExpression(property.parent) &&
  property.parent.left === property &&
  property.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken

const javaScriptInferredPrototypeReceiverStore = (property: ts.PropertyAccessExpression): boolean => {
  if (property.expression.kind !== ts.SyntaxKind.ThisKeyword) return false
  const owner = ts.findAncestor(property, ts.isFunctionLike)
  if (!owner || !ts.isFunctionExpression(owner) || !ts.isPropertyAssignment(owner.parent) || owner.parent.initializer !== owner)
    return false
  const methods = owner.parent.parent
  const install = methods.parent
  if (!ts.isObjectLiteralExpression(methods) || !ts.isCallExpression(install) || install.arguments[1] !== methods) return false
  const target = install.arguments[0]
  // The source transform supplies a receiver for the copied method's native
  // call frame. That annotation describes the constructor's inferred instance,
  // which need not already declare every expando the method adds later.
  return (
    !!target &&
    ts.isPropertyAccessExpression(target) &&
    target.name.text === 'prototype' &&
    ts.getJSDocTags(owner).some((tag) => tag.tagName.text === 'gea-inferred-prototype-receiver')
  )
}

const javaScriptFreshReceiverStore = (property: ts.PropertyAccessExpression, checker: ts.TypeChecker, flow: ValueFlowIndex): boolean => {
  const receiver = property.expression
  if (!ts.isIdentifier(receiver)) return false
  const binding = checker.getSymbolAtLocation(receiver)?.valueDeclaration
  if (!binding || !ts.isVariableDeclaration(binding) || binding.type || ts.getJSDocType(binding)) return false
  const writes = flow.writesToDeclaration(binding).filter((write) => write.slot === 'whole')
  return (
    writes.length > 0 &&
    writes.every((write) => {
      let value = write.value
      if (!value || (write.edge !== 'declaration-initializer' && write.edge !== 'identifier-assignment')) return false
      while (ts.isParenthesizedExpression(value) && !ts.getJSDocTypeTag(value)) value = value.expression
      if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken) value = value.right
      if (!ts.isNewExpression(value)) return false
      const selected = sourceConstructorSelectionsOf(checker, flow, value.expression)
      // A JavaScript factory can publish a source constructor as its resolved
      // signature. Use it only for checker admission, never as a native storage
      // or dispatch proof: the constructor and the property write still certify.
      const signature = checker.getResolvedSignature(value)?.declaration
      const owners = selected ?? (signature && ts.isFunctionDeclaration(signature) && signature.body ? [signature] : null)
      return (
        !!owners?.length &&
        owners.every((owner) => {
          const returned = sourceConstructorReturnValuesOf(checker, flow, owner)
          return returned !== null && returned.every((result) => result.kind === ts.SyntaxKind.ThisKeyword)
        })
      )
    })
  )
}

const sourceTargetReturnsOnlyUndefined = (target: ts.SignatureDeclaration): boolean => {
  if (
    !ts.isFunctionDeclaration(target) &&
    !ts.isFunctionExpression(target) &&
    !ts.isMethodDeclaration(target) &&
    !ts.isArrowFunction(target)
  )
    return false
  if (
    !target.body ||
    !ts.isBlock(target.body) ||
    target.asteriskToken ||
    ts.getModifiers(target)?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
  )
    return false
  const returnsValue = (node: ts.Node): boolean => {
    if (ts.isReturnStatement(node)) return node.expression !== undefined
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return false
    return ts.forEachChild(node, returnsValue) === true
  }
  return !returnsValue(target.body)
}

const translateDiagnostic = (diagnostic: ts.Diagnostic, ordinal: number): DiagnosticEvidence => {
  const file = diagnostic.file
  const position = file && diagnostic.start !== undefined ? file.getLineAndCharacterOfPosition(diagnostic.start) : null
  return {
    id: `checker/${diagnostic.code}/${ordinal}`,
    component: checkerComponent,
    operation: null,
    missingPrimitive: null,
    message: ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '),
    // Display only: this location never decides whether anything compiles.
    location: file && position ? { file: file.fileName, line: position.line + 1, column: position.character + 1 } : null
  }
}

/**
 * The declaration identities an installed host denied.
 *
 * The projection places a cell for every ambient declaration the frontend's own
 * census reached, and turns each into an `extern`. A name a host has said it
 * does not provide still needs a cell -- a program that reads it must read
 * something -- but it must not be an `extern`, because no object file defines
 * it. This is the set that tells the two apart, derived from the one census
 * that also answers the value's TYPE, so a cell cannot be external in one place
 * and absent in another. See `absent-globals.ts`.
 */
/**
 * Whether every file in this build evaluates strict regardless of its own
 * syntax. `alwaysStrict` -- implied by `strict` -- is the whole answer: it makes
 * tsc parse each file in strict mode and write a `'use strict'` prologue into
 * the emitted output, so node runs it strict whether it is a Module or a Script.
 *
 * The `module` setting is NOT this fact, though it stood here as one. `module:
 * ESNext` says how a MODULE is emitted; it does not make a file with no import
 * and no export into a module, and such a file is a Script and sloppy unless
 * something else says otherwise. Reading the module setting here answered
 * "strict" for every script in an ESM build and "sloppy" for every file in a
 * `module: CommonJS` build that set `strict: true` -- wrong in both directions.
 * The per-file half (external module, `'use strict'` prologue, class body) is
 * `isStrictContext`'s, and it already had it.
 */
const buildIsAlwaysStrict = (options: ts.CompilerOptions): boolean => options.alwaysStrict ?? options.strict ?? false

/** `PromiseLike<T>`'s declaration, resolved the way `promiseDeclarationOf` resolves `Promise`: by name, with no use site. */
const promiseLikeDeclarationOf = (
  checker: ts.TypeChecker,
  identities: IdentityTable,
  files: readonly ts.SourceFile[]
): DeclarationId | null => {
  const anchor = files[0]
  if (!anchor) return null
  const symbol = checker.resolveName('PromiseLike', anchor, ts.SymbolFlags.Interface, false)
  return symbol ? identities.symbolDeclarationId(symbol, anchor) : null
}

const absentBindingIds = (absent: AbsentGlobalCensus, identities: IdentityTable): ReadonlySet<DeclarationId> => {
  const denied = new Set<DeclarationId>()
  for (const declaration of absent.declarations) denied.add(identities.declarationIdOf(declaration))
  return denied
}

/**
 * The named ambient classes and the ambient variable declarations of one file,
 * in source order: every node the native-constructor scan can admit.
 *
 * Which nodes those are is a pure function of the tree, and a declaration
 * file's tree is shared across compiles (`shared-declaration-files.ts`), so the
 * whole-file walk is done once per file rather than once per compile. Ambient
 * declarations cannot nest inside a function or expression body, but the walk
 * stays a full one rather than assuming that: it is the cached part, so its cost
 * is paid once.
 */
const nativeConstructorCandidates = new WeakMap<ts.SourceFile, readonly (ts.ClassDeclaration | ts.VariableDeclaration)[]>()
const nativeConstructorCandidatesOf = (file: ts.SourceFile): readonly (ts.ClassDeclaration | ts.VariableDeclaration)[] => {
  const known = nativeConstructorCandidates.get(file)
  if (known !== undefined) return known
  const found: (ts.ClassDeclaration | ts.VariableDeclaration)[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node) && node.name && isAmbientDeclaration(node)) found.push(node)
    else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isAmbientDeclaration(node)) found.push(node)
    ts.forEachChild(node, visit)
  }
  visit(file)
  nativeConstructorCandidates.set(file, found)
  return found
}

/**
 * `FrontendResult.locationOfNode` and its three twins, built from the source
 * files and their identities alone.
 *
 * Module level, not written inside `runFrontend`, because V8 gives every
 * closure a function creates one shared context: an arrow written there kept
 * the whole frontend -- the program and its checker, every census, every
 * value-flow index, every specialization view -- alive for the rest of the
 * compile, through four functions that only read source text. Nothing after
 * the frontend reads the checker.
 *
 * Eager and tree-free: everything the four answers read -- each node's start
 * and end, and its declaration name -- is copied out by ordinal when the
 * frontend returns, so the `ts.SourceFile`s die with it. Answering lazily kept
 * every AST and its binder symbols (147 MB on a 48K-line app) alive through
 * the whole backend for a handful of diagnostics. Keyed by
 * `positionKeyOfNode` -- file and ordinal, kind and monomorphization suffix
 * both dropped -- so a monomorphized copy resolves to the root it was cut
 * from, and a DeclarationId, which never carries a kind, resolves through the
 * same table.
 */
interface LocatedFile {
  readonly origins?: LuaExternalOrigins
  readonly fileName: string
  readonly text: string
  /** Filled on the first location asked of the file. */
  lineStarts: readonly number[] | null
  /** `node.getStart()` by ordinal, or -1 for a node with no real position. */
  readonly starts: Int32Array
  readonly ends: Int32Array
  /** The ordinal of the identifier `ts.getNameOfDeclaration` answers, or -1. */
  readonly names: Int32Array
  /** A name whose `text` is not its source slice (a unicode escape). */
  readonly spelledNames: ReadonlyMap<number, string>
}

const locateFile = (file: ts.SourceFile, origins?: LuaExternalOrigins): LocatedFile => {
  const ordinals = walkOrdinals(file)
  const count = ordinals.size
  const starts = new Int32Array(count).fill(-1)
  const ends = new Int32Array(count)
  const names = new Int32Array(count).fill(-1)
  const spelledNames = new Map<number, string>()
  for (const [node, ordinal] of ordinals.entries()) {
    starts[ordinal] = node.getStart(file)
    ends[ordinal] = node.end
    const name = ts.getNameOfDeclaration(node as ts.Declaration)
    if (!name || !ts.isIdentifier(name)) continue
    const at = ordinals.get(name)
    // An escape is always longer than what it spells, so equal length is equal text.
    if (at !== undefined) names[ordinal] = at
    if (at === undefined || name.end - name.getStart(file) !== name.text.length) spelledNames.set(ordinal, name.text)
  }
  return {
    fileName: file.fileName,
    text: file.text,
    lineStarts: null,
    starts,
    ends,
    names,
    spelledNames,
    ...(origins?.generated === file.text ? { origins } : {})
  }
}

/** TypeScript's own line breaks (`computeLineStarts`): CR LF, CR, LF, LS and PS. */
const lineStartsOf = (text: string): readonly number[] => {
  const starts = [0]
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at)
    if (code === 13 && text.charCodeAt(at + 1) === 10) continue
    if (code === 10 || code === 13 || code === 0x2028 || code === 0x2029) starts.push(at + 1)
  }
  return starts
}

const lineAndCharacterOf = (file: LocatedFile, position: number): { readonly line: number; readonly character: number } => {
  const starts = (file.lineStarts ??= lineStartsOf(file.origins?.original ?? file.text))
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (starts[middle]! <= position) low = middle
    else high = middle - 1
  }
  return { line: low, character: position - starts[low]! }
}

const createSourceLocator = (
  files: readonly (readonly [identity: string, file: ts.SourceFile])[],
  origins?: ReadonlyMap<string, LuaExternalOrigins>
) => {
  const located = new Map<string, LocatedFile>()
  for (const [identity, file] of files) if (!located.has(identity)) located.set(identity, locateFile(file, origins?.get(file.fileName)))
  const at = (key: string): { readonly file: LocatedFile; readonly ordinal: number } | null => {
    const split = key.lastIndexOf('|')
    const file = split < 0 ? undefined : located.get(key.slice(0, split))
    const text = key.slice(split + 1)
    const ordinal = Number(text)
    if (file === undefined || !Number.isInteger(ordinal) || String(ordinal) !== text || ordinal < 0 || ordinal >= file.starts.length)
      return null
    return file.starts[ordinal]! < 0 ? null : { file, ordinal }
  }
  const locationOf = (found: ReturnType<typeof at>): DiagnosticLocation | null => {
    if (!found) return null
    const start = found.file.starts[found.ordinal]!
    const original = found.file.origins ? luaExternalPosition(found.file.origins, start) : start
    if (original === null) return null
    const { line, character } = lineAndCharacterOf(found.file, original)
    return { file: found.file.fileName, line: line + 1, column: character + 1 }
  }
  const textAt = (file: LocatedFile, ordinal: number): string => file.text.substring(file.starts[ordinal]!, file.ends[ordinal]!)
  const namedLocation = (key: string) => {
    const found = at(key)
    if (!found) return null
    const { file, ordinal } = found
    const identifier = file.names[ordinal]!
    if (identifier < 0 || file.starts[identifier]! < 0) return null
    const position = locationOf({ file, ordinal: identifier })
    return position && { ...position, name: file.spelledNames.get(ordinal) ?? textAt(file, identifier) }
  }
  return {
    locationOfNode: (node: NodeId): DiagnosticLocation | null => locationOf(at(positionKeyOfNode(node))),
    textOfNode: (node: NodeId): string | null => {
      const found = at(positionKeyOfNode(node))
      return found ? textAt(found.file, found.ordinal) : null
    },
    locationOfDeclaration: (declaration: DeclarationId): DiagnosticLocation | null => locationOf(at(positionKeyOfDeclaration(declaration))),
    namedLocationOfNode: (node: NodeId) => namedLocation(positionKeyOfNode(node)),
    namedLocationOfDeclaration: (id: DeclarationId) => namedLocation(positionKeyOfDeclaration(id)),
    nameOfDeclaration: (declaration: DeclarationId): string | null => {
      const found = at(positionKeyOfDeclaration(declaration))
      if (!found) return null
      const spelled = found.file.spelledNames.get(found.ordinal)
      if (spelled !== undefined) return spelled
      const name = found.file.names[found.ordinal]!
      return name < 0 ? null : textAt(found.file, name)
    }
  }
}

const sourceTransformRequirement = (
  file: ts.SourceFile,
  protocol: import('./source-transform-protocol.js').SourceTransformProtocol,
  checker?: ts.TypeChecker,
  flow?: ValueFlowIndex
): IntrinsicProtocolRequirement => {
  const base = { intrinsic: protocol.intrinsic, location: file }
  if ('standardGlobalBinding' in protocol) return { ...base, standardGlobalBinding: true }
  if ('callablePrototypeMember' in protocol)
    return { ...base, callableOwnKeys: { prototypeMember: protocol.callablePrototypeMember, keys: { names: protocol.ownKeys } } }
  if ('ownKeyCapture' in protocol && protocol.ownKeyCapture)
    return {
      ...base,
      member: protocol.member,
      transformedCaptureMarker: protocol.ownKeyCapture.marker,
      transformedOwnKeyCapture: { flow }
    }
  if ('assignCapture' in protocol && protocol.assignCapture) {
    const marker = protocol.assignCapture.marker
    const capture = transformedAssignmentCaptureOf(file, marker)
    if (capture && checker && flow) {
      const requirements = capture.calls.map((call) => transformedAssignmentCaptureRequirement(checker, flow, call))
      if (requirements.every((requirement) => requirement !== null) && requirements[0]) return requirements[0]
    }
    return { ...base, member: protocol.member, transformedCaptureMarker: marker }
  }
  if (protocol.member !== undefined) return { ...base, member: protocol.member }
  return { ...base, prototypeKeys: { names: protocol.prototypeKeys } }
}

type FrontendRetry =
  | { readonly retry: 'commonjs'; readonly retainedFiles: readonly string[] }
  | { readonly retry: 'intrinsics'; readonly accepts: IntrinsicReplayAcceptance }

const runFrontendAttempt = (
  stated: FrontendInput,
  retainedCommonJsFiles: ReadonlySet<string>,
  acceptsIntrinsic?: IntrinsicReplayAcceptance
): FrontendResult | FrontendRetry => {
  const timing = createFrontendTiming('phases')
  let input = stated
  // Only hosts supplying Lua traceback maps provide this narrow debug API.
  // Inject a separate declaration so user source offsets remain unchanged.
  const debugFile = input.luaHostSourceMap ? fileURLToPath(new URL('./lua-traceback-host.d.ts', import.meta.url)) : undefined
  const sourceOverlay = debugFile
    ? new Map(input.sourceOverlay).set(debugFile, 'declare const debug: { readonly traceback: (this: void) => string }')
    : input.sourceOverlay
  const compiled = createProgram({
    ...(input.packageSources ? { packageSources: input.packageSources } : {}),
    ...(input.declarationModules ? { declarationModules: input.declarationModules } : {}),
    rootFileNames: debugFile ? [...input.rootFileNames, debugFile] : input.rootFileNames,
    options: {
      ...defaultCompilerOptions,
      ...(input.resolveJsonModule ? { resolveJsonModule: true, allowSyntheticDefaultImports: true } : {}),
      ...(input.commonJs ? { module: ts.ModuleKind.CommonJS, moduleResolution: ts.ModuleResolutionKind.Node10 } : {}),
      ...(input.classicJsx ? { jsx: ts.JsxEmit.React, ...input.classicJsx } : {}),
      ...(input.experimentalDecorators === undefined ? {} : { experimentalDecorators: input.experimentalDecorators }),
      ...(input.ambientTypePackages ? { types: [...input.ambientTypePackages] } : {}),
      ...(input.alwaysStrict === undefined ? {} : { alwaysStrict: input.alwaysStrict }),
      ...(input.strictNullChecks === undefined ? {} : { strictNullChecks: input.strictNullChecks }),
      ...(input.verbatimModuleSyntax === undefined ? {} : { verbatimModuleSyntax: input.verbatimModuleSyntax }),
      ...(input.useDefineForClassFields === undefined ? {} : { useDefineForClassFields: input.useDefineForClassFields })
    },
    dynamicFallback: input.dynamicFallback ?? false,
    projectFileName: input.projectFileName ?? null,
    ...(sourceOverlay ? { sourceOverlay } : {}),
    ...(input.resolutionProbe ? { resolutionProbe: input.resolutionProbe } : {}),
    ...(input.moduleResolution ? { moduleResolution: input.moduleResolution } : {}),
    ...(input.requireModuleResolution ? { requireModuleResolution: input.requireModuleResolution } : {}),
    ...(input.typesOnlyPackages ? { typesOnlyPackages: input.typesOnlyPackages } : {}),
    commonJsGlobals: input.commonJsGlobals ?? new Map<string, CommonJsWrapperDeclaration>(),
    commonJsBuiltinModules: input.commonJsBuiltinModules ?? new Map<string, string>(),
    commonJsBuiltinModuleSources: input.commonJsBuiltinModuleSources ?? new Map<string, string>(),
    hostMethodBindings: input.hostMethodBindings ?? new Map<string, ReadonlyMap<string, HostMethodBinding>>(),
    ...(input.statedModuleSet ? { statedModuleSet: true } : {}),
    ...(input.closedScriptScope ? { closedScriptScope: true } : {}),
    ...(input.immediateImports ? { immediateImports: true } : {}),
    ...(input.luaDecoratorClassNames ? { luaDecoratorClassNames: true } : {}),
    ...(input.throwOnEmptyJson || input.luaTstlSyntax ? { throwOnEmptyJson: true } : {}),
    ...(input.luaTstlSyntax ? { preserveLuaDecoratorContext: true } : {}),
    ...(input.luaTstlSyntax || input.luaMergeScriptEnums ? { mergeScriptEnums: true } : {}),
    ...(input.luaScriptGlobals ? { observableScriptBindings: true } : {}),
    ...(input.luaTstlSyntax && input.luaExternalModules?.size ? { luaExternalModules: input.luaExternalModules } : {}),
    ...(input.luaSetmetatable ? { luaSetmetatable: true } : {}),
    ...(!input.luaOperatorIssues ? { nativeInstanceHooks: true as const } : {}),
    ...(input.jsonNamespaceAsDefault ? { jsonNamespaceAsDefault: true } : {}),
    ...(input.luaOperatorIssues
      ? { luaExtensions: 'private-tables' as const }
      : input.luaExtensions
        ? { luaExtensions: 'native' as const, ...(input.luaModuleArguments ? { luaModuleArguments: input.luaModuleArguments } : {}) }
        : {}),
    sourceTransforms: input.sourceTransforms ?? [],
    ...(input.luaOperatorIssues
      ? {
          onUnsupportedDecorator: (d: ts.Decorator) => {
            const file = d.getSourceFile()
            input.luaOperatorIssues!.add(
              file.fileName + '(' + (file.getLineAndCharacterOfPosition(d.getStart(file)).line + 1) + '): unsupported decorator'
            )
          }
        }
      : {}),
    ...(acceptsIntrinsic
      ? {
          acceptSourceTransform: (file, protocols) =>
            protocols.every((protocol) => acceptsIntrinsic(sourceTransformRequirement(file, protocol)))
        }
      : {})
  })
  const hostNamespaceOwnership = resolveHostNamespaceOwnership(compiled.checker, stated.hostNamespaceClaims ?? [])
  const disownedHostNamespaceRoots = hostNamespaceOwnership.disowned
  // Reported only where the program reads the name: two hosts' declaration
  // files merging a global nothing reads decides nothing.
  const hostNamespaceConflictDiagnostics = hostNamespaceOwnership.conflicts.flatMap((conflict): DiagnosticEvidence[] => {
    const reference = firstReferenceOf(compiled.checker, compiled.sourceFiles, conflict.symbol)
    if (!reference) return []
    const file = reference.getSourceFile()
    const position = file.getLineAndCharacterOfPosition(reference.getStart(file))
    return [
      {
        id: `host-namespace-ownership/${conflict.name}`,
        component: checkerComponent,
        operation: null,
        missingPrimitive: null,
        message: `The global ${conflict.name} merges declarations from more than one installed host (${conflict.hosts.join(', ')}), so no single host owns it. Keep one host's declaration of ${conflict.name} in this program.`,
        location: { file: file.fileName, line: position.line + 1, column: position.character + 1 }
      }
    ]
  })
  if (disownedHostNamespaceRoots.some((names) => names.size > 0)) {
    const claims = stated.hostNamespaceClaims ?? []
    const dropped = new Set(
      claims.flatMap((claim, index) => claim.rootDeclarations.filter((row) => disownedHostNamespaceRoots[index]?.has(row.declarationName)))
    )
    const rootTypes = new Map(stated.hostNamespaceRootTypes)
    for (const name of new Set(disownedHostNamespaceRoots.flatMap((names) => [...names]))) {
      rootTypes.delete(name)
      claims.forEach((claim, index) => {
        const native = claim.rootTypes.get(name)
        if (native !== undefined && !disownedHostNamespaceRoots[index]?.has(name)) rootTypes.set(name, native)
      })
    }
    input = {
      ...stated,
      hostNamespaceRootDeclarations: (stated.hostNamespaceRootDeclarations ?? []).filter((row) => !dropped.has(row)),
      hostNamespaceRootTypes: rootTypes
    }
  }
  timing.mark('program-and-diagnostics')
  const hostMethodBindings = input.hostMethodBindings ?? new Map<string, ReadonlyMap<string, HostMethodBinding>>()
  // An explicitly supplied global declaration script describes the Lua
  // host even though it has no executable body. Keep package modules and
  // automatically discovered platform typings outside this contract.
  const receiverFiles =
    input.luaTstlSyntax || input.luaHostVariables
      ? [
          ...compiled.sourceFiles,
          ...input.rootFileNames.flatMap((name) => {
            const file = compiled.program.getSourceFile(name)
            return file?.isDeclarationFile && !ts.isExternalModule(file) && !compiled.program.isSourceFileDefaultLibrary(file) ? [file] : []
          })
        ]
      : compiled.sourceFiles
  const customName = (symbol: ts.Symbol) => {
    const tag = symbol.getJsDocTags(compiled.checker).find((t) => t.name.toLowerCase() === 'customname')
    return tag?.text?.[0]?.text.trim().split(/\s+/)[0]
  }
  const namespaceFields = new Map<string, Map<ts.Symbol, string>>()
  const luaGlobals = input.luaTstlSyntax
    ? luaAmbientGlobals(compiled.checker, receiverFiles, input.luaReceiverCheck?.noImplicitSelf, (owner, field) => {
        const key = customName(field)
        if (!key || key === field.name) return
        let links = namespaceFields.get(field.name)
        if (!links) namespaceFields.set(field.name, (links = new Map()))
        links.set(owner, key)
      })
    : input.luaHostVariables
      ? luaHostVariables(compiled.checker, receiverFiles)
      : undefined
  if (luaGlobals && debugFile) {
    const host = compiled.program.getSourceFile(debugFile)?.statements[0]
    const declaration = host && ts.isVariableStatement(host) && host.declarationList.declarations[0]
    const symbol = declaration && compiled.checker.getSymbolAtLocation(declaration.name)
    if (symbol && symbol.valueDeclaration === declaration && symbol.declarations?.length === 1) luaGlobals.set(symbol, 'traceback')
  }
  if (luaGlobals && input.unboundScriptGlobals?.size)
    for (const symbol of luaGlobals.keys()) if (input.unboundScriptGlobals.has(symbol.name)) luaGlobals.delete(symbol)
  const provided = luaGlobals?.size
    ? new Set([...(input.hostProvidedNames ?? []), ...[...luaGlobals.keys()].map((s) => s.name)])
    : (input.hostProvidedNames ?? noHostProvidedNames)
  const hostProvidedNames = input.unboundScriptGlobals?.size
    ? Object.assign(new Set(provided), { unboundScriptGlobals: input.unboundScriptGlobals })
    : provided
  const packageDeclarationNameOf = createPackageDeclarationNames(ts.sys.fileExists, ts.sys.readFile)
  const table = createStructuralTypeTable()
  // What this compilation reaches from its own entry points, decided once and
  // read by every whole-program walk below. A project's file set is not its
  // module graph -- `include` names what a typechecker should see, and an
  // application's behaviour is what its entries import -- so a census that
  // walked the file set compiled a different program than the one that runs.
  // See `reachability.ts` for what it refuses to prune and why; nothing here
  // changes what a type *means*, only which declarations are censused.
  let constructionFlow: ReturnType<typeof indexValueFlow> | undefined
  const settings = compiled.program.getCompilerOptions()
  const assignClassFields = !(settings.useDefineForClassFields ?? (settings.target ?? ts.ScriptTarget.ES5) >= ts.ScriptTarget.ES2022)
  const reachabilityInput: Parameters<typeof censusReachability>[0] = {
    assignClassFields,
    checker: compiled.checker,
    files: compiled.sourceFiles,
    sideEffectScriptOf: (node) => sideEffectScriptOf(node, compiled),
    runtimeExportOf: (file, name) => compiled.runtimeExportOf(file.fileName, name),
    constructorTargetsOf: (expression) => {
      constructionFlow ??= indexValueFlow(compiled.checker, compiled.sourceFiles, wholeProgram)
      const selected = sourceConstructorSelectionsOf(compiled.checker, constructionFlow, expression)
      if (!selected) return null
      // Collected one by one: a narrowed `every` would hand the selection's
      // own list on as a list of a different element type.
      const classes: ts.ClassDeclaration[] = []
      for (const declaration of selected) {
        if (!ts.isClassDeclaration(declaration)) return null
        classes.push(declaration)
      }
      return classes
    },
    // A CommonJS module is not an ESM entry: it runs only from its record's
    // `require`, so it must not join `moduleEvaluationOrder`.  Its body still
    // has to be censused and lowered for that record to invoke, which is why
    // the Program boundary supplies these static targets separately.
    entries: [...compiled.entryFiles, ...compiled.commonJsSourceFiles],
    verbatimModuleSyntax: compiled.program.getCompilerOptions().verbatimModuleSyntax === true,
    ...(input.exposeInstanceMembers ? { exposeInstanceMembers: true } : {}),
    ...(input.preserveEntryDeclarations ? { preserveEntryDeclarations: true } : {}),
    ...(input.luaScriptGlobals
      ? {
          exposedScripts: {
            files: new Set(compiled.entryFiles.filter((file) => !file.isDeclarationFile && !ts.isExternalModule(file))),
            hostProvidedNames
          }
        }
      : {}),
    ...(input.hostReachedMemberKeys ? { hostReachedMemberKeys: input.hostReachedMemberKeys } : {})
  }
  const unreachableExpressions = unreachableExpressionStatementsOf(compiled.sourceFiles)
  const withCompilerPrunedMembers = (programReachability: ReturnType<typeof censusReachability>) => ({
    ...programReachability,
    // The checker still needs a deferred declaration's body to infer its
    // signature. The actual prototype store installs a different function.
    // Keep its slot declaration and exclude the placeholder's executable body.
    memberIsPruned: (node: ts.Node): boolean =>
      programReachability.memberIsPruned(node) ||
      unreachableExpressions.has(node) ||
      (ts.isBlock(node) &&
        ts.isMethodDeclaration(node.parent) &&
        node.parent.body === node &&
        ts.isClassLike(node.parent.parent) &&
        ts.isBlock(node.parent.parent.parent) &&
        isDeferredPrototypeMethod(node.parent))
  })
  let reachable = withCompilerPrunedMembers(censusReachability(reachabilityInput))
  const prunedCommonJsStores = new Map<ts.Statement, IntrinsicProtocolRequirement>()
  // The whole-program index exists only to answer reachability's constructor
  // questions, all asked by now; held, it stayed live through every phase below.
  constructionFlow = undefined
  // Instantiations are censused before anything is normalized, because the
  // answer is whole-program: which type a generic is instantiated at is decided
  // by every call site together, and a walk that learned it as it went would
  // give the first body it reached a different answer than the last.
  timing.mark('reachability')
  const instantiations = censusInstantiations(compiled.checker, compiled.sourceFiles, reachable)
  // Before the mapper, because the mapper is the one authority that answers a
  // node's type and this contradicts the checker at some of those nodes.
  // Which property accesses are source-namespace paths and which are
  // namespace-qualified members: a checker question asked once, read by the
  // census's family rule and by `citeExpressionResult`'s prediction of it.
  // See `normalize/namespace-paths.ts`.
  const namespacePaths = censusNamespacePaths(compiled.checker)
  const absent = censusAbsentGlobals(
    compiled.checker,
    compiled.sourceFiles,
    input.absentGlobals ?? new Set(),
    platformDeclarationTest(compiled.program),
    namespacePaths,
    hostProvidedNames,
    buildIsAlwaysStrict(compiled.program.getCompilerOptions()),
    new Set([...(input.nativeTypes?.keys() ?? [])].filter((name) => !input.nativeTypesByDeclaration?.has(name)))
  )
  const specializations = censusSpecializations(compiled.checker, compiled.sourceFiles, reachable, namespacePaths, instantiations)
  timing.mark('instantiations-and-specializations')
  // `GEA_SPECIALIZATIONS_DEBUG=<name>` prints what each copy (`@<ordinal>`) of
  // the named generic declaration is filled with. A copy's identity is an
  // ordinal, never the spelling of its arguments, so a boxed cell owned by
  // `fn|decl|f190|462@10` is otherwise unreadable back to the instantiation
  // that minted it.
  const watchedSpecialization = process.env['GEA_SPECIALIZATIONS_DEBUG']
  if (watchedSpecialization) {
    const visit = (node: ts.Node): void => {
      if (
        (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isMethodDeclaration(node)) &&
        node.name?.getText() === watchedSpecialization
      ) {
        const where = `${node.getSourceFile().fileName.split('/').pop()}:${node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1}`
        for (const specialization of specializations.specializationsOf(node))
          process.stderr.write(
            `[SPECIALIZATION] ${watchedSpecialization} @${where} @${specialization.ordinal}: <${specialization.arguments
              .map((argument) => compiled.checker.typeToString(argument))
              .join(', ')}> split=${specializations.copiesMayDifferInLayout(node)}\n`
          )
      }
      ts.forEachChild(node, visit)
    }
    for (const file of compiled.sourceFiles) visit(file)
  }
  // Whole-program for the same reason instantiations are: which type an
  // unannotated parameter holds is decided by every call site together, and a
  // walk that learned it as it went would give the first body it reached a
  // different answer than the last. See `parameter-bindings.ts`.
  // Composed with the RETURN census, in that order: a return type is resolved
  // from expressions whose identifiers may be parameters this census bound, so
  // the parameter answers must be settled before the return walk consults them.
  // The reverse edge -- a bound return re-opening a parameter's own fixpoint --
  // is not taken here; `parameter-bindings.ts` runs its own looser return
  // resolution inside that fixpoint already, so what this adds is the strict
  // reading (recursion detected, disagreement refused, `as` casts stopped at),
  // not a first one. See `return-bindings.ts`.
  // Composed a third time, with the LOCAL-BINDING census: an unannotated
  // `let`/`var` cell with no initializer, filled in later by exactly the
  // writes the program makes to it. See `local-bindings.ts`'s own header
  // comment for why this needs to run after (and be given) the settled
  // parameter+return census rather than reopening either fixpoint.
  //
  // Run TWICE. `censusParameterBindings` used to be the one census with no
  // upstream at all -- `withReturnBindings`/`withLocalBindings` compose OVER
  // its output, but nothing ever composed back INTO it, so a call site's
  // argument was typed only from the checker's own evidence and this
  // parameter census's own internal fixpoint. A parameter whose call sites
  // pass an expression the RETURN or LOCAL census alone can type (`state`,
  // `extensions`, `m.elements`) stayed `any` forever, because by the time
  // those censuses learned it, the parameter census had already finished.
  //
  // A second round, given the first round's fully composed census as its
  // `upstream`, closes that gap: `parameter-bindings.ts`'s `known()` now
  // tries `upstream.typeAt(node)` wherever the checker's own answer is
  // unusable, ahead of its own machinery reconstructing one. See the commit
  // this landed in for the measured effect and the check for whether a third
  // round moves anything further.
  //
  // `withFieldBindings` sits LAST in each round, where its own header says it
  // belongs. A class field is the fourth storage position with no annotation
  // and a knowable answer, and it was the one still unread: a JavaScript class
  // that writes `this.format`, `this.size` in a constructor and never types
  // them makes every `instance.format` read `any`, and every parameter that
  // receives one inherits it. Large boxed carriers are made of exactly that --
  // not thousands of independent decisions, but one unread position cascading
  // through reads and member accesses.
  // `withJsDocTypeNames` sits OUTERMOST, so a type the program STATED outranks
  // one inferred from an observed sample of call sites -- the same precedence a
  // TS annotation already has, which stops the call-site census outright. It is
  // last in the chain and first to answer.
  //
  // The RETURN census built inside the final round is kept, not rebuilt.
  // `producers/invocations.ts` reads a call's result through this composed
  // view and has to state the same call's CALLEE return from the same
  // authority; asking a second census would let the two settle differently.
  // See `composeReturnBindings`.
  // The array/collection census, FOR THIS ROUND -- computed from the PRIOR
  // round's settled parameter view (`upstream`; empty on round one, since
  // nothing is settled yet) and handed to every census the round runs below,
  // not only to `createStructuralMapper` after the whole fixpoint has
  // already finished with it. This closes the gap `hCALL`'s investigation
  // traced end to end: a function `find( items, key )` returns
  // `items[ 0 ]`, where `items`'s real evidence is a module-scope `const entries = []` filled by
  // `.push` elsewhere -- exactly what this census exists to type, and
  // exactly the shape `return-bindings.ts` (and, the same way,
  // `local-bindings.ts`/`field-bindings.ts`) could not reach before, because
  // this census ran only once, after the whole fixpoint had already
  // settled. See those modules' own `collections` parameter.
  //
  // Kept OUTSIDE `compose` (rather than recomputed after the loop below from
  // the fully-settled `parameters`) so the FINAL round's instance -- the one
  // every census in that round actually asked -- is the SAME instance
  // `createStructuralMapper` is built from below. A fresh third computation
  // over `parameters` would answer some nodes MORE precisely (round two's
  // own improvements would be visible to it) but would then disagree with
  // what round two's own return/local/field censuses actually consulted
  // while producing `parameters` in the first place -- two authorities over
  // one question, which this compiler treats as a defect wherever it is
  // found elsewhere and must not introduce here.
  // Beside the collection census, for the same reason and on the same terms:
  // the LAST round's bag census, so the structural mapper reads the identical
  // instance the round-two return/local censuses consulted while they produced
  // `parameters`.
  // One shared discovery walk per inference view, consumed by the binding
  // domains. Syntax stays fixed; receiver protocols can become known as the
  // prior census improves, so the index is refreshed inside `compose`.
  /**
   * The round's census answer for an expression the CHECKER types `any` --
   * `indexValueFlow`'s one census-dependent input, and the reason the index is
   * now built per round rather than once.
   *
   * A `.push`/`.set`/`.fill` receiver is admitted by its TYPE
   * (`isArrayReceiver` and friends), so a receiver nothing has typed yet
   * records no write at all: a JavaScript module that fills a cache map or a
   * list through receivers the checker cannot type leaves every element they
   * hold at a push this index did not state.
   *
   * `any`/`unknown` is filtered here rather than in the index so that a census
   * answer no better than the checker's cannot displace it.
   */
  const censusTypeVia =
    (upstream: ParameterBindingCensus) =>
    (expression: ts.Expression): ts.Type | null => {
      const stated = upstream.typeAt(expression)
      if (!stated || (stated.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) return null
      return stated
    }
  // Round one has no census, so its index is byte-identical to the single one
  // this replaced; the last round's is what `bags` below reads, since that
  // census is composed against the settled `parameters` and must see the same
  // write edges the census that settled it saw.
  const intrinsicProtocols = createDeferredIntrinsicProtocolLedger(acceptsIntrinsic)
  const buildIsStrict = buildIsAlwaysStrict(compiled.program.getCompilerOptions())
  const identities = createIdentityTable(compiled.program, compiled.checker, specializations)
  const varargBindings = new Set<DeclarationId>()
  const varargModules = new Map<RegionId, string | null>()
  const luaReceiverFrames = input.luaTstlSyntax && input.luaReceiverCheck ? new Map<NodeId | DeclarationId, LuaReceiverFrame>() : undefined
  let hasLuaCallFrame = false
  const receiverCheck = input.luaReceiverCheck
    ? createLuaReceiverCheck(
        compiled.checker,
        receiverFiles,
        input.luaReceiverCheck.noImplicitSelf,
        luaReceiverFrames
          ? (node, mode) => {
              if (!identities.hasNodeIdentity(node)) return
              if (mode !== 'implicit') hasLuaCallFrame = true
              luaReceiverFrames.set(ts.isMethodDeclaration(node) ? identities.declarationIdOf(node) : identities.nodeIdOf(node), mode)
            }
          : undefined,
        // The projectless TSTL script convention defaults to a global
        // receiver. A project's explicit strictness still controls its calls.
        !!input.projectFileName && buildIsStrict
      )
    : undefined
  const extensionCheck = input.luaOperatorIssues
    ? createLuaExtensionCheck(
        compiled.checker,
        input.luaLanguageVersion,
        (file, symbol) => {
          const id = identities.symbolValueDeclarationId(symbol, symbol.valueDeclaration)
          const entry = compiled.entryFiles[0]
          if (!id || !entry) {
            input.luaOperatorIssues!.add('missing module vararg identity')
            return
          }
          const name = compiled.entryFiles.includes(file) ? null : luaModuleNameOf(entry.fileName, file.fileName)
          varargBindings.add(id)
          varargModules.set(regionId(identities.nodeIdOf(file), 'module-body'), name)
        },
        receiverCheck?.observe
      )
    : undefined
  const luaConstructors = input.luaTstlSyntax ? new Map<DeclarationId, string>() : undefined
  const luaAmbientMemberNames = namespaceFields.size ? new Map<NodeId, string>() : undefined
  const luaCustomNames = input.luaCustomNames ? new Map<DeclarationId, string>() : undefined
  const debugHeritage = input.luaCustomNames ? new Map<DeclarationId, NodeId>() : undefined
  const luaStatements = input.luaStatementComments?.size ? luaStatementObserver(input.luaStatementComments, identities) : undefined
  const luaDocumentation = input.luaPreserveComments
    ? new Map<DeclarationId, readonly (DiagnosticLocation & { readonly text: string })[]>()
    : undefined
  const syntaxDiagnostics =
    input.luaTstlSyntax || extensionCheck
      ? luaSourceDiagnostics(
          compiled.checker,
          compiled.sourceFiles,
          input.luaTstlSyntax ? input.strictNullChecks === true : undefined,
          luaConstructors
            ? (node) => {
                extensionCheck?.observe(node)
                // TSTL renames a declared dot access, never a computed
                // string key. Keep the public spelling local to this Get.
                if (luaAmbientMemberNames && ts.isPropertyAccessExpression(node)) {
                  const links = namespaceFields.get(node.name.text)
                  if (links && identities.hasNodeIdentity(node)) {
                    const owner = luaNamespaceOwner(compiled.checker, node.expression)
                    const key = owner && luaGlobals?.has(owner) ? links.get(owner) : undefined
                    if (key) luaAmbientMemberNames.set(identities.nodeIdOf(node), key)
                  }
                }
                luaStatements?.observe(node)
                if (luaDocumentation && (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isVariableStatement(node))) {
                  const declaration = ts.isVariableStatement(node) ? node.declarationList.declarations[0] : node
                  const docs = ts.getJSDocCommentsAndTags(node).filter(ts.isJSDoc)
                  if (declaration && docs.length && identities.hasNodeIdentity(declaration)) {
                    const file = node.getSourceFile()
                    luaDocumentation.set(
                      identities.declarationIdOf(declaration),
                      docs.map((doc) => {
                        const { line, character } = file.getLineAndCharacterOfPosition(doc.getStart(file))
                        return { file: file.fileName, line: line + 1, column: character + 1, text: doc.getText(file) }
                      })
                    )
                  }
                }
                if (debugHeritage && ts.isClassLike(node) && node.heritageClauses) {
                  const clause = node.heritageClauses.find((c) => c.token === ts.SyntaxKind.ExtendsKeyword)
                  if (clause && identities.hasNodeIdentity(node) && identities.hasNodeIdentity(clause))
                    debugHeritage.set(identities.declarationIdOf(node), identities.nodeIdOf(clause))
                }
                if (!(ts.isClassDeclaration(node) || (luaCustomNames && ts.isFunctionDeclaration(node) && node.body)) || !node.name) return
                for (const tag of ts.getJSDocTags(node)) {
                  if (typeof tag.comment !== 'string') continue
                  const text = tag.comment.trim()
                  if (!text) continue
                  const kind = tag.tagName.text.toLowerCase()
                  if (kind === 'customname') luaCustomNames?.set(identities.declarationIdOf(node), text.split(/\s+/)[0]!)
                  if (kind === 'customconstructor' && ts.isClassDeclaration(node))
                    luaConstructors.set(identities.declarationIdOf(node), text)
                }
              }
            : extensionCheck?.observe,
          input.luaLanguageVersion,
          input.lua51AllowTryCatchInAsyncAwait
        )
      : undefined
  const luaAmbientBindings = new Map<DeclarationId, LuaAmbientBinding>()
  for (const [symbol, convention] of luaGlobals ?? []) {
    const id = identities.symbolValueDeclarationId(symbol, symbol.valueDeclaration)
    if (id) {
      const loader =
        compiled.luaExternalLoaders &&
        symbol.valueDeclaration &&
        compiled.luaExternalLoaders.get(symbol.valueDeclaration.getSourceFile().fileName)
      const mode = loader === symbol.name ? 'require' : convention
      const linkage = !input.luaTstlSyntax || mode === 'require' || mode === 'traceback' ? undefined : customName(symbol)
      luaAmbientBindings.set(id, linkage ? { mode, linkage } : { mode })
    }
  }
  // Library consumers can observe these bindings even without a source read.
  // Resolve aliases through the same module graph as the reachability census.
  const debugCells: DeclarationId[] | undefined = input.preserveEntryDeclarations ? [] : undefined
  const luaScriptBindings = input.luaScriptGlobals ? new Map<DeclarationId, string>() : undefined
  const luaEnumExports = input.luaTstlSyntax ? new Map<DeclarationId, Map<string, DeclarationId>>() : undefined
  const debugInitializers = input.preserveEntryDeclarations ? new Map<NodeId, NodeId>() : undefined
  const entryExports = new Map<string, DeclarationId>()
  const entryNamespaces = new Map<DeclarationId, Map<string, DeclarationId>>()
  let entryExportAssignment: DeclarationId | undefined
  const { realmBindings, realmDeclarations } = realmBindingsOf(
    compiled.checker,
    identities,
    input.exposeInstanceMembers || input.closedScriptScope ? compiled.sourceFiles : []
  )
  const uninitializedExports = new Set<DeclarationId>()
  if (input.exposeInstanceMembers) {
    const collectExports = (file: ts.SourceFile | ts.ModuleDeclaration, destination: Map<string, DeclarationId>) => {
      const module = compiled.checker.getSymbolAtLocation(ts.isSourceFile(file) ? file : file.name)
      if (!module) return
      for (const symbol of compiled.checker.getExportsOfModule(module)) {
        const name = symbol.getName()
        const resolved = ts.isSourceFile(file) ? compiled.runtimeExportOf(file.fileName, name) : { kind: 'binding' as const, symbol }
        if (resolved.kind === 'missing') continue
        const binding = resolved.kind === 'binding' ? resolved.symbol : symbol
        const target = binding.flags & ts.SymbolFlags.Alias ? compiled.checker.getAliasedSymbol(binding) : binding
        if (
          !(target.flags & ts.SymbolFlags.Value) ||
          (resolved.kind !== 'binding' &&
            symbol.flags & ts.SymbolFlags.Alias &&
            (
              compiled.checker as ts.TypeChecker & { getTypeOnlyAliasDeclaration(symbol: ts.Symbol): ts.Declaration | undefined }
            ).getTypeOnlyAliasDeclaration(symbol))
        )
          continue
        const declaration = identities.valueDeclarationOfSymbol(binding)
        if (declaration && identities.hasNodeIdentity(declaration)) {
          const id = identities.declarationIdOf(declaration)
          // A Lua export can have a public spelling distinct from its TS
          // binding. Keep explicit re-export aliases and default exports.
          let publicName = name
          if (input.luaTstlSyntax && name === target.name && name !== 'default') {
            const renamed = customName(target)
            if (renamed) {
              publicName = renamed
              luaCustomNames?.set(id, renamed)
            }
          }
          destination.set(publicName, id)
          // @compileMembersOnly exports the named values at the enclosing
          // namespace. Keep the enum as a root, since its initializer and
          // reverse entries must still execute once in declaration order.
          if (
            luaEnumExports &&
            ts.isEnumDeclaration(declaration) &&
            name === target.name &&
            !luaEnumExports.has(id) &&
            ts.getJSDocTags(declaration).some((t) => t.tagName.text.toLowerCase() === 'compilemembersonly')
          ) {
            const fields = new Map<string, DeclarationId>()
            for (const part of target.declarations ?? []) {
              if (!ts.isEnumDeclaration(part)) continue
              for (const member of part.members) {
                if (!(ts.isIdentifier(member.name) || ts.isStringLiteralLike(member.name)) || !identities.hasNodeIdentity(member)) continue
                fields.set(member.name.text, identities.declarationIdOf(member))
              }
            }
            if (fields.size) luaEnumExports.set(id, fields)
          }
          // Namespace aliases of one source file share their live view.
          // Publish the identity before descent for cyclic re-exports.
          if (
            (ts.isSourceFile(declaration) || (ts.isModuleDeclaration(declaration) && isSourceNamespace(compiled.checker, target))) &&
            !entryNamespaces.has(id)
          ) {
            const members = new Map<string, DeclarationId>()
            entryNamespaces.set(id, members)
            collectExports(declaration, members)
          }
          if (
            ts.isVariableDeclaration(declaration) &&
            ts.isIdentifier(declaration.name) &&
            !declaration.initializer &&
            ts.isVariableDeclarationList(declaration.parent) &&
            ts.isVariableStatement(declaration.parent.parent) &&
            (ts.isSourceFile(declaration.parent.parent.parent) || ts.isModuleBlock(declaration.parent.parent.parent)) &&
            !declaration.getSourceFile().isDeclarationFile &&
            !declaration.parent.parent.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)
          )
            uninitializedExports.add(id)
        }
      }
    }
    for (const file of compiled.entryFiles) {
      const assignment = file.statements.find(
        (s): s is ts.ExportAssignment =>
          ts.isExportAssignment(s) && (!!s.isExportEquals || (input.resolveJsonModule === true && file.fileName.endsWith('.json')))
      )
      if (assignment) entryExportAssignment = identities.declarationIdOf(assignment)
      else collectExports(file, entryExports)
      // The debugger can inspect private entry bindings, but they must
      // never become properties of the public module namespace.
      if (debugCells) {
        const publish = luaScriptBindings && !file.isDeclarationFile && !ts.isExternalModule(file) ? luaScriptBindings : undefined
        const keep = (node: ts.Declaration) => {
          // A pattern has no binding of its own. Its leaf declarations are
          // the live script cells seen by both the VM and source-level reads.
          if (publish && (ts.isVariableDeclaration(node) || ts.isBindingElement(node)) && !ts.isIdentifier(node.name)) {
            for (const element of node.name.elements) if (ts.isBindingElement(element)) keep(element)
            return
          }
          if (!identities.hasNodeIdentity(node)) return
          const id = identities.declarationIdOf(node)
          debugCells.push(id)
          if (publish && !isAmbientDeclaration(node)) {
            const name = ts.getNameOfDeclaration(node)
            if (name && ts.isIdentifier(name)) publish.set(id, luaCustomNames?.get(id) ?? luaScriptKey(name.text, input.luaLanguageVersion))
          }
        }
        for (const statement of file.statements) {
          if (!hasDebugBinding(statement)) continue
          if (ts.isVariableStatement(statement)) {
            for (const variable of statement.declarationList.declarations) {
              keep(variable)
              if (ts.isIdentifier(variable.name) && variable.initializer && identities.hasNodeIdentity(variable.initializer))
                debugInitializers?.set(identities.nodeIdOf(variable), identities.nodeIdOf(variable.initializer))
            }
          } else if (ts.isModuleDeclaration(statement)) {
            const symbol = compiled.checker.getSymbolAtLocation(statement.name)
            if (!symbol) continue
            // TS erases an empty namespace. The TSTL host can observe the
            // namespace table even though no member has a value binding.
            // Merged, ambient and type-only declarations retain TS semantics.
            if (
              input.luaTstlSyntax &&
              ts.isIdentifier(statement.name) &&
              statement.body &&
              ts.isModuleBlock(statement.body) &&
              !statement.body.statements.length &&
              !isAmbientDeclaration(statement) &&
              symbol.declarations?.length === 1 &&
              symbol.declarations[0] === statement &&
              symbol.flags & ts.SymbolFlags.NamespaceModule &&
              identities.hasNodeIdentity(statement)
            ) {
              const id = identities.declarationIdOf(statement)
              const key = customName(symbol) ?? statement.name.text
              if (publish) publish.set(id, luaScriptKey(key, input.luaLanguageVersion))
              else if (ts.isExternalModule(file) && statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
                entryExports.set(key, id)
              else continue
              entryNamespaces.set(id, new Map())
              continue
            }
            if (!isSourceNamespace(compiled.checker, symbol)) continue
            const declaration = identities.valueDeclarationOfSymbol(symbol)
            if (!declaration || !ts.isModuleDeclaration(declaration) || !identities.hasNodeIdentity(declaration)) continue
            const id = identities.declarationIdOf(declaration)
            if (entryNamespaces.has(id)) continue
            const members = new Map<string, DeclarationId>()
            entryNamespaces.set(id, members)
            collectExports(declaration, members)
            if (luaCustomNames) {
              const renamed = customName(symbol)
              if (renamed) luaCustomNames.set(id, renamed)
            }
            if (publish && ts.isIdentifier(declaration.name) && !isAmbientDeclaration(declaration))
              publish.set(id, luaCustomNames?.get(id) ?? luaScriptKey(declaration.name.text, input.luaLanguageVersion))
          } else if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement))
            keep(statement)
        }
      }
    }
  }

  // Host-declared absence is available before parameter inference. Keep its
  // dead writes out of the source index as well as the lowering census.
  const declaredDeadGuards = censusDeadTypeofGuards(compiled.sourceFiles, absent, identities)
  const flowReachabilityOf = (view: ProgramReachability): ProgramReachability =>
    declaredDeadGuards.guardCount
      ? { ...view, memberIsPruned: (node) => view.memberIsPruned(node) || declaredDeadGuards.isDeadNode(node) }
      : view
  let flowReachability = flowReachabilityOf(reachable)
  let baseValueFlow = indexValueFlow(
    compiled.checker,
    compiled.sourceFiles,
    flowReachability,
    undefined,
    undefined,
    undefined,
    buildIsStrict
  )
  attachDeferredIntrinsicProtocolLedger(baseValueFlow, intrinsicProtocols)
  const sourceNativeGlobals = new Map([...(input.hostGlobalFunctionDeclarations ?? []), ...(input.hostSingletonDeclarations ?? [])])
  for (const row of input.hostEffectDeclarations ?? []) sourceNativeGlobals.set(row.declarationName, row)
  for (const row of input.hostNamespaceRootDeclarations ?? []) {
    if (input.hostNamespaceRootTypes?.has(row.declarationName)) sourceNativeGlobals.set(row.declarationName, row)
  }
  const sourceNativeMemberPresence = new Map<string, ReadonlyMap<string, boolean>>()
  for (const [name, binding] of sourceNativeGlobals) {
    const carrier = binding.nativePropertyCarrier ?? input.hostNamespaceRootTypes?.get(name)
    if (carrier === undefined) continue
    const presence = input.hostPropertyPresence?.get(carrier)
    if (presence?.size) sourceNativeMemberPresence.set(name, presence)
  }
  attachSourceNativeGlobals(baseValueFlow, sourceNativeGlobals, undefined, sourceNativeMemberPresence)
  attachAbsentGlobals(baseValueFlow, absent)
  // Only a caller that compiled a module graph has stated what the
  // application IS; without it `exportIsUnimported` answers false everywhere.
  let statedModules: StatedModuleSet | null = input.statedModuleSet
    ? { files: compiled.sourceFiles, entries: [...compiled.entryFiles, ...compiled.commonJsSourceFiles], reachable }
    : null
  if (statedModules) attachStatedModuleSet(baseValueFlow, statedModules)
  const scriptScope: ClosedScriptScope | null = input.closedScriptScope
    ? {
        files: new Set(
          compiled.sourceFiles.filter(
            (file) => !file.isDeclarationFile && !ts.isExternalModule(file) && !compiled.commonJsSourceFiles.includes(file)
          )
        )
      }
    : null
  if (scriptScope) attachClosedScriptScope(baseValueFlow, scriptScope)
  // The whole program, declarations included: the census authenticates the
  // wrapper names against the host's declaration file, and handed only the
  // implementation files it found no wrapper to authenticate against, so no
  // module ever proved its record (`nativeRecord` was never set).
  const commonJsModuleRecords = censusCommonJsModuleRecords(
    compiled.checker,
    compiled.program.getSourceFiles(),
    input.commonJsGlobals ?? new Map<string, CommonJsWrapperDeclaration>(),
    compiled.runtimeModuleTargetOf,
    compiled.sourceFileOf,
    baseValueFlow,
    input.statedModuleSet
      ? {
          isEntry: (file) => compiled.entryFiles.includes(file),
          fileMayEvaluate: (file) => !compiled.sourceFiles.includes(file) || fileEvaluates(reachable, file),
          prunedStatements: prunedCommonJsStores,
          builtinModules: input.commonJsBuiltinModules
        }
      : undefined
  )
  if (input.statedModuleSet) {
    const declinedFiles = new Set(retainedCommonJsFiles)
    for (const [statement, requirement] of commonJsModuleRecords.unreadCallableStores) {
      if (!intrinsicProtocols.accepts(requirement)) declinedFiles.add(statement.getSourceFile().fileName)
    }
    for (const [statement, requirement] of commonJsModuleRecords.unreadCallableStores) {
      const file = statement.getSourceFile()
      if (compiled.entryFiles.includes(file) || declinedFiles.has(file.fileName)) {
        if (ts.isExpressionStatement(statement)) reportCommonJsActivation(statement.expression, 'retained original export store')
        continue
      }
      // Removing the store must preserve inherited-setter behavior. Keep
      // this receipt at certification even though the store is now dead.
      intrinsicProtocols.replace(statement, [requirement])
      prunedCommonJsStores.set(statement, requirement)
      if (ts.isExpressionStatement(statement)) reportCommonJsActivation(statement.expression, 'pruned unread export store')
    }
  }
  if (prunedCommonJsStores.size !== 0) {
    // Revisit dependency reachability so a removed publication cannot keep
    // private callees and their argument writes in the source census.
    reachable = withCompilerPrunedMembers(censusReachability({ ...reachabilityInput, excludedStatements: prunedCommonJsStores }))
    constructionFlow = undefined
    flowReachability = flowReachabilityOf(reachable)
    if (statedModules) statedModules = { ...statedModules, reachable }
    baseValueFlow = indexValueFlow(compiled.checker, compiled.sourceFiles, flowReachability, undefined, undefined, undefined, buildIsStrict)
    attachDeferredIntrinsicProtocolLedger(baseValueFlow, intrinsicProtocols)
    attachSourceNativeGlobals(baseValueFlow, sourceNativeGlobals, undefined, sourceNativeMemberPresence)
    attachAbsentGlobals(baseValueFlow, absent)
    if (statedModules) attachStatedModuleSet(baseValueFlow, statedModules)
    if (scriptScope) attachClosedScriptScope(baseValueFlow, scriptScope)
    commonJsModuleRecords.attachToFlow(baseValueFlow)
    timing.mark(`pruned ${prunedCommonJsStores.size} statements for unread CommonJS callable exports`)
  }
  // This index retains syntax and checker facts from the initial flow view.
  // Unlike receiver protocol recognition in `valueFlow`, those do not change
  // between inference rounds. Parameter call attribution may still improve
  // within each round without rediscovering its syntactic inputs.
  // Discovery belongs to one census: inference and reference citation consume
  // the same lexical frames and never enumerate arguments uses independently.
  const argumentsObjects = censusArgumentsObjects(compiled.checker, compiled.sourceFiles)
  const parameterIndex = indexParameterBindingProgram(compiled.checker, compiled.sourceFiles, reachable, baseValueFlow, argumentsObjects)
  /**
   * Everything a round of `compose` builds besides the parameter census it is
   * settled on -- returned rather than assigned to captured `let`s, so which
   * round's instance every consumer below reads is a fact of the code and not
   * of whichever write survived the loop (the frontend's evidence-policy tables).
   *
   * They travel together because they must be USED together: each was built by
   * one round from one upstream view, and the return/local/field censuses of
   * that round consulted these exact instances while producing its parameter
   * census. Pairing a collection census from one round with a flow index from
   * another is precisely the two-authorities defect this compiler treats as a
   * bug everywhere else.
   */
  interface RoundFacts {
    readonly returns: ReturnBindingCensus
    readonly collections: CollectionBindingCensus
    readonly bags: ObjectBagCensus
    readonly valueFlow: ValueFlowIndex
  }

  const bootstrapFlow =
    process.env.GEA_DEFER_SOURCE_ADMISSIONS_ROUND_ONE === '1' && !process.env.GEA_FLOW_CENSUS_OFF ? { ...baseValueFlow } : null
  const deferredRoundFlows = new WeakSet<ValueFlowIndex>()
  const deferRoundAdmissions = (flow: ValueFlowIndex): void => {
    deferredRoundFlows.add(flow)
    deferSourceValueAdmissions(flow)
  }
  if (bootstrapFlow) deferRoundAdmissions(bootstrapFlow)
  const roundFlows: ValueFlowIndex[] = []
  const compose = (upstream?: ParameterBindingCensus, phase: 'lexical' | 'exact' = 'exact'): RoundCensus<RoundFacts> => {
    const lexicalEntryPhase = phase === 'lexical'
    // Round one has no census to refine the index with, and
    // `GEA_FLOW_CENSUS_OFF` pins every round to that same base -- which is what
    // makes the flag's arm comparable with the one it measures against.
    // Rebuilt every round on purpose: reusing the previous round's index when
    // the census answers it consulted are unchanged was tried and measured
    // -- no round ever qualified, because the answers
    // move until the very round that settles, and holding the previous index
    // alive across the boundary raised the peak from 7 GB to 11 GB.
    const built =
      upstream && !process.env['GEA_FLOW_CENSUS_OFF']
        ? progressed('  round: value-flow index', () =>
            indexValueFlow(
              compiled.checker,
              compiled.sourceFiles,
              flowReachability,
              censusTypeVia(upstream),
              upstream.callDeclarationAt,
              upstream.callTargetsAt,
              buildIsStrict,
              upstream.explicitThisAt
            )
          )
        : (bootstrapFlow ?? baseValueFlow)
    // The round that settles the fixpoint rebuilds the very index the round
    // before it built (its census inputs no longer move), and that round's
    // solver already holds every answer a fresh one would derive again from
    // nothing -- on a large program, the most expensive work a round does.
    // Only the session is carried over, never the index itself: other caches
    // keyed on an index may hold answers that also depend on the round's
    // census, while a session depends on nothing but its index
    // (`shareSourceValueSession`). `GEA_SESSION_SHARE_OFF` keeps the
    // rebuild, so the claim stays checkable from one build.
    const contentEqual =
      !lexicalEntryPhase && process.env['GEA_SESSION_SHARE_OFF'] === undefined
        ? roundFlows.find((earlier) => earlier !== built && !deferredRoundFlows.has(earlier) && sameValueFlowContent(earlier, built))
        : undefined
    // The settling round's index is a new identity over the earlier index's
    // tables, not the rebuilt copy of them. The carried session holds the
    // earlier index -- its solver caches that index's write and call-site
    // objects as query keys and facts -- so keeping the rebuild left two
    // content-equal sets of writes, call sites and lookup tables alive to the
    // end of normalization. A fresh object still keys every per-index cache
    // afresh, and an index is immutable once built, so sharing its tables is
    // sharing nothing a round can change; the session and the round's other
    // consumers now also see one set of write and call-site objects instead
    // of two that are equal only field by field.
    // A lexical index can have the same tables as the first exact index.
    // Keep distinct identities so its deferred answers cannot seed exact
    // session reuse, even when the experiment keeps the base tables fixed.
    const valueFlow: ValueFlowIndex = contentEqual
      ? { ...contentEqual }
      : lexicalEntryPhase && built === baseValueFlow
        ? { ...built }
        : built
    const previousFlow = roundFlows[roundFlows.length - 1]
    if (lexicalEntryPhase) {
      deferRoundAdmissions(valueFlow)
      progress('  round: lexical source admissions deferred')
    } else if (previousFlow !== undefined) {
      if (deferredRoundFlows.has(previousFlow)) progress('  round: exact source admissions enabled with a fresh session')
      else progress(`  round: index vs previous round: ${contentEqual ? 'content-equal' : 'changed'}`)
    }
    if (contentEqual) shareSourceValueSession(contentEqual, valueFlow)
    // No round's solver is retired when the next round replaces it. Every
    // round's census stays on the `upstream` chain of every later one, down
    // to the settled census the structural censuses read, and a question it
    // cannot answer itself falls through to an earlier round's census and
    // that round's session. A retired session answers by solving the whole
    // program again from nothing, and the rebuilt solver then lives as long
    // as its index does: on a large three.js program the second round rebuilt
    // the first round's solver and the structural censuses rebuilt the second
    // and third rounds', three full solves (about a third of the frontend)
    // to reach the very heap that keeping them reaches. The final round's
    // solver is still released once the producers are done (`produced`
    // below); an earlier one lives as long as its index, as a rebuilt one did.
    roundFlows.push(valueFlow)
    attachDeferredIntrinsicProtocolLedger(valueFlow, intrinsicProtocols)
    attachSourceNativeGlobals(valueFlow, sourceNativeGlobals, undefined, sourceNativeMemberPresence)
    attachAbsentGlobals(valueFlow, absent)
    commonJsModuleRecords.attachToFlow(valueFlow)
    if (statedModules) attachStatedModuleSet(valueFlow, statedModules)
    if (scriptScope) attachClosedScriptScope(valueFlow, scriptScope)
    const collectionsThisRound = progressed('  round: collection census', () =>
      censusCollectionBindings(
        compiled.checker,
        compiled.sourceFiles,
        reachable,
        upstream ?? emptyParameterBindingCensus,
        valueFlow,
        true,
        lexicalEntryPhase || (upstream === undefined && process.env.GEA_DEFER_INITIALIZED_ARRAY_PROOFS_ROUND_ONE === '1')
      )
    )
    // MOVED INSIDE the fixpoint, exactly as `collections` was, and the long
    // comment that used to sit below this loop explaining why it could not be
    // was WRONG. It argued that a bag's answer is an `ObjectBagShape` with no
    // `ts.Type` form, so no `ts.Type`-shaped resolver could ever consume one.
    // True of the SHAPE and false of the SLOTS: a member's and an index's
    // observed types are plain `ts.Type`s (`ObjectBagShape.members` and
    // `.index` hold them), which is what `slotTypeAt` hands back.
    //
    // The refusal that bought: a cache that stores every entry in a `{}` and
    // reads it straight back makes `return cache[ name ]` refuse as
    // `return-index-signature-absent` while this census had already typed the
    // index from the very next line's `cache[ name ] = entry`. Everything
    // downstream of the cache's getter was dynamic behind that one refusal.
    const bagsThisRound = process.env['GEA_BAG_OFF']
      ? emptyObjectBagCensus
      : progressed('  round: object-bag census', () =>
          censusObjectBagBindings(compiled.checker, compiled.sourceFiles, reachable, upstream ?? emptyParameterBindingCensus, valueFlow)
        )
    const deferUnresolvedEntryProofs =
      lexicalEntryPhase || (upstream === undefined && process.env.GEA_DEFER_FIXED_BOUND_CAPTURE_ROUND_ONE === '1')
    const returnStage = progressed('  round: parameter and return censuses', () => {
      const parameterBindings = progressed('    round: parameter census', () =>
        censusParameterBindings(
          compiled.checker,
          compiled.sourceFiles,
          reachable,
          upstream,
          // `GEA_PARAM_INDEX_OFF` hands the census no index, so it builds its
          // own -- which is what every round used to do. Kept the way
          // `GEA_BAG_OFF` and `GEA_FLOW_CENSUS_OFF` are kept: the arms of the
          // measurement that justified this have to stay runnable from one
          // build, or the next person cannot check the claim.
          process.env['GEA_PARAM_INDEX_OFF'] ? undefined : parameterIndex,
          valueFlow,
          specializations,
          hostProvidedNames,
          (literal) => (literal.elements.length > 0 ? collectionsThisRound.arrayElementAt(literal) : null),
          collectionsThisRound.stockSetCallbackKeyAt,
          deferUnresolvedEntryProofs,
          lexicalEntryPhase
        )
      )
      return progressed('    round: return census', () =>
        composeReturnBindings(
          compiled.checker,
          compiled.sourceFiles,
          reachable,
          parameterBindings,
          collectionsThisRound,
          valueFlow,
          bagsThisRound,
          upstream,
          commonJsModuleRecords,
          deferUnresolvedEntryProofs
        )
      )
    })
    const parameters = progressed('  round: field, local and storage views', () =>
      withSharedArrayStorage(
        compiled.checker,
        compiled.sourceFiles,
        reachable,
        withJsDocTypeNames(
          compiled.checker,
          compiled.sourceFiles,
          reachable,
          withFieldBindings(
            compiled.checker,
            compiled.sourceFiles,
            reachable,
            withLocalBindings(
              compiled.checker,
              compiled.sourceFiles,
              reachable,
              returnStage.view,
              collectionsThisRound,
              valueFlow,
              bagsThisRound,
              upstream,
              commonJsModuleRecords,
              deferUnresolvedEntryProofs
            ),
            collectionsThisRound,
            valueFlow
          )
        ),
        valueFlow
      )
    )
    return { parameters, facts: { returns: returnStage.returns, collections: collectionsThisRound, bags: bagsThisRound, valueFlow } }
  }
  /**
   * What the CHECKER answers, at one line of the TRANSFORMED source.
   *
   * `GEA_TYPE_AT=<file substring>#<line>` prints every identifier and member
   * access on that line with its type and the file:line of each declaration
   * its symbol resolves to; `GEA_SRC_SPAN=<from>-<to>` beside it prints the
   * transformed text itself.
   *
   * Both halves are load-bearing and neither is available anywhere else. The
   * source transforms (`declaration-overlay-transform.ts`,
   * `subclass-member-overlay-transform.ts`, `this-constructor-source-transform.ts`)
   * REWRITE the text every census then reads, so a line number from a compass
   * names a position in a file that exists only in memory, and the type at it
   * is not the type the same line has on disk. The DECLARATION list is what
   * turns a wrong type into a located defect: `Node.parent` reading back
   * `boolean | undefined` says nothing until the symbol is seen resolving to
   * a base class's file, at which point the whole class of defect
   * (a synthesized field on a base shadowing every declarer's own `@type`) is
   * visible at once. Two commits came out of exactly that.
   */
  if (process.env['GEA_TYPE_AT']) {
    const [want, lineText] = String(process.env['GEA_TYPE_AT']).split('#')
    const wantLine = Number(lineText)
    for (const file of compiled.sourceFiles) {
      if (!file.fileName.includes(String(want))) continue
      if (process.env['GEA_SRC_SPAN']) {
        const [a, b] = String(process.env['GEA_SRC_SPAN']).split('-').map(Number)
        const lines = file.getFullText().split('\n')
        for (let i = (a ?? 1) - 1; i < Math.min(b ?? 0, lines.length); i++) process.stderr.write(`[SRC] ${i + 1}| ${lines[i]}\n`)
      }
      const visit = (node: ts.Node): void => {
        const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1
        if (line === wantLine && (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))) {
          const sym = compiled.checker.getSymbolAtLocation(node)
          const decls = (sym?.declarations ?? [])
            .map((d) => {
              const f = d.getSourceFile()
              return `${f.fileName.split('/').slice(-2).join('/')}:${f.getLineAndCharacterOfPosition(d.getStart()).line + 1}`
            })
            .join(',')
          process.stderr.write(
            `[TYPE] ${line} ${ts.SyntaxKind[node.kind]} ${node.getText().slice(0, 40)} :: ${compiled.checker.typeToString(compiled.checker.getTypeAtLocation(node))} @[${decls}]\n`
          )
        }
        ts.forEachChild(node, visit)
      }
      visit(file)
    }
  }
  // A round is settled only when its actual input queries retain their answers.
  // A stable count alone can hide changed carriers or a same-size swap of cells.
  // In JS module graphs the inferred call inventory can keep changing while
  // all writes stay fixed. Stabilize the lexical inputs before paying for
  // exact source proofs. Only an exact round can publish the final census.
  const deferExact = process.env.GEA_DEFER_EXACT_ENTRY_UNTIL_STABLE
  const settleLexicalFirst =
    deferExact === undefined
      ? statedModules !== null &&
        compiled.sourceFiles.some((file) => !file.isDeclarationFile && (file.flags & ts.NodeFlags.JavaScriptFile) !== 0)
      : deferExact === '1'
  const settled = settleBindingCensus(compose, undefined, settleLexicalFirst)
  timing.mark('binding-fixpoint')
  progress('structural @1457 if')
  if (process.env['GEA_ROUNDS_DEBUG'])
    process.stderr.write(`[ROUNDS] ${settled.round} rounds, boundCount ${settled.parameters.boundCount}\n`)
  progress('structural @1459 parameters')
  const parameters: ParameterBindingCensus = settled.parameters
  // Every one of these is the SETTLING round's own instance, which is what the
  // snapshot exists to guarantee: the structural mapper below and the censuses
  // that produced `parameters` are looking at the identical answers.
  progress('structural @1463 { collections, bags, valueFlow }')
  const { collections, bags, valueFlow } = settled.facts
  // Sidecar Sets only admit add/delete/has and null checks. They supply no
  // forEach callback or Map value facts to the binding fixpoint. Complete
  // the exact storage proof once, before publishing any structural carriers.
  if (collections.completeNativeSidecarSets) progressed('native sidecar Set census', collections.completeNativeSidecarSets)
  // The census belonging to the round `parameters` is, which is the one
  // `types` (and therefore every `typeAt`) answers from.
  progress('structural @1466 returns')
  const returns: ReturnBindingCensus | null = settled.facts.returns
  // Beside `argumentsObjects`, and for the identical reason: the reference
  // producer publishes an unresolvable name's value and `citeExpressionResult`
  // predicts it, so both must read one census rather than ask the checker
  // twice. See `unresolvable-names.ts`.
  progress('structural @1479 unresolvableNames')
  const unresolvableNames = censusUnresolvableNames(compiled.checker, compiled.sourceFiles, hostProvidedNames)
  progress('structural @1480 identities')
  progress('structural @1481 prototypeReparentings')
  const prototypeReparentings = prototypeReparentingsOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @1489 declaredIntegers')
  const declaredIntegers = censusDeclaredIntegers(compiled.checker, compiled.sourceFiles, identities)
  const declaredFloats = censusDeclaredFloats(compiled.checker, compiled.sourceFiles, identities)
  progress('structural @1490 nativeFunctionSignatures')
  const nativeFunctionSignatures = censusNativeFunctionSignatures(
    compiled.checker,
    compiled.sourceFiles,
    identities,
    input.nativeFunctionDeclarations ?? []
  )
  // The array/collection census now runs INSIDE the fixpoint above (see
  // `compose`'s own comment) rather than once more here over the settled
  // parameter census. `settled.facts.collections` already IS the instance computed
  // from round one's settled view and consulted by round two's own
  // parameter/return/local/field censuses while they produced `parameters`
  // -- reusing it rather than recomputing keeps the mapper and the fixpoint's
  // own censuses looking at the identical answer for the identical question.
  // It binds the same collections and empty array literals (element type
  // inferred as `never`) as the once-recomputed version -- the round-two view this reuses already had
  // round one's settled parameter census as its own upstream, which is the
  // same evidence a fresh recomputation over `parameters` would have added.
  // Beside `collections`, and now on the same terms: the instance the LAST
  // round of `compose` computed and handed to that round's own return and
  // local censuses. An open property bag (`{}` filled a property at a time) is
  // a storage position the checker types as the EMPTY object, so every write
  // to it is a write the type does not have and every touch boxes. See
  // `object-bag-bindings.ts`.
  //
  // Reusing rather than recomputing is the same two-authorities argument
  // `collections` above states: a fresh census over the fully settled
  // `parameters` would answer some nodes more precisely than the one those
  // censuses actually consulted, and the mapper would then disagree with the
  // view that produced the bindings it is mapping.
  progress('structural @1519 if')
  if (process.env['GEA_BINDING_DEBUG']) {
    process.stderr.write(
      `[BINDINGS] bound=${parameters.boundCount} refusals=${JSON.stringify([...censusRefusalCounts(parameters.refusals)])}\n`
    )
    process.stderr.write(parameters.debugReport?.() ?? '')
  }
  progress('structural @1525 if')
  if (process.env['GEA_BAG_DEBUG']) {
    process.stderr.write(`[BAG] bound=${bags.boundCount} refusals=${JSON.stringify([...censusRefusalCounts(bags.refusals)])}\n`)
    process.stderr.write(bags.debugReport())
  }
  // The CENSUS half of `GEA_TYPE_AT`: what the settled binding census answers
  // for the same nodes the checker half printed above. A store the emitter
  // refuses names a carrier the checker's `[TYPE]` line does not show -- a
  // `typeof`-narrowed `string` read that reaches the field as a number is a
  // disagreement between these two lines, and only seeing both locates it.
  progress('structural @1534 if')
  if (process.env['GEA_TYPE_AT']) {
    const [want, lineText] = String(process.env['GEA_TYPE_AT']).split('#')
    const wantLine = Number(lineText)
    for (const file of compiled.sourceFiles) {
      if (!file.fileName.includes(String(want))) continue
      const visit = (node: ts.Node): void => {
        const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1
        if (line === wantLine && (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node) || ts.isVariableDeclaration(node))) {
          const answer = parameters.typeAt(node)
          const stated = parameters.statedTypeAt(node)
          const arms = parameters.unionArmsAt(node)
          const preferred = parameters.preferredTypeAt?.(node) ?? null
          process.stderr.write(
            `[CENSUS] ${line} ${ts.SyntaxKind[node.kind]} ${node.getText().slice(0, 40)} :: ` +
              `${answer ? compiled.checker.typeToString(answer) : '(null)'} stated=${stated ? compiled.checker.typeToString(stated) : '-'}` +
              `${arms ? ` arms=[${arms.map((arm) => compiled.checker.typeToString(arm)).join(' | ')}]` : ''}` +
              `${preferred ? ` preferred=${compiled.checker.typeToString(preferred)}` : ''}\n`
          )
        }
        ts.forEachChild(node, visit)
      }
      visit(file)
    }
  }
  // Before the mapper, which lays every family member out as the one layout
  // this census names -- see `interface-families.ts`.
  progress('structural @1560 interfaceFamilies')
  const interfaceFamilies = interfaceFamiliesOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @1561 if')
  if (process.env['GEA_FAMILY_DEBUG']) {
    for (const family of interfaceFamilies.families) {
      process.stderr.write(`[FAMILY] ${family.key}: ${family.members.map((member) => member.name.text).join(' ')}\n`)
    }
  }
  // Descriptor input facts become usable only after the existing mutation
  // census seals this shared set. Its rawTypeAt input bypasses structural
  // descriptor inference, so this introduces no inference cycle.
  progress('structural @1569 globalHostMutationTaint')
  const globalHostMutationTaint = new HostMutationTaint()
  // One reaching-definition proof, shared by the invocation producer (which
  // lowers a static `require` to a module record) and the global host
  // mutation census (which must agree with it on which calls those are).
  progress('structural @1573 commonJsRequire')
  const commonJsRequire = createCommonJsRequireCensus(
    compiled.checker,
    compiled.program.getSourceFiles(),
    input.commonJsGlobals ?? new Map<string, CommonJsWrapperDeclaration>()
  )
  progress('structural @1578 hostMutationFactsSealed')
  let hostMutationFactsSealed = false
  progress('structural @1579 intrinsicPropertyContext')
  const intrinsicPropertyContext = {
    checker: compiled.checker,
    identities,
    isStandardLibraryDeclaration: (declaration: ts.Declaration) => compiled.program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
    globalHostMutationTaint
  }
  // Source queries share receipts across related property and call proofs.
  // Replay each receipt once after the mutation census has sealed.
  const sealedRequirementVerdicts = new WeakMap<IntrinsicProtocolRequirement, boolean>()
  const validateSealedRequirements = intrinsicProtocolValidator(intrinsicPropertyContext)
  const sealedRequirementHolds = (requirement: IntrinsicProtocolRequirement): boolean => {
    if (!hostMutationFactsSealed) return failedIntrinsicProtocolRequirements(intrinsicPropertyContext, [requirement]).length === 0
    const cached = sealedRequirementVerdicts.get(requirement)
    if (cached !== undefined) return cached
    const accepted = validateSealedRequirements([requirement]).length === 0
    sealedRequirementVerdicts.set(requirement, accepted)
    return accepted
  }
  const sealedQueryRequirementHolds = (requirement: IntrinsicProtocolRequirement): boolean =>
    intrinsicProtocols.accepts(requirement) && sealedRequirementHolds(requirement)
  /**
   * The one pre-seal policy for the mapper's source receipts (own callable
   * source, accessor descriptor, native class alias), whose proofs lean on
   * intrinsic/prototype obligations the host-mutation census settles only
   * when it seals. `types.rawTypeAt` is read both before the seal (by that
   * census itself) and after it, so the three must not answer one node by
   * different rules. Before the seal a receipt is answered PROVISIONALLY:
   * its obligations ride the open ledger capture, which publishes them with
   * whatever inference survives and re-checks them at certification; with
   * no capture open to carry them the receipt is withheld rather than taken
   * on faith. After the seal the same receipt is replayed against the sealed
   * facts. A receipt with no obligations is the same answer at both stages.
   */
  progress('structural @1598 receiptUnderIntrinsicObligations')
  const nativeMemberDebugKeys = new Set((process.env['GEA_DEBUG_SEALED_ROOT'] ?? '').split('|').filter(Boolean))
  const receiptUnderIntrinsicObligations = <T>(
    work: () => T | null,
    debug?: { access: ts.PropertyAccessExpression; use: string }
  ): T | null => {
    const trace = debug !== undefined && nativeMemberDebugKeys.has(debug.access.name.text)
    const rejected = trace ? new Set<IntrinsicProtocolRequirement>() : null
    const proof = intrinsicProtocols.capture(
      work,
      hostMutationFactsSealed
        ? rejected
          ? (requirement) => {
              const accepted = sealedQueryRequirementHolds(requirement)
              if (!accepted) rejected.add(requirement)
              return accepted
            }
          : sealedQueryRequirementHolds
        : undefined
    )
    if (!hostMutationFactsSealed)
      return proof.requirements.length === 0 || intrinsicProtocols.include(proof.requirements) ? proof.value : null
    const accepted = proof.requirements.every(sealedRequirementHolds)
    if (debug && rejected) {
      for (const requirement of proof.requirements) if (!sealedRequirementHolds(requirement)) rejected.add(requirement)
      const { access, use } = debug
      const file = access.getSourceFile()
      const line = file.getLineAndCharacterOfPosition(access.getStart(file)).line + 1
      const names = [...rejected]
        .slice(0, 10)
        .map((requirement) =>
          [
            requirement.intrinsic,
            intrinsicProtocolRequirementKind(requirement) ?? 'whole',
            requirement.hostGlobalBinding?.declarationName,
            requirement.member,
            requirement.hostResultMember,
            requirement.hostAbsentMember
          ]
            .filter((part) => part !== undefined)
            .join(':')
        )
      console.error(
        `[HOST-RECEIPT] ${file.fileName}:${line} ${use} ${access.getText().replace(/\s+/g, ' ')}: ` +
          `${accepted && proof.value !== null ? 'accepted' : 'open'} requirements=${proof.requirements.length} rejected=${names.join(',')}`
      )
    }
    return accepted ? proof.value : null
  }
  const sealedComputedReadTypes = new WeakMap<ts.ElementAccessExpression, ts.Type | null>()
  const exactLiteralMemberAbsences = new WeakMap<ts.PropertyAccessExpression, boolean>()
  const exactBindingReads = new WeakMap<ts.Identifier, 'null' | 'undefined' | 'number' | null>()
  const isTruthySnapshotCall = (reference: ts.Expression, binding: ts.VariableDeclaration): boolean => {
    const read = outermostErasureOf(reference)
    const call = read.parent
    if (!ts.isCallExpression(call) || call.expression !== read || ts.isCallChain(call)) return false
    const branch = outermostErasureOf(call).parent
    return (
      ts.isConditionalExpression(branch) &&
      unwrapErasedExpression(branch.whenTrue) === call &&
      valueFlow.targetOf(unwrapErasedExpression(branch.condition))?.declaration === binding
    )
  }
  const immutableSnapshot = (binding: ts.Node): binding is ts.VariableDeclaration =>
    ts.isVariableDeclaration(binding) &&
    ts.isIdentifier(binding.name) &&
    !binding.type &&
    !ts.getJSDocType(binding) &&
    ts.isVariableDeclarationList(binding.parent) &&
    (binding.parent.flags & ts.NodeFlags.Const) !== 0
  const isGuardedCallableSnapshot = (node: ts.ElementAccessExpression): boolean => {
    const position = outermostErasureOf(node)
    const binding = position.parent
    return (
      immutableSnapshot(binding) &&
      binding.initializer === position &&
      valueFlow.referencesToDeclaration(binding).some((reference) => isTruthySnapshotCall(reference, binding))
    )
  }
  const truthyCallableSnapshot = (source: ts.ElementAccessExpression): ts.Type | null =>
    truthyComputedCallableReadTypeOf(compiled.checker, valueFlow, source)
  const computedReadLayoutTypeAt = (node: ts.ElementAccessExpression): ts.Type | null => {
    if (readsStatedDynamicValue(parameters.statedTypeAt, node)) return null
    if (hostMutationFactsSealed) {
      const known = sealedComputedReadTypes.get(node)
      if (known !== undefined) return known
    }
    const type = receiptUnderIntrinsicObligations(() => {
      const simple =
        computedPrimitiveReadTypeOf(compiled.checker, valueFlow, node) ?? computedCallableReadTypeOf(compiled.checker, valueFlow, node)
      if (simple !== null || !hostMutationFactsSealed) return simple
      if (isGuardedCallableSnapshot(node) && truthyCallableSnapshot(node) !== null)
        return computedCallableReadTypeOf(compiled.checker, valueFlow, node, true)
      const parent = outermostErasureOf(node).parent
      if (!ts.isBinaryExpression(parent)) return null
      const target = unwrapErasedExpression(parent.left)
      if (!ts.isElementAccessExpression(target) || sameKeyComputedStoreDonorOf(compiled.checker, target) !== node) return null
      const keys = computedKeyTextsOf(node.argumentExpression)
      if (!keys?.length || !keys.every((key) => sourceValueSession.ownSlotOf(node.expression, key, node)?.sealedOrdinaryRead)) return null
      return computedCallableReadTypeOf(compiled.checker, valueFlow, node, true)
    })
    if (hostMutationFactsSealed) sealedComputedReadTypes.set(node, type)
    return type
  }
  const truthyCallableSnapshotTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || !ts.isIdentifier(node)) return null
    const binding = valueFlow.targetOf(node)?.declaration
    if (!binding || !immutableSnapshot(binding) || !binding.initializer || !isTruthySnapshotCall(node, binding)) return null
    const source = unwrapErasedExpression(binding.initializer)
    return ts.isElementAccessExpression(source) && computedReadLayoutTypeAt(source) !== null
      ? receiptUnderIntrinsicObligations(() => truthyCallableSnapshot(source))
      : null
  }
  progress('structural @1604 types')
  const namedNativeCallResults = new WeakMap<ts.CallExpression, ts.Type | null>()
  const projectedNativeCallTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || !returns?.projectedNativeCallTypeAt || !ts.isCallExpression(node)) return null
    const cached = namedNativeCallResults.get(node)
    if (cached !== undefined) return cached
    const projected = receiptUnderIntrinsicObligations(() => returns.projectedNativeCallTypeAt?.(node) ?? null)
    namedNativeCallResults.set(node, projected)
    return projected
  }
  const nativeLogicalReceiverTypes = new WeakMap<ts.BinaryExpression, ts.Type | null>()
  const projectedNativeLogicalReceiverTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (!ts.isBinaryExpression(node) && !ts.isParenthesizedExpression(node))) return null
    const expression = unwrapErasedExpression(node)
    if (!ts.isBinaryExpression(expression) || expression.operatorToken.kind !== ts.SyntaxKind.BarBarToken) return null
    const receiver = outermostErasureOf(expression)
    const access = receiver.parent
    if (!ts.isPropertyAccessExpression(access) || ts.isPropertyAccessChain(access) || access.expression !== receiver) return null
    const fallback = unwrapErasedExpression(expression.right)
    if (!ts.isIdentifier(fallback) || !sourceNativeGlobalOf(valueFlow, fallback)?.nativeCarrierHasSingletonIdentity) return null
    const cached = nativeLogicalReceiverTypes.get(expression)
    if (cached !== undefined) return cached
    const projected = receiptUnderIntrinsicObligations(() =>
      sourceValueSessionOf(compiled.checker, valueFlow).nativeLogicalChoiceTypeOf(expression)
    )
    nativeLogicalReceiverTypes.set(expression, projected)
    return projected
  }
  const nativeConditionalMethodReceivers = new WeakMap<ts.ConditionalExpression, ts.Type | null>()
  const projectedNativeConditionalMethodReceiverAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (!ts.isConditionalExpression(node) && !ts.isParenthesizedExpression(node))) return null
    const expression = unwrapErasedExpression(node)
    if (!ts.isConditionalExpression(expression)) return null
    const receiver = outermostErasureOf(expression)
    const access = receiver.parent
    if (!ts.isPropertyAccessExpression(access) || access.expression !== receiver) return null
    const cached = nativeConditionalMethodReceivers.get(expression)
    if (cached !== undefined) return cached
    nativeConditionalMethodReceivers.set(expression, null)
    const projected = receiptUnderIntrinsicObligations(
      () => sourceValueSessionOf(compiled.checker, valueFlow).nativeConditionalMethodReceiverTypeOf(access),
      { access, use: 'conditional native method receiver' }
    )
    nativeConditionalMethodReceivers.set(expression, projected)
    return projected
  }
  const projectedNativeMethodReceiverAt = (node: ts.Node): ts.Type | null =>
    projectedNativeLogicalReceiverTypeAt(node) ??
    projectedNativeConditionalMethodReceiverAt(node) ??
    (ts.isIdentifier(node) ? projectedDelayedNativeLocalTypeAt(node, true) : null)
  const nativeLogicalMethodReads = new WeakMap<
    ts.PropertyAccessExpression,
    { binding: HostMethodBinding | null; type: ts.Type; result: ts.Type } | null
  >()
  const projectedNativeLogicalMethodAt = (node: ts.Node) => {
    if (!hostMutationFactsSealed || !ts.isPropertyAccessExpression(node) || ts.isPropertyAccessChain(node)) return null
    const receiver = projectedNativeMethodReceiverAt(node.expression)
    if (!receiver) return null
    const cached = nativeLogicalMethodReads.get(node)
    if (cached !== undefined) return cached
    nativeLogicalMethodReads.set(node, null)
    const checker = compiled.checker
    const binding = resolveHostMethod(checker, hostMethodBindings, node, () => receiver, packageDeclarationNameOf)
    const present = checker.getNonNullableType(receiver)
    const sharesProviderMethod = (() => {
      if (
        binding ||
        (projectedNativeConditionalMethodReceiverAt(node.expression) !== receiver &&
          (!ts.isIdentifier(node.expression) || projectedDelayedNativeLocalTypeAt(node.expression, true) !== receiver))
      )
        return false
      let native: string | null = null
      return (present.isUnion() ? present.types : [present]).every((arm) => {
        const symbol = arm.getSymbol()
        const declaration = symbol && identities.symbolDeclarationId(symbol, node.expression)
        const carrier = declaration && hosts.protocols.get(declaration)?.native
        if (!carrier || (native !== null && native !== carrier) || !input.hostNativeMethodKeys?.has(`${carrier}.${node.name.text}`))
          return false
        native = carrier
        return true
      })
    })()
    const member = binding || sharesProviderMethod ? checker.getPropertyOfType(present, node.name.text) : undefined
    const type = member && checker.getTypeOfSymbolAtLocation(member, node.expression)
    const signatures = type && checker.getSignaturesOfType(type, ts.SignatureKind.Call)
    if (!type || signatures?.length !== 1 || signatures[0]?.typeParameters?.length) {
      if (nativeMemberDebugKeys.has(node.name.text)) {
        const file = node.getSourceFile()
        const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
        console.error(
          `[HOST-RECEIPT] ${file.fileName}:${line} native method signature ${node.getText().replace(/\s+/g, ' ')}: ` +
            `unavailable for ${checker.typeToString(receiver)} (provider binding=${binding !== null}, signatures=${signatures?.length ?? 0})`
        )
      }
      return null
    }
    if (!receiptUnderIntrinsicObligations(() => sourceValueSessionOf(checker, valueFlow).nativeUnchangedMethodReadOf(node) || null))
      return null
    const projected = { binding, type, result: checker.getReturnTypeOfSignature(signatures[0]!) }
    nativeLogicalMethodReads.set(node, projected)
    return projected
  }
  const nativeLogicalCallAt = (node: ts.Node) => {
    if (!ts.isCallExpression(node)) return null
    const callee = unwrapErasedExpression(node.expression)
    if (!ts.isPropertyAccessExpression(callee)) return null
    const method = projectedNativeLogicalMethodAt(callee)
    return method ? { callee, ...method } : null
  }
  const nativeLogicalLocalInitializers = new WeakMap<ts.VariableDeclaration, ts.CallExpression | null>()
  const nativeLogicalCallInLocal = (node: ts.Node): ts.CallExpression | null => {
    const declaration = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      !declaration.initializer ||
      declaration.type ||
      ts.getJSDocType(declaration)
    )
      return null
    const source = unwrapErasedExpression(declaration.initializer)
    if (!ts.isCallExpression(source)) return null
    const owner = ts.findAncestor(declaration, ts.isFunctionLike)
    if (!owner || ts.findAncestor(node, ts.isFunctionLike) !== owner) return null
    let initializer = nativeLogicalLocalInitializers.get(declaration)
    if (initializer === undefined) {
      nativeLogicalLocalInitializers.set(declaration, null)
      if (
        !nativeLogicalCallAt(source) ||
        !functionLocalBindingWritesAreComplete(valueFlow, declaration) ||
        valueFlow.writesToDeclaration(declaration).some((write) => write.slot === 'whole' && write.edge !== 'declaration-initializer')
      )
        return null
      initializer = source
      nativeLogicalLocalInitializers.set(declaration, initializer)
    }
    if (initializer === null) return null
    if (
      ts.isIdentifier(node) &&
      node !== declaration.name &&
      (sequencedBindingValueOf(valueFlow, node, declaration) ?? dominatingBindingValueOf(valueFlow, node, declaration)) !==
        declaration.initializer
    )
      return null
    return initializer
  }
  const projectedNativeLogicalResultTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed) return null
    if (ts.isCallExpression(node)) return nativeLogicalCallAt(node)?.result ?? null
    if (ts.isVariableDeclaration(node) || ts.isIdentifier(node)) {
      const call = nativeLogicalCallInLocal(node)
      return call && (nativeLogicalCallAt(call)?.result ?? null)
    }
    if (
      !ts.isPropertyAccessExpression(node) ||
      ts.isPropertyAccessChain(node) ||
      !sourceNativeResultPropertyKnown(valueFlow, node.name.text)
    )
      return null
    const receiver = unwrapErasedExpression(node.expression)
    const call = ts.isIdentifier(receiver) ? nativeLogicalCallInLocal(receiver) : ts.isCallExpression(receiver) ? receiver : null
    const operation = call && nativeLogicalCallAt(call)
    if (!operation) return null
    const ownerChoice = unwrapErasedExpression(operation.callee.expression)
    const fallback = ts.isBinaryExpression(ownerChoice) ? unwrapErasedExpression(ownerChoice.right) : null
    if (!fallback || !ts.isIdentifier(fallback)) return null
    const host = sourceNativeGlobalOf(valueFlow, fallback)
    if (!host) return null
    const checker = compiled.checker
    const origin = operation.callee.name.text
    const key = node.name.text
    if (!Object.hasOwn(host.resultProperties?.[origin] ?? {}, key)) return null
    const member = sourceNativeGlobalResultMember(checker, fallback, host, origin, key)
    if (!member || checker.getPropertyOfType(checker.getNonNullableType(operation.result), key) !== member) return null
    return receiptUnderIntrinsicObligations(() => {
      const source = sourceValueSessionOf(checker, valueFlow)
      const roots = source.valuesOf(operation.callee.expression)
      const binding = sourceNativeGlobalSymbol(checker, fallback, host)
      if (
        !binding ||
        !roots?.length ||
        !roots.every((root) => ts.isIdentifier(root) && sourceNativeGlobalSymbol(checker, root, host) === binding)
      )
        return null
      return intrinsicProtocols.include([
        { intrinsic: 'HostGlobal', hostGlobalBinding: host, member: origin, hostResultMember: key, location: fallback }
      ])
        ? checker.getTypeOfSymbolAtLocation(member, node.expression)
        : null
    })
  }
  const delayedNativeLocalTypes = new WeakMap<ts.VariableDeclaration, ts.Type | null>()
  const projectedDelayedNativeLocalTypeAt = (node: ts.Node, conditionalOnly = false): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const declaration = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      declaration.initializer ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      (declaration.parent.flags & ts.NodeFlags.Let) === 0
    )
      return null
    const writes = valueFlow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole' && write.site !== declaration)
    const write = writes[0]
    if (writes.length !== 1 || write?.edge !== 'identifier-assignment' || !ts.isBinaryExpression(write.site)) return null
    const rhs = write.value
    if (!rhs) return null
    const sourceExpression = unwrapErasedExpression(rhs)
    const isConditional = ts.isConditionalExpression(sourceExpression)
    if (conditionalOnly && !isConditional) return null
    if (!isConditional && (!ts.isPropertyAccessExpression(rhs) || ts.isPropertyAccessChain(rhs))) return null
    const known = delayedNativeLocalTypes.get(declaration)
    if (known !== undefined) return known
    // A conditional comma sequence requires an exact reaching assignment.
    // Source position alone cannot establish that the assignment completed.
    delayedNativeLocalTypes.set(declaration, null)
    const assigned = write.site.left
    const reads = valueFlow.referencesToDeclaration(declaration).filter((use) => use !== declaration.name && use !== assigned)
    const observedMembers = reads.flatMap((use) => {
      const expression = outermostErasureOf(use)
      const parent = expression.parent
      return ts.isPropertyAccessExpression(parent) && parent.expression === expression ? [parent] : []
    })
    if (
      (!isConditional && !observedMembers.some((access) => sourceNativeOwningSingletonResultPropertyKnown(valueFlow, access.name.text))) ||
      !functionLocalBindingWritesAreComplete(valueFlow, declaration) ||
      !reads.every(
        (use) =>
          ts.isIdentifier(use) &&
          (sequencedBindingValueOf(valueFlow, use, declaration) ?? dominatingBindingValueOf(valueFlow, use, declaration)) === rhs
      )
    )
      return null
    const projected = receiptUnderIntrinsicObligations(() => {
      const source = sourceValueSessionOf(compiled.checker, valueFlow)
      if (isConditional) {
        for (const access of observedMembers) {
          if (!sourceNativeResultMethodKnown(valueFlow, access.name.text) || !source.nativeUnchangedMethodReadOf(access)) continue
          const type = source.nativeConditionalBindingTypeOf(sourceExpression)
          if (type) return type
        }
        return null
      }
      const roots = source.valuesOf(rhs)
      if (!roots?.length) return null
      let native: ts.Type | null = null
      for (const root of roots) {
        if (!ts.isExpression(root)) return null
        const type = source.authenticatedNativeStorageSourceTypeOf(root)
        if (!type || (native && native !== type)) return null
        native = type
      }
      return native
    })
    delayedNativeLocalTypes.set(declaration, projected)
    return projected
  }
  const nativeOwnerChoiceCandidate = (expression: ts.Expression): boolean => {
    const choice = unwrapErasedExpression(expression)
    if (!ts.isConditionalExpression(choice)) return false
    const selectsNativeOwner = (arm: ts.Expression): boolean => {
      const property = unwrapErasedExpression(arm)
      return (
        ts.isPropertyAccessExpression(property) &&
        !ts.isPropertyAccessChain(property) &&
        sourceNativeOwningSingletonResultPropertyKnown(valueFlow, property.name.text)
      )
    }
    return selectsNativeOwner(choice.whenTrue) || selectsNativeOwner(choice.whenFalse)
  }
  const nativeOwnerChoiceTypes = new WeakMap<ts.VariableDeclaration, ts.Type | null>()
  const projectedNativeOwnerChoiceTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const declaration = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      !declaration.initializer ||
      declaration.type ||
      ts.getJSDocType(declaration)
    )
      return null
    const initializer = unwrapErasedExpression(declaration.initializer)
    if (!ts.isConditionalExpression(initializer) || !nativeOwnerChoiceCandidate(initializer)) return null
    const known = nativeOwnerChoiceTypes.get(declaration)
    if (known !== undefined) return known
    nativeOwnerChoiceTypes.set(declaration, null)
    if (
      !functionLocalBindingWritesAreComplete(valueFlow, declaration) ||
      valueFlow.writesToDeclaration(declaration).some((write) => write.slot === 'whole' && write.site !== declaration)
    )
      return null
    const type = receiptUnderIntrinsicObligations(() => {
      // A captured var can observe its pre-initialization value. Every read
      // must run after the initializer before the cell can share its carrier.
      const reads = valueFlow.referencesToDeclaration(declaration)
      if (
        !reads.every(
          (read) =>
            read === declaration.name ||
            (ts.isIdentifier(read) && variableInitializationPrecedesRead(compiled.checker, valueFlow, declaration, read))
        )
      )
        return null
      return sourceValueSessionOf(compiled.checker, valueFlow).nativeConditionalBindingTypeOf(initializer)
    })
    nativeOwnerChoiceTypes.set(declaration, type)
    return type
  }
  const projectedNativeFactoryChoiceTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    let choice = ts.isExpression(node) ? unwrapErasedExpression(node) : node
    if (!ts.isConditionalExpression(choice)) {
      const declaration = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
      if (
        !declaration ||
        !ts.isVariableDeclaration(declaration) ||
        !declaration.initializer ||
        declaration.type ||
        ts.getJSDocType(declaration) ||
        (declaration.parent.flags & ts.NodeFlags.Const) === 0
      )
        return null
      choice = unwrapErasedExpression(declaration.initializer)
    }
    if (!ts.isConditionalExpression(choice)) return null
    const consequent = unwrapErasedExpression(choice.whenTrue)
    const alternate = unwrapErasedExpression(choice.whenFalse)
    if (!ts.isCallExpression(consequent) || !ts.isCallExpression(alternate)) return null
    // Both branches must use the same authenticated native backing. The
    // immutable cell therefore has the same type as either selected result.
    const backing = untypedNativeFactoryBackingTypeOf(consequent)
    return backing && untypedNativeFactoryBackingTypeOf(alternate) === backing ? backing : null
  }
  const nativeModuleStorageTypes = new WeakMap<ts.VariableDeclaration, ts.Type | null>()
  const nativeStringPrototypeResults = new WeakMap<ts.CallExpression, ts.Type | null>()
  const nativeStringPrototypeAccessOf = (value: ts.Expression): ts.PropertyAccessExpression | null => {
    const call = unwrapErasedExpression(value)
    if (!ts.isCallExpression(call) || ts.isCallChain(call) || call.arguments.some(ts.isSpreadElement)) return null
    const access = unwrapErasedExpression(call.expression)
    return ts.isPropertyAccessExpression(access) && !ts.isPropertyAccessChain(access) && stringPrototypeStringResults.has(access.name.text)
      ? access
      : null
  }
  const nativeStringPrototypeResultAt = (node: ts.Node): ts.Type | null => {
    if (
      !hostMutationFactsSealed ||
      !ts.isCallExpression(node) ||
      (compiled.checker.getTypeAtLocation(node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0
    )
      return null
    const access = nativeStringPrototypeAccessOf(node)
    if (!access) return null
    const remembered = nativeStringPrototypeResults.get(node)
    if (remembered !== undefined) return remembered
    nativeStringPrototypeResults.set(node, null)
    let string = false
    const supported = (id: StructuralTypeId): boolean => {
      if (!table.reusable(id) || table.isOpen(id)) return false
      const shape = table.get(id).shape
      if (shape.kind === 'union') return shape.members.every(supported)
      if ((shape.kind === 'primitive' || shape.kind === 'literal') && shape.primitive === 'string') {
        string = true
        return true
      }
      return shape.kind === 'primitive' && (shape.primitive === 'null' || shape.primitive === 'undefined')
    }
    const receiver = unwrapErasedExpression(access.expression)
    const hasStringCarrier = supported(types.typeAt(receiver)) && string
    const result = receiptUnderIntrinsicObligations(() => {
      const session = sourceValueSessionOf(compiled.checker, valueFlow)
      const provenRead =
        hasStringCarrier ||
        (ts.isPropertyAccessExpression(receiver) &&
          (session.nativeStringReadTypeOf(receiver) ?? session.nativeReflectedStringReadOf(receiver)))
      return provenRead &&
        intrinsicProtocols.include([{ intrinsic: 'String', prototypeKeys: { names: [access.name.text] }, location: access }])
        ? compiled.checker.getStringType()
        : null
    })
    nativeStringPrototypeResults.set(node, result)
    return result
  }
  const nativeStringLogicalLocalTypes = new WeakMap<ts.VariableDeclaration, ts.Type | null>()
  const nativeStringLogicalLocalTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const declaration = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      !declaration.initializer ||
      declaration.type ||
      ts.getJSDocType(declaration)
    )
      return null
    const remembered = nativeStringLogicalLocalTypes.get(declaration)
    if (remembered !== undefined) return remembered
    const and = (expression: ts.Expression): expression is ts.BinaryExpression =>
      ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    const initializer = unwrapErasedExpression(declaration.initializer)
    if (!and(initializer)) return null
    let final = unwrapErasedExpression(initializer.right)
    while (and(final)) final = unwrapErasedExpression(final.right)
    if (!nativeStringPrototypeAccessOf(final)) return null
    nativeStringLogicalLocalTypes.set(declaration, null)
    if (
      !functionLocalBindingWritesAreComplete(valueFlow, declaration) ||
      valueFlow.writesToDeclaration(declaration).some((write) => write.slot === 'whole' && write.site !== declaration) ||
      !nativeStringPrototypeResultAt(final)
    )
      return null
    const checker = compiled.checker
    const result = receiptUnderIntrinsicObligations(() => {
      const session = sourceValueSessionOf(checker, valueFlow)
      const cited = (expression: ts.Expression): StructuralTypeId => {
        const operand = unwrapErasedExpression(expression)
        if (and(operand))
          return logicalMergeTypeOf(context, '&&', operand, cited(operand.left), cited(operand.right)) ?? types.typeAt(operand)
        if (ts.isPropertyAccessExpression(operand)) {
          const scalar = session.nativeStringReadTypeOf(operand)
          if (scalar) return types.typeOf(scalar)
        }
        return types.typeAt(operand)
      }
      const members = new Set<ts.Type>()
      const add = (id: StructuralTypeId): boolean => {
        if (!table.reusable(id) || table.isOpen(id)) return false
        const shape = table.get(id).shape
        if (shape.kind === 'union') return shape.members.every(add)
        if ((shape.kind === 'primitive' || shape.kind === 'literal') && shape.primitive === 'string') members.add(checker.getStringType())
        else if (shape.kind === 'primitive' && shape.primitive === 'null') members.add(checker.getNullType())
        else if (shape.kind === 'primitive' && shape.primitive === 'undefined') members.add(checker.getUndefinedType())
        else return false
        return true
      }
      return add(cited(initializer)) && members.has(checker.getStringType()) ? checkerUnionOf(checker, [...members]) : null
    })
    nativeStringLogicalLocalTypes.set(declaration, result)
    return result
  }
  const isNativeScalarChoice = (value: ts.Expression): boolean => {
    const choice = unwrapErasedExpression(value)
    return (
      ts.isConditionalExpression(choice) &&
      [choice.whenTrue, choice.whenFalse].every((arm) => {
        const access = unwrapErasedExpression(arm)
        return (
          ts.isPropertyAccessExpression(access) &&
          !ts.isPropertyAccessChain(access) &&
          sourceNativeResultPropertyKnown(valueFlow, access.name.text)
        )
      })
    )
  }
  const nativeModuleArrayTypes = new WeakMap<ts.ArrayLiteralExpression, ts.Type>()
  const nativeModuleRelayUse = (reference: ts.Node): 'value' | 'element' | null => {
    let argument = outermostErasureOf(reference)
    const indexed =
      ts.isElementAccessExpression(argument.parent) && !ts.isElementAccessChain(argument.parent) && argument.parent.expression === argument
    if (indexed) argument = outermostErasureOf(argument.parent)
    const call = argument.parent
    if (
      !ts.isCallExpression(call) ||
      ts.isCallChain(call) ||
      !ts.isIdentifier(call.expression) ||
      call.arguments.length !== 1 ||
      call.arguments[0] !== argument
    )
      return null
    const target = valueFlow.targetOf(call.expression)?.declaration
    const formal = target && ts.isFunctionDeclaration(target) ? runtimeParametersOf(target)[0] : undefined
    return formal && projectedNativeTraversalEntryTypeAt(formal) ? (indexed ? 'element' : 'value') : null
  }
  const projectedNativeModuleBindingTypeOf = (declaration: ts.VariableDeclaration): ts.Type | null => {
    const statement = declaration.parent.parent
    if (
      (declaration.initializer !== undefined && declaration.initializer.kind !== ts.SyntaxKind.NullKeyword) ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      !ts.isVariableStatement(statement) ||
      !ts.isSourceFile(statement.parent)
    )
      return null
    const known = nativeModuleStorageTypes.get(declaration)
    if (known !== undefined) return known
    nativeModuleStorageTypes.set(declaration, null)
    const writes = valueFlow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole')
    const callbackWriteFormals = new Set(
      writes.flatMap(({ value }) => {
        const written = value && unwrapErasedExpression(value)
        const parameter = written && ts.isIdentifier(written) ? valueFlow.targetOf(written)?.declaration : null
        return parameter && ts.isParameter(parameter) ? [parameter] : []
      })
    )
    if (!declaration.initializer && callbackWriteFormals.size === 0) return null
    const references = valueFlow.referencesToDeclaration(declaration)
    const observesNativeOwner = references.some((reference) => {
      const read = outermostErasureOf(reference)
      const use = read.parent
      return (
        ts.isPropertyAccessExpression(use) &&
        use.expression === read &&
        sourceNativeOwningSingletonResultPropertyKnown(valueFlow, use.name.text)
      )
    })
    const observesStoredInstance = references.some((reference) => {
      const local = reference.parent
      return (
        ts.isVariableDeclaration(local) &&
        local.initializer === reference &&
        !local.type &&
        !ts.getJSDocType(local) &&
        valueFlow.referencesToDeclaration(local).filter((use) => ts.isPropertyAccessExpression(use.parent) && use.parent.expression === use)
          .length >= 2
      )
    })
    const observesNativeCallback =
      callbackWriteFormals.size > 0 &&
      references.some((reference) => {
        const read = outermostErasureOf(reference)
        const compare = read.parent
        if (
          !ts.isBinaryExpression(compare) ||
          (compare.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
            compare.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
        )
          return false
        const other = unwrapErasedExpression(compare.left === read ? compare.right : compare.left)
        const parameter = ts.isIdentifier(other) ? valueFlow.targetOf(other)?.declaration : null
        return (
          parameter &&
          ts.isParameter(parameter) &&
          callbackWriteFormals.has(parameter) &&
          ts.findAncestor(reference, ts.isFunctionLike) === parameter.parent &&
          projectedNativeCallbackRelayParameterAt(parameter) !== null
        )
      })
    if (!declaration.initializer && !observesNativeCallback) return null
    const relayUses = new Set(
      references.flatMap((reference) => {
        const local = reference.parent
        return ts.isVariableDeclaration(local) && local.initializer === reference && !local.type && !ts.getJSDocType(local)
          ? valueFlow.referencesToDeclaration(local).map(nativeModuleRelayUse)
          : [nativeModuleRelayUse(reference)]
      })
    )
    const relaysNativeValue = relayUses.has('value')
    const relaysNativeArray = relayUses.has('element')
    const storesScalarChoice = writes.some(({ value }) => value !== null && isNativeScalarChoice(value))
    const storesStringCall = writes.some(({ value }) => value !== null && nativeStringPrototypeAccessOf(value) !== null)
    const checker = compiled.checker
    if (
      (!observesNativeOwner &&
        !observesNativeCallback &&
        !observesStoredInstance &&
        !storesScalarChoice &&
        !storesStringCall &&
        !relaysNativeValue &&
        !relaysNativeArray) ||
      !sourceBindingWritesAreComplete(checker, valueFlow, declaration)
    )
      return null
    const projected = receiptUnderIntrinsicObligations(() => {
      const source = sourceValueSessionOf(checker, valueFlow)
      const members = new Set<ts.Type>()
      const arrays = new Set<ts.ArrayLiteralExpression>()
      if (!declaration.initializer) members.add(checker.getUndefinedType())
      else if (relaysNativeArray || relaysNativeValue) members.add(checker.getNullType())
      let native = false
      let scalar = false
      let instance: ts.Type | null = null
      for (const write of writes) {
        const value = write.value
        if (!value) return null
        const stringCall = storesStringCall ? nativeStringPrototypeResultAt(unwrapErasedExpression(value)) : null
        if (stringCall) {
          if (native || instance) return null
          members.add(stringCall)
          scalar = true
          continue
        }
        const guarded = ts.isPropertyAccessExpression(value) ? source.guardedFieldReadValuesOf(value) : null
        const roots = guarded ?? source.valuesOf(value)
        if (roots === null) return null
        for (const root of roots) {
          if (root.kind === ts.SyntaxKind.NullKeyword) members.add(checker.getNullType())
          else if (ts.isVoidExpression(root)) members.add(checker.getUndefinedType())
          else {
            if (!ts.isExpression(root)) return null
            if (relaysNativeArray && ts.isArrayLiteralExpression(root)) {
              arrays.add(root)
              continue
            }
            const string =
              (storesScalarChoice || storesStringCall) && ts.isPropertyAccessExpression(root) ? source.nativeStringReadTypeOf(root) : null
            const type =
              (observesNativeCallback ? source.authenticatedNativeCallbackArgumentTypeOf(root) : null) ??
              (observesNativeOwner || relaysNativeValue ? source.authenticatedNativeStorageSourceTypeOf(root) : null)
            if (string && !native && !instance) {
              members.add(string)
              scalar = true
            } else if ((storesScalarChoice || storesStringCall) && ts.isStringLiteralLike(root) && !native && !instance) {
              members.add(checker.getStringType())
            } else if (type && !instance && !scalar) {
              members.add(type)
              native = true
            } else {
              if (!observesStoredInstance || native || scalar) return null
              const type = exactSourceInstanceTypeOf(checker, valueFlow, root)
              if (!type || (instance && type !== instance)) return null
              instance = type
              members.add(type)
            }
          }
        }
      }
      if (arrays.size) {
        if (native || scalar || instance) return null
        const elements = new Set<ts.Type>()
        let nativeElement = false
        for (const array of arrays) {
          const roots = source.arrayStoredValueOriginsOf(array)
          if (!roots?.length) return null
          for (const root of roots) {
            if (root.kind === ts.SyntaxKind.NullKeyword) elements.add(checker.getNullType())
            else if (ts.isVoidExpression(root)) elements.add(checker.getUndefinedType())
            else {
              if (!ts.isExpression(root)) return null
              const type = source.authenticatedNativeStorageSourceTypeOf(root)
              if (!type) return null
              elements.add(type)
              nativeElement = true
            }
          }
        }
        const element = nativeElement ? checkerUnionOf(checker, [...elements]) : null
        const arrayType = element && arrayTypeWithElement(checker, element)
        if (!arrayType) return null
        const layout = checkerUnionOf(checker, [...members, arrayType])
        if (!layout) return null
        return { layout, arrays, arrayType }
      }
      if (!native && !scalar && !instance) return null
      const layout = checkerUnionOf(checker, [...members])
      if (!declaration.initializer && (!layout?.isUnion() || !layout.types.some((arm) => (arm.flags & ts.TypeFlags.Undefined) !== 0)))
        return null
      return layout && { layout, arrays, arrayType: null }
    })
    if (projected?.arrayType) for (const array of projected.arrays) nativeModuleArrayTypes.set(array, projected.arrayType)
    const layout = projected?.layout ?? null
    nativeModuleStorageTypes.set(declaration, layout)
    return layout
  }
  const nativeSavedModuleTypes = new WeakMap<ts.VariableDeclaration, ts.Type | null>()
  const projectedNativeModuleStorageTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || !input.statedModuleSet || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    if (ts.isArrayLiteralExpression(node)) {
      const site = outermostErasureOf(node).parent
      const name = ts.isBinaryExpression(site) && site.operatorToken.kind === ts.SyntaxKind.EqualsToken ? site.left : null
      const owner = name && ts.isIdentifier(name) ? valueFlow.targetOf(name)?.declaration : null
      if (owner && ts.isVariableDeclaration(owner)) projectedNativeModuleBindingTypeOf(owner)
      return nativeModuleArrayTypes.get(node) ?? null
    }
    const declaration = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (!declaration || !ts.isVariableDeclaration(declaration)) return null
    const moduleStorage = projectedNativeModuleBindingTypeOf(declaration)
    if (moduleStorage) return moduleStorage
    if (!declaration.initializer || !ts.isIdentifier(declaration.initializer) || declaration.type || ts.getJSDocType(declaration))
      return null
    const owner = valueFlow.targetOf(declaration.initializer)?.declaration
    if (!owner || !ts.isVariableDeclaration(owner)) return null
    const savedType = projectedNativeModuleBindingTypeOf(owner)
    if (!savedType) return null
    const known = nativeSavedModuleTypes.get(declaration)
    if (known !== undefined) return known
    nativeSavedModuleTypes.set(declaration, null)
    if (!functionLocalBindingWritesAreComplete(valueFlow, declaration)) return null
    const stores = new Set<ts.Expression>()
    const names = new Set<ts.Node>([declaration.name])
    for (const write of valueFlow.writesToDeclaration(declaration)) {
      if (write.slot !== 'whole' || write.site === declaration) continue
      if (
        write.edge !== 'identifier-assignment' ||
        !ts.isBinaryExpression(write.site) ||
        !write.value ||
        !ts.isIdentifier(write.value) ||
        valueFlow.targetOf(write.value)?.declaration !== owner
      )
        return null
      stores.add(write.value)
      names.add(write.site.left)
    }
    const checker = compiled.checker
    const assigned = valueFlow.referencesToDeclaration(declaration).every((read) => {
      if (names.has(read)) return true
      if (!ts.isIdentifier(read)) return false
      const store = sequencedBindingValueOf(valueFlow, read, declaration) ?? dominatingBindingValueOf(valueFlow, read, declaration)
      return store
        ? store === declaration.initializer || stores.has(store)
        : variableInitializationPrecedesRead(checker, valueFlow, declaration, read)
    })
    if (!assigned) return null
    nativeSavedModuleTypes.set(declaration, savedType)
    return savedType
  }
  const nativeModuleReadTypes = new WeakMap<ts.PropertyAccessExpression | ts.ElementAccessExpression, ts.Type | null>()
  const nativeScalarSnapshotTypes = new WeakMap<ts.VariableDeclaration, ts.Type | null>()
  const projectedNativeScalarSnapshotTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const declaration = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (!declaration || !ts.isVariableDeclaration(declaration) || declaration.type || ts.getJSDocType(declaration)) return null
    const { initializer } = declaration
    if (!initializer || !isNativeScalarChoice(initializer)) return null
    const known = nativeScalarSnapshotTypes.get(declaration)
    if (known !== undefined) return known
    nativeScalarSnapshotTypes.set(declaration, null)
    const checker = compiled.checker
    if (
      !functionLocalBindingWritesAreComplete(valueFlow, declaration) ||
      valueFlow.writesToDeclaration(declaration).some((write) => write.slot === 'whole' && write.site !== declaration) ||
      valueFlow
        .referencesToDeclaration(declaration)
        .some(
          (read) =>
            read !== declaration.name &&
            (!ts.isIdentifier(read) || !variableInitializationPrecedesRead(checker, valueFlow, declaration, read))
        )
    )
      return null
    const type = receiptUnderIntrinsicObligations(() => {
      const source = sourceValueSessionOf(checker, valueFlow)
      const roots = source.valuesOf(initializer)
      if (!roots?.length) return null
      const members: ts.Type[] = []
      for (const root of roots) {
        if (root.kind === ts.SyntaxKind.NullKeyword) members.push(checker.getNullType())
        else if (ts.isVoidExpression(root)) members.push(checker.getUndefinedType())
        else if (ts.isStringLiteralLike(root)) members.push(checker.getStringType())
        else {
          const string = ts.isPropertyAccessExpression(root) ? source.nativeStringReadTypeOf(root) : null
          if (!string) return null
          members.push(string)
        }
      }
      return checkerUnionOf(checker, members)
    })
    nativeScalarSnapshotTypes.set(declaration, type)
    return type
  }
  const nativeSnapshotTypes = new WeakMap<ts.PropertyAccessExpression, ts.Type | null>()
  // The initializer and all reads of its immutable binding use the same
  // authenticated Get result, including the provider's declared absence arm.
  const projectedNativeSnapshotTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed) return null
    const declaration = ts.isVariableDeclaration(node)
      ? node
      : ts.isIdentifier(node)
        ? valueFlow.targetOf(node)?.declaration
        : ts.isPropertyAccessExpression(node) && ts.isVariableDeclaration(node.parent)
          ? node.parent
          : undefined
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      !ts.isVariableDeclarationList(declaration.parent) ||
      (declaration.parent.flags & ts.NodeFlags.Const) === 0 ||
      declaration.type ||
      ts.getJSDocType(declaration)
    )
      return null
    const access = declaration.initializer
    if (!access || !ts.isPropertyAccessExpression(access) || ts.isPropertyAccessChain(access)) return null
    const checker = compiled.checker
    if ((checker.getTypeAtLocation(access).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) return null
    const known = nativeSnapshotTypes.get(access)
    if (known !== undefined) return known
    nativeSnapshotTypes.set(access, null)
    const ordinary = sourceNativeOrdinaryResultPropertyKnown(valueFlow, access.name.text)
    const stringMethod =
      sourceNativeResultPropertyKnown(valueFlow, access.name.text) &&
      valueFlow.referencesToDeclaration(declaration).some((read) => {
        const method = read.parent
        return (
          ts.isPropertyAccessExpression(method) &&
          method.expression === read &&
          ts.isCallExpression(method.parent) &&
          nativeStringPrototypeAccessOf(method.parent) === method
        )
      })
    const type =
      ordinary || stringMethod
        ? receiptUnderIntrinsicObligations(
            () => {
              const source = sourceValueSessionOf(checker, valueFlow)
              return (
                (stringMethod ? source.nativeStringReadTypeOf(access) : null) ??
                (ordinary ? source.authenticatedNativeValueTypeOf(access) : null)
              )
            },
            { access, use: 'immutable native result snapshot' }
          )
        : null
    nativeSnapshotTypes.set(access, type)
    return type
  }
  const hostSetterKeys = new Set([...(input.hostPropertySetters ?? [])].map((row) => row.slice(row.lastIndexOf('.') + 1)))
  const guardedNativeSnapshotTypes = new WeakMap<ts.VariableDeclaration, ts.Type | null>()
  const projectedGuardedNativeSnapshotTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const declaration = ts.isVariableDeclaration(node)
      ? node
      : ts.isIdentifier(node)
        ? valueFlow.targetOf(node)?.declaration
        : ts.isPropertyAccessExpression(node) && ts.isVariableDeclaration(node.parent)
          ? node.parent
          : undefined
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      declaration.type ||
      ts.getJSDocType(declaration)
    )
      return null
    const access = declaration.initializer
    if (!access || !ts.isPropertyAccessExpression(access) || ts.isPropertyAccessChain(access)) return null
    const known = guardedNativeSnapshotTypes.get(declaration)
    if (known !== undefined) return known
    guardedNativeSnapshotTypes.set(declaration, null)
    const owner = ts.findAncestor(declaration, ts.isFunctionLike)
    if (
      !owner ||
      !functionLocalBindingWritesAreComplete(valueFlow, declaration) ||
      valueFlow.writesToDeclaration(declaration).some((write) => write.slot === 'whole' && write.site !== declaration)
    )
      return null
    const checker = compiled.checker
    const references = valueFlow.referencesToDeclaration(declaration)
    if (
      !references.every(
        (reference) =>
          reference === declaration.name ||
          (ts.isIdentifier(reference) && variableInitializationPrecedesRead(checker, valueFlow, declaration, reference))
      )
    )
      return null
    let observesNativeMethod = false
    let observesNativeArgument = false
    let observesPrefixedRead = false
    const observedSetters = new Set<string>()
    for (const reference of references) {
      const read = outermostErasureOf(reference)
      const member = read.parent
      if (
        ts.isElementAccessExpression(member) &&
        !ts.isElementAccessChain(member) &&
        member.expression === read &&
        sourcePrefixedPropertyKey(checker, valueFlow, member.argumentExpression) !== null
      ) {
        const access = outermostErasureOf(member)
        const use = access.parent
        if (
          !ts.isBinaryExpression(use) ||
          use.left !== access ||
          use.operatorToken.kind < ts.SyntaxKind.FirstAssignment ||
          use.operatorToken.kind > ts.SyntaxKind.LastAssignment
        )
          observesPrefixedRead = true
      }
      if (ts.isExpression(read) && ts.isCallExpression(member) && !ts.isCallChain(member) && !member.arguments.some(ts.isSpreadElement)) {
        const ordinal = member.arguments.indexOf(read)
        if (ordinal >= 0) {
          const callee = unwrapErasedExpression(member.expression)
          if (ts.isPropertyAccessExpression(callee) && sourceNativeResultOrdinaryArgumentKnown(valueFlow, callee.name.text, ordinal))
            observesNativeArgument = true
          const target = ts.isIdentifier(callee) ? valueFlow.targetOf(callee)?.declaration : undefined
          const formal = target && ts.isFunctionDeclaration(target) ? runtimeParametersOf(target)[ordinal] : undefined
          // A private relay has a settled native input convention only when
          // the parameter census can authenticate all of its actuals.
          if (
            formal &&
            !formal.dotDotDotToken &&
            (parameters.nativeTraversalRelayParameterAt?.(formal) ?? projectedNativeTraversalEntryTypeAt(formal))
          )
            observesNativeArgument = true
        }
      }
      if (!ts.isPropertyAccessExpression(member) || member.expression !== read || ts.isPropertyAccessChain(member)) continue
      const position = outermostErasureOf(member)
      const use = position.parent
      if (ts.isCallExpression(use) && use.expression === position && sourceNativeResultMethodKnown(valueFlow, member.name.text))
        observesNativeMethod = true
      if (
        ts.isBinaryExpression(use) &&
        use.left === position &&
        use.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        hostSetterKeys.has(member.name.text)
      )
        observedSetters.add(member.name.text)
    }
    if (!observesNativeMethod && !observesNativeArgument && !observesPrefixedRead && observedSetters.size === 0) return null
    const type = receiptUnderIntrinsicObligations(
      () => {
        const snapshot = sourceValueSessionOf(checker, valueFlow).guardedNativeFieldSnapshotTypeOf(access)
        if (!snapshot || observesNativeMethod || observesNativeArgument || observesPrefixedRead) return snapshot
        const present = (snapshot.isUnion() ? snapshot.types : [snapshot]).filter(
          (arm) => (arm.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) === 0
        )
        return [...observedSetters].some((name) =>
          present.every((arm) => {
            const symbol = arm.getSymbol()
            const declaration = symbol && identities.symbolDeclarationId(symbol, access)
            const protocol = declaration && hosts.protocols.get(declaration)
            return !!protocol && input.hostPropertySetters?.has(`${protocol.native ?? protocol.protocol}.${name}`) === true
          })
        )
          ? snapshot
          : null
      },
      { access, use: 'guarded local native result snapshot' }
    )
    guardedNativeSnapshotTypes.set(declaration, type)
    return type
  }
  const recursiveNativeArgumentParameters = new WeakMap<ts.ParameterDeclaration, ts.Type | null>()
  const sealedRecursiveNativeArgumentTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const parameter = ts.isParameter(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      parameter.type ||
      ts.getJSDocType(parameter) ||
      !ts.isFunctionDeclaration(parameter.parent)
    )
      return null
    const cached = recursiveNativeArgumentParameters.get(parameter)
    if (cached !== undefined) return cached
    recursiveNativeArgumentParameters.set(parameter, null)
    const use = valueFlow.referencesToDeclaration(parameter).find((reference): reference is ts.Identifier => {
      if (!ts.isIdentifier(reference) || ts.findAncestor(reference, ts.isFunctionLike) !== parameter.parent) return false
      const argument = outermostErasureOf(reference)
      const call = argument.parent
      if (!ts.isCallExpression(call) || ts.isCallChain(call) || call.arguments.some(ts.isSpreadElement)) return false
      if (!ts.isExpression(argument)) return false
      const ordinal = call.arguments.indexOf(argument)
      const callee = unwrapErasedExpression(call.expression)
      return (
        ordinal >= 0 &&
        ts.isPropertyAccessExpression(callee) &&
        sourceNativeResultOrdinaryArgumentKnown(valueFlow, callee.name.text, ordinal)
      )
    })
    if (!use) return null
    const type = receiptUnderIntrinsicObligations(() =>
      sourceValueSessionOf(compiled.checker, valueFlow).recursiveNativeArgumentParameterTypeOf(parameter, use)
    )
    recursiveNativeArgumentParameters.set(parameter, type)
    return type
  }
  const guardedNativeHostArgumentTypes = new WeakMap<ts.PropertyAccessExpression, ts.Type | null>()
  const projectedGuardedNativeHostArgumentTypeAt = (node: ts.Node): ts.Type | null => {
    if (
      !hostMutationFactsSealed ||
      !ts.isPropertyAccessExpression(node) ||
      ts.isPropertyAccessChain(node) ||
      (node.flags & ts.NodeFlags.JavaScriptFile) === 0
    )
      return null
    const argument = outermostErasureOf(node)
    const call = argument.parent
    if (!ts.isCallExpression(call) || ts.isCallChain(call) || call.arguments.some(ts.isSpreadElement)) return null
    const ordinal = call.arguments.findIndex((actual) => actual === argument)
    const callee = unwrapErasedExpression(call.expression)
    if (
      ordinal < 0 ||
      !ts.isPropertyAccessExpression(callee) ||
      !sourceNativeResultOrdinaryArgumentKnown(valueFlow, callee.name.text, ordinal)
    )
      return null
    const known = guardedNativeHostArgumentTypes.get(node)
    if (known !== undefined) return known
    guardedNativeHostArgumentTypes.set(node, null)
    const type = receiptUnderIntrinsicObligations(
      () => sourceValueSessionOf(compiled.checker, valueFlow).guardedNativeFieldSnapshotTypeOf(node),
      { access: node, use: 'guarded native method argument' }
    )
    guardedNativeHostArgumentTypes.set(node, type)
    return type
  }
  const nativeWritableScalarKeys = new Set([...(input.hostWritableScalarGetters ?? [])].map((row) => row.slice(row.lastIndexOf('.') + 1)))
  const nativeFixedScalarGetterTypes = new WeakMap<ts.PropertyAccessExpression, ts.Type | null>()
  const nativeFixedScalarGetterTypeAt = (node: ts.Node): ts.Type | null => {
    if (
      !hostMutationFactsSealed ||
      !ts.isPropertyAccessExpression(node) ||
      ts.isPropertyAccessChain(node) ||
      !ts.isIdentifier(node.expression)
    )
      return null
    const key = node.name.text
    if (!nativeWritableScalarKeys.has(key)) return null
    const known = nativeFixedScalarGetterTypes.get(node)
    if (known !== undefined) return known
    nativeFixedScalarGetterTypes.set(node, null)
    const taint = globalHostMutationTaint
    if (taint.has('*') || keySetTouches(taint.surfaceKeys, { names: [key, '__proto__'] }) || taint.unresolvedMemberWrites.has('__proto__'))
      return null
    if (taint.unresolvedMemberWrites.has(key)) {
      const sites = taint.unresolvedMemberWriteSites.get(key)
      if (
        !sites?.size ||
        ![...sites].every((site) => {
          if (!ts.isPropertyAccessExpression(site) && !ts.isElementAccessExpression(site)) return false
          const target = outermostErasureOf(site)
          const assignment = target.parent
          return (
            ts.isBinaryExpression(assignment) && assignment.left === target && assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken
          )
        })
      )
        return null
    }
    const receiver = types.typeAt(node.expression)
    let domain: 'number' | 'boolean' | 'string' | undefined
    const agrees = (id: typeof receiver): boolean => {
      if (table.isOpen(id)) return false
      const shape = table.get(id).shape
      if (shape.kind === 'union') return shape.members.every(agrees)
      if (shape.kind === 'primitive') return shape.primitive === 'null' || shape.primitive === 'undefined'
      if (shape.kind !== 'declared') return false
      const protocol = hosts.protocols.get(shape.declaration)
      if (!protocol) return false
      const row = `${protocol.native ?? protocol.protocol}.${key}`
      const result = input.hostWritableScalarGetters?.has(row) && input.hostScalarGetterResults?.get(row)
      if (!result || (domain !== undefined && result !== domain)) return false
      domain = result
      return true
    }
    if (!agrees(receiver) || !domain) return null
    const checker = compiled.checker
    const result = domain === 'number' ? checker.getNumberType() : domain === 'boolean' ? checker.getBooleanType() : checker.getStringType()
    nativeFixedScalarGetterTypes.set(node, result)
    return result
  }
  const projectedNativeModuleReadTypeAt = (node: ts.Node): ts.Type | null => {
    if (
      !hostMutationFactsSealed ||
      (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) ||
      ts.isOptionalChain(node)
    )
      return null
    let receiver = unwrapErasedExpression(node.expression)
    if (ts.isPropertyAccessExpression(receiver) && !ts.isPropertyAccessChain(receiver))
      receiver = unwrapErasedExpression(receiver.expression)
    if (!ts.isIdentifier(receiver) || !projectedNativeModuleStorageTypeAt(receiver)) return null
    const known = nativeModuleReadTypes.get(node)
    if (known !== undefined) return known
    const checker = compiled.checker
    const projected = receiptUnderIntrinsicObligations(() => {
      const source = sourceValueSessionOf(checker, valueFlow)
      const stringType = ts.isPropertyAccessExpression(node) ? source.nativeStringReadTypeOf(node) : null
      if (stringType) return stringType
      const roots = source.valuesOf(node)
      if (!roots?.length) return null
      const results: ts.Type[] = []
      for (const root of roots) {
        if (root.kind === ts.SyntaxKind.NullKeyword) results.push(checker.getNullType())
        else if (ts.isVoidExpression(root)) results.push(checker.getUndefinedType())
        else if (ts.isNumericLiteral(root)) results.push(checker.getNumberType())
        else if (ts.isStringLiteralLike(root)) results.push(checker.getStringType())
        else if (root.kind === ts.SyntaxKind.TrueKeyword || root.kind === ts.SyntaxKind.FalseKeyword) results.push(checker.getBooleanType())
        else {
          if (!ts.isExpression(root)) return null
          const type = source.authenticatedNativeStorageSourceTypeOf(root)
          if (!type) return null
          results.push(type)
        }
      }
      return checkerUnionOf(checker, results)
    })
    nativeModuleReadTypes.set(node, projected)
    return projected
  }
  const sealedOwnDataParameterTypes = new WeakMap<ts.ParameterDeclaration, ts.Type | null>()
  const nativeSidecarCollectionParameterRoleOf = (parameter: ts.ParameterDeclaration): 'owner' | 'element' | null => {
    for (const reference of valueFlow.referencesToDeclaration(parameter)) {
      if (!ts.isIdentifier(reference) || reference === parameter.name) continue
      const read = outermostErasureOf(reference)
      const use = read.parent
      if (ts.isPropertyAccessExpression(use) && use.expression === read && collections.nativeSidecarSetOwnerOf?.(use)) return 'owner'
      if (
        !ts.isCallExpression(use) ||
        !ts.isPropertyAccessExpression(use.expression) ||
        use.arguments.length !== 1 ||
        use.arguments[0] !== read
      )
        continue
      const collection = use.expression.expression
      if (ts.isPropertyAccessExpression(collection) && collections.nativeSidecarSetOwnerOf?.(collection)) return 'element'
    }
    return null
  }
  const nativeCallbackRelayParameters = new WeakMap<ts.ParameterDeclaration, ts.Type | null>()
  const projectedNativeCallbackRelayParameterAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const parameter = ts.isParameter(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      (!ts.isFunctionDeclaration(parameter.parent) && !ts.isFunctionExpression(parameter.parent)) ||
      parameter.type ||
      ts.getJSDocType(parameter) ||
      parameter.initializer ||
      parameter.dotDotDotToken
    )
      return null
    const known = nativeCallbackRelayParameters.get(parameter)
    if (known !== undefined) return known
    nativeCallbackRelayParameters.set(parameter, null)
    const reads = valueFlow.referencesToDeclaration(parameter).filter((reference) => reference !== parameter.name)
    const isMemberReceiver = (read: ts.Expression, access: ts.PropertyAccessExpression | ts.ElementAccessExpression): boolean =>
      access.expression === read && !ts.isOptionalChain(access)
    if (ts.isFunctionExpression(parameter.parent)) {
      if (
        !ts.isPropertyAssignment(outermostErasureOf(parameter.parent).parent) ||
        !reads.some((read) => ts.isPropertyAccessExpression(read.parent) && isMemberReceiver(read, read.parent))
      )
        return null
      const result = receiptUnderIntrinsicObligations(() =>
        sourceValueSessionOf(compiled.checker, valueFlow).nativeCallbackRelayParameterTypeOf(parameter)
      )
      nativeCallbackRelayParameters.set(parameter, result)
      return result
    }
    const indexedReceiver =
      ts.isBlock(parameter.parent.parent) &&
      ts.isFunctionDeclaration(parameter.parent.parent.parent) &&
      reads.some((read) => ts.isElementAccessExpression(read.parent) && isMemberReceiver(read, read.parent))
    if (indexedReceiver && reads.some((read) => ts.isPropertyAccessExpression(read.parent) && isMemberReceiver(read, read.parent))) {
      const constructed = receiptUnderIntrinsicObligations(() =>
        sourceValueSessionOf(compiled.checker, valueFlow).nativeCallbackRelayParameterTypeOf(parameter, true)
      )
      if (constructed) {
        nativeCallbackRelayParameters.set(parameter, constructed)
        return constructed
      }
    }
    if (reads.length && reads.every((read) => ts.isNewExpression(read.parent) && read.parent.arguments?.includes(read))) {
      const forwarded = receiptUnderIntrinsicObligations(() =>
        sourceValueSessionOf(compiled.checker, valueFlow).nativeCallbackRelayParameterTypeOf(parameter)
      )
      nativeCallbackRelayParameters.set(parameter, forwarded)
      return forwarded
    }
    const first = parameter.parent.body?.statements.find(
      (statement) => !ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)
    )
    if (!first || !ts.isVariableStatement(first) || first.declarationList.declarations.length !== 1) return null
    const initializer = first.declarationList.declarations[0]!.initializer
    if (!initializer) return null
    if (
      !reads.length ||
      !reads.every((read) => {
        if (!ts.isIdentifier(read) || read.pos < initializer.pos || read.end > initializer.end) return false
        const use = read.parent
        return (
          (ts.isPropertyAccessExpression(use) && !ts.isPropertyAccessChain(use) && use.expression === read) ||
          (use === initializer &&
            ts.isCallExpression(use) &&
            !ts.isCallChain(use) &&
            ts.isIdentifier(use.expression) &&
            use.arguments.length === 1 &&
            use.arguments[0] === read)
        )
      })
    )
      return null
    const result = receiptUnderIntrinsicObligations(() =>
      sourceValueSessionOf(compiled.checker, valueFlow).nativeCallbackRelayParameterTypeOf(parameter)
    )
    nativeCallbackRelayParameters.set(parameter, result)
    return result
  }
  const nativeTraversalEntryTypes = new WeakMap<ts.ParameterDeclaration, ts.Type | null>()
  const sameFrameParameterReads = (formal: ts.ParameterDeclaration): readonly ts.Identifier[] =>
    valueFlow
      .referencesToDeclaration(formal)
      .filter(
        (read): read is ts.Identifier =>
          ts.isIdentifier(read) && read !== formal.name && ts.findAncestor(read, ts.isFunctionLike) === formal.parent
      )
  const projectedNativeTraversalEntryTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const parameter = ts.isParameter(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      !ts.isFunctionDeclaration(parameter.parent) ||
      parameter.type ||
      ts.getJSDocType(parameter) ||
      parameter.initializer ||
      parameter.dotDotDotToken
    )
      return null
    const known = nativeTraversalEntryTypes.get(parameter)
    if (known !== undefined) return known
    nativeTraversalEntryTypes.set(parameter, null)
    const traversalUseOf = (formal: ts.ParameterDeclaration): ts.Identifier | undefined => {
      const reads = sameFrameParameterReads(formal)
      const namedTraversal = reads.some(
        (read) =>
          ts.isPropertyAccessExpression(read.parent) &&
          !ts.isPropertyAccessChain(read.parent) &&
          read.parent.expression === read &&
          sourceNativeOrdinaryResultPropertyKnown(valueFlow, read.parent.name.text)
      )
      return reads.find((read) => {
        const member = read.parent
        if (!ts.isElementAccessExpression(member) || ts.isElementAccessChain(member) || member.expression !== read) return false
        if (namedTraversal) return true
        const access = outermostErasureOf(member)
        const use = access.parent
        if (
          (ts.isBinaryExpression(use) &&
            use.left === access &&
            use.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
            use.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
          ((ts.isPostfixUnaryExpression(use) || ts.isPrefixUnaryExpression(use)) &&
            (use.operator === ts.SyntaxKind.PlusPlusToken || use.operator === ts.SyntaxKind.MinusMinusToken))
        )
          return false
        // A prefixed Get or Delete can demand a native entry without a traversal.
        // The sealed entry receipt still proves the entire incoming carrier.
        return sourcePrefixedPropertyKey(compiled.checker, valueFlow, member.argumentExpression) !== null
      })
    }
    const use =
      traversalUseOf(parameter) ??
      sameFrameParameterReads(parameter).find((read) => {
        const call = read.parent
        if (
          !ts.isCallExpression(call) ||
          ts.isCallChain(call) ||
          !ts.isIdentifier(call.expression) ||
          call.arguments.length !== 1 ||
          call.arguments[0] !== read
        )
          return false
        const callee = valueFlow.targetOf(call.expression)?.declaration
        if (!callee || !ts.isFunctionDeclaration(callee)) return false
        const formal = runtimeParametersOf(callee)[0]
        return !!formal && traversalUseOf(formal) !== undefined
      })
    const source = sourceValueSessionOf(compiled.checker, valueFlow)
    let type = use ? receiptUnderIntrinsicObligations(() => source.nativeTraversalEntryStorageTypeOf(parameter, use)) : null
    if (!type) {
      const moduleStore = sameFrameParameterReads(parameter).find((read) => {
        const value = outermostErasureOf(read)
        const site = value.parent
        if (
          !ts.isBinaryExpression(site) ||
          site.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
          site.right !== value ||
          !ts.isIdentifier(site.left)
        )
          return false
        const owner = valueFlow.targetOf(site.left)?.declaration
        return !!owner && ts.isVariableDeclaration(owner) && projectedNativeModuleBindingTypeOf(owner) !== null
      })
      if (moduleStore) type = receiptUnderIntrinsicObligations(() => source.nativeTraversalEntryStorageTypeOf(parameter, moduleStore))
    }
    if (!type) {
      const reads = sameFrameParameterReads(parameter)
      const index = runtimeParametersOf(parameter.parent).indexOf(parameter)
      const recurs = reads.some((read) => {
        const call = read.parent
        return (
          index >= 0 &&
          ts.isCallExpression(call) &&
          !ts.isCallChain(call) &&
          ts.isIdentifier(call.expression) &&
          call.arguments[index] === read &&
          !call.arguments.some(ts.isSpreadElement) &&
          valueFlow.targetOf(call.expression)?.declaration === parameter.parent
        )
      })
      if (recurs) {
        for (const read of reads) {
          const access = read.parent
          if (
            !ts.isPropertyAccessExpression(access) ||
            ts.isPropertyAccessChain(access) ||
            access.expression !== read ||
            !ts.isCallExpression(access.parent) ||
            ts.isCallChain(access.parent) ||
            access.parent.expression !== access ||
            !sourceNativeResultMethodKnown(valueFlow, access.name.text)
          )
            continue
          type = receiptUnderIntrinsicObligations(() =>
            source.nativeUnchangedMethodReadOf(access) ? source.nativeTraversalEntryStorageTypeOf(parameter, read) : null
          )
          if (type) break
        }
      }
    }
    nativeTraversalEntryTypes.set(parameter, type)
    return type
  }
  const nativeIdentityRelayTypes = new WeakMap<ts.ParameterDeclaration, ts.Type | null>()
  const nativeIdentityRelayUseOf = (parameter: ts.ParameterDeclaration): ts.Identifier | undefined => {
    const pending = new Map<ts.ParameterDeclaration, { readonly entry?: ts.Identifier; readonly depth: number }>([
      [parameter, { depth: 0 }]
    ])
    for (const [formal, { entry, depth }] of pending) {
      if (pending.size > 12) return undefined
      for (const read of sameFrameParameterReads(formal)) {
        const use = outermostErasureOf(read)
        const parent = use.parent
        if (
          ts.isBinaryExpression(parent) &&
          (parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
            parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
        ) {
          const other = unwrapErasedExpression(parent.left === use ? parent.right : parent.left)
          const local = ts.isIdentifier(other) ? valueFlow.targetOf(other)?.declaration : undefined
          const field = local && ts.isVariableDeclaration(local) && local.initializer ? unwrapErasedExpression(local.initializer) : other
          // A compound member snapshot is a demand for preserving object
          // identity. It does not authenticate any of this formal's inputs.
          if (ts.isPropertyAccessExpression(field) && ts.isPropertyAccessExpression(unwrapErasedExpression(field.expression)))
            return entry ?? read
        }
        if (depth >= 3 || !ts.isCallExpression(parent) || ts.isCallChain(parent) || parent.arguments.some(ts.isSpreadElement)) continue
        const index = ts.isExpression(use) ? parent.arguments.indexOf(use) : -1
        if (index < 0 || !ts.isIdentifier(parent.expression)) continue
        const target = valueFlow.targetOf(parent.expression)?.declaration
        if (!target || !ts.isFunctionDeclaration(target)) continue
        const next = runtimeParametersOf(target)[index]
        if (next && !next.dotDotDotToken && !pending.has(next)) pending.set(next, { entry: entry ?? read, depth: depth + 1 })
      }
    }
    return undefined
  }
  const projectedNativeIdentityRelayTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const parameter = ts.isParameter(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (
      !parameter ||
      !ts.isParameter(parameter) ||
      !ts.isFunctionDeclaration(parameter.parent) ||
      parameter.type ||
      ts.getJSDocType(parameter) ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      (compiled.checker.getTypeAtLocation(parameter).flags & ts.TypeFlags.Any) === 0
    )
      return null
    const known = nativeIdentityRelayTypes.get(parameter)
    if (known !== undefined) return known
    nativeIdentityRelayTypes.set(parameter, null)
    const use = nativeIdentityRelayUseOf(parameter)
    if (!use) return null
    const type = receiptUnderIntrinsicObligations(() =>
      sourceValueSessionOf(compiled.checker, valueFlow).nativeTraversalEntryStorageTypeOf(parameter, use)
    )
    nativeIdentityRelayTypes.set(parameter, type)
    return type
  }
  const nativeCopyParameterTypes = new WeakMap<ts.ParameterDeclaration, ts.Type | null>()
  const nativeCopyParameterTypeOf = (parameter: ts.ParameterDeclaration): ts.Type | null => {
    const known = nativeCopyParameterTypes.get(parameter)
    if (known !== undefined) return known
    nativeCopyParameterTypes.set(parameter, null)
    const ordinaryCopyDonor = sameFrameParameterReads(parameter).find((read) => {
      const donor = read.parent
      if (!ts.isElementAccessExpression(donor) || donor.expression !== read) return false
      const assignment = outermostErasureOf(donor).parent
      if (!ts.isBinaryExpression(assignment)) return false
      const target = unwrapErasedExpression(assignment.left)
      return ts.isElementAccessExpression(target) && sameKeyComputedStoreDonorOf(compiled.checker, target) === donor
    })
    if (!ordinaryCopyDonor) return null
    const session = sourceValueSessionOf(compiled.checker, valueFlow)
    const type = receiptUnderIntrinsicObligations(() => {
      const donor = ordinaryCopyDonor.parent
      if (!ts.isElementAccessExpression(donor)) return null
      const keys = computedKeyTextsOf(donor.argumentExpression)
      return keys?.length && keys.every((key) => session.ownSlotOf(ordinaryCopyDonor, key, donor)?.sealedOrdinaryRead)
        ? session.ordinaryRecordCopyParameterTypeOf(parameter)
        : null
    })
    nativeCopyParameterTypes.set(parameter, type)
    return type
  }
  const sealedOwnDataSourceLayoutAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed) return null
    const parameter = ts.isParameter(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (!parameter || !ts.isParameter(parameter)) return null
    const remembered = sealedOwnDataParameterTypes.get(parameter)
    if (remembered !== undefined) return remembered
    sealedOwnDataParameterTypes.set(parameter, null)
    const session = sourceValueSessionOf(compiled.checker, valueFlow)
    const sidecar = nativeSidecarCollectionParameterRoleOf(parameter)
    const type =
      (sidecar && receiptUnderIntrinsicObligations(() => session.nativeSidecarCollectionParameterTypeOf(parameter, sidecar))) ??
      nativeCopyParameterTypeOf(parameter) ??
      receiptUnderIntrinsicObligations(() => session.sealedOwnDataReceiverParameterTypeOf(parameter)) ??
      receiptUnderIntrinsicObligations(() => session.sealedOwnDataPayloadParameterTypeOf(parameter))
    sealedOwnDataParameterTypes.set(parameter, type)
    return type
  }
  const nativePayloadLocalTypes = new WeakMap<ts.VariableDeclaration, ts.Type | null>()
  const nativePayloadReadTypes = new WeakMap<ts.Identifier | ts.PropertyAccessExpression, ts.Type | null>()
  const projectedNativePayloadLocalTypeAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const initializer = ts.isPropertyAccessExpression(node) ? outermostErasureOf(node) : undefined
    const declaration = ts.isVariableDeclaration(node)
      ? node
      : ts.isIdentifier(node)
        ? valueFlow.targetOf(node)?.declaration
        : initializer?.parent
    if (!declaration || !ts.isVariableDeclaration(declaration)) return null
    const session = sourceValueSessionOf(compiled.checker, valueFlow)
    let type = nativePayloadLocalTypes.get(declaration)
    if (type === undefined) {
      nativePayloadLocalTypes.set(declaration, null)
      type = receiptUnderIntrinsicObligations(() => session.returnedNativePayloadLocalTypeOf(declaration))
      nativePayloadLocalTypes.set(declaration, type)
    }
    if (!type) return null
    const exactInitializer = ts.isPropertyAccessExpression(node) && declaration.initializer === initializer
    const actualArgument = ts.isIdentifier(node) && node !== declaration.name && ts.isCallExpression(outermostErasureOf(node).parent)
    if (!exactInitializer && !actualArgument) return type
    let read = nativePayloadReadTypes.get(node)
    if (read === undefined) {
      read = receiptUnderIntrinsicObligations(() => session.returnedNativePayloadLocalTypeOf(declaration, node))
      nativePayloadReadTypes.set(node, read)
    }
    return exactInitializer ? read : (read ?? type)
  }
  const sealedNominalOwnerTypes = new WeakMap<ts.ParameterDeclaration, ts.Type | null>()
  const sealedNominalRelayReads = new WeakMap<ts.Identifier, ts.Type>()
  const nativePayloadIdentityReadTypes = new WeakMap<ts.PropertyAccessExpression, ts.Type | null>()
  const nativePayloadIdentityReadTypeAt = (access: ts.PropertyAccessExpression): ts.Type | null => {
    if (!hostMutationFactsSealed || ts.isPropertyAccessChain(access) || !ts.isIdentifier(access.expression)) return null
    const read = outermostErasureOf(access)
    const comparison = read.parent
    if (
      !ts.isBinaryExpression(comparison) ||
      (comparison.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
        comparison.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
    )
      return null
    const other = unwrapErasedExpression(comparison.left === read ? comparison.right : comparison.left)
    if (!ts.isIdentifier(other)) return null
    const known = nativePayloadIdentityReadTypes.get(access)
    if (known !== undefined) return known
    nativePayloadIdentityReadTypes.set(access, null)
    const hostLeaf = (type: StructuralTypeId): boolean => {
      if (!table.reusable(type) || table.isOpen(type)) return false
      const shape = table.get(type).shape
      return shape.kind === 'union'
        ? shape.members.some(hostLeaf)
        : shape.kind === 'declared' && !!hosts.protocols.get(shape.declaration)?.native
    }
    if (!hostLeaf(types.typeAt(other))) return null
    const type = receiptUnderIntrinsicObligations(
      () => sourceValueSessionOf(compiled.checker, valueFlow).authenticatedNativePayloadReadTypeOf(access),
      { access, use: 'native identity operand' }
    )
    nativePayloadIdentityReadTypes.set(access, type)
    return type
  }
  const sealedTraversalSnapshots = new WeakMap<ts.VariableDeclaration, ts.Type>()
  const strictNullGuardedCallArgument = (read: ts.Identifier, parameter: ts.ParameterDeclaration): boolean => {
    const call = read.parent
    if (
      !ts.isCallExpression(call) ||
      ts.isCallChain(call) ||
      !ts.isIdentifier(call.expression) ||
      !call.arguments.includes(read) ||
      ts.findAncestor(call, ts.isFunctionLike) !== parameter.parent
    )
      return false
    const target = valueFlow.targetOf(call.expression)?.declaration
    if (!target || !ts.isFunctionDeclaration(target) || !target.body || target === parameter.parent) return false
    const formal = runtimeParametersOf(target)[call.arguments.indexOf(read)]
    if (!formal || formal.dotDotDotToken || call.arguments.some(ts.isSpreadElement)) return false
    const fields = valueFlow
      .referencesToDeclaration(formal)
      .flatMap((use) => (ts.isPropertyAccessExpression(use.parent) && use.parent.expression === use ? [use.parent.name.text] : []))
    if (new Set(fields).size < 2) return false
    for (let child: ts.Node = call; child.parent && child.parent !== parameter.parent; child = child.parent) {
      const branch = child.parent
      if (!ts.isIfStatement(branch) || branch.thenStatement !== child) continue
      let candidate = unwrapErasedExpression(branch.expression)
      while (ts.isBinaryExpression(candidate) && candidate.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
        candidate = unwrapErasedExpression(candidate.left)
      if (!ts.isBinaryExpression(candidate) || candidate.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) continue
      const left = unwrapErasedExpression(candidate.left)
      const right = unwrapErasedExpression(candidate.right)
      const tested = left.kind === ts.SyntaxKind.NullKeyword ? right : right.kind === ts.SyntaxKind.NullKeyword ? left : null
      if (tested && ts.isIdentifier(tested) && valueFlow.targetOf(tested)?.declaration === parameter) return true
    }
    return false
  }
  const sealedNominalOwnerLayoutAt = (node: ts.Node): ts.Type | null => {
    if (
      !hostMutationFactsSealed ||
      !ts.isParameter(node) ||
      !ts.isFunctionDeclaration(node.parent) ||
      (node.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      node.type ||
      node.dotDotDotToken ||
      ts.getJSDocType(node) ||
      ts.getJSDocParameterTags(node).length > 0
    )
      return null
    const remembered = sealedNominalOwnerTypes.get(node)
    if (remembered !== undefined) return remembered
    sealedNominalOwnerTypes.set(node, null)
    const checker = compiled.checker
    const settled = parameters.typeAt(node)
    const erased = ts.TypeFlags.Any | ts.TypeFlags.Unknown
    const absent = ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Never
    const settledNullable = settled?.isUnion() && settled.types.some((arm) => (arm.flags & ts.TypeFlags.Null) !== 0)
    if (settled && (settled.flags & (erased | absent)) === 0 && !settledNullable) return null
    const proof = receiptUnderIntrinsicObligations(() => {
      const source = sourceValueSessionOf(checker, valueFlow)
      const references = valueFlow.referencesToDeclaration(node)
      const directNamedReads = (uses: readonly ts.Node[]): ts.PropertyAccessExpression[] =>
        uses.flatMap((use) => (ts.isPropertyAccessExpression(use.parent) && use.parent.expression === use ? [use.parent] : []))
      const accesses = directNamedReads(references)
      const observesSeveralMembers = (reads: readonly ts.PropertyAccessExpression[]): boolean =>
        new Set(reads.map((read) => read.name.text)).size >= 2
      const multipleDirectMembers = observesSeveralMembers(accesses)
      // An unchanged snapshot can concentrate several named observations into
      // one Get on the formal. It only nominates that original Get.
      const observedThroughSnapshot = (access: ts.PropertyAccessExpression): boolean => {
        const snapshot = access.parent
        if (
          !ts.isVariableDeclaration(snapshot) ||
          snapshot.initializer !== access ||
          !ts.isIdentifier(snapshot.name) ||
          !ts.isVariableDeclarationList(snapshot.parent)
        )
          return false
        if ((snapshot.parent.flags & ts.NodeFlags.Const) === 0) {
          if ((snapshot.parent.flags & ts.NodeFlags.Let) === 0 || !functionLocalBindingWritesAreComplete(valueFlow, snapshot)) return false
          for (const write of valueFlow.writesToDeclaration(snapshot)) {
            if (write.slot === 'whole' && (write.edge !== 'declaration-initializer' || write.site !== snapshot)) return false
          }
        }
        return observesSeveralMembers(directNamedReads(valueFlow.referencesToDeclaration(snapshot)))
      }
      const observedByOwnFieldCopy = (access: ts.PropertyAccessExpression): boolean => {
        const read = outermostErasureOf(access)
        const store = read.parent
        return (
          ts.isBinaryExpression(store) &&
          store.right === read &&
          store.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isPropertyAccessExpression(store.left) &&
          !ts.isPropertyAccessChain(store.left) &&
          store.left.name.text === access.name.text
        )
      }
      const observedByNamedWrite = (access: ts.PropertyAccessExpression): boolean => {
        const target = outermostErasureOf(access)
        const store = target.parent
        return (
          accesses.length === 1 &&
          !ts.isPropertyAccessChain(access) &&
          ts.findAncestor(store, ts.isFunctionLike) === node.parent &&
          ts.isBinaryExpression(store) &&
          store.left === target &&
          store.operatorToken.kind === ts.SyntaxKind.EqualsToken
        )
      }
      const observedByTraversalSnapshot = (): { access: ts.PropertyAccessExpression; snapshot: ts.VariableDeclaration } | undefined => {
        const writes = valueFlow.writesToDeclaration(node).filter((write) => write.slot === 'whole' && write.edge !== 'call-argument')
        if (writes.length !== 1) return undefined
        const site = writes[0]?.site
        if (
          !site ||
          !ts.isBinaryExpression(site) ||
          site.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
          !ts.isPropertyAccessExpression(site.right) ||
          ts.isPropertyAccessChain(site.right) ||
          !ts.isIdentifier(site.right.expression) ||
          valueFlow.targetOf(site.right.expression)?.declaration !== node
        )
          return undefined
        const loop = ts.findAncestor(site, (parent) => ts.isForStatement(parent) || ts.isWhileStatement(parent))
        if (!loop) return undefined
        for (const reference of references) {
          const snapshot = reference.parent
          if (
            !ts.isVariableDeclaration(snapshot) ||
            snapshot.initializer !== reference ||
            !ts.isVariableDeclarationList(snapshot.parent) ||
            (snapshot.parent.flags & ts.NodeFlags.Const) === 0 ||
            ts.findAncestor(snapshot, (parent) => ts.isForStatement(parent) || ts.isWhileStatement(parent)) !== loop
          )
            continue
          const demand = directNamedReads(valueFlow.referencesToDeclaration(snapshot)).find((access) => {
            const holder = outermostErasureOf(access).parent
            return (
              ts.isVariableDeclaration(holder) &&
              holder.initializer === outermostErasureOf(access) &&
              source.returnedNativePayloadLocalTypeOf(holder, access) !== null
            )
          })
          if (demand) return { access: demand, snapshot }
        }
        return undefined
      }
      const traversal = observedByTraversalSnapshot()
      const demand =
        !settled || (settled.flags & (erased | absent)) !== 0
          ? (traversal?.access ??
            accesses.find((access) => {
              const snapshot = observedThroughSnapshot(access)
              const direct = multipleDirectMembers && (!settled || (settled.flags & erased) !== 0)
              // A field copy needs the original receiver even for an unguarded
              // Get. Its entry proof below still keeps nullish receiver arms.
              const copied = multipleDirectMembers && observedByOwnFieldCopy(access)
              const identityComparison = nativePayloadIdentityReadTypeAt(access) !== null
              // A first-entry own-field Get can already have an exact value
              // from its caller's preceding store. It still needs the actual
              // native owner; a Dynamic Get would fabricate a conversion
              // from an unrelated storage domain.
              const initializedFromOwnField = ts.isPropertyAssignment(outermostErasureOf(access).parent)
              const written = observedByNamedWrite(access)
              if (!direct && !snapshot && !copied && !initializedFromOwnField && !identityComparison && !written) return false
              return (
                copied ||
                identityComparison ||
                written ||
                ((direct || snapshot) &&
                  (parameters.guardedNativeFieldTypeAt?.(access) ||
                    source.guardedFieldReadValuesOf(access) !== null ||
                    (snapshot && (source.valuesOf(access)?.length ?? 0) > 0))) ||
                (initializedFromOwnField && source.precedingCallerOwnFieldValuesOf(access) !== null)
              )
            }))
          : accesses.find(observedByNamedWrite)
      const relays = references.filter((use): use is ts.Identifier => ts.isIdentifier(use) && strictNullGuardedCallArgument(use, node))
      const nominalCallTargets = references.flatMap((use) => {
        if (!ts.isIdentifier(use) || ts.findAncestor(use, ts.isFunctionLike) !== node.parent) return []
        const call = use.parent
        if (
          !ts.isCallExpression(call) ||
          ts.isCallChain(call) ||
          !ts.isIdentifier(call.expression) ||
          call.arguments.some(ts.isSpreadElement) ||
          !ts.findAncestor(call, ts.isCaseClause)
        )
          return []
        const position = call.arguments.indexOf(use)
        const target = valueFlow.targetOf(call.expression)?.declaration
        if (position < 0 || !target || !ts.isFunctionDeclaration(target) || target === node.parent) return []
        const parameter = runtimeParametersOf(target)[position]
        if (!parameter || parameter.dotDotDotToken) return []
        const expected = parameters.typeAt(parameter)
        return expected && (expected.flags & (erased | absent)) === 0 ? [expected] : []
      })
      if (!demand && relays.length === 0 && nominalCallTargets.length === 0) return null
      const roots = source.parameterValuesOf(node)
      const owner = roots && exactSourceNominalValueTypeOf(checker, valueFlow, roots)
      if (!owner) return null
      const present = checker.getNonNullableType(owner)
      const selected = new Map<ts.Identifier, ts.Type>()
      for (const relay of relays) {
        const values = source.guardedParameterValuesOf(node, relay)
        if (!values?.length || values.some((value) => value.kind === ts.SyntaxKind.NullKeyword)) continue
        const type = exactSourceNominalValueTypeOf(checker, valueFlow, values)
        if (type && checker.getNonNullableType(type) === present && checker.isTypeAssignableTo(type, owner)) selected.set(relay, type)
      }
      const matchingCall = nominalCallTargets.some((target) => checker.isTypeAssignableTo(owner, target))
      return selected.size || matchingCall || (demand && checker.getPropertyOfType(present, demand.name.text))
        ? { owner, selected, snapshot: traversal?.snapshot }
        : null
    })
    if (proof) for (const [read, type] of proof.selected) sealedNominalRelayReads.set(read, type)
    if (proof?.snapshot) sealedTraversalSnapshots.set(proof.snapshot, proof.owner)
    const owner = proof?.owner ?? null
    sealedNominalOwnerTypes.set(node, owner)
    return owner
  }
  const traversalLocalTypes = new WeakMap<ts.VariableDeclaration, ts.Type | null>()
  const sealedTraversalLocalLayoutAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const binding = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      !ts.isIdentifier(binding.name) ||
      binding.type ||
      ts.getJSDocType(binding) ||
      !ts.isVariableDeclarationList(binding.parent) ||
      !binding.initializer ||
      !ts.isIdentifier(binding.initializer)
    )
      return null
    const declarationSite = binding.parent.parent
    const following =
      ts.isVariableStatement(declarationSite) && ts.isBlock(declarationSite.parent)
        ? declarationSite.parent.statements[declarationSite.parent.statements.indexOf(declarationSite) + 1]
        : undefined
    const candidateLoop = following && ts.isLabeledStatement(following) ? following.statement : (following ?? declarationSite)
    if (!ts.isForStatement(candidateLoop)) return null
    const loop = candidateLoop
    if (!ts.isBlock(loop.statement)) return null
    const last = loop.statement.statements.at(-1)
    if (!last || !ts.isExpressionStatement(last) || !ts.isBinaryExpression(last.expression)) return null
    const backedge = last.expression
    if (
      backedge.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(backedge.left) ||
      valueFlow.targetOf(backedge.left)?.declaration !== binding ||
      !ts.isPropertyAccessExpression(backedge.right) ||
      ts.isPropertyAccessChain(backedge.right) ||
      !ts.isIdentifier(backedge.right.expression) ||
      valueFlow.targetOf(backedge.right.expression)?.declaration !== binding
    )
      return null
    const remembered = traversalLocalTypes.get(binding)
    if (remembered !== undefined) return remembered
    traversalLocalTypes.set(binding, null)
    const seed = binding.initializer
    const checker = compiled.checker
    const exact = receiptUnderIntrinsicObligations(() => {
      if (!functionLocalBindingWritesAreComplete(valueFlow, binding)) return null
      const writes = valueFlow.writesToDeclaration(binding).filter((write) => write.slot === 'whole')
      if (writes.length !== 2 || !writes.some(({ site }) => site === binding) || !writes.some(({ site }) => site === backedge)) return null
      const source = sourceValueSessionOf(checker, valueFlow)
      const demand = valueFlow.referencesToDeclaration(binding).some((reference) => {
        const snapshot = reference.parent
        if (
          following &&
          ts.isPropertyAccessExpression(snapshot) &&
          snapshot.expression === reference &&
          !ts.isPropertyAccessChain(snapshot) &&
          ts.findAncestor(snapshot, ts.isForStatement) === loop &&
          ts.findAncestor(snapshot, ts.isCaseClause) &&
          source.guardedFieldReadValuesOf(snapshot) !== null
        )
          return true
        if (
          !ts.isVariableDeclaration(snapshot) ||
          snapshot.initializer !== reference ||
          !ts.isVariableDeclarationList(snapshot.parent) ||
          (snapshot.parent.flags & ts.NodeFlags.Const) === 0
        )
          return false
        return valueFlow.referencesToDeclaration(snapshot).some((use) => {
          const access = use.parent
          if (!ts.isPropertyAccessExpression(access) || access.expression !== use || ts.isPropertyAccessChain(access)) return false
          const holder = outermostErasureOf(access).parent
          return ts.isVariableDeclaration(holder) && source.returnedNativePayloadLocalTypeOf(holder, access) !== null
        })
      })
      if (!demand) return null
      const entry = source.valuesOf(seed)
      const next = source.valuesOf(backedge.right)
      return entry && next ? exactSourceNominalValueTypeOf(checker, valueFlow, [...entry, ...next]) : null
    })
    traversalLocalTypes.set(binding, exact)
    return exact
  }
  const sealedTraversalSnapshotLayoutAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    const snapshot = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (
      !snapshot ||
      !ts.isVariableDeclaration(snapshot) ||
      !ts.isVariableDeclarationList(snapshot.parent) ||
      (snapshot.parent.flags & ts.NodeFlags.Const) === 0 ||
      snapshot.type ||
      ts.getJSDocType(snapshot) ||
      !snapshot.initializer ||
      !ts.isIdentifier(snapshot.initializer)
    )
      return null
    const owner = valueFlow.targetOf(snapshot.initializer)?.declaration
    if (!owner || !ts.isParameter(owner)) return null
    sealedNominalOwnerLayoutAt(owner)
    return sealedTraversalSnapshots.get(snapshot) ?? null
  }
  // An immutable structural annotation describes the available properties, but
  // cannot replace a host object with a record. Retain the concrete protocol
  // arms of the initializer alongside the annotated layout of its record arm.
  const structuralHostChoiceAt = (node: ts.Node): ts.Type | null => {
    if (!hostMutationFactsSealed || !hosts.protocols.size) return null
    const binding = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? valueFlow.targetOf(node)?.declaration : undefined
    if (
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      !ts.isIdentifier(binding.name) ||
      !binding.type ||
      !binding.initializer ||
      !ts.isVariableDeclarationList(binding.parent) ||
      (binding.parent.flags & ts.NodeFlags.Const) === 0
    )
      return null
    const checker = compiled.checker
    const source = checker.getTypeAtLocation(binding.initializer)
    if (!source.isUnion()) return null
    const contract = checker.getTypeFromTypeNode(binding.type)
    const native = (type: ts.Type): boolean => {
      const symbol = type.getSymbol()
      const declaration = symbol && identities.symbolDeclarationId(symbol, binding)
      return !!declaration && hosts.protocols.get(declaration)?.native != null
    }
    if (
      !(contract.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) ||
      contract.isClass() ||
      native(contract) ||
      !checker.isTypeAssignableTo(source, contract) ||
      (ts.isIdentifier(node) && !checker.isTypeAssignableTo(contract, checker.getTypeAtLocation(node)))
    )
      return null
    const handles = source.types.filter(native)
    if (
      !handles.length ||
      handles.length === source.types.length ||
      source.types.some(
        (arm) =>
          !handles.includes(arm) &&
          arm !== contract &&
          ((arm.flags & ts.TypeFlags.Object) === 0 || ((arm as ts.ObjectType).objectFlags & ts.ObjectFlags.ObjectLiteral) === 0)
      )
    )
      return null
    return checkerUnionOf(checker, [...handles, contract])
  }
  const typedHostGetterKeys = new Set(
    [
      ...(input.hostScalarGetterResults?.keys() ?? []),
      ...(input.hostOptionalStringGetterAbsences?.keys() ?? []),
      ...(input.hostHandleGetterResults?.keys() ?? [])
    ].map((row) => row.slice(row.lastIndexOf('.') + 1))
  )
  const numericArrayStorageAt = numericArrayStorageResolver(compiled.checker, valueFlow, receiptUnderIntrinsicObligations)
  const types = createStructuralMapper(
    compiled.checker,
    identities,
    table,
    instantiations,
    specializations,
    parameters,
    absent,
    collections,
    bags,
    valueFlow,
    interfaceFamilies,
    commonJsModuleRecords,
    censusDeclaredMembers(compiled.checker, compiled.sourceFiles, identities, (body) => bodyReadsThis(body), reachable),
    (call) =>
      hostMutationFactsSealed && intrinsicPropertyCallOf(intrinsicPropertyContext, call, call.expression) === 'getOwnPropertyDescriptor',
    // A record spreading a class instance into a union whose only home for it
    // is that class keeps its own arm in every union it reaches -- see
    // `record-stand-in-arms.ts`.
    censusRecordStandInArms(compiled.checker, compiled.sourceFiles, reachable, valueFlow),
    // Object-literal aliases a union pairs into one linked object share its
    // layout -- see `record-link-families.ts`.
    recordLinkFamiliesOf(compiled.checker, compiled.sourceFiles),
    // Without `strictNullChecks` the checker erased every `null`/`undefined`
    // from the types above; the cells' writers still store them.
    (compiled.program.getCompilerOptions().strictNullChecks ?? compiled.program.getCompilerOptions().strict ?? false)
      ? noSloppyAbsence
      : createSloppyAbsenceCensus(compiled.checker, valueFlow, parameters.omissionWritesUndefinedAt),
    // A value a `@ts-expect-error` write stores where its type does not fit
    // keeps its own arm -- see `suppressed-write-arms.ts`.
    // A field a subclass redeclares as another record keeps each declaration's
    // record as an arm of its one slot -- see `override-field-arms.ts`.
    withOverrideFieldArms(
      compiled.checker,
      compiled.sourceFiles,
      withDeletedArrayElementArms(
        compiled.checker,
        valueFlow,
        censusSuppressedWriteArms(compiled.checker, compiled.sourceFiles, reachable, valueFlow)
      )
    ),
    // A record an argument asserts through `unknown` into a union keeps its
    // own arm of that union -- see `asserted-argument-arms.ts`.
    censusAssertedArgumentArms(compiled.checker, compiled.sourceFiles, reachable),
    // A module-private symbol a class writes on `this` without declaring it is
    // a native optional field -- see `symbol-keyed-this-slots.ts`.
    censusSymbolKeyedThisSlots(compiled.checker, compiled.sourceFiles, reachable),
    (call) => receiptUnderIntrinsicObligations(() => sourceValueSessionOf(compiled.checker, valueFlow).ordinaryOwnCallableSourceOf(call)),
    (call) => receiptUnderIntrinsicObligations(() => sourceAccessorDescriptorOf(compiled.checker, valueFlow, call)),
    (node) =>
      (hostMutationFactsSealed ? numericArrayStorageAt(node) : null) ??
      structuralHostChoiceAt(node) ??
      sealedOwnDataSourceLayoutAt(node) ??
      projectedNativeCallbackRelayParameterAt(node) ??
      projectedNativeTraversalEntryTypeAt(node) ??
      projectedNativeIdentityRelayTypeAt(node) ??
      sealedRecursiveNativeArgumentTypeAt(node) ??
      projectedNativePayloadLocalTypeAt(node) ??
      sealedTraversalLocalLayoutAt(node) ??
      sealedNominalOwnerLayoutAt(node) ??
      sealedTraversalSnapshotLayoutAt(node) ??
      (ts.isIdentifier(node) ? sealedNominalRelayReads.get(node) : undefined) ??
      projectedNativeCallTypeAt(node) ??
      nativeStringPrototypeResultAt(node) ??
      nativeStringLogicalLocalTypeAt(node) ??
      projectedNativeMethodReceiverAt(node) ??
      projectedNativeLogicalMethodAt(node)?.type ??
      projectedNativeLogicalResultTypeAt(node) ??
      projectedDelayedNativeLocalTypeAt(node) ??
      projectedNativeOwnerChoiceTypeAt(node) ??
      projectedNativeFactoryChoiceTypeAt(node) ??
      projectedNativeModuleStorageTypeAt(node) ??
      projectedNativeModuleReadTypeAt(node) ??
      projectedNativeScalarSnapshotTypeAt(node) ??
      projectedNativeSnapshotTypeAt(node) ??
      projectedGuardedNativeSnapshotTypeAt(node) ??
      projectedGuardedNativeHostArgumentTypeAt(node) ??
      nativeFixedScalarGetterTypeAt(node) ??
      receiptUnderIntrinsicObligations(
        () =>
          sourceNativeClassAliasTypeAt(compiled.checker, valueFlow, node) ??
          sourceNativeExplicitInvocationTypeAt(compiled.checker, valueFlow, node)
      ),
    computedReadLayoutTypeAt,
    receiptUnderIntrinsicObligations,
    (node, read) => {
      if (!hostMutationFactsSealed || !ts.isPropertyAccessExpression(node) || ts.isPropertyAccessChain(node)) return null
      const key = node.name.text
      if (
        !typedHostGetterKeys.has(key) ||
        (compiled.checker.getTypeAtLocation(node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0 ||
        globalHostMutationTaint.hasEntry('*') ||
        keySetTouches(globalHostMutationTaint.surfaceKeys, { names: [key] }) ||
        globalHostMutationTaint.unresolvedMemberWrites?.has(key)
      )
        return null
      const receiver = unwrapErasedExpression(node.expression)
      const binding = ts.isIdentifier(receiver) ? valueFlow.targetOf(receiver)?.declaration : undefined
      const reaching =
        binding &&
        ts.isVariableDeclaration(binding) &&
        ts.isIdentifier(receiver) &&
        functionLocalBindingWritesAreComplete(valueFlow, binding)
          ? (sequencedBindingValueOf(valueFlow, receiver, binding) ?? dominatingBindingValueOf(valueFlow, receiver, binding))
          : null
      if (!reaching || !ts.isCallExpression(unwrapErasedExpression(reaching))) return null
      const results = declaredHostGetterResultOf(
        {
          table,
          hostProtocols: hosts.protocols,
          ...(input.hostScalarGetterResults && { hostScalarGetterResults: input.hostScalarGetterResults }),
          ...(input.hostOptionalStringGetterAbsences && { hostOptionalStringGetterAbsences: input.hostOptionalStringGetterAbsences }),
          ...(input.hostHandleGetterResults && { hostHandleGetterResults: input.hostHandleGetterResults })
        },
        read(reaching),
        key
      )
      return results === null ? null : results.length === 1 ? results[0]! : table.intern({ kind: 'union', members: [...new Set(results)] })
    },
    input.luaOperatorIssues
      ? (type) => luaMultiPayload(compiled.checker, type) ?? luaVarargPayload(compiled.checker, type)
      : input.luaExtensions
        ? (type) => (type.types.length === 2 ? luaMultiPayload(compiled.checker, type) : undefined)
        : undefined
  )
  // The frontend's evidence-policy tables: built from the same
  // `identities`/`valueFlow`/`reachable` the fixpoint above already settled,
  // right after `types` exists so the agreement instrument can ask the
  // mapper's own `typeAt`/`typeOf` for the SAME declarations while both are
  // still in scope -- nowhere else in this function has both at once without
  // recomputing one of them. Additive only: nothing here reads from or writes
  // into `parameters`/`returns`/`collections`/`bags`, and nothing downstream
  // reads `cellFacts` back, so this cannot change what any of those censuses,
  // or `types` itself, answer.
  progress('structural @1660 cellFacts')
  const cellFacts = publishCellFacts(
    buildCellFactsTable(
      identities,
      valueFlow,
      compiled.sourceFiles,
      createCellPolicyRegistry(defaultCellEvidencePolicies(compiled.checker, reachable, bags.identity))
    ),
    types,
    // Only when asked -- see `cells/agreement.ts` for why an unasked `typeAt`
    // renumbers the emitted C++.
    Boolean(process.env['GEA_CELL_FACTS_AGREEMENT'])
  )
  progress('structural @1672 if')
  if (process.env['GEA_CELL_FACTS_DEBUG']) {
    process.stderr.write(
      `[CELLS] declarations=${cellFacts.table.all.length} twoOwner=${cellFacts.table.twoOwnerClaims.length} ` +
        `refusals=${cellFacts.table.refusals.length} agreement=${JSON.stringify(cellFacts.agreement)}\n`
    )
  }
  // The STRUCTURAL half of `GEA_TYPE_AT`: the mapper's own answer, which is
  // what every producer publishes -- a `[CENSUS]` union-arms line and a
  // `[STRUCT]` line that disagree locate a reduction between the two.
  progress('structural @1681 if')
  if (process.env['GEA_TYPE_AT']) {
    const [want, lineText] = String(process.env['GEA_TYPE_AT']).split('#')
    const wantLine = Number(lineText)
    for (const file of compiled.sourceFiles) {
      if (!file.fileName.includes(String(want))) continue
      const visit = (node: ts.Node): void => {
        const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1
        if (line === wantLine && (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node))) {
          let shape = '(throws)'
          try {
            shape = structuralShapeKey(table.get(types.typeAt(node)).shape)
          } catch {}
          process.stderr.write(`[STRUCT] ${line} ${ts.SyntaxKind[node.kind]} ${node.getText().slice(0, 40)} :: ${shape.slice(0, 600)}\n`)
        }
        ts.forEachChild(node, visit)
      }
      visit(file)
    }
  }
  progress('structural @1700 prototypeFallback')
  const prototypeFallback = input.dynamicFallback
    ? prototypeMutatedConstructorTypes(compiled.sourceFiles, compiled.checker, types, identities)
    : { types: new Set<StructuralTypeId>(), callables: new Set<FunctionId>() }
  progress('structural @1703 dynamicFallbackTypes')
  const dynamicFallbackTypes = input.dynamicFallback
    ? new Set<StructuralTypeId>([...proxyFallbackTypes(compiled.sourceFiles, compiled.checker, types), ...prototypeFallback.types])
    : new Set<StructuralTypeId>()
  progress('structural @1706 dynamicWrittenTypes')
  const dynamicWrittenTypes = anyKeyedWriteTypes(compiled.sourceFiles, compiled.checker, types)
  progress('structural @1707 classHeritage')
  const classHeritage = classHeritageOf(compiled.checker, identities, compiled.sourceFiles, prototypeReparentings.baseOf)
  progress('structural @1708 classCopyHeritage')
  const classCopyHeritage = classCopyHeritageOf(compiled.checker, identities, specializations, compiled.sourceFiles, classHeritage)
  progress('structural @1709 deadMethodCopies')
  const deadMethodCopies = deadMethodCopiesOf(
    compiled.checker,
    identities,
    specializations,
    compiled.sourceFiles,
    classHeritage,
    classCopyHeritage
  )
  progress('structural @1717 census')
  const globalNames = {
    isIntrinsicGlobalThis: unresolvableNames.isIntrinsicGlobalThis,
    hostProvidedNames: new Set([...unresolvableNames.hostProvidedNames, ...(input.absentGlobals ?? [])])
  }
  const augmented = realmBindings.size
    ? installedAugmentationsOf(compiled.checker, identities, compiled.sourceFiles, globalNames, realmBindings)
    : null
  // These classes describe externally supplied tables. Keep their static
  // layout in the census without evaluating a local class over the host.
  let hostClasses: Set<ts.ClassDeclaration> | undefined
  if (luaGlobals)
    for (const { valueDeclaration } of luaGlobals.keys())
      if (valueDeclaration && ts.isClassDeclaration(valueDeclaration)) (hostClasses ??= new Set()).add(valueDeclaration)
  const census = censusProgram(
    compiled.sourceFiles,
    identities,
    reachable,
    specializations,
    namespacePaths,
    deadMethodCopies,
    new Set([...realmDeclarations].filter(([, id]) => augmented?.declarations.has(id)).map(([node]) => node)),
    hostClasses
  )
  if (input.closedSourceEventRegistry && input.statedModuleSet && !input.dynamicFallback && !census.byFamily.get('element')?.length) {
    // An equivalent inference round can supply the session used by this
    // flow. The compiled element inventory belongs to all those rounds.
    for (const flow of [valueFlow, ...roundFlows]) sealSourceEventRegistrationRealm(flow, input.closedSourceEventRegistry)
  }
  progress('structural @1718 sourceValueSession')
  // A standalone ambient protocol has no package singleton ledger. Only
  // admit direct method calls in a closed, write-free program where every
  // call resolves to a local body or an installed native method.
  const ambientMethod = (call: ts.CallExpression, declaration: ts.Declaration | null): boolean => {
    const access = call.expression
    if (
      !ts.isPropertyAccessExpression(access) ||
      ts.isPropertyAccessChain(access) ||
      ts.isCallChain(call) ||
      !declaration ||
      !ts.isMethodSignature(declaration) ||
      declaration.questionToken ||
      !isAmbientDeclaration(declaration) ||
      declaration.getSourceFile().isDeclarationFile ||
      !ts.isInterfaceDeclaration(declaration.parent)
    )
      return false
    const symbol = compiled.checker.getTypeAtLocation(access.expression).getSymbol()
    if (!symbol || symbol.declarations?.length !== 1 || symbol.declarations[0] !== declaration.parent) return false
    const id = identities.symbolDeclarationId(symbol, access.expression)
    const native = id && hosts.protocols.get(id)?.native
    return !!native && input.hostNativeMethodKeys?.has(`${native}.${access.name.text}`) === true
  }
  let closedAmbientCalls: boolean | undefined
  const standaloneAmbientMethodRead = (access: ts.PropertyAccessExpression): boolean => {
    const call = access.parent
    if (
      !ts.isCallExpression(call) ||
      call.expression !== access ||
      call.arguments.some(ts.isSpreadElement) ||
      !ambientMethod(call, valueFlow.callSiteOf(call)?.checkerDeclaration ?? null)
    )
      return false
    // A type assertion or a structural argument cannot establish host origin.
    if (!ts.isIdentifier(access.expression)) return false
    const local = compiled.checker.getSymbolAtLocation(access.expression)?.valueDeclaration
    if (
      !local ||
      !ts.isVariableDeclaration(local) ||
      !ts.isVariableDeclarationList(local.parent) ||
      !(local.parent.flags & ts.NodeFlags.Const) ||
      !local.initializer ||
      !ts.isCallExpression(local.initializer)
    )
      return false
    const producer = local.initializer.expression
    if (!ts.isPropertyAccessExpression(producer) || !ts.isIdentifier(producer.expression)) return false
    const owner = compiled.checker.getSymbolAtLocation(producer.expression)?.valueDeclaration
    if (
      !owner ||
      !ts.isVariableDeclaration(owner) ||
      !isAmbientDeclaration(owner) ||
      !ts.isVariableDeclarationList(owner.parent) ||
      !(owner.parent.flags & ts.NodeFlags.Const)
    )
      return false
    return (closedAmbientCalls ??=
      valueFlow.allWrites.every((write) => write.slot === 'whole') &&
      valueFlow.calls.every(
        ({ call, checkerDeclaration }) =>
          ts.isCallExpression(call) &&
          (ambientMethod(call, checkerDeclaration) ||
            (ts.isIdentifier(call.expression) &&
              !!checkerDeclaration &&
              ts.isFunctionDeclaration(checkerDeclaration) &&
              !!checkerDeclaration.body &&
              compiled.checker.getSymbolAtLocation(call.expression)?.valueDeclaration === checkerDeclaration))
      ))
  }
  const sourceValueSession = sourceValueSessionOf(compiled.checker, valueFlow)
  progress('structural @1719 specializedSourceFramesOf')
  const specializedSourceFramesOf = createSpecializedSourceFrames(census, identities, specializations, types, sourceValueSession)
  // Before normalization, not after: the table seals when the graph does, and a
  // census that interns a type it is the first to ask about would be asking a
  // sealed table to grow. The types are the same either way -- interning is
  // idempotent and the element producer asks for exactly these -- so the only
  // thing the order decides is whether this runs against a table that can still
  // answer.
  //
  // Also before `context` is built (not after, as this used to run): a
  // producer -- `calleeAwareTypeAt`, `producers/shared.ts` -- reads this same
  // census through `context.hostProtocols` to tell whether a call's callee is
  // a bound declaration before deciding whether to read back the checker's
  // resolved-signature type or the plain one, so the map has to already exist
  // (even if still empty) when the `context` object below captures a
  // reference to it. Population still happens right after, and because
  // `context.hostProtocols` holds the SAME map instance -- never a copy --
  // every producer sees it fully populated by the time `normalizeProgram`
  // actually calls any of them.
  progress('structural @1737 hosts')
  const hosts: HostCensus = {
    protocols: new Map(),
    externals: new Map(),
    externalFiles: new Map(),
    namespaceRoots: new Map(),
    standardLibrary: new Set(),
    commonJsBindings: new Map(),
    commonJsProvenanceFailures: new Set(),
    hostSingletonBindings: new Set(),
    hostNamespaceBindings: new Set()
  }
  // Resolved before `context` is built, unlike the two host censuses above:
  // this one is a pure name lookup with no walk to populate it, so it can be
  // complete up front rather than shared-by-reference and filled in after.
  // One authority, two readers -- `derive.ts`'s carrier policy (through
  // `compiler.ts`) and the iteration producers below, which have to agree
  // about which sources take the native-cursor path.
  progress('structural @1754 keyedCollections')
  const keyedCollections = keyedCollectionDeclarationsOf(compiled.checker, identities, compiled.sourceFiles)
  // The same shape of fact as `keyedCollections`, with the same two readers
  // that must agree: `derive.ts`'s `GeneratorDeclarationPolicy` (through
  // `compiler.ts`) decides that a `Generator<T, ...>` IS the cursor carrier,
  // and `producers/shared.ts`'s `isNativeIterableGeneratorType` decides that a
  // `for`-`of` over one skips the `@@iterator` lookup. Resolving it twice would
  // let one side take the fast path for a declaration the other did not
  // recognise.
  progress('structural @1762 generatorDeclarationEarly')
  const generatorDeclarationEarly = generatorDeclarationOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @1763 asyncGeneratorDeclarationEarly')
  const asyncGeneratorDeclarationEarly = asyncGeneratorDeclarationOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @1764 mapIteratorDeclarationEarly')
  const mapIteratorDeclarationEarly = collectionIteratorDeclarationOf('MapIterator', compiled.checker, identities, compiled.sourceFiles)
  const setIteratorDeclaration = collectionIteratorDeclarationOf('SetIterator', compiled.checker, identities, compiled.sourceFiles)
  progress('structural @1765 arrayIteratorDeclarationEarly')
  const arrayIteratorDeclarationEarly = arrayIteratorDeclarationOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @1766 standardBuffers')
  const standardBuffers = standardBufferDeclarationsOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @1767 wellKnownSymbols')
  const wellKnownSymbols = wellKnownSymbolDeclarationsOf(compiled.checker, identities, compiled.sourceFiles)
  // A computed write key narrowed to a proven finite set -- a
  // `setValues(values)` method writing `this[ key ] = newValue` for each key. Built
  // once and shared by BOTH readers that must agree it proves the same thing:
  // the global-host-mutation census below (which narrows a WRITE's taint) and
  // `computedKeyTextsOf` a few lines down (which narrows a `get`/`set`
  // operation's REFLECTION demand, `ir/reflection-demand.ts`).
  // `GEA_HOST_CENSUS_KEY_SETS_OFF` keeps every computed key unknown for both.
  progress('structural @1775 computedKeysOf')
  const computedKeysOf = process.env['GEA_HOST_CENSUS_KEY_SETS_OFF']
    ? undefined
    : createCensusComputedKeysOf(
        compiled.checker,
        valueFlow,
        closedCallableAuthorityOf(
          compiled.checker,
          valueFlow,
          (expression) => types.rawTypeAt(expression),
          (declaration) => argumentsObjects.usesByOwner.get(declaration)
        )
      )
  // `Object.prototype`'s own declaration identity, resolved once: the anchor
  // `computedKeyTextsOf` below checks the for-in arm's "Object.prototype
  // carries no enumerable key" assumption against -- the same identity
  // `global-host-mutations.ts`'s own `objectPrototypeKeysOf` resolves.
  progress('structural @1791 objectPrototypeDeclaration')
  const objectPrototypeDeclaration: DeclarationId | null = (() => {
    const anchor = compiled.sourceFiles[0]
    const objectSymbol = anchor ? compiled.checker.resolveName('Object', anchor, ts.SymbolFlags.Value, false) : undefined
    const prototype =
      objectSymbol && anchor ? compiled.checker.getTypeOfSymbolAtLocation(objectSymbol, anchor).getProperty('prototype') : undefined
    return prototype ? identities.symbolDeclarationId(prototype) : null
  })()
  // Memoized by node identity: this is a whole-program proof
  // (`computed-key-set.ts`), and `keyOf` in `producers/properties.ts` asks
  // this hook once per element-access candidate across every specialization
  // copy that reaches it -- an unmemoized re-proof per copy is exactly the
  // mistake that once turned a 32s compile into 746s (see
  // `geatsc-escape-proof-needs-memoized-predicates` in project memory).
  progress('structural @1804 provenKeyTextsCache')
  const provenKeyTextsCache = new Map<ts.Expression, readonly string[] | null>()
  /**
   * `ProducerContext.computedKeyTextsOf` -- see that field's own comment for
   * the contract. `computedKeysOf` above proves a TENTATIVE key set under
   * intrinsic assumptions it cannot discharge by itself
   * (`createCensusComputedKeysOf`'s own header explains why); this is what
   * actually discharges them, against the FINAL sealed
   * `globalHostMutationTaint` -- never the mid-fixed-point state the mutation
   * census below iterates through on its way there. Guarded on
   * `hostMutationFactsSealed` (false until the call below completes) so a
   * caller that somehow reached this before sealing gets the same "not
   * proven" answer a refused proof gives, never a stale one built on an
   * incomplete census.
   */
  progress('structural @1818 computedKeyTextsOf')
  const computedKeyTextsOf = (key: ts.Expression): readonly string[] | null => {
    if (!hostMutationFactsSealed) return null
    const cached = provenKeyTextsCache.get(key)
    if (cached !== undefined) return cached
    const compute = (): readonly string[] | null => {
      if (!computedKeysOf) return null
      const answer = computedKeysOf(key)
      if (!answer) return null
      // Whatever the proof leaned on `Object.keys`/the Array iteration
      // protocol staying intact: checked against the sealed census exactly as
      // `censusGlobalHostMutations`'s own final check does (see that file's
      // `assumptionFailed`), never assumed because the proof assumed it.
      if (!answer.requirements.every(sealedRequirementHolds)) {
        return null
      }
      const keys = new Set(answer.keys)
      if (answer.inheritsObjectPrototypeKeys) {
        const surface = globalHostMutationTaint.surfaceKeys
        // The for-in key set must include enumerable inherited keys.
        // An unbounded mutation of Object.prototype, including a prefix
        // domain, prevents us from enumerating that set.
        if (globalHostMutationTaint.has('*') || surface.every || surface.numeric || surface.prefixes?.size) return null
        const own = objectPrototypeDeclaration === null ? undefined : globalHostMutationTaint.keysOf(objectPrototypeDeclaration)
        if (own?.every || own?.numeric || own?.prefixes?.size) return null
        for (const name of surface.names) keys.add(name)
        for (const name of own?.names ?? []) keys.add(name)
      }
      const offered = [...keys]
      const positioned = outermostErasureOf(key)
      const read = positioned.parent
      if (!ts.isElementAccessExpression(read) || read.argumentExpression !== positioned) return offered
      const guarded = intrinsicProtocols.capture(
        () => sourceValueSessionOf(compiled.checker, valueFlow).guardedComputedReadKeysOf(read, offered),
        sealedQueryRequirementHolds
      )
      return guarded.requirements.every(sealedRequirementHolds) ? guarded.value : offered
    }
    const result = compute()
    provenKeyTextsCache.set(key, result)
    const watchedKey = process.env['GEA_DEBUG_COMPUTED_KEY']
    if (watchedKey !== undefined && key.getText() === watchedKey) {
      const file = key.getSourceFile()
      const line = file.getLineAndCharacterOfPosition(key.getStart(file)).line + 1
      console.error(`[COMPUTED-KEY] ${file.fileName}:${line} ${watchedKey} => ${result?.join(' | ') ?? 'open'}`)
    }
    return result
  }
  progress('structural @1855 nativeCollectionOverrides')
  const nativeCollectionOverrides = nativeCollectionOverridesOf(compiled.checker, identities, compiled.sourceFiles, classHeritage)
  progress('structural @1856 nativeErrorOverrides')
  const nativeErrorOverrides = nativeErrorOverridesOf(compiled.checker, identities, compiled.sourceFiles, classHeritage)
  progress('structural @1857 installedGlobalProperties')
  const installedGlobalProperties = new Map<ts.PropertyAccessExpression, DeclarationId>()
  progress('structural @1858 ownedGlobalProperties')
  const ownedGlobalProperties = new Set<DeclarationId>()
  // The final parameter census is also the signature mapper's authority for
  // full actual-argument frames. Publication and citation share these sites.
  progress('structural @1861 actualArgumentSites')
  const actualArgumentSites = new Set<ts.Node>()
  progress('structural @1862 for')
  for (const [owner, sites] of argumentsObjects.usesByOwner)
    if (parameters.implicitArgumentsTupleAt?.(owner)) for (const site of sites) actualArgumentSites.add(site)
  progress('structural @1864 settledArgumentsObjects')
  const settledArgumentsObjects = { ...argumentsObjects, actualFrameOf: (node: ts.Node) => actualArgumentSites.has(node) }
  // Everything a producer reads but the two ordinal counters, which are minted
  // per normalization below: the counters are read only while operations are
  // minted, and this context lives as long as the frontend does.
  progress('structural @1868 context')
  const voidTruthinessCalls = new Set<ts.CallExpression>()
  for (const diagnostic of compiled.diagnostics) {
    const call = voidTruthinessCall(diagnostic, compiled.checker, valueFlow)
    if (call && !ts.isCallChain(call)) voidTruthinessCalls.add(call)
  }
  const voidCallProofs = new Map<ts.CallExpression, boolean>()
  const voidCallReturnsUndefinedAt = (call: ts.CallExpression): boolean => {
    if (!hostMutationFactsSealed || !voidTruthinessCalls.has(call)) return false
    const known = voidCallProofs.get(call)
    if (known !== undefined) return known
    const proof = intrinsicProtocols.capture(() => sourceValueSession.invocationTargetsOf(call))
    const failedRequirements = proof.requirements.filter((requirement) => !sealedRequirementHolds(requirement))
    const admitted = !!proof.value?.length && proof.value.every(sourceTargetReturnsOnlyUndefined) && failedRequirements.length === 0
    if (!admitted && process.env['GEA_DEBUG_GLOBAL_MUTATION']) {
      const reason = failedRequirements.length
        ? failedRequirements
            .map((requirement) => requirement.intrinsic + ':' + (intrinsicProtocolRequirementKind(requirement) ?? 'whole'))
            .join(', ')
        : proof.value?.length
          ? 'a closed target may return a value'
          : 'source call targets are open'
      console.error(`[JS-VOID-DIAGNOSTIC] ${call.getText().replace(/\s+/g, ' ')}: ${reason}`)
    }
    voidCallProofs.set(call, admitted)
    return admitted
  }
  const readsCompletedNativeChoice = (access: ts.PropertyAccessExpression): boolean => {
    if (!hostMutationFactsSealed || !ts.isIdentifier(access.expression)) return false
    const declaration = valueFlow.targetOf(access.expression)?.declaration
    const initializer = declaration && ts.isVariableDeclaration(declaration) ? declaration.initializer : undefined
    return !!(
      initializer &&
      ts.isBinaryExpression(initializer) &&
      initializer.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
      parameters.preferredTypeAt?.(initializer)
    )
  }
  const sealedControlTruth = new Map<ts.Expression, boolean>()
  const sealedNativeFactoryBackings = new WeakMap<ts.CallExpression, ts.Type | null>()
  const untypedNativeFactoryBackingTypeOf = (call: ts.CallExpression): ts.Type | null => {
    const access = unwrapErasedExpression(call.expression)
    if (!ts.isPropertyAccessExpression(access) || !sourceUntypedNativeResultMemberKnown(valueFlow, access.name.text)) return null
    if (hostMutationFactsSealed) {
      const known = sealedNativeFactoryBackings.get(call)
      if (known !== undefined) return known
      sealedNativeFactoryBackings.set(call, null)
    }
    const backing = receiptUnderIntrinsicObligations(() => {
      const receiver = access.expression
      const checker = compiled.checker
      const present = checker.getNonNullableType(types.rawTypeAt(receiver))
      const presentId = types.typeOf(present)
      const declared = table.get(presentId).shape
      const native = declared.kind === 'declared' ? hosts.protocols.get(declared.declaration)?.native : null
      if (hostMutationFactsSealed && native) {
        const layout = types.typeAt(receiver)
        const shape = table.get(layout).shape
        const sameCarrier =
          layout === presentId ||
          (shape.kind === 'union' &&
            shape.members.includes(presentId) &&
            shape.members.every((id) => {
              if (id === presentId) return true
              const arm = table.get(id).shape
              return arm.kind === 'primitive' && (arm.primitive === 'null' || arm.primitive === 'undefined')
            }))
        if (sameCarrier) return sourceValueSession.untypedNativeFactoryBackingTypeOf(call, { type: present, native })
      }
      return sourceValueSession.untypedNativeFactoryBackingTypeOf(call)
    })
    if (hostMutationFactsSealed) sealedNativeFactoryBackings.set(call, backing)
    return backing
  }
  // An erased checker receiver can still carry only concrete native arms
  // after source-backed projection. A comparison with null is a bounded
  // way to nominate unknown expandos for the same source absence check.
  // The carrier itself says nothing about whether the key is absent.
  const nativeNamedAbsenceCandidate = (access: ts.PropertyAccessExpression): boolean => {
    const position = outermostErasureOf(access)
    const compare = position.parent
    if (!ts.isIdentifier(access.expression) || sourceNativeResultPropertyKnown(valueFlow, access.name.text)) return false
    const declaredAbsent =
      sourceNativeResultAbsenceKnown(valueFlow, access.name.text) || sourceNativeSingletonAbsenceKnown(valueFlow, access.name.text)
    const comparesNull =
      ts.isBinaryExpression(compare) &&
      compare.operatorToken.kind >= ts.SyntaxKind.EqualsEqualsToken &&
      compare.operatorToken.kind <= ts.SyntaxKind.ExclamationEqualsEqualsToken &&
      unwrapErasedExpression(compare.left === position ? compare.right : compare.left).kind === ts.SyntaxKind.NullKeyword
    if (!declaredAbsent && !comparesNull) return false
    const receiver = types.typeAt(access.expression)
    let hasHost = false
    const admits = (type: typeof receiver): boolean => {
      const shape = table.get(type).shape
      if (shape.kind === 'union') return shape.members.every(admits)
      if (shape.kind === 'primitive') return shape.primitive === 'null' || shape.primitive === 'undefined'
      if (shape.kind !== 'declared' || !hosts.protocols.get(shape.declaration)?.native) return false
      hasHost = true
      return true
    }
    return admits(receiver) && hasHost
  }
  const mixedInertMemberAbsences = new WeakMap<ts.PropertyAccessExpression, boolean>()
  // Nominate erased reads of nested fields used by guards. Only the closed
  // descriptor inventory below decides whether the Get may be elided.
  const mixedInertMemberCandidate = (access: ts.PropertyAccessExpression): boolean => {
    const read = outermostErasureOf(access)
    const parent = read.parent
    const observedAsTruth =
      (ts.isIfStatement(parent) && parent.expression === read) ||
      (ts.isConditionalExpression(parent) &&
        (parent.condition === read ||
          ((parent.whenTrue === read || parent.whenFalse === read) && ts.isIfStatement(outermostErasureOf(parent).parent))))
    if (!observedAsTruth && !ts.isTypeOfExpression(parent)) return false
    const expression = unwrapErasedExpression(access.expression)
    const binding = ts.isIdentifier(expression) ? valueFlow.targetOf(expression)?.declaration : undefined
    const origin =
      binding && ts.isVariableDeclaration(binding) && binding.initializer ? unwrapErasedExpression(binding.initializer) : expression
    if (!ts.isPropertyAccessExpression(origin) || sourceNativeResultPropertyKnown(valueFlow, access.name.text)) return false
    const receiver = types.typeAt(access.expression)
    if (!table.reusable(receiver) || table.isOpen(receiver) || table.get(receiver).shape.kind !== 'union') return false
    const seen = new Set<typeof receiver>()
    const hasNativeArm = (id: typeof receiver): boolean => {
      if (seen.has(id) || !table.reusable(id) || table.isOpen(id)) return false
      seen.add(id)
      const shape = table.get(id).shape
      return shape.kind === 'union'
        ? shape.members.some(hasNativeArm)
        : shape.kind === 'declared' && !!hosts.protocols.get(shape.declaration)?.native
    }
    return hasNativeArm(receiver)
  }
  const sealedPrivateCallTruth = new WeakMap<ts.Expression, boolean | null>()
  const sealedLogicalGuardTruth = new WeakMap<ts.Expression, boolean | null>()
  const privateConditionTruthAt = (expression: ts.Expression): boolean | null => {
    if (!hostMutationFactsSealed) return null
    const isCall = ts.isCallExpression(unwrapErasedExpression(expression))
    const cached = isCall ? sealedPrivateCallTruth.get(expression) : undefined
    if (cached !== undefined) return cached
    const proof = receiptUnderIntrinsicObligations(() => sourceValueSession.privateInitialConditionTruthAt(expression))
    if (isCall) sealedPrivateCallTruth.set(expression, proof)
    return proof
  }
  const sealedConditionExcludesExpression = (expression: ts.Expression, requirePrivateCallProof = false): boolean => {
    const truthOf = (selector: ts.Expression): boolean | undefined => {
      const current = sealedControlTruth.get(selector)
      if (current !== undefined || !requirePrivateCallProof || !ts.isCallExpression(unwrapErasedExpression(selector))) return current
      const truth = privateConditionTruthAt(selector)
      if (truth === null) return undefined
      sealedControlTruth.set(selector, truth)
      return truth
    }
    for (let child: ts.Node = expression; child.parent && !ts.isFunctionLike(child.parent); child = child.parent) {
      const owner = child.parent
      if (ts.isIfStatement(owner)) {
        const truth = truthOf(owner.expression)
        if ((truth === false && owner.thenStatement === child) || (truth === true && owner.elseStatement === child)) return true
      } else if (ts.isConditionalExpression(owner)) {
        const truth = truthOf(owner.condition)
        if ((truth === false && owner.whenTrue === child) || (truth === true && owner.whenFalse === child)) return true
      } else if (ts.isBinaryExpression(owner) && owner.right === child) {
        const operator = owner.operatorToken.kind
        if (operator !== ts.SyntaxKind.AmpersandAmpersandToken && operator !== ts.SyntaxKind.BarBarToken) continue
        const truth = truthOf(owner.left)
        if (
          (operator === ts.SyntaxKind.AmpersandAmpersandToken && truth === false) ||
          (operator === ts.SyntaxKind.BarBarToken && truth === true)
        )
          return true
      }
    }
    return false
  }
  const abruptReceiverProducerUseIsExcluded = (expression: ts.Expression): boolean =>
    sealedConditionExcludesExpression(expression) ||
    sourceExecutionGuardsOf(expression).some(
      ({ selector, truth }) =>
        (privateConditionTruthAt(selector) ?? receiptUnderIntrinsicObligations(() => sourceValueSession.conditionTruthAt(selector))) ===
        !truth
    )
  const unenteredSidecarWriterOwners = new WeakMap<ts.FunctionDeclaration, boolean>()
  const sidecarWriterIsUnentered = (writer: ts.ElementAccessExpression | ts.PropertyAccessExpression): boolean => {
    if (!hostMutationFactsSealed) return false
    // A live function can contain both entered and excluded writers. Use
    // the same exact control receipt before considering the whole owner.
    if (
      sealedConditionExcludesExpression(writer, true) ||
      receiptUnderIntrinsicObligations(() => (sourceValueSession.abruptHostPredecessorExcludes(writer) ? true : null)) === true
    )
      return true
    const owner = ts.findAncestor(writer, ts.isFunctionLike)
    if (!owner || !ts.isFunctionDeclaration(owner)) return false
    const known = unenteredSidecarWriterOwners.get(owner)
    if (known !== undefined) return known
    const excluded = (use: ts.Expression): boolean => sealedConditionExcludesExpression(use, true)
    const proof =
      valueFlow.referencesToDeclaration(owner).some((use) => ts.isIdentifier(use) && use !== owner.name && excluded(use)) &&
      receiptUnderIntrinsicObligations(() => sourceValueSession.privateCallableExecutionOf(owner, excluded)) === 'unentered'
    unenteredSidecarWriterOwners.set(owner, proof)
    return proof
  }
  const guardedNativeStringGetterCandidate = (access: ts.PropertyAccessExpression): boolean => {
    if (!sourceNativeResultPropertyKnown(valueFlow, access.name.text)) return false
    const read = outermostErasureOf(access)
    const select = read.parent
    if (!ts.isConditionalExpression(select) || (select.whenTrue !== read && select.whenFalse !== read)) return false
    const test = unwrapErasedExpression(select.condition)
    const receiver = unwrapErasedExpression(access.expression)
    if (!ts.isBinaryExpression(test) || test.operatorToken.kind !== ts.SyntaxKind.InKeyword || !ts.isIdentifier(receiver)) return false
    const key = unwrapErasedExpression(test.left)
    const tested = unwrapErasedExpression(test.right)
    if (!ts.isStringLiteralLike(key) || !ts.isIdentifier(tested)) return false
    // A provider scalar can be selected as the alternate to a different
    // member on the same receiver. This only nominates its writer inventory
    // for the independent proof of a receiver with no normal completion.
    const sameKeyGuard = select.whenTrue === read && key.text === access.name.text
    if (!sameKeyGuard && !nativeWritableScalarKeys.has(access.name.text)) return false
    const binding = valueFlow.targetOf(receiver)?.declaration
    return !!binding && valueFlow.targetOf(tested)?.declaration === binding
  }
  const reactiveReads = new Map<ts.Type, boolean>()
  // Whether a function other than the binding's own scope writes it: another
  // entry point that can reassign it between this invocation's reads. Writes
  // in the declaring scope itself (a module's initialization) run before any
  // callback can observe the binding, and the flow facts already cover them.
  const foreignWrites = new Map<ts.VariableDeclaration, boolean>()
  const writtenByAnotherFunction = (declaration: ts.VariableDeclaration): boolean => {
    const known = foreignWrites.get(declaration)
    if (known !== undefined) return known
    const symbol = ts.isIdentifier(declaration.name) ? compiled.checker.getSymbolAtLocation(declaration.name) : undefined
    const home = ts.findAncestor(declaration, ts.isFunctionLike)
    let found = symbol === undefined
    const visit = (node: ts.Node): void => {
      if (found) return
      if (ts.isIdentifier(node) && node !== declaration.name && isWriteOf(node) && ts.findAncestor(node, ts.isFunctionLike) !== home) {
        if (compiled.checker.getSymbolAtLocation(node) === symbol) found = true
        return
      }
      ts.forEachChild(node, visit)
    }
    visit(home ?? declaration.getSourceFile())
    foreignWrites.set(declaration, found)
    return found
  }
  const isWriteOf = (identifier: ts.Identifier): boolean => {
    let node: ts.Node = identifier
    while (ts.isParenthesizedExpression(node.parent)) node = node.parent
    const parent = node.parent
    if (ts.isBinaryExpression(parent))
      return (
        parent.left === node &&
        parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      )
    if (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent))
      return parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken
    return (
      (ts.isShorthandPropertyAssignment(parent) ||
        ts.isArrayLiteralExpression(parent) ||
        ts.isPropertyAssignment(parent) ||
        ts.isSpreadElement(parent)) &&
      ts.findAncestor(parent, (up) => ts.isBinaryExpression(up) && up.operatorToken.kind === ts.SyntaxKind.EqualsToken) !== undefined
    )
  }
  const requiresRuntimeGuard = (expression: ts.Expression): boolean => {
    const node = unwrapErasedExpression(expression)
    if (ts.isBinaryExpression(node)) return requiresRuntimeGuard(node.left) || requiresRuntimeGuard(node.right)
    if (ts.isPrefixUnaryExpression(node)) return requiresRuntimeGuard(node.operand)
    // A nullable call result may snapshot storage owned by another callback.
    // Its declared alternatives must survive even through a local alias.
    if (ts.isCallExpression(node)) {
      const result = compiled.checker.getTypeAtLocation(node)
      return result.isUnion() && result.types.some((part) => (part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0)
    }
    // Source origins describe observed entries, not every future invocation.
    // A boolean parameter can receive either value through a callback, and
    // mutable class fields can change between calls on the same instance.
    if (ts.isIdentifier(node)) {
      const declaration = valueFlow.targetOf(node)?.declaration
      if (declaration && ts.isParameter(declaration) && declaration.type?.kind === ts.SyntaxKind.BooleanKeyword) return true
      if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer) {
        const source = unwrapErasedExpression(declaration.initializer)
        if (ts.isCallExpression(source) && requiresRuntimeGuard(source)) return true
      }
      // A captured binding another entry point writes may have been
      // reassigned while this invocation was suspended. One written only in
      // its own scope keeps the facts flow already proved (a module flag set
      // once during initialization still selects its branch).
      if (
        declaration &&
        ts.isVariableDeclaration(declaration) &&
        ts.isVariableDeclarationList(declaration.parent) &&
        !(declaration.parent.flags & ts.NodeFlags.Const) &&
        ts.findAncestor(declaration, ts.isFunctionLike) !== ts.findAncestor(node, ts.isFunctionLike) &&
        writtenByAnotherFunction(declaration)
      )
        return true
    }
    if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return false
    if (ts.isPropertyAccessExpression(node)) {
      const field = compiled.checker.getSymbolAtLocation(node.name)?.valueDeclaration
      if (field && ts.isPropertyDeclaration(field) && !(ts.getCombinedModifierFlags(field) & ts.ModifierFlags.Readonly)) return true
    }
    const type = compiled.checker.getTypeAtLocation(node.expression)
    // A computed class lookup with no static result can read through a
    // prototype or a sidecar. A list of own-field origins alone cannot
    // discharge a later property test on that snapshot.
    if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 && ts.isIdentifier(node.expression)) {
      const binding = valueFlow.targetOf(node.expression)?.declaration
      if (binding && ts.isVariableDeclaration(binding) && binding.initializer) {
        const source = unwrapErasedExpression(binding.initializer)
        if (ts.isElementAccessExpression(source) && compiled.checker.getTypeAtLocation(source.expression).isClass()) return true
      }
    }
    if (!type.isClass()) return false
    if (!reactiveReads.has(type)) reactiveReads.set(type, !!input.reactiveReceiver?.(context, type))
    return reactiveReads.get(type) === true
  }
  // Declared ahead of the producer context, which shares it, and filled by the
  // host census below -- before `normalizeProgram` runs any producer.
  const typedArrayElements = new Map<DeclarationId, TypedArrayElementDomain>()
  const globalReceiver =
    !buildIsStrict && input.closedScriptScope && !input.luaOperatorIssues
      ? directGlobalReceiverOf(compiled.checker, valueFlow, census.byFamily.get('reference') ?? [], globalNames.isIntrinsicGlobalThis)
      : null
  const intrinsicPresent = intrinsicGuardPresence(intrinsicPropertyContext)
  const intrinsicGuardPresent = (base: ts.Expression) => hostMutationFactsSealed && intrinsicPresent(base)
  const context: Omit<ProducerContext, 'ordinals' | 'evaluationOrdinals'> = {
    intrinsicGuardPresent,
    assignClassFields,
    voidCallReturnsUndefinedAt,
    ...(input.hostScalarGetterResults === undefined ? {} : { hostScalarGetterResults: input.hostScalarGetterResults }),
    ...(input.hostOptionalStringGetterAbsences === undefined
      ? {}
      : {
          hostOptionalStringGetterAbsences: input.hostOptionalStringGetterAbsences
        }),
    nativeFixedScalarGetterTypeAt,
    ...(input.hostHandleGetterResults === undefined ? {} : { hostHandleGetterResults: input.hostHandleGetterResults }),
    ...(input.hostNullableHandleGetterBackings === undefined
      ? {}
      : {
          hostNullableHandleGetterBackings: input.hostNullableHandleGetterBackings
        }),
    nativeCallbackObjectReadTypeAt: (access) =>
      hostMutationFactsSealed
        ? receiptUnderIntrinsicObligations(() => sourceValueSessionOf(compiled.checker, valueFlow).nativeCallbackObjectReadTypeOf(access), {
            access,
            use: 'callback native object Get'
          })
        : null,
    nativeIterableAt: (source, consumer) => {
      if (!hostMutationFactsSealed) return null
      return sourceNativeIterableOf(
        context,
        valueFlow,
        input.nativeIterableProviders ?? new Map<string, NativeIterableProvider>(),
        source,
        consumer
      )
    },
    ...(globalReceiver
      ? {
          globalReceiverAt: (node: ts.Node) =>
            hostMutationFactsSealed && receiptUnderIntrinsicObligations(() => globalReceiver(node) || null) === true
        }
      : {}),
    installedGlobalPropertyBindingAt: (node) =>
      ts.isPropertyAccessExpression(node) ? (installedGlobalProperties.get(node) ?? null) : null,
    ownsInstalledGlobalProperty: (declaration) => ownedGlobalProperties.has(declaration),
    nativeCollectionOverrides,
    deadMethodCopies,
    isStandardLibraryDeclaration: (declaration) => compiled.program.isSourceFileDefaultLibrary(declaration.getSourceFile()),
    hostMethodOf: (node) =>
      ts.isPropertyAccessExpression(node) && projectedNativeMethodReceiverAt(node.expression)
        ? (projectedNativeLogicalMethodAt(node)?.binding ?? null)
        : resolveHostMethod(compiled.checker, hostMethodBindings, node, (receiver) => types.rawTypeAt(receiver), packageDeclarationNameOf),
    ...(input.luaOperatorIssues
      ? {
          ...(luaReceiverFrames && receiverCheck ? { luaGuardedReceiverAt: receiverCheck.guardedReceiverAt } : {}),
          luaMultiAt: (call: ts.CallExpression) => luaMultiAt(compiled.checker, call),
          luaIterationAt: (node: ts.Expression) => luaIterationAt(compiled.checker, node),
          luaTableNewAt: (node: ts.NewExpression) => luaTableNewAt(compiled.checker, node),
          luaOperatorAt: (call: ts.CallExpression) => luaOperatorAt(compiled.checker, call, input.luaOperatorIssues!)
        }
      : {}),
    implicitLuaReceivers: luaReceiverFrames !== undefined,
    nativeStringArgumentAt: (call) =>
      hostMutationFactsSealed && receiptUnderIntrinsicObligations(() => sourceValueSession.nativeStringArgumentOf(call)) === true,
    nativeStringSnapshotExcludesArrayAt: (call) =>
      hostMutationFactsSealed &&
      receiptUnderIntrinsicObligations(
        () =>
          sourceValueSession.nativeStringArgumentOf(call) &&
          call.arguments[0] !== undefined &&
          sourceValueSession.textSnapshotExcludesArrayAt(call.arguments[0])
      ) === true,
    nativeStringPrototypeResultAt,
    stockArrayPushApplyAt: (call) =>
      hostMutationFactsSealed && receiptUnderIntrinsicObligations(() => sourceValueSession.stockArrayPushApplyOf(call)) === true,
    stockArrayPushAt: (call) =>
      hostMutationFactsSealed && receiptUnderIntrinsicObligations(() => sourceValueSession.stockArrayOperationEffectOf(call)) === true,
    discardedOrdinaryReflectConstructAt: (call) =>
      hostMutationFactsSealed ? receiptUnderIntrinsicObligations(() => sourceValueSession.discardedOrdinaryReflectConstructOf(call)) : null,
    computedKeyTextsOf,
    readonlyCallableSetAt: (access) => {
      if (!hostMutationFactsSealed) return null
      const proof = intrinsicProtocols.capture(() => sourceCallableReadonlySetOf(access, valueFlow, intrinsicPropertyContext))
      return proof.requirements.every(sealedRequirementHolds) ? proof.value : null
    },
    descriptorOwnProtocolAt: (definition) => {
      if (!hostMutationFactsSealed) return null
      const proof = capturedBy(intrinsicProtocols, () =>
        sourceDescriptorOwnProtocolOf(compiled.checker, valueFlow, definition, (descriptor) =>
          sourceAccessorDescriptorOwnNamesOf(compiled.checker, valueFlow, descriptor, definition)
        )
      )
      return proof.requirements.every(sealedRequirementHolds) ? proof.value : null
    },
    ownAssignmentAt: (call, path, describedKeysOf) => {
      if (!hostMutationFactsSealed) return null
      return receiptUnderIntrinsicObligations(() => {
        const frames = specializedSourceFramesOf(call, path)
        return frames === null ? null : sourceValueSession.ownAssignmentOf(call, frames, describedKeysOf)
      })
    },
    ownSlotAt: (expression, key, read, requireOrdinaryRead) => {
      if (!hostMutationFactsSealed) return null
      return receiptUnderIntrinsicObligations(() =>
        sourceValueSession.ownSlotOf(
          expression,
          key,
          read,
          read && ts.isPropertyAccessExpression(read) ? (types.moduleDataCellForReceiver(expression) ?? undefined) : undefined,
          requireOrdinaryRead
        )
      )
    },
    hasSiblingNullStoreSnapshotAt: (write) => hostMutationFactsSealed && sourceValueSession.siblingNullStoreSnapshotOf(write) !== null,
    hasNonNullObjectReceiverGuardAt: (read) => hostMutationFactsSealed && sourceValueSession.hasNonNullObjectReceiverGuardAt(read),
    hasArrayGuardAt: (expression) =>
      hostMutationFactsSealed && receiptUnderIntrinsicObligations(() => sourceValueSession.hasArrayGuardAt(expression)) === true,
    guardedTextPrimitiveKindsAt: (expression) =>
      hostMutationFactsSealed ? sourceValueSession.guardedTextPrimitiveKindsAt(expression) : null,
    nullishMemberCompletionTypeAt: (access) => {
      if (!hostMutationFactsSealed) return null
      return receiptUnderIntrinsicObligations(() => {
        const values = sourceValueSession.valuesOf(access)
        if (!values?.length || !values.every((value) => value.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(value))) return null
        const kinds = new Set<'null' | 'undefined'>(
          values.map((value) => (value.kind === ts.SyntaxKind.NullKeyword ? 'null' : 'undefined'))
        )
        const members = [...kinds].map((primitive) => table.intern({ kind: 'primitive', primitive }))
        return members.length === 1 ? members[0]! : table.intern({ kind: 'union', members })
      })
    },
    inheritedOwnMembershipAt: (lookup) =>
      hostMutationFactsSealed &&
      receiptUnderIntrinsicObligations(() => (sourceValueSession.inheritedOwnMembershipAt(lookup) ? true : null), {
        access: lookup,
        use: 'inherited-own-membership'
      }) === true,
    pairedStoreAt: (access) =>
      hostMutationFactsSealed ? receiptUnderIntrinsicObligations(() => sourceValueSession.correlatedPropertyStoreValuesOf(access)) : null,
    undefinedPromiseInputAt: (read) => {
      const parameter = valueFlow.targetOf(read)?.declaration
      if (!parameter || !ts.isParameter(parameter) || parameter.initializer || !ts.isIdentifier(parameter.name)) return false
      const callback = parameter.parent
      if (!ts.isArrowFunction(callback) || callback.parameters[0] !== parameter) return false
      if (valueFlow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')) return false
      const nativeThen = (call: ts.Node): call is ts.CallExpression & { expression: ts.PropertyAccessExpression } => {
        if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression) || call.expression.name.text !== 'then')
          return false
        const declaration = compiled.checker.getResolvedSignature(call)?.declaration
        return (
          !!declaration &&
          ts.isInterfaceDeclaration(declaration.parent) &&
          declaration.parent.name.text === 'Promise' &&
          compiled.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
        )
      }
      const call = callback.parent
      if (!nativeThen(call) || call.arguments[0] !== callback) return false
      const previous = call.expression.expression
      if (!nativeThen(previous) || previous.arguments.length === 0) return false
      // Absent rejection handlers propagate a rejection, never a value.
      // Require a direct fulfillment handler so the input cannot pass through.
      return previous.arguments.every((handler) => {
        if (!ts.isArrowFunction(handler) || ts.getModifiers(handler)?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword))
          return false
        if (ts.isBlock(handler.body)) return sourceTargetReturnsOnlyUndefined(handler)
        const body = unwrapErasedExpression(handler.body)
        if (ts.isVoidExpression(body)) return true
        const symbol = ts.isIdentifier(body) && compiled.checker.getSymbolAtLocation(body)
        return !!symbol && compiled.checker.isUndefinedSymbol(symbol)
      })
    },
    logicalLeftObjectTruthyAt: (left) =>
      hostMutationFactsSealed &&
      receiptUnderIntrinsicObligations(() => (logicalLeftObjectTruthyAt(compiled.checker, valueFlow, left) ? true : null)) === true,
    ordinaryConstructorInstanceAt: (test) => {
      if (!hostMutationFactsSealed) return false
      const checker = compiled.checker
      const owner = namedDeclarationAt(checker, test.right)
      if (!owner || !ts.isFunctionDeclaration(owner) || owner.body?.statements.length !== 0 || owner.parameters.length !== 0) return false
      const proof = intrinsicProtocols.capture(() => {
        if (!ordinarySourceClassInstanceTestOf(checker, valueFlow, test)) return false
        const roots = sourceValueSessionOf(checker, valueFlow).closedValuesOf(test.left)
        return !!roots?.length && roots.every((root) => ts.isNewExpression(root) && namedDeclarationAt(checker, root.expression) === owner)
      })
      return proof.value && proof.requirements.every(sealedRequirementHolds)
    },
    deadEventCallAt: deadEventCallsOf(compiled.checker, compiled.sourceFiles, identities, classHeritage),
    matchingSwitchCasesOf: (statement) =>
      receiptUnderIntrinsicObligations(() => sourceValueSessionOf(compiled.checker, valueFlow).matchingSwitchCasesOf(statement)),
    nativeSingletonSelfComparisonAt: (comparison) =>
      hostMutationFactsSealed
        ? receiptUnderIntrinsicObligations(() => sourceValueSession.nativeSingletonSelfComparisonOf(comparison))
        : null,
    nativeSingletonAliasReadTypeAt: (access) =>
      hostMutationFactsSealed ? receiptUnderIntrinsicObligations(() => sourceValueSession.nativeSingletonAliasReadTypeOf(access)) : null,
    guardedNativeFieldTypeAt: (access) =>
      hostMutationFactsSealed ? receiptUnderIntrinsicObligations(() => parameters.guardedNativeFieldTypeAt?.(access) ?? null) : null,
    nativePayloadInitializerTypeAt: (access) => projectedNativePayloadLocalTypeAt(access) ?? projectedGuardedNativeSnapshotTypeAt(access),
    nativePayloadIdentityReadTypeAt,
    guardedNativeHostArgumentTypeAt: projectedGuardedNativeHostArgumentTypeAt,
    nativeStringReadAt: (access) =>
      hostMutationFactsSealed
        ? receiptUnderIntrinsicObligations(() => sourceValueSession.nativeStringReadTypeOf(access), {
            access,
            use: 'mixed native scalar Get'
          })
        : null,
    closedArrayLengthComparisonIsFalse: (expression) =>
      hostMutationFactsSealed &&
      receiptUnderIntrinsicObligations(() => closedArrayLengthComparisonIsFalse(compiled.checker, valueFlow, expression, true)) === true,
    conditionTruthAt: (expression) => {
      if (requiresRuntimeGuard(expression)) return null
      const truth =
        receiptUnderIntrinsicObligations(() => sourceValueSessionOf(compiled.checker, valueFlow).conditionTruthAt(expression)) ??
        privateConditionTruthAt(expression)
      if (hostMutationFactsSealed && truth !== null) sealedControlTruth.set(expression, truth)
      return truth
    },
    logicalGuardTruthAt: (expression) => {
      // Boolean literals carry their own proof before any host facts
      // settle. Both the selected result type and its control edge need
      // that answer, so a dead RHS never needs a conversion to false.
      const guard = unwrapErasedExpression(expression)
      let literal = guard
      let negated = false
      while (ts.isPrefixUnaryExpression(literal) && literal.operator === ts.SyntaxKind.ExclamationToken) {
        negated = !negated
        literal = unwrapErasedExpression(literal.operand)
      }
      if (literal.kind === ts.SyntaxKind.TrueKeyword || literal.kind === ts.SyntaxKind.FalseKeyword)
        return (literal.kind === ts.SyntaxKind.TrueKeyword) !== negated
      if (requiresRuntimeGuard(expression)) return null
      if (!hostMutationFactsSealed) return null
      const cached = sealedLogicalGuardTruth.get(expression)
      if (cached !== undefined) return cached
      const parameterGuard = receiptUnderIntrinsicObligations(() => parameters.guardedParameterStoreTruthAt?.(expression) ?? null)
      const snapshotTruth =
        parameterGuard === null && ts.isBinaryExpression(guard)
          ? receiptUnderIntrinsicObligations(() => sourceValueSession.privateOwnDataSnapshotTruthAt(guard))
          : null
      const compound =
        ts.isBinaryExpression(guard) &&
        (guard.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || guard.operatorToken.kind === ts.SyntaxKind.BarBarToken)
      const absentMemberComparison = (() => {
        if (
          !ts.isBinaryExpression(guard) ||
          (guard.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
            guard.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
        )
          return null
        const left = unwrapErasedExpression(guard.left)
        const right = unwrapErasedExpression(guard.right)
        const access = ts.isVoidExpression(left) ? right : ts.isVoidExpression(right) ? left : null
        if (!access || !ts.isPropertyAccessExpression(access) || !ts.isIdentifier(access.expression)) return null
        const parameter = valueFlow.targetOf(access.expression)?.declaration
        if (!parameter || !ts.isParameter(parameter) || !nativeCopyParameterTypeOf(parameter)) return null
        return receiptUnderIntrinsicObligations(() => sourceValueSession.literalMemberGetIsAbsent(access) || null) === true
          ? guard.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
          : null
      })()
      const comparedStore = (() => {
        if (
          !ts.isBinaryExpression(guard) ||
          (guard.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
            guard.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
        )
          return false
        const left = unwrapErasedExpression(guard.left)
        const right = unwrapErasedExpression(guard.right)
        const nullishLiteral = (value: ts.Expression): boolean =>
          value.kind === ts.SyntaxKind.NullKeyword || (ts.isVoidExpression(value) && ts.isNumericLiteral(value.expression))
        const tested = nullishLiteral(left) ? right : nullishLiteral(right) ? left : null
        if (!tested || !ts.isIdentifier(tested)) return false
        const entry = outermostErasureOf(guard)
        const logical = entry.parent
        if (!ts.isBinaryExpression(logical) || logical.left !== entry) return false
        const store = unwrapErasedExpression(logical.right)
        if (
          !ts.isBinaryExpression(store) ||
          store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
          !ts.isPropertyAccessExpression(store.left) ||
          ts.isPropertyAccessChain(store.left)
        )
          return false
        const value = unwrapErasedExpression(store.right)
        const binding = valueFlow.targetOf(tested)?.declaration
        return binding != null && ts.isIdentifier(value) && valueFlow.targetOf(value)?.declaration === binding
      })()
      const guardsNativeMethod = (() => {
        if (!ts.isPropertyAccessExpression(guard) || ts.isPropertyAccessChain(guard)) return false
        const left = outermostErasureOf(guard)
        const logical = left.parent
        if (
          !ts.isBinaryExpression(logical) ||
          logical.left !== left ||
          logical.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken
        )
          return false
        const call = unwrapErasedExpression(logical.right)
        if (!ts.isCallExpression(call) || ts.isCallChain(call)) return false
        const callee = unwrapErasedExpression(call.expression)
        return ts.isPropertyAccessExpression(callee) && sourceNativeResultMethodKnown(valueFlow, callee.name.text)
      })()
      const truth =
        parameterGuard ??
        snapshotTruth ??
        absentMemberComparison ??
        (compound
          ? privateConditionTruthAt(expression)
          : comparedStore || guardsNativeMethod
            ? receiptUnderIntrinsicObligations(
                () => sourceValueSession.conditionTruthAt(guard),
                guardsNativeMethod && ts.isPropertyAccessExpression(guard)
                  ? { access: guard, use: 'native method short-circuit' }
                  : undefined
              )
            : null)
      sealedLogicalGuardTruth.set(expression, truth)
      return truth
    },
    abruptGetReceiverAt: (access) => {
      if (!hostMutationFactsSealed || !ts.isIdentifier(access.expression)) return null
      const declaration = valueFlow.targetOf(access.expression)?.declaration
      const formal = declaration && ts.isParameter(declaration)
      const leadingComparison = formal && leadingComparisonGetOwnerOf(access) === declaration.parent
      if (formal && !leadingComparison) {
        const outer = outermostErasureOf(access)
        const holder = outer.parent
        if (
          !ts.isVariableDeclaration(holder) ||
          holder.initializer !== outer ||
          !ts.isVariableDeclarationList(holder.parent) ||
          !ts.isFunctionDeclaration(declaration.parent) ||
          !ts.isVariableStatement(holder.parent.parent) ||
          holder.parent.declarations[0] !== holder ||
          declaration.parent.body?.statements[0] !== holder.parent.parent
        )
          return null
      } else if (
        !formal &&
        (!declaration ||
          !ts.isVariableDeclaration(declaration) ||
          (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.BlockScoped) !== 0 ||
          ts.findAncestor(declaration, ts.isFunctionLike) !== ts.findAncestor(access, ts.isFunctionLike) ||
          !functionLocalBindingWritesAreComplete(valueFlow, declaration))
      )
        return null
      return receiptUnderIntrinsicObligations(() => {
        const receiver = leadingComparison
          ? sourceValueSession.parameterValuesOf(declaration)
          : sourceValueSession.valuesOf(access.expression)
        const abrupt = (roots: typeof receiver, session: typeof sourceValueSession): 'null' | 'undefined' | 'nullish' | null => {
          if (!roots?.length) return null
          const nullish = roots.every((value) => value.kind === ts.SyntaxKind.NullKeyword)
            ? 'null'
            : roots.every(ts.isVoidExpression)
              ? 'undefined'
              : formal && roots.every((value) => value.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(value))
                ? 'nullish'
                : null
          return nullish !== null && session.valuesOf(access)?.length === 0 ? nullish : null
        }
        const direct = abrupt(receiver, sourceValueSession)
        if (direct !== null || !leadingComparison || !receiver?.length) return direct
        const owners = new Set<ts.FunctionDeclaration>()
        for (const root of receiver) {
          if (root.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(root)) continue
          if (!ts.isObjectLiteralExpression(root)) return null
          const producer = ts.findAncestor(root, ts.isFunctionLike)
          if (!producer || !ts.isFunctionDeclaration(producer) || producer === declaration.parent) return null
          owners.add(producer)
          if (owners.size > 2) return null
        }
        return withUnenteredSourceBodies(
          compiled.checker,
          valueFlow,
          [...owners],
          (scope) => {
            const roots = scope.parameterValuesOf(declaration)
            // Preserve the Get itself so an early var read keeps the actual
            // null-versus-undefined TypeError. Neither base has a normal result.
            return roots?.length && roots.every((root) => root.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(root))
              ? ('nullish' as const)
              : null
          },
          abruptReceiverProducerUseIsExcluded
        )
      })
    },
    nativeSidecarReadOwnerTypeOf: (access) =>
      receiptUnderIntrinsicObligations(() => sourceValueSession.nativeSidecarReadOwnerTypeOf(access)),
    nativeSidecarReadWritersOf: (access) =>
      receiptUnderIntrinsicObligations(() => sourceValueSession.nativeSidecarReadWritersOf(access, sidecarWriterIsUnentered)),
    nativeSidecarWriterOwnerTypesOf: (access, includeNullish) =>
      receiptUnderIntrinsicObligations(() => sourceValueSession.nativeSidecarWriterOwnerTypesOf(access, includeNullish)),
    absentNativeMemberAt: (access) => {
      if (!hostMutationFactsSealed) return false
      const position = outermostErasureOf(access)
      if (access.name.text === 'constructor' && ts.isNewExpression(position.parent) && position.parent.expression === position) {
        return (
          receiptUnderIntrinsicObligations(() => (sourceValueSession.nativeAbsentPropertyRead(access) ? true : null), {
            access,
            use: 'constructor Get'
          }) === true
        )
      }
      if (mixedInertMemberCandidate(access)) {
        const cached = mixedInertMemberAbsences.get(access)
        if (cached === true) return true
        if (cached === undefined) {
          const proof =
            receiptUnderIntrinsicObligations(() => (sourceValueSession.mixedInertMemberGetIsAbsent(access) ? true : null), {
              access,
              use: 'mixed inert Get'
            }) === true
          mixedInertMemberAbsences.set(access, proof)
          if (proof) return true
        }
      }
      if (!readsCompletedNativeChoice(access) && !nativeOwnerChoiceCandidate(access.expression) && !nativeNamedAbsenceCandidate(access)) {
        const key = access.name.text
        const knownResult = sourceNativeResultAbsenceKnown(valueFlow, key)
        if (!(knownResult && ts.isTypeOfExpression(outermostErasureOf(access).parent))) {
          const checker = compiled.checker
          const receiver = checker.getNonNullableType(types.rawTypeAt(access.expression))
          const arms = receiver.isUnion() ? receiver.types : [receiver]
          if (
            !arms.every((arm) => {
              const shape = table.get(types.typeOf(arm)).shape
              return (
                shape.kind === 'declared' &&
                hosts.protocols.has(shape.declaration) &&
                (knownResult || (!checker.getPropertyOfType(arm, key) && !checker.getIndexInfosOfType(arm).length))
              )
            })
          )
            return false
        }
      }
      return (
        receiptUnderIntrinsicObligations(() => (sourceValueSession.nativeAbsentPropertyRead(access) ? true : null), {
          access,
          use: 'absent Get'
        }) === true
      )
    },
    absentNativeChoiceMemberArmsAt: (access) => {
      if (!hostMutationFactsSealed) return null
      if (!readsCompletedNativeChoice(access)) {
        const key = access.name.text
        if (
          !sourceNativeResultPropertyKnown(valueFlow, key) &&
          !(sourceNativeSingletonAliasKnown(valueFlow, key) && sourceNativeResultAbsenceKnown(valueFlow, key))
        )
          return null
        const receiver = types.typeAt(access.expression)
        const hasHostLeaf = (type: typeof receiver, seen: Set<typeof receiver>): boolean => {
          if (seen.has(type)) return false
          seen.add(type)
          const shape = table.get(type).shape
          if (shape.kind === 'union') return shape.members.some((member) => hasHostLeaf(member, seen))
          return shape.kind === 'declared' && hosts.protocols.has(shape.declaration)
        }
        if (table.get(receiver).shape.kind !== 'union' || !hasHostLeaf(receiver, new Set())) return null
      }
      return receiptUnderIntrinsicObligations(() => sourceValueSession.nativeAbsentPropertyReceiverTypesOf(access), {
        access,
        use: 'absent arms'
      })
    },
    mixedScalarPropertyReadAt: (access) =>
      hostMutationFactsSealed && (access.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0
        ? receiptUnderIntrinsicObligations(
            () => sourceValueSession.conditionalPropertyReadOf(access) ?? sourceValueSession.mixedScalarPropertyReadOf(access)
          )
        : null,
    nativeSidecarWriterNeverCompletes: (expression) =>
      receiptUnderIntrinsicObligations(() => (sourceValueSession.valuesOf(expression)?.length === 0 ? true : null)) === true,
    singleAssignmentLocalOf: (node) => {
      if (!hostMutationFactsSealed || (node.flags & ts.NodeFlags.JavaScriptFile) === 0) return null
      const declaration = ts.isVariableDeclaration(node) ? node : valueFlow.targetOf(node)?.declaration
      if (
        !declaration ||
        !ts.isVariableDeclaration(declaration) ||
        !ts.isIdentifier(declaration.name) ||
        declaration.type ||
        ts.getJSDocType(declaration) ||
        !declaration.initializer ||
        !functionLocalBindingWritesAreComplete(valueFlow, declaration)
      )
        return null
      if (ts.isIdentifier(node) && !variableInitializationPrecedesRead(compiled.checker, valueFlow, declaration, node)) return null
      const writes = valueFlow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole')
      return writes.length === 1 && writes[0]?.site === declaration ? declaration : null
    },
    nativeReflectedStringReadOf: (access) => receiptUnderIntrinsicObligations(() => sourceValueSession.nativeReflectedStringReadOf(access)),
    nativeHostNumericIndexReadAt: (access) => {
      if (!hostMutationFactsSealed) return null
      const shape = table.get(types.typeAt(access.expression)).shape
      if (shape.kind !== 'declared' || !hosts.protocols.has(shape.declaration)) return null
      return receiptUnderIntrinsicObligations(() => (sourceValueSession.nativeHostNumericIndexRead(access) ? true : null))
    },
    nativeUnchangedMethodReadOf: (access) =>
      receiptUnderIntrinsicObligations(() => (sourceValueSession.nativeUnchangedMethodReadOf(access) ? true : null), {
        access,
        use: 'method Get'
      }) === true,
    exactComputedPrototypeMethodsOf: (access, keys) => {
      if (!hostMutationFactsSealed) return null
      const type = computedReadLayoutTypeAt(access)
      const payload = type && compiled.checker.getNonNullableType(type)
      if (!type?.isUnion() || !type.types.includes(compiled.checker.getUndefinedType()) || !payload?.getCallSignatures().length) return null
      return receiptUnderIntrinsicObligations(() => sourceValueSession.exactComputedPrototypeMethodsOf(access, keys))
    },
    nativeConditionalMethodReadOf: (access) =>
      hostMutationFactsSealed &&
      input.hostConditionalMethodKeys?.has(access.name.text) === true &&
      (standaloneAmbientMethodRead(access) ||
        receiptUnderIntrinsicObligations(() => sourceValueSession.nativeConditionalMethodReadOf(access) || null) === true),
    nativeCallbackScalarReceiverTypesOf: (access) =>
      hostMutationFactsSealed
        ? receiptUnderIntrinsicObligations(() => sourceValueSession.nativeCallbackScalarReceiverTypesOf(access), {
            access,
            use: 'callback scalar Get'
          })
        : null,
    nativeCallbackComputedReadKindOf: (access, key) => {
      if (!hostMutationFactsSealed) return null
      const read = receiptUnderIntrinsicObligations(() => sourceValueSession.nativeCallbackComputedReadKindOf(access, key))
      if (read === null || typeof read === 'string') return read
      return bindNativeCallbackArrayElement(
        {
          checker: compiled.checker,
          table,
          types,
          nativeTypes: input.nativeTypes ?? new Map(),
          nativeTypesByDeclaration: input.nativeTypesByDeclaration ?? new Map()
        },
        hosts,
        read
      )
        ? read
        : null
    },
    untypedNativeFactoryBackingTypeOf,
    ordinaryDirectBindTargetOf: (lookup) => receiptUnderIntrinsicObligations(() => sourceValueSession.ordinaryDirectBindTargetOf(lookup)),
    ordinaryLiteralCallableMemberOf: (lookup) =>
      receiptUnderIntrinsicObligations(() => sourceValueSession.ordinaryLiteralCallableMemberOf(lookup)),
    freshLiteralCallableWriteOwnerOf: (write) => sourceValueSession.freshLiteralCallableWriteOwnerOf(write),
    checkedNativeHostArgumentsAt: (callee) => {
      if (!hostMutationFactsSealed) return null
      const host = sourceNativeGlobalOf(valueFlow, callee)
      const carriers = host?.checkedNativeArgumentCarriers
      if (!host || !carriers?.size) return null
      const symbol = sourceNativeGlobalSymbol(compiled.checker, callee, host)
      const declaration = symbol && identities.symbolDeclarationId(symbol, callee)
      return declaration && sealedQueryRequirementHolds({ intrinsic: 'HostGlobal', hostGlobalBinding: host, location: callee })
        ? { declaration, carriers, ...(host.dynamicArgumentValidators ? { validators: host.dynamicArgumentValidators } : {}) }
        : null
    },
    absentNativeCalleeAt: (access) => {
      const receiver = compiled.checker.getNonNullableType(types.rawTypeAt(access.expression))
      const symbol = receiver.getSymbol()
      const declaration = symbol && identities.symbolDeclarationId(symbol, access.expression)
      if ((!declaration || !hosts.protocols.has(declaration)) && !nativeNamedAbsenceCandidate(access)) return false
      return receiptUnderIntrinsicObligations(() => (sourceValueSession.absentNativeCallee(access) ? true : null)) === true
    },
    capturedStaticMemberAt: (expression) =>
      receiptUnderIntrinsicObligations(() => sourceValueSessionOf(compiled.checker, valueFlow).capturedStaticMemberAt(expression)),
    capturedReadAliasOf: (read) => receiptUnderIntrinsicObligations(() => sourceValueSession.capturedReadAliasOf(read)),
    truthyCallableSnapshotTypeAt,
    stableForInKeyRead: (read, declaration) => isStableForInKeyRead(compiled.checker, valueFlow, read, declaration),
    exactBindingReadAt: (read) => {
      const use = read.parent
      if (!hostMutationFactsSealed) return null
      const propertyWrite =
        ts.isBinaryExpression(use) &&
        use.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        use.right === read &&
        (ts.isPropertyAccessExpression(use.left) || ts.isElementAccessExpression(use.left))
      const bitwiseOperand =
        ts.isBinaryExpression(use) && isBitwiseOperator(use.operatorToken.kind) && (use.left === read || use.right === read)
      const conditional = ts.isConditionalExpression(use) && use.whenTrue === read ? outermostErasureOf(use) : null
      const assignment = conditional?.parent
      const conditionalStore =
        assignment !== undefined &&
        ts.isBinaryExpression(assignment) &&
        assignment.right === conditional &&
        assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        (ts.isPropertyAccessExpression(assignment.left) || ts.isElementAccessExpression(assignment.left))
      if ((!propertyWrite && !bitwiseOperand && !conditionalStore) || (read.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0)
        return null
      const cached = exactBindingReads.get(read)
      if (cached !== undefined) return cached
      const binding = valueFlow.targetOf(read)?.declaration
      if (!binding || (!ts.isParameter(binding) && !ts.isVariableDeclaration(binding)) || binding.type || ts.getJSDocType(binding))
        return null
      if (conditionalStore) {
        const layout = types.typeAt(read)
        if (!table.reusable(layout) || table.isOpen(layout)) return null
        const shape = table.get(layout).shape
        if (shape.kind !== 'union' || !shape.members.every((type) => table.reusable(type) && !table.isOpen(type))) return null
        const members = shape.members.map((type) => table.get(type).shape)
        const isNumber = (member: (typeof members)[number]): boolean =>
          (member.kind === 'primitive' || member.kind === 'literal') && member.primitive === 'number'
        if (
          !members.some(isNumber) ||
          !members.every(
            (member) => isNumber(member) || (member.kind === 'primitive' && ['null', 'undefined', 'void'].includes(member.primitive))
          )
        )
          return null
        const exact = receiptUnderIntrinsicObligations(() => (sourceValueSession.relationalNumberReadAt(read) ? ('number' as const) : null))
        exactBindingReads.set(read, exact)
        return exact
      }
      if (bitwiseOperand) {
        const shape = table.get(types.typeAt(read)).shape
        if (
          shape.kind !== 'union' ||
          !shape.members.some((type) => {
            const member = table.get(type).shape
            return (
              member.kind === 'object' || member.kind === 'object-anchor' || member.kind === 'class-instance' || member.kind === 'declared'
            )
          })
        )
          return null
        const exact = receiptUnderIntrinsicObligations(() => (sourceValueSession.numberCompletionAt(read) ? ('number' as const) : null))
        exactBindingReads.set(read, exact)
        return exact
      }
      if (
        !ts.isParameter(binding) ||
        !valueFlow.writesToDeclaration(binding).some((write) => write.slot === 'whole' && write.edge === 'identifier-assignment')
      )
        return null
      // The write needs the value at this read. The parameter cell can also
      // carry values from later assignments, which do not reach this use.
      const exact = receiptUnderIntrinsicObligations(() => {
        if (!sourceValueSession.parameterSourceExpressionsOf(binding, read)?.length) return null
        const values = sourceValueSession.valuesOf(read)
        if (!values?.length) return null
        if (values.every(ts.isVoidExpression)) return 'undefined' as const
        return values.every((value) => value.kind === ts.SyntaxKind.NullKeyword) ? ('null' as const) : null
      })
      exactBindingReads.set(read, exact)
      return exact
    },
    numericIndexAbsenceProvenAt: (receiver, key) => {
      if (!hostMutationFactsSealed) return false
      const proof = capturedBy(intrinsicProtocols, () =>
        numericIndexAbsenceProven(
          compiled.checker,
          valueFlow,
          compiled.checker.getNonNullableType(types.rawTypeAt(receiver)),
          types.rawTypeAt(key)
        )
      )
      // Inference records provisional obligations; operation production runs
      // after the shared mutation census has sealed and discharges them now.
      return proof.value && proof.requirements.every(sealedRequirementHolds)
    },
    exactLiteralMemberAbsenceAt: (access) => {
      if (!hostMutationFactsSealed) return false
      const cached = exactLiteralMemberAbsences.get(access)
      if (cached !== undefined) return cached
      const exact = receiptUnderIntrinsicObligations(() => (sourceValueSession.literalMemberGetIsAbsent(access) ? true : null)) === true
      exactLiteralMemberAbsences.set(access, exact)
      return exact
    },
    callableOrPrimitiveMemberAbsenceAt: (access) =>
      hostMutationFactsSealed &&
      receiptUnderIntrinsicObligations(() => sourceValueSession.callableOrPrimitiveMemberGetIsAbsent(access) || null) === true,
    closedLiteralMemberAbsenceProvenAt: (receiver, name) => {
      if (!hostMutationFactsSealed) return false
      const proof = capturedBy(intrinsicProtocols, () =>
        closedLiteralMemberAbsenceProven(
          compiled.checker,
          valueFlow,
          compiled.checker.getNonNullableType(types.rawTypeAt(receiver)),
          name,
          receiver,
          // The settled census the binding censuses proved the same absence
          // against, so the read they typed `undefined` folds here too.
          parameters
        )
      )
      // Same rule as `numericIndexAbsenceProvenAt`: the proof is provisional
      // until the shared mutation census seals, and is discharged against it
      // here rather than assumed from its own inference-time capture.
      return proof.value && proof.requirements.every(sealedRequirementHolds)
    },
    commonJsMemberAbsenceProvenAt: (receiver, name) => {
      if (!hostMutationFactsSealed) return false
      const requirement = commonJsModuleRecords.absentMemberRequirementOf(receiver, name)
      if (requirement === null) return false
      const intact = sealedRequirementHolds(requirement)
      if (!intact && process.env['GEA_COMMONJS_ABSENCE_DEBUG']) {
        const reason = explainIntrinsicProtocolFailure(
          intrinsicPropertyContext,
          requirement.intrinsic,
          requirement.location,
          requirement.prototypeKeys ?? 'all'
        )
        process.stderr.write(`[CJS-ABSENCE] refusing inherited absence for ${name}: ${reason}\n`)
      }
      return intact
    },
    checker: compiled.checker,
    identities,
    types,
    // Read from the build. Every module setting except `None`/`CommonJS`
    // compiles ES modules, and an ES module is strict whole -- so this is a
    // fact about the build, not about any one file's syntax.
    buildIsStrict,
    table,
    // Overridden per candidate below (`path: candidate.specialization`) --
    // `rootSpecialization` here is only to satisfy the type on this shared
    // base object, which is never read from directly as a producer context.
    path: rootSpecialization,
    specializations,
    hostProtocols: hosts.protocols,
    hostSingletonBindings: hosts.hostSingletonBindings,
    hostNamespaceBindings: hosts.hostNamespaceBindings,
    globalHostMutationTaint,
    prototypeReparentings,
    dynamicFallbackTypes,
    commonJsBindings: hosts.commonJsBindings,
    commonJsProvenanceFailures: hosts.commonJsProvenanceFailures,
    commonJsRequire,
    commonJsModuleRecords,
    builtinModuleNameOf: (specifier) => input.commonJsBuiltinModules?.get(specifier) ?? null,
    builtinModuleSourceOf: (name) => input.commonJsBuiltinModuleSources?.get(name) ?? null,
    runtimeModuleTargetOf: compiled.runtimeModuleTargetOf,
    absentRequirePackageOf: compiled.absentRequirePackageOf,
    sourceFileOf: compiled.sourceFileOf,
    jsxRuntimeModuleOf: createJsxRuntimeModuleResolver(compiled),
    absentGlobals: absent,
    argumentsObjects: settledArgumentsObjects,
    unresolvableNames,
    sourceArrayAllocationIsUnshared: (call) =>
      receiptUnderIntrinsicObligations(() => sourceValueSessionOf(compiled.checker, valueFlow).initialArrayElementsOf(call)) !== null,
    sourcePrefixedPropertyKeyAt: (key) => sourcePrefixedPropertyKey(compiled.checker, valueFlow, key),
    reassignedBindings: createReassignedBindingCensus(compiled.checker, valueFlow),
    namespacePaths,
    keyedCollections,
    typedArrayElements,
    collections,
    bags,
    parameters,
    generatorDeclaration: generatorDeclarationEarly,
    asyncGeneratorDeclaration: asyncGeneratorDeclarationEarly,
    mapIteratorDeclaration: mapIteratorDeclarationEarly,
    setIteratorDeclaration,
    arrayIteratorDeclaration: arrayIteratorDeclarationEarly,
    ...(returns ? { returns } : {})
  }
  progress('structural @1992 hostInput')
  // Path-only ambient declarations carry no singleton, mutation or effect facts.
  const ambientPathSymbols = new Set<ts.Symbol>()
  if (input.statedModuleSet && input.moduleResolution)
    for (const row of input.hostNamespaceRootDeclarations ?? []) {
      const { declarationName, ambientNumericPaths: paths } = row
      if (!paths?.length || !input.hostNamespaceRootTypes?.has(declarationName)) continue
      const checker = compiled.checker
      const symbol = checker.resolveName(declarationName, undefined, ts.SymbolFlags.Value, false)
      const decl = symbol?.declarations?.[0]
      if (
        !symbol ||
        symbol.declarations?.length !== 1 ||
        !decl ||
        !ts.isVariableDeclaration(decl) ||
        decl.initializer ||
        !ts.isIdentifier(decl.name) ||
        !ts.isVariableDeclarationList(decl.parent) ||
        !ts.isVariableStatement(decl.parent.parent)
      )
        continue
      const file = decl.getSourceFile()
      if (
        !file.isDeclarationFile ||
        decl.parent.parent.parent !== file ||
        ts.isExternalModule(file) ||
        file.fileName === row.declarationFileName
      )
        continue
      // Duplicate block-scoped declarations can have distinct checker symbols.
      if (
        compiled.program
          .getSourceFiles()
          .some(
            (source) =>
              !ts.isExternalModule(source) &&
              source.statements.some(
                (statement) =>
                  ts.isVariableStatement(statement) &&
                  statement.declarationList.declarations.some(
                    (other) => other !== decl && ts.isIdentifier(other.name) && other.name.text === declarationName
                  )
              )
          )
      )
        continue
      if (!compiled.program.isSourceFileDefaultLibrary(file)) {
        const type = checker.getTypeAtLocation(decl.name)
        if (
          !(decl.parent.flags & ts.NodeFlags.Const) ||
          type.getProperties().length !== paths.length ||
          type.getCallSignatures().length ||
          type.getConstructSignatures().length ||
          checker.getIndexInfosOfType(type).length ||
          !paths.every((key) => {
            const declarations = type.getProperty(key)?.declarations
            const prop = declarations?.[0]
            return (
              declarations?.length === 1 &&
              prop &&
              ts.isPropertySignature(prop) &&
              prop.getSourceFile() === file &&
              prop.type?.kind === ts.SyntaxKind.NumberKeyword &&
              !prop.questionToken &&
              prop.modifiers?.some((m) => m.kind === ts.SyntaxKind.ReadonlyKeyword)
            )
          })
        )
          continue
      }
      let valid = true
      let used = false
      const checkRead = (node: ts.Node): void => {
        if (!valid) return
        if (
          ts.isIdentifier(node) &&
          node.text === declarationName &&
          (ts.isShorthandPropertyAssignment(node.parent)
            ? checker.getShorthandAssignmentValueSymbol(node.parent)
            : checker.getSymbolAtLocation(node)) === symbol
        ) {
          const access = node.parent
          used = true
          valid =
            ts.isPropertyAccessExpression(access) &&
            access.expression === node &&
            paths.includes(access.name.text) &&
            checker.getTypeAtLocation(access).flags === ts.TypeFlags.Number &&
            ((ts.isCallExpression(access.parent) && access.parent.arguments.some((arg) => arg === access)) ||
              (ts.isVariableDeclaration(access.parent) && access.parent.initializer === access))
        }
        ts.forEachChild(node, checkRead)
      }
      for (const file of compiled.sourceFiles) if (!file.isDeclarationFile) checkRead(file)
      if (valid && used) ambientPathSymbols.add(symbol)
    }
  const hostInput: HostProtocolInput = {
    checker: compiled.checker,
    identities,
    files: compiled.sourceFiles,
    census: census.candidates,
    types,
    table,
    nativeTypes: input.nativeTypes ?? new Map<string, string>(),
    nativeTypesByDeclaration: input.nativeTypesByDeclaration ?? new Map<string, HostNativeTypeDeclaration>(),
    hostSingletonDeclarations: input.hostSingletonDeclarations ?? new Map<string, HostOwnedDeclaration>(),
    hostNamespaceRoots: input.hostNamespaceRoots ?? new Set(),
    hostNamespaceRootDeclarations: input.hostNamespaceRootDeclarations ?? [],
    ambientPathSymbols,
    hostNamespacePaths: input.hostNamespacePaths ?? new Set(),
    hostNamespaceRootTypes: input.hostNamespaceRootTypes ?? new Map<string, string>(),
    commonJsGlobals: input.commonJsGlobals ?? new Map<string, CommonJsWrapperDeclaration>(),
    commonJsDeclarationFiles: [
      ...new Set(
        [...(input.commonJsGlobals ?? new Map<string, CommonJsWrapperDeclaration>()).values()].flatMap((entry) => {
          const file = compiled.sourceFileOf(entry.declarationFileName)
          return file ? [file] : []
        })
      )
    ],
    namespacePaths,
    isIntrinsicGlobalThis: unresolvableNames.isIntrinsicGlobalThis,
    hostProvidedNames: unresolvableNames.hostProvidedNames,
    structuralExternals: luaAmbientBindings.size ? new Set([...luaAmbientBindings.keys(), ...varargBindings]) : varargBindings,
    absent
  }
  progress('structural @2020 typedArrayElements')
  progress('structural @2021 hostProtocolBindings')
  hostProtocolBindings(hostInput, hosts)
  progress('structural @2022 ambientHostBindings')
  ambientHostBindings(hostInput, hosts, typedArrayElements)
  // The nine typed-array INSTANCE interfaces, resolved by name and unioned
  // over whatever the seed walk above already found. Unconditional, because a
  // program can hold a typed array without ever naming one -- see
  // `typedArrayDeclarationsOf`. The two agree wherever both answer; this one
  // also answers where the walk has no seed.
  progress('structural @2028 for')
  for (const [declaration, domain] of typedArrayDeclarationsOf(
    compiled.checker,
    identities,
    compiled.sourceFiles,
    compiled.program,
    input.hostTypedArrayDeclarations ?? []
  )) {
    typedArrayElements.set(declaration, domain)
  }
  // After the ambient census, deliberately: a standard-library class the
  // census already bound weakly (as a structural body, or as a protocol with
  // no carrier) must end up on the backend's own carrier, not beside it. See
  // `bindStandardClasses`.
  progress('structural @2041 bindStandardClasses')
  bindStandardClasses(hostInput, hosts, input.standardClasses ?? new Set())
  progress('structural @2042 hostGlobalBindings')
  const hostGlobalBindings = new Set<DeclarationId>([...hosts.hostSingletonBindings, ...hosts.hostNamespaceBindings])
  for (const [name, configured] of input.hostGlobalFunctionDeclarations ?? []) {
    const symbol = compiled.checker.resolveName(name, undefined, ts.SymbolFlags.Value, false)
    const declaration = symbol?.valueDeclaration
    if (!symbol || !declaration || !ts.isFunctionDeclaration(declaration) || !hasExactHostDeclaration(symbol, configured)) continue
    const id = identities.symbolValueDeclarationId(symbol, declaration)
    if (id !== null) hostGlobalBindings.add(id)
  }
  // The mutation census must see the exact identities whose representation
  // policy carries them outside `globalThis`: typed-array instances and native
  // host handles.  Passing identities, rather than spelling names in the
  // census, keeps a caller declaration or merged ambient symbol from acquiring
  // this proof.
  progress('structural @2048 nativeReceiverDeclarations')
  const nativeReceiverDeclarations = new Set<DeclarationId>(typedArrayElements.keys())
  progress('structural @2049 for')
  for (const [declaration, binding] of hosts.protocols) if (binding.native !== null) nativeReceiverDeclarations.add(declaration)
  progress('structural @2050 nativeReceiverSymbols')
  const nativeReceiverSymbols = new Set<ts.Symbol>()
  progress('structural @2051 nativeConstructorSymbols')
  const nativeConstructorSymbols = new Set<ts.Symbol>()
  // `bindStandardClasses` publishes the carrier policy, while the mutation
  // census needs the checker's instance identity at each call result. Resolve
  // that identity again from the policy's own names so an unmentioned class is
  // still proven (and a caller declaration with the same spelling is not).
  progress('structural @2056 receiverAnchor')
  const receiverAnchor = compiled.sourceFiles[0]
  progress('structural @2057 if')
  if (receiverAnchor) {
    for (const name of [...typedArrayInstanceInterfaceNames, ...(input.standardClasses == null ? [] : [...input.standardClasses])]) {
      const symbol = compiled.checker.resolveName(name, receiverAnchor, ts.SymbolFlags.Interface, false)
      const typedArray = typedArrayInstanceInterfaceNames.includes(name)
      if (
        !symbol ||
        (!typedArray &&
          (!symbol.declarations?.length || !symbol.declarations.every((declaration) => declaration.getSourceFile().hasNoDefaultLib)))
      ) {
        continue
      }
      nativeReceiverSymbols.add(symbol)
      const declaration = identities.symbolDeclarationId(symbol, receiverAnchor)
      if (declaration) nativeReceiverDeclarations.add(declaration)
    }
  }
  progress('structural @2073 standardClassNames')
  const standardClassNames = input.standardClasses ?? new Set<string>()
  progress('structural @2074 admitNativeConstructor')
  const admitNativeConstructor = (constructor: ts.Symbol | undefined, location: ts.Node): void => {
    const valueDeclaration = constructor?.valueDeclaration
    if (!constructor || !valueDeclaration || !isAmbientDeclaration(valueDeclaration)) return
    nativeConstructorSymbols.add(constructor)
    const constructorType = compiled.checker.getTypeOfSymbolAtLocation(constructor, location)
    for (const signature of compiled.checker.getSignaturesOfType(constructorType, ts.SignatureKind.Construct)) {
      const result = compiled.checker.getReturnTypeOfSignature(signature)
      const symbol = result.aliasSymbol ?? result.getSymbol()
      if (!symbol) continue
      nativeReceiverSymbols.add(symbol)
      const declaration = identities.symbolDeclarationId(symbol, location)
      if (declaration) nativeReceiverDeclarations.add(declaration)
    }
  }
  progress('structural @2088 executableSourceFiles')
  const executableSourceFiles = new Set(compiled.sourceFiles)
  progress('structural @2089 for')
  for (const file of compiled.program.getSourceFiles()) {
    if (executableSourceFiles.has(file)) {
      for (const name of standardClassNames) {
        admitNativeConstructor(compiled.checker.resolveName(name, file, ts.SymbolFlags.Value, false), file)
      }
    }
    for (const node of nativeConstructorCandidatesOf(file)) {
      // A declaration-bound host class states its constructor identity as
      // well as its instance carrier. Reading only standardClasses here left
      // `new HostView()` opaque even though hosts.protocols had already sealed
      // that very class as native. Do not admit a structurally compatible
      // constructor signature: the ambient class declaration must be the one
      // the host bound.
      if (ts.isClassDeclaration(node)) {
        if (!node.name) continue
        const symbol = compiled.checker.getSymbolAtLocation(node.name)
        const declaration = symbol ? identities.symbolDeclarationId(symbol, node.name) : null
        const binding = declaration === null ? undefined : hosts.protocols.get(declaration)
        if (binding && binding.native !== null) admitNativeConstructor(symbol, node.name)
        continue
      }
      if (
        executableSourceFiles.has(file) &&
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        standardClassNames.has(node.name.text)
      ) {
        admitNativeConstructor(compiled.checker.getSymbolAtLocation(node.name), node.name)
      }
    }
  }
  progress('structural @2120 native constructors done; censusGlobalHostMutations')
  const toolchainDeclarationFiles = new Set(
    [
      ...(input.nativeFunctionDeclarations ?? []),
      ...(input.hostTypedArrayDeclarations ?? []),
      ...(input.nativeTypesByDeclaration?.values() ?? []),
      ...(input.hostSingletonDeclarations?.values() ?? []),
      ...(input.hostGlobalFunctionDeclarations?.values() ?? []),
      ...(input.hostNamespaceRootDeclarations ?? []),
      ...(input.hostEffectDeclarations ?? []),
      ...(input.commonJsGlobals?.values() ?? [])
    ].map((owned) => resolve(owned.declarationFileName))
  )
  const platformDeclaration = platformDeclarationTest(compiled.program)
  const toolchainDeclaration = (declaration: ts.Declaration): boolean =>
    platformDeclaration(declaration) || toolchainDeclarationFiles.has(resolve(declaration.getSourceFile().fileName))
  const hostMutationCensus = (mutationReachability: ProgramReachability) =>
    censusGlobalHostMutations(
      compiled.checker,
      identities,
      compiled.sourceFiles,
      unresolvableNames,
      hostGlobalBindings,
      valueFlow,
      mutationReachability,
      nativeReceiverDeclarations,
      nativeReceiverSymbols,
      nativeConstructorSymbols,
      types.rawTypeAt,
      compiled.program.getSourceFiles().filter((file) => file.isDeclarationFile),
      // The one shared instance built above, alongside `computedKeyTextsOf` --
      // `GEA_HOST_CENSUS_KEY_SETS_OFF` keeps every computed key unknown for
      // both readers.
      computedKeysOf,
      (call) =>
        staticRequireOutcomeOf(
          commonJsRequire,
          call,
          compiled.runtimeModuleTargetOf,
          compiled.sourceFileOf,
          compiled.absentRequirePackageOf
        )?.kind ?? null,
      input.hostSidecarMembers,
      toolchainDeclaration
    )
  const initialHostMutations = hostMutationCensus(reachable)
  progress('host mutation census finished; checking startup guards')
  // Authenticate absence against the full census. A bare name can acquire a
  // global cell through a write even when the checker has no declaration.
  let dynamicScope: boolean | undefined
  const usesDynamicScope = (node: ts.Node): boolean | undefined =>
    ts.isWithStatement(node) ||
    (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'Function')) ||
    ts.forEachChild(node, usesDynamicScope)
  const absentTypeofOperand = (expression: ts.Expression): boolean => {
    if (ts.isIdentifier(expression)) {
      if (
        input.dynamicFallback ||
        !unresolvableNames.hasNoCell(expression) ||
        initialHostMutations.has('*') ||
        initialHostMutations.writtenGlobalNames.has(expression.text) ||
        keySetTouches(initialHostMutations.surfaceKeys, { names: [expression.text] })
      )
        return false
      dynamicScope ??= compiled.sourceFiles.some((file) => usesDynamicScope(file) === true)
      return !dynamicScope
    }
    if (!ts.isPropertyAccessExpression(expression) || !ts.isIdentifier(expression.expression)) return false
    const receiver = expression.expression
    const key = expression.name.text
    if (!sourceNativeAbsentMemberOf(compiled.checker, valueFlow, receiver, key)) return false
    const symbol = compiled.checker.getSymbolAtLocation(receiver)
    const declaration = symbol && identities.symbolValueDeclarationId(symbol, receiver)
    if (!declaration) return false
    return (
      !initialHostMutations.has('*') &&
      !initialHostMutations.reboundBindings.has(declaration) &&
      !keySetTouches(initialHostMutations.surfaceKeys, { names: [receiver.text, key] }) &&
      !keySetTouches(initialHostMutations.keysOf(declaration), { names: [key] })
    )
  }
  const deadTypeofGuards = censusDeadTypeofGuards(compiled.sourceFiles, absent, identities, absentTypeofOperand)
  const deadEffectArms = censusDeadTypeofGuards(compiled.sourceFiles, emptyAbsentGlobalCensus, identities, absentTypeofOperand)
  if (deadEffectArms.guardCount) progress(`rechecking host mutations after excluding ${deadEffectArms.guardCount} dead guard arms`)
  // Authenticate the guard using a census that still includes every arm.
  // Then replay effects without the proven dead bodies, never the tests
  // themselves. A write inside an arm cannot justify dropping its own arm.
  globalHostMutationTaint.absorb(
    deadEffectArms.guardCount
      ? hostMutationCensus({
          ...reachable,
          memberIsPruned: (node) => reachable.memberIsPruned(node) || deadEffectArms.isDeadNode(node)
        })
      : initialHostMutations
  )
  if ([...sourceNativeGlobals.values()].some((host) => host.nativeSingletonHasNoSidecar) && !globalHostMutationTaint.has('*')) {
    const keys = new Set<string>()
    for (const { node } of census.byFamily.get('property') ?? []) {
      if (
        ts.isPropertyAccessExpression(node) &&
        globalHostMutationTaint.unresolvedMemberWriteSites.get(node.name.text)?.size &&
        guardedNativeStringGetterCandidate(node)
      )
        keys.add(node.name.text)
    }
    if (keys.size > 0) {
      progress(`checking abrupt receivers for ${keys.size} native getter keys`)
      // Check each receiver against the same original mutation world. The
      // resulting exclusions cannot justify their own source completion.
      const empty: ts.Node[] = []
      const baseline = new WeakMap<IntrinsicProtocolRequirement, boolean>()
      const validateBaseline = intrinsicProtocolValidator(intrinsicPropertyContext)
      const accepts = (requirement: IntrinsicProtocolRequirement): boolean => {
        if (!intrinsicProtocols.accepts(requirement)) return false
        const held = baseline.get(requirement)
        if (held !== undefined) return held
        const accepted = validateBaseline([requirement]).length === 0
        baseline.set(requirement, accepted)
        return accepted
      }
      for (const key of keys) {
        const writers = globalHostMutationTaint.unresolvedMemberWriteSites.get(key)
        progress(`checking abrupt receivers for native getter ${key}: ${writers?.size ?? 0} possible writers`)
        for (const site of writers ?? []) {
          if (!ts.isPropertyAccessExpression(site) && !ts.isElementAccessExpression(site)) continue
          const target = outermostErasureOf(site)
          const assignment = target.parent
          if (
            !ts.isBinaryExpression(assignment) ||
            assignment.left !== target ||
            assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken
          )
            continue
          const proof = intrinsicProtocols.capture(() => sourceValueSession.hasNoNormalValue(site.expression), accepts)
          if (proof.value && proof.requirements.every(accepts)) empty.push(site)
        }
      }
      for (const site of empty) globalHostMutationTaint.absentReceiverWriteSites.add(site)
    }
  }
  hostMutationFactsSealed = true
  progress('structural @2151 for')
  for (const [file, protocols] of compiled.sourceTransformProtocols ?? []) {
    // These assumptions belong to text already selected for this source file.
    // They cannot disappear as a failed inference alternative, and a revoked
    // protocol must not fall through to the replacement's host template.
    intrinsicProtocols.replace(
      protocols,
      protocols.map((protocol) => sourceTransformRequirement(file, protocol, compiled.checker, valueFlow))
    )
  }
  progress('structural @2171 installedGlobals')
  const installedGlobals = installedGlobalPropertiesOf(
    compiled.checker,
    identities,
    compiled.sourceFiles,
    globalNames,
    input.closedScriptScope === true,
    !globalHostMutationTaint.hasEntry('*'),
    census.candidates
  )
  const wildcardSites = globalHostMutationTaint.surfaceWildcardSites
  const augmentationClosed =
    !globalHostMutationTaint.hasEntry('*') ||
    (wildcardSites?.size && augmented && [...wildcardSites].every((site) => augmented.lexicalReceiverCalls.has(site)))
  for (const owned of [installedGlobals, ...(augmentationClosed && augmented ? [augmented] : [])]) {
    for (const [access, declaration] of owned.accesses) installedGlobalProperties.set(access, declaration)
    for (const declaration of owned.declarations) {
      ownedGlobalProperties.add(declaration)
      hosts.externals.delete(declaration)
      hosts.externalFiles.delete(declaration)
    }
  }
  progress('structural @2189 failedIntrinsicRequirements')
  const failedPrunedCommonJsStores = progressed('validate pruned CommonJS stores', () =>
    [...prunedCommonJsStores].filter(([, requirement]) => !sealedRequirementHolds(requirement))
  )
  if (failedPrunedCommonJsStores.length > 0) {
    const debugMutations = process.env['GEA_DEBUG_GLOBAL_MUTATION']
    if (debugMutations || process.env['GEA_PROGRESS'] === '1') {
      const failures = new Map<string, number>()
      for (const [statement, requirement] of failedPrunedCommonJsStores) {
        const reason = explainIntrinsicProtocolFailure(
          intrinsicPropertyContext,
          requirement.intrinsic,
          requirement.location,
          requirement.prototypeKeys ?? 'all'
        )
        failures.set(reason, (failures.get(reason) ?? 0) + 1)
        if (!debugMutations) continue
        const file = statement.getSourceFile()
        const { line, character } = file.getLineAndCharacterOfPosition(statement.getStart(file))
        const expression = ts.isExpressionStatement(statement) ? statement.expression : statement
        const exportWrite = ts.isBinaryExpression(expression) ? expression.left : expression
        process.stderr.write(
          `[COMMONJS-PRUNING-STORE] ${file.fileName}:${line + 1}:${character + 1} ${exportWrite.getText(file)}: ${reason}\n`
        )
      }
      const summary =
        `${failedPrunedCommonJsStores.length}/${prunedCommonJsStores.size} CommonJS export stores revoked: ` +
        [...failures].map(([reason, count]) => `${reason} (${count})`).join(', ')
      if (debugMutations) process.stderr.write(`[COMMONJS-PRUNING] ${summary}\n`)
      else progress(summary)
      const wildcardSites = globalHostMutationTaint.surfaceWildcardSites
      if (wildcardSites?.size) {
        for (const site of [...wildcardSites].slice(0, 8)) {
          const file = site.getSourceFile()
          const { line } = file.getLineAndCharacterOfPosition(site.getStart(file))
          progress(`CommonJS pruning surface effect at ${file.fileName}:${line + 1} (${ts.SyntaxKind[site.kind]})`)
        }
      } else {
        progress(`CommonJS pruning surface wildcard: ${wildcardSites === null ? 'unlocated' : 'absent'}`)
      }
    }
    // An inherited setter could have exposed this namespace at any of its
    // stores. Restore all of its exports and recheck other namespaces against
    // the newly reachable effects.
    timing.mark('retrying with original CommonJS export stores')
    return {
      retry: 'commonjs',
      retainedFiles: [...new Set(failedPrunedCommonJsStores.map(([statement]) => statement.getSourceFile().fileName))]
    }
  }
  const failedIntrinsicRequirements = progressed('validate intrinsic requirements', () =>
    intrinsicProtocols.requirements().filter((requirement) => !sealedRequirementHolds(requirement))
  )
  // `GEA_LEDGER_DEBUG=1` pairs with the publish-time `[LEDGER]` lines
  // `createDeferredIntrinsicProtocolLedger`'s `replace` prints for every scope:
  // those name WHERE an obligation was raised, and this names WHY the final
  // sealed census refused each one that is still standing at this, the only
  // point the compiler itself asks. Report before a retry returns so the
  // obligations that restart inference are visible too.
  if (process.env['GEA_LEDGER_DEBUG'] !== undefined || process.env['GEA_LEDGER_FAILURE_DEBUG'] === '1') {
    const clauses = new Map<string, number>()
    const reportedPrototypes = new Set<DeclarationId>()
    const reportPrototypeEffects = (name: string, location: ts.Node): void => {
      const symbol = compiled.checker.resolveName(name, location, ts.SymbolFlags.Value, false)
      const prototype = symbol && compiled.checker.getTypeOfSymbolAtLocation(symbol, location).getProperty('prototype')
      const id = prototype && identities.symbolDeclarationId(prototype)
      if (!id || reportedPrototypes.has(id)) return
      reportedPrototypes.add(id)
      const effects = globalHostMutationTaint.objectWildcardSitesOf(id)
      if (effects === null) console.error(`[LEDGER-EFFECT] ${name}.prototype: unlocated wildcard`)
      for (const effect of effects ? [...effects].slice(0, 8) : []) {
        const source = effect.getSourceFile()
        const position = source.getLineAndCharacterOfPosition(effect.getStart(source))
        const kind = globalHostMutationTaint.objectWildcardIsArgumentOnlyAt(id, effect) ? 'argument' : 'write'
        const code = effect.getText(source).replace(/\s+/g, ' ').slice(0, 180)
        console.error(`[LEDGER-EFFECT] ${name}.prototype ${kind} ${source.fileName}:${position.line + 1}:${position.character + 1} ${code}`)
      }
      const prototypeKeys = globalHostMutationTaint.keysOf(id)
      if (prototypeKeys?.names.size)
        console.error(`[LEDGER-EFFECT] ${name}.prototype names: ${[...prototypeKeys.names].slice(0, 16).join(',')}`)
    }
    const firstFile = compiled.sourceFiles[0]
    if (firstFile && process.env.GEA_INTRINSIC_REPLAY_REJECTIONS)
      for (const name of ['Object', 'Array', 'Map']) reportPrototypeEffects(name, firstFile)
    for (const requirement of failedIntrinsicRequirements) {
      const query = requirement.member !== undefined ? 'all' : (requirement.prototypeKeys ?? 'all')
      const why =
        requirement.sourceGlobalBinding !== undefined
          ? 'source-global-binding'
          : requirement.member !== undefined
            ? intrinsicPropertyContext.globalHostMutationTaint.hasEntry('*')
              ? '*'
              : 'member'
            : explainIntrinsicProtocolFailure(intrinsicPropertyContext, requirement.intrinsic, requirement.location, query)
      clauses.set(why, (clauses.get(why) ?? 0) + 1)
      const file = requirement.location.getSourceFile()
      const line = file.getLineAndCharacterOfPosition(requirement.location.getStart(file)).line + 1
      console.error(
        `[LEDGER-FAILED] ${requirement.intrinsic}${requirement.member !== undefined ? `.${requirement.member}` : ''} ${intrinsicProtocolRequirementKind(requirement) ?? 'whole'} why=${why} ${file.fileName.split('/').pop()}:${line}`
      )
      if (why.startsWith('object:prototype:')) reportPrototypeEffects(requirement.intrinsic, requirement.location)
    }
    console.error(
      `[LEDGER-SUMMARY] failed=${failedIntrinsicRequirements.length} clauses=${[...clauses].map(([clause, count]) => `${clause}:${count}`).join(',')}`
    )
  }
  if (input.statedModuleSet && failedIntrinsicRequirements.length !== 0) {
    const newFailures = failedIntrinsicRequirements.filter((requirement) => acceptsIntrinsic?.(requirement) !== false)
    const rejectsNewFailures = intrinsicReplayAcceptance(newFailures)
    if (rejectsNewFailures && newFailures.some((requirement) => !rejectsNewFailures(requirement))) {
      // Restart from source so every dependent type and reachability fact
      // is derived again. An alternative proof may add a new obligation;
      // keep earlier revocations and stop replaying if none can be added.
      progress(`retrying inference after ${newFailures.length} newly failed intrinsic requirements`)
      timing.mark('retrying inference with revoked intrinsic assumptions')
      return {
        retry: 'intrinsics',
        accepts: acceptsIntrinsic ? (requirement) => acceptsIntrinsic(requirement) && rejectsNewFailures(requirement) : rejectsNewFailures
      }
    }
  }
  progress('structural @2197 if')
  progress('structural @2220 intrinsicProtocolDiagnostics')
  const intrinsicProtocolDiagnostics: DiagnosticEvidence[] = failedIntrinsicRequirements.map((requirement, ordinal) => {
    const file = requirement.location.getSourceFile()
    const position = file.getLineAndCharacterOfPosition(requirement.location.getStart(file))
    const bindingName = requirement.sourceGlobalBinding?.name
    const bindingText = bindingName && ts.isIdentifier(bindingName) ? bindingName.text : '<unnamed>'
    return {
      id: `intrinsic-protocol/${requirement.intrinsic}/${ordinal}`,
      component: checkerComponent,
      operation: null,
      missingPrimitive: null,
      // Names the exact obligation: a per-key requirement fails only when the
      // census recorded one of those keys, a whole-prototype one under any
      // unattributed key write at all -- which of the two is what to fix.
      message:
        requirement.hostGlobalBinding !== undefined
          ? `Inferred value origin requires the host global binding ${requirement.hostGlobalBinding.declarationName} to remain intact; the final host mutation census did not prove that requirement.`
          : requirement.sourceGlobalBinding !== undefined
            ? `Inferred callable closure requires the exact source global binding ${bindingText} to remain intact; the final host mutation census did not prove that requirement.`
            : `Inferred callable closure requires the intrinsic ${requirement.intrinsic}${
                requirement.standardGlobalBinding === true
                  ? ' global binding'
                  : requirement.callableOwnKeys !== undefined
                    ? `.prototype.${requirement.callableOwnKeys.prototypeMember} own keys [${prototypeKeyQuerySignature(requirement.callableOwnKeys.keys)}]`
                    : requirement.member === undefined
                      ? requirement.prototypeKeys
                        ? ` prototype keys [${prototypeKeyQuerySignature(requirement.prototypeKeys)}]`
                        : ' prototype (whole)'
                      : `.${requirement.member}`
              } to remain intact; the final host mutation census did not prove that requirement.`,
      location: { file: file.fileName, line: position.line + 1, column: position.character + 1 }
    }
  })
  progress('structural @2248 promiseDeclaration')
  const promiseDeclaration = promiseDeclarationOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @2249 promiseLikeDeclaration')
  const promiseLikeDeclaration = promiseLikeDeclarationOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @2250 dateDeclaration')
  const dateDeclaration = dateDeclarationOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @2251 stringObjectDeclaration')
  const stringObjectDeclaration = stringObjectDeclarationOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @2252 errorDeclarations')
  const errorDeclarations = errorDeclarationsOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @2253 functionDeclaration')
  const functionDeclaration = functionDeclarationOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @2254 constructorSlotSubclasses')
  const constructorSlotSubclasses = constructorSlotSubclassesOf(compiled.checker, identities, compiled.sourceFiles, classHeritage)
  progress('structural @2255 uninstantiableClasses')
  const uninstantiableClasses = uninstantiableClassesOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @2256 interfaceImplementors')
  const interfaceImplementors = interfaceImplementorsOf(compiled.checker, identities, compiled.sourceFiles)
  progress('structural @2257 generatorDeclaration')
  const generatorDeclaration = generatorDeclarationEarly
  progress('structural @2258 asyncGeneratorDeclaration')
  const asyncGeneratorDeclaration = asyncGeneratorDeclarationEarly
  progress('structural @2259 mapIteratorDeclaration')
  const mapIteratorDeclaration = mapIteratorDeclarationEarly
  // Resolved the same way and for the same reason as `keyedCollections` above.
  progress('structural @2261 regexpDeclarations')
  const regexpDeclarations = regexpDeclarationsOf(compiled.checker, identities, compiled.sourceFiles)
  timing.mark('structural-and-host-censuses')
  progress('structural @2263 normalized')
  const admittedJavaScriptDiagnostics = new Set<ts.Diagnostic>()
  const unallocatedCallableBodies = new Set<FunctionId>()
  const unenteredCallableBodies = new Set<FunctionId>()
  let unobservedClasses: ReadonlySet<DeclarationId> = new Set()
  // Normalization drains its candidate census before source inference retires.
  // Keep the callable identities without retaining the allocation candidates.
  const callableBodyCopies = new Map<ts.Node, FunctionId[]>()
  if (input.statedModuleSet) {
    for (const { node, specialization } of census.byFamily.get('allocation') ?? []) {
      if (!ts.isFunctionDeclaration(node) && !ts.isFunctionExpression(node)) continue
      const id = identities.functionIdOf(node, specialization)
      const copies = callableBodyCopies.get(node)
      if (copies === undefined) callableBodyCopies.set(node, [id])
      else copies.push(id)
    }
  }
  const normalized = normalizeProgram({
    census,
    types: table,
    // One producer set per monomorphized copy, differing only in which mapper
    // view they ask. Everything else -- the checker, the identity table, both
    // ordinal counters -- is the one shared context, because those answer
    // whole-program questions that a copy must not fork.
    producers: (candidate, { ordinals, evaluationOrdinals }) =>
      input.producers({
        ...context,
        ordinals,
        evaluationOrdinals,
        identities: identities.forSpecialization(candidate.specialization),
        types: types.forSpecialization(candidate.specialization),
        path: candidate.specialization
      }),
    // Which copy a candidate belongs to, owner included -- the identity table's
    // own answer, so the producer cache, the identity views and the structural
    // mappers all agree on what "the same copy" means.
    copyKey: (candidate) => identities.copyKeyOf(candidate.specialization),
    // The final round's solver answers the producers and nothing after them.
    // Only the final round's: an earlier one stays as long as its index, as
    // it did when the structural censuses rebuilt it.
    produced: () => {
      const watchedValue = process.env['GEA_DEBUG_SOURCE_VALUE_AT']
      if (watchedValue !== undefined) {
        const labels = new Set(watchedValue.split('|'))
        for (const file of compiled.sourceFiles) {
          const inspect = (node: ts.Node): void => {
            if (
              ts.isCallExpression(node) ||
              ts.isNewExpression(node) ||
              ts.isPropertyAccessExpression(node) ||
              ts.isElementAccessExpression(node) ||
              ts.isIdentifier(node)
            ) {
              const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
              const expression = node.getText(file)
              const label = `${line}:${expression}`
              const switchOwner =
                ts.isSwitchStatement(node.parent) && node.parent.expression === node
                  ? ts.findAncestor(node, ts.isFunctionDeclaration)
                  : undefined
              const switchLabel = switchOwner?.name ? `${switchOwner.name.text}:${node.getText(file)}` : undefined
              const call = node.parent && ts.isCallExpression(node.parent) ? node.parent : undefined
              const argument = call?.arguments.indexOf(node) ?? -1
              const argumentLabel = call && argument >= 0 ? `${call.expression.getText(file)}:argument:${argument}` : undefined
              if (
                labels.has(label) ||
                labels.has(expression) ||
                (switchLabel !== undefined && labels.has(switchLabel)) ||
                (argumentLabel !== undefined && labels.has(argumentLabel))
              ) {
                const proof = intrinsicProtocols.capture(() => sourceValueSession.valuesOf(node))
                const values = proof.value?.map((value) =>
                  (value.flags & ts.NodeFlags.Synthesized) !== 0
                    ? ts.SyntaxKind[value.kind]
                    : value.getText().replace(/\s+/g, ' ').slice(0, 100)
                )
                process.stderr.write(`[SOURCE-VALUE] ${file.fileName}:${label} => ${values?.join(' | ') ?? 'open'}\n`)
                if (proof.value === null && process.env['GEA_DEBUG_SOURCE_VALUE_CAUSES']) {
                  const describe = ({
                    kind,
                    node,
                    key,
                    root
                  }: {
                    readonly kind: string
                    readonly node: ts.Node
                    readonly key?: string | undefined
                    readonly root?: ts.Node | null | undefined
                  }): string => {
                    const prefix = `${kind}${key === undefined ? '' : ` [${key}]`}`
                    const location = (value: ts.Node): string => {
                      if ((value.flags & ts.NodeFlags.Synthesized) !== 0) return ts.SyntaxKind[value.kind]
                      const source = value.getSourceFile()
                      const line = source.getLineAndCharacterOfPosition(value.getStart(source)).line + 1
                      return `:${line} ${value.getText(source).replace(/\s+/g, ' ').slice(0, 100)}`
                    }
                    const useRoot = root && (kind === 'root-use' || kind === 'use') ? ` from ${location(root)}` : ''
                    return `${prefix} ${location(node)}${useRoot}`
                  }
                  const admissionOnly = process.env['GEA_DEBUG_SOURCE_VALUE_CAUSES'] === 'admission'
                  for (const cause of sourceValueSession.explainValue(node, admissionOnly).slice(0, 12)) {
                    const reason = cause.kind === 'opaque' ? describe({ kind: cause.cause.reason, node: cause.cause.node }) : cause.kind
                    const origin = cause.kind === 'unseeded-cycle' ? ('unmet' in cause ? cause.unmet : cause.members) : [cause.root]
                    process.stderr.write(`[SOURCE-CAUSE] ${reason}: ${origin.slice(0, 4).map(describe).join(' | ')}\n`)
                  }
                }
              }
            }
            ts.forEachChild(node, inspect)
          }
          inspect(file)
        }
      }
      // An annotated void result can discard a real JavaScript return value.
      // Only closed source targets without a value return license this test.
      for (const diagnostic of compiled.diagnostics) {
        const { code, file, start } = diagnostic
        if ((code === 2722 || code === 18048) && file && start !== undefined && isJavaScriptFile(file.fileName)) {
          const call = ts.findAncestor(nodeAtPosition(file, start), ts.isCallExpression)
          const access = call?.expression
          if (call && !ts.isCallChain(call) && access && ts.isPropertyAccessExpression(access) && start < access.end) {
            const receiver = context.types.rawTypeAt(access.expression)
            const symbol = receiver.getSymbol()
            const id = symbol && context.identities.symbolDeclarationId(symbol, access.expression)
            const member = receiver.getProperty(access.name.text)?.valueDeclaration
            // A host-declared undefined member still participates in JS call
            // evaluation. Native lowering certifies the read and the throw.
            if (
              id &&
              context.hostProtocols.get(id)?.native === 'gea::embedded::ui::NodeHandle' &&
              member &&
              ts.isPropertySignature(member) &&
              member.getSourceFile().isDeclarationFile &&
              member.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword) &&
              member.type?.kind === ts.SyntaxKind.UndefinedKeyword
            ) {
              admittedJavaScriptDiagnostics.add(diagnostic)
              continue
            }
          }
        }
        const element = javaScriptUnindexedElement(diagnostic)
        if (element && receiptUnderIntrinsicObligations(() => computedCallableReadTypeOf(compiled.checker, valueFlow, element)) !== null) {
          admittedJavaScriptDiagnostics.add(diagnostic)
          continue
        }
        if (element && javaScriptSimplePropertyStore(element) && nativeDomExtensionPrefixOf(context, element) !== null) {
          admittedJavaScriptDiagnostics.add(diagnostic)
          continue
        }
        const property = javaScriptMissingProperty(diagnostic)
        if (property !== null && context.commonJsMemberAbsenceProvenAt?.(property.expression, property.name.text)) {
          admittedJavaScriptDiagnostics.add(diagnostic)
          continue
        }
        if (property !== null && ts.isCallExpression(property.parent) && property.parent.expression === property) {
          const proof = intrinsicProtocols.capture(() =>
            sourceValueSession.installsFactoryPrototypeMethod(property.expression, property.name.text)
          )
          if (process.env['GEA_DEBUG_GLOBAL_MUTATION'] && proof.value)
            for (const requirement of proof.requirements.filter((requirement) => !sealedRequirementHolds(requirement))) {
              const reason = explainIntrinsicProtocolFailure(
                intrinsicPropertyContext,
                requirement.intrinsic,
                requirement.location,
                requirement.prototypeKeys ?? 'all'
              )
              process.stderr.write(`[FACTORY-PROTOTYPE] ${property.getText()}: ${reason}\n`)
            }
          // This recognizes the checker-invisible installation only. Lowering
          // must read the live property and certify the resulting invocation.
          if (proof.value && proof.requirements.every(sealedRequirementHolds)) {
            admittedJavaScriptDiagnostics.add(diagnostic)
            continue
          }
        }
        if (property !== null && javaScriptSimplePropertyStore(property)) {
          if (nativeDomExtensionWriteOf(context, property)) {
            admittedJavaScriptDiagnostics.add(diagnostic)
            continue
          }
          const proof = intrinsicProtocols.capture(() => {
            if (javaScriptInferredPrototypeReceiverStore(property) || javaScriptFreshReceiverStore(property, compiled.checker, valueFlow))
              return true
            const receivers = sourceValueSession.valuesOf(property.expression)
            return !!receivers?.length && receivers.every(isSourceCallableObject)
          })
          // The JS checker does not always see properties installed on fresh
          // instances or function objects. The emitted store still owes the
          // native property-write certificate.
          if (proof.value && proof.requirements.every(sealedRequirementHolds)) admittedJavaScriptDiagnostics.add(diagnostic)
          continue
        }
        if (diagnostic.code === 1345) {
          const call = voidTruthinessCall(diagnostic, compiled.checker, valueFlow)
          if (call && voidCallReturnsUndefinedAt(call)) admittedJavaScriptDiagnostics.add(diagnostic)
          continue
        }
        const call = javaScriptArityDiagnosticCall(diagnostic, compiled.checker)
        if (call === null) continue
        const { value: targets, requirements } = intrinsicProtocols.capture(() => sourceValueSession.invocationTargetsOf(call))
        if (!targets?.length) continue
        const failedRequirements = requirements.filter((requirement) => !sealedRequirementHolds(requirement))
        if (process.env['GEA_DEBUG_GLOBAL_MUTATION'] && failedRequirements.length > 0)
          console.error(
            `[JS-CALL-DIAGNOSTIC] ${call.getText().replace(/\s+/g, ' ')}: ${failedRequirements
              .map((requirement) => `${requirement.intrinsic}:${intrinsicProtocolRequirementKind(requirement) ?? 'whole'}`)
              .join(', ')}`
          )
        if (failedRequirements.length !== 0) continue
        if (
          targets.every((target) => {
            const supplied = call.arguments.length
            const formals = runtimeParametersOf(target)
            if (formals.length !== supplied && settledArgumentsObjects.usesByOwner.has(target)) return false
            if (formals.length < supplied) return !formals.some((parameter) => parameter.dotDotDotToken !== undefined)
            return formals.slice(supplied).every((parameter) => {
              if (compiled.checker.isOptionalParameter(parameter)) return true
              if (!omissionIsUntypedJavaScript(parameter)) return false
              if (parameters.omissionWritesUndefinedAt?.(parameter)) return true
              const binding = parameters.typeAt(parameter)
              const arms = parameters.unionArmsAt(parameter) ?? (binding?.isUnion() ? binding.types : binding ? [binding] : [])
              return arms.some((arm) => (arm.flags & ts.TypeFlags.Undefined) !== 0)
            })
          })
        )
          admittedJavaScriptDiagnostics.add(diagnostic)
      }
      if (callableBodyCopies.size !== 0) {
        const candidates = new Set(sourceValueSession.observedCallableEntries())
        const unenteredAstBodies = new Set<ts.Node>()
        if (input.statedModuleSet) {
          // A class method with no call sites is not necessarily observed by
          // an invocation query. Ask the same complete-entry authority before
          // lowering its body, preserving the method object and its allocation.
          for (const [body, copies] of callableBodyCopies) {
            if (
              !ts.isMethodDeclaration(body) ||
              !ts.isClassDeclaration(body.parent) ||
              !ts.isIdentifier(body.name) ||
              (body.flags & ts.NodeFlags.JavaScriptFile) === 0
            )
              continue
            const callers = receiptUnderIntrinsicObligations(() => sourceValueSession.callerSitesOf(body))
            if (callers?.length === 0) {
              unenteredAstBodies.add(body)
              for (const id of copies) unenteredCallableBodies.add(id)
            }
          }
          // A function expression published solely as an unread property on a JS
          // object literal (e.g. a dormant hook dispatcher entry or unused class
          // updater method) has no callers when that property is never read outside
          // already-unentered bodies and is not a runtime host callback.
          if (!globalHostMutationTaint.has('*') && !globalHostMutationTaint.surfaceKeys.every) {
            const propAccessesByName = new Map<string, ts.PropertyAccessExpression[]>()
            const destructuredOrImportedPropNames = new Set<string>()
            const scanPropReads = (node: ts.Node): void => {
              if (reachable.memberIsPruned(node)) return
              if (ts.isImportSpecifier(node)) {
                destructuredOrImportedPropNames.add((node.propertyName ?? node.name).text)
              } else if (ts.isBindingElement(node) && node.parent && ts.isObjectBindingPattern(node.parent)) {
                const key = node.propertyName ?? node.name
                if (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) destructuredOrImportedPropNames.add(key.text)
              } else if (ts.isPropertyAccessExpression(node) && !ts.isPropertyAccessChain(node)) {
                const p = node.parent
                const isWriteLhs =
                  p !== undefined &&
                  ts.isBinaryExpression(p) &&
                  p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                  unwrapErasedExpression(p.left) === node
                if (!isWriteLhs) {
                  let list = propAccessesByName.get(node.name.text)
                  if (!list) propAccessesByName.set(node.name.text, (list = []))
                  list.push(node)
                }
              }
              ts.forEachChild(node, scanPropReads)
            }
            for (const file of compiled.sourceFiles) {
              if (!file.isDeclarationFile) for (const stmt of reachable.statementsOf(file)) scanPropReads(stmt)
            }
            const runtimeHostPropNames = new Set<string>()
            const scanRuntimeDecl = (node: ts.Node): void => {
              if (
                (ts.isMethodSignature(node) ||
                  ts.isPropertySignature(node) ||
                  ts.isMethodDeclaration(node) ||
                  ts.isPropertyDeclaration(node)) &&
                (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name))
              ) {
                runtimeHostPropNames.add(node.name.text)
              }
              ts.forEachChild(node, scanRuntimeDecl)
            }
            for (const file of compiled.sourceFiles) {
              if (file.isDeclarationFile && !file.fileName.includes('/node_modules/@types/')) scanRuntimeDecl(file)
            }
            let propFixedPoint = true
            while (propFixedPoint) {
              propFixedPoint = false
              for (const [body, copies] of callableBodyCopies) {
                if (unenteredAstBodies.has(body)) continue
                if (!ts.isFunctionExpression(body) || (body.flags & ts.NodeFlags.JavaScriptFile) === 0 || !body.parent) continue
                let propName: string | null = null
                if (
                  ts.isPropertyAssignment(body.parent) &&
                  body.parent.initializer === body &&
                  (ts.isIdentifier(body.parent.name) || ts.isStringLiteralLike(body.parent.name))
                ) {
                  propName = body.parent.name.text
                } else if (
                  ts.isBinaryExpression(body.parent) &&
                  body.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                  body.parent.right === body &&
                  ts.isPropertyAccessExpression(body.parent.left) &&
                  ts.isPropertyAccessExpression(body.parent.left.expression) &&
                  body.parent.left.expression.name.text === 'prototype'
                ) {
                  propName = body.parent.left.name.text
                }
                if (propName === null) continue
                if (
                  runtimeHostPropNames.has(propName) ||
                  destructuredOrImportedPropNames.has(propName) ||
                  globalHostMutationTaint.surfaceKeys.names.has(propName)
                )
                  continue
                const reads = propAccessesByName.get(propName) ?? []
                const allReadsUnentered = reads.every((read) => {
                  const owner = ts.findAncestor(read, ts.isFunctionLike)
                  return owner !== undefined && unenteredAstBodies.has(owner)
                })
                if (!allReadsUnentered) continue
                unenteredAstBodies.add(body)
                for (const id of copies) unenteredCallableBodies.add(id)
                propFixedPoint = true
              }
            }
          }
        }
        const sealedOrSwitchExcludes = (expression: ts.Expression): boolean => {
          if (sealedConditionExcludesExpression(expression)) return true
          if (ts.findAncestor(expression, ts.isCaseClause) !== undefined) {
            return receiptUnderIntrinsicObligations(() => sourceValueSession.switchExcludesExpression(expression)) === true
          }
          return false
        }
        const publicationsByOwner = new Map<ts.FunctionDeclaration, Set<ts.FunctionDeclaration>>()
        for (const body of callableBodyCopies.keys()) {
          if (!ts.isFunctionDeclaration(body)) continue
          for (const reference of valueFlow.referencesToDeclaration(body)) {
            if (!ts.isIdentifier(reference) || reference === body.name) continue
            if (sealedOrSwitchExcludes(reference)) candidates.add(body)
            const owner: ts.SignatureDeclaration | undefined = ts.findAncestor(reference, ts.isFunctionLike)
            if (!owner || !ts.isFunctionDeclaration(owner) || owner === body) continue
            let published = publicationsByOwner.get(owner)
            if (!published) publicationsByOwner.set(owner, (published = new Set()))
            published.add(body)
          }
        }
        for (const body of candidates) {
          const copies = callableBodyCopies.get(body)
          if (copies === undefined) continue
          const execution = receiptUnderIntrinsicObligations(() =>
            sourceValueSession.privateCallableExecutionOf(body, sealedOrSwitchExcludes)
          )
          if (execution === null) continue
          // A registration or callback argument in an unentered body cannot
          // publish its value. The nominated body still owns its other uses.
          if (ts.isFunctionDeclaration(body)) {
            for (const published of publicationsByOwner.get(body) ?? []) candidates.add(published)
          }
          unenteredAstBodies.add(body)
          for (const id of copies) {
            unenteredCallableBodies.add(id)
            if (execution === 'unallocated') unallocatedCallableBodies.add(id)
          }
        }
        callableBodyCopies.clear()
      }
      if (input.statedModuleSet && sealedControlTruth.size !== 0) {
        unobservedClasses = unobservedClassesAfterControlOf(
          compiled.checker,
          identities,
          valueFlow,
          compiled.sourceFiles,
          sealedConditionExcludesExpression
        )
      }
      retireSourceValueSession(roundFlows[roundFlows.length - 1]!)
    },
    gates: (operations) =>
      gatingEdges({
        intrinsicGuardPresent,
        files: compiled.sourceFiles,
        identities,
        operations,
        reachable,
        specializations,
        argumentsObjects: settledArgumentsObjects,
        unresolvableNames,
        namespacePaths
      })
  })

  timing.mark('normalization')
  timing.report()
  const fileIdentities = new Map([...identities.sourceFileNames].map(([identity, fileName]) => [fileName, identity]))
  // See `FrontendResult.locationOfNode`. Lazy, because a compilation that
  // reports nothing must not pay for a whole-program walk to name nodes
  // nobody asked about.
  //
  // Keyed by `positionKeyOfNode` -- file and ordinal, kind and monomorphization
  // suffix both dropped -- rather than by the raw NodeId text. A monomorphized
  // copy has no source text of its own (the position key already names the
  // root it was cut from, so no separate `withoutSpecialization` fallback
  // lookup is needed), and dropping kind is what lets `locationOfDeclaration`
  // resolve a DeclarationId -- which never carries one -- through this SAME
  // index instead of a second one built to answer the identical question in a
  // different identity currency.
  const { locationOfNode, textOfNode, locationOfDeclaration, nameOfDeclaration, namedLocationOfNode, namedLocationOfDeclaration } =
    createSourceLocator(
      compiled.sourceFiles.flatMap((file) => {
        if (file.isDeclarationFile) return []
        const identity = fileIdentities.get(file.fileName)
        return identity === undefined ? [] : [[identity, file] as const]
      }),
      compiled.luaExternalOrigins
    )

  retireSourceValueSession(roundFlows[roundFlows.length - 1]!)

  const bundleImports = input.luaBundle ? new Map<RegionId, RegionId[]>() : undefined
  const luaShebang = input.luaOperatorIssues && compiled.entryFiles[0] && ts.getShebang(compiled.entryFiles[0].text)
  let cyclicEsm = false
  const moduleId = (file: ts.SourceFile) => regionId(identities.nodeIdOf(file), 'module-body')
  return {
    dynamicFallbackTypes,
    dynamicWrittenTypes,
    dynamicFallbackCallables: prototypeFallback.callables,
    graph: normalized.graph,
    ...(input.exposeInstanceMembers
      ? { entryExports, entryNamespaces, ...(entryExportAssignment ? { entryExportAssignment } : {}), uninitializedExports, realmBindings }
      : {}),
    ...(input.luaTstlSyntax && syntaxDiagnostics ? { luaSyntaxDiagnostics: syntaxDiagnostics } : {}),
    ...(luaAmbientBindings.size ? { luaAmbientBindings } : {}),
    ...(luaAmbientMemberNames?.size ? { luaAmbientMemberNames } : {}),
    ...(extensionCheck ? { luaExtensionDiagnostics: extensionCheck.diagnostics } : {}),
    ...(varargBindings.size ? { luaModuleVarargs: { bindings: varargBindings, modules: varargModules } } : {}),
    ...(receiverCheck ? { luaReceiverDiagnostics: receiverCheck.diagnostics } : {}),
    ...(hasLuaCallFrame && luaReceiverFrames ? { luaReceiverFrames } : {}),
    ...(luaConstructors?.size ? { luaConstructors } : {}),
    ...(debugCells?.length ? { debugCells } : {}),
    ...(luaScriptBindings?.size ? { luaScriptBindings } : {}),
    ...(luaShebang ? { luaShebang } : {}),
    ...(luaEnumExports?.size ? { luaEnumExports } : {}),
    ...(debugInitializers?.size ? { debugInitializers } : {}),
    ...(debugHeritage?.size ? { debugHeritage } : {}),
    ...(luaCustomNames?.size ? { luaCustomNames } : {}),
    ...(luaStatements?.comments.size ? { luaStatements: { comments: luaStatements.comments, owners: luaStatements.owners } } : {}),
    ...(luaDocumentation?.size ? { luaDocumentation } : {}),
    unenteredCallableBodies,
    unallocatedCallableBodies,
    unobservedClasses,
    sourcePreparations: compiled.sourcePreparations,
    hostProtocols: hosts.protocols,
    wellKnownSymbols,
    externalBindings: hosts.externals,
    commonJsBindings: hosts.commonJsBindings,
    hostSingletonBindings: hosts.hostSingletonBindings,
    hostNamespaceBindings: hosts.hostNamespaceBindings,
    absentBindings: absentBindingIds(absent, identities),
    deadTypeofGuards,
    declaredIntegers,
    declaredFloats,
    nativeFunctionSignatures,
    locationOfNode,
    locationOfDeclaration,
    namedLocationOfNode,
    namedLocationOfDeclaration,
    textOfNode,
    nameOfDeclaration,
    externalBindingFiles: hosts.externalFiles,
    standardLibraryBindings: hosts.standardLibrary,
    // The module bodies the graph actually has, in evaluation order. A file the
    // reachability walk pruned whole, or one whose top level censused nothing,
    // has no region -- and a name in this list that no region answers would be
    // a call to a function nothing defines.
    // `fileEvaluates` is the reached-statement half of that: a file kept only
    // for a layout-only class has a region and, by design, no body.
    moduleOrder: moduleEvaluationOrder(
      {
        checker: compiled.checker,
        files: compiled.sourceFiles,
        entries: compiled.entryFiles,
        sideEffectScriptOf: reachabilityInput.sideEffectScriptOf!,
        verbatimModuleSyntax: compiled.program.getCompilerOptions().verbatimModuleSyntax === true
      },
      (file) => normalized.linkRegions.has(moduleId(file)),
      bundleImports
        ? (file, dependency) => {
            const id = moduleId(file)
            const imports = bundleImports.get(id)
            if (imports) imports.push(moduleId(dependency))
            else bundleImports.set(id, [moduleId(dependency)])
          }
        : undefined,
      input.commonJs || input.luaBundle || compiled.commonJsSourceFiles.length
        ? undefined
        : () => {
            cyclicEsm = true
          }
    )
      .filter((file) => fileEvaluates(reachable, file) || normalized.linkRegions.has(regionId(identities.nodeIdOf(file), 'module-body')))
      .map(moduleId)
      .filter((region) => normalized.graph.regions.has(region)),
    ...(cyclicEsm ? { cyclicEsm: true as const } : {}),
    ...(bundleImports ? { luaBundle: { imports: bundleImports, entries: compiled.entryFiles.map(moduleId) } } : {}),
    sourceFileNames: identities.sourceFileNames,
    typedArrayElements,
    promiseDeclaration,
    promiseLikeDeclaration,
    dateDeclaration,
    stringObjectDeclaration,
    errorDeclarations,
    functionDeclaration,
    classHeritage,
    classCopyHeritage,
    nativeCollectionOverrides,
    nativeErrorOverrides,
    constructorSlotSubclasses,
    uninstantiableClasses,
    interfaceImplementors,
    generatorDeclaration,
    asyncGeneratorDeclaration,
    mapIteratorDeclaration,
    setIteratorDeclaration,
    arrayIteratorDeclaration: arrayIteratorDeclarationEarly,
    keyedCollections,
    readOnlyKeyedCollections: readOnlyKeyedCollectionDeclarationsOf(compiled.checker, identities, compiled.sourceFiles),
    regexpDeclarations,
    standardBuffers,
    hostNamespaceRoots: hosts.namespaceRoots,
    disownedHostNamespaceRoots,
    checkerDiagnostics: ((): readonly DiagnosticEvidence[] => {
      const compiledFiles = new Set(compiled.sourceFiles)
      const syntactic = new Set<ts.Diagnostic>(compiled.program.getSyntacticDiagnostics())
      // TS reports the missing name of a non-default class declaration in
      // its semantic pass. It is still invalid grammar in the TSTL source,
      // even when an unused class is pruned from the runtime program.
      // The module-only spread rule is syntactic. An unused nested function
      // does not acquire access to its enclosing module's arguments.
      // A range reference outside its numeric loop has no native binding.
      if (input.luaModuleArguments || input.luaTstlSyntax || input.luaExtensions)
        for (const diagnostic of compiled.diagnostics)
          if (
            (input.luaTstlSyntax && diagnostic.code === 1211) ||
            (input.luaExtensions && diagnostic.code === invalidRangeSyntax) ||
            (input.luaModuleArguments && diagnostic.code === invalidModuleArgumentSyntax)
          )
            syntactic.add(diagnostic)
      return (
        compiled.diagnostics
          // Check the allowlist at runtime, too. A JS caller cannot use this
          // option to bypass type errors or malformed syntax.
          .filter(
            (d) =>
              (d.code !== 2869 && d.code !== 2871 && d.code !== 2872) ||
              !input.luaAllowedConstantDiagnostics?.includes(d.code) ||
              syntactic.has(d)
          )
          .filter((diagnostic) => !diagnosticIsInPrunedCode(diagnostic, reachable, compiledFiles, syntactic))
          .filter((diagnostic) => {
            const { file, start } = diagnostic
            return (
              !file ||
              !compiledFiles.has(file) ||
              start === undefined ||
              syntactic.has(diagnostic) ||
              reachabilityPremiseDiagnosticCodes.has(diagnostic.code) ||
              !deadTypeofGuards.isDeadNode(nodeAtPosition(file, start))
            )
          })
          .filter((diagnostic) => !foreignStrictnessDiagnostic(diagnostic))
          .filter((diagnostic) => !immediatelyGuardedNullRead(diagnostic, compiled.checker))
          .filter((diagnostic) => !legacyTypeofComparisonDiagnostic(diagnostic))
          .filter((diagnostic) => {
            // JavaScript uses a bare typeof probe for optional globals. The
            // reference already has a compiler proof that it will not throw.
            // A host-declared absence can also be read unguarded: the native
            // reference operation throws before any enclosing use can run.
            const { code, file, start } = diagnostic
            if (
              (code !== 2304 && code !== 2552 && code !== 2580 && code !== 2591) ||
              !file ||
              start === undefined ||
              !isJavaScriptFile(file.fileName) ||
              syntactic.has(diagnostic)
            )
              return true
            const name = nodeAtPosition(file, start)
            return (
              !ts.isIdentifier(name) ||
              !unresolvableNames.hasNoCell(name) ||
              (!isTypeofOperand(name) &&
                absent.typeAt(name) === null &&
                !unreachableOptionalGlobalRead(
                  name,
                  unresolvableNames.hasNoCell,
                  compiled.checker,
                  input.dynamicFallback ? null : globalHostMutationTaint
                ))
            )
          })
          .filter((diagnostic) => !implicitAnyTypedByCensus(diagnostic, parameters, compiled.checker))
          .filter((diagnostic) => !localUnionAdmitsDiagnostic(diagnostic, parameters, compiled.checker, valueFlow))
          .filter((diagnostic) => !inferredThrowingSlotReplacement(diagnostic, compiled.checker))
          .filter((diagnostic) => !admittedJavaScriptDiagnostics.has(diagnostic))
          .map(translateDiagnostic)
      )
    })(),
    intrinsicProtocolDiagnostics: [...hostNamespaceConflictDiagnostics, ...intrinsicProtocolDiagnostics],
    uninstalledFamilies: normalized.uninstalledFamilies,
    // `parameters` is the COMPOSED census: `composeReturnBindings`,
    // `withLocalBindings`, `withFieldBindings` and `withJsDocTypeNames` each
    // concatenate their own refusals onto their upstream's, so this one list
    // already carries five censuses. The old string prefixes (`return:`,
    // `local:`, `field:`) are gone -- a `CensusRefusal`'s key is namespaced by
    // its domain already, and a prefix applied by the WRAPPER was the layer
    // above naming a refusal the layer below had raised.
    // `collections` and `bags` are not in that chain and keep their own.
    censusAccounting: new Map([
      ['bindings', { bound: parameters.boundCount, refusals: censusRefusalCounts(parameters.refusals) }],
      ['collections', { bound: collections.boundCount, refusals: censusRefusalCounts(collections.refusals) }],
      ['bags', { bound: bags.boundCount, refusals: censusRefusalCounts(bags.refusals) }]
    ]),
    censusRefusals: [...parameters.refusals, ...collections.refusals, ...bags.refusals],
    cellFacts: cellFactsSummaryOf(cellFacts),
    structuralDisagreements: types.structuralDisagreements,
    structuralFormViolations: types.structuralFormViolations,
    classCopies: types.classCopies()
  }
}

export const runFrontend = (input: FrontendInput): FrontendResult => {
  const retainedCommonJsFiles = new Set<string>()
  // Start a diagnostic run on the same conservative input as a previous
  // CommonJS replay, while still validating every store that is pruned.
  const retainedCommonJsFile = process.env.GEA_RETAIN_COMMONJS_EXPORT_STORES_FOR
  if (retainedCommonJsFile) retainedCommonJsFiles.add(retainedCommonJsFile)
  // Reproduce a previous diagnostic run from its rejected proof set. This
  // only declines proofs. The frontend still checks every receipt it uses.
  const replayRejections = process.env.GEA_INTRINSIC_REPLAY_REJECTIONS
  const rejected = replayRejections ? new Set<string>(JSON.parse(replayRejections)) : null
  let acceptsIntrinsic: IntrinsicReplayAcceptance | undefined = rejected
    ? (requirement) => {
        const file = requirement.location.getSourceFile()
        const kind = intrinsicProtocolRequirementKind(requirement) ?? 'whole'
        const intrinsic = requirement.member === undefined ? requirement.intrinsic : `${requirement.intrinsic}.${requirement.member}`
        const key = `${file.fileName.split('/').pop()} ${intrinsic} ${kind}`
        return !rejected.has(key)
      }
    : undefined
  for (;;) {
    const result = runFrontendAttempt(input, retainedCommonJsFiles, acceptsIntrinsic)
    if (!('retry' in result)) return result
    if (result.retry === 'commonjs') {
      const priorSize = retainedCommonJsFiles.size
      for (const file of result.retainedFiles) retainedCommonJsFiles.add(file)
      if (retainedCommonJsFiles.size === priorSize)
        throw new Error('Frontend retried CommonJS export pruning without restoring a namespace')
    } else {
      // Re-run the CommonJS pruning proof with the revoked assumptions.
      // A failure of that proof will request its own replay with original stores.
      acceptsIntrinsic = result.accepts
    }
    // Only the retry instructions outlive the attempt. Its checker, solver
    // sessions and facts can be collected before the next attempt allocates.
  }
}
