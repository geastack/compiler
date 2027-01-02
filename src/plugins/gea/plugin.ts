import ts from '#typescript'
import { dirname, join } from 'node:path'
import type { DeclarationId, OperationId } from '../../identity/ids.js'
import type { PluginSourceFile, CompilerPlugin, HostOwnedDeclaration, PluginInstance, PluginOptions } from '../model.js'
import type { GeaElementFacts } from './contract.js'
import {
  createGeaProviderAuthority,
  derivesFromGeaComponent,
  derivesFromGeaReactiveBase,
  geaAfterRenderMemberName,
  geaCreatedMemberName,
  geaRenderBridgeMemberName,
  geaRenderMemberName
} from './contract.js'
import { createGeaComponentClassProducer, GeaReactiveFieldCensus, GeaReactiveFieldMap } from './component-classes.js'
import { geaHostConstructors } from './constructors.js'
import {
  geaCommonJsGlobals,
  geaCoreDeclarationFileName,
  geaElementFragment,
  geaElementTextLeafTags,
  geaHostConstants,
  geaHostFunctions,
  geaMemberTables,
  geaNativeFunctionDeclarations,
  geaHostNamespaceMethods,
  geaHostNamespaceProperties,
  geaHostNamespacePropertySetters,
  geaHostNamespaceRoots,
  geaHostNamespaceRootTypes,
  geaHostPreambles,
  geaNativeProtocols,
  geaNativeViews,
  geaHostSingletons,
  geaNativeGlobalValueCarrier,
  geaNativeGlobalValueExpression,
  geaHostInstanceTests,
  geaHasNativeGlobalValue,
  geaEmbeddedIncludeGuard,
  geaProtocolCarriers,
  geaNativeReferenceIdentities,
  geaNativeNonNullableCarriers,
  geaNativeIterableProviders
} from './host.js'
import { geaHostMemberVoidResults, geaHostMembers } from './members.js'
import { lowerGeaElement } from './lower.js'
import { createGeaSlotHook } from './slots.js'
import { lowerGeaElementRef } from './element-ref.js'
import { createGeaElementProducer } from './producer.js'
import { geaCppPrelude, microtasksNamespace } from './prelude.js'
import { lowerGeaRenderBridge } from './render-bridge.js'
import { geaComponentInlineTransform } from './component-inline.js'
import { geaReactiveSlotTransform } from './reactive-slots.js'
import { geaSourceEventRegistryDomain, nativeListenerDeliveryNames } from './dom-event-catalog.js'

const nativeEventScalarReads = (): string[] =>
  Object.entries(geaMemberTables()?.nativeMemberPropertyGetters ?? {})
    .filter(([, bindings]) =>
      bindings.some(
        (binding) =>
          binding.doesNotPublishReceiver === true &&
          binding.receiverTypes?.includes('gea::framework::events::PointerEvent') &&
          (binding.returnType === 'double' || binding.returnType === 'bool' || binding.returnType === 'std::string')
      )
    )
    .map(([name]) => name)

const nativeEventArrayReads = (): string[] =>
  Object.entries(geaMemberTables()?.nativeMemberPropertyGetters ?? {})
    .filter(([, bindings]) =>
      bindings.some(
        (binding) =>
          binding.doesNotPublishReceiver === true &&
          binding.receiverTypes?.includes('gea::framework::events::PointerEvent') &&
          binding.resultArrayElementDeclaration !== undefined
      )
    )
    .map(([name]) => name)

// A document-owned NodeHandle may denote any engine node or the empty handle.
const documentNodeScalarProperties = {
  nodeType: [0, 1, 3, 8, 11],
  nodeName: 'string',
  isConnected: 'boolean',
  contentEditable: 'string-or-undefined',
  textContent: 'string',
  data: 'string-or-undefined',
  nodeValue: 'string-or-null',
  value: 'string',
  ownerDocument: 'owning-singleton',
  tagName: 'string',
  namespaceURI: 'string-or-null'
} as const
const documentNodeLinks = {
  parentNode: 'sidecar-owner-or-null',
  firstChild: 'sidecar-owner-or-null',
  lastChild: 'sidecar-owner-or-null',
  previousSibling: 'sidecar-owner-or-null',
  nextSibling: 'sidecar-owner-or-null'
} as const
// These DOM members are absent initially. Programs may define the names
// in native nodes' ordinary expando storage, so observations need replay.
const documentNodeInitialPropertyPresence = new Map([
  ['animate', false],
  ['getAnimations', false],
  ['selectionStart', false],
  ['selectionEnd', false],
  ['getRootNode', false],
  ['dispatchEvent', false],
  ['contentWindow', false],
  ['window', false]
])
const selectionPropertyPresence = new Map([
  ['rangeCount', true],
  ['extend', false],
  ['addRange', false]
])
const documentNodeResults = [
  'body',
  'documentElement',
  'head',
  'activeElement',
  'createElement',
  'createElementNS',
  'createTextNode',
  'createComment',
  'createDocumentFragment',
  'getElementById',
  'querySelector'
] as const
const indexedDocumentQuery = { result: { indexedElement: 'querySelector' } } as const
const indexedDocumentTagCollection = {
  result: { indexedElement: 'querySelector', namedIndexFallback: true, elementLookups: { item: 'number', namedItem: 'string' } }
} as const

/**
 * gea, as a plugin.
 *
 * Everything this library adds to TypeScript lives behind this one object: what
 * an element whose tag names a value means, which member of a constructed
 * component produces its tree, and the runtime rows that make those claims
 * checkable. Nothing in `src/` outside this directory knows any of it.
 *
 * The facts map is the whole of the state, and it is per-compilation by
 * construction: `instantiate` creates it, the producer fills it while
 * normalizing one program, and the lowering reads it while lowering that same
 * program. A registry of long-lived instances would let a fact derived from one
 * program be read back while compiling another -- a defect that reproduces only
 * in whatever order the programs happened to be compiled in.
 *
 * `componentClasses` is the same shape of state for a different question:
 * which class *declarations*, not which JSX elements, are gea's own. Both are
 * filled while normalizing and read only while lowering, for the identical
 * reason -- see `component-classes.ts` and `render-bridge.ts`.
 */
