// The request to the bank (APP A4 step 4). Anything left blank is left out entirely.
import { formatPaise } from '../lib/money.ts';

export interface Credit {
  amount: number;
  date: string;
  reference: string;
}

export interface LetterFields {
  last4: string;
  complaint: string;
  credits: Credit[];
  balance: number;
  hold: number;
  release: number;
}

export function buildLetter(f: LetterFields): string {
  const last4 = f.last4.trim();
  const complaint = f.complaint.trim();
  const account = last4 ? `account ending ${last4}` : 'account';
  const ref = (c: Credit) => (c.reference.trim() ? `, reference ${c.reference.trim()}` : '');
  const credits =
    f.credits.length === 1
      ? `The disputed credit is ${formatPaise(f.credits[0].amount)}, received on ${f.credits[0].date}${ref(f.credits[0])}.`
      : `The disputed credits are:\n${f.credits
          .map((c) => `- ${formatPaise(c.amount)}, received on ${c.date}${ref(c)}`)
          .join('\n')}`;

  return [
    `Subject: Request to limit the hold on ${last4 ? account : 'my account'} to the disputed amount`,
    '',
    'To the Branch Manager,',
    '',
    `A hold has been placed on my ${account}.${complaint ? ` Complaint number: ${complaint}.` : ''}`,
    credits,
    '',
    `My balance is ${formatPaise(f.balance)}. I request that the hold be limited to ${formatPaise(f.hold)}, and that the`,
    `remaining ${formatPaise(f.release)} be released.`,
    '',
    'I have attached a calculation from my statement showing the disputed credit, the',
    'payments made after it, and my balance. I can also provide invoices or other records',
    'for this credit.',
    '',
    'Please register this as a grievance on the NCRP-CFCFRMS grievance module and share',
    'the reference number with me.',
    '',
    'Name:',
    'Date:',
    'Signature:',
  ].join('\n');
}
