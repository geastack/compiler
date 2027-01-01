// A missing stop contributes no leg. The retained tuples alias the stops.
class Station {
  passengers = 0
}
const east = new Station()
const west = new Station()
const stations = new Map<string, Station>()
stations.set('E', east)
stations.set('W', west)
const routes: [string, string, number][] = [
  ['E', 'closed', 1],
  ['W', 'E', 2],
  ['closed', 'W', 3],
  ['E', 'W', 4]
]
const legs = routes.flatMap(([start, end, distance]) => {
  const origin = stations.get(start)
  const destination = stations.get(end)
  return origin && destination ? [[origin, destination, distance] as [Station, Station, number]] : []
})
east.passengers = 7
west.passengers = 5
//! expect: legs=2
console.log('legs=' + legs.length)
//! expect: 5:7:2
//! expect: 7:5:4
for (const [origin, destination, distance] of legs) {
  console.log(origin.passengers + ':' + destination.passengers + ':' + distance)
}
