import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

/**
 * FIBI BFF rows for some credits (e.g. ביטוח לאומי) set `amount: 0` while the
 * real figure lives in `creditAmount` / `debitAmount`. Upstream prefers a
 * present `amount` and never falls back, so chargedAmount becomes 0.
 */
const MARKER = '/* finance-amount-fallback-20261129.400926 */';

const OLD = `function resolveAmount(raw, singleAmount) {
  if (singleAmount !== false) return coerceNumber(singleAmount, 0);
  const debit = findFieldValue(raw, PIPELINE_WELL_KNOWN_TXN_FIELDS.debitAmount);
  const credit = findFieldValue(raw, PIPELINE_WELL_KNOWN_TXN_FIELDS.creditAmount);
  const debitNum = coerceNumber(debit, 0);
  const creditNum = coerceNumber(credit, 0);
  return creditNum - debitNum;
}`;

const OLD_V1011 = `function resolveAmount(raw, singleAmount) {
  if (singleAmount !== false) return coerceNumber(singleAmount, 0);
  const debit = findFieldValue(raw, ScrapeFieldMappings_default.debitAmount);
  const credit = findFieldValue(raw, ScrapeFieldMappings_default.creditAmount);
  const debitNum = coerceNumber(debit, 0);
  const creditNum = coerceNumber(credit, 0);
  return creditNum - debitNum;
}`;

function replacement(debitExpr, creditExpr) {
  return `function resolveAmount(raw, singleAmount) {
  ${MARKER}
  const debit = findFieldValue(raw, ${debitExpr});
  const credit = findFieldValue(raw, ${creditExpr});
  const debitNum = coerceNumber(debit, 0);
  const creditNum = coerceNumber(credit, 0);
  const fromParts = creditNum - debitNum;
  if (singleAmount !== false) {
    const n = coerceNumber(singleAmount, 0);
    if (n !== 0) return n;
    if (fromParts !== 0) return fromParts;
    return n;
  }
  return fromParts;
}`;
}

function resolveScraperBundle() {
  const require = createRequire(import.meta.url);
  const entry = require.resolve('@sergienko4/israeli-bank-scrapers');
  const candidates = [
    path.join(path.dirname(entry), 'index.mjs'),
    path.join(path.dirname(entry), 'lib', 'index.mjs'),
    path.resolve(path.dirname(entry), '..', 'lib', 'index.mjs'),
  ];
  for (const candidate of candidates) {
    try {
      readFileSync(candidate, 'utf8');
      return candidate;
    } catch {
      // try next
    }
  }
  return path.join(path.dirname(entry), 'index.mjs');
}

export function patchBankScraperAmounts() {
  const target = resolveScraperBundle();
  const source = readFileSync(target, 'utf8');
  if (source.includes(MARKER)) {
    return { patched: false, reason: 'already-patched', target };
  }

  let next = source;
  if (source.includes(OLD)) {
    next = source.replace(
      OLD,
      replacement(
        'PIPELINE_WELL_KNOWN_TXN_FIELDS.debitAmount',
        'PIPELINE_WELL_KNOWN_TXN_FIELDS.creditAmount',
      ),
    );
  } else if (source.includes(OLD_V1011)) {
    next = source.replace(
      OLD_V1011,
      replacement('ScrapeFieldMappings_default.debitAmount', 'ScrapeFieldMappings_default.creditAmount'),
    );
  } else {
    return { patched: false, reason: 'resolveAmount-not-found', target };
  }

  writeFileSync(target, next);
  return { patched: true, reason: 'ok', target };
}
