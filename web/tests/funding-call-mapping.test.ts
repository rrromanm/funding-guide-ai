import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  toFundingCallBody,
  type FundingOpportunityFormValues,
} from "@/features/opportunities/components/funding-opportunity-form";
import FundingOpportunityDetail from "@/features/opportunities/components/funding-opportunity-detail";
import { copenhagenDate, formatOpportunityDate, getNextOpening, millisecondsUntilCopenhagenMidnight } from "@/features/opportunities/lib/date-format";
import type { FundingCallDetails } from "@/lib/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

function values(overrides: Partial<FundingOpportunityFormValues> = {}): FundingOpportunityFormValues {
  return {
    title: "  Funding title  ",
    summary: "  summary  ",
    description: "  description  ",
    eligibility: "  eligible  ",
    fundingBody: "  funder  ",
    fundingLevel: "national",
    funderType: "foundation",
    sourceUrl: "  https://example.org  ",
    amountMin: "0",
    amountMax: "1000.50",
    ngoEligible: false,
    status: "OPEN",
    recurringCall: true,
    themes: ["Culture"],
    targetGroups: ["Young people"],
    fundingRounds: [],
    ...overrides,
  };
}

describe("toFundingCallBody", () => {
  it("normalizes the form and builds the complete API payload", () => {
    expect(toFundingCallBody(values())).toEqual({
      title: "Funding title",
      summary: "summary",
      description: "description",
      eligibility: "eligible",
      fundingBody: "funder",
      sourceUrl: "https://example.org",
      level: "national",
      funderType: "foundation",
      status: "open",
      recurring: true,
      ngoEligible: false,
      budgetMin: 0,
      budgetMax: 1000.5,
      rounds: [],
      themes: ["Culture"],
      targetGroups: ["Young people"],
    });
  });

  it("sends explicit cleared values rather than omitting edited fields", () => {
    expect(toFundingCallBody(values({
      title: "  ", summary: "", eligibility: " ", fundingBody: "",
      sourceUrl: "  ", fundingLevel: "", funderType: "",
      amountMin: "", amountMax: "", themes: [], targetGroups: [],
      status: "CLOSED", recurringCall: false, ngoEligible: true,
    }))).toMatchObject({
      title: "", summary: "", eligibility: "", fundingBody: "",
      sourceUrl: null, level: null, funderType: null,
      budgetMin: null, budgetMax: null, themes: [], targetGroups: [],
      status: "closed", recurring: false, ngoEligible: true,
    });
  });

  it("omits empty rounds and preserves partially completed dates with nulls", () => {
    const round = { id: "1", title: "Round", openDate: "", deadline: "", decisionDate: "", expectedNextOpenDate: "" };
    const body = toFundingCallBody(values({
      fundingRounds: [round, { ...round, id: "2", deadline: "2027-02-01" }],
    }));
    expect(body.rounds).toEqual([{
      openDate: null,
      deadlineDate: "2027-02-01",
      decisionDate: null,
      expectedNextOpenDate: null,
    }]);
  });

  it("preserves manually entered opening and reopening dates", () => {
    const body = toFundingCallBody(values({
      fundingRounds: [{ id: "1", title: "Round", openDate: "2027-01-02", expectedNextOpenDate: "2028-01-03" }],
    }));
    expect(body.rounds).toEqual([{
      openDate: "2027-01-02", deadlineDate: null, decisionDate: null, expectedNextOpenDate: "2028-01-03",
    }]);
  });
});

