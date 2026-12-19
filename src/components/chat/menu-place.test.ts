import { describe, expect, it } from "vitest";
import { MENU_WIDTH, placeMenu } from "./menu-place";

const box = (left: number, top: number, width = 120, height = 40) => ({ left, top, right: left + width, bottom: top + height });
const laptop = { width: 1280, height: 800 };

describe("where a menu opens (stage 370)", () => {
  it("opens below the button, as tall as the room down to the edge of the screen", () => {
    const p = placeMenu({ button: box(1100, 10), screen: laptop, frame: null, align: "end" });
    expect(p).toEqual({ top: 56, bottom: null, left: 1220 - MENU_WIDTH, room: 800 - 50 - 14 });
  });

  it("opens above a button near the bottom, and its top stays on the screen however long the list", () => {
    for (const height of [400, 650, 800, 1080]) {
      const button = box(940, height - 80);
      const p = placeMenu({ button, screen: { width: 1280, height }, frame: null, align: "end" });
      expect(p.top).toBeNull();
      // The list stands on its bottom edge: at its tallest, its top edge is still 8 from the top of the screen.
      expect(height - p.bottom! - p.room).toBe(8);
    }
  });

  it("takes the side with more room when neither has enough", () => {
    expect(placeMenu({ button: box(40, 60), screen: { width: 700, height: 300 }, frame: null, align: "end" }).top).not.toBeNull();
    expect(placeMenu({ button: box(40, 200), screen: { width: 700, height: 300 }, frame: null, align: "end" }).top).toBeNull();
  });

  it("stays on the screen sideways, at either edge", () => {
    expect(placeMenu({ button: box(0, 10, 30), screen: { width: 375, height: 812 }, frame: null, align: "end" }).left).toBe(8);
    expect(placeMenu({ button: box(360, 10, 15), screen: { width: 375, height: 812 }, frame: null, align: "start" }).left).toBe(375 - MENU_WIDTH - 8);
  });

  it("with the iPhone keyboard open, counts from the part of the page that can be seen", () => {
    // The chat's root is moved down by 120 and is 420 tall: what is above and below it is out of sight.
    const frame = { top: 120, bottom: 540, left: 0, right: 390 };
    const up = placeMenu({ button: box(200, 480), screen: { width: 390, height: 844 }, frame, align: "end" });
    expect(up.top).toBeNull();
    expect(up.bottom).toBe(540 - 480 + 6);
    expect(up.room).toBe(480 - 120 - 14);
    const down = placeMenu({ button: box(200, 130), screen: { width: 390, height: 844 }, frame, align: "end" });
    expect(down.top).toBe(170 + 6 - 120);
    expect(down.room).toBe(540 - 170 - 14);
  });

  it("never gives a height below nothing", () => {
    expect(placeMenu({ button: box(10, 0, 40, 100), screen: { width: 375, height: 100 }, frame: null, align: "end" }).room).toBe(0);
  });
});
