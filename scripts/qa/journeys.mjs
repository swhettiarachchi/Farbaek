// End-to-end journeys (stage 354, ADR 0357): what a person does across pages, in a real browser, from the first press to
// the result. The unit tests hold each rule and the audits hold each page; this holds the joins between them, which is
// where a change in one place breaks another: a question handed from one page to the next, a redirect, a choice that
// has to survive a reload.
//
// It runs against the demo workspace (sample data, read-only), so it never sends a message, starts a build or spends
// anything. Each journey gets a fresh browser profile and stops at its first failed step.
//
//   pnpm qa:journeys
//   pnpm qa:journeys --only=home-ask,palette-needs
//   pnpm qa:journeys --shots=D:/FarbaekWork/tmp/journeys     (a picture of the page where a journey failed)
//   pnpm qa:journeys --repeat=3                              (each journey three times: one that passes only sometimes is unsteady)
//
// It writes a JSON report and exits 1 when a journey fails. It can't hold anything that needs a real account: signing
// in, sending to a model, building, paying. Those are named in docs/farbaek/FARBAEK_TEST_REPORT.md.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const BASE = (flag("base") ?? "http://localhost:3000").replace(/\/$/, "");
const OUT = flag("out") ?? join(tmpdir(), `farbaek-journeys-${Date.now()}.json`);
const SHOTS = flag("shots") ?? null;
const ONLY = flag("only")?.split(",") ?? null;
/** How many times each journey is walked. More than once shows a journey that only passes some of the time. */
const REPEAT = Number(flag("repeat") ?? 1);

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  const found = candidates.find((p) => p && existsSync(p));
  if (!found) throw new Error("Chrome wasn't found. Set CHROME_PATH.");
  return found;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Asks again until it is so, or says what it was waiting for. A page that streams and hydrates is not ready at once. */
async function eventually(check, what, ms = 12_000) {
  const end = Date.now() + ms;
  let last = null;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch (e) {
      last = e;
    }
    await sleep(150);
  }
  throw new Error(`${what} (waited ${Math.round(ms / 1000)} s${last instanceof Error ? `: ${last.message.split("\n")[0]}` : ""})`);
}

/** How long a step waits for another page to open. In development a page is compiled the first time it is asked for. */
const OPENS = 45_000;

/**
 * Types into a box and presses Enter until the next page has opened. A box drawn by the server takes Enter only once
 * the page has hydrated, so one press can be lost; and once the next page is on its way the box is gone, so it is never
 * typed into again.
 */
async function enterUntil(page, box, text, arrived, what) {
  await eventually(
    async () => {
      if (await arrived()) return true;
      if ((await box.count()) > 0 && (await box.isVisible().catch(() => false))) {
        await box.fill(text, { timeout: 2_000 }).catch(() => undefined);
        await box.press("Enter", { timeout: 2_000 }).catch(() => undefined);
      }
      for (let i = 0; i < 40 && !(await arrived()); i += 1) await sleep(150);
      return arrived();
    },
    what,
    OPENS,
  );
}

function must(condition, what) {
  if (!condition) throw new Error(what);
}

const path = (page) => new URL(page.url()).pathname;

async function open(page, route) {
  await page.goto(BASE + route, { waitUntil: "load" });
}

/** The palette, opened with its shortcut. The shortcut is set up when the page hydrates, so it is pressed until it takes. */
async function openPalette(page) {
  const dialog = page.locator("dialog[open]");
  await eventually(async () => {
    if ((await dialog.count()) > 0) return true;
    await page.keyboard.press("Control+k");
    await sleep(300);
    return (await dialog.count()) > 0;
  }, "the palette opens with Ctrl+K");
  return dialog;
}

const options = (page) => page.locator("dialog[open] [role=option]");
const firstOption = async (page) => ((await options(page).first().textContent()) ?? "").trim();

/** Types into the palette's box, replacing what was there. */
async function typeInPalette(page, text) {
  // The palette's own box: an answer in place can bring a field of its own (the pause's reason).
  const box = page.locator('dialog[open] input[role="combobox"]');
  await box.fill(text);
  await sleep(150);
}

/** Chat's message box. In the demo it can be typed in and never sent. */
const chatBox = (page) => page.locator("textarea").first();

