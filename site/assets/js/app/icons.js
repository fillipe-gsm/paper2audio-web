import { svg } from "./dom.js";

/** @type {Record<string, string[]>} */
const PATHS = {
  book: [
    "M4 19.5A2.5 2.5 0 0 1 6.5 17H20",
    "M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z",
    "M9 7h6M9 11h4",
  ],
  upload: ["M12 16V4", "m7 9 5-5 5 5", "M5 20h14"],
  headphones: [
    "M4 14v-2a8 8 0 0 1 16 0v2",
    "M4 14a2 2 0 0 1 2-2h1v6H6a2 2 0 0 1-2-2Z",
    "M20 14a2 2 0 0 0-2-2h-1v6h1a2 2 0 0 0 2-2Z",
  ],
  history: ["M3 12a9 9 0 1 0 3-6.7", "M3 4v5h5", "M12 7v5l3 2"],
  download: ["M12 3v12", "m7 10 5 5 5-5", "M5 21h14"],
  trash: [
    "M4 7h16",
    "M10 11v6",
    "M14 11v6",
    "M6 7l1 13h10l1-13",
    "M9 7V4h6v3",
  ],
  close: ["M6 6l12 12", "M18 6 6 18"],
  plus: ["M12 5v14", "M5 12h14"],
  check: ["m5 12 4 4L19 6"],
  alert: [
    "M12 9v4",
    "M12 17h.01",
    "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
  ],
  sparkles: [
    "m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z",
    "M19 3v4",
    "M21 5h-4",
  ],
  file: [
    "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z",
    "M14 2v6h6",
  ],
  arrowRight: ["M5 12h14", "m13 6 6 6-6 6"],
  play: ["m8 5 11 7-11 7Z"],
  pause: ["M9 5v14", "M15 5v14"],
  lock: ["M5 11h14v10H5z", "M8 11V7a4 4 0 0 1 8 0v4"],
  clock: ["M12 7v5l3 2", "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z"],
  refresh: [
    "M21 12a9 9 0 0 1-15 6.7",
    "M3 12a9 9 0 0 1 15-6.7",
    "M3 4v5h5",
    "M21 20v-5h-5",
  ],
  volume: ["M11 5 6 9H3v6h3l5 4Z", "M15 9a4 4 0 0 1 0 6", "M18 6a8 8 0 0 1 0 12"],
};

/**
 * @param {keyof typeof PATHS} name
 * @param {{ size?: number, className?: string }} [options]
 * @returns {SVGElement}
 */
export function icon(name, { size = 20, className = "icon" } = {}) {
  const paths = PATHS[name] ?? PATHS.file;
  return svg(
    "svg",
    {
      class: className,
      viewBox: "0 0 24 24",
      width: size,
      height: size,
      "aria-hidden": "true",
      focusable: "false",
    },
    paths.map((d) => svg("path", { d })),
  );
}
