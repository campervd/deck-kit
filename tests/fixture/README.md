# Test deck for npm test

A three-slide deck, built and passed by the kit (navy-rust design), kept here as source only: `deck.html`, `content.md`, `design.md`, `brief.md` and two diagram specs in `diagrams\` (one lane diagram, one flow). `npm test` copies it to `decks\zz-hardening-*`, adds the fonts and the build command as `npm run new-deck` would, builds it, and removes the copies.

Don't edit it unless the build's rules change; after any edit, run `npm test` and make sure that tests 1 and 2 still pass.
