// Copying an indexed spread retains live structural views in creation order.
interface Cell {
  value: number | boolean | string | null | undefined
}
type Cells = Record<string, Cell>
function film(lighting: Cells) {
  const uniforms: Cells = { ...lighting, grade: { value: 1 }, texture: { value: null } }
  console.log(Object.keys(uniforms).join(','), uniforms.sun!.value)
  uniforms.sun!.value = 42
}
const first = { value: 7 }
const lighting: Cells = { sun: first }
film(lighting)
console.log(first.value)

//! expect: sun,grade,texture 7
//! expect: 42
