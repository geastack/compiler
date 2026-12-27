export {}
class Image {
  id = 0
}
async function load(id: number) {
  const image = new Image()
  image.id = id
  return image
}
async function tuple(enabled: boolean) {
  const [first, second, third] = await Promise.all([load(1), load(2), enabled ? load(3) : null])
  console.log(first.id, second.id, third?.id, third === null)
}
async function run() {
  await tuple(true)
  await tuple(false)
}
void run()
//! expect: 1 2 3 false
//! expect: 1 2 undefined true
