import { money, clampSettings, validateSettings } from './settings.js';
import { describeTotal, HILO } from './count.js';
import { Game, handVerdict, Card, hostessDue, syncHostessNote } from './game.js';
import { buildEv, runSim } from './analysis.js';
import { buildChart, chartFocus } from './chart.js';
import { QUOTES } from './dealer.js';
import { loadStore, saveStored } from './storage.js';

const ACTION = { H: 'Hit', S: 'Stand', D: 'Double', P: 'Split' };
const $ = (id) => document.getElementById(id);

let game;
let sessionAnchor = 1000;
let hostessNoted = 0;
const BRI_LINES = [
  'Three in a row? Need some help carrying those chips back to your cabin?',
  'The casino is getting nervous, and I am getting curious. Want an escort upstairs?',
  'That streak is warmer than the promenade at sunset. I can walk you to your cabin.',
  'Keep this up and they will name a deck chair after you. I will save the one beside it.',
  'I have seen a lot of winning streaks. Yours is the one I would stick around for.'
];
const SAM_ON_BRI = [
  'Easy, Bishop Dario. This one is counting cards, not collecting cabin numbers.',
  'She is trouble, sailor. The good kind. The shoe is still mine, though.',
  'Cabin service can wait. You have a count to finish.',
  'Bishop Dario likes a winner. I like a player who knows when to stand. Back to the table.'
];
let speechLock = null;
let spokenRound = 0;
let flirtDeck = [];
let tip69Deck = [];

function moneyText(units) {
  const n = money(units);
  const shown = Number.isInteger(n) ? String(n) : n.toFixed(1);
  const dollars = money(n * game.settings.unitSize);
  const d = Number.isInteger(dollars) ? String(dollars) : dollars.toFixed(2);
  return shown + 'u ($' + d + ')';
}

function saveStore() {
  const data = {
    settings: game.settings,
    sessionAnchor: sessionAnchor,
    prefs: {
      showCount: $('show-count').checked,
      showCoach: $('show-coach').checked,
      speed: document.body.dataset.speed,
      twoSpots: game.twoSpots,
      followCount: game.followCount,
      tipped: !$('tip69-btn').hidden,
      hostess: $('hostess').checked
    },
    session: {
      bankroll: game.bankroll,
      roundsPlayed: game.roundsPlayed,
      roundsWon: game.roundsWon,
      handsWon: game.handsWon,
      tips: game.tips,
      nextBets: game.nextBets.slice(),
      lastCommitted: game.lastCommitted
    },
    table: game.toSnapshot()
  };
  saveStored(data);
}

function boot() {
  const saved = loadStore();
  const settings = clampSettings(saved.settings || {});
  const prefs = saved.prefs || {};
  const session = saved.session || {};
  let restored = null;
  try {
    if (saved.table) restored = Game.fromSnapshot(saved.table);
  } catch (err) {
    restored = null;
  }
  if (restored) {
    game = restored;
  } else {
    game = new Game(settings);
    if (Number.isFinite(session.bankroll)) {
      game.bankroll = session.bankroll;
      game.roundsPlayed = session.roundsPlayed || 0;
      game.roundsWon = session.roundsWon || 0;
      game.handsWon = session.handsWon || 0;
      game.tips = session.tips || 0;
      if (Array.isArray(session.nextBets) && session.nextBets.length) game.nextBets = session.nextBets.slice();
      if (Array.isArray(session.lastCommitted)) game.lastCommitted = session.lastCommitted.slice();
    }
    const mid = saved.table && saved.table.state && saved.table.state !== 'idle' && saved.table.state !== 'done';
    if (mid && Array.isArray(session.lastCommitted)) {
      const refund = session.lastCommitted.reduce((sum, bet) => sum + (Number(bet) || 0), 0);
      game.bankroll = money(game.bankroll + refund);
    }
    game.followCount = prefs.followCount !== false;
    if (prefs.twoSpots) game.setTwoSpots(true);
  }
  sessionAnchor = Number.isFinite(saved.sessionAnchor) ? saved.sessionAnchor : settings.bankrollStart;
  document.body.dataset.speed = prefs.speed || 'normal';
  $('show-count').checked = prefs.showCount !== false;
  $('show-coach').checked = prefs.showCoach !== false;
  $('follow-count').checked = game.followCount;
  $('two-spots').checked = game.twoSpots;
  $('tip69-btn').hidden = !prefs.tipped;
  $('hostess').checked = prefs.hostess !== false;
  hostessNoted = game.winStreak || 0;
  fillSettingsForm();
  $('anim-speed').value = document.body.dataset.speed;
  spokenRound = game.roundsPlayed;
  buildChart(chartFocus(game));
  buildEv(game);
  buildCountLesson();
  render();
}

