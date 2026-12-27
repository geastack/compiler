import type { FunctionId, OperationId, SemanticResultId, StructuralTypeId } from '../identity/ids.js'
import type { OperandSource } from './model/operands.js'

/** The current source slot's actual producer family, rather than its public
 * intersection or the consumer's required field declaration.
 * @semanticCategory generic-primitive
 */
export interface NativeOwnAssignmentValue {
  readonly type: StructuralTypeId
  readonly source: OperandSource | { readonly kind: 'function'; readonly callable: FunctionId }
  /** The slot may be absent here: a read observes `undefined`, but nothing
   * stores it -- the key's presence, not its storage, carries this value. */
  readonly absence?: true
}

/** A direct slot projects the same complete source closure as bulk copies.
 * Every root names the original allocation; the consumer's view is not storage.
 * @semanticCategory generic-primitive
 */
export interface NativeOwnSlot {
  readonly key: string
  readonly sealedOrdinaryRead?: true
  readonly sealedOrdinaryWrite?: true
  readonly roots: readonly {
    readonly allocation: SemanticResultId
    readonly values: readonly NativeOwnAssignmentValue[]
    readonly writers: readonly OperationId[]
  }[]
}

/** Payload alternatives for a single Set, indexed by original receiver allocation. */
export interface NativePairedStore {
  readonly key: string
  readonly routes: readonly {
    readonly receiver: SemanticResultId
    readonly values: readonly NativeOwnAssignmentValue[]
  }[]
}

/** An intact Object.assign writes these closed source slots into its exact
 * target allocations. Argument order is preserved; each source still walks
 * its current own descriptors at runtime. An absent target key additionally
 * carries the sealed ordinary prototype absence obligation.
 * @semanticCategory generic-primitive
 */
export interface NativeOwnAssignment {
  readonly targets: readonly SemanticResultId[]
  readonly targetSlots: readonly {
    readonly allocation: SemanticResultId
    readonly slots: readonly {
      readonly key: string
      readonly values: readonly NativeOwnAssignmentValue[]
      /** Lookup receipts from the original allocation's complete source closure. */
      readonly readers?: readonly OperationId[]
    }[]
  }[]
  readonly prototype: 'ordinary-intact-absent'
  readonly sources: readonly {
    readonly ordinal: number
    readonly source: OperandSource
    readonly nullable: boolean
    readonly roots: readonly {
      readonly allocation: SemanticResultId
      readonly slots: readonly {
        readonly key: string
        readonly values: readonly NativeOwnAssignmentValue[]
        readonly copyPresent: boolean
        /** Exact ordinary Set sites associated with this original allocation by the source closure. */
        readonly writers?: readonly OperationId[]
      }[]
    }[]
    /** No closed allocation family holds this source: its representation
     * describes its own keys. `keys` are its static type's declared data
     * members, the ones a target can owe native storage for; any other key
     * its carrier holds at run time is enumerated then. `roots` is empty.
     * Only a fresh data literal with the same spelled keys proves there
     * are no additional keys to enumerate. */
    readonly described?: { readonly keys: readonly string[]; readonly completeLiteralKeys?: true }
  }[]
}
