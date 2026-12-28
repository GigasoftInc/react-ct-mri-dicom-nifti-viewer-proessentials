const short = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

/** 250, or 9.6M for the large values that some scans have. Small ranges get decimals. */
export function valueText(value: number, span: number) {
  if (span >= 1e5) return short.format(value);
  return span < 20 ? value.toPrecision(3) : Math.round(value).toString();
}