function fillSettingsForm() {
  $('num-decks').value = String(game.settings.numDecks);
  $('penetration').value = String(Math.round(game.settings.penetration * 100));
  $('unit-size').value = String(game.settings.unitSize);
  $('max-bet').value = String(game.settings.maxBet);
  $('bankroll-start').value = String(game.settings.bankrollStart);
}

function suitName(suit) {
  return { '♠': 'spades', '♥': 'hearts', '♦': 'diamonds', '♣': 'clubs' }[suit] || 'card';
}

function cardEl(card, hidden) {
  const el = document.createElement('div');
  el.className = 'card pop' + (card && card.isRed() ? ' red' : '') + (hidden ? ' back' : '');
  el.setAttribute('role', 'img');
  if (hidden || !card) {
    el.setAttribute('aria-label', 'Face-down card');
    return el;
  }
  el.setAttribute('aria-label', card.rank + ' of ' + suitName(card.suit));
  const center = (card.rank === 'A' || card.rank === 'J' || card.rank === 'Q' || card.rank === 'K')
    ? '<span class="big">' + card.suit + '</span>'
    : '<span class="big">' + card.rank + '</span><span class="mid">' + card.suit + '</span>';
  el.innerHTML =
    '<span class="corner tl"><span class="cr">' + card.rank + '</span><span class="cs">' + card.suit + '</span></span>' +
    '<span class="center">' + center + '</span>' +
    '<span class="corner br"><span class="cr">' + card.rank + '</span><span class="cs">' + card.suit + '</span></span>';
  return el;
}

function miniCard(rank, suit, hidden) {
  const el = cardEl(hidden ? null : new Card(rank, suit || '♠'), !!hidden);
  el.classList.remove('pop');
  return el;
}

function countText(n) {
  return (n > 0 ? '+' : '') + n;
}

function hiloStep(rank, suit, caption, count) {
  const step = document.createElement('div');
  step.className = 'hilo-step';
  step.appendChild(miniCard(rank, suit, !rank));
  const who = document.createElement('span');
  who.className = 'hilo-who';
  who.textContent = caption || '';
  const rc = document.createElement('strong');
  rc.textContent = count == null ? '' : countText(count);
  step.append(who, rc);
  return step;
}

const DRILL_CARDS = [['4', '♠'], ['K', '♥'], ['7', '♦'], ['3', '♣'], ['A', '♠'], ['6', '♥'], ['9', '♦'], ['2', '♣']];
let drill = { i: 0, rc: 0, phase: 'flip', note: '' };

