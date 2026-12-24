# 10. A mark finds its place by quote

A highlight, a stop mark or a parked question belongs to a piece of a lesson's text. Lessons are edited in Obsidian, so a position such as "paragraph 3, character 40" would soon point at other words.

A mark stores the lesson id, the step's title, the quoted text, and some text before and after it. It is found again by that quote: first in its step, with the text around it deciding between equal quotes, then in the whole lesson, for steps that were renamed or split. Quotes are compared without regard to white space.

A mark that is not found is never deleted and never guessed onto other words. It is listed as "its text has changed", with its quote.

Why not ids in the lesson files: they would clutter what is written by hand in Obsidian, and vanish when a paragraph is rewritten.
