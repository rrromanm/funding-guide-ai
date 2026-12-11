import { mock } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import FundingOpportunityDetail from "@/features/opportunities/components/funding-opportunity-detail";
import { copenhagenDate } from "@/features/opportunities/lib/date-format";
import type { FundingCallDetails, FundingRound } from "@/lib/types";

const router = {
  back: () => {}, forward: () => {}, refresh: () => {}, push: () => {}, replace: () => {}, prefetch: () => {}, bfcacheId: "test",
};

function makeCall(fundingRounds: FundingRound[]): FundingCallDetails {
  return {
    id: "1", title: "Example opportunity", summary: "Summary", description: "Description", fundingBody: "Example funder",
    fundingLevel: "national", currency: "DKK", eligibility: "Eligible", ngoEligible: true,
    status: "CLOSED", recurringCall: true, themes: [], fundingRounds, reasons: [],
  };
}

function renderDetail(fundingRounds: FundingRound[], serverTime = "2026-12-11T12:00:00Z") {
  const call = makeCall(fundingRounds);
  const originalTimezone = process.env.TZ;
  process.env.TZ = "UTC";
  mock.timers.enable({ apis: ["Date"], now: new Date(serverTime) });
  try {
    return renderToString(createElement(AppRouterContext.Provider, { value: router },
      createElement(FundingOpportunityDetail, { initialCall: call, initialReferenceDate: copenhagenDate() })));
  } finally {
    mock.timers.reset();
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  }
}

test.describe("Copenhagen date hydration", () => {
  test.use({ timezoneId: "America/Los_Angeles" });
  let clientScript: string;

  test.beforeAll(async () => {
    const result = await build({
      absWorkingDir: process.cwd(),
      stdin: {
        resolveDir: process.cwd(),
        loader: "tsx",
        contents: `import React from "react";
          import { hydrateRoot } from "react-dom/client";
          import Detail from "./features/opportunities/components/funding-opportunity-detail";
          window.hydrationErrors = [];
          window.hydrateDetail = (call, referenceDate) => hydrateRoot(document.getElementById("root"),
            React.createElement(Detail, { initialCall: call, initialReferenceDate: referenceDate }),
            { onRecoverableError: (error) => window.hydrationErrors.push(error.message) });`,
      },
      bundle: true,
      write: false,
      platform: "browser",
      format: "iife",
      jsx: "automatic",
      alias: { "@": process.cwd() },
      define: { "process.env": '{"NODE_ENV":"development"}' },
      plugins: [{
        name: "next-browser-stubs",
        setup(bundler) {
          bundler.onResolve({ filter: /^next\/(link|navigation)$/ }, (args) => ({ path: args.path, namespace: "next-stub" }));
          bundler.onLoad({ filter: /.*/, namespace: "next-stub" }, (args) => ({
            resolveDir: process.cwd(),
            contents: args.path === "next/link"
              ? 'import React from "react"; export default function Link(props) { return React.createElement("a", props, props.children); }'
              : 'export function useRouter() { return { push() {}, refresh() {} }; }',
          }));
        },
      }],
    });
    clientScript = result.outputFiles[0].text;
  });

  test("hydrates consistently when Copenhagen midnight passes before the browser mounts", async ({ page }) => {
    page.on("pageerror", (error) => console.error("Hydration harness:", error.message));
    const rounds = [{ id: "1", title: "Round 1", expectedNextOpenDate: "2026-12-11" }];
    await page.clock.install({ time: new Date("2026-12-11T23:00:01Z") });
    await page.setContent(`<div id="root">${renderDetail(rounds, "2026-12-11T22:59:59Z")}</div>`);
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe("America/Los_Angeles");
    await expect(page.getByRole("heading", { name: "Estimated reopening" })).toBeVisible();
    await page.addScriptTag({ content: clientScript });
    await page.evaluate((call) => {
      const browser = window as unknown as { hydrateDetail: (value: FundingCallDetails, date: string) => void };
      browser.hydrateDetail(call, "2026-12-11");
    }, makeCall(rounds));
    await expect(page.getByText("Reopening information unavailable")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { hydrationErrors: string[] }).hydrationErrors)).toEqual([]);
  });

  test("updates an open page at Copenhagen midnight without a reload", async ({ page }) => {
    page.on("pageerror", (error) => console.error("Hydration harness:", error.message));
    const rounds = [{ id: "1", title: "Round 1", openDate: "2026-12-11" }];
    await page.clock.install({ time: new Date("2026-12-11T22:59:59Z") });
    await page.setContent(`<div id="root">${renderDetail(rounds)}</div>`);
    await page.addScriptTag({ content: clientScript });
    await page.evaluate((call) => {
      const browser = window as unknown as { hydrateDetail: (value: FundingCallDetails, date: string) => void };
      browser.hydrateDetail(call, "2026-12-11");
    }, makeCall(rounds));
    await expect(page.getByRole("heading", { name: "Confirmed opening" })).toBeVisible();
    await page.clock.fastForward(1000);
    await expect(page.getByText("Reopening information unavailable")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { hydrationErrors: string[] }).hydrationErrors)).toEqual([]);
  });
});

for (const scenario of [
  { name: "confirmed", rounds: [{ id: "1", title: "Round 1", openDate: "2027-01-02", expectedNextOpenDate: "2027-02-01" }], label: "Confirmed opening", value: "02 Jan 2027" },
  { name: "estimated", rounds: [{ id: "1", title: "Round 1", expectedNextOpenDate: "2027-02-03" }], label: "Estimated reopening", value: "03 Feb 2027" },
  { name: "unavailable", rounds: [{ id: "1", title: "Round 1", expectedNextOpenDate: "2026-01-01" }], label: "Next opening", value: "Reopening information unavailable" },
]) {
  test(`shows ${scenario.name} reopening information`, async ({ page }) => {
    await page.setContent(renderDetail(scenario.rounds));
    await expect(page.getByRole("heading", { name: scenario.label })).toBeVisible();
    await expect(page.getByText(scenario.value, { exact: true }).first()).toBeVisible();
    if (scenario.name === "unavailable") await expect(page.getByText("Estimated next opening: 01 Jan 2026")).toBeVisible();
  });
}