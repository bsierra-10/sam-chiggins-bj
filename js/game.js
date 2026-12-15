/* Shoe, hands, and the round: deal, insurance, splits, and payouts. */
import { HILO } from './count.js';
import { handTotals, basicStrategy } from './count.js';
import { money, clampSettings } from './settings.js';

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

class Card {
  constructor(rank, suit) {
    this.rank = rank;
    this.suit = suit;
    this.hiLo = HILO[rank];
  }
  isRed() { return this.suit === '♥' || this.suit === '♦'; }
}

class Shoe {
  constructor(numDecks, penetration) {
    this.numDecks = numDecks;
    this.penetration = penetration;
    this.cards = [];
    this.cutRemaining = 0;
    this.pastCut = false;
    this.reshuffles = 0;
    this.emergencies = 0;
    this.shuffle();
  }
  shuffle() {
    const cards = [];
    for (let d = 0; d < this.numDecks; d++) {
      for (const suit of SUITS) {
        for (const rank of RANKS) cards.push(new Card(rank, suit));
      }
    }
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = cards[i];
      cards[i] = cards[j];
      cards[j] = tmp;
    }
    this.cards = cards;
    this.cutRemaining = Math.floor(cards.length * (1 - this.penetration));
    this.pastCut = false;
    this.reshuffles += 1;
  }
  cardsLeft() { return this.cards.length; }
  /* Always returns a card. The cut card only marks the shoe; it does not stop the current hand. */
  draw() {
    if (this.cards.length === 0) {
      this.emergencies += 1;
      this.shuffle();
    }
    const card = this.cards.pop();
    if (this.cards.length <= this.cutRemaining) this.pastCut = true;
    return card;
  }
}

class Hand {
  constructor(bet, spotIndex) {
    this.cards = [];
    this.bet = bet;
    this.spotIndex = spotIndex;
    this.doubled = false;
    this.stood = false;
    this.fromSplit = false;
    this.splitAces = false;
    this.done = false;
    this.settled = false;
    this.result = 0;
    this.insuranceResult = 0;
    this.insuranceStake = 0;
  }
  total() { return handTotals(this.cards).total; }
  isSoft() { return handTotals(this.cards).soft; }
  isBust() { return handTotals(this.cards).total > 21; }
  isBlackjack() {
    return this.cards.length === 2 && !this.fromSplit && handTotals(this.cards).total === 21;
  }
  isPair() {
    return this.cards.length === 2 && this.cards[0] && this.cards[1] && this.cards[0].rank === this.cards[1].rank;
  }
}

/* A push keeps the streak where it is. A win (round net above zero, including
   blackjack) adds one. A loss resets it. Bishop Dario appears at 3, 6, 9, and so on. */
function nextWinStreak(streak, roundNet) {
  const n = streak || 0;
  if (roundNet > 0) return n + 1;
  if (roundNet < 0) return 0;
  return n;
}

function hostessDue(streak) {
  return streak >= 3 && streak % 3 === 0;
}

/* After a loss the streak returns to 0. Forget the last visit so the next
   third win invites Bishop Dario again. */
function syncHostessNote(noted, streak) {
  const n = noted || 0;
  const s = streak || 0;
  if (s < n) return s;
  return n;
}

function handVerdict(hand) {
  if (!hand) return null;
  const profit = hand.result || 0;
  if (hand.settled) {
    if (profit > 0 && hand.isBlackjack()) return 'BLACKJACK';
    if (profit > 0) return 'WIN';
    if (profit < 0) return 'LOSE';
    return 'PUSH';
  }
  if (typeof hand.isBust === 'function' && hand.isBust()) return 'LOSE';
  return null;
}

