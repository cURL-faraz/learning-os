# 9. A lesson is done when its exercises and questions are dealt with

A lesson used to be done at its last step once each exercise had passed or had its solution opened. Its questions did not count. So it could say "Lesson done" with failing tests and no answers.

**The rule.** A lesson is done when all of these hold:

- its last step was seen,
- each exercise has passed or was skipped with "Skip for now",
- each question was answered once, right or wrong.

An opened solution is still saved, but it finishes nothing. What is left and what is to review is said in one place, `readWork` in `src/progress/lessons.ts`. `record` there checks the rule at each thing the learner does.

**Done is for ever.** The moment is saved in `lesson_progress.done_at` and never taken back: not by this change, not by an edit of the lesson, not by a later wrong answer. So a done lesson can have things in it that were never done. Its summary says so ("not passed yet", "not answered").

**Skips** have a table of their own, `skipped_exercise`, with one row per exercise. A pass undoes a skip when it is read; the row stays. The migration only adds the table.

**To review** is worked out from what is saved, and stored nowhere:

- questions whose latest answer is not "Got it", judged by the question as it is now. When a question was edited so that this answer no longer fits it, the saved result counts: it stays to review unless it was "Got it". In a lesson that is not done, such a question is also left to answer again,
- exercises that were skipped, or whose solution was opened before they passed, and that have not passed since.

This covers every started or done lesson that can be opened. An exercise can be left in its lesson and to review at the same time, when its solution was opened. Review never sends the browser an earlier answer or how it went.

**A visit from Review.** Review opens an exercise at its step in the lesson. That is a visit, not work on the lesson. What the learner does there counts, but the saved place stays where it was, and Today goes on with the lesson it would have gone on with. The visit ends when the learner moves in the lesson to the saved place or past it. From then on the place follows them again, also backwards. An answer on Review itself is a visit too.

Why not a list of its own: it could disagree with the answers and attempts it comes from. Why no dates yet: timed repetition comes with quizzes, and can be worked out from the same rows.