function renderDrill() {
  const root = $('hilo-drill');
  if (!root) return;
  root.innerHTML = '';
  const status = document.createElement('p');
  status.className = 'lesson-note';
  status.textContent = 'Running count ' + countText(drill.rc) + (drill.note ? '. ' + drill.note : '');
  root.appendChild(status);
  const row = document.createElement('div');
  row.className = 'mini-row';
  for (let k = 0; k < drill.i; k++) row.appendChild(miniCard(DRILL_CARDS[k][0], DRILL_CARDS[k][1]));
  if (drill.i < DRILL_CARDS.length) {
    row.appendChild(drill.phase === 'guess'
      ? miniCard(DRILL_CARDS[drill.i][0], DRILL_CARDS[drill.i][1])
      : miniCard(null, null, true));
  }
  root.appendChild(row);
  if (drill.i >= DRILL_CARDS.length) {
    const again = document.createElement('button');
    again.type = 'button';
    again.className = 'drill-btn';
    again.textContent = 'Deal another slice';
    again.addEventListener('click', () => {
      drill = { i: 0, rc: 0, phase: 'flip', note: '' };
      renderDrill();
    });
    root.appendChild(again);
    return;
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'drill-btn';
  if (drill.phase === 'flip') {
    btn.textContent = 'Flip next card';
    btn.addEventListener('click', () => {
      drill.phase = 'guess';
      drill.note = '';
      renderDrill();
    });
    root.appendChild(btn);
    return;
  }
  const rank = DRILL_CARDS[drill.i][0];
  const next = drill.rc + HILO[rank];
  const choices = document.createElement('div');
  choices.className = 'drill-choices';
  [drill.rc - 1, drill.rc, drill.rc + 1].forEach(n => {
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'drill-btn';
    pick.textContent = countText(n);
    pick.addEventListener('click', () => {
      if (n === next) {
        drill.rc = next;
        drill.i += 1;
        drill.phase = 'flip';
        drill.note = 'Correct';
      } else {
        drill.note = 'That card is ' + countText(HILO[rank]) + '. The count is ' + countText(next);
      }
      renderDrill();
    });
    choices.appendChild(pick);
  });
  root.appendChild(choices);
}

function buildCountLesson() {
  const values = $('hilo-values');
  if (!values) return;
  const groups = [
    ['+1', [['2', '♠'], ['3', '♥'], ['4', '♦'], ['5', '♣'], ['6', '♠']]],
    ['0', [['7', '♥'], ['8', '♠'], ['9', '♦']]],
    ['−1', [['10', '♠'], ['J', '♥'], ['Q', '♦'], ['K', '♣'], ['A', '♥']]]
  ];
  values.innerHTML = '';
  groups.forEach(([tag, cards]) => {
    const group = document.createElement('div');
    group.className = 'hilo-group';
    const label = document.createElement('strong');
    label.className = 'hilo-tag ' + (tag === '+1' ? 'plus' : tag === '−1' ? 'minus' : 'zero');
    label.textContent = tag;
    const row = document.createElement('div');
    row.className = 'mini-row';
    cards.forEach(([rank, suit]) => row.appendChild(miniCard(rank, suit)));
    group.append(label, row);
    values.appendChild(group);
  });
  const example = $('hilo-example');
  example.innerHTML = '';
  let rc = 0;
  [['5', '♥'], ['K', '♠'], ['3', '♦'], ['9', '♣'], ['A', '♥'], ['6', '♠']].forEach(([rank, suit]) => {
    rc += HILO[rank];
    example.appendChild(hiloStep(rank, suit, '', rc));
  });
  const hand = $('hilo-hand');
  hand.innerHTML = '';
  [['5', '♥', 'You', 1], ['3', '♦', 'Upcard', 2], ['K', '♠', 'You', 1]].forEach(step => {
    hand.appendChild(hiloStep(step[0], step[1], step[2], step[3]));
  });
  hand.appendChild(hiloStep(null, null, 'Hole', null));
  const hole = hand.lastElementChild.querySelector('strong');
  if (hole) hole.textContent = 'later';
  renderDrill();
}

function showSpeech(text) {
  const el = $('speech');
  el.textContent = text || '';
  el.classList.toggle('show', !!text);
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}
function nextOf(deck, source) {
  if (!deck.length) {
    const copy = source.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i]; copy[i] = copy[j]; copy[j] = tmp;
    }
    deck.push.apply(deck, copy);
  }
  return deck.pop();
}

function syncBetsFromCount() {
  if (!game.busy() && game.followCount) game.useCountBet();
}

