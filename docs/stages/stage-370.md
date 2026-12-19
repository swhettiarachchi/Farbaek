# Stage 370: Chat on a short window

Found on 2026-12-19 while checking another change, at 1280 by 800. The owner: "Do this task here".

## What was wrong

A laptop's browser window is often only 600 to 750 pixels high. There, on Chat:

- **The message box was out of sight on a new chat.** It sat under the suggestions and was held in view only on small screens. At 1280 by 800 a person had to scroll before they could type.
- **The list of models and answer styles went above the window.** Its height was limited by the window, not by the room over its button, so "Auto" was cut off and couldn't be reached.
- **The sidebar had no room for the chats.** At 600 high, and on a phone 667 high, their list was 12 pixels tall and the account row fell off the bottom. On a phone held sideways, neither could be reached.

## What changed

- **The message box is always in view.** On a tall window it stays in the middle, under the suggestions. When a window is too short for both, it is held at the bottom. Very short windows and very large text keep their earlier layout.
- **Suggestions take one line each on a shorter laptop window** (under 58rem, 928 pixels): their icon and their name. Everything then fits from about 630 high.
- **A menu is never taller than the room it opens into** (`src/components/chat/menu-place.ts`, tested). A long one scrolls inside. With the iPhone keyboard open it counts from the part of the page that can be seen.
- **The sidebar's places and chats scroll as one on a shorter window** (under 54rem, 864 pixels), and the account stays in view. A soft shade shows while there is more below. On a taller window the places stay put and only the chats scroll, as before.
- **A new browser journey, `chat-short-window`,** holds all three. With each old part put back, it fails at that part.

## Verified

- The whole test suite: 7,149 passed, 20 skipped, none failed. Types and lint are clean. A production build passes.
- All 17 browser journeys pass against that build (56 steps).
- Measured on that build at ten window sizes from 1366 by 600 to 1920 by 1080 and on phones 375 wide, with and without the demo's own notices: the message box is on the screen, and the first and last rows of the list can be reached, at each. Dark was measured and looked at at two of them, on the development server.
- The chat rows' and the account's menus were opened at five sizes on the development server, in the sidebar and in a phone's drawer, upright and sideways.
- The layout check (`pnpm qa:responsive --strict`) passes at 15 of 16 sizes. At 320 wide it remarks on the demo's own notice, which this stage didn't change. Double text size and the accessibility check pass.

## Not verified

- A real iPhone or Android phone, the iPhone keyboard (its arithmetic is tested, not seen), and Safari.
- A workspace with its own long list of chats, projects and the usage bar. The demo has three chats.

No migration and no new dependency.
