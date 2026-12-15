/* Count-bet shoe simulation used by the bankroll panel. */
import { Game } from './game.js';
import { money, clampSettings } from './settings.js';
import { TC_ADVANTAGE } from './count.js';

export function autoPlay(game) {
  let guard = 0;
  while (game.state !== 'done' && game.state !== 'idle' && guard < 40) {
    guard += 1;
    if (game.state === 'insurance') {
      if (game.trueCount() >= 3 && game.canAffordInsurance()) game.takeInsurance();
      else game.declineInsurance();
      continue;
    }
    if (game.state !== 'player') break;
    const action = game.advice();
    if (action === 'P' && game.canSplit()) game.split();
    else if (action === 'D' && game.canDouble()) game.double();
    else if (action === 'S') game.stand();
    else if (game.canHit()) game.hit();
    else if (game.currentHand()) game.stand();
    else break;
  }
  return game.state;
}

export function simulate(options) {
  const src = options || {};
  let hands = parseInt(src.hands, 10);
  if (!Number.isFinite(hands)) hands = 5000;
  hands = Math.max(1, Math.min(20000, hands));
  let bank = parseInt(src.bankroll, 10);
  if (!Number.isFinite(bank) || bank < 1) bank = 1000;
  const settings = clampSettings({
    numDecks: src.numDecks,
    penetration: src.penetration,
    unitSize: src.unitSize,
    maxBet: src.maxBet,
    bankrollStart: bank
  });
  const game = new Game(settings);
  game.followCount = true;
  let ruinAt = null;
  let played = 0;
  let maxB = game.bankroll;
  let minB = game.bankroll;
  for (let i = 0; i < hands; i++) {
    const res = game.deal();
    if (!res.ok) { ruinAt = played; break; }
    const state = autoPlay(game);
    if (state !== 'done') {
      return { ok: false, reason: 'Simulator stopped in state ' + state + ' on hand ' + i };
    }
    played += 1;
    maxB = Math.max(maxB, game.bankroll);
    minB = Math.min(minB, game.bankroll);
    if (game.bankroll < 1) { ruinAt = played; break; }
  }
  return {
    ok: true,
    played: played,
    requested: hands,
    start: settings.bankrollStart,
    bankroll: money(game.bankroll),
    max: money(maxB),
    min: money(minB),
    ruin: ruinAt != null,
    ruinAt: ruinAt,
    reshuffles: game.shoe.reshuffles
  };
}
export function buildEv(game) {
  const maxBet = game ? game.settings.maxBet : 12;
  let html = '<table><thead><tr><th>True count</th><th>Approx edge</th><th>Bet</th></tr></thead><tbody>';
  for (let tc = -3; tc <= 8; tc++) {
    const adv = TC_ADVANTAGE[String(tc)] != null ? TC_ADVANTAGE[String(tc)] : (tc > 8 ? 0.045 : -0.025);
    const bet = tc < 1 ? 1 : Math.min(maxBet, Math.max(1, tc));
    html += '<tr><td>' + (tc > 0 ? '+' : '') + tc + '</td><td>' + (adv * 100).toFixed(1) + '%</td><td>' + bet + ' unit' + (bet === 1 ? '' : 's') + '</td></tr>';
  }
  html += '</tbody></table>';
  document.getElementById('ev-table').innerHTML = html;
}

export function runSim(game) {
  const hands = document.getElementById('sim-hands').value;
  const bank = document.getElementById('sim-bank').value;
  const handsN = Number(hands);
  const bankN = Number(bank);
  const results = document.getElementById('sim-results');
  if (!Number.isFinite(handsN) || handsN < 1 || handsN > 20000 || !Number.isFinite(bankN) || bankN < 1) {
    results.innerHTML = '<p class="errors">Use 1 to 20,000 hands and a starting stack of at least 1.</p>';
    return;
  }
  const out = simulate({
    hands: handsN,
    bankroll: bankN,
    numDecks: game.settings.numDecks,
    penetration: game.settings.penetration,
    maxBet: game.settings.maxBet,
    unitSize: game.settings.unitSize
  });
  if (!out.ok) {
    results.textContent = out.reason;
    return;
  }
  const net = money(out.bankroll - out.start);
  results.innerHTML =
    '<p>Hands played: ' + out.played + (out.played !== out.requested ? ' of ' + out.requested : '') + '</p>' +
    '<p>Start ' + out.start + ' units · end ' + out.bankroll + ' units (' + (net > 0 ? '+' : '') + net + ')</p>' +
    '<p>Peak ' + out.max + ' · low ' + out.min + '</p>' +
    '<p>' + (out.ruin ? 'Stack ran out on hand ' + out.ruinAt + '.' : 'Stack survived.') + '</p>' +
    '<p class="note">Shoes shuffled ' + out.reshuffles + ' time' + (out.reshuffles === 1 ? '' : 's') + ', including the opening shuffle.</p>';
}

