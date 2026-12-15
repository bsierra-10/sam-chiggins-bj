/* Renders the on-screen basic-strategy chart from the same function the coach uses. */
import { Hand, Card } from './game.js';
import { basicStrategy, handTotals } from './count.js';

const UPS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];

function tenish(rank) {
  return rank === 'J' || rank === 'Q' || rank === 'K' ? '10' : rank;
}

function hardLabel(total) {
  if (total <= 8) return '8 or less';
  if (total >= 17) return '17+';
  return String(total);
}

export function chartFocus(game) {
  if (!game || (game.state !== 'player' && game.state !== 'insurance')) return null;
  const hand = game.currentHand()
    || (game.allHands && game.allHands().find(h => h && !h.done))
    || null;
  const upCard = game.dealer && game.dealer.cards && game.dealer.cards[0];
  if (!hand || hand.cards.length < 2 || !upCard) return null;
  const col = tenish(upCard.rank);
  if (hand.isPair() && !hand.splitAces) {
    const rank = tenish(hand.cards[0].rank);
    return { section: 'pairs', row: rank + ',' + rank, col: col };
  }
  const totals = handTotals(hand.cards);
  if (totals.soft) return { section: 'soft', row: 'A,' + (totals.total - 11), col: col };
  return { section: 'hard', row: hardLabel(totals.total), col: col };
}

export function buildChart(focus) {
  const rowHot = focus && focus.row;
  const colHot = focus && focus.col;
  function cell(cards, up) {
    const hand = new Hand(1, 0);
    hand.cards = cards.map(rank => new Card(rank, '♠'));
    const action = basicStrategy(hand, new Card(up, '♥'));
    const hot = colHot === up ? ' hotcol' : '';
    return '<td class="' + action.toLowerCase() + hot + '">' + action + '</td>';
  }
  function header() {
    return '<tr><th></th>' + UPS.map(u => '<th class="' + (colHot === u ? 'hotcol' : '') + '">' + u + '</th>').join('') + '</tr>';
  }
  function table(rows) {
    return '<table class="chart">' + header() + rows + '</table>';
  }
  let hardRows = '';
  for (let total = 8; total <= 17; total++) {
    const cards = total === 8 ? ['5', '3'] : total === 9 ? ['5', '4'] : total === 10 ? ['6', '4'] : total === 11 ? ['6', '5'] : ['10', String(total - 10)];
    const label = hardLabel(total);
    hardRows += '<tr' + (rowHot === label ? ' class="hotrow"' : '') + '><th>' + label + '</th>' +
      UPS.map(u => cell(cards, u)).join('') + '</tr>';
  }
  let softRows = '';
  for (let total = 13; total <= 20; total++) {
    const label = 'A,' + (total - 11);
    softRows += '<tr' + (rowHot === label ? ' class="hotrow"' : '') + '><th>' + label + '</th>' +
      UPS.map(u => cell(['A', String(total - 11)], u)).join('') + '</tr>';
  }
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
  let pairRows = '';
  ranks.forEach(rank => {
    const label = rank + ',' + rank;
    pairRows += '<tr' + (rowHot === label ? ' class="hotrow"' : '') + '><th>' + label + '</th>' +
      UPS.map(u => cell([rank, rank], u)).join('') + '</tr>';
  });
  const open = (focus && focus.section) || 'hard';
  const pane = (id, rows) => '<div class="chart-pane" id="chart-' + id + '"' + (open === id ? '' : ' hidden') + '>' + table(rows) + '</div>';
  document.getElementById('strategy-chart').innerHTML = pane('hard', hardRows) + pane('soft', softRows) + pane('pairs', pairRows);
}
