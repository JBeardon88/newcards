import { describe, expect, it } from "vitest";
import { wikiPages, wikiById, searchWiki, wikiHref, wikiIdFromHash } from "../src/wiki/pages";
import { definitions } from "../src/data/cards";
describe("Newcards reference wiki", () => {
  it("has unique page ids and no dangling links", () => {
    expect(new Set(wikiPages.map(p=>p.id)).size).toBe(wikiPages.length);
    for (const p of wikiPages) for (const s of p.sections) for (const id of s.links??[])
      expect(wikiById[id], p.id+" → "+id).toBeDefined();
  });
  it("covers every actual collectible card exactly once", () => {
    expect(wikiPages.filter(p=>p.category==="Cards")).toHaveLength(definitions.length);
    for (const d of definitions) expect(wikiById["card-"+d.definitionId].title).toBe(d.name);
  });
  it("supports shareable page fragments, including card IDs", () => {
    for (const p of wikiPages) expect(wikiIdFromHash(wikiHref(p.id))).toBe(p.id);
    expect(wikiIdFromHash("#wiki/%xx")).toBe("home");
    expect(wikiIdFromHash("#other")).toBeUndefined();
  });
  it("returns sensible search results and marks unwritten rules as planned", () => {
    expect(searchWiki("plasma rifle")[0].title).toBe("Plasma Rifle");
    expect(searchWiki("design philosophy")[0].id).toBe("design-philosophy");
    expect(searchWiki("nonsense123")).toEqual([]);
    expect(wikiById.rules.status).toBe("Planned article");
  });
});
