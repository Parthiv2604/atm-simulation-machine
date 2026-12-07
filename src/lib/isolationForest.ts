import { FraudFeatures, FraudModelMetrics, RocPoint, SyntheticTransaction } from '../types/atm';

interface IsoNode {
  splitFeature?: keyof FraudFeatures;
  splitValue?: number;
  left?: IsoNode;
  right?: IsoNode;
  size: number;
}

export interface IsolationForestModel {
  trees: IsoNode[];
  sampleSize: number;
  threshold: number;
  contamination: number;
}

const FEATURE_KEYS: (keyof FraudFeatures)[] = [
  'amount',
  'hour',
  'distKm',
  'minsSinceLast',
  'dailyWithdrawals',
];

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleExp(rand: () => number, mean: number): number {
  const u = Math.max(1e-7, rand());
  return -mean * Math.log(u);
}

function sampleNormal(rand: () => number, mean: number, std: number): number {
  const u1 = Math.max(1e-7, rand());
  const u2 = rand();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return mean + z * std;
}

export function generateSyntheticDataset(
  count = 600,
  contamination = 0.05,
  seed = 42
): Omit<SyntheticTransaction, 'anomalyScore' | 'predictedFraud'>[] {
  const rand = mulberry32(seed);
  const rows: Omit<SyntheticTransaction, 'anomalyScore' | 'predictedFraud'>[] = [];
  const fraudCount = Math.max(1, Math.round(count * contamination));

  for (let i = 0; i < count; i++) {
    const isFraud = i < fraudCount;
    if (!isFraud) {
      const amount = Math.min(800, Math.max(20, Math.round(sampleExp(rand, 140) / 10) * 10));
      const hour = Math.min(23, Math.max(0, Math.round(sampleNormal(rand, 14, 4.2))));
      const distKm = Number(Math.min(28, sampleExp(rand, 3.2)).toFixed(1));
      const minsSinceLast = Math.round(Math.max(15, sampleExp(rand, 360)));
      const dailyWithdrawals = Math.min(4, Math.max(1, Math.floor(rand() * 2.3) + 1));
      rows.push({
        id: i + 1,
        amount,
        hour,
        distKm,
        minsSinceLast,
        dailyWithdrawals,
        isActualFraud: false,
      });
    } else {
      const mode = rand();
      const amount =
        mode < 0.65
          ? Math.min(2500, Math.max(550, Math.round((700 + rand() * 1400) / 10) * 10))
          : Math.min(1800, Math.max(300, Math.round((400 + rand() * 800) / 10) * 10));
      const hour = rand() < 0.75 ? Math.floor(rand() * 5) : 22 + Math.floor(rand() * 2);
      const distKm = Number((22 + sampleExp(rand, 48)).toFixed(1));
      const minsSinceLast = Math.round(1 + rand() * 14);
      const dailyWithdrawals = 4 + Math.floor(rand() * 5);
      rows.push({
        id: i + 1,
        amount,
        hour,
        distKm,
        minsSinceLast,
        dailyWithdrawals,
        isActualFraud: true,
      });
    }
  }

  // Shuffle deterministically
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  return rows.map((r, idx) => ({ ...r, id: idx + 1 }));
}

function cFactor(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  const H = Math.log(n - 1) + 0.5772156649;
  return 2 * H - (2 * (n - 1)) / n;
}

function buildIsoTree(
  samples: FraudFeatures[],
  depth: number,
  maxDepth: number,
  rand: () => number
): IsoNode {
  if (depth >= maxDepth || samples.length <= 1) {
    return { size: samples.length };
  }

  const feature = FEATURE_KEYS[Math.floor(rand() * FEATURE_KEYS.length)];
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (const s of samples) {
    const v = s[feature];
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }

  if (minVal === maxVal) {
    return { size: samples.length };
  }

  const splitValue = minVal + rand() * (maxVal - minVal);
  const left: FraudFeatures[] = [];
  const right: FraudFeatures[] = [];
  for (const s of samples) {
    if (s[feature] < splitValue) {
      left.push(s);
    } else {
      right.push(s);
    }
  }

  return {
    splitFeature: feature,
    splitValue,
    size: samples.length,
    left: buildIsoTree(left, depth + 1, maxDepth, rand),
    right: buildIsoTree(right, depth + 1, maxDepth, rand),
  };
}

