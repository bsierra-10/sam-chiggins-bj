import assert from 'assert';
import fs from 'fs';
import { Game, Hand, Card, handVerdict, nextWinStreak, hostessDue, syncHostessNote } from '../js/game.js';
import { basicStrategy, handTotals, describeTotal, HILO } from '../js/count.js';
import { validateSettings, clampSettings } from '../js/settings.js';
import { simulate, autoPlay } from '../js/analysis.js';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    console.error('FAIL', name);
    console.error(err && err.stack || err);
    process.exitCode = 1;
  }
}

function cards(list) {
  return list.map(c => new Card(c[0], c[1] || '♠'));
}
function handOf(list, extra) {
  const h = new Hand(1, 0);
  h.cards = cards(list);
  if (extra) Object.assign(h, extra);
  return h;
}
function fresh(settings) {
  const g = new Game(Object.assign({
    numDecks: 6, penetration: 0.75, unitSize: 10, maxBet: 12, bankrollStart: 100
  }, settings || {}));
  g.followCount = false;
  return g;
}
function scripted(dealOrder, settings) {
  const g = fresh(settings);
  g.loadShoe(dealOrder);
  g.setBet(0, settings && settings.bet != null ? settings.bet : 10);
  if (settings && settings.two) {
    g.setTwoSpots(true);
    g.setBet(0, settings.bets[0]);
    g.setBet(1, settings.bets[1]);
  }
  return g;
}

test('finding 5: soft totals count one ace as 11', () => {
  assert.strictEqual(handTotals(cards([['A'], ['A']])).total, 12);
  assert.strictEqual(handTotals(cards([['A'], ['A']])).soft, true);
  assert.strictEqual(describeTotal(cards([['A'], ['A']]), false), 'Soft 12');
  const soft17 = handTotals(cards([['A'], ['5'], ['A']]));
  assert.strictEqual(soft17.total, 17);
  assert.strictEqual(soft17.soft, true);
  assert.strictEqual(describeTotal(cards([['A'], ['5'], ['A']]), false), 'Soft 17');
  const hard17 = handTotals(cards([['A'], ['6'], ['10']]));
  assert.strictEqual(hard17.total, 17);
  assert.strictEqual(hard17.soft, false);
  assert.strictEqual(describeTotal(cards([['A'], ['6'], ['10']]), false), 'Hard 17');
  assert.strictEqual(describeTotal(cards([['A'], ['K']]), false), 'Blackjack');
  assert.strictEqual(describeTotal(cards([['A'], ['K']]), true), 'Soft 21');
});

test('finding 5: dealer hits A,A,5 soft 17', () => {
  const g = scripted([
    ['10', '♠'], ['A', '♥'], ['9', '♦'], ['A', '♣'],
    ['5', '♠'], ['K', '♥'], ['2', '♣']
  ]);
  assert.strictEqual(g.deal().ok, true);
  assert.strictEqual(g.state, 'insurance');
  assert.strictEqual(g.declineInsurance(), true);
  assert.strictEqual(g.currentHand().total(), 19);
  assert.strictEqual(g.stand(), true);
  assert.strictEqual(g.state, 'done');
  assert.deepStrictEqual(g.dealer.cards.map(c => c.rank), ['A', 'A', '5', 'K']);
  assert.strictEqual(handTotals(g.dealer.cards).total, 17);
  assert.strictEqual(handTotals(g.dealer.cards).soft, false);
  assert.strictEqual(g.shoe.cards[g.shoe.cards.length - 1].rank, '2');
});