export const geaPlugin: CompilerPlugin = {
  name: 'gea',
  instantiate: (options: PluginOptions): PluginInstance => {
    const rawDeclarationFileName = geaCoreDeclarationFileName(options)
    const sourceCoreDeclarationFileName = process.env.GEA_CORE_DIR ? geaCoreDeclarationFileName() : rawDeclarationFileName
    const deliveryNames = nativeListenerDeliveryNames(sourceCoreDeclarationFileName)
    const eventDeliveryNames = deliveryNames?.document
    const namespaceRootTypes = geaHostNamespaceRootTypes()
    const documentCarrier = geaNativeGlobalValueCarrier('document')
    const windowCarrier = geaNativeGlobalValueCarrier('window')
    const hasEventSnapshot = geaMemberTables()?.nativeMemberPropertyGetters?.event?.some(
      (binding) => binding.returnsAmbientEventSnapshot === true && binding.receiverTypes?.includes(windowCarrier ?? '')
    )
    const scrollPublication = {
      registration: 'addEventListener',
      name: 'scroll',
      argument: 0,
      target: 'target',
      currentTarget: 'currentTarget',
      ambientPayloads: [
        {
          owner: 'window',
          key: 'event',
          ...(hasEventSnapshot && deliveryNames
            ? { snapshot: { declarationName: 'Event', nameKey: 'type', names: deliveryNames.ambient } }
            : {})
        }
      ]
    }
    const nativeGlobalValues = new Map(
      ['document', 'window'].flatMap((name) => {
        const value = geaNativeGlobalValueExpression(name)
        return value === undefined ? [] : [[name, value] as const]
      })
    )
    const checkedElementCarrier = geaProtocolCarriers().get('Element')
    const nativeDeclarations = geaProtocolCarriers()
    const untypedDocumentBackings = Object.fromEntries(
      Object.entries(geaMemberTables()?.nativeDocumentMethods ?? {}).flatMap(([member, method]) => {
        const declarationName = method.untypedResultDeclaration
        return sourceCoreDeclarationFileName &&
          typeof declarationName === 'string' &&
          typeof method.returnType === 'string' &&
          nativeDeclarations.get(declarationName) === method.returnType
          ? [[member, { declarationName, declarationFileName: sourceCoreDeclarationFileName }]]
          : []
      })
    )
    const namespaceProperties = geaHostNamespaceProperties()
    const inertDocumentNodeReads = ['scrollLeft', 'scrollTop'].filter((key) =>
      geaMemberTables()?.nativeMemberPropertyGetters?.[key]?.some(
        (binding) => binding.doesNotPublishReceiver === true && binding.receiverTypes?.includes(checkedElementCarrier ?? '')
      )
    )
    const numericDocumentNodeReads = inertDocumentNodeReads.filter((key) =>
      geaMemberTables()?.nativeMemberPropertyGetters?.[key]?.some(
        (binding) => binding.returnType === 'double' && binding.receiverTypes?.includes(checkedElementCarrier ?? '')
      )
    )
    const descriptorPreservingDocumentNodeSetters = numericDocumentNodeReads.filter((key) =>
      geaMemberTables()?.nativeMemberPropertySetters?.[key]?.some(
        (binding) => binding.preservesOwnDescriptor === true && binding.receiverTypes?.includes(checkedElementCarrier ?? '')
      )
    )
    const disabledAccessor =
      !!checkedElementCarrier &&
      geaMemberTables()?.nativeMemberPropertyGetters?.disabled?.some(
        (row) => row.returnType === 'bool' && row.receiverTypes?.includes(checkedElementCarrier)
      ) &&
      geaMemberTables()?.nativeMemberPropertySetters?.disabled?.some(
        (row) => row.returnType === 'void' && row.receiverTypes?.includes(checkedElementCarrier)
      )
    const documentNodeScalarResults = {
      ...documentNodeScalarProperties,
      ...Object.fromEntries(numericDocumentNodeReads.map((key) => [key, 'number' as const]))
    }
    const documentNodeResultProperties = { ...documentNodeScalarResults, ...documentNodeLinks, style: 'ordinary-or-null' } as const
    const linkedDocumentNodeProperties = Object.fromEntries(Object.keys(documentNodeLinks).map((key) => [key, documentNodeScalarResults]))
    const iframeInterface = nativeDeclarations.get('GeaHTMLIFrameElementInterface')
    const hasNativeIFrameInstanceTest =
      iframeInterface !== undefined &&
      geaHostInstanceTests().has(iframeInterface) &&
      geaMemberTables()?.nativeMemberPropertyGetters?.HTMLIFrameElement?.some(
        (binding) => binding.returnType === iframeInterface && binding.receiverTypes?.includes(windowCarrier ?? '')
      )
    const namespaceMethods = geaHostNamespaceMethods()
    const windowNoncallableObjectMethods = Object.fromEntries(
      ['addEventListener', 'removeEventListener'].flatMap((key) => {
        const binding = namespaceMethods.get(`window.${key}`)
        return binding?.kind === 'path' && binding.text === `gea::host::window.${key}`
          ? [[key, { argument: 1, arity: 3, stringArguments: [0] }]]
          : []
      })
    )
    const windowDeclaration: HostOwnedDeclaration | undefined =
      sourceCoreDeclarationFileName && geaHasNativeGlobalValue('window')
        ? {
            declarationName: 'window',
            declarationFileName: sourceCoreDeclarationFileName,
            ...(['innerWidth', 'innerHeight'].every((key) => namespaceProperties.get('window.' + key) === 'gea::host::window.' + key + '()')
              ? { ambientNumericPaths: ['innerWidth', 'innerHeight'] }
              : {}),
            // WindowFacade has a fixed host surface and no property sidecar.
            initiallyClosedPropertySurface: true,
            nativeCarrierHasSingletonIdentity: true,
            nativeSingletonHasNoSidecar: true,
            ...(hasNativeIFrameInstanceTest ? { singletonInertInstanceTests: ['HTMLIFrameElement'] } : {}),
            singletonPropertyAliases: { window: 'window', document: 'document' },
            // These overloads check listener callability before reading the options.
            // Adding throws on the rejected branch, while removal does nothing.
            singletonNoncallableObjectEffectFreeMethods: windowNoncallableObjectMethods,
            singletonResultMethods: { getSelection: { result: 'independent' } },
            resultsInitiallyClosedPropertySurface: ['getSelection'],
            resultPropertyPresence: { getSelection: selectionPropertyPresence },
            resultProperties: { getSelection: { anchorNode: 'ordinary-or-null', focusNode: 'ordinary-or-null', rangeCount: [0, 1] } },
            ...(rawDeclarationFileName && rawDeclarationFileName !== sourceCoreDeclarationFileName
              ? { compatibleDeclarations: [{ declarationName: 'window', declarationFileName: rawDeclarationFileName }] }
              : {})
          }
        : undefined
    const hostEffectNames = ['console', 'DOMRect', 'getComputedStyle', 'setTimeout', 'clearTimeout', 'setInterval', 'queueMicrotask']
    if (namespaceProperties.has('Node.DOCUMENT_POSITION_DISCONNECTED')) hostEffectNames.push('Node')
    const facts = new Map<OperationId, GeaElementFacts>()
    const componentClasses = new Set<DeclarationId>()
    const reactiveFields = new GeaReactiveFieldCensus()
    return {
      producers: (context) => {
        const rawAuthority = createGeaProviderAuthority(context, rawDeclarationFileName)
        return [
          createGeaElementProducer(context, facts, rawAuthority),
          createGeaComponentClassProducer(context, componentClasses, reactiveFields, rawAuthority)
        ]
      },
      // Two rewrites, in this order, and the order is the point.
      //
      // A component invocation whose props only ever write PROPERTIES becomes
      // the element it builds (`component-inline.ts`), so what follows sees an
      // intrinsic element and binds each attribute at its own granularity
      // rather than making the whole subtree re-runnable. An invocation it
      // cannot prove that of is left exactly as written, and the second rewrite
      // claims it whole as before.
      //
      // Then a JSX slot whose value is COMPUTED gets an immediately-invoked
      // arrow around it, before the checker, so the expression exists as a
      // thunk this compiler can re-run. See `reactive-slots.ts`.
      transformSource: (input) => {
        const inlined = geaComponentInlineTransform(input)
        const source = inlined === null ? input : { fileName: input.fileName, text: inlined }
        const pixels = geaMemberTables()?.canvasContextMethods?.__storeOpaque ? fuseCanvasPixels(source) : null
        return geaReactiveSlotTransform(pixels === null ? source : { fileName: input.fileName, text: pixels }) ?? pixels ?? inlined
      },
      lower: (ctx, block, operation) =>
        lowerGeaElement(ctx, block, operation, facts) || lowerGeaRenderBridge(ctx, block, operation, componentClasses),
      // `ref` is the one attribute of an intrinsic element whose meaning runs
      // the other way -- it names where the node goes. See `element-ref.ts`.
      lowerElementProp: lowerGeaElementRef,
      slotOf: createGeaSlotHook(facts),
      capabilities: {
        nativeFunctionDeclarations: geaNativeFunctionDeclarations(options),
        commonJsGlobals: geaCommonJsGlobals(),
        // `element:value` is this plugin's recipe, and it is claimed here
        // because this plugin is what implements it: the lowering above turns
        // such an element into a record allocation plus a call, or into a
        // construction plus a call of the render member. Both are built from
        // primitives the backend already claims -- nothing new is emitted, so
        // nothing new is asserted about the backend.
        // `element:fragment` joins it whenever the package still ships the
        // document's own fragment row -- see `geaElementFragment`. Claimed
        // from the same statement that renders it, so a package that drops
        // the row drops the claim in the same step.
        runtimeHelpers: new Set<string>(geaElementFragment() === null ? ['element:value'] : ['element:value', 'element:fragment']),
        propertyRecipes: new Set<string>(),
        // The host object model gea installs -- the document, the element tree,
        // JSX. None of it is TypeScript, so none of it is the backend's to
        // know; `host.ts` states each protocol together with the spelling that
        // renders it.
        nativeProtocols: geaNativeProtocols,
        // The host types themselves, from the package that implements them,
        // plus the one carrier that is derived rather than stated:
        // `jsx-element@1` has no TypeScript declaration behind it (JSX is a
        // language form whose meaning the host decides, not a type a host
        // declares), so its row is read off the package's own `Element`
        // spelling -- see `geaProtocolCarriers`.
        nativeTypes: geaProtocolCarriers(),
        nativeReferenceIdentities: geaNativeReferenceIdentities(),
        nativeNonNullableCarriers: geaNativeNonNullableCarriers(),
        nativeIterableProviders: geaNativeIterableProviders(),
        // gea's own host types are, like Apple's, ambient declarations with
        // no OTHER, structurally-unrelated ambient name standing in for them
        // -- see `plugins/model.ts`'s `ambientTypeRealizations` and
        // `webgl/plugin.ts` for the host this closes a gap for.
        ambientTypeRealizations: new Map(),
        hostMembers: geaHostMembers(),
        nativeSingletonFieldReaders: new Set(documentCarrier === 'gea::host::DocumentFacade' ? [documentCarrier] : []),
        ...(windowCarrier &&
          sourceCoreDeclarationFileName && {
            hostMethodBindings: new Map(
              [sourceCoreDeclarationFileName, rawDeclarationFileName].flatMap((file) =>
                file ? [[file, new Map([['GeaWindow.getSelection', { protocol: windowCarrier, member: 'getSelection' }]])] as const] : []
              )
            )
          }),
        hostMemberVoidResults: geaHostMemberVoidResults(),
        hostStringIndexStores: new Map([['gea::embedded::ui::Style', '({receiver}).setNamedProperty({arg0}, {value})']]),
        hostStringPropertyPresence: new Map([['gea::embedded::ui::Style', '({receiver}).hasNamedProperty({arg0})']]),
        hostNamedPropertyPresence: new Map([
          [
            'gea::embedded::ui::NodeHandle',
            new Map([
              ['nodeType', 'gea::host::element::hasKnownNativeProperty({receiver})'],
              ['selectionStart', 'gea::host::element::hasOwnNativeProperty({receiver}, {arg0})']
            ])
          ]
        ]),
        hostPropertyPresence: new Map([
          [
            'gea::host::WindowFacade',
            new Map([
              ['AnimationEvent', false],
              ['CompositionEvent', false],
              ['ErrorEvent', false],
              ['TextEvent', false],
              ['TransitionEvent', false],
              ['attachEvent', false],
              ['detachEvent', false],
              ['navigation', false]
            ])
          ],
          ['gea::host::SelectionFacade', selectionPropertyPresence],
          [
            'gea::host::DocumentFacade',
            new Map([
              ['body', true],
              ['oninput', true],
              ['documentMode', false],
              ['createRange', false],
              ['startViewTransition', false]
            ])
          ]
        ]),
        // gea's document/element tree is reached, never constructed -- a
        // program gets its nodes from the runtime rather than by `new`-ing one.
        // But a handful of gea's OTHER host classes really are built with
        // `new` (`WebSocket`, `RTCPeerConnection`, `MediaStream`,
        // `MediaRecorder`, `AudioContext`, `Audio`), each backed by a real
        // `gea::host` C++ class -- see `geaHostConstructors` (constructors.ts)
        // for the package data this reads and why the tree/class split is not
        // a contradiction.
        hostConstructors: geaHostConstructors(),
        // The host's free functions and the globals that are paths rather than
        // values, from the same package statement as the types above.
        // `requestAnimationFrame` is a function the engine exports;
        // `deviceInfo`, `Display` and `navigator` are namespaces. Neither is
        // an object, and reading either as one is what produced eight
        // `extern` declarations nothing in the engine defines.
        hostFunctions: geaHostFunctions(),
        // The exact declaration map also authenticates calls through source
        // aliases. The unqualified mapping remains available to the emitter.
        hostFunctionsByDeclaration: new Map(
          [sourceCoreDeclarationFileName, rawDeclarationFileName]
            .filter((file): file is string => typeof file === 'string')
            .map((file) => [file, geaHostFunctions()] as const)
        ),
        // The one global this host holds an instance of and reaches by name;
        // derived from the package's own receiverless document table.
        hostSingletons: geaHostSingletons(),
        // Same one-declaration-file reasoning as `hostFunctionsByDeclaration`
        // above: this host's ambient globals are declared once, in one place,
        // so there is no second file for a singleton name to disagree with.
        hostSingletonsByDeclaration: new Map(),
        hostSingletonDeclarations:
          sourceCoreDeclarationFileName && documentCarrier
            ? new Map<string, HostOwnedDeclaration>([
                [
                  'document',
                  {
                    declarationName: 'document',
                    declarationFileName: sourceCoreDeclarationFileName,
                    nativePropertyCarrier: documentCarrier,
                    nativeCarrierHasSingletonIdentity: true,
                    // The native app entry clears Document's property storage before running source code.
                    initiallyClosedPropertySurface: true,
                    sourceOwnsPropertySidecar: true,
                    ...(geaHasNativeGlobalValue('window') ? { singletonPropertyAliases: { defaultView: 'window' } } : {}),
                    // These operations return NodeHandles, which are separate from the DocumentFacade.
                    resultsExcludeOwner: ['body', 'documentElement', 'head', 'activeElement', 'getElementById', 'querySelector'],
                    // Each native node identity starts with empty property storage.
                    resultsInitiallyClosedPropertySurface: documentNodeResults,
                    resultPropertyPresence: Object.fromEntries(
                      documentNodeResults.map((name) => [name, documentNodeInitialPropertyPresence])
                    ),
                    untypedResultBackingDeclarations: untypedDocumentBackings,
                    ...(checkedElementCarrier
                      ? {
                          resultReflectedStringProperties: {
                            type: {
                              discriminator: 'nodeName',
                              tags: ['INPUT'],
                              caseNormalizedTags: ['input'],
                              possibleOrigins: ['activeElement', 'createElement', 'createElementNS', 'getElementById', 'querySelector'],
                              getterDoesNotPublishReceiver: true,
                              native: checkedElementCarrier,
                              attribute: 'type',
                              emit: 'std::string(({receiver}).domInputType())',
                              totalOrigins: [],
                              optionalEmit:
                                '([&]() -> gea::Optional<std::string> { auto type = ({receiver}).domInputType(); ' +
                                'return type.empty() ? gea::Optional<std::string>{} : gea::Optional<std::string>(std::move(type)); }())'
                            },
                            rel: {
                              discriminator: 'nodeName',
                              tags: ['LINK', 'A', 'AREA', 'FORM'],
                              native: checkedElementCarrier,
                              attribute: 'rel',
                              emit: 'std::string(({receiver}).getAttribute({arg0}))',
                              totalOrigins: ['createElement'],
                              optionalEmit:
                                '([&]() -> gea::Optional<std::string> { const auto& node = ({receiver}); const auto* uri = node.namespaceURI(); ' +
                                'return uri && *uri == "http://www.w3.org/1999/xhtml" ? gea::Optional<std::string>(std::string(node.getAttribute({arg0}))) : gea::Optional<std::string>{}; }())'
                            }
                          }
                        }
                      : {}),
                    linkedResultProperties: linkedDocumentNodeProperties,
                    ...(inertDocumentNodeReads.length ? { resultInertPropertyReads: inertDocumentNodeReads } : {}),
                    ...(descriptorPreservingDocumentNodeSetters.length
                      ? { resultDescriptorPreservingSetters: descriptorPreservingDocumentNodeSetters }
                      : {}),
                    ...(disabledAccessor ? { resultBooleanAccessors: { createElement: ['disabled'] } } : {}),
                    resultScalarSetters: ['nodeValue', 'textContent', 'value', ...(disabledAccessor ? ['disabled'] : [])],
                    ...(eventDeliveryNames?.includes(scrollPublication.name)
                      ? {
                          resultEventPublications: { scrollLeft: scrollPublication, scrollTop: scrollPublication },
                          sourceEventRegistryDomain: geaSourceEventRegistryDomain
                        }
                      : {}),
                    resultStringCoercionSetters: ['nodeValue', 'textContent'],
                    // appendChild changes the native links above. Input
                    // retirement can dispatch on the old subtree before the
                    // new parent is linked, without passing that parent to source.
                    // Focus changes use the PointerEvent dispatcher, including
                    // its modeled native event target.
                    resultVoidMethods: ['setAttribute', 'removeAttribute', 'addEventListener', 'removeEventListener', 'blur'],
                    resultMethods: {
                      // These methods consume native NodeHandles. They do
                      // not run source object coercion before linking or detaching.
                      appendChild: { result: 'void', linkedArguments: [0], ordinaryArgumentsNeverPublish: [0] },
                      insertBefore: {
                        result: { argument: 0, mayReturnNull: true },
                        linkedArguments: [0, 1],
                        ordinaryArgumentsNeverPublish: [0, 1]
                      },
                      removeChild: { result: { argument: 0 }, linkedArguments: [0], ordinaryArgumentsNeverPublish: [0] },
                      focus: { result: 'void', ignoredArguments: [0] },
                      addEventListener: { result: 'void' },
                      removeEventListener: { result: 'void', linkedArguments: [1], ordinaryArgumentsNeverPublish: [1] },
                      getAttribute: { result: 'independent' },
                      hasAttribute: { result: 'independent' },
                      querySelector: { result: { nullableElement: 'querySelector' } },
                      querySelectorAll: indexedDocumentQuery,
                      getBoundingClientRect: { result: 'independent' },
                      compareDocumentPosition: { result: 'independent', linkedArguments: [0], ordinaryArgumentsNeverPublish: [0] }
                    },
                    singletonVoidMethods: ['addEventListener'],
                    singletonResultMethods: {
                      querySelectorAll: indexedDocumentQuery,
                      getElementsByTagName: indexedDocumentTagCollection
                    },
                    deferredCallbacks: {
                      // PointerEvent carries the fixed layouts exposed by the event map.
                      addEventListener: {
                        parameter: 1,
                        arity: 1,
                        argumentTypes: { 0: 'Event' },
                        // The native callback payload has no browser event
                        // constructor entry. Own writes still need a separate
                        // source receipt before an absent Get can be used.
                        unavailableArgumentConstructors: [0],
                        argumentVoidMethods: { 0: ['preventDefault', 'stopPropagation'] },
                        argumentScalarPropertyReads: { 0: nativeEventScalarReads() },
                        argumentArrayPropertyReads: { 0: nativeEventArrayReads() },
                        ...(eventDeliveryNames ? { registrationNameDelivery: { argument: 0, names: eventDeliveryNames } } : {}),
                        closedArgumentPropertyMaps: { 0: 'GeaEventMap' },
                        argumentObjectProperties: {
                          0: {
                            target: { resultShape: 'querySelector', nullable: true },
                            currentTarget: { resultShape: 'querySelector', nullable: true }
                          }
                        }
                      }
                    },
                    resultInertPropertyMembership: { createElement: ['style'] },
                    resultProperties: {
                      body: documentNodeResultProperties,
                      documentElement: documentNodeResultProperties,
                      head: documentNodeResultProperties,
                      activeElement: documentNodeResultProperties,
                      // The engine projects an element tagged '#comment' as a comment.
                      createElement: {
                        ...documentNodeResultProperties,
                        ...(disabledAccessor ? { disabled: 'boolean' as const } : {}),
                        nodeType: [0, 1, 8],
                        // Only createElementNS installs an explicit namespace.
                        namespaceURI: { stringValues: ['http://www.w3.org/1999/xhtml', null] }
                      },
                      createElementNS: { ...documentNodeResultProperties, nodeType: [0, 1] },
                      createTextNode: { ...documentNodeResultProperties, nodeType: [0, 3] },
                      createComment: { ...documentNodeResultProperties, nodeType: [0, 8] },
                      createDocumentFragment: { ...documentNodeResultProperties, nodeType: [0, 11] },
                      getElementById: documentNodeResultProperties,
                      querySelector: documentNodeResultProperties
                    },
                    ...(rawDeclarationFileName && rawDeclarationFileName !== sourceCoreDeclarationFileName
                      ? { compatibleDeclarations: [{ declarationName: 'document', declarationFileName: rawDeclarationFileName }] }
                      : {})
                  }
                ],
                ...(windowDeclaration ? [['window', windowDeclaration] as const] : [])
              ])
            : new Map(),
        // These globals have no value binding on the native host. A companion
        // plugin can supply one, such as process on a Node-compatible target.
        absentGlobals: new Set([
          'AbortController',
          'AbortSignal',
          'FormData',
          'HTMLElement',
          'reportError',
          'setImmediate',
          'process',
          '__REACT_DEVTOOLS_GLOBAL_HOOK__'
        ]),
        hostNamespaces: {
          roots: geaHostNamespaceRoots(),
          typeofs: new Map(),
          methods: namespaceMethods,
          properties: namespaceProperties,
          propertySetters: geaHostNamespacePropertySetters()
        },
        // Same reasoning again: one declaration file, so no namespace root
        // name this host claims can disagree with itself.
        hostNamespaceRootsByDeclaration: new Map(),
        // The type behind each of those roots, from the package's own
        // `hostGlobalObjectTypes` table -- see
        // `PluginCapabilities.hostNamespaceRootTypes`.
        hostNamespaceRootTypes: namespaceRootTypes,
        hostInstanceTests: geaHostInstanceTests(),
        hostEffectDeclarations: sourceCoreDeclarationFileName
          ? [
              ...hostEffectNames.map((declarationName) => ({
                declarationName,
                declarationFileName: sourceCoreDeclarationFileName,
                ...(declarationName === 'getComputedStyle' && checkedElementCarrier
                  ? {
                      checkedNativeArgumentCarriers: new Map([[0, checkedElementCarrier]]),
                      ...(checkedElementCarrier === 'gea::embedded::ui::NodeHandle'
                        ? { dynamicArgumentValidators: new Map([[0, 'gea::runtime::host::requireElementArgument']]) }
                        : {})
                    }
                  : {}),
                ...(declarationName === 'setTimeout' || declarationName === 'setInterval' || declarationName === 'queueMicrotask'
                  ? { deferredCallbacks: { [declarationName]: { parameter: 0, arity: 0 } } }
                  : {}),
                // DOMRect owns coordinate storage independently of the DOM node store.
                ...(declarationName === 'DOMRect'
                  ? {
                      constructionResultExcludesHostSidecars: true as const,
                      constructionResultInitiallyClosedPropertySurface: true as const
                    }
                  : {}),
                ...(rawDeclarationFileName && rawDeclarationFileName !== sourceCoreDeclarationFileName
                  ? { compatibleDeclarations: [{ declarationName, declarationFileName: rawDeclarationFileName }] }
                  : {})
              })),
              {
                declarationName: 'MessageChannel',
                declarationFileName: join(dirname(sourceCoreDeclarationFileName), 'workers.d.ts'),
                constructionCreatesDeferredChannel: {
                  endpoints: ['port1', 'port2'],
                  callbackProperty: 'onmessage',
                  sendMethod: 'postMessage'
                }
              }
            ]
          : [],
        hostNamespaceRootDeclarations: sourceCoreDeclarationFileName
          ? ['window', 'performance']
              .filter((name) => namespaceRootTypes.has(name))
              .map((declarationName) =>
                declarationName === 'window' && windowDeclaration
                  ? windowDeclaration
                  : {
                      declarationName,
                      declarationFileName: sourceCoreDeclarationFileName,
                      ...(declarationName === 'performance'
                        ? {
                            initiallyClosedPropertySurface: true as const,
                            singletonResultMethods: { now: { result: 'independent' as const } }
                          }
                        : {}),
                      ...(rawDeclarationFileName && rawDeclarationFileName !== sourceCoreDeclarationFileName
                        ? { compatibleDeclarations: [{ declarationName, declarationFileName: rawDeclarationFileName }] }
                        : {})
                    }
              )
          : [],
        // What a unit must declare before it may name one of those spellings.
        hostPreambles: geaHostPreambles(),
        // gea's host types are one runtime type wearing thirteen declared
        // names (`NodeHandle`), not a hierarchy, so there is no derivation to
        // state and every handle is exactly as related to every other as the
        // shared carrier already makes it.
        nativeBases: new Map(),
        nativeViews: geaNativeViews(),
        // gea's carriers are declared by `gea_runtime.h`, which every emitted
        // unit already includes, so this library adds no header of its own.
        nativeIncludes: new Map(),
        // The host's own constants: `audioContext` is a global the engine
        // defines and the program only ever reads.
        nativeConstants: geaHostConstants(),
        // These declarations have copyable provider facade values. An alias
        // or conditional can carry them just like a native member result.
        hostConstantsByDeclaration: new Map(
          nativeGlobalValues.size
            ? [sourceCoreDeclarationFileName, rawDeclarationFileName]
                .filter((file): file is string => typeof file === 'string')
                .map((file) => [file, nativeGlobalValues] as const)
            : []
        ),
        // What the gea engine requires back from a compiled program.
        //
        // `core/packages/core/gea_app_entry.cpp` declares both and defines
        // neither: `Application::frame` calls `generated::drainMicrotasks()`
        // once per frame and `Application::init` calls
        // `gea_cpp_clear_microtasks()` when an app starts. The queue they act
        // on belongs to the program, not the engine, which is why the engine
        // asks rather than implements -- and why a unit that omits them
        // compiles cleanly and then fails at `ld`.
        //
        // The queue is the REACTIVE one. Promises settle synchronously here
        // (`gea::Promise` defers nothing), but the coalescing applies do defer:
        // a list or component rebuild is scheduled once per turn and has to
        // land after the callback that wrote and before layout reads the tree.
        // `Application::frame` calls `drainMicrotasks()` at exactly that point,
        // so that is where the queue drains -- see `detail::microtaskQueue` in
        // `gea_runtime.h`, and the frame-late rows an earlier zero-delay timer
        // produced. `gea_cpp_clear_microtasks()` drops the same queue when an
        // app starts, so a resident switch cannot rebuild the outgoing app's
        // list against the incoming app's tree.
        // What `<>...</>` is on this host, from the package's own document
        // table -- see `PluginCapabilities.elementFragment`.
        elementFragment: geaElementFragment(),
        // The tag list is the package's (`isTextNodeTag`); whether an element's
        // contents are one text run is the compiler's -- see `elementTextTags`.
        elementTextTags: geaElementTextLeafTags(),
        // The members this host's own lowering calls without the program
        // naming them, so `reachability.ts` never drops one: the render bridge
        // rebuilds `instance.render(root, depth)` as a call to the class's own
        // `template` (`render-bridge.ts`), and attaches the mounted tree by
        // calling `onAfterRender` when the class declares it, after calling
        // `created` ahead of the first template call. `render` itself
        // is spelled by every app that mounts a component, but a component
        // whose `render` is reached only through the framework's own mount
        // path is not, so it is stated rather than assumed.
        reachedMemberKeys: new Set([geaRenderMemberName, geaRenderBridgeMemberName, geaAfterRenderMemberName, geaCreatedMemberName]),
        // Filled by the producer above while this program is normalized, and
        // read by the target after it -- the same shared-by-reference state as
        // `facts` and `componentClasses`, and per-compilation for the same
        // reason. See `PluginCapabilities.reactiveClassFields`.
        // Any component may hold a cell now (`GeaReactiveFieldCensus`), so a read off one may be invalidated.
        reactiveReceiver: (context, type) => {
          const authority = createGeaProviderAuthority(context, rawDeclarationFileName)
          return derivesFromGeaReactiveBase(context.checker, type, authority) || derivesFromGeaComponent(context.checker, type, authority)
        },
        reactiveClassFields: new GeaReactiveFieldMap(reactiveFields),
        mutationGatedReactiveClassFields: new GeaReactiveFieldMap(reactiveFields, 'gated'),
        // The engine's own reactive cell, named here rather than derived: it
        // is gea's runtime type, so this package is the only thing that knows
        // its name.
        nativeReactiveCell: 'gea::embedded::ui::Signal',
        // ...and the only thing that knows where it is DECLARED. This used to
        // be empty, on the claim that `gea_runtime.h` already carries the cell.
        // It does not: that header forward-declares `gea::embedded::ui::Signal`
        // and says so at the declaration, because `ui/signal.h` is on the
        // include path for an engine build only. A JSX program includes the
        // engine for its own reasons and so never noticed; an ordinary program
        // with a reactive field failed at the field declaration with "implicit
        // instantiation of undefined template", which then cascaded into every
        // conversion touching the class and read as an unrelated inheritance
        // defect.
        //
        // The same guarded block the package states ahead of each of its 331
        // host spellings, taken from `geaHostPreambles` rather than restated,
        // so this compilation has one spelling of the engine include and a unit
        // that carries both gets it once.
        nativeReactiveCellPreamble: geaEmbeddedIncludeGuard(),
        // gea's runtime reaches a unit as `gea_runtime.h`, which the support
        // header states unconditionally for every build because every emitted
        // unit is compiled against it -- it is the CLI's own line, not this
        // plugin's contribution, so there is nothing to add here.
        generatedSupportIncludes: [],
        // The builtin adapter's only source listener installers are its
        // indexed DOM member bindings and the element emitter. The engine's
        // own bootstrap listeners do not call compiled handler closures.
        sourceEventRegistry: { domain: geaSourceEventRegistryDomain, role: 'owner' },
        runtimeDefinitions: [
          // The namespace is the BUILD's to state, not this file's. A resident
          // build links several apps into one binary and gives each its own
          // `gea::framework::app::generated::gea_resident_<id>`, which the
          // generated entry shim forward-declares by exactly that name
          // (`targets/web/generate-resident-entry.mjs`); the pipeline passes it
          // as `gea.microtasks-namespace`, derived from the entry symbol.
          // Hardcoding the unsuffixed namespace defined a symbol no shim ever
          // declares AND defined it four times over -- one undefined reference
          // and one duplicate-symbol error from the same line.
          // Guarded on the same condition that decides whether the queue
          // EXISTS. `gea::jsx::detail`'s coalescing half lives inside
          // `#ifdef GEA_HOST_DECLARED` in `gea_runtime.h` -- it is reached only
          // through `reactiveListApply`/`reactiveNodeApply`, which name the
          // engine's `Signal` in their own signatures and so cannot be declared
          // in a unit that links no engine. A program that names no host
          // spelling emits no host preamble, hence no guard, hence no queue;
          // it still drains Promise jobs, though: `await` suspends and resumes
          // from a job, so a frame that queued one must run it or the async
          // body it belongs to never continues.
          {
            text: `namespace ${microtasksNamespace(options)} {\nvoid drainMicrotasks() {\n#ifdef GEA_HOST_DECLARED\n  ::gea::jsx::detail::drainMicrotasks();\n#else\n  ::gea::detail::drainPromiseJobs();\n#endif\n}\n}`,
            requires: null
          },
          // Weak, and at global scope, for the reason
          // `core/packages/core/test/test_gea_resident_app_switch_main.cpp`
          // states beside its own declaration: every resident's unit defines
          // this, the engine calls it by the unsuffixed name, and the linker
          // has to collapse the definitions rather than reject them. v1 emits
          // it with the same attribute.
          {
            text: 'void __attribute__((weak)) gea_cpp_clear_microtasks() {\n#ifdef GEA_HOST_DECLARED\n  ::gea::jsx::detail::clearMicrotasks();\n#endif\n}',
            requires: null
          },
          // The engine's other pair of program-side entry points, declared the
          // same way and for the same reason: `core/packages/core/gea_app_entry.cpp`
          // wraps `Application::init` and `Application::frame` in a
          // `FrameCycleCollectionDeferral`, whose whole job is to keep the
          // collector off the stack while a host callback still owns transient
          // references. The queue is the PROGRAM's, so the engine asks and the
          // generated unit answers.
          //
          // `_end` collects rather than only decrementing: the deferral exists
          // to move the safepoint to where the host stack has unwound, and a
          // decrement alone leaves the drained candidates until the next
          // allocation happens to cross the threshold -- one frame of garbage
          // retained per frame. `bad_alloc` is swallowed because the collector
          // runs at scope exit of a host callback that has already returned;
          // propagating there unwinds through the engine's own frame, and the
          // candidates it could not trace are still queued for the next
          // safepoint.
          //
          // Weak, at global scope, exactly as `gea_cpp_clear_microtasks` above:
          // a resident build links several apps into one binary and the linker
          // has to collapse the definitions rather than reject them.
          {
            text: 'extern "C" void __attribute__((weak)) gea_cycle_collection_defer_begin() {\n  ++gea::detail::cycleState().deferDepth;\n}',
            requires: 'cycle-collectable-program'
          },
          {
            text:
              'extern "C" void __attribute__((weak)) gea_cycle_collection_defer_end() {\n' +
              '  auto& gea_state = gea::detail::cycleState();\n' +
              '  if (gea_state.deferDepth == 0) {\n' +
              '    std::fprintf(stderr, "gea: cycle collection deferral underflow\\n");\n' +
              '    std::abort();\n' +
              '  }\n' +
              '  --gea_state.deferDepth;\n' +
              '  try {\n' +
              '    gea::collectCyclesIfNeeded();\n' +
              '  } catch (const std::bad_alloc&) {\n' +
              '    std::fprintf(stderr, "gea: cycle collection deferred after allocation failure\\n");\n' +
              '  }\n' +
              '}',
            requires: 'cycle-collectable-program'
          },
          // The stylesheet the build compiled for this program -- see
          // `prelude.ts`. Empty for a program the build passed no prelude for,
          // which is every program outside the gea pipeline.
          ...geaCppPrelude(options).map((text) => ({ text, requires: null }))
        ]
      }
    }
  }
}

