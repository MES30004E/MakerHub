import { z } from 'zod';

export const decimal = z.string().trim().regex(/^\d{1,7}(\.\d{1,6})?$/, 'Enter a decimal with up to six fractional digits.');
export const scale = 1_000_000n;
export const scaled = (text) => {
  const [whole,fraction = ''] = text.split('.');
  return BigInt(whole) * scale + BigInt(fraction.padEnd(6,'0'));
};
export const roundedDivision = (value,denominator) => (value + denominator / 2n) / denominator;
export const decimalString = value => {
  const whole = value / scale;
  const remainder = String(value % scale).padStart(6,'0').replace(/0+$/,'');
  return remainder ? whole + '.' + remainder : String(whole);
};

/** An SGD amount or rate with whole cents. */
export const hundredths = max => z.number().min(0).max(max)
  .refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,'Use up to two decimal places.');

export const toCents = amount => BigInt(Math.round(amount * 100));
export const fromCents = cents => Number(cents) / 100;

// Divides an SGD amount by quantity in whole cents. Rounding the running total
// keeps the parts adding up to the rounded amount.
export function divideCost(amount,quantities) {
  const cents = toCents(amount);
  const units = quantities.reduce((sum,quantity) => sum + BigInt(quantity),0n);
  let count = 0n,previous = 0n;
  return quantities.map(quantity => {
    count += BigInt(quantity);
    const running = roundedDivision(cents * count,units);
    const part = running - previous;
    previous = running;
    return fromCents(part);
  });
}
