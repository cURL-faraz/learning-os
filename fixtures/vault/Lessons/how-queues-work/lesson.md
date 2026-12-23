---
id: how-queues-work
title: How does a queue work?
summary: The first one in is the first one out.
timeBox: 10            # minutes
difficulty: 1
outcome: You can say why a queue is fair, and take the next item from one in Python.
sources:
  - id: sample-handbook
    title: The Sample Handbook
    kind: book
  - id: sample-docs
    title: "Sample docs: queues"
    kind: docs
    url: https://example.com/queues
---

## Wait your turn

A **queue** serves whoever came first. Things join at the back and leave from the front.

```los:board
id: queue-flow
```

### Under the hood

A list can act as a queue, but taking from its front moves every other item:

```python
items = ["a", "b"]
first = items.pop(0)   # moves "b"
```

### Source

- sample-handbook, chapter 2, p. 38
- sample-docs, the `deque` page

## Spaces count

Type into the box. The word ` queue` with a space in front is not the same as `queue`.

```los:scene
type: tokenizer
props: { text: "  two  spaces " }
```

Then look at the marks between the words.

### Source

- sample-docs

## The same idea in Persian

صف یعنی `queue` و هر کس زودتر بیاید زودتر می‌رود.

| Word | Persian |
|---|---|
| queue | صف |
| front | جلو |

## Write it yourself

```los:exercise
id: take-next
title: Take the next item
prompt: |
  Write take_next(items). It returns the first item, or None when the list is empty.

  Example: take_next(["a", "b"]) returns "a".
starter: |
  def take_next(items):
      # Your code here
      return ...
tests:
  - name: returns the first item
    code: |
      got = take_next(["a", "b"])
      assert got == "a", f"Expected 'a', but got {got!r}"
  - name: gives None for an empty list
    code: |
      assert take_next([]) is None
hints:
  - "An empty list counts as false in an if."
  - "items[0] is the first item."
solution: |
  def take_next(items):
      if not items:
          return None
      return items[0]
```

## Check yourself

```los:question
id: queue-order
kind: single
prompt: Three people join a queue. Who leaves first?
options:
  - The one who came first
  - The one who came last
answer: The one who came first
explanation: A queue is first in, first out.
nodes: [queues]
```

```los:question
id: queue-examples
kind: multiple
prompt: Which of these are exactly four characters long?
options:
  - "wait"
  - "  go"
  - "queue"
answer: ["wait", "  go"]
explanation: The two spaces in front of "go" count as characters.
nodes: [queues]
```

```los:question
id: queue-fair
kind: short
prompt: Why does a queue feel fair?
answer: Nobody can be overtaken, because the order of leaving is the order of joining.
explanation: A good answer mentions that joining order decides leaving order.
nodes: [queues, stacks]
```