class Game {
  constructor(settings) {
    this.settings = clampSettings(settings);
    this.shoe = new Shoe(this.settings.numDecks, this.settings.penetration);
    this.runningCount = 0;
    this.unseenDiscards = 0;
    this.bankroll = this.settings.bankrollStart;
    this.roundsPlayed = 0;
    this.roundsWon = 0;
    this.handsWon = 0;
    this.winStreak = 0;
    this.tips = 0;
    this.twoSpots = false;
    this.followCount = true;
    this.nextBets = [1];
    this.lastCommitted = null;
    this.spots = [];
    this.dealer = new Hand(0, -1);
    this.playQueue = [];
    this.queueIndex = 0;
    this.holeCounted = false;
    this.state = 'idle';
    this.coach = null;
    this.roundNet = null;
    this.outcome = null;
    this.phaseMessage = '';
  }

  busy() {
    return this.state === 'player' || this.state === 'insurance' || this.state === 'dealer';
  }

  allHands() {
    const list = [];
    for (const spot of this.spots) {
      for (const hand of spot.hands) list.push(hand);
    }
    return list;
  }

  tableChips() {
    if (this.state === 'idle' || this.state === 'done') return 0;
    let n = 0;
    for (const hand of this.allHands()) {
      if (!hand.settled) n += hand.bet;
    }
    return money(n);
  }

  displayBankroll() {
    return money(this.bankroll + this.tableChips());
  }

  unseenCards() {
    let n = this.shoe.cardsLeft() + this.unseenDiscards;
    const holeHidden = this.dealer.cards.length > 1 && !this.holeCounted && this.state !== 'done' && this.state !== 'idle';
    if (holeHidden) n += 1;
    return n;
  }

  trueCount() {
    const decks = Math.max(0.5, this.unseenCards() / 52);
    return Math.round(this.runningCount / decks);
  }

  /* The bet is placed before the deal. A shoe that has reached the cut card
     shuffles first, so the count that prices the next bet is zero. */
  countForNextBet() {
    if (!this.busy() && (this.shoe.pastCut || this.shoe.cardsLeft() <= this.shoe.cutRemaining)) return 0;
    return this.trueCount();
  }

  recommendedBet() {
    const tc = this.countForNextBet();
    const spread = tc < 1 ? 1 : Math.min(this.settings.maxBet, Math.max(1, tc));
    const spots = this.twoSpots ? 2 : 1;
    const perSpot = Math.floor((this.bankroll + this.tableChips()) / spots);
    if (perSpot < 1) return 0;
    return Math.max(1, Math.min(spread, this.settings.maxBet, perSpot));
  }

  setTwoSpots(on) {
    if (this.busy()) return false;
    this.twoSpots = !!on;
    if (this.twoSpots && this.nextBets.length < 2) this.nextBets[1] = this.nextBets[0] || 1;
    return true;
  }

  setBet(index, units) {
    let b = Math.round(Number(units));
    if (!Number.isFinite(b)) b = 1;
    b = Math.max(1, Math.min(this.settings.maxBet, b));
    const available = Math.floor(this.bankroll + (this.busy() ? 0 : 0));
    const other = this.twoSpots ? (this.nextBets[index === 0 ? 1 : 0] || 1) : 0;
    const room = Math.floor(this.bankroll - (this.twoSpots ? other : 0));
    if (room >= 1) b = Math.min(b, room);
    else if (available >= 1 && !this.twoSpots) b = Math.min(b, available);
    while (this.nextBets.length <= index) this.nextBets.push(1);
    this.nextBets[index] = b;
    return b;
  }

  nudgeBet(index, delta) {
    this.followCount = false;
    return this.setBet(index, (this.nextBets[index] || 1) + delta);
  }

  clearBet(index) {
    this.followCount = false;
    return this.setBet(index, 1);
  }

  useCountBet() {
    const rec = this.recommendedBet() || 1;
    const n = this.twoSpots ? 2 : 1;
    for (let i = 0; i < n; i++) this.setBet(i, rec);
    return rec;
  }

