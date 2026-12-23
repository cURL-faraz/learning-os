# Coding standards (for reviewers)

Anything a tool can check belongs in lint, types or CI, not here.

1. **Deep modules.** Each folder under `src/` exposes a small `index.ts`; callers import only that. Flag pass-through layers and helpers with one caller.
2. **Parse at the edge.** Vault files, exchange files, request bodies, environment variables and database JSON go through a Zod schema once, at the boundary. Inside, trust the types. No casts to silence the compiler.
3. **Errors name the fix.** Content errors carry file, line or block, and what to change. No swallowed errors, no silent fallback that hides missing data.
4. **Server decides access.** Every server entry point that reads or writes learner data calls the shared access guard. Hiding a link is not access control.
5. **Tests speak behaviour.** Test through the module's `index.ts`. Flag tests that repeat the implementation, mock our own modules, or assert on internals.
6. **Vocabulary.** Names match `GLOSSARY.md`.
7. **Colour carries meaning.** Components use semantic tokens, never raw hex. Status is never shown by colour alone.
8. **Calm interface.** One primary action per screen. Motion explains a change or is absent, and respects reduced motion. No guilt wording about missed days.
9. **Accessible by default.** Keyboard reachable, visible focus, real buttons and links, labelled controls, 44px touch targets.
10. **Client code is a cost.** Components are server components unless they need interaction. Heavy libraries load on demand.
11. **Comments say why.** Delete the ones that say what.
12. **Public repo.** No private content, personal details or secrets, including in fixtures, screenshots and issue text.
