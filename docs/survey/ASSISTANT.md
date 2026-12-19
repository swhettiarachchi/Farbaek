# Survey Studio's drafting assistant

Talk or type to the plan (stage 195, [ADR 0210](../adr/0210-survey-drafting-assistant.md); stage 363, [ADR 0371](../adr/0371-the-assistant-beside-the-sheet-that-acts.md)). Where the Plan step has room for a column beside the sheet, the assistant is a conversation in that column. On a narrower screen it is a bar along the bottom of the sheet, or above the tab bar on phones. Both are the same assistant with the same rules.

## How an instruction becomes a change

1. **Words.** Spoken words become text in the browser, or the surveyor types. The live caption shows their own words.
   - The words are held for review when the surveyor asks for that, or when a number could be read two ways ("2 to 4", "for", "to").
2. **The local reader** ([`reader.ts`](../../src/core/survey/assistant/reader.ts)) reads what a surveyor says routinely by fixed rules, instantly, free and without AI (the field test of 2026-11-16 put about 170 real instructions through it; all but two read locally):
   - **The view and history:** undo and redo (saying what was undone, or that there was nothing), zoom, the whole sheet, "where is point 12", "show lot B1".
   - **The sheet:** layers, one or several ("hide the walls and fences"); paper, orientation, layout and scale ("A3 landscape at 1:500", "one is to five hundred", "a three" as recognisers write A3, "automatic scale"); the overleaf schedule; bearings and distances on the face.
   - **How words look** (stage 371, [ADR 0380](../adr/0380-the-assistant-changes-how-words-look.md)): "make all point numbers smaller", "increase the title size", "set the dates 2 mm high", "make this narrower", "lean it 15 degrees", "rotate the text to follow the boundary line", "apply this formatting to all descriptions", "use the CAD plan style", "take the lettering from my old plan", "save this as my style". Which words, which change and any figure come from the surveyor's own sentence; nothing here can change what a word says. With nothing picked, "change only the selected text" asks for a pick. A kind the sheet doesn't show is said, and nothing changes.
   - **The picked label:** moved or put back ("nudge it right", "put it back").
   - **The title block:** land name, plan number (with its date), village, district, province, pattu, korale, GN and DS divisions, survey and plan dates, the stated extent, the earlier plan with its date and author, "also called", "now known as". The value is the surveyor's own words, and may come first ("Gampaha district").
   - **Boundaries in the title:** "north by Lot 4 in Plan 1234", or the land first ("a stream on the west"). Never "north arrow", a sentence ("the well is on the west") or a part of the sheet.
   - **Said without commas,** as recognisers usually write speech: a value ends where the next field starts ("village Udugampola district Gampaha"), and the rest must read on its own, or the turn goes to the model. A boundary keeps its own words ("east by a stream and village road"), "and" after a value or a note carries it on, and a plan number that isn't one ("Plan No. 1234 is my own") goes to the model.
   - **Lots:**
     - from picked points ("create the boundary using these survey points"; without a name it asks for one, and never makes one up) or from points said ("lot A from 1, 2, 3, 4");
     - renamed, removed, given a note, or new corners ("change lot B1's corners to 1 2 3 8 7");
     - an adjoining land by side ("the land on the north of lot B1 is …"), asking which leg when two face it ("between 3 and 8").
   - **Lines:** walls, fences, drains and buildings through points, or between two. Never "from 4 to 6", which in a list of points means 4, 5 and 6, and never a plain "line": its layer isn't guessed.
   - **Notes on the plan.**
   - **Divisions:** equal lots ("split lot B1 in half", "subdivide B1 into three"), and an access road or strip along a side ("a 10 ft access road along the eastern boundary of lot B2"). They're handed to the divide panel, and the width or its unit is asked for when it isn't said.
   - **Dictated legs and coordinates,** read by code and handed to the Import step's tables.
   - **Questions the engine answers:** the extent ("what is the extent", in hectares and acres, roods and perches), lot extents, perimeters, the checks, what's missing ("can I approve it", which lists each blocking check), the scale.
   - **Refusals, at once with where each is done:** approving or signing, exports, the coordinate system, moving surveyed points.
   - **Conversation words:** apply, discard, stop listening, save, read it back, go to a step.
   - **Several at once** ("village Udugampola, district Gampaha"; "… then hide the point numbers"): read only when every part reads by the rules on its own, so "north by land of A and B" and "points 1, 2, 3 and 8" stay whole.

   English, plus Sinhala command words awaiting review by Sinhala-speaking surveyors.
