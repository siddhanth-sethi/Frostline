// The visitor's own payments and opening balances, one row each.
import { useEffect, useId, useRef } from 'react';
import { Button } from '../ui/Button.tsx';
import { TextInput } from '../ui/fields.tsx';
import {
  MAX_PAYMENTS,
  openingField,
  paymentField,
  type OpeningRow,
  type PaymentRow,
  type Problem,
} from './ledger.ts';

const MAX_NAME = 24;

export interface Rows {
  openings: OpeningRow[];
  payments: PaymentRow[];
}

const nextKey = (rows: { key: number }[]) => rows.reduce((most, r) => Math.max(most, r.key), -1) + 1;

/** A minute after the last payment, so that a new row comes last. */
function after(time: string | undefined) {
  const [hours, minutes] = (time || '09:59').split(':').map(Number);
  const total = Math.min(hours * 60 + minutes + 1, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function Editor({ rows, problems, onChange }: { rows: Rows; problems: Problem[]; onChange: (rows: Rows) => void }) {
  const accounts = useId();
  const error = (field: string) => problems.find((p) => p.field === field)?.message;
  const names = [
    ...new Set(
      [...rows.openings.map((o) => o.account), ...rows.payments.flatMap((p) => [p.from, p.to])]
        .map((n) => n.trim())
        .filter(Boolean),
    ),
  ];

  // A new row takes the cursor; after a removal it goes to the button that adds one.
  const focus = useRef<string | null>(null);
  useEffect(() => {
    if (focus.current) document.getElementById(focus.current)?.focus();
    focus.current = null;
  }, [rows]);

  const opening = (key: number, change: Partial<OpeningRow>) =>
    onChange({ ...rows, openings: rows.openings.map((o) => (o.key === key ? { ...o, ...change } : o)) });
  const payment = (key: number, change: Partial<PaymentRow>) =>
    onChange({ ...rows, payments: rows.payments.map((p) => (p.key === key ? { ...p, ...change } : p)) });

  const addOpening = () => {
    const key = nextKey(rows.openings);
    focus.current = openingField(key, 'account');
    onChange({ ...rows, openings: [...rows.openings, { key, account: '', amount: '' }] });
  };
  const addPayment = () => {
    const key = nextKey(rows.payments);
    focus.current = paymentField(key, 'from');
    const time = after(rows.payments.at(-1)?.time);
    onChange({ ...rows, payments: [...rows.payments, { key, from: '', to: '', amount: '', time, stolen: false }] });
  };

  return (
    <>
      <datalist id={accounts}>
        {[...names, ...(names.some((n) => n.toLowerCase() === 'cash') ? [] : ['Cash'])].map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      <section className="section stack" aria-labelledby="openings-title">
        <h2 id="openings-title">Opening balances</h2>
        <p>What each account held before the first payment.</p>
        <ul className="entries-list openings">
          {rows.openings.map((row, i) => (
            <li key={row.key}>
              <div className="entry" role="group" aria-label={`Opening balance ${i + 1}`}>
                <TextInput
                  id={openingField(row.key, 'account')}
                  label="Account"
                  list={accounts}
                  maxLength={MAX_NAME}
                  autoComplete="off"
                  value={row.account}
                  error={error(openingField(row.key, 'account'))}
                  onChange={(e) => opening(row.key, { account: e.target.value })}
                />
                <TextInput
                  id={openingField(row.key, 'amount')}
                  label="Amount (₹)"
                  inputMode="decimal"
                  autoComplete="off"
                  value={row.amount}
                  error={error(openingField(row.key, 'amount'))}
                  onChange={(e) => opening(row.key, { amount: e.target.value })}
                />
                <div className="entry-end">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      focus.current = 'add-opening';
                      onChange({ ...rows, openings: rows.openings.filter((o) => o.key !== row.key) });
                    }}
                  >
                    Remove <span className="sr-note">opening balance {i + 1}</span>
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <div>
          <Button id="add-opening" variant="secondary" onClick={addOpening} disabled={rows.openings.length >= 20}>
            Add a balance
          </Button>
        </div>
      </section>

      <section className="section stack" aria-labelledby="payments-title">
        <h2 id="payments-title">Payments</h2>
        <p>
          Tick the ones reported as stolen. Pay to Cash to take money out. Up to {MAX_PAYMENTS} payments between 20
          accounts.
        </p>
        <ul className="entries-list payments">
          {rows.payments.map((row, i) => (
            <li key={row.key} data-stolen={row.stolen ? 'true' : undefined}>
              <div className="entry" role="group" aria-label={`Payment ${i + 1}`}>
                <TextInput
                  id={paymentField(row.key, 'from')}
                  label="From"
                  list={accounts}
                  maxLength={MAX_NAME}
                  autoComplete="off"
                  value={row.from}
                  error={error(paymentField(row.key, 'from'))}
                  onChange={(e) => payment(row.key, { from: e.target.value })}
                />
                <TextInput
                  id={paymentField(row.key, 'to')}
                  label="To"
                  list={accounts}
                  maxLength={MAX_NAME}
                  autoComplete="off"
                  value={row.to}
                  error={error(paymentField(row.key, 'to'))}
                  onChange={(e) => payment(row.key, { to: e.target.value })}
                />
                <TextInput
                  id={paymentField(row.key, 'amount')}
                  label="Amount (₹)"
                  inputMode="decimal"
                  autoComplete="off"
                  value={row.amount}
                  error={error(paymentField(row.key, 'amount'))}
                  onChange={(e) => payment(row.key, { amount: e.target.value })}
                />
                <TextInput
                  id={paymentField(row.key, 'time')}
                  label="Time"
                  type="time"
                  value={row.time}
                  error={error(paymentField(row.key, 'time'))}
                  onChange={(e) => payment(row.key, { time: e.target.value })}
                />
                <div className="entry-end">
                  <label className="check">
                    <input type="checkbox" checked={row.stolen} onChange={(e) => payment(row.key, { stolen: e.target.checked })} />
                    Stolen
                  </label>
                </div>
                <div className="entry-end">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      focus.current = 'add-payment';
                      onChange({ ...rows, payments: rows.payments.filter((p) => p.key !== row.key) });
                    }}
                  >
                    Remove <span className="sr-note">payment {i + 1}</span>
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <div className="row">
          <Button id="add-payment" variant="secondary" onClick={addPayment} disabled={rows.payments.length >= MAX_PAYMENTS}>
            Add a payment
          </Button>
          {rows.payments.length >= MAX_PAYMENTS && <span className="quiet">That is the most this page takes.</span>}
        </div>
      </section>
    </>
  );
}
