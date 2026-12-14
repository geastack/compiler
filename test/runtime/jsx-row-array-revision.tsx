//! compile-only
import { Component, Store } from '@geastack/core'

type Word = { id: string; text: string }
type Row = { id: string; title: string; words: Word[] }

class Feed extends Store {
  rows: Row[] = [
    { id: 'a', title: 'First', words: [] },
    { id: 'b', title: 'Second', words: [] }
  ]

  fill(index: number) {
    const row = this.rows[index]!
    row.words = [{ id: row.id + 'w0', text: 'hello' }]
  }

  grow() {
    this.rows.push({ id: 'c', title: 'Third', words: [] })
  }
}
const feed = new Feed()
class Screen extends Component {
  template() {
    return (
      <view>
        {feed.rows.map((row) => (
          <view>
            <text>{row.title}</text>
            <view>
              {row.words.map((word) => (
                <text id={word.id}>{word.text}</text>
              ))}
            </view>
          </view>
        ))}
      </view>
    )
  }
}
const tree = <Screen />
feed.fill(0)
feed.grow()
void tree