function render() {
  const notes = document.querySelector('.notes');
  const parked = $('coach');
  if (parked && notes && parked.parentElement !== notes) notes.appendChild(parked);
  syncBetsFromCount();
  const hideCount = !$('show-count').checked;
  document.querySelectorAll('.hideable').forEach(el => { el.hidden = hideCount; });
  $('count-panel').classList.toggle('count-off', hideCount);
  const tcNum = game.trueCount();
  $('tc-short').textContent = (tcNum > 0 ? '+' : '') + tcNum;
  $('rc-short').textContent = (game.runningCount > 0 ? '+' : '') + game.runningCount;
  const stack = game.displayBankroll();
  $('stack').textContent = moneyText(stack);
  const session = money(stack - sessionAnchor);
  $('session').textContent = (session > 0 ? '+' : '') + moneyText(session);
  const shuffling = !game.busy() && (game.shoe.pastCut || game.shoe.cardsLeft() <= game.shoe.cutRemaining);
  $('true-count').textContent = (game.trueCount() > 0 ? '+' : '') + game.trueCount() + (shuffling ? ' · shuffles' : '');
  $('running-count').textContent = (game.runningCount > 0 ? '+' : '') + game.runningCount;
  $('decks-left').textContent = shuffling ? game.settings.numDecks.toFixed(1) : (game.unseenCards() / 52).toFixed(1);
  const rec = game.recommendedBet();
  $('count-bet').textContent = rec ? moneyText(rec) : '—';

  const holeHidden = game.dealer.cards.length > 1 && !game.holeCounted;
  const dc = $('dealer-cards');
  dc.innerHTML = '';
  game.dealer.cards.forEach((card, i) => dc.appendChild(cardEl(card, holeHidden && i === 1)));
  if (!game.dealer.cards.length) $('dealer-total').textContent = '';
  else if (holeHidden) $('dealer-total').textContent = 'shows ' + game.dealer.cards[0].rank;
  else $('dealer-total').textContent = describeTotal(game.dealer.cards, false);

  const ph = $('player-hands');
  ph.innerHTML = '';
  const current = game.currentHand();
  game.spots.forEach(spot => {
    spot.hands.forEach((hand, hi) => {
      const box = document.createElement('div');
      box.className = 'hand' + (hand === current ? ' active' : '');
      const spotLabel = (game.twoSpots || game.spots.length > 1 ? 'Spot ' + (hand.spotIndex + 1) + ' · ' : '') +
        (spot.hands.length > 1 ? 'Hand ' + (hi + 1) + ' · ' : '');
      const onPhone = phoneMedia.matches;
      const label = onPhone ? spotLabel.replace(/ · $/, '') : spotLabel + moneyText(hand.bet);
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = label;
      if (!label) meta.hidden = true;
      const cards = document.createElement('div');
      cards.className = 'cards';
      hand.cards.forEach(card => cards.appendChild(cardEl(card, false)));
      const total = document.createElement('div');
      total.className = 'total';
      let line = describeTotal(hand.cards, hand.fromSplit) + (hand.doubled ? ' · doubled' : '');
      if (hand.settled) {
        const r = hand.result || 0;
        line += ' · ' + (r > 0 ? '+' : '') + moneyText(r);
        if (hand.insuranceResult) line += ' · insurance ' + (hand.insuranceResult > 0 ? '+' : '') + moneyText(hand.insuranceResult);
      }
      total.textContent = line;
      box.append(meta, cards, total);
      const verdict = handVerdict(hand);
      if (verdict) {
        const stamp = document.createElement('div');
        stamp.className = 'verdict ' + (verdict === 'LOSE' ? 'lose' : verdict === 'PUSH' ? 'push' : 'win');
        stamp.textContent = verdict;
        box.appendChild(stamp);
      }
      ph.appendChild(box);
    });
  });
  ph.classList.toggle('multi', ph.children.length > 1);

  $('rounds-line').textContent = game.roundsPlayed
    ? game.roundsPlayed + ' · ' + game.roundsWon + ' won'
    : '0';
  $('hands-won').textContent = String(game.handsWon);

  const result = $('hand-result');
  if (game.state === 'done' && game.roundNet != null) {
    const net = game.roundNet;
    result.textContent = 'Round ' + (net > 0 ? '+' : '') + moneyText(net);
  } else {
    result.textContent = '';
  }

  const coach = $('coach');
  if ($('show-coach').checked && game.state === 'player' && game.advice()) {
    const name = ACTION[game.advice()] || game.advice();
    let text = 'Play ' + name;
    if (game.coach && game.coach.correct) {
      const was = ACTION[game.coach.correct] || game.coach.correct;
      text = (game.coach.ok ? 'Correct: ' + was : 'Incorrect. Basic strategy: ' + was) + '. Next: ' + name;
    }
    coach.textContent = text;
    coach.className = game.coach && game.coach.correct && !game.coach.ok ? 'bad' : (game.coach && game.coach.ok ? 'ok' : '');
  } else if ($('show-coach').checked && game.coach && game.coach.correct && game.state === 'done') {
    const was = ACTION[game.coach.correct] || game.coach.correct;
    coach.textContent = game.coach.ok ? 'Correct: ' + was : 'Incorrect. Basic strategy: ' + was;
    coach.className = game.coach.ok ? 'ok' : 'bad';
  } else if ($('show-coach').checked && game.state === 'insurance') {
    const tc = game.trueCount();
    coach.textContent = 'Basic strategy declines insurance.' +
      ($('show-count').checked ? ' The count takes it at true +3' + (tc >= 3 ? ' (you are there).' : ' (you are at ' + (tc > 0 ? '+' : '') + tc + ').') : '');
    coach.className = '';
  } else {
    coach.textContent = '';
    coach.className = '';
  }
  const activeBox = document.querySelector('.hand.active');
  if (activeBox && coach.textContent && game.state === 'player') activeBox.appendChild(coach);
  else document.querySelector('.notes').appendChild(coach);

  if (game.state === 'done' && spokenRound !== game.roundsPlayed && speechLock !== 'tip') {
    spokenRound = game.roundsPlayed;
    const lines = game.outcome === 'win' ? QUOTES.DEALER_COMPLIMENTS
      : game.outcome === 'lose' ? QUOTES.DEALER_ROASTS
      : ['Push. The sea stays calm... for now.'];
    showSpeech(pick(lines));
    const photo = $('dealer-photo');
    photo.classList.remove('win', 'lose');
    photo.classList.add(game.outcome === 'lose' ? 'lose' : 'win');
  }

  maybeBri();
  renderBets();
  renderActions();
  layoutForViewport();
  renderFeltBet();
  $('follow-count').checked = game.followCount;
  $('two-spots').checked = game.twoSpots;
  $('new-shoe-btn').disabled = game.busy();
  $('two-spots').disabled = game.busy();
  const applyBtn = document.querySelector('#settings-form button[type="submit"]');
  if (applyBtn) applyBtn.disabled = game.busy();
}

