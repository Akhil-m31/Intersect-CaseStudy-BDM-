# AI usage

## Tools and what they did
**Claude (claude.ai chat)**
- Helped with the architecture and wrote the build prompts for Antigravity.
- Built an early single-file prototype.
- Later worked directly on the codebase: review, bug fixes, smaller shop cards, month boxes, phone layout, chart labels.

**Antigravity (agent)**
- Built the app from those prompts: Python server, SQLite loading and cleaning, ranking, BDM and manager screens, visit flow and simulated owner code, tests.
- Redid the UI over several rounds: layout, grey glass style, font, list and grid views, line charts.

**My part:** Planned and decided the major architecture, ran the app, checked screens on laptop and phone, rejected designs I didn't like and decided what to change.

## Where the AI was wrong
**Invented visit evidence.** The Antigravity build pre-filled the shop's own coordinates as the BDM's location, so a visit without GPS saved as 0 m from the shop. Duration was also pre-filled as 15 minutes. The point of the tool is a trustworthy record, so this was serious. Distance now says No GPS when there is no GPS and duration is timed.

**Caught by me on screen:** the sidebar scrolled away with the page, and the top priority card showed an empty pair of quotes where the opening line should be.

## Limits
The owner confirmation is simulated: the code is sent to the same device.
