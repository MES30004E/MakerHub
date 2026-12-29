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
