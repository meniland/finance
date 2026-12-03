import {
  billingDayOf,
  calculateWeightedBalance,
  chargeAmountOf,
  evaluateRecurringExpenses,
  hasClearedCalDebit,
  israelDateParts,
} from '../src/utils/balanceCalculator.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const bank = {
  accounts: [
    {
      accountNumber: '591254',
      balance: 10000,
      txns: [
        {
          date: '2026-11-01T22:00:00.000Z',
          description: 'עפ"י הרשאה כאל',
          chargedAmount: -5000,
          status: 'completed',
        },
        {
          date: '2026-11-01T22:00:00.000Z',
          description: 'הורא.קבע 3290525',
          chargedAmount: -2000,
          status: 'completed',
        },
        {
          date: '2026-11-01T22:00:00.000Z',
          description: 'הורא.קבע 3290526',
          chargedAmount: -1200,
          status: 'completed',
        },
        {
          date: '2026-10-19T21:00:00.000Z',
          description: 'בית ספר יסודי ה',
          chargedAmount: -530.08,
          status: 'completed',
        },
      ],
    },
  ],
};

const cal = {
  accounts: [
    { accountNumber: '4034', balance: 2000, nextChargeDate: '2026-12-02T00:00:00.000Z', txns: [] },
    { accountNumber: '0467', balance: 1500, nextChargeDate: '2026-12-15T00:00:00.000Z', txns: [] },
  ],
};

assert(billingDayOf(cal.accounts[0]) === 2, 'billing 2');
assert(billingDayOf(cal.accounts[1]) === 15, 'billing 15');
assert(chargeAmountOf(cal.accounts[0]) === 2000, 'charge');

const after15 = calculateWeightedBalance(bank, cal, new Date('2026-11-19T10:00:00+02:00'));
assert(after15.calDeducted === 0, `after15 cal deduct 0 got ${after15.calDeducted}`);
// Fixture clears 3290525+3290526 only; 7500 waits for the 28th.
// The 1st-of-month transfers stay reserved until they actually post.
const firstOfMonthTransfers = 1000 + 1000 + 2000;
const expectedRecurring = 600 + 600 + 1000 + 530.08 + firstOfMonthTransfers;
assert(after15.recurringDeducted === expectedRecurring, `recurring got ${after15.recurringDeducted}`);
assert(
  after15.weightedBalance === 10000 - expectedRecurring,
  `weighted got ${after15.weightedBalance}`,
);
assert(after15.recurringBreakdown.some((line) => line.includes('3290525') && line.includes('לא קוזז')), 'hk cleared');
assert(after15.recurringBreakdown.some((line) => line.includes('יסודי') && line.includes('קוזז')), 'school pending');
assert(
  after15.recurringBreakdown.some((line) => line.includes('7,500') && line.includes('חודש הבא')),
  '7500 deferred',
);
assert(
  after15.recurringBreakdown.filter((line) => line.includes('העברה קבועה (1,000') && line.includes('עד לחיוב')).length === 2,
  'both 1000 transfers still reserved on the 19th',
);
assert(
  after15.recurringBreakdown.some((line) => line.includes('2,000 ₪') && line.includes('עד לחיוב')),
  '2000 transfer still reserved on the 19th',
);

const after28 = calculateWeightedBalance(bank, cal, new Date('2026-11-29T10:00:00+02:00'));
assert(after28.recurringBreakdown.some((line) => line.includes('7,500') && line.includes('קוזז')), '7500 active after 28');
assert(
  after28.recurringBreakdown.filter((line) => line.includes('העברה קבועה (1,000') && line.includes('תכנון חודש הבא')).length === 2,
  'both 1000 transfers reserved from the 28th',
);
assert(
  after28.recurringBreakdown.some((line) => line.includes('2,000 ₪') && line.includes('קוזז') && line.includes('תכנון')),
  '2000 transfer reserved from the 28th',
);

const day1 = calculateWeightedBalance(bank, cal, new Date('2026-11-01T10:00:00+02:00'));
assert(day1.calDeducted === 3500, `day1 cal got ${day1.calDeducted}`);

const day2Cleared = calculateWeightedBalance(bank, cal, new Date('2026-11-02T10:00:00+02:00'));
assert(day2Cleared.calDeducted === 1500, `day2 cleared only 15th got ${day2Cleared.calDeducted}`);

const bankNoClear = { accounts: [{ accountNumber: '1', balance: 10000, txns: [] }] };
const day2Open = calculateWeightedBalance(bankNoClear, cal, new Date('2026-11-02T10:00:00+02:00'));
assert(day2Open.calDeducted === 3500, `day2 open both got ${day2Open.calDeducted}`);
assert(
  day2Open.recurringDeducted === 2000 + 1200 + 600 + 600 + 1000 + 530.08 + firstOfMonthTransfers,
  `recurring open except deferred 7500, including unpaid 1st transfers, got ${day2Open.recurringDeducted}`,
);

const mid = calculateWeightedBalance(bank, cal, new Date('2026-11-10T10:00:00+02:00'));
assert(mid.calDeducted === 1500, 'mid only 15');

const day15ClearedBank = {
  accounts: [
    {
      accountNumber: '1',
      balance: 8000,
      txns: [{ date: '2026-11-14T22:00:00.000Z', description: 'עפ"י הרשאה כאל', chargedAmount: -1500 }],
    },
  ],
};
const day15 = calculateWeightedBalance(day15ClearedBank, cal, new Date('2026-11-15T10:00:00+02:00'));
assert(day15.calDeducted === 0, `day15 cleared got ${day15.calDeducted}`);

