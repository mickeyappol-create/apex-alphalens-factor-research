import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  factorInformationCoefficient,
  factorRankAutocorrelation,
  factorReturns,
  factorWeights,
  meanReturnByQuantile,
  quantileTurnover
} from "../src/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const vectorPath = join(__dirname, "..", "..", "vectors", "alphalens_vectors.json");
const vectors = JSON.parse(readFileSync(vectorPath, "utf8"));

function assertDeepAlmostEqual(actual: unknown, expected: unknown, path = "$"): void {
  if (typeof actual === "number" && typeof expected === "number") {
    const diff = Math.abs(actual - expected);
    if (diff > 1e-10) throw new Error(`${path}: ${actual} != ${expected}`);
    return;
  }
  if (actual === null || expected === null || typeof actual !== "object" || typeof expected !== "object") {
    if (actual !== expected) throw new Error(`${path}: ${String(actual)} != ${String(expected)}`);
    return;
  }
  if (Array.isArray(actual) || Array.isArray(expected)) {
    if (!Array.isArray(actual) || !Array.isArray(expected)) throw new Error(`${path}: array mismatch`);
    if (actual.length !== expected.length) throw new Error(`${path}: length ${actual.length} != ${expected.length}`);
    actual.forEach((value, index) => assertDeepAlmostEqual(value, expected[index], `${path}[${index}]`));
    return;
  }
  const actualKeys = Object.keys(actual as Record<string, unknown>).sort();
  const expectedKeys = Object.keys(expected as Record<string, unknown>).sort();
  if (actualKeys.join("|") !== expectedKeys.join("|")) throw new Error(`${path}: keys ${actualKeys} != ${expectedKeys}`);
  for (const key of expectedKeys) {
    assertDeepAlmostEqual((actual as Record<string, unknown>)[key], (expected as Record<string, unknown>)[key], `${path}.${key}`);
  }
}

const runners: Record<string, (input: any) => unknown> = {
  factor_weights: (input) => factorWeights(input.records, input.options),
  factor_returns: (input) => factorReturns(input.records, input.options),
  mean_return_by_quantile: (input) => meanReturnByQuantile(input.records, input.options),
  factor_information_coefficient: (input) => factorInformationCoefficient(input.records, input.options),
  quantile_turnover: (input) => quantileTurnover(input.records, input.quantile, input.period),
  factor_rank_autocorrelation: (input) => factorRankAutocorrelation(input.records, input.period)
};

let checked = 0;
for (const vector of vectors.vectors) {
  const runner = runners[vector.function];
  if (!runner) throw new Error(`No runner for ${vector.function}`);
  const actual = runner(vector.input);
  assertDeepAlmostEqual(actual, vector.expected, vector.id);
  checked += 1;
}

console.log(`verified ${checked}/${vectors.vectors.length} vectors against TS implementation`);
