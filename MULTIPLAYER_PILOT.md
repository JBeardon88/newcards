# Newcards private multiplayer pilot (local only)

## What is built

This branch retains the shipped single-player game and adds a separate local, no-payment,
two-human prototype. It is intentionally not the public Arcade build or a finished hosted service.
The temporary operator has full authority over this local pilot database, including issuance, erasure,
and freezing by stopping its service. No claims of decentralized ownership, trustlessness, or
blockchain proof are made.

Run from a clean checkout with the existing Node dependencies installed:

```sh
npm test
npm run build
npm run multiplayer
```

Open **http://127.0.0.1:4174/multiplayer.html** in two independent browser profiles (not two
ordinary tabs sharing localStorage). Create handles, copy each private recovery key into a
safe place, create a challenge in one browser and enter its code in the other. Play, settle
after a winner, then reverse seats for the rematch. The winner may capture one eligible deployed
artifact, or decline. Select a captured collectible as the preferred copy when creating/joining a
new match to guarantee inclusion in the deck. Use the inspect-history control on its later card.

Both profiles are backed by the same temporary central authority. That authority gives each player
a one-time free starter grant (two copies of every collectible definition, enough for several matches)
and auto-builds legal decks with the selected preferred card if supplied. No third-party accounts,
purchases, gift cards, paid currency, or gas fees exist. Permanent losses apply only to this pilot.

Server state is an ignored local JSON file, `.pilot/data.json`; it includes identity token hashes,
collections, rooms and match state. Back it up privately while the server is stopped. Do not
commit or share it; do not reuse it as a publicly reachable database. Browser sessions hold a random
bearer recovery key. Keep this key private; no key rotation or recovery service exists. Restarting
the same server with its same data file and using the same key resumes the match. If either player
disconnects the match waits for their return (no automatic forfeit). Only the winner can settle;
nothing transfers before settlement. The pilot caps users at 24 and has no automated replenishment
after collections are exhausted.

## Architecture

The original "human"/"ai" rules labels are now used **as match-local seats** inside an adapter.
The central pilot layer has its own durable UUID player and collectible records. Prior histories
are not rewritten when a seat changes. The engine uses a temporary profile mapped to the seats;
settlement's original loss, survival and capture eligibility rules are reused, with automatic AI
loot explicitly disabled. Newly appended history events are remapped from seats to persistent
player IDs, with the same card ID, serial, mint record, and original owner preserved. The original V1
settlement default remains unchanged.

HTTP accepts no client-supplied state patches. It binds action to the bearer-key identity and
match seat, validates via the engine, rejects stale revisions and duplicate request-key conflicts,
and atomically writes the whole next state with a file rename. Repeated identical command and
settlement requests do not apply twice. The projection sends public board and graveyard, only the
requester's hand, deck counts rather than order, and filtered public event text. It deliberately
omits seed, RNG state, raw command/events, opponent hand and deck IDs. Discards are public once in
the graveyard. The separate React pilot screen exposes playable phase, targeting, combat,
equipment, concession, history, winner choice and return-to-lobby actions. Main V1 UI is untouched.

Tests:

- `npm test` (original 83 plus two authority integration tests) drives an actual legal artifact
  deployment, concession, capture, repeated settlement, service restart and seat reversal,
  then plays the identical collectible again against the original owner.
- `npm run test:multiplayer-http` executes two authenticated local HTTP clients against the actual server, verifies the browser entry and transformed client script, rejects unauthenticated/spoofed requests and direct database reads, transfers an artifact once, restarts the server twice and plays that same artifact in a rematch with seats reversed. Passed.
- `npm run test:multiplayer-ui` is an additional browser smoke script which opens independent Chromium browser profiles, joins and advances a
  match, checks attempts to read private data or spoof actor, reloads both browsers, restarts
  the server, settles, and verifies both return to lobby. It uses only temporary test data.
  Set PLAYWRIGHT_CHROMIUM_EXECUTABLE if your Chromium path is not /usr/bin/chromium. The cloud image lacks a working Chromium binary; this browser proof is not yet verified.

## Before any public/friends-facing pilot

This Node/Vite server is for a trusted local machine only; never expose its port to the internet.
The proof-of-concept JSON adapter is single-process, single-writer. It does not support distributed
writers, crash-durable fsync, backups/restore testing, authenticated invites, production TLS,
session revocation, recovery, rate-limiting, content-version negotiation, or fair dispute resolution.
A private host needs these and a tested privacy boundary; no public deployment or invitations
are commissioned by this branch.

Next route: replace the synchronous JSON commit store with a versioned durable transaction store
(SQLite or Sites Worker/D1, with transactional/CAS semantics), run the same service-level tests,
and use a separate private participant-facing deploy with HTTPS. An exported content/rules version,
account recovery/invite issuance and safe operator backup/restore process are prerequisites.
Operators should publish explicit pilot terms, including what happens to copies when the experiment
ends and that refunds/purchases do not exist. Only then give friends starter collections and a
practice round, and observe whether the captured sword actually matters to them.

The hosted pilot will still be centralized. Durable player/instance IDs and event provenance give
a migration seam, not an ownership proof. The final ownership design needs evidence that an
independent player can verify, retain and transfer the object even if the operator disappears,
and enough readable card/rules data and agreed settlement authority to continue playing. Nothing
in this branch assumes a token or a fee-bearing external market.
