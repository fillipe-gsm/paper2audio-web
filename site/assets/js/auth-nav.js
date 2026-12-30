import { trackSignInIfPending } from "./analytics.js";

/**
 * Reflect the signed-in account in static page headers.
 *
 * Header sign-in links opt in with [data-auth-link]. When /v1/account reports
 * a session, the link becomes "Account" and a "Sign out" button is added next
 * to it. Anonymous visitors and failed requests leave the static link alone.
 */

const link = document.querySelector("[data-auth-link]");
if (link instanceof HTMLAnchorElement) {
  const next = window.location.pathname || "/";

  fetch("/v1/account", {
    credentials: "same-origin",
    cache: "no-store",
    headers: { Accept: "application/json" },
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((account) => {
      if (!account || account.anonymous !== false) return;

      trackSignInIfPending(account);

      link.textContent = "Account";
      link.href = `/login?next=${next}`;
      if (typeof account.email === "string" && account.email) {
        link.title = `Signed in as ${account.email}`;
      }

      const signOut = document.createElement("button");
      signOut.type = "button";
      signOut.className = "nav-link";
      signOut.textContent = "Sign out";
      signOut.addEventListener("click", async () => {
        signOut.disabled = true;
        try {
          const response = await fetch("/auth/logout", {
            method: "POST",
            credentials: "same-origin",
          });
          if (!response.ok) throw new Error("Sign out failed");
          window.location.reload();
        } catch {
          signOut.disabled = false;
        }
      });
      link.after(signOut);
    })
    .catch(() => {
      // Stay with the static sign-in link if the account probe fails.
    });
}
