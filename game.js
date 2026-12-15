/* Royal Caribbean blackjack: 3:2, 6 or 8 decks, dealer hits soft 17, DAS, no surrender.
   The page and the node tests both load this file. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BJ = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const SUITS = ['♠', '♥', '♦', '♣'];
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const HILO = { '2': 1, '3': 1, '4': 1, '5': 1, '6': 1, '7': 0, '8': 0, '9': 0, '10': -1, 'J': -1, 'Q': -1, 'K': -1, 'A': -1 };
  const TEN = { '10': 1, 'J': 1, 'Q': 1, 'K': 1 };

  /* Approximate player edge by true count for a 6-deck H17 DAS 3:2 game. */
  const TC_ADVANTAGE = {
    '-5': -0.025, '-4': -0.020, '-3': -0.015, '-2': -0.010, '-1': -0.006,
    '0': -0.005, '1': 0.000, '2': 0.005, '3': 0.010, '4': 0.015,
    '5': 0.020, '6': 0.025, '7': 0.030, '8': 0.035, '9': 0.040, '10': 0.045
  };

  function money(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function clampSettings(raw) {
    const s = raw || {};
    let numDecks = parseInt(s.numDecks, 10);
    if (numDecks !== 6 && numDecks !== 8) numDecks = 6;
    let penetration = Number(s.penetration);
    if (!Number.isFinite(penetration)) penetration = 0.75;
    if (penetration > 1.5) penetration = penetration / 100;
    penetration = Math.min(0.9, Math.max(0.5, penetration));
    let unitSize = parseInt(s.unitSize, 10);
    if (!Number.isFinite(unitSize)) unitSize = 10;
    unitSize = Math.min(100000, Math.max(1, unitSize));
    let maxBet = parseInt(s.maxBet, 10);
    if (!Number.isFinite(maxBet)) maxBet = 12;
    maxBet = Math.min(1000, Math.max(1, maxBet));
    let bankrollStart = parseInt(s.bankrollStart, 10);
    if (!Number.isFinite(bankrollStart)) bankrollStart = 1000;
    bankrollStart = Math.min(10000000, Math.max(1, bankrollStart));
    return { numDecks, penetration, unitSize, maxBet, bankrollStart };
  }

  /* Form values: penetration is a percent. Reject blanks instead of coercing them to NaN. */
  function validateSettings(raw) {
    const errors = [];
    const src = raw || {};
    const decks = String(src.numDecks == null ? '' : src.numDecks).trim();
    if (decks !== '6' && decks !== '8') errors.push('Number of decks must be 6 or 8.');
    const pen = Number(String(src.penetration == null ? '' : src.penetration).trim());
    if (!Number.isFinite(pen) || pen < 50 || pen > 90) errors.push('Penetration must be a number from 50 to 90.');
    const unit = Number(String(src.unitSize == null ? '' : src.unitSize).trim());
    if (!Number.isFinite(unit) || unit < 1 || Math.round(unit) !== unit) errors.push('Bet unit must be a whole number of at least 1.');
    const maxBet = Number(String(src.maxBet == null ? '' : src.maxBet).trim());
    if (!Number.isFinite(maxBet) || maxBet < 1 || Math.round(maxBet) !== maxBet) errors.push('Max bet must be a whole number of at least 1.');
    const bank = Number(String(src.bankrollStart == null ? '' : src.bankrollStart).trim());
    if (!Number.isFinite(bank) || bank < 1 || Math.round(bank) !== bank) errors.push('Starting bankroll must be a whole number of at least 1.');
    if (errors.length) return { ok: false, errors };
    return {
      ok: true,
      settings: clampSettings({
        numDecks: decks,
        penetration: pen / 100,
        unitSize: unit,
        maxBet: maxBet,
        bankrollStart: bank
      })
    };
  }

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
      const allBust = this.allHands().length > 0 && this.allHands().every(hand => hand.isBust());
      if (live) this.playDealer();
      else {
        if (allBust) this.revealHole();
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
      if (round > 0) {
        this.roundsWon += 1;
        this.outcome = 'win';
      } else if (round < 0) this.outcome = 'lose';
      else this.outcome = 'push';
      this.state = 'done';
      this.phaseMessage = '';
    }
  }

  function autoPlay(game) {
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

  function simulate(options) {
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

  return {
    SUITS: SUITS,
    RANKS: RANKS,
    HILO: HILO,
    TC_ADVANTAGE: TC_ADVANTAGE,
    money: money,
    clampSettings: clampSettings,
    validateSettings: validateSettings,
    handTotals: handTotals,
    describeTotal: describeTotal,
    upValue: upValue,
    basicStrategy: basicStrategy,
    Card: Card,
    Shoe: Shoe,
    Hand: Hand,
    Game: Game,
    autoPlay: autoPlay,
    simulate: simulate
  };
});
