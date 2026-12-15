/* Hi-Lo values, hand totals, and the H17 DAS basic-strategy chart. */
const HILO = { '2': 1, '3': 1, '4': 1, '5': 1, '6': 1, '7': 0, '8': 0, '9': 0, '10': -1, 'J': -1, 'Q': -1, 'K': -1, 'A': -1 };
const TEN = { '10': 1, 'J': 1, 'Q': 1, 'K': 1 };

/* Approximate player edge by true count for a 6-deck H17 DAS 3:2 game. */
const TC_ADVANTAGE = {
  '-5': -0.025, '-4': -0.020, '-3': -0.015, '-2': -0.010, '-1': -0.006,
  '0': -0.005, '1': 0.000, '2': 0.005, '3': 0.010, '4': 0.015,
  '5': 0.020, '6': 0.025, '7': 0.030, '8': 0.035, '9': 0.040, '10': 0.045
};
function upValue(card) {
  if (!card) return 0;
  if (card.rank === 'A') return 11;
  if (TEN[card.rank]) return 10;
  return parseInt(card.rank, 10);
}

function handTotals(cards) {
  let hard = 0;
  let aces = 0;
  for (const c of cards) {
    if (!c) continue;
    if (c.rank === 'A') { hard += 1; aces += 1; }
    else if (TEN[c.rank]) hard += 10;
    else hard += parseInt(c.rank, 10);
  }
  const soft = aces > 0 && hard + 10 <= 21;
  return { total: soft ? hard + 10 : hard, soft: soft, hard: hard, aces: aces };
}

function describeTotal(cards, fromSplit) {
  const t = handTotals(cards);
  if (!cards.length) return '';
  if (t.total > 21) return 'Bust ' + t.total;
  if (cards.length === 2 && t.total === 21 && !fromSplit) return 'Blackjack';
  return (t.soft ? 'Soft ' : 'Hard ') + t.total;
}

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

/* Multi-deck H17, double after split, no surrender.
   When a double is unavailable, soft 18 stands against 2–6; every other double becomes a hit. */
function basicStrategy(hand, dealerUp, opts) {
  const up = upValue(dealerUp);
  const info = handTotals(hand.cards);
  const total = info.total;
  const soft = info.soft;
  const pair = hand.isPair && hand.isPair() && !hand.splitAces;
  const allowSplit = opts && Object.prototype.hasOwnProperty.call(opts, 'allowSplit') ? opts.allowSplit : pair;
  const allowDouble = opts && Object.prototype.hasOwnProperty.call(opts, 'allowDouble')
    ? opts.allowDouble
    : (hand.cards.length === 2 && !hand.splitAces);

  if (pair && allowSplit) {
    const r = hand.cards[0].rank;
    if (r === 'A' || r === '8') return 'P';
    if (r === '9') return ((up >= 2 && up <= 6) || up === 8 || up === 9) ? 'P' : 'S';
    if (r === '2' || r === '3' || r === '7') return (up >= 2 && up <= 7) ? 'P' : 'H';
    if (r === '6') return (up >= 2 && up <= 6) ? 'P' : 'H';
    if (r === '4') return (up === 5 || up === 6) ? 'P' : 'H';
    if (TEN[r]) return 'S';
    /* 5s fall through and play as a hard 10. */
  }

  if (soft) {
    if (total >= 19) return 'S';
    if (total === 18) {
      if (up >= 9) return 'H';
      if (up === 7 || up === 8) return 'S';
      return allowDouble ? 'D' : 'S';
    }
    if (total === 17) return (allowDouble && up >= 3 && up <= 6) ? 'D' : 'H';
    if (total === 15 || total === 16) return (allowDouble && up >= 4 && up <= 6) ? 'D' : 'H';
    if (total === 13 || total === 14) return (allowDouble && up >= 5 && up <= 6) ? 'D' : 'H';
    return 'H';
  }

  if (total <= 8) return 'H';
  if (total === 9) return (allowDouble && up >= 3 && up <= 6) ? 'D' : 'H';
  if (total === 10) return (allowDouble && up >= 2 && up <= 9) ? 'D' : 'H';
  if (total === 11) return allowDouble ? 'D' : 'H';
  if (total === 12) return (up >= 4 && up <= 6) ? 'S' : 'H';
  if (total >= 13 && total <= 16) return (up >= 2 && up <= 6) ? 'S' : 'H';
  return 'S';
}
export {
  HILO, TEN, TC_ADVANTAGE,
  upValue, handTotals, describeTotal, basicStrategy
};
