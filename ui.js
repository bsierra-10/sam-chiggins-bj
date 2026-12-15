(function () {
  const STORE = 'samChigginsBj.v1';
  const ACTION = { H: 'Hit', S: 'Stand', D: 'Double', P: 'Split' };
  const $ = (id) => document.getElementById(id);

  let game;
  let sessionAnchor = 1000;
  let speechLock = null;
  let spokenRound = 0;
  let flirtDeck = [];
  let tip69Deck = [];

  function moneyText(units) {
    const n = BJ.money(units);
    const shown = Number.isInteger(n) ? String(n) : n.toFixed(1);
    const dollars = BJ.money(n * game.settings.unitSize);
    const d = Number.isInteger(dollars) ? String(dollars) : dollars.toFixed(2);
    return shown + 'u ($' + d + ')';
  }

  function loadStore() {
    try { return JSON.parse(localStorage.getItem(STORE)) || {}; }
    catch (e) { return {}; }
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
        tipped: !$('tip69-btn').hidden
      },
      session: {
        bankroll: game.bankroll,
        roundsPlayed: game.roundsPlayed,
        roundsWon: game.roundsWon,
        handsWon: game.handsWon,
        tips: game.tips,
        nextBets: game.nextBets.slice(),
        lastCommitted: game.lastCommitted
      }
    };
    try { localStorage.setItem(STORE, JSON.stringify(data)); }
    catch (e) { /* private mode */ }
  }

  function boot() {
    const saved = loadStore();
    const settings = BJ.clampSettings(saved.settings || {});
    game = new BJ.Game(settings);
    sessionAnchor = Number.isFinite(saved.sessionAnchor) ? saved.sessionAnchor : settings.bankrollStart;
    const prefs = saved.prefs || {};
    const session = saved.session || {};
    if (Number.isFinite(session.bankroll)) {
      game.bankroll = session.bankroll;
      game.roundsPlayed = session.roundsPlayed || 0;
      game.roundsWon = session.roundsWon || 0;
      game.handsWon = session.handsWon || 0;
      game.tips = session.tips || 0;
      if (Array.isArray(session.nextBets) && session.nextBets.length) game.nextBets = session.nextBets.slice();
      if (Array.isArray(session.lastCommitted)) game.lastCommitted = session.lastCommitted.slice();
    }
    game.followCount = prefs.followCount !== false;
    if (prefs.twoSpots) game.setTwoSpots(true);
    document.body.dataset.speed = prefs.speed || 'normal';
    $('show-count').checked = prefs.showCount !== false;
    $('show-coach').checked = prefs.showCoach !== false;
    $('follow-count').checked = game.followCount;
    $('two-spots').checked = game.twoSpots;
    $('tip69-btn').hidden = !prefs.tipped;
    fillSettingsForm();
    $('anim-speed').value = document.body.dataset.speed;
    buildChart();
    buildEv();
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
    const stack = game.displayBankroll();
    $('stack').textContent = moneyText(stack);
    const session = BJ.money(stack - sessionAnchor);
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
    else $('dealer-total').textContent = BJ.describeTotal(game.dealer.cards, false);

    const ph = $('player-hands');
    ph.innerHTML = '';
    const current = game.currentHand();
    game.spots.forEach(spot => {
      spot.hands.forEach((hand, hi) => {
        const box = document.createElement('div');
        box.className = 'hand' + (hand === current ? ' active' : '');
        const label = (game.twoSpots || game.spots.length > 1 ? 'Spot ' + (hand.spotIndex + 1) + ' · ' : '') +
          (spot.hands.length > 1 ? 'Hand ' + (hi + 1) + ' · ' : '') +
          moneyText(hand.bet);
        const meta = document.createElement('div');
        meta.className = 'meta';
        meta.textContent = label;
        const cards = document.createElement('div');
        cards.className = 'cards';
        hand.cards.forEach(card => cards.appendChild(cardEl(card, false)));
        const total = document.createElement('div');
        total.className = 'total';
        let line = BJ.describeTotal(hand.cards, hand.fromSplit) + (hand.doubled ? ' · doubled' : '');
        if (game.state === 'done' && hand.settled) {
          const r = hand.result || 0;
          const word = r > 0 ? 'Win ' : r < 0 ? 'Lose ' : 'Push ';
          line += ' · ' + word + (r > 0 ? '+' : '') + moneyText(r);
          if (hand.insuranceResult) line += ' · insurance ' + (hand.insuranceResult > 0 ? '+' : '') + moneyText(hand.insuranceResult);
        }
        total.textContent = line;
        box.append(meta, cards, total);
        ph.appendChild(box);
      });
    });

    $('rounds-line').textContent = game.roundsPlayed
      ? game.roundsPlayed + ' · ' + game.roundsWon + ' won'
      : '0';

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

    renderBets();
    renderActions();
    $('follow-count').checked = game.followCount;
    $('two-spots').checked = game.twoSpots;
    $('new-shoe-btn').disabled = game.busy();
    $('two-spots').disabled = game.busy();
  }

  function chip(text, aria, fn) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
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
      if (n > 1) {
        const name = document.createElement('span');
        name.className = 'spot-name';
        name.textContent = 'S' + (i + 1);
        row.appendChild(name);
      }
      const amt = document.createElement('strong');
      amt.className = 'bet-amt';
      amt.textContent = String(units);
      amt.title = moneyText(units);
      amt.setAttribute('aria-label', who + ' ' + moneyText(units));
      row.append(
        chip('−', 'Decrease ' + who + ' by 1', () => { game.nudgeBet(i, -1); saveStore(); render(); }),
        amt,
        chip('1', 'Add 1 to ' + who, () => { game.nudgeBet(i, 1); saveStore(); render(); }),
        chip('5', 'Add 5 to ' + who, () => { game.nudgeBet(i, 5); saveStore(); render(); })
      );
      wrap.appendChild(row);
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

  function onKey(e) {
    if (e.repeat) return;
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if (e.key === 'Escape') {
      if (!$('menu').hidden) closeMenu();
      else closeChart();
      return;
    }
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
    if (name === 'ev') buildEv();
  }

  function buildEv() {
    const maxBet = game ? game.settings.maxBet : 12;
    let html = '<table><thead><tr><th>True count</th><th>Approx edge</th><th>Bet</th></tr></thead><tbody>';
    for (let tc = -3; tc <= 8; tc++) {
      const adv = BJ.TC_ADVANTAGE[String(tc)] != null ? BJ.TC_ADVANTAGE[String(tc)] : (tc > 8 ? 0.045 : -0.025);
      const bet = tc < 1 ? 1 : Math.min(maxBet, Math.max(1, tc));
      html += '<tr><td>' + (tc > 0 ? '+' : '') + tc + '</td><td>' + (adv * 100).toFixed(1) + '%</td><td>' + bet + ' unit' + (bet === 1 ? '' : 's') + '</td></tr>';
    }
    html += '</tbody></table>';
    $('ev-table').innerHTML = html;
  }

  function buildChart() {
    const ups = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];
    function cell(cards, up) {
      const hand = new BJ.Hand(1, 0);
      hand.cards = cards.map(rank => new BJ.Card(rank, '♠'));
      const action = BJ.basicStrategy(hand, new BJ.Card(up, '♥'));
      return '<td class="' + action.toLowerCase() + '">' + action + '</td>';
    }
    function header() {
      return '<tr><th></th>' + ups.map(u => '<th>' + u + '</th>').join('') + '</tr>';
    }
    let hard = '<h3>Hard totals</h3><table class="chart">' + header();
    for (let total = 8; total <= 17; total++) {
      const cards = total === 8 ? ['5', '3'] : total === 9 ? ['5', '4'] : total === 10 ? ['6', '4'] : total === 11 ? ['6', '5'] : ['10', String(total - 10)];
      hard += '<tr><th>' + (total === 8 ? '8 or less' : total === 17 ? '17+' : String(total)) + '</th>' +
        ups.map(u => cell(cards, u)).join('') + '</tr>';
    }
    hard += '</table>';
    let soft = '<h3>Soft totals</h3><table class="chart">' + header();
    for (let total = 13; total <= 20; total++) {
      soft += '<tr><th>A,' + (total - 11) + '</th>' + ups.map(u => cell(['A', String(total - 11)], u)).join('') + '</tr>';
    }
    soft += '</table>';
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
    let pairs = '<h3>Pairs</h3><table class="chart">' + header();
    ranks.forEach(rank => {
      pairs += '<tr><th>' + rank + ',' + rank + '</th>' + ups.map(u => cell([rank, rank], u)).join('') + '</tr>';
    });
    pairs += '</table>';
    $('strategy-chart').innerHTML = hard + soft + pairs;
  }

  function openChart() {
    const modal = $('strategy-modal');
    modal.hidden = false;
    modal.classList.add('show');
    speechLock = 'chart';
    showSpeech(pick(QUOTES.STRATEGY_TEASES));
    $('close-strategy').focus();
  }
  function closeChart() {
    const modal = $('strategy-modal');
    modal.classList.remove('show');
    modal.hidden = true;
    if (speechLock === 'chart') speechLock = null;
  }

  function applySettings(e) {
    e.preventDefault();
    const raw = {
      numDecks: $('num-decks').value,
      penetration: $('penetration').value,
      unitSize: $('unit-size').value,
      maxBet: $('max-bet').value,
      bankrollStart: $('bankroll-start').value
    };
    const result = BJ.validateSettings(raw);
    const box = $('settings-errors');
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
    game = new BJ.Game(result.settings);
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
    buildEv();
    showSpeech('New shoe. House rules are locked in, and the count is back to zero.');
    render();
  }

  function resetGame() {
    if (!window.confirm('Reset the shoe, the count, and the stack back to the starting bankroll?')) return;
    const settings = game.settings;
    const follow = game.followCount;
    const two = game.twoSpots;
    game = new BJ.Game(settings);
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

  function runSim() {
    const hands = $('sim-hands').value;
    const bank = $('sim-bank').value;
    const handsN = Number(hands);
    const bankN = Number(bank);
    if (!Number.isFinite(handsN) || handsN < 1 || handsN > 20000 || !Number.isFinite(bankN) || bankN < 1) {
      $('sim-results').innerHTML = '<p class="errors">Use 1 to 20,000 hands and a starting stack of at least 1.</p>';
      return;
    }
    const out = BJ.simulate({
      hands: handsN,
      bankroll: bankN,
      numDecks: game.settings.numDecks,
      penetration: game.settings.penetration,
      maxBet: game.settings.maxBet,
      unitSize: game.settings.unitSize
    });
    if (!out.ok) {
      $('sim-results').textContent = out.reason;
      return;
    }
    const net = BJ.money(out.bankroll - out.start);
    $('sim-results').innerHTML =
      '<p>Hands played: ' + out.played + (out.played !== out.requested ? ' of ' + out.requested : '') + '</p>' +
      '<p>Start ' + out.start + ' units · end ' + out.bankroll + ' units (' + (net > 0 ? '+' : '') + net + ')</p>' +
      '<p>Peak ' + out.max + ' · low ' + out.min + '</p>' +
      '<p>' + (out.ruin ? 'Stack ran out on hand ' + out.ruinAt + '.' : 'Stack survived.') + '</p>' +
      '<p class="note">Shoes shuffled ' + out.reshuffles + ' time' + (out.reshuffles === 1 ? '' : 's') + ', including the opening shuffle.</p>';
  }

  window.addEventListener('beforeunload', saveStore);
  document.addEventListener('keydown', onKey);
  $('tab-table').addEventListener('click', () => showTab('table'));
  $('tab-ev').addEventListener('click', () => showTab('ev'));
  $('tab-rules').addEventListener('click', () => showTab('rules'));
  $('settings-form').addEventListener('submit', applySettings);
  $('run-sim').addEventListener('click', runSim);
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
  $('close-strategy').addEventListener('click', closeChart);
  $('strategy-modal').addEventListener('click', (e) => { if (e.target === $('strategy-modal')) closeChart(); });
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

  boot();
})();