test('finding 6: H17 DAS basic strategy chart', () => {
  const ups = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];
  const hard = {
    8: 'HHHHHHHHHH',
    9: 'HDDDDHHHHH',
    10: 'DDDDDDDDHH',
    11: 'DDDDDDDDDD',
    12: 'HHSSSHHHHH',
    13: 'SSSSSHHHHH',
    14: 'SSSSSHHHHH',
    15: 'SSSSSHHHHH',
    16: 'SSSSSHHHHH',
    17: 'SSSSSSSSSS'
  };
  const soft = {
    13: 'HHHDDHHHHH',
    14: 'HHHDDHHHHH',
    15: 'HHDDDHHHHH',
    16: 'HHDDDHHHHH',
    17: 'HDDDDHHHHH',
    18: 'DDDDDSSHHH',
    19: 'SSSSSSSSSS',
    20: 'SSSSSSSSSS'
  };
  const pairs = {
    A: 'PPPPPPPPPP',
    '2': 'PPPPPPHHHH',
    '3': 'PPPPPPHHHH',
    '4': 'HHHPPHHHHH',
    '5': 'DDDDDDDDHH',
    '6': 'PPPPPHHHHH',
    '7': 'PPPPPPHHHH',
    '8': 'PPPPPPPPPP',
    '9': 'PPPPPSPPSS',
    '10': 'SSSSSSSSSS'
  };
  function pairCards(rank, total) {
    if (rank === 'A') return [['A'], ['A']];
    if (rank === '5') return [['5'], ['5']];
    if (rank === '10') return [['10'], ['10']];
    return [[rank], [rank]];
  }
  ups.forEach((up, i) => {
    for (const total of Object.keys(hard)) {
      const n = Number(total);
      const list = n === 11 ? [['9'], ['2']] : n >= 12 ? [['10'], [String(n - 10)]] : [['5'], [String(n - 5)]];
      if (n === 10) list[0] = ['6'], list[1] = ['4'];
      const h = handOf(list);
      const got = basicStrategy(h, new Card(up, '♥'));
      assert.strictEqual(got, hard[total][i], 'hard ' + total + ' vs ' + up + ' got ' + got);
    }
    for (const total of Object.keys(soft)) {
      const n = Number(total);
      const other = String(n - 11);
      const h = handOf([['A'], [other]]);
      const got = basicStrategy(h, new Card(up, '♠'));
      assert.strictEqual(got, soft[total][i], 'soft ' + total + ' vs ' + up + ' got ' + got);
    }
    for (const rank of Object.keys(pairs)) {
      const h = handOf(pairCards(rank));
      const got = basicStrategy(h, new Card(up, '♦'));
      assert.strictEqual(got, pairs[rank][i], 'pair ' + rank + ' vs ' + up + ' got ' + got);
    }
  });
});

test('finding 6: soft 18 stands when double is unavailable', () => {
  const three = handOf([['A'], ['2'], ['5']]);
  assert.strictEqual(handTotals(three.cards).total, 18);
  assert.strictEqual(basicStrategy(three, new Card('5', '♠')), 'S');
  assert.strictEqual(basicStrategy(three, new Card('9', '♠')), 'H');
  const hard11 = handOf([['5'], ['3'], ['3']]);
  assert.strictEqual(basicStrategy(hard11, new Card('6', '♠')), 'H');
});

test('finding 1: cut card does not freeze the shoe', () => {
  const g = fresh({ bankrollStart: 100000, maxBet: 1 });
  g.followCount = true;
  let sawReshuffle = false;
  const startShuffles = g.shoe.reshuffles;
  for (let i = 0; i < 80; i++) {
    const res = g.deal();
    assert.strictEqual(res.ok, true, 'deal ' + i + ' ' + (res.reason || ''));
    for (const hand of g.allHands()) {
      for (const card of hand.cards) assert.ok(card && card.rank, 'null card on hand ' + i);
    }
    for (const card of g.dealer.cards) assert.ok(card && card.rank);
    assert.strictEqual(autoPlay(g), 'done', 'stuck on hand ' + i + ' state ' + g.state);
    if (g.shoe.reshuffles > startShuffles) sawReshuffle = true;
  }
  assert.strictEqual(g.shoe.emergencies, 0);
  assert.strictEqual(sawReshuffle, true);
  assert.ok(g.shoe.cardsLeft() > 40);
  assert.ok(Number.isFinite(g.bankroll));
});

test('finding 2: player blackjack is paid after declining insurance vs an ace', () => {
  const g = scripted([['A', '♠'], ['A', '♥'], ['K', '♠'], ['9', '♦']]);
  assert.strictEqual(g.deal().ok, true);
  assert.strictEqual(g.state, 'insurance');
  assert.strictEqual(g.roundNet, null);
  assert.strictEqual(g.declineInsurance(), true);
  assert.strictEqual(g.state, 'done');
  assert.strictEqual(g.roundNet, 15);
  assert.strictEqual(g.bankroll, 115);
  assert.strictEqual(g.hit(), false);
  assert.strictEqual(g.currentHand(), null);
  assert.strictEqual(g.spots[0].hands[0].cards.length, 2);
  assert.strictEqual(g.dealer.cards[1].rank, '9');
  assert.strictEqual(g.holeCounted, true);
  assert.strictEqual(g.unseenDiscards, 0);
  assert.strictEqual(g.runningCount, -3);
});

