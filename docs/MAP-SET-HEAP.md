# Map and Set heap after front deletes

`gea::Map` and `gea::Set` (`src/targets/cpp/runtime/gea_runtime.h`) keep their
entries in insertion order in one dense `std::vector`. Deleting the oldest
entry used to shift every later entry down one slot, so a queue drained from
the front, or a cache evicting its oldest key, paid O(n) per delete. From a
certain size the oldest entry now leaves a dead slot behind instead, and that
costs heap. This page is for targets where the heap is small.

## When a front delete leaves a dead slot

- Below 32 slots of storage (`frontDeleteFrom`) every delete erases, as before.
  A small collection never holds a dead slot and keeps the heap it had.
- From 32 slots on, deleting the entry at the head (`head_`) releases its key
  and value at once but leaves the slot. Deletes anywhere else still erase.
- Once the dead slots reach half the storage, `dropDeadHead()` erases them in
  one shift and rebuilds the position caches over the live entries. A delete
  after the head runs the same check, so dead slots never outnumber live
  entries.

A collection drained from the front therefore holds up to about twice its live
entries in slots, and the vector's capacity follows that size. The threshold
is the same for both classes and is not configurable;
`GEA_RUNTIME_COMPACT_CODE` and `GEA_RUNTIME_COMPACT_ALLOCATION` do not change
it.

A `Set<bool>` holds two members at most, so it never reaches the threshold. It
stores its members in two inline slots, since `std::vector<bool>` packs them
into bits.

## Embedded boards

With `GEA_EMBEDDED_CPP_BOARD`, a new insertion first drops the deleted
prefix if either the element vector or the serial vector is full. Updating
an existing key does not compact. The hash table can keep its probe chains
and renumber the surviving positions in place when its size is still right.
A draining collection can still shrink its index.

This trades throughput for a predictable heap bound. With 1,000 live entries
and capacity 1,024, a delete-oldest/insert loop shifts the remaining entries
every 25 inserts. At exactly 1,024 it shifts on each insert. A pure drain
still batches shifts. A circular buffer would require changing the contiguous
read-only spans exposed by `entries()` and `items()`.

A fixed live count no longer causes either vector to grow solely because of
deleted slots. New keys can still grow the direct integer index or cause
the map to switch to hashing. Key and value payloads have their own costs.

RV32IMC (`-Os`, Espressif GCC 16.1), tracking live malloc requests in
emulation, excluding allocator metadata. Fill with keys `i + 0.5`, then
replace the oldest key twice per initial entry with successive new keys.
The values in the Map are doubles. Both fixed loops made zero allocations
after the initial fill.

| Collection, 1,000 live keys | Before fix, peak / end | Embedded fix, peak / end |
| --------------------------- | ---------------------: | -----------------------: |
| `Set<double>`               |            48 / 40 KiB |              24 / 24 KiB |
| `Map<double,double>`        |            64 / 56 KiB |              32 / 32 KiB |

## Measured peak heap on desktop

Peak bytes from a replacement `operator new`, over 50,000 delete-oldest-then-
insert steps, Mac arm64, Apple clang 21, `clang++ -std=c++20 -O2`. "Before" is
the runtime that erased on every delete.

| collection           | live entries |  before |   after |
| -------------------- | -----------: | ------: | ------: |
| `Set<double>`        |            7 |     160 |     160 |
| `Set<double>`        |           31 |     768 |     768 |
| `Set<double>`        |          100 |   3,072 |   6,144 |
| `Set<double>`        |        1,000 |  24,576 |  49,152 |
| `Map<double,double>` |            7 |   1,728 |   1,728 |
| `Map<double,double>` |           31 |   6,912 |   6,912 |
| `Map<double,double>` |        1,000 | 122,880 | 147,456 |

The Set's peak doubles; the Map's grows by a fifth. Each object also carries the
`head_` offset: `sizeof(Map<std::string, double>)` went from 152 to 160 bytes
and `sizeof(Set<std::string>)` from 120 to 128.

## Budgeting

On desktop, budget a FIFO-shaped `Map` or `Set` of 32
or more entries at twice its live entries' storage. A collection that stays
under 32 slots, or that is never deleted from the front, keeps the old peak.
`test/runtime/map-set-fifo-delete.cpp` checks the bound of twice the live
entries.
