export function layer(): HTMLElement {
  const found = document.getElementById('panel')
  if (!found) throw new Error('Missing panel')
  return found
}
