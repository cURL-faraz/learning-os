# 13. A quiz stays as it was opened

Quizzes come from files in the exchange, and lesson questions from the vault. Both can be edited or removed. Results, solutions and an interrupted quiz must still make sense afterwards.

So the app saves the whole quiz, questions and answers included, when it is first opened. From then on the saved copy is what the learner sees. Before that, a corrected file simply replaces the earlier one, and a file that is gone takes its quiz with it. A correction that is refused changes nothing.

Answers are saved where all answers are, with the quiz they were given in. The bank takes a question from the vault or from the newest copy of its quiz.

A quiz that the app makes from the bank, and a mock interview, are saved whole when they are made. Each question says if it came from a lesson or from a quiz. So a question of a quiz that was never opened stays to review once the bank asked it, even when its file is changed or gone.

A mock interview has a table of its own, `interview`, because it keeps what a quiz has no place for: when it began, and answers that wait to be compared. Each becomes an ordinary answer once the learner has compared it.

The text of a quiz is private like a lesson: it is in the database and the exchange, never in this repo.
