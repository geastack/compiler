//! expect: 2,5
export {}
interface Door {
  side: number
  center: number
  label: string
}
const doors: Door[] = [
  { side: 1, center: 1, label: 'east' },
  { side: 2, center: 2, label: 'west' }
]
function wall({ side, center }: { side: number; center: number }, i = -1) {
  return side + center + i
}
console.log(doors.map(wall).join(','))
