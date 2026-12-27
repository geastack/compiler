// Projecting each cast member into a record with another optional field
// must preserve its discriminant, including across a suspended branch.
const cast = [
  { voice: 'bartender' as const, model: 'Farrier' },
  { voice: 'gambler' as const, model: 'Scout' },
  { voice: 'dealer' as const, model: 'Drover' }
]
type Role = (typeof cast)[number] & { speech?: number }

// Converting the other way round (intersections as inputs) also has to
// match the literal, even if the destination has a different arm order.
type Seat =
  | { voice: 'dealer'; model: string; chips?: number }
  | { voice: 'bartender'; model: string; chips?: number }
  | { voice: 'gambler'; model: string; chips?: number }

function seat(seated: Seat): string {
  switch (seated.voice) {
    case 'dealer':
      return 'left-' + seated.model
    case 'bartender':
      return 'bar-' + seated.model
    case 'gambler':
      return 'right-' + seated.model
  }
}

function position(role: Role): string {
  return seat(role)
}

function player(role: Role): string {
  return role.voice + ':' + role.model
}

async function member(role: Role): Promise<string> {
  const { voice } = role
  const seated = voice !== 'bartender'
  await Promise.resolve(0)
  return seated ? player(role) : 'standing'
}

async function register(model: string): Promise<void> {
  const role = cast.find((actor) => actor.model === model)
  if (!role) return
  console.log(await member(role), position(role))
}

register('Farrier')
register('Scout')
register('Drover')

//! expect: standing bar-Farrier
//! expect: gambler:Scout right-Scout
//! expect: dealer:Drover left-Drover
