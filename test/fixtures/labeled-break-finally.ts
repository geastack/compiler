function leave(destination: number): number {
  let count = 0
  outer: {
    inner: {
      try {
        count += 1
        if (destination === 0) break outer
        if (destination === 1) break inner
        count += 2
      } finally {
        count += 2
      }
    }
    count += 4
  }
  return count
}

console.log(leave(0), leave(1), leave(2))
