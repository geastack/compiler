//! expect: 13 1 4

function beforeReturn(): number {
  while (false) {
    return 9
  }
  return 13
}
let count = 0
for (count++; false; count++) {
  count += 10
  if (count > 10) break
  continue
}
let once = 3
do {
  once++
} while (false)
console.log(beforeReturn(), count, once)
