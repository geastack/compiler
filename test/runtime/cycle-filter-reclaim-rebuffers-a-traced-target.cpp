// A full collection filters its roots before it builds the trial graph, and
// that filter reclaims a bare self-loop by running its destructor. The
// destructor's releases can dip an object no root names -- buffering it with
// `cycleBuffered` set, in the dip cache or the candidate list -- and the graph
// then reaches that object through an edge from a root. `Graph::add` reads the
// bit as "already a node of this graph" and took the flag word for the node's
// index: a young object's bit alone read as node 0 (a wrong incoming count), a
// mature one's as an index far past the graph (a load fault). The ESP32 Home
// firmware hit it collecting an unloaded program's class method states.
//
// The collector now folds whatever the filter buffered back into the roots
// before it indexes anything, so the shared object is traced as a node of its
// own and survives on its outside owner while the garbage around it is freed.
#include "gea_runtime.h"
#include <cassert>

struct Node {
  static inline int live = 0;
  gea::Ref<Node> next;
  gea::Ref<Node> prev;
  gea::Ref<Node> other;
  Node() { ++live; }
  ~Node() { --live; }
  friend void geaTraceRefs(const Node& value, gea::detail::RefVisitor& visitor) {
    gea::detail::traceRefs(value.next, visitor);
    gea::detail::traceRefs(value.prev, visitor);
    gea::detail::traceRefs(value.other, visitor);
  }
};

static gea::Ref<Node> sentinel() {
  auto head = gea::makeRef<Node>();
  head->next = head;
  head->prev = head;
  return head;
}

static void testSharedTargetBufferedByTheFilterIsTracedAsItsOwnNode() {
  // Never dipped before the collection, so no root names it.
  auto shared = gea::makeRef<Node>();

  // A garbage two-node cycle whose first node points at `shared`.
  auto a = gea::makeRef<Node>();
  auto b = gea::makeRef<Node>();
  a->next = b;
  b->next = a;
  a->other = shared;

  // A bare self-loop that also holds `shared`: the roots filter reclaims it,
  // and its destructor's release of `other` is the dip that buffers `shared`.
  auto loop = sentinel();
  loop->other = shared;

  a = {};
  b = {};
  loop = {};
  assert(Node::live == 4);

  gea::detail::collectReferenceCycles(/*full=*/true);
  assert(Node::live == 1);
  assert(shared->other.get() == nullptr);

  shared = {};
  gea::detail::collectReferenceCycles(/*full=*/true);
  assert(Node::live == 0);
}

static void testRepeatedCollectionsStayConsistent() {
  for (int round = 0; round < 8; ++round) {
    auto shared = gea::makeRef<Node>();
    auto a = gea::makeRef<Node>();
    auto b = gea::makeRef<Node>();
    a->next = b;
    b->next = a;
    a->other = shared;
    auto loop = sentinel();
    loop->other = shared;
    a = {};
    b = {};
    loop = {};
    gea::detail::collectReferenceCycles(/*full=*/true);
    assert(Node::live == 1);
    shared = {};
    gea::detail::collectReferenceCycles(/*full=*/true);
    assert(Node::live == 0);
  }
}

int main() {
  testSharedTargetBufferedByTheFilterIsTracedAsItsOwnNode();
  testRepeatedCollectionsStayConsistent();
  return 0;
}