3. **The model** ([`survey-assistant.ts`](../../src/server/ai/survey-assistant.ts)), for anything else: Claude Sonnet 5.5, the one model Survey Studio asks ([ADR 0376](../adr/0376-survey-studio-asks-sonnet-for-everything.md)), at low effort, one request, structured output against the operation set ([`ops.ts`](../../src/core/survey/assistant/ops.ts)). It is told the plan as refs (L1, R1, A1, F1, N1, P:12), names and point numbers ([`context.ts`](../../src/core/survey/assistant/context.ts)): never a coordinate or an area. It writes the surveyor's own words for every value, never a value.
4. **The checks** ([`check.ts`](../../src/core/survey/assistant/check.ts)), in the browser and again on the server:
   - every quote must be in the instruction as written, punctuation included ("1-5" is a range, "1, 5" two points), and code reads the value from it ([`spoken.ts`](../../src/core/survey/assistant/spoken.ts), [`measure.ts`](../../src/core/survey/assistant/measure.ts));
   - each change must be named by its own words: a layer by its name, the paper by A3, a sheet switch by what it is, a lot by its name (or "this" with it picked), a side by north, east, south or west, a scale as a scale, decimals by which ones; units come from the words (feet or metres, perches or square metres), never from the model;
   - English instructions are held to this word by word; in Sinhala, where the words for layers and sides aren't all known yet, the card is the check;
   - points must be the project's, and lots, roads, adjoining lands, lines and notes must be on the plan;
   - the model's own sentence may hold no digit or number word; a general explanation is held to that sentence by sentence, and to saying nothing of this plan ([`explain.ts`](../../src/core/survey/assistant/explain.ts), [ADR 0375](../adr/0375-the-assistant-explains-in-words.md));
   - at most 12 steps a spoken instruction, 30 a typed one;
   - what fails is listed with its reason, or becomes a question.
5. **What comes of it.**

| Kind | Operations | What happens |
| --- | --- | --- |
| View | zoom, focus, select, undo, redo | At once |
| Now | layers, labels, paper, orientation, layout, sheet switches | At once, one undo step, Undo beside it, whoever read the words (stage 363). On an approved or read-only plan: in a card. A layout only when the words name it (classic, panel). The model's undo and redo never run |
| Today's date | the date the surveyor signs under, surveyed on, partitioned on | The date is the surveyor's own day, put there by code; the operation carries none. Into an empty date, read by the local rules, with the device's day within two days of the server's: at once, and the change says the date. Read by the model, over a date that stands, on an approved version, on a copy of an old plan (made again, or drawn from its figures), or when the clocks don't agree: in a card that says the date and what it replaces |
| Confirm | lots, roads, adjoining lands, lines, title fields, notes, scale and decimals | A card: the change marked on the sheet, each value large with its role, a tick to leave any out; Apply is one undo step and stays at the card's foot. A new or reshaped lot also shows the engine's computed extent, and a warning when it overlaps another lot or its legs cross; the read-back says so too. Dictated bearings show their marks (45° 30′ 15″) |
| Caution | removing a lot, road, adjoining land, line or note | As confirm, named in full; a lot goes with the adjoining lands written beside it |
| Answer | total area, lot areas, perimeters, checks, what's missing, the scale, the old plan's list, ready to print, the points, the dimensions, what a short form means on this plan | Computed by the engine ([`answer.ts`](../../src/core/survey/assistant/answer.ts)); the computed area beside, never instead of, a stated extent |
| Explanation | what a word of surveying means, how something is done here, a hello (stage 366) | The AI's own words in a card that says so, beside whatever else was asked. Never a figure, a name from the plan, what a short form stands for, or what the law requires |
| Hand-over | divide a lot; dictated legs or coordinates | The divide panel, or the Import step's typed tables, filled in for checking there; the plan is saved first |
| Never | points, coordinates, the coordinate system, approval, the surveyor, exports | Said so, with where it's done |

## Reading values from words