const noCal = calculateWeightedBalance(bank, { accounts: null }, new Date('2026-11-10T10:00:00+02:00'));
assert(noCal.isCalDataLoaded === false, 'cal not loaded');
assert(noCal.calDeducted === 0, 'no cal deduct');
assert(noCal.recurringDeducted > 0, 'recurring still applies without cal');

assert(hasClearedCalDebit(bank, 2026, 11, 2, [2000]) === true, 'cleared detect');

const parts = israelDateParts(new Date('2026-11-19T10:00:00+02:00'));
const evaluated = evaluateRecurringExpenses(bank, parts);
assert(evaluated.find((item) => item.id === 'hk-3290525')?.matched === true, 'match 3290525');
assert(evaluated.find((item) => item.id === 'school-yesodi-h')?.matched === false, 'school not this month');

const transferTxn = (iso, amount) => ({
  date: iso,
  description: '  העברה מחשבון לחשבון ',
  chargedAmount: amount,
  status: 'completed',
});

const chargedOnFirst = {
  accounts: [
    {
      accountNumber: '591254',
      balance: 20000,
      txns: [
        transferTxn('2026-12-01T08:13:26.000Z', -1000),
        transferTxn('2026-12-01T08:15:30.000Z', -1000),
        transferTxn('2026-12-01T08:16:17.000Z', -2000),
        { date: '2026-12-01T07:00:50.000Z', description: '   העברה מיידית      ', chargedAmount: -7500 },
      ],
    },
  ],
};
const dec1Charged = calculateWeightedBalance(chargedOnFirst, cal, new Date('2026-12-01T12:00:00+02:00'));
assert(
  dec1Charged.recurringBreakdown.filter((line) => line.includes('העברה קבועה (1,000') && line.includes('כבר ירד')).length === 2,
  'both 1000 transfers cleared once posted',
);
assert(
  dec1Charged.recurringBreakdown.some((line) => line.includes('2,000 ₪') && line.includes('כבר ירד')),
  '2000 transfer cleared once posted',
);
assert(
  dec1Charged.recurringBreakdown.some((line) => line.includes('7,500') && line.includes('חודש הבא')),
  '7500 still deferred on the 1st',
);

const oneThousandOnly = {
  accounts: [
    {
      accountNumber: '591254',
      balance: 20000,
      txns: [transferTxn('2026-12-01T08:13:26.000Z', -1000)],
    },
  ],
};
const dec1Partial = calculateWeightedBalance(oneThousandOnly, cal, new Date('2026-12-01T12:00:00+02:00'));
const openThousands = dec1Partial.recurringBreakdown.filter(
  (line) => line.includes('העברה קבועה (1,000') && line.includes('עד לחיוב'),
);
const clearedThousands = dec1Partial.recurringBreakdown.filter(
  (line) => line.includes('העברה קבועה (1,000') && line.includes('כבר ירד'),
);
assert(openThousands.length === 1, `one 1000 still open got ${openThousands.length}`);
assert(clearedThousands.length === 1, `one 1000 cleared got ${clearedThousands.length}`);
assert(
  dec1Partial.recurringBreakdown.some((line) => line.includes('2,000 ₪') && line.includes('עד לחיוב')),
  '2000 still open when only a 1000 posted',
);

const earlyCycleDoesNotClearNext = {
  accounts: [
    {
      accountNumber: '591254',
      balance: 20000,
      txns: [
        transferTxn('2026-11-01T08:00:00+02:00', -1000),
        transferTxn('2026-11-01T08:05:00+02:00', -1000),
        transferTxn('2026-11-01T08:10:00+02:00', -2000),
      ],
    },
  ],
};
const nov29 = calculateWeightedBalance(earlyCycleDoesNotClearNext, cal, new Date('2026-11-29T10:00:00+02:00'));
assert(
  nov29.recurringBreakdown.filter((line) => line.includes('העברה קבועה (1,000') && line.includes('תכנון חודש הבא')).length === 2,
  'nov 1 transfers do not clear the next cycle after the 28th',
);
assert(
  nov29.recurringBreakdown.some((line) => line.includes('2,000 ₪') && line.includes('תכנון חודש הבא')),
  'nov 1 2000 transfer does not clear the next cycle',
);

const settledOnFirst = {
  accounts: [
    {
      accountNumber: '591254',
      balance: 6252.29,
      txns: [
        { date: '2026-11-30T22:00:00.000Z', description: 'העברה מהחשבון', chargedAmount: -1000 },
        { date: '2026-11-30T22:00:00.000Z', description: 'העברה מהחשבון', chargedAmount: -1000 },
        { date: '2026-11-30T22:00:00.000Z', description: 'העברה מהחשבון', chargedAmount: -2000 },
        { date: '2026-11-30T22:00:00.000Z', description: 'העברת כספים מיידית', chargedAmount: -7500 },
      ],
    },
  ],
};
const dec3 = calculateWeightedBalance(settledOnFirst, cal, new Date('2026-12-03T10:00:00+02:00'));
assert(
  dec3.recurringBreakdown.filter((line) => line.includes('העברה קבועה (1,000') && line.includes('כבר ירד')).length === 2,
  'settled 1000 transfers are not offset on Dec 3',
);
assert(
  dec3.recurringBreakdown.some((line) => line.includes('2,000 ₪') && line.includes('כבר ירד')),
  'settled 2000 transfer is not offset on Dec 3',
);
const transferDeduction = dec3.recurringBreakdown
  .filter((line) => line.includes('העברה קבועה (1,000') || line.includes('העברה קבועה (2,000'))
  .some((line) => line.includes('קוזז') && !line.includes('לא קוזז'));
assert(transferDeduction === false, '1.12 transfers must not reduce the Dec 3 balance');

console.log('balanceCalculator ok');