const JOURNEYS = [
  {
    id: "home-ask",
    title: "A question asked on Home waits in Chat's box, unsent",
    async run({ page, step }) {
      const question = "What is a good name for a bakery near the sea?";
      await step("Home opens with its one question", async () => {
        await open(page, "/app");
        await eventually(async () => (await page.getByRole("heading", { level: 1 }).first().textContent())?.includes("What can I help you with?"), "Home shows its heading");
      });
      await step("the question is typed and entered", async () => {
        await enterUntil(page, page.getByRole("textbox", { name: "Ask Farbaek AI" }), question, async () => path(page) === "/app/chat", "Enter on Home's box opens Chat");
      });
      await step("it is in Chat's box, and nothing was sent", async () => {
        await eventually(async () => (await chatBox(page).inputValue()) === question, "Chat's box holds the question");
        must(path(page) === "/app/chat", "a conversation was started, so something was sent");
        must(!decodeURIComponent(page.url()).includes("bakery"), "the question is in the address");
      });
    },
  },
  {
    id: "palette-needs",
    title: "Ctrl+K then Enter says what needs you, and a row opens its page",
    async run({ page, step, note }) {
      let sentence = "";
      await step("the palette opens on a page that isn't Home", async () => {
        await open(page, "/app/projects");
        await openPalette(page);
        await eventually(async () => (await firstOption(page)).startsWith("What needs me?"), "the first row is What needs me?");
      });
      await step("Enter answers in the palette", async () => {
        await page.keyboard.press("Enter");
        const status = page.locator("dialog[open] [role=status]");
        sentence = await eventually(async () => {
          const text = ((await status.first().textContent().catch(() => "")) ?? "").trim();
          return /needs you\./.test(text) ? text : null;
        }, "the palette says what needs you");
        must(sentence.includes("sample work"), "the demo's answer doesn't say it is sample work");
        note(sentence);
        const rows = await options(page).allTextContents();
        must(rows.length >= 1 && rows.at(-1).trim().startsWith("All work"), "the answer doesn't end with All work");
      });
      await step("All work says the same sentence", async () => {
        const reply = await page.request.get(`${BASE}/app/work/status`);
        must(reply.ok(), `the status route answered ${reply.status()}`);
        must(reply.headers()["cache-control"] === "no-store", "the status route can be cached");
        const { data } = await reply.json();
        must(sentence.startsWith(data.sentence), "the palette and the route say different things");
      });
      await step("Enter on the first row opens its page", async () => {
        const rows = await options(page).count();
        if (rows < 2) return note("nothing needs you in the demo right now, so there was no row to open");
        await page.keyboard.press("Enter");
        await eventually(async () => path(page) !== "/app/projects" && path(page).startsWith("/app/"), "the row's page opens", OPENS);
        must((await page.locator("dialog[open]").count()) === 0, "the palette stayed open over the page");
      });
    },
  },
  {
    id: "palette-go",
    title: "A page that was named opens, and a question is not taken for one",
    async run({ page, step }) {
      await step("\"bill\" leads with Billing and opens it", async () => {
        await open(page, "/app");
        await openPalette(page);
        await typeInPalette(page, "bill");
        await eventually(async () => (await firstOption(page)).startsWith("Billing and usage"), "Billing leads the list");
        await page.keyboard.press("Enter");
        await eventually(async () => path(page) === "/app/billing", "Billing opens", OPENS);
      });
      await step("a question leads with Ask, not with a page that shares its words", async () => {
        await openPalette(page);
        await typeInPalette(page, "what can I do");
        await eventually(async () => (await firstOption(page)).startsWith("Ask Farbaek AI:"), "Ask leads for a question");
      });
    },
  },
  {
    id: "palette-ask",
    title: "A question from the palette waits in Chat's box, also when a chat is already open",
    async run({ page, step }) {
      const first = "How tall is Adam's Peak?";
      const second = "What changed in solar panel prices?";
      await step("asked from Tasks, it arrives in Chat's box", async () => {
        await open(page, "/app/tasks");
        await openPalette(page);
        await typeInPalette(page, first);
        await eventually(async () => (await firstOption(page)).startsWith("Ask Farbaek AI:"), "Ask leads");
        await page.keyboard.press("Enter");
        await eventually(async () => path(page) === "/app/chat" && (await chatBox(page).inputValue()) === first, "Chat's box holds the question", OPENS);
      });
      await step("asked again from the open chat as research, it arrives without a reload", async () => {
        await page.evaluate(() => {
          window.__journeyMark = true;
        });
        await openPalette(page);
        await typeInPalette(page, second);
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("Enter");
        await eventually(async () => (await chatBox(page).inputValue()) === second, "Chat's box holds the second question");
        must(await page.evaluate(() => window.__journeyMark === true), "the page was loaded again to hand the question over");
        must(path(page) === "/app/chat", "a conversation was started, so something was sent");
      });
    },
  },
  {
    id: "palette-pause",
    title: "\"Pause everything\" shows the real pause, and words alone press nothing",
    async run({ page, step }) {
      await step("the request leads the list", async () => {
        await open(page, "/app/scheduled");
        await openPalette(page);
        await typeInPalette(page, "pause everything");
        await eventually(async () => (await firstOption(page)).startsWith("Pause everything"), "Pause everything leads");
      });
      await step("choosing it shows the pause with its button, off in the demo, and says why", async () => {
        await page.keyboard.press("Enter");
        const button = page.locator("dialog[open]").getByRole("button", { name: /Pause agents now/ });
        await eventually(async () => (await button.count()) === 1, "the pause's own button is shown");
        must(await button.isDisabled(), "the demo could press the pause");
        must(((await page.locator("dialog[open]").textContent()) ?? "").includes("The demo workspace is read-only."), "the button is off without its reason");
        const said = ((await page.locator("dialog[open] [role=status]").first().textContent()) ?? "").trim();
        must(said.includes("Nothing is paused until you press the button below."), "nothing says the words alone paused nothing");
      });
      await step("typing again puts it away", async () => {
        await typeInPalette(page, "pause every");
        await eventually(async () => (await page.locator("dialog[open]").getByRole("button", { name: /Pause agents now/ }).count()) === 0, "the pause is put away");
      });
    },
  },
  {
    id: "build-one-place",
    title: "Build starts in one place, and the older addresses lead to it in one step",
    async run({ page, step }) {
      for (const older of ["/app/new", "/app/workbench"]) {
        await step(`${older} leads to /app/build in one redirect`, async () => {
          const response = await page.goto(BASE + older, { waitUntil: "load" });
          must(path(page) === "/app/build", `${older} ended at ${path(page)}`);
          let hops = 0;
          for (let r = response?.request().redirectedFrom(); r; r = r.redirectedFrom()) hops += 1;
          must(hops === 1, `${older} took ${hops} redirects`);
        });
      }
      await step("the page has the box, the projects and the templates", async () => {
        await eventually(async () => (await page.getByRole("heading", { level: 1 }).first().textContent())?.includes("What shall we build?"), "Build shows its heading");
        const headings = (await page.getByRole("heading").allTextContents()).map((h) => h.trim());
        for (const name of ["Open a project", "Start from a template"]) must(headings.includes(name), `no "${name}" on Build`);
        must((await page.locator("textarea").count()) >= 1, "Build has no box");
      });
      await step("a project opens in Build's workspace", async () => {
        const link = page.locator('a[href^="/app/workbench/"]').first();
        const href = await link.getAttribute("href");
        await link.click();
        await eventually(async () => path(page) === href, "the workspace opens", OPENS);
        await eventually(async () => (await page.locator("body").innerText()).length > 200, "the workspace draws", OPENS);
      });
    },
  },
  {
    id: "research",
    title: "Research lists what was researched, and hands a new question to Chat",
    async run({ page, step }) {
      const question = "Which solar panels last longest in coastal air?";
      await step("the page lists the demo's sample research, said as a sample", async () => {
        await open(page, "/app/research");
        await eventually(async () => (await page.getByRole("heading", { level: 1 }).first().textContent())?.includes("What should we research?"), "Research shows its heading");
        const text = await page.locator("body").innerText();
        must(text.includes("Your research"), "no list of research");
        must(/sample/i.test(text), "the demo's research isn't said to be a sample");
        must(/sources? cited/.test(text), "a row doesn't say what it cited");
      });
      await step("a question from its box waits in Chat, set to check the web", async () => {
        await enterUntil(page, page.getByPlaceholder("What do you want to find out?"), question, async () => path(page) === "/app/chat", "Enter on Research's box opens Chat");
        await eventually(async () => (await chatBox(page).inputValue()) === question, "Chat's box holds the question");
        must(new URL(page.url()).searchParams.get("research") === "1" || !page.url().includes("?"), "Chat was not told it is research");
      });
    },
  },
  {
    id: "chat-sample",
    title: "A saved chat opens with its answer",
    async run({ page, step }) {
      await step("Chat lists the demo's sample chats", async () => {
        await open(page, "/app/chat");
        await eventually(async () => (await page.locator('a[href^="/app/chat/0"]').count()) >= 1, "sample chats are listed");
      });
      await step("one opens, with its question and its answer", async () => {
        const link = page.locator('a[href^="/app/chat/0"]').first();
        const href = await link.getAttribute("href");
        await link.click();
        await eventually(async () => path(page) === href, "the chat opens", OPENS);
        await eventually(async () => (await page.locator("main, [role=main], body").first().innerText()).length > 400, "the answer is drawn");
        must((await page.getByRole("heading", { level: 1, name: "What can I help you with?" }).count()) === 0, "the empty chat is still showing");
      });
    },
  },
  {
    id: "chat-short-window",
    title: "On a laptop's short window, a new chat shows its message box, its whole list of choices and every chat",
    async run({ page, step }) {
      const box = () => page.evaluate(() => document.querySelector("#chat-composer").closest(".chat-composer-glow").getBoundingClientRect().toJSON());
      await step("the message box is in view without scrolling, from 600 to 1080 high", async () => {
        await open(page, "/app/chat");
        for (const [width, height] of [[1366, 600], [1366, 650], [1280, 800], [1920, 1080]]) {
          await page.setViewportSize({ width, height });
          await eventually(async () => { const b = await box(); return b.height > 0 && b.top >= 0 && b.bottom <= height; }, `the message box is on the screen at ${width} x ${height}`);
        }
      });
      await step("the list of choices stays inside the window, and its first and last rows can be reached", async () => {
        await page.setViewportSize({ width: 1366, height: 600 });
        await page.context().addCookies([{ name: "fb_level", value: "professional", url: BASE }]);
        await open(page, "/app/chat");
        const button = page.getByRole("button", { name: /Auto/ }).first();
        await eventually(async () => {
          if ((await page.getByRole("menu").count()) > 0) return true;
          await button.click();
          return false;
        }, "the list opens");
        const at = await page.getByRole("menu").evaluate((menu) => {
          const rows = [...menu.querySelectorAll('[role^="menuitem"]')];
          menu.scrollTop = 0;
          const first = rows[0].getBoundingClientRect().top;
          menu.scrollTop = menu.scrollHeight;
          return { top: menu.getBoundingClientRect().top, first, last: rows.at(-1).getBoundingClientRect().bottom, rows: rows.length };
        });
        must(at.rows > 5 && at.top >= 0 && at.first >= 0 && at.last <= 600, `the list is cut off: ${JSON.stringify(at)}`);
        await page.keyboard.press("Escape");
      });
      await step("the chats and the account can be reached in the sidebar, and in the drawer of a phone held sideways", async () => {
        for (const [width, height] of [[1366, 600], [812, 375]]) {
          await page.setViewportSize({ width, height });
          if (width < 1024) await page.getByRole("button", { name: "Open your chats" }).click();
          const chats = page.locator('a[href^="/app/chat/0"]:visible');
          await eventually(async () => (await chats.count()) >= 1, "the chats are listed");
          for (const what of [chats.last(), page.getByRole("button", { name: /demo\.farbaek/ }).locator("visible=true").first()]) {
            await what.scrollIntoViewIfNeeded();
            const r = await what.boundingBox();
            must(r && r.y >= 0 && r.y + r.height <= height + 1, `something in the sidebar can't be reached at ${width} x ${height}`);
          }
        }
      });
    },
  },
  {
    id: "scheduled",
    title: "Scheduled work is listed, and the demo says why it can't be changed",
    async run({ page, step }) {
      await step("the tasks are listed as samples, with their controls off", async () => {
        await open(page, "/app/scheduled");
        await eventually(async () => (await page.locator("body").innerText()).includes("Your tasks"), "the tasks are listed");
        const text = await page.locator("body").innerText();
        must(text.includes("Sample:"), "the demo's tasks aren't said to be samples");
        const run = page.getByRole("button", { name: "Run now" }).first();
        must(await run.isDisabled(), "the demo could run a task");
      });
      await step("the Agents tab opens and can be read", async () => {
        await page.locator('a[href="/app/scheduled/agents"]').first().click();
        await eventually(async () => path(page) === "/app/scheduled/agents", "Agents opens", OPENS);
        await sleep(500);
        must(!(await page.locator("body").innerText()).includes("couldn't be read"), "the agents couldn't be read");
      });
    },
  },
  {
    id: "all-work",
    title: "All work and the assistant's answer are one board",
    async run({ page, step, note }) {
      await step("the page says the route's sentence", async () => {
        const reply = await page.request.get(`${BASE}/app/work/status`);
        must(reply.ok(), `the status route answered ${reply.status()}`);
        const { data } = await reply.json();
        note(data.sentence);
        await open(page, "/app/work");
        await eventually(async () => (await page.locator("body").innerText()).includes(data.sentence), "All work says the same sentence");
        must(Array.isArray(data.needsYou) && Array.isArray(data.working) && data.pause, "the answer is missing a part");
        for (const row of [...data.needsYou, ...data.working]) must(typeof row.href === "string" && row.href.startsWith("/app/"), `a row opens ${row.href}`);
      });
      await step("the four lists and the pause are there", async () => {
        const headings = (await page.getByRole("heading").allTextContents()).map((h) => h.trim());
        for (const name of ["Needs you", "In progress", "Scheduled", "Just finished", "Pause everything"]) must(headings.includes(name), `no "${name}" on All work`);
      });
    },
  },
  {
    id: "look",
    title: "Dark is the person's choice, and it is kept across pages and a reload",
    async run({ page, step }) {
      // The look is told from the page itself: what colour it is drawn in, whichever way the choice reaches it.
      const theme = () =>
        page.evaluate(() => {
          const [r, g, b] = (getComputedStyle(document.body).backgroundColor.match(/\d+(\.\d+)?/g) ?? ["255", "255", "255"]).map(Number);
          return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.35 ? "dark" : "light";
        });
      await step("Settings offers the look, and Dark turns the page", async () => {
        await open(page, "/app/settings");
        const dark = page.getByRole("radiogroup", { name: "Appearance" }).getByRole("radio", { name: "Dark" });
        await eventually(async () => {
          await dark.click();
          await sleep(250);
          return (await theme()) === "dark";
        }, "choosing Dark turns the page dark");
      });
      await step("another page is dark too, and still is after a reload", async () => {
        await open(page, "/app/tasks");
        must((await theme()) === "dark", "the next page wasn't dark");
        await page.reload({ waitUntil: "load" });
        must((await theme()) === "dark", "the choice was lost on a reload");
      });
      await step("Light turns it back", async () => {
        await open(page, "/app/settings");
        const light = page.getByRole("radiogroup", { name: "Appearance" }).getByRole("radio", { name: "Light" });
        await eventually(async () => {
          await light.click();
          await sleep(250);
          return (await theme()) !== "dark";
        }, "choosing Light turns the page light");
      });
    },
  },
  {
    id: "level",
    title: "How much Farbaek shows is a choice, and never a lock",
    async run({ page, step, note }) {
      const tools = async () => {
        // The palette lists every page whatever the level: that is what "never a lock" means.
        return page.locator('aside a[href^="/app/"], nav a[href^="/app/"]').count();
      };
      let standard = 0;
      await step("at Standard, More tools lists the essentials", async () => {
        await open(page, "/app/settings");
        const more = page.getByRole("button", { name: /More tools/ }).first();
        await eventually(async () => (await more.count()) > 0, "the sidebar has More tools");
        if ((await more.getAttribute("aria-expanded")) !== "true") await more.click();
        await sleep(300);
        standard = await tools();
        must(standard > 0, "no links in the menu");
      });
      await step("Advanced lists more, with no reload", async () => {
        await page.evaluate(() => {
          window.__journeyMark = true;
        });
        const advanced = page.getByRole("radiogroup", { name: "How much Farbaek shows" }).getByRole("radio", { name: /^Advanced/ });
        await advanced.click();
        const now = await eventually(async () => {
          const n = await tools();
          return n > standard ? n : null;
        }, "Advanced lists more tools");
        note(`${standard} links at Standard, ${now} at Advanced`);
        must(await page.evaluate(() => window.__journeyMark === true), "the page was loaded again to change the level");
      });
      await step("at Standard, a tool the menu doesn't list still opens from the palette", async () => {
        const standardChoice = page.getByRole("radiogroup", { name: "How much Farbaek shows" }).getByRole("radio", { name: /^Standard/ });
        await standardChoice.click();
        await sleep(300);
        await openPalette(page);
        await typeInPalette(page, "sandbox");
        await eventually(async () => (await firstOption(page)).startsWith("Test space"), "the palette still finds Test space");
        await page.keyboard.press("Enter");
        await eventually(async () => path(page) === "/app/sandbox", "Test space opens", OPENS);
      });
    },
  },
  {
    id: "survey",
    title: "Survey Studio's sample survey opens, and its plan is drawn",
    async run({ page, step, note }) {
      await step("Survey Studio lists the sample, said to be made-up data", async () => {
        await open(page, "/app/survey");
        await eventually(async () => (await page.getByRole("heading", { level: 1 }).first().textContent())?.includes("Survey Studio"), "Survey Studio shows its heading", OPENS);
        const sample = page.locator('a[href="/app/survey/sample"]').first();
        must((await sample.count()) === 1, "the sample survey isn't listed");
        must(/synthetic|sample/i.test((await sample.textContent()) ?? ""), "the sample isn't said to be made-up data");
      });
      await step("it opens with its steps, the plan and the export among them", async () => {
        await page.locator('a[href="/app/survey/sample"]').first().click();
        await eventually(async () => path(page) === "/app/survey/sample", "the sample opens", OPENS);
        const steps = await eventually(async () => {
          // The address as written, not `a.href`: a link inside a drawing is an SVG link, whose href is not a string.
          const found = await page.locator('a[href*="step="]').evaluateAll((links) => [...new Set(links.map((a) => new URL(a.getAttribute("href") ?? "", location.origin).searchParams.get("step")))]);
          // A new person is shown the few steps a plan needs; the rest are listed at a fuller level.
          return found.includes("plan") && found.includes("export") ? found : null;
        }, "the steps are listed", OPENS);
        note(`${steps.length} steps listed: ${steps.join(", ")}`);
      });
      await step("the Plan step draws the plan", async () => {
        await open(page, "/app/survey/sample?step=plan");
        const marks = await eventually(async () => {
          const most = await page.locator("svg").evaluateAll((all) => Math.max(0, ...all.map((s) => s.querySelectorAll("path, line, polyline, polygon, text").length)));
          return most > 40 ? most : null;
        }, "the plan is drawn", OPENS);
        note(`the drawing has ${marks} marks`);
      });
      await step("the assistant has its own area beside the sheet, never over it, and answers a misspelt question there (stage 364)", async () => {
        const area = page.locator('section[aria-label="Assistant"]');
        await page.getByRole("radiogroup", { name: "Assistant or plan tools" }).getByRole("radio", { name: /^Assistant/ }).click();
        await eventually(() => area.isVisible(), "the assistant's area is shown", OPENS);
        const apart = await page.evaluate(() => {
          const sheet = document.querySelector("[data-plan-canvas]").getBoundingClientRect();
          const box = document.querySelector('section[aria-label="Assistant"]').getBoundingClientRect();
          return box.left >= sheet.right || box.top >= sheet.bottom;
        });
        must(apart, "the assistant is drawn over the sheet");
        await area.locator("[data-assist-input]").fill("did you upload previes plan details");
        await area.locator("[data-assist-input]").press("Enter");
        await eventually(async () => (await area.innerText()).includes("No old plan has been read for this plan yet."), "the question is answered from the plan");
        must((await area.locator("[data-assist-input]").inputValue()) === "", "the words stayed in the box after they were sent");
      });
      await step("a greeting is answered, a file can be given to the assistant, and nothing is added by reading it (stage 369)", async () => {
        const area = page.locator('section[aria-label="Assistant"]');
        const say = async (words) => {
          await area.locator("[data-assist-input]").fill(words);
          await area.locator("[data-assist-input]").press("Enter");
        };
        await say("hy");
        await eventually(async () => /Hello\. This plan has \d+ lots/.test(await area.innerText()), "the greeting is answered with how the plan stands");
        await say("how to upload a survey file to the assistant");
        await eventually(async () => (await area.innerText()).includes("Add a file"), "it says how a file is given");
        must((await area.getByRole("button", { name: "Add a file" }).count()) > 0, "there's no button to add a file");
        must(!(await area.innerText()).includes("I couldn't tell what to change"), "a plain question was taken for a change");
      });
      await step("a ready message is one press, a change waits with its value shown, and a question can be asked meanwhile", async () => {
        const area = page.locator('section[aria-label="Assistant"]');
        // The last one is under the message box: the greeting's answer offers the same button.
        await area.getByRole("button", { name: "Ready messages" }).last().click();
        await area.getByRole("button", { name: "What's the total area?" }).click();
        await eventually(async () => (await area.innerText()).includes("The land's area"), "the ready message is answered");
        await area.locator("[data-assist-input]").fill("village Samplegama");
        await area.locator("[data-assist-input]").press("Enter");
        await eventually(async () => (await area.innerText()).includes("Fill in the title: village"), "the change waits in a card");
        must((await area.innerText()).includes('This replaces "Sample".'), "the card doesn't say what it replaces");
        await area.locator("[data-assist-input]").fill("is it ready to print");
        await area.locator("[data-assist-input]").press("Enter");
        await eventually(async () => (await area.innerText()).includes("A change still waits for you."), "the change still waits after a question");
        must((await area.innerText()).includes("Fill in the title: village"), "the waiting change was put away by a question");
      });
      await step("a lot's corner is dragged: the surveyed point stays, the area is said, and Undo takes it back (stage 365)", async () => {
        // A fresh page, so the change left waiting above isn't in the way.
        await open(page, "/app/survey/sample?step=plan");
        const canvas = page.locator("[data-plan-canvas]");
        await eventually(() => canvas.isVisible(), "the sheet is drawn", OPENS);
        await page.getByRole("toolbar", { name: "Plan tools" }).scrollIntoViewIfNeeded();
        await canvas.scrollIntoViewIfNeeded();
        await sleep(2500);
        // A lot's name is the surest place to pick it by: the sheet says where it drew it.
        const name = canvas.locator('text[data-entity="lot:lot-b3"], [data-entity="lot:lot-b3"] text').first();
        const grips = canvas.locator("[data-handle]");
        // The page can still settle to its top after it opens, so the sheet is brought into view at each try.
        await eventually(async () => {
          await name.scrollIntoViewIfNeeded();
          const spot = await name.boundingBox();
          if (!spot) return false;
          await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
          await sleep(600);
          return (await grips.count()) >= 3;
        }, "the lot's corners can be taken hold of");
        const corner = await grips.nth(2).boundingBox();
        const from = { x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 };
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        for (let k = 1; k <= 6; k++) await page.mouse.move(from.x + k * 3, from.y + k * 2);
        await page.mouse.up();
        await eventually(async () => /stays as it was measured/.test(await page.locator("body").innerText()), "it says the surveyed point stays as it was measured");
        must(/m² now/.test(await page.locator("body").innerText()), "it doesn't say what the change did to the lot's area");
        await page.getByRole("button", { name: "Undo", exact: true }).first().click();
        await eventually(async () => !/stays as it was measured/.test(await page.locator("body").innerText()), "Undo takes the change back");
      });
      await step("a line is drawn with the tools, and the assistant says what changed with no AI (stage 365)", async () => {
        await page.getByRole("toolbar", { name: "Drawing tools" }).getByRole("button", { name: "Line", exact: true }).click();
        const box = await page.locator("[data-plan-canvas]").boundingBox();
        await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.6);
        await sleep(200);
        await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.62);
        await page.getByRole("button", { name: /^Finish/ }).first().click();
        await page.keyboard.press("Escape");
        await page.getByRole("radiogroup", { name: "Assistant or plan tools" }).getByRole("radio", { name: /^Assistant/ }).click();
        const area = page.locator('section[aria-label="Assistant"]');
        await area.locator("[data-assist-input]").fill("did I break anything?");
        await area.locator("[data-assist-input]").press("Enter");
        await eventually(async () => /What you changed/.test(await area.innerText()) && /since the plan was last saved/.test(await area.innerText()), "the assistant goes through the changes");
        must(/drawn by hand/i.test(await area.innerText()), "the new line's points aren't said to be drawn by hand");
      });
      await step("an old plan added in the chat is set beside the open plan, chosen from, put on, and taken back (stage 366)", async () => {
        await open(page, "/app/survey/sample?step=plan");
        await page.getByRole("radiogroup", { name: "Assistant or plan tools" }).getByRole("radio", { name: /^Assistant/ }).click();
        const area = page.locator('section[aria-label="Assistant"]');
        const sheet = () => page.locator("[data-plan-canvas]").evaluate((c) => c.textContent);
        await eventually(() => area.isVisible(), "the assistant's area is shown", OPENS);
        must(!/SAMPLEDUWA/.test(await sheet()), "the sample already has the old plan's other name");
        // The words of the owner's brief, with nothing added yet: it asks for the plan instead of making one up.
        await area.locator("[data-assist-input]").fill("Scan and read this uploaded old survey plan. Extract all the relevant information and incorporate it accurately into the survey plan I have already generated using FARBAEK.");
        await area.locator("[data-assist-input]").press("Enter");
        await eventually(() => area.getByRole("button", { name: "Use a sample old plan" }).first().isVisible(), "it asks for the old plan");
        await area.getByRole("button", { name: "Use a sample old plan" }).first().click();
        await eventually(async () => /Different on the two plans \(\d+\)/.test(await area.innerText()), "the two plans are set beside each other", OPENS);
        await eventually(async () => /SAMPLEDUWA/.test(await sheet()), "the sheet shows the plan with the new words on it before they are put on");
        const choice = area.getByRole("radio", { name: /Land claimed by B\. Sample/ }).first();
        await choice.scrollIntoViewIfNeeded();
        await choice.click();
        await area.getByRole("button", { name: /^Put \d+ on my plan$/ }).click();
        await eventually(async () => /still open, so the plan isn't settled against the old plan yet/.test(await area.innerText()), "the report says what is still open");
        must(/SAMPLEDUWA/.test(await sheet()) && /B\. Sample/.test(await sheet()), "what was chosen isn't on the sheet");
        await area.locator("[data-assist-input]").fill("Compare the dates in both plans.");
        await area.locator("[data-assist-input]").press("Enter");
        await eventually(async () => /Dates: the one on the old plan is on yours too\./.test(await area.innerText()), "a part is compared when it is asked for");
        await area.getByRole("button", { name: "Take back" }).first().click();
        await eventually(async () => !/SAMPLEDUWA/.test(await sheet()) && !/B\. Sample/.test(await sheet()), "Take back takes it all off again");
      });
      await step("the Export step opens", async () => {
        await page.locator('a[href*="step=export"]').first().click();
        await eventually(async () => new URL(page.url()).searchParams.get("step") === "export", "Export opens", OPENS);
        await eventually(async () => (await page.locator("body").innerText()).length > 300, "Export draws", OPENS);
      });
      await step("it offers the plan as a PDF, a DXF and an SVG, and the SVG is the sheet in millimetres (stage 359)", async () => {
        for (const kind of ["pdf", "dxf", "svg"]) must((await page.locator(`a[href*="/export/${kind}"]`).count()) > 0, `the Export step has no ${kind.toUpperCase()}`);
        const href = await page.locator('a[href*="/export/svg"]').first().getAttribute("href");
        // Asked for as the page's own link would be, with the person's cookies: the file's headers and its first lines.
        const file = await page.evaluate(async (address) => {
          const r = await fetch(address, { credentials: "same-origin" });
          return { status: r.status, type: r.headers.get("content-type"), how: r.headers.get("content-disposition"), text: (await r.text()).slice(0, 600) };
        }, href);
        must(file.status === 200, `the SVG answered ${file.status}`);
        must(/^image\/svg\+xml/.test(file.type ?? ""), `the SVG came as ${file.type}`);
        must(/^attachment;/.test(file.how ?? ""), "the SVG is not sent as a download");
        const size = /<svg [^>]*width="([\d.]+)mm" height="([\d.]+)mm" viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(file.text);
        must(size && size[1] === size[3] && size[2] === size[4], "the SVG isn't the paper's size with one unit a millimetre");
        note(`the SVG is ${size[1]} by ${size[2]} mm`);
      });
    },
  },
  {
    id: "survey-lettering",
    title: "A plan is lettered: a ready-made style, a piece by its handles, words typed where they stand, the assistant, and an old plan's lettering",
    async run({ page, step, note }) {
      const canvas = page.locator("[data-plan-canvas]");
      const tools = page.getByRole("radiogroup", { name: "Assistant or plan tools" });
      /** Every piece drawn in a face, by what it says: how many, and how wide its letters are on the screen. */
      const faced = () => canvas.locator("g[data-words]").evaluateAll((gs) => gs.map((g) => g.getAttribute("data-words")));
      const undo = () => page.getByRole("button", { name: "Undo", exact: true }).first().click();
      await step("the Text tab offers ready-made lettering, and one press letters the whole sheet", async () => {
        await open(page, "/app/survey/sample?step=plan");
        await eventually(() => canvas.isVisible(), "the sheet is drawn", OPENS);
        await eventually(async () => {
          await tools.getByRole("radio", { name: /^Plan tools/ }).click();
          await page.getByRole("tab", { name: "Text", exact: true }).click({ timeout: 2_000 });
          return page.getByRole("button", { name: /Lettering style/ }).isVisible();
        }, "the Text tab opens", OPENS);
        must((await faced()).length === 0, "the Sample starts with a face of its own");
        await page.getByRole("button", { name: /Lettering style/ }).click();
        await page.getByRole("region", { name: "Ready-made styles" }).getByRole("button", { name: /^Use it/ }).first().click();
        await eventually(async () => (await faced()).length > 15, "the sheet is lettered in the style");
        await undo();
        await eventually(async () => (await faced()).length === 0, "one Undo takes the whole style back");
        await page.getByRole("button", { name: "Redo", exact: true }).first().click();
        await eventually(async () => (await faced()).length > 15, "Redo puts it on again");
        note(`${(await faced()).length} pieces lettered`);
      });
      const piece = canvas.locator("g[data-words*='sample neighbour']").first();
      await step("a piece is picked on the sheet, made larger and turned by its handles, and typed in", async () => {
        await canvas.scrollIntoViewIfNeeded();
        const frame = page.locator("[data-text-frame]");
        await eventually(async () => {
          await piece.scrollIntoViewIfNeeded();
          const at = await piece.boundingBox();
          if (!at) return false;
          await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
          await sleep(500);
          return (await frame.count()) === 1;
        }, "the picked words have a frame with handles");
        const drag = async (grip, dx, dy) => {
          const b = await page.locator(`[data-text-grip="${grip}"]`).boundingBox();
          const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
          await page.mouse.move(at.x, at.y);
          await page.mouse.down();
          for (let k = 1; k <= 5; k++) await page.mouse.move(at.x + (dx * k) / 5, at.y + (dy * k) / 5);
          await page.mouse.up();
          await sleep(400);
        };
        const before = await piece.boundingBox();
        await drag("se", 30, 14);
        const after = await piece.boundingBox();
        must(after.width > before.width * 1.1, `the corner didn't make the words larger (${Math.round(before.width)} to ${Math.round(after.width)} px)`);
        await drag("turn", 60, 40);
        const turned = await piece.boundingBox();
        must(turned.height > after.height * 1.2, "the handle didn't turn the words");
        await undo();
        await undo();
        await eventually(async () => Math.abs((await piece.boundingBox()).width - before.width) < 1, "two Undos put the words back as they were");
        // Made as small as they go in one pull, past where the frame has room for all its handles: the pull still ends, as one step.
        await drag("se", -60, -25);
        const small = await piece.boundingBox();
        must(small.width < before.width * 0.8, `the corner didn't make the words smaller (${Math.round(before.width)} to ${Math.round(small.width)} px)`);
        await page.mouse.move(5, 5);
        must(Math.abs((await piece.boundingBox()).width - small.width) < 1, "the pull went on after it was let go");
        await undo();
        await eventually(async () => Math.abs((await piece.boundingBox()).width - before.width) < 1, "one Undo takes the whole pull back");
      });
      await step("two taps on a line of a piece with several open that line to type, not its first", async () => {
        const line = canvas.locator("g[data-words^='East by' i]").first();
        await page.getByRole("button", { name: "Whole sheet" }).click();
        await canvas.scrollIntoViewIfNeeded();
        await sleep(600);
        const at = await line.boundingBox();
        const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
        await page.mouse.click(x, y);
        await eventually(async () => (await page.locator("[data-text-frame]").count()) === 1, "the piece has a frame");
        await sleep(700);
        await page.mouse.dblclick(x, y);
        const field = page.locator("[data-in-place] input, [data-in-place] textarea").first();
        await eventually(() => field.isVisible(), "the words can be typed where they stand");
        const said = (await line.getAttribute("data-words")).replace(/^East by\W*/i, "").slice(0, 6).toLowerCase();
        must((await field.inputValue()).toLowerCase().includes(said), `another line was opened: "${await field.inputValue()}" isn't "${said}"`);
        await page.keyboard.press("Escape");
      });
      await step("the assistant changes how words look, at once, and says which", async () => {
        await tools.getByRole("radio", { name: /^Assistant/ }).click();
        const area = page.locator('section[aria-label="Assistant"]');
        const ask = async (words) => {
          await area.locator("[data-assist-input]").fill(words);
          await area.locator("[data-assist-input]").press("Enter");
        };
        const was = await piece.boundingBox();
        await eventually(() => area.isVisible(), "the assistant's area is shown");
        await ask("make the boundary notes much smaller");
        await eventually(async () => (await piece.boundingBox()).height < was.height * 0.95, "the boundary notes are smaller on the sheet");
        await ask("make all point numbers smaller");
        await eventually(async () => /point numbers/i.test(await area.innerText()) && /aren't|isn't|none|no point numbers/i.test(await area.innerText()), "it says the sheet shows no point numbers");
        // Two instructions, each one step back: the last changed nothing that's on the sheet.
        const undone = async () => (await area.innerText()).split("Undone.").length - 1;
        await ask("undo");
        await eventually(async () => (await undone()) === 1, "the first undo is said");
        await ask("undo");
        await eventually(async () => Math.abs((await piece.boundingBox()).height - was.height) < 1, "undo, said to the assistant, takes it back");
      });
      await step("an old plan's lettering is measured on this device, shown on the sheet, and used", async () => {
        await tools.getByRole("radio", { name: /^Plan tools/ }).click();
        await page.getByRole("tab", { name: "Text", exact: true }).click();
        const open2 = page.getByRole("button", { name: /Lettering style/ });
        if ((await open2.getAttribute("aria-expanded")) !== "true") await open2.click();
        const learn = page.getByRole("button", { name: "Take it from an old plan" });
        if ((await page.getByRole("button", { name: "Try it with a sample old plan" }).count()) === 0) await learn.click();
        await page.getByRole("button", { name: "Try it with a sample old plan" }).click();
        await eventually(() => page.getByRole("button", { name: "Use it on this plan" }).isVisible(), "the old plan's lettering is measured", OPENS);
        must(/mm high/.test(await page.locator("body").innerText()), "what was measured isn't said");
        await page.getByRole("button", { name: "Use it on this plan" }).click();
        await eventually(async () => (await faced()).length > 15, "the sheet is lettered as the old plan is");
      });
    },
  },
  {
    id: "survey-data-in",
    title: "Survey data from Chat and from Excel arrives on the start screen to be checked, and nothing is made",
    async run({ page, step, note }) {
      // The demo's Chat never sends, so no answer is there to carry a button. The journey starts where the button leaves off: the
      // data waiting in this browser in the shape Chat writes it (the button's rules and that shape have their unit tests).
      const rows = ["Point,Northing,Easting,Height,Code", "1,700000.000,450000.000,12.34,PEG", "2,700000.000,450020.000,12.50,PEG", "3,700020.000,450020.000,12.61,PEG", "4,700020.000,450000.000,12.40,PEG"].join("\n");
      // It waits in the tab's own storage, as Chat leaves it: for nobody by name here, since the demo has no person signed in.
      const leave = (more) => page.evaluate((left) => sessionStorage.setItem("farbaek.survey-handoff", JSON.stringify({ v: 1, at: Date.now(), for: null, leftOut: 0, skipped: [], ...left })), more);
      await step("data left by Chat is shown as a file, read and waiting, and is taken from storage once", async () => {
        await open(page, "/app/survey");
        await leave({ files: [{ name: "Pasted in Chat.csv", content: rows }], leftOut: 2, skipped: ["old-job.csv"] });
        await open(page, "/app/survey/new");
        await eventually(async () => (await page.locator("body").innerText()).includes("survey data from your chat"), "the start screen says the data came from Chat", OPENS);
        const text = await page.locator("body").innerText();
        must(text.includes("Pasted in Chat.csv"), "the carried file isn't listed");
        must(/4 points/.test(text), "the carried rows weren't read as four points");
        must(text.includes("Nothing is made until you do"), "it doesn't say nothing is made yet");
        must(text.includes("2 more lines of your message read as rows"), "it doesn't say that other rows of the message weren't brought");
        must(text.includes("old-job.csv couldn't be brought from Chat"), "it doesn't name the file that couldn't be brought");
        must((await page.evaluate(() => sessionStorage.getItem("farbaek.survey-handoff"))) === null, "the data is still in storage after it was taken");
        must(path(page) === "/app/survey/new", "the start screen left by itself");
      });
      await step("when Chat could bring nothing, the start screen says so and waits for the files", async () => {
        await leave({ files: [] });
        await open(page, "/app/survey/new");
        await eventually(async () => (await page.locator("body").innerText()).includes("Farbaek found no rows of survey data"), "the start screen says nothing could be brought", OPENS);
        must(!(await page.locator("body").innerText()).includes("Pasted in Chat.csv"), "a file is listed though nothing was brought");
        // Data that waited too long is never shown: ten minutes is its limit.
        await page.evaluate((content) => sessionStorage.setItem("farbaek.survey-handoff", JSON.stringify({ v: 1, at: Date.now() - 11 * 60 * 1000, for: null, leftOut: 0, skipped: [], files: [{ name: "Pasted in Chat.csv", content }] })), rows);
        await open(page, "/app/survey/new");
        await page.waitForTimeout(1200);
        must(!(await page.locator("body").innerText()).includes("from your chat"), "data that waited too long was shown");
        must((await page.evaluate(() => sessionStorage.getItem("farbaek.survey-handoff"))) === null, "data that waited too long is still in storage");
      });
      await step("an Excel workbook's sheets are read as files: the points, and the bearings and distances", async () => {
        const input = page.locator('input[type="file"][multiple]:not([accept])').first();
        await input.setInputFiles("src/core/survey/import/testdata/excel-2010-synthetic.xlsx");
        await eventually(async () => (await page.locator("body").innerText()).includes("excel-2010-synthetic.xlsx (Points).csv"), "the workbook's Points sheet is listed", OPENS);
        const text = await page.locator("body").innerText();
        must(text.includes("excel-2010-synthetic.xlsx (Legs).csv"), "the sheet of bearings and distances isn't listed");
        must(text.includes('Read from the sheet "Points"'), "it doesn't say which sheet was read");
        must(/3 cells are formulas/.test(text), "it doesn't say the sheet holds formulas");
        must(/"Notes" has no row of three cells/.test(text), "it doesn't say which sheet was left out");
        note("Points, Legs read; Notes left out and said");
      });
      await step("an older Excel file is refused with what to do, never read as text", async () => {
        const input = page.locator('input[type="file"][multiple]:not([accept])').first();
        await input.setInputFiles({ name: "old.xls", mimeType: "application/vnd.ms-excel", buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]) });
        await eventually(async () => /Excel 97-2003 workbook \(\.xls\), which isn't read/.test(await page.locator("body").innerText()), "the .xls is refused with its reason", OPENS);
      });
    },
  },
  {
    id: "phone",
    phone: true,
    title: "On a phone: five tabs, the palette from the header, and nothing scrolls sideways",
    async run({ page, step }) {
      await step("Home has five tabs at the bottom", async () => {
        await open(page, "/app");
        const tabs = await eventually(async () => {
          const found = await page.evaluate(() => {
            const navs = [...document.querySelectorAll("nav")].filter((n) => {
              const r = n.getBoundingClientRect();
              return r.width > 0 && r.bottom >= window.innerHeight - 4 && getComputedStyle(n).position === "fixed";
            });
            return navs.flatMap((n) => [...n.querySelectorAll("a")].map((a) => a.textContent.trim()));
          });
          return found.length ? found : null;
        }, "the tab bar is drawn");
        must(tabs.length === 5, `the tab bar has ${tabs.length} tabs: ${tabs.join(", ")}`);
      });
      await step("the header's button opens the palette, with its own microphone or none", async () => {
        const opener = page.locator("button[data-open-palette]").first();
        await eventually(async () => {
          await opener.click();
          await sleep(300);
          return (await page.locator("dialog[open]").count()) > 0;
        }, "the palette opens from the header");
        await eventually(async () => (await firstOption(page)).startsWith("What needs me?"), "the first row is What needs me?");
      });
      await step("nothing scrolls sideways, with the palette open or shut", async () => {
        const wide = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        must(!(await wide()), "the page scrolls sideways with the palette open");
        await page.keyboard.press("Escape");
        await sleep(200);
        must(!(await wide()), "the page scrolls sideways");
      });
    },
  },
  {
    id: "public",
    title: "The public site answers: the homepage, the prices, signing in, and a page that isn't there",
    async run({ page, step }) {
      await step("the homepage has one heading and a way into the product", async () => {
        const response = await page.goto(`${BASE}/`, { waitUntil: "load" });
        must(response?.status() === 200, `the homepage answered ${response?.status()}`);
        must((await page.getByRole("heading", { level: 1 }).count()) === 1, "the homepage doesn't have exactly one main heading");
        must((await page.locator('a[href="/sign-in"], a[href^="/sign-in"], a[href="/app"], a[href^="/app"]').count()) > 0, "no way in from the homepage");
      });
      await step("the prices are shown, each with its figure", async () => {
        const response = await page.goto(`${BASE}/pricing`, { waitUntil: "load" });
        must(response?.status() === 200, `pricing answered ${response?.status()}`);
        const prices = ((await page.locator("body").innerText()).match(/\$\d+/g) ?? []).length;
        must(prices >= 3, `only ${prices} prices on the pricing page`);
      });
      await step("the sign-in page has a place for an email address", async () => {
        const response = await page.goto(`${BASE}/sign-in`, { waitUntil: "load" });
        must(response?.status() === 200, `sign-in answered ${response?.status()}`);
        // A server with no accounts set up (the demo) says so instead of showing a form that can't work.
        await eventually(
          async () => (await page.locator('input[type="email"], input[name="email"]').count()) > 0 || (await page.locator("body").innerText()).includes("Sign-in isn't connected on this server"),
          "sign-in has an email field, or says plainly that sign-in isn't connected here",
        );
      });
      await step("a page that isn't there says so, with a way back", async () => {
        const response = await page.goto(`${BASE}/this-page-does-not-exist`, { waitUntil: "load" });
        must(response?.status() === 404, `a missing page answered ${response?.status()}`);
        must((await page.locator('a[href="/"]').count()) > 0, "the missing page has no way home");
      });
    },
  },
];