function chip(text, aria, fn, wide) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip' + (wide ? ' wide' : '');
  b.textContent = text;
  b.setAttribute('aria-label', aria);
  b.addEventListener('click', fn);
  return b;
}

function renderBets() {
  const wrap = $('bet-rows');
  const betting = !game.busy();
  wrap.hidden = !betting;
  wrap.innerHTML = '';
  if (!betting) return;
  const n = game.twoSpots ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const row = document.createElement('div');
    row.className = 'bet-row';
    const who = n === 1 ? 'bet' : 'spot ' + (i + 1);
    const units = game.nextBets[i] || 1;
    const name = document.createElement('span');
    name.className = 'spot-name';
    name.textContent = n === 1 ? 'Bet' : 'S' + (i + 1);
    row.appendChild(name);
    const amt = document.createElement('strong');
    amt.className = 'bet-amt';
    amt.textContent = String(units);
    amt.title = moneyText(units);
    amt.setAttribute('aria-label', who + ' ' + moneyText(units));
    row.append(
      chip('−', 'Decrease ' + who + ' by 1', () => { game.nudgeBet(i, -1); saveStore(); render(); }),
      amt,
      chip('+1', 'Add 1 to ' + who, () => { game.nudgeBet(i, 1); saveStore(); render(); }, true),
      chip('+5', 'Add 5 to ' + who, () => { game.nudgeBet(i, 5); saveStore(); render(); }, true),
      chip('Max', 'Bet the maximum on ' + who, () => {
        game.followCount = false;
        game.setBet(i, game.settings.maxBet);
        saveStore();
        render();
      }, true)
    );
    wrap.appendChild(row);
  }
}

const phoneMedia = window.matchMedia('(max-width: 600px), (max-height: 450px) and (orientation: landscape)');

function renderFeltBet() {
  const el = $('felt-bet');
  const inHand = game.state === 'player' || game.state === 'insurance';
  if (!phoneMedia.matches || !inHand || !game.spots.length) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  const parts = game.spots.map((spot, i) => {
    const stake = spot.hands.reduce((sum, hand) => sum + hand.bet, 0);
    return (game.spots.length > 1 ? 'S' + (i + 1) + ' ' : 'Bet ') + moneyText(stake);
  });
  el.hidden = false;
  el.textContent = parts.join(' · ');
}

function layoutForViewport() {
  const phone = phoneMedia.matches;
  const actions = $('actions');
  const slot = $('felt-slot');
  const dockMain = document.querySelector('.dock-main');
  const chart = $('chart-btn');
  const inHand = game.state === 'player' || game.state === 'insurance';
  if (phone && inHand) {
    if (actions.parentElement !== slot) slot.appendChild(actions);
  } else if (actions.parentElement !== dockMain) {
    dockMain.insertBefore(actions, chart);
  }
  const box = $('session-box');
  const hud = $('count-panel');
  const trueLine = $('true-line');
  const handsLine = $('hands-won-line');
  if (phone) {
    box.insertBefore($('stack-line'), handsLine);
    box.insertBefore($('session-line'), handsLine);
    box.insertBefore($('rounds-line-wrap'), handsLine);
  } else {
    hud.insertBefore($('stack-line'), trueLine);
    hud.insertBefore($('session-line'), trueLine);
    hud.appendChild($('rounds-line-wrap'));
  }
}

