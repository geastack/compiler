//! expect: 7
//! expect: 0
function make(flag: boolean) {
  let seen = 0
  return {
    fit(n: number) {
      seen = n
    },
    rest() {
      seen = 0
    },
    materials: () => [seen],
    open(n: number) {
      seen += n
    },
    ...(flag
      ? {}
      : {
          people(n: number) {
            seen += n
          }
        }),
    set(n: number) {
      seen = n
    },
    dispose() {
      seen = -1
    }
  } satisfies Handle & Record<string, unknown>
}
interface Handle {
  set(n: number): void
  open?(n: number): void
  people?(n: number): void
  dispose(): void
}
let pass: Handle | null | undefined
function run(flag: boolean, town?: { make(flag: boolean): Handle }) {
  pass ??= town ? town.make(flag) : make(flag)
  pass.people?.(2)
  pass.set(3)
  pass.dispose()
}
run(false)
const active = make(false)
active.fit(4)
active.people?.(3)
console.log(active.materials()[0])
active.rest()
console.log(active.materials()[0])
