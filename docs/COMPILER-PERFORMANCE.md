# Cost of the Lua and TypeScript compatibility changes

## Scope

The control is compiler commit `01022ee9ef0d1a76904762c0d7c67fdba315d5a9`.
That revision has the committed native optimizations and no Lua backend.
The comparison is against the uncommitted compiler during development on
2026-12-28. It includes shared fixes, the new backend and other work in
the same checkout. There is no separate commit boundary for Lua alone.

The shared `compiler/dist` was built serially with the TypeScript compiler
API using the repository tsconfig. Control builds read the tracked source
tree from Git, including the exact list of source files. The working build
was re-emitted in full after each control. No branch or source files were
swapped. All measurements used Node 26.12.0 on macOS arm64.

## Compiling TypeScript to C++

Five fixed runtime fixtures cover numeric loops, a large literal table,
wide option records, a custom iterator and captured class state.
All five generated C++ sources matched byte for byte. The combined
compute program below also matched byte for byte.

| Measurement                                               |      Committed |        Working |
| --------------------------------------------------------- | -------------: | -------------: |
| Compiler CPU time for 189 corpus inputs, three workers    |        62.93 s |        60.00 s |
| Corpus programs emitted                                   |            177 |            177 |
| Retained heap after GC, normal V8, median of seven        |      224.56 MB |      224.72 MB |
| Peak RSS, normal V8                                       |      787.46 MB |      813.58 MB |
| Normal V8, median elapsed time per five fixtures          |         3.64 s |         6.51 s |
| Single-threaded V8, median elapsed time per five fixtures |        11.69 s |         5.42 s |
| Single-threaded V8, instructions retired for the process  | 347.23 billion | 313.08 billion |
| Single-threaded V8, median retained heap after GC         |      220.61 MB |      223.38 MB |
| Single-threaded V8, peak RSS                              |      850.38 MB |      784.35 MB |

Wall time changed direction across runs. The one-minute system load
ranged from 16 to 17 during the normal control and 200 to 223 during the
normal working run. In the single-threaded comparison it ranged from
216 to 251 and 111 to 157 respectively. The second working build also
includes the fused module-link scan and shared index of allocation uses.
The instruction count includes startup, warm-up, five measured passes,
GC and hashing. V8 tiering and GC can change instruction counts too.
These observations cannot establish a percentage change in compile time.

The emitted-set gate reported 57 corpus differences from its tracked
baseline on the control and 59 in the working tree. The two additional
programs are `embedded-null-string.ts` and `object-assign-dictionary.ts`.
Both emitted less code for reflection. This comparison does not imply
all 57 outputs already differing from the tracked baseline stayed identical.

## Namespace analysis

After the initial comparison we indexed namespace references by candidate
name. For a file with 500 unrelated locals, the pass made 513, 4,433 and
22,337 checker symbol lookups with 1, 8 and 32 namespace methods respectively.
The indexed pass made 10, 66 and 258. A [regression test](../test/lua-language.mjs)
checks both the transformed methods and the number of lookups with and without
the 500 locals. This does not measure total compilation time.

The final follow-up after the namespace index reproduced the five control
C++ hashes. Single-threaded V8 retired 312.37 billion instructions, retained
223.43 MB of heap after GC and peaked at 757.58 MB RSS. Median wall time
was 3.74 s under load 65–81. The final gate using two workers retained
all 177 corpus and 1,804 runtime outputs. It reported 59 changed corpus
outputs, 952 changed runtime outputs and 59 newly emitted runtime programs
against the tracked baseline. The baseline was not updated.

## Native execution

The [native measurement](../scripts/measure-native-compute.mjs) builds
one program importing the sibling benchmarks repository's array read,
array write, closure and JSON record serialization fixtures. Both builds
use C++20 with `-O2`. Each produced 27,369 bytes of C++ (SHA-256
`28b4db6131335ab33613c24b67a739b01a56da3923e33d25c04e70a939cceba5`)
and a 925,240-byte executable. The machine code section hashes differed.
The output was `999500000 488438225 248312612 7467564` in both builds.

Separate batches of 11 executions gave 28.92 vs 24.53 ms and then
22.54 vs 29.59 ms of CPU time. The median of nine whole-process hardware
instruction counts was 245.21 million vs 243.92 million.

The paired run alternated baseline-first and working-first. Four warm-up
pairs were discarded. Every sample forked a child from a pristine image,
timed its entry point with the process CPU clock and checked its answer.

| Runtime   | Median CPU time across 300 pairs | Executable size including paired driver |
| --------- | -------------------------------: | --------------------------------------: |
| Committed |                        23.724 ms |                           925,512 bytes |
| Working   |                        23.189 ms |                           925,512 bytes |

The median of the 300 within-pair working/control ratios was 0.9896.
The middle half ranged from 0.901 to 1.066. The working version took
longer in 134 of 300 pairs. There was no consistent evidence of a slowdown
on this compute workload. The variation does not support a speedup claim.