  rebet() {
    if (!this.lastCommitted || this.busy()) return false;
    this.followCount = false;
    this.setTwoSpots(this.lastCommitted.length === 2);
    this.lastCommitted.forEach((b, i) => this.setBet(i, b));
    return true;
  }

  prepareBets() {
    const n = this.twoSpots ? 2 : 1;
    if (this.followCount) {
      const rec = this.recommendedBet() || 1;
      for (let i = 0; i < n; i++) this.setBet(i, rec);
    }
    const bets = [];
    for (let i = 0; i < n; i++) bets.push(this.nextBets[i] || 1);
    return bets;
  }

  currentHand() {
    if (this.state !== 'player') return null;
    const hand = this.playQueue[this.queueIndex];
    if (!hand || hand.done) return null;
    return hand;
  }

  canHit() {
    const hand = this.currentHand();
    if (!hand || hand.splitAces || hand.stood) return false;
    return hand.total() < 21 && !hand.isBust();
  }

  canDouble() {
    const hand = this.currentHand();
    if (!hand || hand.splitAces || hand.cards.length !== 2) return false;
    return this.bankroll + 1e-6 >= hand.bet;
  }

  canSplit() {
    const hand = this.currentHand();
    if (!hand || hand.splitAces || !hand.isPair()) return false;
    const spot = this.spots[hand.spotIndex];
    if (!spot || spot.hands.length >= 4) return false;
    return this.bankroll + 1e-6 >= hand.bet;
  }

  advice() {
    const hand = this.currentHand();
    if (!hand || !this.dealer.cards[0]) return null;
    return basicStrategy(hand, this.dealer.cards[0], {
      allowDouble: this.canDouble(),
      allowSplit: this.canSplit()
    });
  }

  insuranceCost() {
    return money(this.allHands().reduce((sum, hand) => sum + hand.bet * 0.5, 0));
  }

  canAffordInsurance() {
    const cost = this.insuranceCost();
    return cost > 0 && this.bankroll + 1e-6 >= cost;
  }

  loadShoe(dealOrder) {
    this.shoe.cards = dealOrder.map(entry => entry instanceof Card ? entry : new Card(entry[0], entry[1])).reverse();
    this.shoe.cutRemaining = 0;
    this.shoe.pastCut = false;
  }

  reshuffle() {
    this.shoe.shuffle();
    this.runningCount = 0;
    this.unseenDiscards = 0;
  }

  newShoe() {
    if (this.busy()) return false;
    this.reshuffle();
    this.phaseMessage = 'New shoe. The count starts over.';
    this.coach = null;
    return true;
  }

  tip(amount) {
    const n = money(amount);
    if (!(n > 0) || this.bankroll + 1e-9 < n) return false;
    this.bankroll = money(this.bankroll - n);
    this.tips = money(this.tips + n);
    return true;
  }

  count(card) {
    if (card) this.runningCount += card.hiLo;
  }

  drawCounted() {
    const card = this.shoe.draw();
    this.count(card);
    return card;
  }

  revealHole() {
    if (this.holeCounted) return;
    const hole = this.dealer.cards[1];
    if (!hole) return;
    this.count(hole);
    this.holeCounted = true;
  }

  dealerIsBlackjack() {
    return this.dealer.cards.length === 2 && handTotals(this.dealer.cards).total === 21;
  }

