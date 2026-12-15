/* Table limits and the dollar value of a unit. */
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
export { money, clampSettings, validateSettings };