describe("getNextOpening", () => {
  const today = "2026-12-11";
  const round = { id: "1", title: "Round" };

  it("selects the earliest opening across rounds and distinguishes estimates", () => {
    expect(getNextOpening([
      { ...round, openDate: "2027-02-01" },
      { ...round, expectedNextOpenDate: "2027-01-01" },
    ], today)).toEqual({ date: "2027-01-01", kind: "estimated" });
    expect(getNextOpening([
      { ...round, openDate: "2027-01-01" },
      { ...round, expectedNextOpenDate: "2027-02-01" },
    ], today)).toEqual({ date: "2027-01-01", kind: "confirmed" });
  });

  it("includes today and prefers a confirmed opening on a tie", () => {
    expect(getNextOpening([
      { ...round, expectedNextOpenDate: "2026-12-11" },
      { ...round, openDate: "2026-12-11" },
    ], today)).toEqual({ date: "2026-12-11", kind: "confirmed" });
    expect(getNextOpening([{ ...round, expectedNextOpenDate: "2026-12-11" }], today))
      .toEqual({ date: "2026-12-11", kind: "estimated" });
  });

  it("ignores missing, invalid, and expired dates", () => {
    expect(getNextOpening([
      { ...round, openDate: "2026-02-30", expectedNextOpenDate: "2026-12-10" },
      { ...round, openDate: "not a date" },
      round,
    ], today)).toBeUndefined();
    expect(formatOpportunityDate("2026-02-30")).toBe("—");
    expect(formatOpportunityDate("2026-12-11")).toBe("11 Dec 2026");
  });
});

describe("Copenhagen calendar dates", () => {
  it("returns the same business date in different host timezones", () => {
    const originalTimezone = process.env.TZ;
    const instant = new Date("2026-12-11T23:30:00Z");
    try {
      process.env.TZ = "UTC";
      const serverDate = copenhagenDate(instant);
      process.env.TZ = "America/Los_Angeles";
      expect(copenhagenDate(instant)).toBe(serverDate);
      expect(serverDate).toBe("2026-12-12");
    } finally {
      if (originalTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = originalTimezone;
    }
  });

  it("uses Copenhagen dates on both sides of midnight", () => {
    expect(copenhagenDate(new Date("2026-12-11T22:59:59.999Z"))).toBe("2026-12-11");
    expect(copenhagenDate(new Date("2026-12-11T23:00:00.000Z"))).toBe("2026-12-12");
    const rounds = [{ id: "1", title: "Round", openDate: "2026-12-11" }];
    expect(getNextOpening(rounds, copenhagenDate(new Date("2026-12-11T22:59:59.999Z")))).toEqual({ date: "2026-12-11", kind: "confirmed" });
    expect(getNextOpening(rounds, copenhagenDate(new Date("2026-12-11T23:00:00.000Z")))).toBeUndefined();
  });

  it.each([
    ["spring", "2026-03-28T23:00:00Z", 23],
    ["autumn", "2026-10-24T22:00:00Z", 25],
  ])("schedules the next midnight across the %s clock change", (_season, start, hours) => {
    expect(millisecondsUntilCopenhagenMidnight(new Date(start))).toBe(hours * 60 * 60 * 1000);
  });
});

describe("reopening details", () => {
  const call: FundingCallDetails = {
    id: "1", title: "Test call", summary: "Summary", description: "Description", fundingBody: "Funder",
    fundingLevel: "national", currency: "DKK", eligibility: "Eligible", ngoEligible: true,
    status: "CLOSED", recurringCall: true, themes: [], fundingRounds: [], reasons: [],
  };

  afterEach(() => vi.useRealTimers());

  it.each([
    ["confirmed", [{ id: "1", title: "Round 1", openDate: "2027-01-02" }], "Confirmed opening", "02 Jan 2027"],
    ["estimated", [{ id: "1", title: "Round 1", expectedNextOpenDate: "2027-02-03" }], "Estimated reopening", "03 Feb 2027"],
    ["unavailable", [{ id: "1", title: "Round 1", expectedNextOpenDate: "2026-01-01" }], "Next opening", "Reopening information unavailable"],
  ])("renders %s reopening information", (_case, fundingRounds, label, value) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 11, 12));
    const html = renderToStaticMarkup(createElement(FundingOpportunityDetail, { initialCall: { ...call, fundingRounds }, initialReferenceDate: "2026-12-11" }));
    expect(html).toContain(label);
    expect(html).toContain(value);
    if (_case === "unavailable") expect(html).toContain("01 Jan 2026");
  });
});