function renderActions() {
  const box = $('actions');
  box.innerHTML = '';
  function btn(id, text, key, enabled, fn) {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = id;
    b.textContent = text;
    if (key) b.setAttribute('aria-keyshortcuts', key);
    b.disabled = !enabled;
    b.addEventListener('click', fn);
    box.appendChild(b);
    return b;
  }
  if (game.state === 'insurance') {
    const allBj = game.allHands().every(h => h.isBlackjack());
    const cost = moneyText(game.insuranceCost()).replace(/ \(.*/, '');
    if (game.canAffordInsurance()) {
      btn('insure-btn', (allBj ? 'Even money' : 'Insurance') + ' ' + cost, 'I', true, () => act(() => game.takeInsurance()));
    }
    btn('no-insure-btn', 'No insurance', 'N', true, () => act(() => game.declineInsurance()));
  } else if (game.busy()) {
    if (game.canHit()) btn('hit-btn', 'Hit', 'H', true, () => act(() => game.hit()));
    if (game.currentHand()) btn('stand-btn', 'Stand', 'S', true, () => act(() => game.stand()));
    if (game.canDouble()) btn('double-btn', 'Double', 'D', true, () => act(() => game.double()));
    if (game.canSplit()) btn('split-btn', 'Split', 'P', true, () => act(() => game.split()));
  } else {
    btn('deal-btn', 'Deal', 'Space', true, onDeal);
  }
}

function act(fn) {
  speechLock = null;
  fn();
  $('notice').textContent = game.phaseMessage || '';
  saveStore();
  render();
}

function onDeal() {
  speechLock = null;
  const res = game.deal();
  if (!res.ok) {
    $('notice').textContent = res.reason;
    showSpeech(res.reason.indexOf('empty') !== -1
      ? "You're tapped out, sailor. Hit reset if you want back in."
      : res.reason);
  } else {
    $('notice').textContent = '';
    if (game.state === 'insurance') showSpeech('Ace up. Insurance pays 2 to 1 and costs half of each bet.');
    else showSpeech('');
  }
  saveStore();
  render();
}

function briOpen() {
  return $('bri-modal').classList.contains('show');
}

function overlaysOpen() {
  return !$('menu').hidden || $('strategy-modal').classList.contains('show') || briOpen();
}

function onKey(e) {
  if (e.repeat) return;
  const tag = (e.target && e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
  if (e.key === 'Escape') {
    if (briOpen()) closeBri();
    else if ($('strategy-modal').classList.contains('show')) closeChart();
    else if (!$('menu').hidden) closeMenu();
    return;
  }
  if (overlaysOpen() || tag === 'button') return;
  const k = e.key.toLowerCase();
  if (k === ' ' || e.code === 'Space') {
    e.preventDefault();
    if (!game.busy() && !$('panel-table').hidden) onDeal();
  } else if (k === 'h' && game.canHit()) act(() => game.hit());
  else if (k === 's' && game.currentHand()) act(() => game.stand());
  else if (k === 'd' && game.canDouble()) act(() => game.double());
  else if (k === 'p' && game.canSplit()) act(() => game.split());
  else if (k === 'i' && game.state === 'insurance' && game.canAffordInsurance()) act(() => game.takeInsurance());
  else if (k === 'n' && game.state === 'insurance') act(() => game.declineInsurance());
  else if (k === 'r' && !game.busy()) {
    if (game.rebet()) { saveStore(); render(); }
  }
}

function showTab(name) {
  ['table', 'ev', 'rules'].forEach(tab => {
    $('panel-' + tab).hidden = tab !== name;
    $('tab-' + tab).setAttribute('aria-selected', tab === name ? 'true' : 'false');
  });
  $('dock').hidden = name !== 'table';
  if (name === 'ev') buildEv(game);
}

function maybeBri() {
  hostessNoted = syncHostessNote(hostessNoted, game.winStreak || 0);
  if (!$('hostess').checked || game.state !== 'done') {
    if (game.busy()) closeBri();
    return;
  }
  if (!hostessDue(game.winStreak) || hostessNoted === game.winStreak) return;
  if ($('strategy-modal').classList.contains('show')) return;
  hostessNoted = game.winStreak;
  openBri();
}

function openBri() {
  const n = Math.max(0, Math.floor(game.winStreak / 3) - 1);
  $('bri-line').textContent = BRI_LINES[n % BRI_LINES.length];
  const modal = $('bri-modal');
  modal.hidden = false;
  modal.classList.add('show');
  $('bri-keep').focus();
}

function closeBri() {
  const modal = $('bri-modal');
  if (!modal.classList.contains('show') && modal.hidden) return;
  modal.classList.remove('show');
  modal.hidden = true;
  if (document.activeElement && modal.contains(document.activeElement)) document.activeElement.blur();
}

function showChartSection(name) {
  ['hard', 'soft', 'pairs'].forEach(id => {
    const pane = $('chart-' + id);
    if (pane) pane.hidden = id !== name;
    const tab = $('chart-tab-' + id);
    if (tab) tab.setAttribute('aria-selected', id === name ? 'true' : 'false');
  });
}

function fillSituation() {
  const box = $('chart-situation');
  const focus = chartFocus(game);
  if (!focus) {
    box.hidden = true;
    return;
  }
  const hand = game.currentHand() || game.allHands().find(h => h && !h.done);
  const up = game.dealer.cards[0];
  const you = $('situation-you');
  const upBox = $('situation-up');
  you.innerHTML = '';
  upBox.innerHTML = '';
  hand.cards.forEach(card => you.appendChild(cardEl(card, false)));
  upBox.appendChild(cardEl(up, false));
  const ranks = hand.cards.map(card => card.rank).join(',');
  let detail = 'hard ' + hand.total();
  if (hand.isPair() && !hand.splitAces) detail = 'pair';
  else if (hand.isSoft()) detail = 'soft ' + hand.total();
  $('situation-line').textContent = 'You: ' + ranks + ' (' + detail + ') vs Dealer: ' + up.rank;
  let action = '';
  if (game.state === 'insurance') action = 'Decline insurance';
  else if (game.advice()) action = 'Play ' + (ACTION[game.advice()] || game.advice());
  $('situation-action').textContent = action;
  box.hidden = false;
}

function placeChartSheet() {
  const modal = $('strategy-modal');
  const panel = modal.querySelector('.modal-panel');
  panel.style.height = '';
  panel.style.maxHeight = '';
  modal.style.top = '';
  modal.classList.remove('chart-below-speech');
  document.body.classList.remove('speech-over-chart');
  const phone = window.matchMedia('(max-width: 700px), (max-height: 450px) and (orientation: landscape)').matches;
  const speech = $('speech');
  const shown = speech.classList.contains('show');
  if (!phone && shown) {
    const bottom = Math.ceil(speech.getBoundingClientRect().bottom);
    modal.classList.add('chart-below-speech');
    modal.style.top = (bottom + 8) + 'px';
    return;
  }
  const hands = $('player-hands').getBoundingClientRect();
  const dealer = $('dealer-cards').getBoundingClientRect();
  const cardsBottom = Math.max(hands.height ? hands.bottom : 0, dealer.height ? dealer.bottom : 0);
  const room = window.innerHeight - cardsBottom - 8;
  if (phone && room >= 500) panel.style.height = Math.floor(room) + 'px';
  if (!shown) return;
  const sr = speech.getBoundingClientRect();
  const pr = panel.getBoundingClientRect();
  const hits = sr.height > 2 && sr.bottom > pr.top + 2 && sr.top < pr.bottom - 2 && sr.right > pr.left && sr.left < pr.right;
  if (!hits) document.body.classList.add('speech-over-chart');
}

function openChart() {
  closeMenu();
  const focus = chartFocus(game);
  buildChart(focus);
  showChartSection(focus ? focus.section : 'hard');
  fillSituation();
  const modal = $('strategy-modal');
  modal.hidden = false;
  modal.classList.add('show');
  speechLock = 'chart';
  showSpeech(pick(QUOTES.STRATEGY_TEASES));
  placeChartSheet();
  $('close-strategy').focus();
}
function closeChart() {
  const modal = $('strategy-modal');
  modal.classList.remove('show');
  modal.classList.remove('chart-below-speech');
  modal.hidden = true;
  modal.style.top = '';
  document.body.classList.remove('speech-over-chart');
  const panel = modal.querySelector('.modal-panel');
  if (panel) {
    panel.style.height = '';
    panel.style.maxHeight = '';
  }
  if (speechLock === 'chart') speechLock = null;
}

function applySettings(e) {
  e.preventDefault();
  const box = $('settings-errors');
  if (game.busy()) {
    box.hidden = false;
    box.textContent = 'Finish the hand before changing the rules.';
    return;
  }
  const raw = {
    numDecks: $('num-decks').value,
    penetration: $('penetration').value,
    unitSize: $('unit-size').value,
    maxBet: $('max-bet').value,
    bankrollStart: $('bankroll-start').value
  };
  const result = validateSettings(raw);
  if (!result.ok) {
    box.hidden = false;
    box.textContent = result.errors.join(' ');
    return;
  }
  box.hidden = true;
  const keep = {
    bankroll: game.bankroll,
    roundsPlayed: game.roundsPlayed,
    roundsWon: game.roundsWon,
    handsWon: game.handsWon,
    tips: game.tips,
    followCount: game.followCount,
    twoSpots: game.twoSpots,
    nextBets: game.nextBets.slice(),
    lastCommitted: game.lastCommitted
  };
  game = new Game(result.settings);
  game.bankroll = keep.bankroll;
  game.roundsPlayed = keep.roundsPlayed;
  game.roundsWon = keep.roundsWon;
  game.handsWon = keep.handsWon;
  game.tips = keep.tips;
  game.followCount = keep.followCount;
  game.nextBets = keep.nextBets;
  game.lastCommitted = keep.lastCommitted;
  if (keep.twoSpots) game.setTwoSpots(true);
  game.nextBets.forEach((bet, i) => game.setBet(i, bet));
  document.body.dataset.speed = $('anim-speed').value;
  saveStore();
  buildEv(game);
  showSpeech('New shoe. House rules are locked in, and the count is back to zero.');
  render();
}

function resetGame() {
  if (!window.confirm('Reset the shoe, the count, and the stack back to the starting bankroll?')) return;
  const settings = game.settings;
  const follow = game.followCount;
  const two = game.twoSpots;
  game = new Game(settings);
  game.followCount = follow;
  if (two) game.setTwoSpots(true);
  sessionAnchor = settings.bankrollStart;
  spokenRound = 0;
  speechLock = null;
  showSpeech("Fresh start, sailor. Let's see if you can count this time.");
  saveStore();
  render();
}

function doTip(amount) {
  if (!game.tip(amount)) {
    speechLock = 'tip';
    showSpeech("That's more than you've got on the rail, sailor.");
    render();
    return;
  }
  speechLock = 'tip';
  const line = amount === 69
    ? nextOf(tip69Deck, QUOTES.TIP69_LINES)
    : nextOf(flirtDeck, QUOTES.TIP_FLIRTS);
  showSpeech(line);
  $('tip69-btn').hidden = false;
  saveStore();
  render();
  showSpeech(line);
}

window.addEventListener('beforeunload', saveStore);
document.addEventListener('keydown', onKey);
$('tab-table').addEventListener('click', () => showTab('table'));
$('tab-ev').addEventListener('click', () => showTab('ev'));
$('tab-rules').addEventListener('click', () => showTab('rules'));
$('settings-form').addEventListener('submit', applySettings);
$('run-sim').addEventListener('click', () => runSim(game));
$('two-spots').addEventListener('change', (e) => {
  if (!game.setTwoSpots(e.target.checked)) e.target.checked = game.twoSpots;
  saveStore();
  render();
});
$('follow-count').addEventListener('change', (e) => {
  game.followCount = e.target.checked;
  saveStore();
  render();
});
$('show-count').addEventListener('change', () => { saveStore(); render(); });
$('show-coach').addEventListener('change', () => { saveStore(); render(); });
$('hostess').addEventListener('change', () => {
  if (!$('hostess').checked) closeBri();
  saveStore();
});
$('bri-keep').addEventListener('click', closeBri);
$('bri-accept').addEventListener('click', () => {
  closeBri();
  speechLock = 'bri';
  showSpeech(SAM_ON_BRI[Math.floor(Math.random() * SAM_ON_BRI.length)]);
});
$('bri-modal').addEventListener('click', (e) => { if (e.target === $('bri-modal')) closeBri(); });
function openMenu() {
  $('menu').hidden = false;
  $('gear-btn').setAttribute('aria-expanded', 'true');
  $('close-menu').focus();
}
function closeMenu() {
  if ($('menu').hidden) return;
  $('menu').hidden = true;
  $('gear-btn').setAttribute('aria-expanded', 'false');
}
let countOpen = false;
$('count-toggle').addEventListener('click', () => {
  countOpen = !countOpen;
  $('count-panel').classList.toggle('is-open', countOpen);
  $('count-toggle').setAttribute('aria-expanded', countOpen ? 'true' : 'false');
});
phoneMedia.addEventListener('change', () => { if (game) layoutForViewport(); });
$('gear-btn').addEventListener('click', () => { if ($('menu').hidden) openMenu(); else closeMenu(); });
$('close-menu').addEventListener('click', closeMenu);
$('menu').addEventListener('click', (e) => { if (e.target === $('menu')) closeMenu(); });
$('clear-bet-btn').addEventListener('click', () => {
  game.clearBet(0);
  if (game.twoSpots) game.clearBet(1);
  saveStore();
  render();
});
$('count-bet-btn').addEventListener('click', () => { game.useCountBet(); saveStore(); render(); });
$('rebet-btn').addEventListener('click', () => { if (game.rebet()) { saveStore(); render(); } });
$('new-shoe-btn').addEventListener('click', () => {
  if (!game.newShoe()) return;
  showSpeech('New shoe. Count reset, sailor.');
  saveStore();
  render();
});
$('strategy-btn').addEventListener('click', openChart);
$('chart-btn').addEventListener('click', openChart);
['hard', 'soft', 'pairs'].forEach(id => {
  $('chart-tab-' + id).addEventListener('click', () => showChartSection(id));
});
$('close-strategy').addEventListener('click', closeChart);
$('strategy-modal').addEventListener('click', (e) => { if (e.target === $('strategy-modal')) closeChart(); });
window.addEventListener('resize', () => {
  if ($('strategy-modal').classList.contains('show')) placeChartSheet();
});
$('reset-btn').addEventListener('click', resetGame);
$('tip-btn').addEventListener('click', () => doTip(1));
$('tip69-btn').addEventListener('click', () => doTip(69));
$('anim-speed').addEventListener('change', () => {
  document.body.dataset.speed = $('anim-speed').value;
  saveStore();
});

const photo = $('dealer-photo');
photo.addEventListener('dragover', (e) => e.preventDefault());
photo.addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (!file || file.type.indexOf('image/') !== 0) return;
  const reader = new FileReader();
  reader.onload = () => { photo.src = reader.result; };
  reader.readAsDataURL(file);
});

export { boot };