A second 300-pair run on the earlier working build generated the same
C++ hash and checksums. Median CPU time was 16.429 ms for the committed
runtime and 16.325 ms for the working runtime. The median paired ratio
was 0.9959. The middle half of ratios ranged from 0.9809 to 1.0128,
and the working version took longer in 130 of 300 pairs. Both executables
were 925,512 bytes including the paired driver. Each pair compares the
same task in close succession. Absolute timings from different runs varied
substantially with system load.

## Refusal fixes, checkpoint 49

All five fixed C++ outputs matched the control byte for byte. The compute
program also retained its source hash and all four checksums. The 300-pair
run returned median CPU times of 25.962 ms for the committed runtime and
25.858 ms for the working runtime. The median paired ratio was 0.9975.
The middle half ranged from 0.9843 to 1.0097 and the working runtime was
slower in 127 pairs. Both executables were 925,512 bytes. These observations
show no consistent native slowdown on these inputs.

The five-pass single-threaded compiler process retired 316.64 billion
instructions, up 1.37% from the previous checkpoint's 312.37 billion and
below the original control's 347.23 billion. Median retained heap was
223.62 MB, up 0.20 MB from 223.43 MB. Peak RSS was 802.00 MB. Median
elapsed time was 6.34 s at one-minute load averages from 43 to 56.
The load and GC variation limit comparisons across checkpoints.
The fixed samples do not exercise every newly supported path.

## Refusal fixes, checkpoint 54

All five emitted programs are byte-identical to the committed control.
The native compute program retained its source hash and four checksums.
Across 300 pairs, median CPU time was 20.788 ms on the committed runtime
and 20.761 ms on the working runtime. The median paired ratio was 0.9934,
with the middle half between 0.9794 and 1.0060. The working runtime took
longer in 109 pairs. Both executables were 925,512 bytes. These runs
show no consistent slowdown on this workload.

The single-threaded compiler retired 315.07 billion instructions over five
passes, down 0.50% from checkpoint 49 and 9.26% from the initial control.
Median retained heap was 223.83 MB, up 0.21 MB from checkpoint 49 and
3.22 MB from the initial control. Peak RSS was 792.58 MB. Median elapsed
time was 5.71 s with load averages between 28 and 37. System load varied
too much to infer a wall-time improvement. These are native and compiler
measurements. They do not measure execution on the X4 Pro.

## Refusal fixes, checkpoint 62

The five C++ outputs and the compute source hash still match the control.
The runtime binary grew from 925,512 to 925,608 bytes (+96 bytes). For
300 pairs the control median was 30.408 ms and the working median was
30.780 ms. The median of the individual ratios was 1.0046 with the
middle half between 0.9270 and 1.0913. The working version was slower in
156 pairs. Variation exceeds the observed difference.

The compiler retired 320.35 billion instructions, up 1.68% from checkpoint
54 and down 7.74% from the initial control. Retained heap was 223.78 MB
and peak RSS was 781.70 MB. Median elapsed time was 14.12 s with load
averages between 53 and 68. These data include concurrent system activity
and intervening shared compiler work. They cannot isolate the cost of Lua.

## Async return fixes, checkpoint 65

The five C++ outputs and compute source hash were unchanged. Across 300
pairs the medians were 29.348 ms on the control and 29.776 ms on the
working runtime. The median paired ratio was 1.0076, with the middle half
between 0.9161 and 1.0965. The working version took longer in 156 pairs.
Executable sizes remained 925,512 and 925,608 bytes.

The compiler retired 326.94 billion instructions, up 2.06% from checkpoint
62 and down 5.84% from the initial control. Retained heap was 223.52 MB
and peak RSS was 789.63 MB. Median elapsed time was 16.76 s with load
averages between 25 and 39. The repeated runs give no precise estimate
of the change in wall time. Neither the fixture-only Error observer nor
the upstream suite's custom promise job sink is active in this benchmark.

## Optional receiver fixes, checkpoint 67

All five emitted C++ programs, the native compute source hash and its
checksums match the original control. Both the writable method fix and
the deferred-read fix added their respective fixtures to the emitted set.
No program was lost. The set of programs differing from the tracked
baseline was otherwise unchanged.

The compiler retired 319.13 billion instructions over five passes, down
8.09% from the initial control. Retained heap was 224.48 MB (+3.87 MB)
and peak RSS was 774.37 MB. Median elapsed time was 10.73 s with load
averages between 22 and 28. Across 300 native pairs the medians were
29.066 ms and 28.950 ms. The median of paired ratios was 1.0024 with
the middle half between 0.9263 and 1.0890. The working version took
longer in 151 pairs. Binary size remained 925,608 bytes (+96 bytes).
The timing variation is too large to establish a sub-percent change.

## Final upstream verification

The final two comparisons kept the same input fingerprints, five C++
hashes, combined compute source hash and four numerical answers. The
working executable was 925,704 bytes, 192 bytes above the control.

