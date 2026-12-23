---
id: playing-with-spaces
title: What can a space do?
summary: Small experiments with a tokenizer.
timeBox: 5
difficulty: 1
outcome: You can say what a space in front of a word changes.
sources:
  - id: sample-docs
    title: "Sample docs: tokens"
    kind: docs
    url: https://example.com/tokens
---

## Make it one token

This word is 3 tokens. Add one character to make it 1 token.

```los:scene
type: tokenizer
props:
  text: "mushrooms"
  goal:
    text: " mushrooms"
    message: "The space in front is part of the token."
    spaceHint: "Close. Use one space, right at the front."
```

## Any two tokens

Find a text that is 2 tokens.

```los:scene
type: tokenizer
props:
  text: "mushrooms"
  goal: { tokens: 2, message: "There are many such texts." }
```

## Watch the pieces join

A tokenizer starts with the single characters of a word, then joins two neighbours at a time, again and again, until no pair is left to join.

```los:scene
type: tokenizer
props: { text: "shopkeeper", view: merges }
```

## Guess first

How many tokens is each of these? Guess, then check.

```los:scene
type: tokenizer
props:
  text: "My own text"
  guesses:
    - label: Six spaces
      text: "      "
      explanation: "Spaces in a row share one token."
    - label: A time
      text: "12:45"
      explanation: "The sign between the numbers is a token of its own."
    - label: Three words
      text: "queue queue queue"
```