const chosen = ONLY ? JOURNEYS.filter((j) => ONLY.includes(j.id)) : JOURNEYS;
if (ONLY) for (const id of ONLY) if (!JOURNEYS.some((j) => j.id === id)) throw new Error(`No journey is called "${id}". There are: ${JOURNEYS.map((j) => j.id).join(", ")}.`);
if (!Number.isInteger(REPEAT) || REPEAT < 1 || REPEAT > 20) throw new Error("--repeat is a whole number from 1 to 20.");
// The journeys type into boxes and press things. They are written for the demo's sample data, which can't be changed,
// so they only ever run against this computer.
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(BASE).hostname)) throw new Error(`The journeys run against a local demo only, not ${new URL(BASE).hostname}.`);

const browser = await chromium.launch({ executablePath: chromePath(), headless: true });
const report = { at: new Date().toISOString(), base: BASE, repeat: REPEAT, journeys: [] };
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

/** One walk through a journey, in a browser profile of its own. */
async function walk(journey, round) {
  const ctx = await browser.newContext(
    journey.phone
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" }
      : { viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" },
  );
  const page = await ctx.newPage();
  page.setDefaultTimeout(8_000);
  page.setDefaultNavigationTimeout(OPENS);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message.split("\n")[0]));
  const result = { ok: true, ms: 0, steps: [], notes: [], pageErrors: errors };
  const started = Date.now();
  const step = async (name, run) => {
    const at = Date.now();
    try {
      await run();
      result.steps.push({ name, ok: true, ms: Date.now() - at });
    } catch (e) {
      result.steps.push({ name, ok: false, ms: Date.now() - at, error: e instanceof Error ? e.message.split("\n")[0] : String(e), at: page.url().replace(BASE, "") });
      throw e;
    }
  };
  try {
    await journey.run({ page, step, note: (text) => void result.notes.push(text) });
  } catch (e) {
    result.ok = false;
    // A failure outside a step (the journey's own code) is still said.
    if (!result.steps.some((s) => !s.ok)) result.steps.push({ name: "the journey itself", ok: false, ms: 0, error: e instanceof Error ? e.message.split("\n")[0] : String(e), at: page.url().replace(BASE, "") });
    if (SHOTS) await page.screenshot({ path: join(SHOTS, `${journey.id}${REPEAT > 1 ? `-${round}` : ""}.png`) }).catch(() => undefined);
  }
  // An error thrown by the page's own script fails the journey, whatever its steps said.
  if (errors.length > 0) result.ok = false;
  result.ms = Date.now() - started;
  await ctx.close();
  return result;
}

