import { afterEach, describe, expect, it, vi } from "vitest";
import type { VerifiedCitation } from "./citations";
import { NEEDS_TOKEN, checkTreatment, checkTreatmentAll, shortNames, treatmentQuery } from "./treatment";

describe("shortNames", () => {
  it("keeps the party a case is named after", () => {
    expect(shortNames("Roe v. Wade")).toEqual(["Roe", "Wade"]);
    expect(shortNames("Lemon v. Kurtzman")).toEqual(["Lemon", "Kurtzman"]);
  });

  // "overruled State" would match a large slice of the reporter.
  it("drops parties that name nobody in particular", () => {
    expect(shortNames("United States v. Nixon")).toEqual(["Nixon"]);
    expect(shortNames("State v. Jones")).toEqual(["Jones"]);
    expect(shortNames("Brown v. Board of Education")).toEqual(["Brown"]);
  });

  it("takes the last word of a long party name", () => {
    expect(shortNames("Bell Atlantic Corp. v. Twombly")).toEqual(["Twombly"]);
  });
});

describe("treatmentQuery", () => {
  const q = treatmentQuery("108713", ["Roe"]);

  it("only counts phrases that name the case", () => {
    expect(q).toContain('"overruled Roe"');
    expect(q).toContain("cites:(108713)");
    // A bare "overruled" matched 11,215 of the 30,407 opinions citing Miranda.
    expect(q).not.toMatch(/\(overruled OR/);
  });

  it("excludes the case name used as an adjective", () => {
    expect(q).toContain('NOT ("overruled Roe objection"');
  });
});

describe("checkTreatment", () => {
  const roe = {
    verdict: "verified",
    opinionId: "108713",
    resolvedCase: "Roe v. Wade",
  } as unknown as VerifiedCitation;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  // CourtListener answers 401 to every anonymous search, so asking is pointless.
  it("sends nothing and says what is missing when there is no token", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("COURTLISTENER_TOKEN", "");

    const seen: string[] = [];
    await checkTreatmentAll([roe, roe], (_, t) => seen.push(t.note));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(seen).toEqual([NEEDS_TOKEN, NEEDS_TOKEN]);
  });

  it("sends the token and lists the later opinions", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        count: 19,
        results: [
          { caseName: "Dobbs v. Jackson Women's Health Organization", court: "scotus", dateFiled: "2022-06-24", absolute_url: "/opinion/1/dobbs/" },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const t = await checkTreatment(roe, "abc123");

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/api/rest/v4/search/");
    expect((init.headers as Record<string, string>).Authorization).toBe("Token abc123");
    expect(t.status).toBe("discussed");
    expect(t.discussing).toBe(19);
    expect(t.opinions[0].url).toBe("https://www.courtlistener.com/opinion/1/dobbs/");
  });

  // A bad token must not read as "no later history".
  it("reports a rejected token as unchecked", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));

    const t = await checkTreatment(roe, "wrong");

    expect(t.status).toBe("unchecked");
    expect(t.note).toContain("rejected COURTLISTENER_TOKEN");
  });
});