| Run                              | Control CPU median | Working CPU median | Median paired ratio |    Middle 50% | Slower pairs |
| -------------------------------- | -----------------: | -----------------: | ------------------: | ------------: | -----------: |
| Before detached receiver changes |          15.359 ms |          15.635 ms |              1.0190 | 1.0004–1.0381 |      225/300 |
| With detached receiver changes   |          30.449 ms |          31.204 ms |              1.0016 | 0.9630–1.0552 |      156/300 |

The first run showed a measurable slowdown within that session. The
second did not reproduce its magnitude. These runs do not establish that
the receiver change caused the difference. Native timing varied even
with the same emitted code. A small runtime cost remains possible.

The final single-threaded compilation used 313.11 billion retired
instructions (9.83% below the original control), 224.22 MB retained heap
(+3.61 MB) and 711.85 MB peak RSS. Median wall time for the five fixtures
was 4.812 seconds with load averages between 10 and 11. The gate retained
177 corpus and 1,833 runtime programs with no losses. Compared with the
tracked baseline, 59 corpus and 954 runtime programs changed and 88
runtime programs were gained. The baseline was not rewritten.

## Native regression fixes

After correcting prototype lookup, class index storage, constructor
dispatch and exhausted generator reads, all five output hashes and the
combined compute source still matched the original control. The compiler
retired 318.12 billion instructions (8.38% below control), retained
224.28 MB (+3.67 MB) and took 6.799 seconds at load averages of 24–27.
In 300 paired runs the control median was 28.979 ms and the candidate
median was 28.943 ms. The median paired ratio was 0.9975, with a middle
half of 0.9806–1.0170 and 141 slower pairs. The binary gained 192 bytes.
This measurement predates the subsequent Lua printer and diagnostic
changes.

After the Lua printer and diagnostic changes, the same five C++ hashes
and combined source still matched. The compiler retired 324.00 billion
instructions (6.69% below control) and retained 223.72 MB (+3.11 MB).
The binary remained 192 bytes larger. Across 300 pairs the control
median was 30.054 ms and the candidate median was 30.308 ms. The median
paired ratio was 1.0021, with a middle half of 0.9471–1.0845 and 152
slower pairs. Load averages reached 77–97 during measurement. Timing
was too noisy to resolve a change this small.

After the LuaJIT, external module and ambient class fixes the five hashes
and combined C++ still matched. The five-round process retired 315.81
billion instructions (9.05% below control) and retained 224.17 MB
(+3.56 MB). Executable size was still up 192 bytes. Across 300 pairs the
control median was 29.002 ms and the candidate median was 29.063 ms.
The median ratio was 0.9988 with a middle half of 0.9845–1.0149 and
147 slower pairs. Load averages during compilation were 161–230. The
timings do not establish a speedup or rule out a small regression.

## Release preflight after the array and dictionary changes

The small compute program missed a regression in the parallel sort workload.
The general flattening path appended each element individually. A single
layer of arrays with identical element storage can use the existing bulk
copy helper. On the Xeon benchmark host, sort went from 146.52 to 139.69 ms
with one thread and from 65.92 to 59.01 ms with eight. Both results matched
Node. These are focused measurements, separate from the release gate.

A local dictionary iterator now copies a short sole key into its existing
storage. The allocation probe measured zero allocations for constructing
the iterator over a single content-type header. Five pinned one-worker
HTTP runs on that host had median rates of 161,863 requests/s for `/` and
159,553 for `/json`, up from 154,455 and 156,892. Individual JSON runs
ranged from 150,800 to 163,400. The ranges overlap and the old allocation
predates the baseline, so this does not establish the cause of the slowdown.

On macOS the five fixture hashes and combined compute hash still matched
the original control. Single-threaded compilation retired 310.94 billion
instructions and retained 224.21 MB. Across 300 paired runs the median
native time ratio was 1.0009, with quartiles 0.9866 and 1.0148. The new
binary was 192 bytes larger and slower in 156 pairs.

## Repeating the measurements

Run these from `compiler/` after building the intended revision in the
shared `dist`. Keep the machine idle, run sequentially, and check that
the input fingerprints match. The paired command compares the two
runtimes using the current emitted program. This isolates runtime changes
only when the compiler output was verified separately.

```sh
node --expose-gc scripts/measure-compiler.mjs 7
/usr/bin/time -l node --single-threaded --expose-gc scripts/measure-compiler.mjs 5
npm run gate -- --only=corpus --jobs=3
node scripts/measure-native-compute.mjs
node scripts/measure-native-compute.mjs 01022ee9ef0d1a76904762c0d7c67fdba315d5a9 300
```

A change that touches both the emitter and the runtime cannot be measured that
way: the current emission does not compile against the older runtime.
`node scripts/compare-compute.mjs <base>` builds both commits in clean
temporary checkouts, runs the benchmarks repository's fixtures (`--only
<regex>`, JSON by default) with each and with Node, and prints a table.

These are host-side compiler and native compute measurements. They do
not cover device frame rates, flash use, battery life, application launch,
the full Linux Node benchmark suite or every shared compiler path.
