# Sam Chiggins Blackjack

Royal Caribbean 3:2 practice table with a Hi-Lo count, a basic-strategy coach, and Sam on the deal.

## Play

Open `index.html`, or use the GitHub Pages site. The table is a static page: no build step and no server.

Rules default to a cruise-ship shoe: 6 or 8 decks, dealer hits soft 17, double after split, no surrender, blackjack pays 3:2.

## Practice

- Set a bet with the chips, or follow the true-count bet. Rebet repeats the last wager. Two spots play left to right against the same dealer hand.
- Space deals. H, S, D, and P hit, stand, double, and split. I and N answer insurance. R rebets.
- Hide the count or the strategy coach when you want to practice without them. The stack, settings, and those toggles stay in the browser.

## Check the rules

```bash
node test/game.test.js
```