test('finding 2: dealer blackjack after a declined insurance is a loss, hole counted once', () => {
  const g = scripted([['10', '♠'], ['A', '♥'], ['8', '♠'], ['K', '♦']]);
  g.deal();
  const before = g.runningCount;
  g.declineInsurance();
  assert.strictEqual(g.state, 'done');
  assert.strictEqual(g.roundNet, -10);
  assert.strictEqual(g.bankroll, 90);
  assert.strictEqual(g.holeCounted, true);
  assert.strictEqual(g.runningCount, before + HILO.K);
});

test('finding 4: insurance does not count the hole until it is seen', () => {
  const g = scripted([
    ['10', '♠'], ['A', '♥'], ['7', '♦'], ['5', '♣'], ['2', '♠'], ['9', '♥']
  ]);
  g.deal();
  assert.strictEqual(g.runningCount, -2);
  g.takeInsurance();
  assert.strictEqual(g.state, 'player');
  assert.strictEqual(g.holeCounted, false);
  assert.strictEqual(g.runningCount, -2);
  assert.strictEqual(g.bankroll, 85);
  g.stand();
  assert.strictEqual(g.holeCounted, true);
  assert.strictEqual(g.dealer.cards.map(c => c.rank).join(','), 'A,5,2');
  assert.strictEqual(g.runningCount, 0);
  assert.strictEqual(g.roundNet, -15);
  assert.strictEqual(g.bankroll, 85);
  assert.strictEqual(g.shoe.cards[g.shoe.cards.length - 1].rank, '9');
});

test('insurance with dealer blackjack breaks even and counts the hole once', () => {
  const g = scripted([['10', '♠'], ['A', '♥'], ['7', '♦'], ['K', '♣']]);
  g.deal();
  g.takeInsurance();
  assert.strictEqual(g.state, 'done');
  assert.strictEqual(g.roundNet, 0);
  assert.strictEqual(g.bankroll, 100);
  assert.strictEqual(g.holeCounted, true);
  assert.strictEqual(g.runningCount, -3);
});

test('even money: blackjack plus insurance nets one bet', () => {
  const g = scripted([['A', '♠'], ['A', '♥'], ['K', '♠'], ['9', '♦']]);
  g.deal();
  g.takeInsurance();
  assert.strictEqual(g.state, 'done');
  assert.strictEqual(g.roundNet, 10);
  assert.strictEqual(g.bankroll, 110);
});

test('finding 3: split aces cannot be hit and are not paid as blackjack', () => {
  const g = scripted([
    ['A', '♠'], ['9', '♥'], ['A', '♣'], ['5', '♦'],
    ['K', '♠'], ['9', '♣'], ['10', '♥'], ['2', '♠']
  ]);
  g.deal();
  assert.strictEqual(g.canSplit(), true);
  assert.strictEqual(g.split(), true);
  assert.strictEqual(g.spots[0].hands.length, 2);
  assert.strictEqual(g.spots[0].hands[0].cards.length, 2);
  assert.strictEqual(g.spots[0].hands[1].cards.length, 2);
  assert.strictEqual(g.spots[0].hands[0].splitAces, true);
  assert.strictEqual(g.canHit(), false);
  assert.strictEqual(g.canDouble(), false);
  assert.strictEqual(g.hit(), false);
  assert.strictEqual(g.spots[0].hands[0].cards.length, 2);
  assert.strictEqual(g.spots[0].hands[1].cards.length, 2);
  assert.strictEqual(g.state, 'done');
  assert.strictEqual(g.spots[0].hands[0].isBlackjack(), false);
  assert.strictEqual(g.roundNet, 20);
  assert.strictEqual(g.bankroll, 120);
  assert.strictEqual(g.dealer.cards[g.dealer.cards.length - 1].rank !== '2', true);
});

