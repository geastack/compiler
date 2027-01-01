export {}
class Panel {
  private readonly layer: HTMLElement
  status = ''
  constructor(layer: HTMLElement) {
    this.layer = layer
  }
  find() {
    const width = this.layer.getBoundingClientRect().width
    const item = this.layer.querySelector('.item')
    return item ? item.getBoundingClientRect().width : width
  }
}

function layer(): HTMLElement {
  const found = document.getElementById('panel')
  if (!found) throw new Error('Missing panel')
  return found
}

const root = layer()
const panel = new Panel(root)
console.log(panel.find())
