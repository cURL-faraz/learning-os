# 9. A lesson is done when its exercises and questions are dealt with

A lesson used to be done at its last step once each exercise had passed or had its solution opened. Its questions did not count. So it could say "Lesson done" with failing tests and no answers.

**The rule.** A lesson is done when all of these hold:

- its last step was seen,
- each exercise has passed or was skipped with "Skip for now",
- each question was answered once, right or wrong.

An opened solution is still saved, but it finishes nothing. The rule is checked in one place, `record` in `src/progress/lessons.ts`, at each thing the learner does.

**Done is for ever.** The moment is saved in `lesson_progress.done_at` and never taken back: not by this change, not by an edit of the lesson, not by a later wrong answer. So a done lesson can have things in it that were never done. Its summary says so ("not passed yet", "not answered").

**Skips** have a table of their own, `skipped_exercise`, with one row per exercise. A pass undoes a skip when it is read; the row stays. The migration only adds the table.

**To review** is worked out from what is saved, and stored nowhere:

- questions whose latest answer is not "Got it", judged by the question as it is now,
- exercises that were skipped, or whose solution was opened before they passed, and that have not passed since.

This covers every started or done lesson that can be opened. An exercise can be left in its lesson and to review at the same time, when its solution was opened. Review never sends the browser an earlier answer or how it went.

Why not a list of its own: it could disagree with the answers and attempts it comes from. Why no dates yet: timed repetition comes with quizzes, and can be worked out from the same rows.
