# Neon Drift Stage constructor locals

This inventory maps the AMOLED 2.06 build of `gea_body_fn_decl_f81_308` to
`espressif-ces/apps/neon/src/game/stage.ts` at revision `748e969`. The IDs
are specific to this build. The constructor's borrowed receiver `gea_this`
is a parameter and is excluded.

The original 61 local declarations comprised 55 plain reference handles,
one optional mesh reference, one method callable and four tagged unions.
Of the 55 handles, 12 are named source bindings (`b`) and 43 are compiler
intermediates (`v`). Repeated group reads can point to the same object.
Declaration counts cannot measure heap allocations or physical stack slots.

## After assignment forwarding and record reuse

The constructor has 33 locals. Six fresh results flow directly into the
fog, glow, ship, barriers, pylons and shards fields. The seven material
literals use one private record, with five omitted fields cleared across
the six reuses. Each material still receives all its original options.

The same compiler built both AMOLED 2.06 packages. Setting
`GEA_KEEP_CONSTRUCTOR_TEMPORARIES=1` disables these two optimizations.

| Metric                           | Control | Optimized |
| -------------------------------- | ------: | --------: |
| Signed package (bytes)           | 980,678 |   980,430 |
| Stage constructor (bytes)        |  14,634 |    13,911 |
| Xtensa entry frame (bytes)       |     496 |       496 |
| Local declarations               |      45 |        33 |
| Material option allocation sites |       7 |         1 |

These are static measurements. They do not measure launch time or frame rate.

## After direct dispatch and argument forwarding

The preceding build declared 45 locals. Of these, 12 are source bindings
and 31 are compiler-created plain references. The other two hold the optional
ship and the union passed to `Stage.add` for the ship. All eight calls to
`Object3D.add` use the direct body. The IDs below refer to the original table.

- Eleven fresh objects go straight through a base-class conversion into one
  argument. These were `v20`, `v31`, `v33`, `v48`, `v57`, `v59`, `v69`, `v71`,
  `v80`, `v82` and `v104`. The objects are still constructed once.
- Three union arguments now materialize at the call site. These were `v36`,
  `v85` and `v89`.
- The optional receiver check on `v108` still runs before argument evaluation.
  The separate payload handle `v109` and function object `v110` are gone.
  Later locals were renumbered. The old `v113`, `v114`, `v116` and `v118`
  are now `v111`, `v112`, `v114` and `v116`.

## Original inventory

The original emitter put declarations above every block to keep jumps from
bypassing C++ initialization. For a single straight-line block, a call or
construction that produces one owned reference in a single assignment can
initialize the handle directly. Operations that bind repeated operands in a
private block still need an outer slot. The final column shows declaration
placement after that change. All 61 were originally declared at entry.