[`spoken.ts`](../../src/core/survey/assistant/spoken.ts) reads digits, words, digit by digit and mixed forms:
- "twenty five point four", "four five zero zero one two point three four five" and "25 point 4" read as numbers; "oh" and "nought" are zero only inside a number;
- single digits in a row are one number, except in a list of points, where each is its own;
- cardinal runs with lakhs and thousands read as one number;
- ranges ("1 to 5", "101 through 104") expand only over the project's points;
- lot names ("lot B one" is B¹, "lot 1 superscript 2" is 1²);
- bearings, including "forty five thirty fifteen" said without words between the parts, and quadrant bearings with their letters ("S 45 30 E", "N45°30'E");
- scales ("one to five hundred", "set the scale to 1:500") and dates ("the twelfth of November twenty twenty six").

Anything that reads two ways is refused, never guessed:
- "four fifty thousand", or "twenty one twenty two" as one number;
- a leading "point" ("point five": the survey point, or 0.5);
- "lot 12 34" and "lot 2 1" (a number, or a number and its superscript);
- "450,012" (one number, or two): thousands separators join only with a decimal part, a first group of one or two digits, or groups of 000;
- a quadrant with one letter, or a stray word inside a bearing;
- a number alone as a scale, unless the word scale or a ratio is said ("500 perch lots" is not a scale).

"to", "too", "for" and "won" are never digits. In dictated coordinates, "point" after a number is a decimal point; a row that says the same value twice ran into the next one, and is stopped with a request to say "then" between points.

Read-backs go the other way: digit by digit, "decimal" for the point, degrees, minutes and seconds in words.

## Voice

- **Recognition is the browser's own** ([`use-speech.ts`](../../src/components/survey/assistant/use-speech.ts)). The page gets text, never sound.

| Browser | English | Sinhala | Sound goes to |
| --- | --- | --- | --- |
| Chrome, on a computer or Android | Yes (`en-IN`) | Yes (`si-LK`), online | Google |
| Edge | Yes | Unconfirmed | Microsoft |
| Safari, and every browser on iPhone or iPad | Yes | No | Apple |
| Firefox 160, on a computer | Yes, on the device | No | Nowhere |
| Firefox for Android | No | No | |

- **English on this computer** (Chrome 139 and later, on a computer): the settings offer "Download English for this computer", a one-time download by Chrome (it needs the click). After it, "Hear English on this computer" keeps the sound on the computer. Chrome then also listens for survey words such as bearing, perch and lot (contextual biasing, Chrome 142 and later, which Chrome does only on the device; [`languages.ts`](../../src/core/survey/assistant/languages.ts) has the list). The words only make hearing them likelier; they never make a value. Where the browser doesn't offer it, the choice isn't shown.
- **Push to talk** (the default):
  - hold the microphone, or Space while the sheet has focus, and let go to send (400 ms more is heard after letting go);
  - or tap to start and tap again to send.
- **Live talk:**
  - one tap opens a conversation, and each pause (0.8, 1.2 or 2 s, in the settings) ends an instruction, sent after a short countdown that typing or a tap on the words stops;
  - it listens again after each reply;
  - "apply", "discard", "undo" and "stop listening" work by voice;
  - a minute of silence closes it, and so does a recogniser that keeps ending with nothing heard;
  - a microphone error (blocked, no connection) ends it without sending anything;
  - saving carries the conversation on; going to another step ends it.