  deal() {
    if (this.busy()) return { ok: false, reason: 'Finish this hand first.' };
    if (this.shoe.pastCut || this.shoe.cardsLeft() <= this.shoe.cutRemaining) this.reshuffle();
    const bets = this.prepareBets();
    const total = bets.reduce((sum, b) => sum + b, 0);
    if (this.bankroll + 1e-6 < 1) return { ok: false, reason: 'Your stack is empty. Reset to buy back in.' };
    if (total > this.bankroll + 1e-6) return { ok: false, reason: 'That bet is bigger than your stack.' };

    this.bankroll = money(this.bankroll - total);
    this.lastCommitted = bets.slice();
    this.spots = bets.map((bet, i) => ({ bet: bet, hands: [new Hand(bet, i)] }));
    this.dealer = new Hand(0, -1);
    this.holeCounted = false;
    this.coach = null;
    this.roundNet = null;
    this.outcome = null;
    this.phaseMessage = '';
    this.roundsPlayed += 1;

    for (let pass = 0; pass < 2; pass++) {
      for (const spot of this.spots) spot.hands[0].cards.push(this.drawCounted());
      const card = this.shoe.draw();
      this.dealer.cards.push(card);
      if (pass === 0) this.count(card);
    }
    this.playQueue = this.allHands();
    this.queueIndex = 0;

    if (this.dealer.cards[0].rank === 'A') {
      this.state = 'insurance';
      this.phaseMessage = 'Dealer shows an ace. Insurance pays 2:1.';
      return { ok: true };
    }
    this.afterPeek();
    return { ok: true };
  }

  afterPeek() {
    if (this.dealerIsBlackjack()) {
      this.revealHole();
      this.resolveRound();
      return;
    }
    this.settleNaturals();
    this.skipDone();
    if (this.queueIndex >= this.playQueue.length) this.finishPlayer();
    else this.state = 'player';
  }

  settleNaturals() {
    if (this.dealerIsBlackjack()) return;
    for (const hand of this.allHands()) {
      if (hand.isBlackjack() && !hand.settled) this.pay(hand, money(1.5 * hand.bet));
    }
  }

  pay(hand, profit) {
    hand.result = money(profit);
    hand.settled = true;
    hand.done = true;
    this.bankroll = money(this.bankroll + hand.bet + hand.result);
    if (hand.result > 0) this.handsWon += 1;
  }

  skipDone() {
    while (this.queueIndex < this.playQueue.length && this.playQueue[this.queueIndex].done) this.queueIndex += 1;
  }

  grade(action) {
    const correct = this.advice();
    this.coach = { action: action, correct: correct, ok: action === correct };
  }

  hit() {
    if (!this.canHit()) return false;
    this.grade('H');
    const hand = this.currentHand();
    hand.cards.push(this.drawCounted());
    if (hand.isBust() || hand.total() >= 21) {
      hand.done = true;
      hand.stood = true;
      this.advance();
    }
    return true;
  }

  stand() {
    const hand = this.currentHand();
    if (!hand) return false;
    this.grade('S');
    hand.stood = true;
    hand.done = true;
    this.advance();
    return true;
  }

  double() {
    if (!this.canDouble()) return false;
    this.grade('D');
    const hand = this.currentHand();
    this.bankroll = money(this.bankroll - hand.bet);
    hand.bet = money(hand.bet * 2);
    hand.doubled = true;
    hand.cards.push(this.drawCounted());
    hand.stood = true;
    hand.done = true;
    this.advance();
    return true;
  }

  split() {
    if (!this.canSplit()) return false;
    this.grade('P');
    const hand = this.currentHand();
    const spot = this.spots[hand.spotIndex];
    const aces = hand.cards[0].rank === 'A';
    this.bankroll = money(this.bankroll - hand.bet);
    const neu = new Hand(hand.bet, hand.spotIndex);
    neu.fromSplit = true;
    neu.splitAces = aces;
    neu.cards.push(hand.cards.pop());
    hand.fromSplit = true;
    hand.splitAces = aces;
    const at = spot.hands.indexOf(hand);
    spot.hands.splice(at + 1, 0, neu);
    this.playQueue.splice(this.queueIndex + 1, 0, neu);
    hand.cards.push(this.drawCounted());
    neu.cards.push(this.drawCounted());
    if (aces) {
      hand.stood = true;
      hand.done = true;
      neu.stood = true;
      neu.done = true;
      this.advance();
    } else if (hand.total() >= 21) {
      hand.done = true;
      hand.stood = true;
      this.advance();
    }
    return true;
  }

