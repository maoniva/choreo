# Prototype: the sidebar and the progress bar (issue #73)

Throwaway, on the branch `prototype/sidebar` only. `npm run prototype` serves it on http://127.0.0.1:4754 over stand-in data (`test/browser/prototype.ts`).

`?list=` a Needs first, b By workspace, c By day, d Own choice. `?bar=` a Under the header, b On the tabs, c In the header. `?theme=` auto, light, dark.
The code is in `web/src/prototype`, and `test/browser/prototype-shots.ts` takes the pictures.

The owner chose list b and bar c, which open without a choice in the address, and asked for these changes to them: no workspace switcher, New project as a
small plus in a bar at the bottom, in line with the usage meter, a line between projects, workspace headings that stay while their projects scroll by, no workspace on each project, the
link to T3 Code in the Thread tab and not in the header, the bar over all of the header's room, and the counts below the title too. `chosen-*.png` show it and `test/browser/prototype-chosen.ts` checks it. The other
pictures are from before.
At the end the dark colours became a little stronger again and the bars, in the header and in the list, a little thicker.
