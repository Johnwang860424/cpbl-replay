# Coding standards

Read during review. What the type check and the build catch is left out.

- **Dimensions of the field have one home**: `web/src/outline.ts` for the ground plan, shared by the page and Blender, and `web/src/diamond.ts` for bases, mound and positions. Everything else, `tools/` included, imports them.
- **Dense one-line code is the house style.** Review what it does and leave its layout as it is.
- **Comments are checked against the code.** For every line changed, read the comments on it and on whatever it calls or feeds: each still has to be true, units included.
- **The parts of a scene do not import the module of the scenes** (`web/src/stage.ts`), not even a type: footwork, swing, catcher, umpire and the like are each handed the players and times they need. What they share has small modules of its own, such as `maths.ts`, `flight.ts` and `pitchtypes.ts`. Only the scenes themselves (`play.ts`, `quiet.ts`), what puts them together (`atbat.ts`, `main.ts`) and what shows them (`director.ts`, `panels.ts`) import it.
- **Names the checks read stay**: `tools/` reads fields of scenes, players and `__dbg`, private ones included. Keep each name readable on the object the tools read it from, or change the tools in the same commit.