  advance() {
    this.queueIndex += 1;
    this.skipDone();
    if (this.queueIndex >= this.playQueue.length) this.finishPlayer();
  }

  takeInsurance() {
    if (this.state !== 'insurance') return false;
    if (!this.canAffordInsurance()) return false;
    const dealerBJ = this.dealerIsBlackjack();
    for (const hand of this.allHands()) {
      const stake = money(hand.bet * 0.5);
      this.bankroll = money(this.bankroll - stake);
      hand.insuranceStake = stake;
      if (dealerBJ) {
        this.bankroll = money(this.bankroll + stake * 3);
        hand.insuranceResult = money(stake * 2);
      } else {
        hand.insuranceResult = money(-stake);
      }
    }
    if (dealerBJ) {
      this.revealHole();
      this.resolveRound();
      return true;
    }
    this.phaseMessage = '';
    this.state = 'player';
    this.settleNaturals();
    this.skipDone();
    if (this.queueIndex >= this.playQueue.length) this.finishPlayer();
    return true;
  }

  declineInsurance() {
    if (this.state !== 'insurance') return false;
    if (this.dealerIsBlackjack()) {
      this.revealHole();
      this.resolveRound();
      return true;
    }
    this.phaseMessage = '';
    this.state = 'player';
    this.settleNaturals();
    this.skipDone();
    if (this.queueIndex >= this.playQueue.length) this.finishPlayer();
    return true;
  }

  finishPlayer() {
    const live = this.allHands().some(hand => !hand.isBust() && !hand.isBlackjack());
    if (live) this.playDealer();
    else {
      this.revealHole();
      this.resolveRound();
    }
  }

  playDealer() {
    this.state = 'dealer';
    this.revealHole();
    let guard = 0;
    while (guard < 12) {
      guard += 1;
      const t = handTotals(this.dealer.cards);
      const hitSoft17 = t.total === 17 && t.soft;
      if (t.total < 17 || hitSoft17) this.dealer.cards.push(this.drawCounted());
      else break;
    }
    this.resolveRound();
  }

  resolveRound() {
    const dealerBJ = this.dealerIsBlackjack();
    const dealerTotal = handTotals(this.dealer.cards).total;
    const dealerBust = dealerTotal > 21;
    let round = 0;
    for (const hand of this.allHands()) {
      if (!hand.settled) {
        let profit;
        if (hand.isBust()) profit = -hand.bet;
        else if (hand.isBlackjack() && !dealerBJ) profit = money(1.5 * hand.bet);
        else if (dealerBJ && !hand.isBlackjack()) profit = -hand.bet;
        else if (dealerBust || hand.total() > dealerTotal) profit = hand.bet;
        else if (hand.total() === dealerTotal) profit = 0;
        else profit = -hand.bet;
        this.pay(hand, profit);
      }
      round += hand.result + (hand.insuranceResult || 0);
    }
    if (!this.holeCounted && this.dealer.cards[1]) this.unseenDiscards += 1;
    round = money(round);
    this.roundNet = round;
    this.winStreak = nextWinStreak(this.winStreak, round);
    if (round > 0) {
      this.roundsWon += 1;
      this.outcome = 'win';
    } else if (round < 0) this.outcome = 'lose';
    else this.outcome = 'push';
    this.state = 'done';
    this.phaseMessage = '';
  }