for (const journey of chosen) {
  const walks = [];
  for (let round = 1; round <= REPEAT; round += 1) walks.push(await walk(journey, round));
  const passed = walks.filter((w) => w.ok).length;
  // Walked more than once, a journey that passes only some of the time is unsteady: that is a failure of its own kind,
  // and worth knowing apart from one that fails every time.
  const result = { id: journey.id, title: journey.title, ok: passed === walks.length, unsteady: passed > 0 && passed < walks.length, passed, walked: walks.length, ...walks.find((w) => !w.ok) ?? walks[0] };
  result.ok = passed === walks.length;
  report.journeys.push(result);
  const failed = result.steps.find((s) => !s.ok);
  const mark = result.ok ? " ok " : result.unsteady ? "UNSTEADY" : "FAIL";
  console.log(`${mark} ${journey.id}: ${journey.title} (${(result.ms / 1000).toFixed(1)} s${REPEAT > 1 ? `, ${passed} of ${walks.length} walks` : ""})`);
  if (failed) console.log(`       at "${failed.name}" on ${failed.at}: ${failed.error}`);
  for (const e of result.pageErrors) console.log(`       the page threw: ${e}`);
}
await browser.close();

writeFileSync(OUT, JSON.stringify(report, null, 2));
const failures = report.journeys.filter((j) => !j.ok);
const steps = report.journeys.reduce((n, j) => n + j.steps.length, 0);
console.log(`\n${report.journeys.length} journeys, ${steps} steps${REPEAT > 1 ? `, each walked ${REPEAT} times` : ""}: ${failures.length === 0 ? "all passed" : `${failures.length} failed (${failures.map((j) => `${j.id}${j.unsteady ? ", unsteady" : ""}`).join("; ")})`}.`);
console.log(`Report: ${OUT}`);
process.exit(failures.length === 0 ? 0 : 1);
