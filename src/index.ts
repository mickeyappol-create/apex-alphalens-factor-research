export type ForwardReturns = Record<string, number | null>;

export interface FactorRecord {
  date: string;
  asset: string;
  factor: number;
  factor_quantile: number;
  group?: string;
  forward_returns: ForwardReturns;
}

export interface RowValues {
  index: Record<string, string | number>;
  values: Record<string, number | null>;
}

export interface SeriesRow {
  index: Record<string, string | number>;
  value: number | null;
}

export interface MeanReturnByQuantileResult {
  mean: RowValues[];
  std_error: RowValues[];
}

export interface FactorWeightsOptions {
  demeaned?: boolean;
  group_adjust?: boolean;
  equal_weight?: boolean;
}

export interface FactorReturnsOptions extends FactorWeightsOptions {
  by_asset?: boolean;
}

export interface MeanReturnByQuantileOptions {
  by_date?: boolean;
  by_group?: boolean;
  demeaned?: boolean;
  group_adjust?: boolean;
}

export interface InformationCoefficientOptions {
  group_adjust?: boolean;
  by_group?: boolean;
}

const ROUND_SCALE = 1e12;

function normalizeNumber(value: number | null | undefined): number | null {
  if (!isFiniteNumber(value)) return null;
  const rounded = Math.round(value * ROUND_SCALE) / ROUND_SCALE;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function compareIndex(a: Record<string, string | number>, b: Record<string, string | number>): number {
  const priority = ["factor_quantile", "date", "group", "asset", "index"];
  const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).sort((ka, kb) => {
    const ia = priority.indexOf(ka);
    const ib = priority.indexOf(kb);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    return ka.localeCompare(kb);
  });
  for (const key of keys) {
    const av = String(a[key] ?? "");
    const bv = String(b[key] ?? "");
    if (av < bv) return -1;
    if (av > bv) return 1;
  }
  return 0;
}

function sortSeriesRows(rows: SeriesRow[]): SeriesRow[] {
  return rows.sort((a, b) => compareIndex(a.index, b.index));
}

function sortValueRows(rows: RowValues[]): RowValues[] {
  return rows.sort((a, b) => compareIndex(a.index, b.index));
}

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values)).sort();
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function dailyDateRange(dates: string[]): string[] {
  const unique = uniqueSorted(dates);
  if (unique.length === 0) return [];
  const out: string[] = [];
  for (let date = unique[0]; date <= unique[unique.length - 1]; date = addDays(date, 1)) {
    out.push(date);
  }
  return out;
}

function periods(records: FactorRecord[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const record of records) {
    for (const key of Object.keys(record.forward_returns)) {
      if (!seen.has(key)) {
        seen.add(key);
        out.push(key);
      }
    }
  }
  return out;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function mean(values: number[]): number {
  return values.reduce((acc, value) => acc + value, 0) / values.length;
}

function sampleStd(values: number[]): number {
  if (values.length < 2) return Number.NaN;
  const avg = mean(values);
  const ss = values.reduce((acc, value) => acc + (value - avg) ** 2, 0);
  return Math.sqrt(ss / (values.length - 1));
}

function groupBy<T>(items: T[], keyFn: (item: T) => string): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const item of items) {
    const key = keyFn(item);
    const bucket = grouped.get(key);
    if (bucket) bucket.push(item);
    else grouped.set(key, [item]);
  }
  return grouped;
}

function groupKey(record: FactorRecord, keys: Array<"date" | "group" | "factor_quantile" | "asset">): string {
  return keys.map((key) => `${key}:${String(record[key] ?? "")}`).join("|");
}

function toWeights(values: number[], demeaned: boolean, equalWeight: boolean): Array<number | null> {
  let adjusted = [...values];
  if (equalWeight) {
    if (demeaned) {
      const med = median(adjusted);
      adjusted = adjusted.map((value) => value - med);
    }
    const negative = adjusted.map((value) => value < 0);
    const positive = adjusted.map((value) => value > 0);
    const negCount = negative.filter(Boolean).length;
    const posCount = positive.filter(Boolean).length;
    adjusted = adjusted.map((value, index) => {
      if (negative[index]) return demeaned && negCount > 0 ? -1 / negCount : -1;
      if (positive[index]) return demeaned && posCount > 0 ? 1 / posCount : 1;
      return 0;
    });
  } else if (demeaned) {
    const avg = mean(adjusted);
    adjusted = adjusted.map((value) => value - avg);
  }
  const absSum = adjusted.reduce((acc, value) => acc + Math.abs(value), 0);
  if (absSum === 0) return adjusted.map(() => null);
  return adjusted.map((value) => value / absSum);
}