  toSnapshot() {
    const pack = h => ({
      cards: h.cards.map(c => [c.rank, c.suit]),
      bet: h.bet,
      spotIndex: h.spotIndex,
      doubled: h.doubled,
      stood: h.stood,
      fromSplit: h.fromSplit,
      splitAces: h.splitAces,
      done: h.done,
      settled: h.settled,
      result: h.result,
      insuranceResult: h.insuranceResult,
      insuranceStake: h.insuranceStake
    });
    return {
      settings: this.settings,
      shoe: {
        numDecks: this.shoe.numDecks,
        penetration: this.shoe.penetration,
        cutRemaining: this.shoe.cutRemaining,
        pastCut: this.shoe.pastCut,
        reshuffles: this.shoe.reshuffles,
        emergencies: this.shoe.emergencies,
        cards: this.shoe.cards.map(c => [c.rank, c.suit])
      },
      runningCount: this.runningCount,
      unseenDiscards: this.unseenDiscards,
      bankroll: this.bankroll,
      roundsPlayed: this.roundsPlayed,
      roundsWon: this.roundsWon,
      handsWon: this.handsWon,
      winStreak: this.winStreak,
      tips: this.tips,
      twoSpots: this.twoSpots,
      followCount: this.followCount,
      nextBets: this.nextBets.slice(),
      lastCommitted: this.lastCommitted ? this.lastCommitted.slice() : null,
      state: this.state,
      holeCounted: this.holeCounted,
      coach: this.coach,
      roundNet: this.roundNet,
      outcome: this.outcome,
      phaseMessage: this.phaseMessage,
      queueIndex: this.queueIndex,
      spots: this.spots.map(s => ({ bet: s.bet, hands: s.hands.map(pack) })),
      dealer: pack(this.dealer)
    };
  }

  static fromSnapshot(raw) {
    if (!raw || !raw.shoe || !Array.isArray(raw.shoe.cards)) return null;
    const g = new Game(raw.settings);
    const s = raw.shoe;
    g.shoe.numDecks = s.numDecks;
    g.shoe.penetration = s.penetration;
    g.shoe.cutRemaining = s.cutRemaining;
    g.shoe.pastCut = !!s.pastCut;
    g.shoe.reshuffles = s.reshuffles || 0;
    g.shoe.emergencies = s.emergencies || 0;
    g.shoe.cards = s.cards.map(([rank, suit]) => new Card(rank, suit));
    const unpack = data => {
      const h = new Hand(data.bet, data.spotIndex);
      h.cards = (data.cards || []).map(([rank, suit]) => new Card(rank, suit));
      h.doubled = !!data.doubled;
      h.stood = !!data.stood;
      h.fromSplit = !!data.fromSplit;
      h.splitAces = !!data.splitAces;
      h.done = !!data.done;
      h.settled = !!data.settled;
      h.result = data.result || '';
      h.insuranceResult = data.insuranceResult || 0;
      h.insuranceStake = data.insuranceStake || 0;
      return h;
    };
    g.runningCount = raw.runningCount || 0;
    g.unseenDiscards = raw.unseenDiscards || 0;
    g.bankroll = raw.bankroll;
    g.roundsPlayed = raw.roundsPlayed || 0;
    g.roundsWon = raw.roundsWon || 0;
    g.handsWon = raw.handsWon || 0;
    g.winStreak = raw.winStreak || 0;
    g.tips = raw.tips || 0;
    g.twoSpots = !!raw.twoSpots;
    g.followCount = raw.followCount !== false;
    g.nextBets = Array.isArray(raw.nextBets) ? raw.nextBets.slice() : [1, 1];
    g.lastCommitted = Array.isArray(raw.lastCommitted) ? raw.lastCommitted.slice() : null;
    g.state = raw.state || 'idle';
    g.holeCounted = !!raw.holeCounted;
    g.coach = raw.coach || null;
    g.roundNet = raw.roundNet;
    g.outcome = raw.outcome || '';
    g.phaseMessage = raw.phaseMessage || '';
    g.spots = (raw.spots || []).map(spot => ({
      bet: spot.bet,
      hands: (spot.hands || []).map(unpack)
    }));
    g.dealer = raw.dealer ? unpack(raw.dealer) : new Hand(0, -1);
    g.playQueue = g.allHands();
    g.queueIndex = raw.queueIndex || 0;
    return g;
  }
}
export { SUITS, RANKS, Card, Shoe, Hand, Game, handVerdict, nextWinStreak, hostessDue, syncHostessNote };
