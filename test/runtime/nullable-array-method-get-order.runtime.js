// @ts-nocheck
export {}

function element() {
  console.log('argument')
  return 7
}

/** @param {number[] | null | undefined} list */
function append(list) {
  try {
    console.log(list.push(element()))
  } catch (error) {
    console.log(error instanceof TypeError)
  }
}

append(null)
append(undefined)
append([3])

//! expect: true
//! expect: true
//! expect: argument
//! expect: 2
