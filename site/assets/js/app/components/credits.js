import { el } from "../dom.js";
import { icon } from "../icons.js";
import {
  creditUnit,
  formatCredits,
  formatDateTime,
  formatMinutes,
} from "../format.js";

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderCreditsBadge(state) {
  const account = state.account;
  const value = account ? formatCredits(account.available_credits) : "—";
  const title = account
    ? `${formatCredits(account.free_credits_remaining)} free + ${formatCredits(account.purchased_credits)} purchased · resets ${formatDateTime(account.resets_at)}`
    : "Credit balance unavailable";

  return el(
    "span",
    { class: "credits-badge", title },
    el("span", { class: "credits-badge__dot", "aria-hidden": "true" }),
    el("span", { class: "credits-badge__value" }, value),
    el("span", { class: "muted" }, account ? creditUnit(account.available_credits) : "credits"),
  );
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderHeader(state) {
  const historyCount = state.history.length;
  const signedIn = Boolean(state.account && state.account.anonymous === false);

  return el(
    "div",
    { class: "header-inner" },
    el(
      "a",
      { class: "brand", href: "/" },
      el(
        "span",
        { class: "brand-mark", "aria-hidden": "true" },
        icon("book", { size: 24 }),
      ),
      el(
        "span",
        { class: "brand-text" },
        el("strong", {}, "Paper to Audio"),
        el("span", {}, "Scientific PDFs, narrated"),
      ),
    ),
    el("span", { class: "beta-badge" }, "Public beta"),
    el(
      "nav",
      { class: "header-nav", "aria-label": "Primary" },
      el(
        "a",
        {
          class: "nav-link is-current",
          href: "/app/",
          "aria-current": "page",
        },
        "Converter",
      ),
      el(
        "button",
        {
          class: "nav-link",
          type: "button",
          "data-action": "history",
        },
        icon("history"),
        "History",
        historyCount > 0
          ? el("span", { class: "nav-link__count" }, String(historyCount))
          : null,
      ),
      el(
        "a",
        {
          class: "nav-link",
          href: "/login?next=/app/",
          title: signedIn ? state.account.email ?? "Account" : null,
        },
        signedIn ? "Account" : "Sign in",
      ),
      signedIn
        ? el(
            "button",
            {
              class: "nav-link",
              type: "button",
              "data-action": "sign-out",
            },
            "Sign out",
          )
        : null,
    ),
    el(
      "div",
      { class: "header-actions" },
      renderCreditsBadge(state),
    ),
  );
}

/**
 * @param {any} state
 * @returns {HTMLElement}
 */
export function renderAccountCard(state) {
  const account = state.account;
  const capabilities = state.capabilities;
  const secondsPerCredit = Number(capabilities?.seconds_per_credit ?? 600);

  if (!account) {
    return el(
      "section",
      { class: "card card--compact account-card" },
      el(
        "div",
        { class: "card-head" },
        el("h2", { class: "card-title" }, "Your credits"),
        el("span", { class: "chip" }, "Unavailable"),
      ),
      el(
        "p",
        { class: "muted small" },
        "The credit balance could not be loaded.",
      ),
      el(
        "button",
        {
          class: "button button--secondary button--small button--block",
          type: "button",
          "data-action": "refresh-account",
        },
        icon("refresh"),
        "Try again",
      ),
    );
  }

  const available = Number(account.available_credits ?? 0);
  const free = Number(account.free_credits_remaining ?? 0);
  const purchased = Number(account.purchased_credits ?? 0);

  return el(
    "section",
    { class: "card card--compact account-card" },
    el(
      "div",
      { class: "card-head" },
      el("h2", { class: "card-title" }, "Your credits"),
      el(
        "span",
        { class: "chip" },
        account.anonymous ? "Anonymous" : "Signed in",
      ),
    ),
    el(
      "div",
      { class: "account-card__number" },
      el("span", { class: "account-card__value" }, formatCredits(available)),
      el(
        "span",
        { class: "account-card__unit" },
        `${creditUnit(available)} available`,
      ),
    ),
    el(
      "p",
      { class: "muted small" },
      available > 0
        ? `About ${formatMinutes(available * secondsPerCredit)} of estimated audio.`
        : "No credits left right now.",
    ),
    el(
      "dl",
      { class: "stat-list" },
      el(
        "div",
        {},
        el("dt", {}, "Free today"),
        el("dd", {}, formatCredits(free)),
      ),
      el(
        "div",
        {},
        el("dt", {}, "Purchased"),
        el("dd", {}, formatCredits(purchased)),
      ),
      el(
        "div",
        {},
        el("dt", {}, "Daily allowance"),
        el(
          "dd",
          {},
          `${formatCredits(account.credits_per_day)} ${creditUnit(account.credits_per_day)}`,
        ),
      ),
    ),
    el(
      "p",
      { class: "account-card__reset muted small" },
      "Resets ",
      el("span", { title: formatDateTime(account.resets_at) }, formatDateTime(account.resets_at)),
      ". Unused free credits do not roll over.",
    ),
    el(
      "p",
      { class: "account-card__packs small" },
      el("a", { href: "/pricing/" }, "See credit packs"),
      " — available after the beta.",
    ),
    el(
      "p",
      { class: "account-card__auth small" },
      account.anonymous
        ? [
            el("a", { href: "/login?next=/app/" }, "Sign in"),
            " to keep your documents and credits across devices.",
          ]
        : [
            account.email
              ? `Signed in as ${account.email}. `
              : "Signed in. ",
            el("a", { href: "/login?next=/app/" }, "Manage account"),
            " · ",
            el(
              "button",
              {
                class: "link-button",
                type: "button",
                "data-action": "sign-out",
              },
              "Sign out",
            ),
          ],
    ),
  );
}