function pathLength(x: FraudFeatures, node: IsoNode, currentDepth: number): number {
  if (!node.left || !node.right || !node.splitFeature || node.splitValue === undefined) {
    return currentDepth + cFactor(node.size);
  }
  if (x[node.splitFeature] < node.splitValue) {
    return pathLength(x, node.left, currentDepth + 1);
  }
  return pathLength(x, node.right, currentDepth + 1);
}

export function scoreWithForest(model: IsolationForestModel, x: FraudFeatures): number {
  let totalDepth = 0;
  for (const tree of model.trees) {
    totalDepth += pathLength(x, tree, 0);
  }
  const avgDepth = totalDepth / model.trees.length;
  const c = cFactor(model.sampleSize);
  if (c === 0) return 0.5;
  return Number(Math.pow(2, -avgDepth / c).toFixed(4));
}

export function trainAndEvaluateIsolationForest(
  rawRows: Omit<SyntheticTransaction, 'anomalyScore' | 'predictedFraud'>[],
  contamination = 0.05,
  numTrees = 48,
  sampleSize = 128,
  seed = 101
): {
  model: IsolationForestModel;
  scored: SyntheticTransaction[];
  metrics: FraudModelMetrics;
} {
  const rand = mulberry32(seed);
  const maxDepth = Math.ceil(Math.log2(sampleSize));
  const trees: IsoNode[] = [];

  for (let t = 0; t < numTrees; t++) {
    const subsample: FraudFeatures[] = [];
    for (let i = 0; i < Math.min(sampleSize, rawRows.length); i++) {
      const idx = Math.floor(rand() * rawRows.length);
      subsample.push(rawRows[idx]);
    }
    trees.push(buildIsoTree(subsample, 0, maxDepth, rand));
  }

  const tempModel: IsolationForestModel = {
    trees,
    sampleSize: Math.min(sampleSize, rawRows.length),
    threshold: 0.6,
    contamination,
  };

  const scores = rawRows.map((row) => scoreWithForest(tempModel, row));
  const sortedScores = [...scores].sort((a, b) => b - a);
  const cutoffIdx = Math.max(0, Math.min(sortedScores.length - 1, Math.floor(rawRows.length * contamination) - 1));
  const threshold = Number(sortedScores[cutoffIdx].toFixed(4));

  const model: IsolationForestModel = { ...tempModel, threshold };

  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;

  const scored: SyntheticTransaction[] = rawRows.map((row, idx) => {
    const anomalyScore = scores[idx];
    const predictedFraud = anomalyScore >= threshold;
    if (predictedFraud && row.isActualFraud) tp++;
    else if (predictedFraud && !row.isActualFraud) fp++;
    else if (!predictedFraud && row.isActualFraud) fn++;
    else tn++;

    return {
      ...row,
      anomalyScore,
      predictedFraud,
    };
  });

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  // Compute ROC Curve & Trapezoidal AUC
  const totalPos = tp + fn;
  const totalNeg = fp + tn;
  const rocCurve: RocPoint[] = [{ fpr: 0, tpr: 0, threshold: 1 }];

  const thresholds = Array.from({ length: 24 }, (_, i) => Number((0.95 - i * 0.03).toFixed(3)));
  for (const th of thresholds) {
    let curTp = 0;
    let curFp = 0;
    for (const row of scored) {
      if (row.anomalyScore >= th) {
        if (row.isActualFraud) curTp++;
        else curFp++;
      }
    }
    rocCurve.push({
      fpr: totalNeg > 0 ? Number((curFp / totalNeg).toFixed(4)) : 0,
      tpr: totalPos > 0 ? Number((curTp / totalPos).toFixed(4)) : 0,
      threshold: th,
    });
  }
  rocCurve.push({ fpr: 1, tpr: 1, threshold: 0 });
  rocCurve.sort((a, b) => a.fpr - b.fpr || a.tpr - b.tpr);

  let rocAuc = 0;
  for (let i = 1; i < rocCurve.length; i++) {
    const dx = rocCurve[i].fpr - rocCurve[i - 1].fpr;
    const avgY = (rocCurve[i].tpr + rocCurve[i - 1].tpr) / 2;
    rocAuc += dx * avgY;
  }

  return {
    model,
    scored,
    metrics: {
      precision: Number(precision.toFixed(3)),
      recall: Number(recall.toFixed(3)),
      f1: Number(f1.toFixed(3)),
      rocAuc: Number(rocAuc.toFixed(3)),
      tp,
      fp,
      tn,
      fn,
      threshold,
      rocCurve,
    },
  };
}