test('double after split is allowed and paid once', () => {
  const g = scripted([
    ['8', '♠'], ['6', '♥'], ['8', '♣'], ['5', '♦'],
    ['3', '♠'], ['10', '♣'], ['K', '♥'], ['9', '♦'], ['2', '♠']
  ], { maxBet: 20 });
  g.deal();
  assert.strictEqual(g.split(), true);
  assert.strictEqual(g.canDouble(), true);
  assert.strictEqual(g.advice(), 'D');
  assert.strictEqual(g.double(), true);
  assert.strictEqual(g.currentHand().cards.map(c => c.rank).join(','), '8,10');
  g.stand();
  assert.strictEqual(g.state, 'done');
  assert.strictEqual(g.dealer.cards.map(c => c.rank).join(','), '6,5,9');
  assert.strictEqual(g.roundNet, 10);
  assert.strictEqual(g.bankroll, 110);
  assert.strictEqual(g.shoe.cards[g.shoe.cards.length - 1].rank, '2');
});

test('finding 4: a busted table reveals the hole once and the dealer does not draw', () => {
  const g = scripted([
    ['10', '♠'], ['10', '♥'], ['6', '♦'], ['5', '♣'],
    ['K', '♠'], ['2', '♥']
  ]);
  g.deal();
  assert.strictEqual(g.advice(), 'H');
  g.hit();
  assert.strictEqual(g.state, 'done');
  assert.strictEqual(g.dealer.cards.length, 2);
  assert.strictEqual(g.holeCounted, true);
  assert.strictEqual(g.runningCount, -1 + -1 + 1 + 1 + -1);
  assert.strictEqual(g.shoe.cards[g.shoe.cards.length - 1].rank, '2');
  assert.strictEqual(g.roundNet, -10);
  assert.strictEqual(g.bankroll, 90);
});

test('two spots pay separately and every card is counted', () => {
  const g = scripted([
    ['10', '♠'], ['10', '♥'], ['10', '♦'],
    ['9', '♣'], ['6', '♠'], ['7', '♥']
  ], { two: true, bets: [2, 5], bankrollStart: 100, maxBet: 12 });
  const res = g.deal();
  assert.strictEqual(res.ok, true, res.reason);
  assert.strictEqual(g.spots.length, 2);
  assert.strictEqual(g.currentHand().spotIndex, 0);
  assert.strictEqual(g.stand(), true);
  assert.strictEqual(g.currentHand().spotIndex, 1);
  assert.strictEqual(g.stand(), true);
  assert.strictEqual(g.state, 'done');
  assert.strictEqual(g.spots[0].hands[0].result, 2);
  assert.strictEqual(g.spots[1].hands[0].result, -5);
  assert.strictEqual(g.roundNet, -3);
  assert.strictEqual(g.bankroll, 97);
  assert.strictEqual(g.runningCount, -2);
});

test('finding 12: a tip does not change the hand result', () => {
  const g = scripted([['10', '♠'], ['9', '♥'], ['10', '♦'], ['8', '♣'], ['K', '♠']]);
  g.deal();
  g.stand();
  assert.strictEqual(g.roundNet, 10);
  assert.strictEqual(g.tip(1), true);
  assert.strictEqual(g.roundNet, 10);
  assert.strictEqual(g.bankroll, 109);
  assert.strictEqual(g.tips, 1);
  assert.strictEqual(g.tip(1000), false);
  assert.strictEqual(g.bankroll, 109);
});

test('finding 11: new shoe is refused during a hand', () => {
  const g = scripted([['10', '♠'], ['6', '♥'], ['9', '♦'], ['5', '♣']]);
  g.deal();
  assert.strictEqual(g.state, 'player');
  const rc = g.runningCount;
  assert.strictEqual(g.newShoe(), false);
  assert.strictEqual(g.runningCount, rc);
  assert.strictEqual(g.state, 'player');
});

