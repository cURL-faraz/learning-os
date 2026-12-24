# Spec 2: the full learning loop

## Problem

A lesson can be read and its exercise run, but what the learner thinks on the way is lost: doubts, important sentences, earlier tries, the reason a solution works. Asking means leaving the page and copying text by hand.

## Solution

While reading, the learner marks text, parks a question, or asks it. While coding, they see their earlier attempts and can walk through the solution line by line. Afterwards one cheat sheet per lesson is already there, in the app and in Obsidian. No copying between tools.

## User stories

**Workspace**
1. Beside the editor I switch between Description, Theory, Solution, Attempts and Notes without losing my code.
2. Theory shows the text of the lesson's earlier steps, so I need not leave the exercise.
3. Attempts lists my runs with time and result. I open one, read its code, and can put it back in the editor.
4. I walk through the solution, or my own code, one line at a time, back and forth, and see the line, the call stack, the variables, and what just changed.

**Reading**
5. I select text and highlight it in one of a few colours, each with a meaning and a name.
6. After any paragraph I can mark "I stopped here". The lesson opens there next time.
7. A small map in the margin shows where my marks are and takes me to them.
8. One key, `p`, or one button parks a question about the selected text or the step. I am back in the lesson at once.
9. I select text and press Ask. Telegram opens with my question and its place typed in. I press Send there myself.
10. An answer appears beside the paragraph it belongs to.
11. After a lesson is edited my marks stay on their text. One whose text is gone is kept and shown as such.

**Notes**
12. Each lesson I started has a cheat sheet that writes itself: key points, my highlights, my questions with answers, what I got wrong and why, exercise solutions I passed.
13. I add my own words to it.
14. I search all notes, and print one on paper.
15. My notes appear in Obsidian. What I write in `Notes/Mine/` appears in the app.

## Decisions

**Modules:** `marks` (anchors, highlights, stop marks), `questions` (parked questions, answers, answer provider), `notes` (cheat sheet from what is saved; pure), `sync` (writes to the two private repos). `runner` gains the trace.

**Anchors** (ADR 10). A mark names its step by title and its text by quote, not by position.

**Highlight meanings**, fixed: Key idea, Example, Confusing. Colour, name and an icon or pattern. "Confusing" offers to park a question.

**Ask.** Every question is saved as a parked question first, so none gets lost. Then the answer provider is asked. The first provider is Telegram: a link that opens the chat with the text typed in, and a Copy button for when it does not. The app has no bot token, sends nothing and reads no chat. The chat's name is a setting (`ASK_TELEGRAM_CHAT`), never in this repo. Without it, only Park it shows. An API provider comes later behind the same interface, when the learner has chosen one.

**Cheat sheet.** Put together by code from the lesson and the learner's data. No model is called. Lessons get an optional header field `keyPoints`: 3 to 7 short sentences.

**Sync** (ADR 11). The app writes `Notes/Auto/` in the vault and `due.json` in the exchange, and reads `Notes/Mine/` and `questions/`. Everything works without it.

**Trace.** Runs in the same sandbox as the tests (ADR 8), records up to a fixed number of steps, and shows values as short text. A run that is too long says so and shows what it has.

## Not in this spec

Quizzes from the exchange, timed review, stats, answers from an API, roadmap creation, `Draw it yourself`.

## Tests

Each module through its `index.ts`. In the browser: highlight, reload, still there; park with the keyboard; stop mark resumes; fail, pass, open an attempt, step through; the cheat sheet has all of it; print view. Phone, both themes and axe for each new surface.
