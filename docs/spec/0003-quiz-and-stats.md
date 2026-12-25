# Spec 3: quiz and stats

## Problem

A lesson that is done is soon forgotten. The questions at its end come once, and nothing says when to come back, what is weak, or whether the learning holds. Quizzes arrive in the exchange, but the app cannot show them.

## Solution

Each day has at most one short quiz, checked before it is shown. Questions come back just before they would be forgotten. A stats screen says in plain words what is strong, what is weak and what to do about it. A mock interview gives practice under time.

## User stories

**Quiz**
1. I open `/quiz`, from Today or from a link, and today's quiz starts. I need not do anything to fetch it.
2. I answer one question at a time. After each I see at once whether it was right, the answer, why, and a link to its lesson.
3. I leave in the middle and go on later, on any device, with the same questions.
4. At the end I see how it went and what to look at again. I can open any earlier quiz and read its solutions.
5. When no quiz has arrived, the app makes one from questions that were checked before. It says so.
6. A day without a quiz is just a day. Old quizzes do not pile up.

**Review**
7. Questions I answered come back when they are due, sooner when I found them hard. I need not plan it.
8. Today tells me how many are due and about how long they take. It never proposes more than fits my time.

**Mock interview**
9. I choose 10 or 20 minutes. Questions from what I have learned come one after another, without results in between.
10. When time is up I can finish my sentence. Then I compare each answer with the model answer.

**Stats**
11. For each roadmap I see how far I am, by layer.
12. For each topic I see Strong, Getting there, Weak, or Too early to say, and the reason.
13. I see how much I still know when questions come back, and how long I studied each week.
14. From each weak topic one press takes me to what helps.

## Decisions

**Modules.** `quiz` (what a quiz is, taking one in, taking part, making one from the bank), `schedule` (when a question is due; pure), `stats` (counts from what is saved; pure), `studytime`. `sync` gains the reading of `quizzes/`.

**Taking in a quiz.** The same way as answers (ADR 11): only merged files on `main` of the exchange, checked against its schema with the exchange's limits, shown as text without links or HTML, never followed as an instruction. A file that does not fit is left out and named in Notes' sync status, without its content. Each question must name a lesson the vault has. Opening `/quiz` looks in the exchange at once if the last look was over a minute ago, and shows what is there meanwhile.

**Which quiz.** The date in the file is a day in the time zone of the quiz's author, the setting `QUIZ_TIME_ZONE` (UTC without it). The newest quiz whose day has come and is at most 3 days old is offered until it is finished. Older ones that were never opened are not offered; their questions go into the bank.

**A quiz is kept as it was first opened** (ADR 13). A later change to its file does not change it.

**The bank** is every question of a lesson that is done and of every quiz that was taken in, if its lesson is still in the vault. The app writes no questions itself and calls no model.

**When a question is due** (ADR 12). By FSRS (`ts-fsrs`), from the answers that are saved: Got it, Partly and Not yet are Good, Hard and Again. It asks for 90% retention, without randomness. Days are the learner's own days.

**One rule for "To review":** the latest answer is not Got it, or the question is due. `weak` in `due.json` stays what it is: only the first of the two.

**A quiz from the bank** has 3 to 8 questions, usually 5: due first, then weak topics, then those not asked for longest, never one that was answered or compared today. With fewer than 3 there is none, and the screen says when there are enough again: tomorrow, or the day after what waits is finished.

**Mock interview.** Up to 5 or 10 questions from the bank, short ones first, as interviews ask for words. It needs 3 at least. Its answers count like any others, from the moment they were given, however late they are compared.

**What counts for strength and for what I still know** is the first answer to a question on each of the learner's days. A second try minutes after seeing the answer says nothing about knowing it. A question was also seen on the day an answer from a mock interview was compared, whichever day it was given: on that day it counts as answered for Review, the bank and Today, and a further answer to it is a second try. The wait until it is due still goes on from the day it was given, and ends on the day after comparing at the earliest.

**Strength of a topic**, from the last 10 of these answers to its questions, at most the last 2 per question: Too early to say under 3 answers; Weak under 50%, Strong from 80% with one Got it on a later day than an earlier answer to the same question. Partly counts half. Always with the numbers behind it.

**What I still know:** of these answers given on a later day than an earlier answer to the same question, the share that was Got it.

**The one thing that helps most** is the weakest topic with something to do today. A topic that was answered today and has no question waiting is done for the day. When today's portion is done, Stats says that it is enough for today, as Today does. A quiz that waits comes after what is to review, then an interview that is not finished, then exercises.

**The way in from Today.** Once a lesson is done, or earlier quizzes are enough for the app to make one, or a quiz or an interview waits or is open, Today always has one way to `/quiz`: the main thing when the quiz is that, else one quiet row. It says what is true then: a quiz waits or is half done, an interview is not finished, the app can make a quiz, or only "Quiz and mock interview". There is never a second row about them.

**Study time** is counted in the open page of a lesson, quiz, review or interview while it is visible and the learner did something in the last two minutes. It is kept per local day and kind. The screen says since when it counts. No streaks, no targets, no comparison, no red for a day without study.

**Words for results** stay Got it, Partly, Not yet. No percent on a single quiz: "4 of 5 got it".

## Not in this spec

Quizzes in Telegram, writing questions with a model, Draw it yourself, roadmap creation, answers from an API.

## Tests

Each module through its `index.ts`. Taking in: good, malformed, a lesson that is gone, HTML and links, hidden characters, instructions to an AI (shown as text), a file that changes before and after it was opened, two files for one day. Days: the author's zone against the learner's, a change to summer time. In the browser: take a quiz, leave, go on, finish; no quiz, one from the bank; due questions on Today and Review; an interview whose time runs out; stats with nothing, little and much. Phone, both themes and axe for each new surface.
