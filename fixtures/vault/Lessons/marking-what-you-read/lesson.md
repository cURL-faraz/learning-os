---
id: marking-what-you-read
title: What stays with you when you read a long text with a pen in your hand?
summary: A made-up lesson with texts as long as real ones.
timeBox: 15
difficulty: 1
outcome: You can say which words of a text are worth a mark.
keyPoints:
  - Read the whole paragraph first, and only then choose the few words that say what it said.
  - An example is worth a mark when you could tell it to a friend without the page in front of you.
  - More than three marks on a page is a sign that you have not chosen yet, so take the weaker ones away.
  - In a plain text file, `==two signs==` around the words do the same as a marker on paper.
sources:
  - id: sample-handbook
    title: The Sample Handbook
    kind: book
---

## Read a paragraph to its end before you decide which of its words to keep

A reader with a pen marks too much on the first page. Every line looks new, so every line looks important. After ten pages the colour is everywhere, and it says nothing any more.

A better habit is to **read the whole paragraph first**, and only then to look back. What did it say? Mark `that thing`, and leave [the rest of the page](https://example.com/rest) as it was.

- The main idea is often in the first line or the last.
- An example counts when you could tell it to a friend.

### Under the hood

The effect of marking on memory is small. The choice of what to mark is what does the work, because it makes you ask what the paragraph said.

```python
def worth_a_mark(line, paragraph):
    return line in main_ideas(paragraph) and not already_known(line) and len(line) < 200
```

## A queue at the back of the shop shows why the order of the marks matters too

Think of your marks as people in a queue. The first mark is served first when you come back, and the last mark waits for its turn. With three marks on a page you reach all of them. With thirty you leave before the end of the queue.

```los:board
id: queue-flow
```

So count your marks when you turn the page. If there are more than three, ask which of them you would keep if you had to pay for each one, and take the others away again.

## Type a line with two spaces in it and see that every small sign has its place

A mark belongs to its words and not to a place on the page. When somebody adds a line at the top, the words move down and the mark has to move with them. That is why it helps to know exactly which characters you chose.

```los:scene
type: tokenizer
props: { text: "  two  spaces " }
```

Look at the pieces above. A space is a character like all others, and it can belong to the word after it. Leave it out and you have marked something else.

## همین کار را با یک متن فارسی هم می‌شود کرد و جهت متن فرقی نمی‌کند

صف یعنی `queue` و هر کس زودتر بیاید زودتر می‌رود. اگر چند جمله را پشت سر هم بخوانید، می‌بینید که فقط یکی از آن‌ها حرف اصلی را می‌زند و بقیه آن را توضیح می‌دهند.

پس اول تا آخر بخوانید و بعد **همان یک جمله** را رنگ کنید. فردا که برگردید، همان جمله کافی است تا بقیه را به یاد بیاورید.

| Word | Persian |
|---|---|
| queue | صف |
| mark | نشانه |