- **Each listen is a session:** a recogniser from an earlier one can't restart or send. A newer instruction replaces one still being worked out, and a reply is checked and applied against the plan as it is when it arrives.
- **Chrome on Android** hears one phrase at a time, so recognition restarts and the words carry on.
- **The level** shown while listening is the microphone's real level, on computers only. Phones show the growing caption instead.
- **Spoken replies** are opt-in and use local voices only, so plan text doesn't go to a network voice. They're never spoken over the microphone, and they're off on iOS 27.0 to 27.2. Where there's no voice for a language, the reply stays text and says so.
- **First use:** before the first listen, the assistant says who turns speech into text in this browser and that Farbaek gets only the text.
- **The message box** ([`message-box.tsx`](../../src/components/survey/assistant/message-box.tsx), stage 364), at the foot of the assistant's area and never over the drawing: the words, growing as they're written, then "Add a file" and "Ready messages", each said in words, push to talk or live talk, the microphone, and one button that sends. While something is worked out and nothing new is written, that button stops it and gives the words back. Enter sends (a setting; Ctrl or Cmd with Enter always does). Where talking is off, it says "Type only here", and a press on the microphone says why.
- **The settings** (the sliders button at the head of the area, shown in the conversation's place; [`settings-panel.tsx`](../../src/components/survey/assistant/settings-panel.tsx)), kept on this device:
  - the language, with how this browser hears it (on the device, by which company, or type only);
  - spoken replies;
  - "Check my words before sending": what's heard waits in the message box to be checked, changed and sent (numbers that read two ways are always held);
  - live talk's pause;
  - English on this computer, where offered.

## Its place on the Plan step (stage 364)

[ADR 0372](../adr/0372-the-assistants-own-area-and-a-form-claude-accepts.md). The assistant has an area of its own, and nothing of it is drawn over the plan.

- **Wide** (56rem of editor and more): the column beside the sheet, as tall as the sheet, with the message box always in view. **Narrow:** under the sheet; the toolbar's Assistant button goes there. **Full screen:** put away until asked for, then beside the sheet in landscape and under it in portrait. It is one component moved between those places, so nothing in flight ends.
- **"Assistant, Plan tools"** above it changes what the area holds. When the conversation is out of sight and waits for the surveyor, or is listening, the switch and the toolbar button say so.
- **Each message's options** ([`thread.tsx`](../../src/components/survey/assistant/thread.tsx)): copy, edit, send again, keep as a ready message. Each reply's: copy, read aloud, take back, and "See it on the sheet" where the sheet is out of view. A turn that failed offers Send again and Change the words.
- **Ready messages** ([`messages.ts`](../../src/core/survey/assistant/messages.ts), [`ready-messages.tsx`](../../src/components/survey/assistant/ready-messages.tsx)): asking about the plan, how the sheet looks, filling in or changing the plan, finishing. Those that send at once are read by the local rules, each with its test, so they work with the AI off. Those that need a value go to the box to be finished. Up to twelve of the surveyor's own come first, kept in this browser.
- **New conversation** puts this visit's messages away, and the model is told only what's shown. "Show earlier messages" brings them back. The project's record is unchanged.
- **While a change waits,** a question can be asked: the answer comes below it, the change stays with its preview, and a line above the box leads back to it. A new change replaces it, and the words of a message set aside are kept in the box.

## When Claude can't be asked (stage 364)

- **The form of the answer** is built by [`answer-format.ts`](../../src/server/ai/answer-format.ts) and is flat ([`wire.ts`](../../src/core/survey/assistant/wire.ts)): every operation is a kind and a few named parts, turned into the typed operation by code. Claude refuses a form that compiles too large, before it reads the request, which is why the AI answered nothing when the owner asked it on 2026-12-19. A new operation is a new kind there, never a new branch. Send a form that grew to Claude by hand before it ships.
- **What went wrong is named** ([`claude-status.ts`](../../src/server/ai/claude-status.ts)): when Claude won't take a request until Farbaek changes something, the reply says that trying again won't help and that the ready messages still work, and Office Space's Health page says which it is.
- **Common questions are read first by tested rules,** misspelt ones too ([`questions.ts`](../../src/core/survey/assistant/questions.ts)).

## What it answers for itself (stage 369)

[ADR 0378](../adr/0378-a-plan-prints-at-any-time-and-the-assistant-answers-for-itself.md), [`help.ts`](../../src/core/survey/assistant/help.ts). What is said to the assistant, and not about the plan, is answered by tested rules, at once, with the AI off too: a hello, thanks, "OK", goodbye, "what can you do", how to give it a file, and print or download.

- **Whole messages of known words only.** One word the rules don't know, and the message goes to the plan's own rules and the model. So do words about what a file holds, or about a file given before. A new phrase needs a line that must match and one that must not (`help.test.ts`).
- **"OK" applies nothing.** With something waiting, it says what to press or say. While a question is asked, "OK" is an answer to it.
- **"Print it" presses Print,** and "download the PDF" presses Download, in the same press of Enter, since a browser opens a print window only then. Said aloud, the reply carries the button.
- **The newest reply stays in sight.** Once a conversation has begun, what the assistant brings up by itself waits in one line above the message box, with Show.

## Files given to it (stage 369)

"Add a file", a drop on the panel, or a paste into the box takes any file.

- **A survey file** (CSV, text, Excel, SDR, GSI, JobXML, LandXML, GeoJSON, DXF) is read on the device and counted against the plan's points: how many are new, which are here already, any that clash. "Update the plan" adds them. The same hook does it as "Add to this plan" above the sheet ([`use-add-files.ts`](../../src/components/survey/use-add-files.ts)).
- **A photo or PDF** waits beside the message box as an old plan. "Field sketch" or "Deed" moves it to the files card, where it's read only with the consent line ticked. Words that say it is a sketch and nothing more ("this is my field sketch") do the same; "compare this with my sketch" doesn't.
- **A plan with no points yet** is told its first survey file belongs on the Import step, where the grid and the columns are confirmed.
- **While an update runs** the plan is held, so nothing drawn meanwhile is lost. A file given then waits in a message of its own, and a photo that couldn't be read stays to be sent again.
- **The card waits** in the conversation like a change does: "apply" and "discard" reach it, a line above the box leads back to it, and what came of it is said there, with Undo.

## An old plan read in the chat (stage 366)

A photo, scan or PDF of an old plan is added in the conversation ("Add a file", a drop on the panel, or a paste) and goes onto the plan that is open ([ADR 0374](../adr/0374-an-old-plan-read-in-the-chat-goes-onto-the-open-plan.md)).

- **What is sent, and when.** Nothing until Send, with a line over the box that says who reads it. The scans go to `POST /app/survey/<project>/old-plan` with the plan as it is on the screen. The route checks the person, the project, the scans and the day's share, then says each part of the read as it comes in. Stop ends it.
- **The list.** Each piece of the old plan is one of five things: different on the two plans, not on your plan yet, needs a look, on your plan already, not for this plan ([`merge.ts`](../../src/core/survey/oldplan/merge.ts)). It says what the paper prints, what the plan has, which page and part, and why. New and clear is ticked; a difference is chosen one by one; what wasn't read clearly is never ticked. The sheet shows the plan with the ticked ones on, marked, before anything is put on.
- **Side by side.** The two plans full screen, with the part of the paper each item came from. On a phone, one at a time with a switch.
- **The figures** are compared and never carried ([`against-plan.ts`](../../src/core/survey/oldplan/against-plan.ts)): sides, extents and coordinates that differ, and points on one plan only. Differences that matter hold approval until the surveyor says the survey's figures stand.
- **Put on and take back.** One press, one step of undo. "Put the confirmed dates on the plan" puts on that part and keeps the other ticks in the list. Take back removes that import later, even after a save, gives each value the mark it had before, and leaves what was changed since ([`take-back.ts`](../../src/core/survey/oldplan/take-back.ts)). The plan's history says both.
- **The report** ([`import-report.ts`](../../src/core/survey/oldplan/import-report.ts)) is counted from the plan whenever it is shown: what is still not on it, what differs, what waits for a word, what was brought over. It is in the project's printed report too, and never says "verified".
- **In the surveyor's words** ([`ask.ts`](../../src/core/survey/oldplan/ask.ts)), with no model: "Add the original title to my current plan", "Check whether all the old point numbers are included", "Compare the dates in both plans", "Show me which information has not been transferred", "Update the existing plan using the confirmed information", "Check everything again before printing". A question is answered before anything is offered. "Except the dates" leaves that part out; any other "don't" shows the list and puts nothing on.
- **The same scan again** opens the list that is there, and nothing is sent. The read in hand and its ticks are kept in that browser for a week, for that person, and go when they sign out. What was unticked stays unticked.
- **On the Sample** a made-up old plan can be tried. A person's own scans are refused there.

## Beside the sheet (stage 363)

- **The conversation.** What the surveyor said and what came of it, oldest first: the last twelve instructions from the project's record, then this visit's. A turn that was done says what changed, change by change, with Take back. A change that waits shows its card in the conversation. The switch at the head of the column ("Assistant", "Plan tools") gives the tools back; the choice is kept in the browser. Picking something and asking for its details shows the tools for that moment.
- **What is done at once and what waits** is decided by tested rules ([`proactive.ts`](../../src/core/survey/assistant/proactive.ts)): how the sheet looks, at once; what the plan says, after one press. A value that would replace one already there says so on the card, with where the old one came from ("read from the old plan or deed", "typed by you").
- **Today's date** is never written by the model. The browser gives the surveyor's own day; the server takes it only if it is a real date within two days of its clock (`todayFrom`); the check needs the surveyor's words to say today. A change the local rules make never reaches the server, so the page carries the server's day and the browser checks the device's against it (`dayIsNear`): out by more than two days, the date waits in a card that says so. It is never offered or filled in by itself on an old plan made again ([ADR 0369](../adr/0369-the-same-plan-made-again-or-a-new-survey.md)): that plan's dates are the paper's.
- **Answers about the whole plan,** from the engine with no model:
  - **"Is everything from the old plan here?"** The lines the old plan's list still holds open, in the paper's own words, the counts, and the way to the list on the Draft step ([ADR 0368](../adr/0368-an-old-plans-writing-listed-whole-and-set-beside-the-new-plan.md)).
  - **"Is it ready to print?" / "Make it ready for printing."** What is still open with what to do, and that the plan prints marked "Not finished" until then, or how the sheet prints when nothing is, with a Print press either way that uses the Plan step's own Print control ([ADR 0370](../adr/0370-a-plan-printed-in-one-press.md)).
  - **"Check the points." / "Some points are wrong."** What the checks find about the points. It never moves one: a point is corrected on the Points step, with a record.
  - **"Correct the dimensions."** Where the dimensions come from: worked out from the points every time the sheet is drawn, never typed.
  - **"Check everything."** The checks, with what they can't know.
  - **"Generate my plan." / "Regenerate it."** The sheet is drawn from the points and details whenever one changes; it lists what the plan still needs.
- **After changes by hand** ([`look.ts`](../../src/core/survey/assistant/look.ts), stage 365, [ADR 0373](../adr/0373-a-plan-edited-by-hand.md)):
  - **"Check my changes." / "Did I break anything?"** What changed since the plan was saved, in words; the checks that came up with it; and words with a measure typed beside a side that moved.
  - **"What's wrong with this point?" / "Check point 12."** Its coordinates, what uses it, and what the rules doubt about it with the reason for each. Nothing found isn't said to prove it right.
  - **"What are the dimensions of this boundary?"** Each side from its points, and which ends are drawn by hand.
  - It brings changes up by itself only when a check came up with them.
- **What a change did** (`aftermath`): after a change, one sentence saying which checks that mark a print or hold approval it settled or raised, and what still stands.
- **What it brings up** (`whatNext`): at most three things, each a fact from the plan with a press: no points, no lots, lines of the old plan not settled, checks that mark a print, things waiting before approval, an empty date. One put away comes back only when its count changes.
- **What the model is told:** the plan as before, the last instructions with their outcomes (this visit's and, while this visit is young, the project's earlier ones: the surveyor's words and an outcome, never a reply), and three counts (lines of the old plan waiting, checks that mark a print, checks that hold approval). Never a finding's words or a line of the old plan.

## Questions

A question card offers answers to tap. A tapped, typed or spoken answer carries on the instruction that raised the question ("create the boundary using these survey points", then "lot C"), unless the answer is an instruction of its own.

## The picked points

Shift, Ctrl or Cmd plus a tap, or "Select several" on phones, picks items in order; picked points show their order on the sheet. "These points" in an instruction means them, in that order.

## Records and undo

- **Applying:** an applied turn is one step in the editor's history, and keeps a patch of the parts it changed. "Take back" restores those parts after a save too, if nothing has changed them since.
- **The record:** every turn that reaches the model is recorded in `survey_assistant_turns` (migration v96; [DATA_MODEL.md](DATA_MODEL.md)) with the words, the reply, the operations as checked, what was left out, the outcome and, when applied, the SHA-256 of what was applied.
  - Changes the local rules read and the surveyor applied are recorded too, as model `local` (`recordLocalAssistTurnAction`), so the record has every change the assistant made. A change the model's turn made at once (stage 363) is marked applied on its own record, with the hash of what was applied.
  - Views and answers change nothing and aren't recorded.
- **Earlier instructions:** the project's record opens the conversation, anyone's in the workspace, with what came of them ("No change made" for answers, questions and changes never applied). Then this visit's. It opens at the newest.
- **The record of a local change** is read again on the server from the words, by the same local rules: the browser sends only the words and the hash of what was applied, never operations, so the record holds only what the words ask for. 20 a minute per person.
- **Marks:** what the assistant adds is marked `ai_assist` (checked: the surveyor applied it after seeing it). History's compare names it: "added or changed with the drafting assistant, each applied after you saw it".
- **Divisions stay on the Lots step:** a division is handed to the divide panel there, after the plan is saved, so nothing is lost. The panel needs that step's room, with the lots editor and the block-out plan beside it, so it isn't repeated on the Plan step. The Import and Lots steps say the assistant is on the Plan step.

## Cost and limits

- **Metering:** each model turn is metered as `survey_assist` ([docs/billing/usage.md](../billing/usage.md)). It's refunded when the call fails or when nothing in the answer survives the checks.
- **Free while it's tested** ([ADR 0212](../adr/0212-survey-ai-free-while-tested.md)): no plan is read and nothing is drawn from the workspace. Each turn is a free ledger entry under Farbaek's daily limits, with 300 instructions a day per person on Farbaek's key, beside the 20 a minute. A workspace with its own Claude key keeps using it, with no daily limit from Farbaek.
- **Rate limit:** 20 turns a minute per person.
- **No model turn:** the local reader, the answers and the hand-overs use no AI.
- **Off:** in the demo and on read-only plans the model is off with the reason. The local reader still works.

## Tests

- [`spoken.test.ts`](../../src/core/survey/assistant/spoken.test.ts): every spoken form and refusal.
- [`assistant.test.ts`](../../src/core/survey/assistant/assistant.test.ts): checks, applying, patches, answers, the reader, the conversation states and the languages.
- [`review195.test.ts`](../../src/core/survey/assistant/review195.test.ts): what the stage's reviews found, each as a test of its fix.
- [`fieldwork.test.ts`](../../src/core/survey/assistant/fieldwork.test.ts): the assistant used as a surveyor uses it, from the title block to dictated field books, typed or as recognisers write speech.
- [`fieldreview.test.ts`](../../src/core/survey/assistant/fieldreview.test.ts): what the field test's review found: values said without commas, notes on lots, refusals that caught too much, legs, layers and scales.
- [`proactive.test.ts`](../../src/core/survey/assistant/proactive.test.ts): today's date, what is done at once, what a change replaces, the owner's example requests read without AI, the answers about the whole plan, what a change did to the checks, what the assistant brings up, and what the model is told.
- [`messages.test.ts`](../../src/core/survey/assistant/messages.test.ts): every ready message read by the local rules, those to finish, and the kept ones. [`questions.test.ts`](../../src/core/survey/assistant/questions.test.ts): common questions, misspelt too. [`wire.test.ts`](../../src/core/survey/assistant/wire.test.ts): the flat answer turned into each operation.
- [`old-plan-chat.test.ts`](../../src/app/app/survey/old-plan-chat.test.ts): the twelve situations of the owner's brief through the real route, merge, save, report and PDF, with a labelled fake model; and what happens when a read fails, is stopped or is refused. Beside it, each part's own tests in [`src/core/survey/oldplan/`](../../src/core/survey/oldplan/).
- [`explain.test.ts`](../../src/core/survey/assistant/explain.test.ts): what an explanation may not say, two questions asked at once, and short forms answered from the plan's own list.
- [`answer-format.test.ts`](../../src/server/ai/answer-format.test.ts): the size of every form Survey Studio sends, and what a form may not have.
- [`assistant.test.ts`](../../src/server/survey/assistant.test.ts) (server): metering, refunds, roles and what the model is sent, with a labelled fake model; the browser's day taken only when it is near the server's.
- [`survey-studio.test.ts`](../../tests/db/survey-studio.test.ts): v96's constraint, grants, roles, decisions, retention and cascade, and a local change recorded as `local`.
- [`compare.test.ts`](../../src/core/survey/compare.test.ts): History naming the assistant's changes.
- [`permissions-policy.test.ts`](../../tests/security/permissions-policy.test.ts): where the microphone is allowed.

## Not yet

- **A real model call and real speech on production** (English): the owner's check after the merge.
- **The iPhone and Android apps' microphone permissions:** the apps' own release, not this web feature.
- **Sinhala and Tamil beyond what's here:** the owner decided on 2026-11-16 that Sinhala isn't a priority. Sinhala stays as built (Chrome's recogniser, the command words); Sinhala number words, Sinhala recordings and a self-hosted Sinhala recogniser aren't planned. Tamil stays off.
