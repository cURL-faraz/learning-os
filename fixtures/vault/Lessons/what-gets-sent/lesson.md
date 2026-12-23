---
id: what-gets-sent
title: What gets sent?
summary: Compare texts, and see a history grow.
timeBox: 5
difficulty: 1
outcome: You can say why a long chat sends so many tokens.
sources:
  - id: sample-docs
    title: "Sample docs: tokens"
    kind: docs
    url: https://example.com/tokens
---

## Everything is counted

A model reads tokens. This lesson counts them in two places.

## The same words, twice

Both sentences ask for the same thing. Look at the counts, then paste a pair of your own.

```los:scene
type: compare-texts
props:
  texts:
    - label: English
      text: "Please close the window."
    - label: Persian
      text: "لطفاً پنجره را ببند."
```

## A history that grows

An agent makes 10 calls. Each one adds 1,000 tokens, and each one sends all that came before. Move the sliders.

```los:scene
type: history-cost
props:
  calls: 10
  tokensPerCall: 1000
  shortTokensPerCall: 300
```
