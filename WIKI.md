# Newcards wiki

The wiki is a read-only, in-game reference maintained alongside the game code. The
small page registry in `src/wiki/pages.ts` is the source of truth for navigation,
page text, related pages, and section headings. Git provides the revision history.
No new database or public editing system is involved.

## Structure

- Home
  - Design philosophy (planned)
  - Rules (planned)
    - Turn structure
    - Combat
    - Ownership and card history
  - Lore
    - Sets: Funguys and Technocracy
  - Card catalogue (automatically generated from current definitions)

To add a page, supply a stable slug, title, category, introduction and sections;
link its slug in relevant sections. Links use `#wiki/<id>` and retain browser
back/forward and direct-link support. Search and backlinks derive from the
registry, not a manual index. Unwritten articles are explicitly marked planned.
Keep claims grounded in the game; don't turn draft philosophy into rules or
invent setting canon. The wiki does not mutate the player's collection or save.
