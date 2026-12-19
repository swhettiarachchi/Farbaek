// Where a menu opens, and how tall it may be (stage 370). Measured once, as the menu opens, and kept apart from the page so it can be tested.

/** The edges of a box on the screen, as getBoundingClientRect gives them. */
export interface Edges {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface MenuPlace {
  /** One of the two is set: the list hangs from the button's bottom edge, or stands on its top edge. */
  top: number | null;
  bottom: number | null;
  left: number;
  /** The height there is between the button and the edge of the screen it opens toward. A longer list scrolls inside. */
  room: number;
}

export const MENU_WIDTH = 256;
/** Between the list and its button, and between the list and the edge of the screen. */
const GAP = 6;
const EDGE = 8;
/** With less than this below the button, a list opens above it, when there is more room there. */
const ENOUGH = 280;

/**
 * Beside the button, below it unless there isn't room. `frame` is set when the list sits in something with a transform (the
 * chat's root while the iPhone keyboard is open): "fixed" counts from that frame, and the frame is what can be seen.
 */
export function placeMenu({ button, screen, frame, align }: { button: Edges; screen: { width: number; height: number }; frame: Edges | null; align: "start" | "end" }): MenuPlace {
  const seen = { top: frame ? Math.max(0, frame.top) : 0, bottom: frame ? Math.min(screen.height, frame.bottom) : screen.height };
  const below = seen.bottom - button.bottom;
  const above = button.top - seen.top;
  const up = below < ENOUGH && above > below;
  const wanted = align === "end" ? button.right - MENU_WIDTH : button.left;
  return {
    top: up ? null : button.bottom + GAP - (frame?.top ?? 0),
    bottom: up ? (frame?.bottom ?? screen.height) - button.top + GAP : null,
    left: Math.max(EDGE, Math.min(screen.width - MENU_WIDTH - EDGE, wanted)) - (frame?.left ?? 0),
    room: Math.max(0, Math.floor((up ? above : below) - GAP - EDGE)),
  };
}
