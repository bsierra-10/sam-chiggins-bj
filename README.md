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

## File layout

The page is static. `index.html` is markup only, `css/table.css` is the layout, and the scripts are native ES modules with relative paths so GitHub Pages can serve them from `/sam-chiggins-bj/` without a build.

- `js/game.js` deals the shoe and pays the hands.
- `js/count.js` is the Hi-Lo count and the basic-strategy chart.
- `js/chart.js` draws that chart into the dialog.
- `js/dealer.js` is Sam Chiggins' lines.
- `js/settings.js` clamps and checks the table rules.
- `js/storage.js` reads and writes the saved stack and toggles.
- `js/analysis.js` is the true-count edge table and the bankroll simulator.
- `js/ui.js` renders the table and the menu.
- `js/main.js` starts the page.
- `assets/sam.jpg` is the dealer portrait.

Open `index.html` through the Pages site, or from a local static server (`python3 -m http.server`). A module page needs that HTTP origin; a `file://` address will not load the scripts.
