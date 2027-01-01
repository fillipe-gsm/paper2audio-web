import { describe, expect, it } from "vitest";

import { renderAdSlot } from "../../site/assets/js/app/components/ads.js";
import { config } from "../../site/assets/js/app/config.js";

describe("ad slot", () => {
  it("renders a house placeholder with no third-party script by default", () => {
    expect(config.ads.ethicaladsId).toBe("");
    expect(config.ads.carbonadsId).toBe("");

    const slot = renderAdSlot({});
    expect(slot?.tagName).toBe("ASIDE");
    expect(slot?.className).toContain("ad-slot--house");
    expect(slot?.querySelectorAll("script")).toHaveLength(0);
    expect(slot?.querySelector("[data-ea-publisher]")).toBeNull();
  });

  it("renders the EthicalAds embed when a publisher id is configured", () => {
    const slot = renderAdSlot({ ethicaladsId: "paper2audio" });
    expect(slot?.querySelector("[data-ea-publisher]")?.getAttribute("data-ea-publisher")).toBe(
      "paper2audio",
    );
    expect(slot?.querySelector("[data-ea-type]")?.getAttribute("data-ea-type")).toBe(
      "image",
    );
  });

  it("renders the Carbon embed script when a placement id is configured", () => {
    const slot = renderAdSlot({ carbonadsId: "CK7DC" });
    const script = slot?.querySelector("script");
    expect(script?.getAttribute("src")).toBe(
      "https://cdn.carbonads.com/carbon.js?serve=CK7DC&placement=paper2audio",
    );
  });

  it("prefers EthicalAds when both ids are configured", () => {
    const slot = renderAdSlot({ ethicaladsId: "paper2audio", carbonadsId: "CK7DC" });
    expect(slot?.querySelector("script")).toBeNull();
    expect(slot?.querySelector("[data-ea-publisher]")).not.toBeNull();
  });
});
