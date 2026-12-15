/* Renders the on-screen basic-strategy chart from the same function the coach uses. */
import { Hand, Card } from './game.js';
import { basicStrategy } from './count.js';

export function buildChart() {
  const ups = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];
  function cell(cards, up) {
    const hand = new Hand(1, 0);
    hand.cards = cards.map(rank => new Card(rank, '♠'));
    const action = basicStrategy(hand, new Card(up, '♥'));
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
  document.getElementById('strategy-chart').innerHTML = hard + soft + pairs;
}