// The image and byte view must be closed over this producer. Resolve bindings
// before rewriting so shadowing cannot hide a read or redirect a native store.
export const fuseCanvasPixels = ({ fileName, text }: PluginSourceFile): string | null => {
  if (!text.includes('createImageData') || !text.includes('putImageData')) return null
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
  const options = { noLib: true, noResolve: true, target: ts.ScriptTarget.Latest }
  const host = ts.createCompilerHost(options)
  // The program asks for its root by TypeScript's normalized name, which the
  // source file already carries: a Windows path arrives with backslashes and
  // would otherwise match nothing, leaving an empty program whose checker
  // throws on the first lookup.
  host.getSourceFile = (name) => (name === file.fileName ? file : undefined)
  const checker = ts.createProgram([file.fileName], options, host).getTypeChecker()
  const symbol = (n: ts.Node) => checker.getSymbolAtLocation(n)
  const refs = new Map<ts.Symbol, ts.Identifier[]>()
  const declarations: ts.VariableDeclaration[] = []
  const contexts = new Set<ts.Symbol>()
  let unsafe = false
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      const key = symbol(node)
      if (key) {
        const uses = refs.get(key) ?? []
        uses.push(node)
        refs.set(key, uses)
      }
      if (node.text === 'eval') unsafe = true
      if (ts.isShorthandPropertyAssignment(node.parent)) {
        const value = checker.getShorthandAssignmentValueSymbol(node.parent)
        if (value) refs.set(value, [...(refs.get(value) ?? []), node])
      }
    }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === '@geastack/core') {
      const bindings = node.importClause?.namedBindings
      if (bindings && ts.isNamedImports(bindings))
        for (const item of bindings.elements) {
          const key = symbol(item.name)
          if (key && (item.propertyName ?? item.name).text === 'CanvasRenderingContext2D') contexts.add(key)
        }
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isVariableDeclarationList(node.parent) &&
      node.parent.flags & ts.NodeFlags.Const &&
      node.parent.declarations.length === 1 &&
      ts.isVariableStatement(node.parent.parent) &&
      ts.isBlock(node.parent.parent.parent)
    )
      declarations.push(node)
    ts.forEachChild(node, visit)
  }
  visit(file)
  if (unsafe) return null
  const edits: { start: number; end: number; value: string }[] = []
  const edit = (node: ts.Node, value: string) => ({ start: node.getStart(file), end: node.end, value })
  const isNum = (node: ts.Node | undefined, n: number) => !!node && ts.isNumericLiteral(node) && Number(node.text) === n
  const uses = (key: ts.Symbol) => refs.get(key) ?? []
  const attempt = (decl: ts.VariableDeclaration) => {
    const call = decl.initializer
    if (
      !ts.isIdentifier(decl.name) ||
      !call ||
      !ts.isCallExpression(call) ||
      call.arguments.length !== 2 ||
      !ts.isPropertyAccessExpression(call.expression) ||
      call.expression.name.text !== 'createImageData' ||
      call.questionDotToken ||
      call.expression.questionDotToken
    )
      return
    const ctx = call.expression.expression
    if (!ts.isIdentifier(ctx)) return
    const param = symbol(ctx)?.valueDeclaration
    if (!param || !ts.isParameter(param) || !param.type || !ts.isTypeReferenceNode(param.type)) return
    const type = symbol(param.type.typeName)
    if (!type || !contexts.has(type)) return
    const image = symbol(decl.name)
    if (!image) return
    const view = declarations.find(
      (d) =>
        d.initializer &&
        ts.isPropertyAccessExpression(d.initializer) &&
        symbol(d.initializer.expression) === image &&
        d.initializer.name.text === 'data'
    )
    if (!view || !ts.isIdentifier(view.name) || !view.initializer || !ts.isPropertyAccessExpression(view.initializer)) return
    const bytes = symbol(view.name)
    if (!bytes) return
    const allowed = new Set<ts.Node>([decl.name, view.initializer.expression])
    const changes: typeof edits = []
    const sameScope = (at: ts.Node) =>
      checker.resolveName(ctx.text, at, ts.SymbolFlags.Value, false) === symbol(ctx) &&
      checker.resolveName(decl.name.getText(file), at, ts.SymbolFlags.Value, false) === image
    for (const use of uses(image)) {
      const put = use.parent
      if (
        !ts.isCallExpression(put) ||
        put.arguments[0] !== use ||
        !ts.isPropertyAccessExpression(put.expression) ||
        put.expression.name.text !== 'putImageData'
      )
        continue
      const receiver = put.expression.expression
      if (symbol(receiver) === symbol(ctx) && [3, 7].includes(put.arguments.length)) {
        allowed.add(use)
        continue
      }
      // A fresh offscreen surface filled at (0,0) and immediately drawn
      // whole needs neither a second buffer nor an intermediate upload.
      const get = ts.isNonNullExpression(receiver) ? receiver.expression : receiver
      if (
        !ts.isCallExpression(get) ||
        !ts.isPropertyAccessExpression(get.expression) ||
        get.expression.name.text !== 'getContext' ||
        get.arguments.length !== 1 ||
        !get.arguments[0] ||
        !ts.isStringLiteral(get.arguments[0]) ||
        get.arguments[0].text !== '2d' ||
        put.arguments.length !== 3 ||
        !isNum(put.arguments[1], 0) ||
        !isNum(put.arguments[2], 0)
      )
        return
      const surface = symbol(get.expression.expression)
      const def = declarations.find((d) => symbol(d.name) === surface)
      const init = def?.initializer
      if (
        !surface ||
        !def ||
        uses(surface).length !== 3 ||
        !init ||
        !ts.isNewExpression(init) ||
        !ts.isIdentifier(init.expression) ||
        init.expression.text !== 'OffscreenCanvas' ||
        symbol(init.expression)?.valueDeclaration ||
        init.arguments?.length !== 2
      )
        return
      for (const [i, arg] of init.arguments.entries()) {
        if (!ts.isPropertyAccessExpression(arg) || symbol(arg.expression) !== image || arg.name.text !== (i ? 'height' : 'width')) return
        allowed.add(arg.expression)
      }
      const st = put.parent
      if (!ts.isExpressionStatement(st) || !ts.isBlock(st.parent)) return
      const next = st.parent.statements[st.parent.statements.indexOf(st) + 1]
      if (!next || !ts.isExpressionStatement(next) || !ts.isCallExpression(next.expression)) return
      const draw = next.expression
      if (
        !ts.isPropertyAccessExpression(draw.expression) ||
        symbol(draw.expression.expression) !== symbol(ctx) ||
        draw.expression.name.text !== 'drawImage' ||
        draw.arguments.length !== 5 ||
        !draw.arguments[0] ||
        symbol(draw.arguments[0]) !== surface ||
        !sameScope(draw)
      )
        return
      allowed.add(use)
      changes.push(
        edit(def.parent.parent, ''),
        edit(st, ''),
        edit(draw.expression.name, '__drawPixels'),
        edit(draw.arguments[0], decl.name.text)
      )
    }
    // A readable image still needs its scaled presentation even if its
    // byte view cannot be eliminated.
    edits.push(...changes)
    if (!uses(image).every((ref) => allowed.has(ref)) || allowed.size < 3) return
    const lengths: ts.PropertyAccessExpression[] = []
    const stores = uses(bytes).filter((ref) => {
      if (ref === view.name) return false
      const length = ref.parent
      if (
        ts.isPropertyAccessExpression(length) &&
        length.expression === ref &&
        length.name.text === 'length' &&
        ts.isBinaryExpression(length.parent) &&
        length.parent.right === length &&
        length.parent.operatorToken.kind === ts.SyntaxKind.LessThanToken &&
        sameScope(ref)
      ) {
        lengths.push(length)
        return false
      }
      return true
    })
    let byteIndex: boolean | undefined
    if (stores.length !== 4) return
    let index: ts.Identifier | undefined
    const statements: ts.ExpressionStatement[] = []
    const values: string[] = []
    for (const [lane, ref] of stores.entries()) {
      const access = ref.parent
      if (!ts.isElementAccessExpression(access) || access.expression !== ref) return
      const assign = access.parent
      if (
        !ts.isBinaryExpression(assign) ||
        assign.left !== access ||
        assign.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isExpressionStatement(assign.parent)
      )
        return
      let base = access.argumentExpression
      if (lane) {
        if (!ts.isBinaryExpression(base) || base.operatorToken.kind !== ts.SyntaxKind.PlusToken || !isNum(base.right, lane)) return
        base = base.left
      }
      byteIndex ??= ts.isIdentifier(base)
      if (!byteIndex) {
        if (!ts.isBinaryExpression(base) || base.operatorToken.kind !== ts.SyntaxKind.AsteriskToken || !isNum(base.right, 4)) return
        base = base.left
      }
      if (!ts.isIdentifier(base)) return
      index ??= base
      if (!symbol(index) || symbol(base) !== symbol(index)) return
      const value = assign.right
      if (lane === 3 ? !isNum(value, 255) : !ts.isNumericLiteral(value) && !ts.isIdentifier(value)) return
      if (ts.isIdentifier(value)) {
        const d = symbol(value)?.valueDeclaration
        if (
          !d ||
          !ts.isVariableDeclaration(d) ||
          !declarations.includes(d) ||
          d.parent.parent.parent !== assign.parent.parent ||
          d.end > assign.getStart(file)
        )
          return
      }
      values.push(value.getText(file))
      statements.push(assign.parent)
    }
    const first = statements[0],
      last = statements[3]
    if (!first || !last || !index || !ts.isBlock(first.parent) || !sameScope(first)) return
    const body = first.parent
    const loop = body.parent
    if (
      !ts.isForStatement(loop) ||
      !loop.initializer ||
      !ts.isVariableDeclarationList(loop.initializer) ||
      loop.initializer.declarations.length !== 1 ||
      !loop.incrementor
    )
      return
    const step = loop.incrementor
    if (byteIndex) {
      if (
        !ts.isBinaryExpression(step) ||
        step.operatorToken.kind !== ts.SyntaxKind.PlusEqualsToken ||
        !isNum(step.right, 4) ||
        symbol(step.left) !== symbol(index)
      )
        return
    } else if (
      !ts.isPostfixUnaryExpression(step) ||
      step.operator !== ts.SyntaxKind.PlusPlusToken ||
      symbol(step.operand) !== symbol(index)
    )
      return
    const counter = loop.initializer.declarations[0]
    if (
      !counter ||
      symbol(counter.name) !== symbol(index) ||
      !isNum(counter.initializer, 0) ||
      uses(symbol(index)!).some((id) => {
        const parent = id.parent
        if (
          id === counter.name ||
          parent === loop.incrementor ||
          (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.PlusToken && parent.left === id) ||
          (ts.isElementAccessExpression(parent) && parent.argumentExpression === id)
        )
          return false
        return (
          !ts.isBinaryExpression(parent) ||
          parent.left !== id ||
          !(parent.operatorToken.kind === ts.SyntaxKind.LessThanToken || parent.operatorToken.kind === ts.SyntaxKind.AsteriskToken)
        )
      })
    )
      return
    const start = body.statements.indexOf(first)
    if (!statements.every((st, i) => body.statements[start + i] === st)) return
    for (const length of lengths) edits.push(edit(length, '(' + decl.name.text + '.width * ' + decl.name.text + '.height * 4)'))
    edits.push(edit(call.expression.name, '__createPackedImage'), edit(view.parent.parent, ''), {
      start: first.getStart(file),
      end: last.end,
      value:
        ctx.text +
        '.__storeOpaque(' +
        [decl.name.text, byteIndex ? '(' + index.text + ' / 4)' : index.text, ...values.slice(0, 3)].join(', ') +
        ');'
    })
  }
  for (const decl of declarations) attempt(decl)
  if (!edits.length) return null
  let result = text,
    limit = text.length
  for (const change of edits.sort((a, b) => b.start - a.start)) {
    if (change.end > limit) return null
    result = result.slice(0, change.start) + change.value + result.slice(change.end)
    limit = change.start
  }
  return result
}
