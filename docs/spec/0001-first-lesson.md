# Spec 1: one real lesson, live

## Problem

The learner wants to become an agentic AI engineer. They learn by doing and by seeing internals, but too much detail leads to procrastination, and earlier tooling needed manual handoffs. Available time varies a lot from day to day.

## Solution

A private web app. The learner opens **Today**, says how much time they have, and presses one Start button. They land in a short visual **lesson**, do one **exercise** in the browser, and see progress on an isometric **roadmap**. Lessons come from the private **vault**.

## User stories

1. As the learner, I log in with GitHub and nobody else can.
2. I pick 10, 25, 50 or 90 minutes and see one suggested session with one Start button.
3. I see why this session was chosen, in one line.
4. I can change my time choice without losing anything.
5. If I stopped mid-lesson, Today offers to resume exactly there.
6. After missed days I see a normal plan, with no guilt wording and no streak.
7. I see the roadmap as a winding isometric path of layers and nodes.
8. I switch between Job-ready and Deep.
9. I open a node to see contents, time box, difficulty, demand, and a Start or Resume button.
10. Nodes without a lesson yet are clearly "coming", not broken.
11. I tell lesson status apart by icon and text as well as colour.
12. I move through a lesson with Next, Previous, the step rail, or arrow keys.
13. Each step shows one short idea and at most one visual.
14. I open "Under the hood" when I want depth, and see its reading time first.
15. I see the source with book, chapter and page.
16. A board reveals stage by stage as I press Next, and I can open its whole map at any stage.
17. A scene lets me change something and see the effect.
18. I write Python, run the tests, and see which failed and why.
19. I get hints one at a time, and can always open the solution.
20. An endless loop in my code can be stopped without reloading.
21. Finishing a lesson updates Today and the roadmap.
22. It works on a phone, by keyboard, in dark and light themes, and with reduced motion.
23. I edit a lesson in Obsidian and the app shows the change.

## Decisions

**Modules** (each a small public interface): `content` (schemas, parser, content source), `boards` (model, generator, checker, viewer), `scenes` (isometric kit and scene registry), `runner` (Python in a web worker), `progress` (attempts, step position, completion), `planner` (chooses a session from time, progress and roadmap; pure), `auth` (access guard), `db`.

**Vault layout**

```
Roadmaps/<roadmap-id>.yaml
Lessons/<lesson-id>/lesson.md
Boards/<board-id>.board.yaml        source
Boards/<board-id>.excalidraw        generated
Boards/<board-id>.light.svg|.dark.svg  generated
```

**Lesson format**

~~~markdown
---
id: what-is-a-token
title: What is a token?
summary: One sentence a learner reads before starting.
timeBox: 25            # minutes
difficulty: 1          # 1 to 3
outcome: What the learner can do afterwards.
sources:
  - id: hands-on-llms
    title: Hands-On Large Language Models
    kind: book         # book | docs | paper | article
    url: https://…     # optional
---

## Step title

Core text. Markdown. Kept short; the checker warns above 90 words.

```los:board
id: token-pipeline
```

### Under the hood

Folded text. Reading time is computed.

### Source

- hands-on-llms, chapter 2, p. 38

## Another step

```los:scene
type: tokenizer
props: { text: "unbelievable" }
```

## Write it yourself

```los:exercise
id: merge-pair
title: Merge one pair
prompt: …
starter: |
  def merge(tokens, pair): ...
tests:
  - name: merges a repeated pair
    code: |
      assert merge(["a","b","a","b"], ("a","b")) == ["ab","ab"]
hints: ["…", "…"]
solution: |
  …
```
~~~

The header may also hold Obsidian's `tags` and `aliases`; the app ignores them.

Every step in a lesson has its own title. The learner's place is saved by title, so the checker reports one that is there twice.

A `los:question` block shares its schema with quizzes:

```yaml
id: token-input
kind: single            # single | multiple | short
prompt: …
options: [A, B, C]      # not for short
answer: B               # exact option text; a list for multiple; a model answer for short
explanation: …          # always shown after answering
nodes: [tokens]         # roadmap nodes this question gives evidence for
```

Questions inside a lesson are recall practice. The learner answers, then sees the explanation. For `short` they write first, compare with the model answer, and rate themselves (got it, partly, not yet). Answers are saved, but a wrong answer never blocks finishing the lesson.

**Tokenizer scene.** Uses `o200k_base` and names it on screen. The learner can edit the text. Leading, trailing and repeated spaces are kept and drawn as visible marks, because lessons teach with them. Props: `text`. Right-to-left text displays correctly.

**Roadmap format**

```yaml
id: agentic-ai-engineer
title: Agentic AI Engineer
layers:
  - id: how-llms-work
    title: How LLMs work
    nodes:
      - id: tokens
        title: Tokens
        lesson: what-is-a-token   # optional; without it the node is "coming"
        depth: job-ready          # job-ready | deep
        minutes: 25
        difficulty: 1
        demand: 0.6               # optional, 0 to 1
        requires: []              # node ids
```

**Progress rules.** A lesson is `new`, `started` or `done`. It is done when the learner has seen the last step, every exercise has a passing attempt or was skipped, and every question was answered once (ADR 9, which replaced the first rule). Skipped exercises, solutions opened before passing and answers that are not "Got it" come back in review. Progress belongs to lesson ids, so a shared node counts in every roadmap.

**Planner rules.** Resume a started lesson first if its remaining time fits; otherwise the first unlocked node whose time box fits; otherwise offer the smallest useful part of the next lesson, by steps. Pure function with the reason as output.

**Boards.** Black hand-drawn lines on white, colour only with meaning (green input/result, pink LLM or agent, red system boundary, orange loop, blue monitoring), ellipse = agent, diamond = decision, cylinder = store. Text sizes 16, 20, 28 only. Arrows are labelled. Dark theme inverts paper and ink and keeps meaning.

**Look.** Navy dark theme from the learner's energy presentation, with a light theme. IBM Plex Sans and Mono. Cyan is focus and the primary action.

## Testing

Test from outside each module's interface. Seams: parse a lesson text → lesson or named errors; board description → elements, SVG and checker report; planner input → session; progress events → status; HTTP and pages → access guard. Browser tests cover login refusal, a full lesson, a failed then passed exercise, and resume.

## Out of scope here

Highlights, Ask, Park it, notes, the midday quiz and review, stats, roadmap creation screens, line-by-line tracing. They follow in later specs.