test('finding 10: blank settings are rejected and clamps stay finite', () => {
  const bad = validateSettings({ numDecks: '', penetration: '', unitSize: '', maxBet: '', bankrollStart: '' });
  assert.strictEqual(bad.ok, false);
  assert.ok(bad.errors.length >= 4);
  const nan = clampSettings({ numDecks: NaN, penetration: NaN, unitSize: NaN, maxBet: NaN, bankrollStart: NaN });
  assert.strictEqual(nan.numDecks, 6);
  assert.strictEqual(nan.penetration, 0.75);
  assert.strictEqual(nan.unitSize, 10);
  assert.strictEqual(nan.maxBet, 12);
  assert.strictEqual(nan.bankrollStart, 1000);
  assert.ok(Number.isFinite(nan.maxBet));
  const ok = validateSettings({ numDecks: '8', penetration: '80', unitSize: '25', maxBet: '8', bankrollStart: '500' });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.settings.numDecks, 8);
  assert.strictEqual(ok.settings.penetration, 0.8);
  assert.strictEqual(ok.settings.maxBet, 8);
  const g = new Game(ok.settings);
  assert.strictEqual(g.recommendedBet(), 1);
  assert.notStrictEqual(String(g.recommendedBet()), 'NaN');
});

test('bets respect min, max, and the stack', () => {
  const g = fresh({ maxBet: 5, bankrollStart: 30 });
  g.followCount = false;
  assert.strictEqual(g.setBet(0, 0), 1);
  assert.strictEqual(g.setBet(0, 9), 5);
  g.setTwoSpots(true);
  g.setBet(0, 5);
  assert.strictEqual(g.setBet(1, 5), 5);
  g.setBet(0, 20);
  g.setBet(1, 20);
  const res = g.deal();
  assert.strictEqual(res.ok, true, res.reason);
  assert.ok(g.spots[0].hands[0].bet <= 5);
  assert.ok(g.spots[0].hands[0].bet + g.spots[1].hands[0].bet <= 30);
});

test('rebet restores the previous wagers and turns count-betting off', () => {
  const g = fresh({ maxBet: 12, bankrollStart: 100 });
  g.followCount = false;
  g.setBet(0, 4);
  g.loadShoe([['10', '♠'], ['9', '♥'], ['10', '♦'], ['8', '♣'], ['2', '♠']]);
  g.deal();
  g.stand();
  g.followCount = true;
  assert.strictEqual(g.rebet(), true);
  assert.strictEqual(g.followCount, false);
  assert.strictEqual(g.nextBets[0], 4);
});

test('finding 13: the dealt bet is the hand bet, not a later recommendation', () => {
  const g = fresh({ maxBet: 12, bankrollStart: 200 });
  g.followCount = false;
  g.setBet(0, 3);
  g.loadShoe([['10', '♠'], ['5', '♥'], ['6', '♦'], ['5', '♣']]);
  g.deal();
  assert.strictEqual(g.spots[0].hands[0].bet, 3);
  g.runningCount = 40;
  assert.ok(g.recommendedBet() > 3);
  assert.strictEqual(g.spots[0].hands[0].bet, 3);
});

test('finding 14: simulator inputs are clamped and hands finish', () => {
  const bad = simulate({ hands: -5, bankroll: -10, numDecks: 6, penetration: 0.75, maxBet: 4 });
  assert.strictEqual(bad.ok, true);
  assert.ok(bad.played >= 1);
  assert.ok(bad.played <= 20000);
  assert.ok(Number.isFinite(bad.bankroll));
  const run = simulate({ hands: 400, bankroll: 500, numDecks: 6, penetration: 0.75, maxBet: 8, unitSize: 10 });
  assert.strictEqual(run.ok, true);
  assert.strictEqual(run.played, 400);
  assert.ok(run.reshuffles >= 1);
  assert.ok(Number.isFinite(run.bankroll));
});

test('a push returns the wager and a counted hole is not counted twice', () => {
  const g = scripted([['10', '♠'], ['10', '♥'], ['7', '♦'], ['7', '♣']]);
  g.deal();
  g.stand();
  assert.strictEqual(g.roundNet, 0);
  assert.strictEqual(g.bankroll, 100);
  assert.strictEqual(g.holeCounted, true);
  assert.strictEqual(g.dealer.cards.length, 2);
});

test('player blackjack against a ten is paid before any decision', () => {
  const g = scripted([['A', '♠'], ['10', '♥'], ['K', '♦'], ['7', '♣']]);
  g.deal();
  assert.strictEqual(g.state, 'done');
  assert.strictEqual(g.roundNet, 15);
  assert.strictEqual(g.bankroll, 115);
  assert.strictEqual(g.dealer.cards[1].rank, '7');
  assert.strictEqual(g.holeCounted, true);
  assert.strictEqual(g.unseenDiscards, 0);
  assert.ok(Math.abs(g.unseenCards() - g.shoe.cardsLeft()) < 0.001);
});

