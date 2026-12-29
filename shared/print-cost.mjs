export function costPrint(input) {
  const { copies, grams, minutes, ratePerKg, watts, electricityRate, consumables, handling, wastePercent, source } = input;
  const filament = copies * grams * ratePerKg / 1000;
  const electricity = copies * minutes / 60 * watts / 1000 * electricityRate;
  const waste = (filament + consumables) * wastePercent / 100;
  const rounded = (value, scale) => Math.round((value + Number.EPSILON) * scale) / scale;
  return {
    filament: rounded(filament, 10000), electricity: rounded(electricity, 10000),
    consumables, waste: rounded(waste, 10000), handling,
    total: rounded(filament + electricity + consumables + waste + handling, 100), source,
  };
}
