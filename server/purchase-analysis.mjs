import { z } from 'zod';
import { HttpError } from './domain.mjs';
import { decimal, decimalString, roundedDivision, scale, scaled } from './money.mjs';

const optionalText = z.string().trim().max(240).default('');
const count = z.int().min(1).max(1_000_000).nullable().default(null);
const amount = z.union([decimal,z.literal('')]).default('');
export const proposalSchema = z.strictObject({
  name:z.string().trim().max(160).default(''),variant:optionalText,specifications:optionalText,translation:optionalText,
  voltage:optionalText,current:optionalText,dimensions:optionalText,material:optionalText,
  connector:optionalText,capacity:optionalText,energy:optionalText,power:optionalText,impedance:optionalText,
  behaviour:optionalText,indicator:optionalText,orderReference:optionalText,
  size:count,packs:count,price:amount,currency:z.string().trim().toUpperCase().regex(/^(?:[A-Z]{3})?$/).default(''),
  priceBasis:z.enum(['checkout','pack','']).default(''),shipping:amount,discount:amount,sgdRate:amount,
});

function rating(source, expression) {
  const value = source.match(expression)?.[0];
  return value?.replace(/\s+/g,' ') ?? '';
}

export function extractPurchase(raw) {
  const lines = raw.normalize('NFKC').split(/\r?\n/).map(line => line.replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu,'').trim());
  const labelled = labels => {
    const pattern = new RegExp('^(?:' + labels + ')\\s*:\\s*(.+)$','iu');
    const values = [...new Set(lines.map(line => line.match(pattern)?.[1].trim()).filter(Boolean))];
    return values.length === 1 ? values[0].slice(0,240) : '';
  };
  const variant = labelled('Selected(?: option| variant)?|已选(?:规格)?|已选择|選定');
  const electrical = [variant,labelled('Specifications|技术参数|产品参数')].join(' ');
  const checkout = labelled('Checkout(?: total)?|Total paid|实付(?:金额)?|支付金额|合计');
  const packPrice = labelled('Pack price|Price per pack|每包价格|每包价');
  const priceText = checkout || packPrice;
  const currencyMatch = priceText.match(/(S\$|SGD|CNY|RMB|¥|USD)\s*(\d{1,7}(?:\.\d{1,6})?)(?![.\d])|\b(\d{1,7}(?:\.\d{1,6})?)\s*(元|SGD|CNY|RMB|USD)(?=\s|$|[，。])/iu);
  const symbols = { 'S$':'SGD',SGD:'SGD',CNY:'CNY',RMB:'CNY','¥':'CNY','元':'CNY',USD:'USD' };
  const quantity = source => {
    const digits = source.match(/^([1-9]\d{0,5})(?:\s|$|个|件|包|只)/u)?.[1];
    return digits ? Number(digits) : null;
  };
  const labelledAmount = labels => labelled(labels).match(/\d{1,7}(?:\.\d{1,6})?(?![.\d])/)?.[0] ?? '';
  const dcCurrent = labelled('DC current(?: rating)?|DC discharge(?: current)?|直流额定电流|持续放电电流|直流电流');
  const directCurrent = rating(dcCurrent,/\b\d+(?:\.\d+)?\s*m?A\b/iu);
  return proposalSchema.parse({
    name:labelled('Product(?: name)?|商品(?:名称)?|产品名称').slice(0,160),
    variant,specifications:labelled('Specifications|技术参数|产品参数'),
    voltage:rating(labelled('Rated voltage|Nominal voltage|额定电压|标称电压') || electrical, /\b\d+(?:\.\d+)?(?:\s*[-–~至]\s*\d+(?:\.\d+)?)?\s*V(?:DC|AC)?\b/iu),
    current:directCurrent ? directCurrent + ' DC' : rating(electrical,/\b\d+(?:\.\d+)?\s*m?A(?:\s*(?:DC|AC))?\b/iu),
    dimensions:rating(variant,/\b\d+(?:\.\d+)?(?:\s*[×x]\s*\d+(?:\.\d+)?)?\s*mm\b/iu),
    material:labelled('Material|材质'),connector:labelled('Connector|接口') || rating(variant,/\b(?:two pins|\d+\s*pins?)\b|\d+\s*针/iu),
    capacity:rating(electrical,/\b\d+(?:\.\d+)?\s*mAh\b/iu),
    energy:rating(electrical,/\b\d+(?:\.\d+)?\s*mWh\b/iu),
    power:rating(electrical,/\b\d+(?:\.\d+)?\s*W\b/iu),
    impedance:rating(electrical,/\b\d+(?:\.\d+)?\s*(?:Ω|ohms?\b)/iu),
    behaviour:/\b(momentary|self.resetting)\b|自复位|点动/iu.test(variant) ? 'Momentary' : '',
    indicator:/\bno (?:indicator|light)\b|无灯/iu.test(variant) ? 'No indicator' : '',
    orderReference:labelled('Listing ID|Order ID|商品编号|订单号'),
    size:quantity(labelled('Pack size|Units per pack|每包数量|包装数量')) ?? quantity(variant.match(/\d+\s*(?:个|只)\s*\/?\s*包/u)?.[0] ?? ''),
    packs:quantity(labelled('Quantity|Packs|购买数量|购买件数')),
    price:currencyMatch?.[2] ?? currencyMatch?.[3] ?? '',
    currency:symbols[(currencyMatch?.[1] ?? currencyMatch?.[4] ?? '').toUpperCase()] ?? '',
    priceBasis:currencyMatch ? checkout ? 'checkout' : 'pack' : '',
    discount:labelledAmount('Discount|Voucher|优惠|优惠券'),shipping:labelledAmount('Shipping|Delivery fee|运费'),
  });
}