test('retest 4: a player bust reveals the hole and does not draw extra dealer cards', () => {
  const g = scripted([['10', '♠'], ['6', '♥'], ['10', '♦'], ['5', '♣'], ['K', '♠']]);
  g.deal();
  assert.strictEqual(g.hit(), true);
  assert.strictEqual(g.state, 'done');
  assert.strictEqual(g.dealer.cards.map(c => c.rank).join(','), '6,5');
  assert.strictEqual(g.holeCounted, true);
  assert.strictEqual(g.unseenDiscards, 0);
});

test('retest 3: a mid-hand snapshot restores the wager and the cards', () => {
  const g = scripted([['10', '♠'], ['8', '♥'], ['9', '♦'], ['10', '♣']]);
  g.deal();
  assert.strictEqual(g.state, 'player');
  assert.strictEqual(g.bankroll, 90);
  const g2 = Game.fromSnapshot(g.toSnapshot());
  assert.strictEqual(g2.bankroll, 90);
  assert.strictEqual(g2.state, 'player');
  assert.strictEqual(g2.currentHand().total(), 19);
  assert.strictEqual(g2.dealer.cards[0].rank, '8');
  assert.strictEqual(g2.dealer.cards[1].rank, '10');
  assert.strictEqual(g2.holeCounted, false);
  assert.strictEqual(g2.stand(), true);
  assert.strictEqual(g2.state, 'done');
  assert.strictEqual(g2.bankroll, 110);
  assert.strictEqual(g2.holeCounted, true);
});

test('retest 3: a split hand restores and can be finished', () => {
  const g = scripted([
    ['8', '♠'], ['6', '♥'], ['8', '♦'], ['5', '♣'],
    ['3', '♠'], ['2', '♥'], ['9', '♦'], ['4', '♣']
  ]);
  g.deal();
  assert.strictEqual(g.split(), true);
  const g2 = Game.fromSnapshot(g.toSnapshot());
  assert.strictEqual(g2.spots[0].hands.length, 2);
  assert.strictEqual(g2.bankroll, g.bankroll);
  assert.strictEqual(g2.currentHand().cards.map(c => c.rank).join(','), '8,3');
  assert.strictEqual(g2.stand(), true);
  assert.strictEqual(g2.stand(), true);
  assert.strictEqual(g2.state, 'done');
});

test('retest 8: restoring a finished shoe keeps the count and the remaining cards', () => {
  const g = scripted([['10', '♠'], ['10', '♥'], ['7', '♦'], ['7', '♣'], ['4', '♠'], ['5', '♥']]);
  g.deal();
  g.stand();
  assert.strictEqual(g.state, 'done');
  const left = g.shoe.cardsLeft();
  const rc = g.runningCount;
  const next = g.shoe.cards[g.shoe.cards.length - 1].rank;
  const g2 = Game.fromSnapshot(g.toSnapshot());
  assert.strictEqual(g2.state, 'done');
  assert.strictEqual(g2.runningCount, rc);
  assert.strictEqual(g2.shoe.cardsLeft(), left);
  assert.strictEqual(g2.shoe.reshuffles, g.shoe.reshuffles);
  assert.strictEqual(g2.shoe.cards[g2.shoe.cards.length - 1].rank, next);
  assert.strictEqual(g2.newShoe(), true);
  assert.strictEqual(g2.runningCount, 0);
  assert.ok(g2.shoe.cardsLeft() > left);
});

test('hi-lo worked example 5 K 3 9 A 6 ends at +1', () => {
  const seq = ['5', 'K', '3', '9', 'A', '6'];
  const steps = [0];
  let rc = 0;
  seq.forEach(rank => {
    rc += HILO[rank];
    steps.push(rc);
  });
  assert.deepStrictEqual(steps, [0, 1, 0, 1, 1, 0, 1]);
});

