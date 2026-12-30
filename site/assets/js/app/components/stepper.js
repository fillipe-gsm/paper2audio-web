import { el } from "../dom.js";

/**
 * @param {1 | 2 | 3} current
 * @returns {HTMLElement}
 */
export function stepper(current) {
  const steps = ["Upload", "Review", "Listen"];
  return el(
    "ol",
    { class: "stepper", "aria-label": "Conversion steps" },
    steps.map((label, index) => {
      const number = /** @type {1 | 2 | 3} */ (index + 1);
      const className =
        number === current
          ? "is-current"
          : number < current
            ? "is-complete"
            : "";
      return el(
        "li",
        {
          class: className,
          "aria-current": number === current ? "step" : undefined,
        },
        label,
      );
    }),
  );
}