function indexFor(record: FactorRecord, keys: Array<"date" | "asset" | "group" | "factor_quantile">): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

function cloneRecords(records: FactorRecord[]): FactorRecord[] {
  return records.map((record) => ({
    ...record,
    forward_returns: { ...record.forward_returns }
  }));
}

function demeanForwardReturns(records: FactorRecord[], keys: Array<"date" | "group">): FactorRecord[] {
  const copy = cloneRecords(records);
  const per = periods(copy);
  const groups = groupBy(copy, (record) => groupKey(record, keys));
  for (const bucket of groups.values()) {
    for (const period of per) {
      const values = bucket.map((record) => record.forward_returns[period]).filter(isFiniteNumber);
      if (values.length === 0) continue;
      const avg = mean(values);
      for (const record of bucket) {
        const value = record.forward_returns[period];
        record.forward_returns[period] = isFiniteNumber(value) ? value - avg : null;
      }
    }
  }
  return copy;
}

export function factorWeights(records: FactorRecord[], options: FactorWeightsOptions = {}): SeriesRow[] {
  const demeaned = options.demeaned ?? true;
  const groupAdjust = options.group_adjust ?? false;
  const equalWeight = options.equal_weight ?? false;
  const rows = [...records].sort((a, b) => a.date.localeCompare(b.date) || a.asset.localeCompare(b.asset));
  const firstPass = new Map<string, number | null>();
  const firstGroups = groupBy(rows, (record) => (groupAdjust ? groupKey(record, ["date", "group"]) : groupKey(record, ["date"])));

  for (const bucket of firstGroups.values()) {
    const weights = toWeights(bucket.map((record) => record.factor), demeaned, equalWeight);
    bucket.forEach((record, index) => firstPass.set(`${record.date}|${record.asset}`, weights[index]));
  }

  if (!groupAdjust) {
    return sortSeriesRows(rows.map((record) => ({
      index: indexFor(record, ["date", "asset"]),
      value: normalizeNumber(firstPass.get(`${record.date}|${record.asset}`) ?? Number.NaN)
    })));
  }

  const adjustedRows = rows.map((record) => ({
    record,
    value: firstPass.get(`${record.date}|${record.asset}`)
  }));
  const dateGroups = groupBy(adjustedRows, ({ record }) => record.date);
  const secondPass = new Map<string, number | null>();
  for (const bucket of dateGroups.values()) {
    const raw = bucket.map(({ value }) => (isFiniteNumber(value) ? value : 0));
    const weights = toWeights(raw, false, false);
    bucket.forEach(({ record }, index) => secondPass.set(`${record.date}|${record.asset}`, weights[index]));
  }
  return sortSeriesRows(rows.map((record) => ({
    index: indexFor(record, ["date", "asset"]),
    value: normalizeNumber(secondPass.get(`${record.date}|${record.asset}`) ?? Number.NaN)
  })));
}

export function factorReturns(records: FactorRecord[], options: FactorReturnsOptions = {}): RowValues[] {
  const byAsset = options.by_asset ?? false;
  const per = periods(records);
  const weights = new Map(factorWeights(records, options).map((row) => [`${row.index.date}|${row.index.asset}`, row.value]));

  if (byAsset) {
    return sortValueRows(records.map((record) => {
      const weight = weights.get(`${record.date}|${record.asset}`);
      const values: Record<string, number | null> = {};
      for (const period of per) {
        const ret = record.forward_returns[period];
        values[period] = isFiniteNumber(weight) && isFiniteNumber(ret) ? normalizeNumber(weight * ret) : null;
      }
      return { index: indexFor(record, ["date", "asset"]), values };
    }));
  }

  const out: RowValues[] = [];
  for (const date of dailyDateRange(records.map((record) => record.date))) {
    const bucket = records.filter((record) => record.date === date);
    const values: Record<string, number | null> = {};
    for (const period of per) {
      let total = 0;
      let count = 0;
      for (const record of bucket) {
        const weight = weights.get(`${record.date}|${record.asset}`);
        const ret = record.forward_returns[period];
        if (isFiniteNumber(weight) && isFiniteNumber(ret)) {
          total += weight * ret;
          count += 1;
        }
      }
      values[period] = count > 0 ? normalizeNumber(total) : null;
    }
    out.push({ index: { date }, values });
  }
  return sortValueRows(out);
}

