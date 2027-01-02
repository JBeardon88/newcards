import { definitions } from "../data/cards";
import { sets } from "../content/catalog";

export interface WikiPage {
  id: string;
  title: string;
  category: string;
  status?: string;
  intro: string;
  sections: { title: string; text?: string[]; links?: string[] }[];
}

const core: WikiPage[] = [
  {
    id: "home", title: "Newcards Wiki", category: "Index",
    intro: "The reference library for Newcards. A place to connect the game's design, rules, setting, and card catalogue.",
    sections: [
      {title: "Foundations", links: ["design-philosophy", "rules"]},
      {title: "The world and its cards", links: ["lore", "sets", "card-index"]},
    ],
  },
  {
    id: "design-philosophy", title: "Design philosophy", category: "Foundations", status: "Planned article",
    intro: "Reserved for the project's guiding principles and design decisions. This article has not yet been written.",
    sections: [{title: "Related pages", links: ["rules", "lore"]}],
  },
  {
    id: "rules", title: "Rules", category: "Foundations", status: "Planned article",
    intro: "Reserved for the authoritative rules reference. The existing game engine remains unchanged; this is not yet a rulebook.",
    sections: [{title: "Future structure", links: ["turn-structure", "combat", "ownership"]}, {title: "See also", links: ["card-index", "design-philosophy"]}],
  },
  ...[
    ["turn-structure", "Turn structure"],
    ["combat", "Combat"],
    ["ownership", "Ownership and card history"],
  ].map(([id,title]) => ({
    id, title, category: "Rules", status: "Planned article",
    intro: "This page is reserved for future rule documentation.",
    sections: [{title: "See also", links: ["rules", "card-index"]}],
  })),
  {
    id: "lore", title: "Lore", category: "World",
    intro: "The setting and factions of Newcards. Existing set identities and gameplay observations are retained; further lore is to come. These are not new canon.",
    sections: [{title: "Sets and factions", links: ["sets", ...Object.values(sets).map(s => "set-" + s.setId)]}],
  },
  {
    id: "sets", title: "Sets", category: "World",
    intro: "The published card sets in the current build.",
    sections: [{title: "Set profiles", links: Object.values(sets).map(s => "set-" + s.setId)}],
  },
  {
    id: "card-index", title: "Card catalogue", category: "Reference",
    intro: "Card definitions are drawn directly from the current game's data. These are designs, not particular owned copies.",
    sections: Object.values(sets).map(s => ({title: s.name, links: definitions.filter(d=>d.setId===s.setId).map(d=>"card-"+d.definitionId)})),
  },
];
const setNotes: Record<string, string> = {
  funguys: "Play for growing creature networks and sustained board presence: Mycelium Guardian and Networked Resilience reward network creatures; Fungal Growth scales a creature at upkeep; Regrowth recovers a creature from the temporary graveyard.",
  technocracy: "Play for equipment and energy infrastructure: Tactical Drone discounts artifacts; Power Grid and Battery Array supply energy; Plasma Rifle boosts attacks, while EMP Pulse and Code Erasure disrupt enemy permanent cards.",
};
const setPages: WikiPage[] = Object.values(sets).map(set => {
  const content = definitions.filter(d => d.setId === set.setId);
  const types = ["CREATURE","ARTIFACT","AUGMENTATION","SPELL"] as const;
  return {
    id: "set-"+set.setId, title: set.name, category: "Sets",
    intro: set.art.title + " · Set version " + set.version,
    sections: [
      {title:"Overview", text:[content.length+" collectible designs · "+types.map(type=>content.filter(d=>d.cardType===type).length+" "+type.toLowerCase()+"s").join(" · ")]},
      {title:"Gameplay identity", text:[setNotes[set.setId] ?? "Strategy notes are still to come."]},
      {title:"Card designs", links:content.map(d=>"card-"+d.definitionId)},
      {title:"See also", links:["sets","lore","card-index"]},
    ],
  };
});
const cardPages: WikiPage[] = definitions.map(d=>({
  id:"card-"+d.definitionId, title:d.name, category:"Cards",
  intro: d.cardType.toLowerCase()+" · "+d.cost+" energy",
  sections:[
    {title:"Card text", text:[d.rulesText || "No additional rules text."]},
    {title:"See also", links:["set-"+d.setId,"card-index"]},
  ],
}));
export const wikiPages = [...core,...setPages,...cardPages];
export const wikiById = Object.fromEntries(wikiPages.map(p=>[p.id,p])) as Record<string,WikiPage>;
export const wikiHref = (id: string) => "#wiki/"+encodeURIComponent(id);
export function wikiIdFromHash(hash: string): string | undefined {
  if (!hash.startsWith("#wiki/")) return;
  try { return decodeURIComponent(hash.slice(6)); } catch { return "home"; }
}
export function searchWiki(query: string): WikiPage[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  return wikiPages.filter(p=>{
    const full = [p.title,p.category,p.intro,...p.sections.flatMap(s=>[s.title,...(s.text??[])])].join(" ").toLowerCase();
    return tokens.every(t=>full.includes(t));
  }).sort((a,b)=>Number(b.title.toLowerCase().includes(query.trim().toLowerCase()))-Number(a.title.toLowerCase().includes(query.trim().toLowerCase())));
}