|   # | TS line | Local  | Type or carrier   | Value                                 | Declared  |
| --: | ------: | ------ | ----------------- | ------------------------------------- | --------- |
|   1 |      81 | `v3`   | Scene             | scene used as the assignment receiver | Entry     |
|   2 |      81 | `v6`   | Fog               | new fog                               | First use |
|   3 |      84 | `v9`   | Material options  | flat material options                 | Entry     |
|   4 |      84 | `b0`   | MeshBasicMaterial | flat material                         | Entry     |
|   5 |      86 | `b1`   | Builder           | sky builder                           | Entry     |
|   6 |      91 | `b2`   | Builder           | stars builder                         | Entry     |
|   7 |      93 | `v17`  | Group             | backdrop for adding sky               | Entry     |
|   8 |      93 | `v18`  | BufferGeometry    | sky geometry                          | First use |
|   9 |      93 | `v20`  | Mesh              | sky mesh                              | First use |
|  10 |      94 | `v23`  | Group             | backdrop for adding stars             | Entry     |
|  11 |      96 | `v24`  | BufferGeometry    | stars geometry                        | First use |
|  12 |      97 | `v25`  | Material options  | points material options               | Entry     |
|  13 |      97 | `v31`  | PointsMaterial    | points material                       | First use |
|  14 |      95 | `v33`  | Points            | star points                           | First use |
|  15 |     100 | `v36`  | Union             | backdrop passed to Stage.add          | Entry     |
|  16 |     102 | `b3`   | Builder           | ground builder                        | Entry     |
|  17 |     105 | `b4`   | Builder           | grid builder                          | Entry     |
|  18 |     107 | `b5`   | Builder           | glow builder                          | Entry     |
|  19 |     109 | `v40`  | BufferGeometry    | glow geometry                         | First use |
|  20 |     109 | `v42`  | Mesh              | glow mesh stored on Stage             | First use |
|  21 |     110 | `v44`  | Mesh              | glow read back for matrixAutoUpdate   | Entry     |
|  22 |     111 | `v45`  | Group             | ground for adding road                | Entry     |
|  23 |     111 | `v46`  | BufferGeometry    | road geometry                         | First use |
|  24 |     111 | `v48`  | Mesh              | road mesh                             | First use |
|  25 |     112 | `v51`  | Group             | ground for adding grid                | Entry     |
|  26 |     112 | `v52`  | BufferGeometry    | grid geometry                         | First use |
|  27 |     112 | `v53`  | Material options  | grid material options                 | Entry     |
|  28 |     112 | `v57`  | LineBasicMaterial | grid line material                    | First use |
|  29 |     112 | `v59`  | LineSegments      | grid line segments                    | First use |
|  30 |     113 | `b6`   | Builder           | cross-lines builder                   | Entry     |
|  31 |     115 | `b7`   | Builder           | dashes builder                        | Entry     |
|  32 |     117 | `v64`  | Group             | marks for adding cross-lines          | Entry     |
|  33 |     117 | `v65`  | BufferGeometry    | cross-lines geometry                  | First use |
|  34 |     117 | `v66`  | Material options  | cross-lines material options          | Entry     |
|  35 |     117 | `v69`  | LineBasicMaterial | cross-lines material                  | First use |
|  36 |     117 | `v71`  | LineSegments      | cross-lines segments                  | First use |
|  37 |     118 | `v74`  | Group             | marks for adding dashes               | Entry     |
|  38 |     118 | `v75`  | BufferGeometry    | dashes geometry                       | First use |
|  39 |     118 | `v76`  | Material options  | dashes material options               | Entry     |
|  40 |     118 | `v80`  | MeshBasicMaterial | dashes material                       | First use |
|  41 |     118 | `v82`  | Mesh              | dashes mesh                           | First use |
|  42 |     119 | `v85`  | Union             | marks passed to Stage.add             | Entry     |
|  43 |     120 | `v86`  | Group             | ground for adding glow                | Entry     |
|  44 |     121 | `v89`  | Union             | ground passed to Stage.add            | Entry     |
|  45 |     123 | `v90`  | Material options  | solid material options                | Entry     |
|  46 |     123 | `b8`   | MeshBasicMaterial | solid material                        | Entry     |
|  47 |     124 | `b9`   | Builder           | ship builder                          | Entry     |
|  48 |     126 | `b10`  | Builder           | edges builder                         | Entry     |
|  49 |     128 | `v96`  | BufferGeometry    | ship geometry                         | First use |
|  50 |     128 | `v98`  | Mesh              | ship mesh stored on Stage             | First use |
|  51 |     129 | `v100` | BufferGeometry    | edges geometry                        | First use |
|  52 |     129 | `v101` | Material options  | outline material options              | Entry     |
|  53 |     129 | `v104` | LineBasicMaterial | outline material                      | First use |
|  54 |     129 | `b11`  | LineSegments      | outline segments                      | Entry     |
|  55 |     131 | `v108` | Optional mesh     | ship before presence check            | Entry     |
|  56 |     131 | `v109` | Mesh              | unwrapped ship used to look up add    | Entry     |
|  57 |     131 | `v110` | Callable          | callable for ship.add                 | Entry     |
|  58 |     132 | `v113` | Union             | ship passed to Stage.add              | Entry     |
|  59 |     134 | `v114` | InstancedMesh     | barrier pool                          | First use |
|  60 |     135 | `v116` | InstancedMesh     | pylon pool                            | First use |
|  61 |     136 | `v118` | InstancedMesh     | shard pool                            | First use |

The 26 direct initializations leave 29 plain references declared at entry.
The seven options records use the same generated record type with different
fields present. They are populated by multiple stores. The ten field reads
save a receiver or property value, for example while evaluating an argument.
The remaining twelve are the named bindings. Moving a final use can eliminate
a retain and release without eliminating the local name.

The paired test in `test/runtime/owned-upcast.runtime.ts` covers an inherited
field, a repeated constructor argument and exception unwinding.
`test/runtime/owned-upcast.cpp` checks object identity, counts and destruction.