interface StatRow {
  index: Record<string, string | number>;
  values: Record<string, number[]>;
}

function aggregateRows(rows: StatRow[], indexKeys: string[], per: string[]): { meanRows: RowValues[]; stderrRows: RowValues[] } {
  const meanRows: RowValues[] = [];
  const stderrRows: RowValues[] = [];
  for (const row of rows) {
    const meanValues: Record<string, number | null> = {};
    const stderrValues: Record<string, number | null> = {};
    for (const period of per) {
      const values = row.values[period].filter(isFiniteNumber);
      meanValues[period] = values.length > 0 ? normalizeNumber(mean(values)) : null;
      const stderr = sampleStd(values) / Math.sqrt(values.length);
      stderrValues[period] = normalizeNumber(stderr);
    }
    const index: Record<string, string | number> = {};
    for (const key of indexKeys) index[key] = row.index[key];
    meanRows.push({ index, values: meanValues });
    stderrRows.push({ index, values: stderrValues });
  }
  return { meanRows: sortValueRows(meanRows), stderrRows: sortValueRows(stderrRows) };
}

export function meanReturnByQuantile(records: FactorRecord[], options: MeanReturnByQuantileOptions = {}): MeanReturnByQuantileResult {
  const byDate = options.by_date ?? false;
  const byGroup = options.by_group ?? false;
  const demeaned = options.demeaned ?? true;
  const groupAdjust = options.group_adjust ?? false;
  const per = periods(records);
  let data = cloneRecords(records);
  if (groupAdjust) data = demeanForwardReturns(data, ["date", "group"]);
  else if (demeaned) data = demeanForwardReturns(data, ["date"]);

  const dateRows: StatRow[] = [];
  const dateGroups = groupBy(data, (record) => {
    const parts = [`factor_quantile:${record.factor_quantile}`, `date:${record.date}`];
    if (byGroup) parts.push(`group:${record.group ?? ""}`);
    return parts.join("|");
  });
  for (const bucket of dateGroups.values()) {
    const first = bucket[0];
    const values: Record<string, number[]> = {};
    for (const period of per) values[period] = bucket.map((record) => record.forward_returns[period]).filter(isFiniteNumber);
    const index: Record<string, string | number> = { factor_quantile: first.factor_quantile, date: first.date };
    if (byGroup && first.group !== undefined) index.group = first.group;
    dateRows.push({ index, values });
  }
  const dateStats = aggregateRows(dateRows, byGroup ? ["factor_quantile", "date", "group"] : ["factor_quantile", "date"], per);
  if (byDate) return { mean: dateStats.meanRows, std_error: dateStats.stderrRows };

  const compactGroups = groupBy(dateStats.meanRows, (row) => {
    const parts = [`factor_quantile:${row.index.factor_quantile}`];
    if (byGroup) parts.push(`group:${row.index.group ?? ""}`);
    return parts.join("|");
  });
  const compactRows: StatRow[] = [];
  for (const bucket of compactGroups.values()) {
    const first = bucket[0];
    const values: Record<string, number[]> = {};
    for (const period of per) values[period] = bucket.map((row) => row.values[period]).filter(isFiniteNumber);
    const index: Record<string, string | number> = { factor_quantile: first.index.factor_quantile };
    if (byGroup && first.index.group !== undefined) index.group = first.index.group;
    compactRows.push({ index, values });
  }
  const compactStats = aggregateRows(compactRows, byGroup ? ["factor_quantile", "group"] : ["factor_quantile"], per);
  return { mean: compactStats.meanRows, std_error: compactStats.stderrRows };
}

function ranks(values: number[]): number[] {
  const sorted = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value || a.index - b.index);
  const out = new Array<number>(values.length);
  let i = 0;
  while (i < sorted.length) {
    let j = i + 1;
    while (j < sorted.length && sorted[j].value === sorted[i].value) j += 1;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k += 1) out[sorted[k].index] = avgRank;
    i = j;
  }
  return out;
}

