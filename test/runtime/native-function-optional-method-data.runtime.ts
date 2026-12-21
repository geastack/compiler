//! expect: true
//! expect: true
//! expect: 4

export {}

interface Job {
  join(): void
}

let counter = 0

function pose(job: Job | undefined) {
  const update = (by: number) => {
    counter += by
  }
  update.join = job?.join
  return update
}

const job = {
  join() {
    counter++
  }
}
const one = pose(undefined)
const two = pose(job)
console.log(one.join === undefined)
console.log(two.join === job.join)
one(1)
two(2)
one.join?.()
two.join?.()
console.log(counter)
