import type { DeclarationId } from '../../identity/ids.js'
import type { BindingPlacement } from '../../projection/bindings.js'

// Keyed by the program's placements, as `realm-storage.ts` is: the one object
// every body's emit context of one translation unit already shares.
const programs = new WeakMap<ReadonlyMap<DeclarationId, BindingPlacement>, ReadonlyMap<DeclarationId, string>>()

/** Publishes `ir/literal-cells.ts`'s answer for the unit about to render. */
export const publishLiteralCells = (
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  cells: ReadonlyMap<DeclarationId, string>
): void => {
  programs.set(placements, cells)
}

/** The literal a read of this file-scope cell is, or `undefined` when the cell must be loaded. */
export const literalCellText = (
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  declaration: DeclarationId
): string | undefined => (placements.get(declaration)?.storage.kind === 'region' ? programs.get(placements)?.get(declaration) : undefined)