function pearson(x: number[], y: number[]): number | null {
  if (x.length !== y.length || x.length < 2) return null;
  const mx = mean(x);
  const my = mean(y);
  let ssx = 0;
  let ssy = 0;
  let cov = 0;
  for (let i = 0; i < x.length; i += 1) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    ssx += dx * dx;
    ssy += dy * dy;
    cov += dx * dy;
  }
  if (ssx === 0 || ssy === 0) return null;
  return cov / Math.sqrt(ssx * ssy);
}

function spearman(x: number[], y: number[]): number | null {
  return pearson(ranks(x), ranks(y));
}

export function factorInformationCoefficient(records: FactorRecord[], options: InformationCoefficientOptions = {}): RowValues[] {
  const groupAdjust = options.group_adjust ?? false;
  const byGroup = options.by_group ?? false;
  const per = periods(records);
  const data = groupAdjust ? demeanForwardReturns(records, ["date", "group"]) : cloneRecords(records);
  const groups = groupBy(data, (record) => {
    const parts = [`date:${record.date}`];
    if (byGroup) parts.push(`group:${record.group ?? ""}`);
    return parts.join("|");
  });
  const rows: RowValues[] = [];
  for (const bucket of groups.values()) {
    const first = bucket[0];
    const values: Record<string, number | null> = {};
    for (const period of per) {
      const returns: number[] = [];
      const factors: number[] = [];
      for (const record of bucket) {
        const ret = record.forward_returns[period];
        if (isFiniteNumber(ret)) {
          returns.push(ret);
          factors.push(record.factor);
        }
      }
      values[period] = normalizeNumber(spearman(returns, factors));
    }
    const index: Record<string, string | number> = { date: first.date };
    if (byGroup && first.group !== undefined) index.group = first.group;
    rows.push({ index, values });
  }
  if (!byGroup) {
    const seen = new Set(rows.map((row) => String(row.index.date)));
    for (const date of dailyDateRange(records.map((record) => record.date))) {
      if (!seen.has(date)) {
        rows.push({ index: { date }, values: Object.fromEntries(per.map((period) => [period, null])) });
      }
    }
  }
  return sortValueRows(rows);
}

export function quantileTurnover(records: FactorRecord[], quantile: number, period = 1): SeriesRow[] {
  const originalDates = uniqueSorted(records.map((record) => record.date));
  const dates = dailyDateRange(originalDates);
  const originalDateSet = new Set(originalDates);
  const sets = new Map<string, Set<string>>();
  for (const date of originalDates) {
    sets.set(date, new Set(records.filter((record) => record.date === date && record.factor_quantile === quantile).map((record) => record.asset)));
  }
  const rows: SeriesRow[] = [];
  for (let i = 0; i < dates.length; i += 1) {
    const current = sets.get(dates[i]);
    const previous = i >= period ? sets.get(dates[i - period]) : undefined;
    if (!originalDateSet.has(dates[i]) || !current || !previous) {
      rows.push({ index: { date: dates[i] }, value: null });
      continue;
    }
    let newCount = 0;
    for (const asset of current) {
      if (!previous.has(asset)) newCount += 1;
    }
    rows.push({
      index: { date: dates[i] },
      value: normalizeNumber(current.size === 0 ? Number.NaN : newCount / current.size)
    });
  }
  return sortSeriesRows(rows);
}

export function factorRankAutocorrelation(records: FactorRecord[], period = 1): SeriesRow[] {
  const originalDates = uniqueSorted(records.map((record) => record.date));
  const dates = dailyDateRange(originalDates);
  const byDate = new Map<string, Map<string, number>>();
  for (const date of originalDates) {
    const bucket = records.filter((record) => record.date === date).sort((a, b) => a.asset.localeCompare(b.asset));
    const ranked = ranks(bucket.map((record) => record.factor));
    byDate.set(date, new Map(bucket.map((record, index) => [record.asset, ranked[index]])));
  }
  const rows: SeriesRow[] = [];
  for (let i = 0; i < dates.length; i += 1) {
    const current = byDate.get(dates[i]);
    const previous = i >= period ? byDate.get(dates[i - period]) : undefined;
    if (!current || !previous) {
      rows.push({ index: { date: dates[i] }, value: null });
      continue;
    }
    const x: number[] = [];
    const y: number[] = [];
    for (const [asset, value] of current.entries()) {
      const prev = previous.get(asset);
      if (isFiniteNumber(prev)) {
        x.push(value);
        y.push(prev);
      }
    }
    rows.push({ index: { date: dates[i] }, value: normalizeNumber(pearson(x, y)) });
  }
  return sortSeriesRows(rows);
}