test('hand labels: win, lose, push, blackjack, and a bust', () => {
  const win = scripted([['10', '♠'], ['8', '♥'], ['9', '♦'], ['10', '♣']]);
  win.deal();
  assert.strictEqual(handVerdict(win.currentHand()), null);
  win.stand();
  assert.strictEqual(handVerdict(win.spots[0].hands[0]), 'WIN');
  const push = scripted([['10', '♠'], ['10', '♥'], ['7', '♦'], ['7', '♣']]);
  push.deal();
  push.stand();
  assert.strictEqual(handVerdict(push.spots[0].hands[0]), 'PUSH');
  const lose = scripted([['10', '♠'], ['10', '♥'], ['9', '♦'], ['K', '♣']]);
  lose.deal();
  lose.stand();
  assert.strictEqual(handVerdict(lose.spots[0].hands[0]), 'LOSE');
  const bj = scripted([['A', '♠'], ['9', '♥'], ['K', '♦'], ['5', '♣']]);
  bj.deal();
  assert.strictEqual(handVerdict(bj.spots[0].hands[0]), 'BLACKJACK');
  const bust = scripted([['10', '♠'], ['6', '♥'], ['9', '♦'], ['5', '♣'], ['8', '♠']]);
  bust.deal();
  bust.hit();
  assert.strictEqual(handVerdict(bust.spots[0].hands[0]), 'LOSE');
});

test('split and two-spot hands are labeled on their own', () => {
  const split = scripted([
    ['10', '♠'], ['9', '♥'], ['10', '♦'], ['8', '♣'], ['5', '♠'], ['K', '♥']
  ]);
  split.deal();
  assert.strictEqual(split.split(), true);
  split.stand();
  split.stand();
  assert.strictEqual(handVerdict(split.spots[0].hands[0]), 'LOSE');
  assert.strictEqual(handVerdict(split.spots[0].hands[1]), 'WIN');
  const two = scripted([
    ['K', '♠'], ['8', '♥'], ['10', '♦'], ['9', '♣'], ['7', '♠'], ['9', '♥']
  ], { two: true, bets: [10, 10] });
  two.deal();
  two.stand();
  two.stand();
  assert.strictEqual(handVerdict(two.spots[0].hands[0]), 'PUSH');
  assert.strictEqual(handVerdict(two.spots[1].hands[0]), 'LOSE');
  const labeled = two.spots[0].hands[0];
  two.deal();
  assert.ok(!two.allHands().includes(labeled));
});

test('a hidden felt stays out of the way of the other tabs', () => {
  const css = fs.readFileSync(new URL('../css/table.css', import.meta.url), 'utf8');
  assert.match(css, /#panel-table\[hidden\],\s*#panel-ev\[hidden\],\s*#panel-rules\[hidden\]\s*\{[^}]*display:\s*none\s*!important/);
});

test('a reset streak lets Bishop Dario visit the next third win', () => {
  assert.strictEqual(syncHostessNote(3, 3), 3);
  assert.strictEqual(syncHostessNote(3, 0), 0);
  let noted = syncHostessNote(3, 0);
  let streak = 0;
  streak = nextWinStreak(streak, 10);
  streak = nextWinStreak(streak, 10);
  streak = nextWinStreak(streak, 10);
  noted = syncHostessNote(noted, streak);
  assert.strictEqual(streak, 3);
  assert.strictEqual(noted, 0);
  assert.strictEqual(hostessDue(streak) && noted !== streak, true);
});

test('win streak: push holds, loss resets, hostess at every third win', () => {
  let streak = 0;
  streak = nextWinStreak(streak, 15);
  streak = nextWinStreak(streak, 10);
  assert.strictEqual(streak, 2);
  assert.strictEqual(hostessDue(streak), false);
  streak = nextWinStreak(streak, 0);
  assert.strictEqual(streak, 2);
  streak = nextWinStreak(streak, 5);
  assert.strictEqual(streak, 3);
  assert.strictEqual(hostessDue(streak), true);
  streak = nextWinStreak(streak, -10);
  assert.strictEqual(streak, 0);
  assert.strictEqual(hostessDue(streak), false);
  streak = nextWinStreak(streak, 15);
  streak = nextWinStreak(streak, 15);
  streak = nextWinStreak(streak, 15);
  streak = nextWinStreak(streak, 15);
  streak = nextWinStreak(streak, 15);
  streak = nextWinStreak(streak, 15);
  assert.strictEqual(streak, 6);
  assert.strictEqual(hostessDue(streak), true);
  assert.strictEqual(hostessDue(4), false);
  assert.strictEqual(hostessDue(9), true);
});

console.log(process.exitCode ? 'failed' : ('ok ' + passed));
