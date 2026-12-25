# Glossary

One term per concept. Use these words in code, UI, tests and prompts.

| Term | Meaning | Don't say |
|---|---|---|
| **Learner** | The one person who uses the app | user, student, account |
| **Roadmap** | An ordered path of layers towards a goal | course, curriculum, track |
| **Layer** | A named group of nodes in a roadmap | module, chapter, section |
| **Node** | One topic on a roadmap; points to at most one lesson. Two roadmaps may share a node | item, topic card |
| **Depth** | Which nodes are shown: `job-ready` or `deep` | mode, level |
| **Tree** | An outline file the learner supplies as a source for a roadmap | syllabus, import file |
| **Lesson** | One node's teaching content, made of steps | article, page |
| **Step** | One short idea in a lesson, with at most one visual | slide, section |
| **Scene** | An animated or interactive HTML/SVG visual | animation, demo, viz |
| **Board** | A hand-drawn style diagram generated from a board description | diagram, whiteboard, drawing |
| **Stage** | One reveal increment of a board. On the screen it is called a scene ("Scene 1 of 6"); code, tests and commits say stage | frame, build |
| **Core / Under the hood / Source** | The three reading layers inside a step | basic/advanced, appendix |
| **Exercise** | A coding task with tests, hints and a solution | problem, challenge |
| **Workspace** | An exercise on its step: the task, theory, solution and attempts in tabs, with the editor and its results beside them, or below them on a phone | IDE, playground |
| **Attempt** | One run of an exercise's tests by the learner | submission |
| **Skipped** | An exercise the learner left with "Skip for now". A pass undoes it | failed, ignored |
| **Done** | A lesson whose last step was seen, with each exercise passed or skipped and each question answered. It stays done | complete, finished |
| **Left** | What still holds a lesson back from being done | missing, incomplete |
| **Got it / Partly / Not yet** | The three results of an answer | correct/wrong, score |
| **To review** | Questions whose latest answer is not "Got it" or that are due, and exercises skipped or opened and not passed since. The **Review** screen shows them | mistakes, backlog |
| **Visit** | Opening one step of a lesson from Review. It leaves the saved place as it is (ADR 9) | jump, detour |
| **Due** | A question whose time to come back has come, by FSRS (ADR 12) | overdue, late |
| **Quiz** | A set of 3 to 8 questions served together, at most one a day | exam, test |
| **Bank** | The checked questions of done lessons and earlier quizzes, from which the app makes a quiz | pool, archive |
| **Mock interview** | Questions from the bank against the clock, with results only at the end | exam mode |
| **Strength** | How well a node holds: Strong, Getting there, Weak or Too early to say | mastery, level, score |
| **Study time** | Minutes in which the learner was active in a lesson, quiz, review or interview | screen time |
| **Question** | One item in a quiz | quiz item, problem |
| **Session** | What Today proposes for the time available | plan, sprint |
| **Time box** | The minutes a lesson is meant to take | duration, estimate |
| **Parked question** | A doubt saved for later without leaving the lesson | todo, flag |
| **Ask** | Park a question and hand it to the answer provider at once | chat, prompt |
| **Mark** | What the learner put on a lesson's text: a highlight, a stop mark or a parked question | annotation |
| **Highlight** | Marked text with a meaning: Key idea, Example or Confusing | selection |
| **Stop mark** | "I stopped here" after a paragraph. One per lesson; the lesson opens there | bookmark |
| **Quote** | The marked text as saved, with some text around it, to find it again (ADR 10) | position, offset |
| **Trace** | The recorded steps of one run, shown line by line in the **step-through** | debugger, replay |
| **Cheat sheet** | The page of notes the app writes for a lesson | summary, auto-note |
| **Own notes** | What the learner writes: on a cheat sheet, or in `Notes/Mine/` | comments |
| **Vault** | The private Obsidian repo that owns lessons, boards and roadmaps | content repo, CMS |
| **Exchange** | The private repo where quizzes and answers arrive | inbox, queue |
| **Content source** | Where the app reads vault files from: a folder or GitHub | loader, provider |
| **Answer provider** | Who answers a question asked in the app: Telegram or an API | LLM backend |

"Test" always means an automated test or an exercise's test, never a quiz. "Login session" is always written in full, because "session" means a study session.