export function purchaseQuote(p) {
  const units = p.size && p.packs ? p.size * p.packs : null;
  if (units > 1_000_000) throw new HttpError(400,'The total quantity exceeds one million items.');
  if (!units || !p.price || !p.currency || !p.priceBasis) return { units,original:null,estimatedSgd:null,unitSgd:null };
  const total = scaled(p.price) * BigInt(p.priceBasis === 'pack' ? p.packs : 1);
  const landed = p.priceBasis === 'checkout' ? total : total + (p.shipping ? scaled(p.shipping) : 0n) - (p.discount ? scaled(p.discount) : 0n);
  const rate = p.currency === 'SGD' ? scale : p.sgdRate ? scaled(p.sgdRate) : null;
  if (landed < 0n || rate === 0n) throw new HttpError(400,'Check the discount and exchange rate.');
  const converted = rate === null ? null : roundedDivision(landed * rate,scale);
  const max = 10_000_000n * scale;
  if (total > max || landed > max || converted > max) throw new HttpError(400,'The estimated total exceeds the purchase limit.');
  return { units,original:decimalString(landed),estimatedSgd:converted === null ? null : decimalString(converted),
    unitSgd:rate === null ? null : decimalString(roundedDivision(landed * rate,scale * BigInt(units))) };
}

const normalise = value => value.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const fields = ['voltage','current','dimensions','connector','material'];
const numberWithUnit = /^(\d+(?:\.\d+)?)(v|a|ma|mm)$/iu;

export function compatibilityFindings(proposal, spec, source = '') {
  const findings = [];
  const push = (level,field,reason,evidence = '') => findings.push({ level,field,reason,evidence });
  const product = [proposal.name,proposal.variant,source,...(spec ? [spec.name,spec.compatibility] : [])].join(' ');
  const battery = /\b(?:li[- ]?ion|lithium|lipo|18650|21700|battery)\b|锂|电芯|电池/iu.test(product);
  const master = /\b(?:kcd1|master switch|power switch)\b|电源开关/iu.test(product);
  if (battery || master) {
    if (!/\d\s*m?A\s*DC\b/iu.test(proposal.current)) push('Missing critical information','current',battery
      ? 'Obtain the continuous DC discharge rating from a verified datasheet.'
      : 'Obtain the switch’s verified DC current rating. Pin count and AC ratings do not establish DC capability.',proposal.current);
    if (battery && !proposal.voltage) push('Missing critical information','voltage','Obtain the nominal voltage from a verified datasheet.');
    push('Requires manual verification','electrical safety','Confirm ratings, conditions and compatibility against the exact selected component.',proposal.variant);
  }
  const required = fields.filter(field => spec?.[field]);
  for (const field of required) {
    const expected = spec[field], actual = proposal[field];
    if (!actual) push('Missing critical information',field,'The requirement states ' + expected + '. The selected product evidence leaves it blank.');
    else if (normalise(expected) === normalise(actual)) push('Matches known requirements',field,'Matches the recorded requirement ' + expected + '.',actual);
    else {
      const left = normalise(expected).match(numberWithUnit), right = normalise(actual).match(numberWithUnit);
      if (field === 'dimensions' && left && right && left[2] === right[2] && Number(left[1]) !== Number(right[1])) {
        push('Incompatible',field,'The selected size differs from the recorded requirement ' + expected + '.',actual);
      } else push('Possible alternative',field,'Compare this with the recorded requirement ' + expected + '.',actual);
    }
  }
  if (spec?.compatibility) push('Requires manual verification','project criteria','Check the project’s compatibility notes against the selected part.',spec.compatibility);
  if (!findings.length) push('Requires manual verification','selection','Confirm the exact variant and any relevant specifications before adding this purchase.',proposal.variant);
  return findings;
}
