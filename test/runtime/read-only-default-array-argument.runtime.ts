//! expect: 1
interface Lot {
  side: number
  center: number
  name: string
}
class Street {
  count = 0
  constructor(lots: readonly { side: number; center: number }[] = []) {
    for (const lot of lots) this.count += lot.side
  }
}
class Town {
  lots: Lot[] = [{ side: 1, center: 2, name: 'A' }]
  go() {
    console.log(new Street(this.lots).count)
  }
}
new Town().go()
