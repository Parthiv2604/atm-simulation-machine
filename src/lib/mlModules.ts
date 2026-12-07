import { DemandPoint, ForecastSummary, QLearningResult, QueueSimResult } from '../types/atm';

function seededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates 42 days of historical ATM cash withdrawals and produces a
 * Holt-Winters seasonal forecast for the next `horizonDays` days.
 */
export function runCashDemandForecast(
  horizonDays = 14,
  weekendBoost = 1.32,
  paydayBoost = 1.45,
  refillThreshold = 14500
): ForecastSummary {
  const rand = seededRand(2026);
  const historyDays = 35;
  const seasonLen = 7;
  const baseDemand = 8200;

  const actuals: number[] = [];
  for (let d = 0; d < historyDays; d++) {
    const dow = d % 7; // 5, 6 are weekend
    const isWeekend = dow === 5 || dow === 6;
    const isPayday = d % 15 === 0 || d % 15 === 1;
    const trend = d * 42;
    const seasonal = isWeekend ? weekendBoost : dow === 4 ? 1.15 : 0.92;
    const payday = isPayday ? paydayBoost : 1.0;
    const noise = 0.92 + rand() * 0.16;
    actuals.push(Math.round((baseDemand + trend) * seasonal * payday * noise));
  }

  // Fit additive-trend + multiplicative-seasonality Holt-Winters
  const alpha = 0.35;
  const beta = 0.12;
  const gamma = 0.3;

  let level = actuals.slice(0, seasonLen).reduce((a, b) => a + b, 0) / seasonLen;
  let trend = 35;
  const seasonals = actuals.slice(0, seasonLen).map((v) => v / level);
  const fitted: number[] = [];

  for (let i = 0; i < historyDays; i++) {
    const sIdx = i % seasonLen;
    const prevSeasonal = seasonals[sIdx];
    const pred = (level + trend) * prevSeasonal;
    fitted.push(Math.round(pred));

    const val = actuals[i];
    const nextLevel = alpha * (val / prevSeasonal) + (1 - alpha) * (level + trend);
    const nextTrend = beta * (nextLevel - level) + (1 - beta) * trend;
    const nextSeasonal = gamma * (val / nextLevel) + (1 - gamma) * prevSeasonal;

    level = nextLevel;
    trend = nextTrend;
    seasonals[sIdx] = nextSeasonal;
  }

  let absErr = 0;
  let sqErr = 0;
  for (let i = 7; i < historyDays; i++) {
    const err = actuals[i] - fitted[i];
    absErr += Math.abs(err);
    sqErr += err * err;
  }
  const nEval = historyDays - 7;
  const mae = Math.round(absErr / nEval);
  const rmse = Math.round(Math.sqrt(sqErr / nEval));

  const series: DemandPoint[] = [];
  for (let i = 0; i < historyDays; i++) {
    series.push({
      day: i + 1,
      label: `D-${historyDays - i}`,
      actual: actuals[i],
      forecast: fitted[i],
      lower: Math.max(0, fitted[i] - rmse),
      upper: fitted[i] + rmse,
      refillRecommended: false,
    });
  }

  let next7DayTotal = 0;
  let recommendedRefillDay = 'None needed';

  for (let h = 1; h <= horizonDays; h++) {
    const sIdx = (historyDays + h - 1) % seasonLen;
    const isPaydayWindow = (historyDays + h) % 15 === 0;
    const rawForecast = (level + h * trend) * seasonals[sIdx] * (isPaydayWindow ? 1.28 : 1);
    const forecast = Math.round(rawForecast);
    const spread = Math.round(rmse * (1 + h * 0.08));
    const refillRecommended = forecast >= refillThreshold;

    if (h <= 7) next7DayTotal += forecast;
    if (refillRecommended && recommendedRefillDay === 'None needed') {
      recommendedRefillDay = `Day +${h}`;
    }

    series.push({
      day: historyDays + h,
      label: `+${h}d`,
      actual: null,
      forecast,
      lower: Math.max(0, forecast - spread),
      upper: forecast + spread,
      refillRecommended,
    });
  }

  return {
    series,
    mae,
    rmse,
    next7DayTotal,
    recommendedRefillDay,
  };
}

/**
 * Tabular Q-Learning agent optimizing ATM cash refill policy across
 * inventory states (Critical, Low, Balanced, High) and 3 refill actions.
 */
export function runQLearningDenomination(
  episodes = 180,
  alpha = 0.25,
  gamma = 0.9,
  epsilon = 0.15
): QLearningResult {
  const rand = seededRand(99);
  // States: 0 = Critical (<$4k), 1 = Low ($4k-$10k), 2 = Balanced ($10k-$18k), 3 = High (>$18k)
  // Actions: 0 = Hold, 1 = Partial Refill (+$8k), 2 = Full Refill (+$16k)
  const Q = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];

  const stateLabels = ['Critical (< $4k)', 'Low ($4k–$10k)', 'Balanced ($10k–$18k)', 'Full (> $18k)'];
  const actionNames = ['Hold Inventory', 'Partial Refill (+$8k)', 'Full Refill (+$16k)'];
  const episodeRewards: number[] = [];

  const toState = (cash: number) => {
    if (cash < 4000) return 0;
    if (cash < 10000) return 1;
    if (cash < 18000) return 2;
    return 3;
  };

  let earlyStockouts = 0;
  let lateStockouts = 0;

  for (let ep = 0; ep < episodes; ep++) {
    let cash = 12000;
    let totalReward = 0;

    for (let step = 0; step < 14; step++) {
      const s = toState(cash);
      const explore = rand() < epsilon * (1 - ep / episodes);
      let action = 0;
      if (explore) {
        action = Math.floor(rand() * 3);
      } else {
        action = Q[s].indexOf(Math.max(...Q[s]));
      }

      let reward = 0;
      if (action === 1) {
        cash = Math.min(28000, cash + 8000);
        reward -= 18; // dispatch cost
      } else if (action === 2) {
        cash = Math.min(28000, cash + 16000);
        reward -= 30; // armored dispatch cost
      }

      // Daily withdrawal demand
      const demand = 3500 + Math.round(rand() * 5500);
      if (cash < demand) {
        reward -= 95; // stockout penalty
        cash = 0;
        if (ep < 30) earlyStockouts++;
        if (ep >= episodes - 30) lateStockouts++;
      } else {
        cash -= demand;
        reward += 24; // fulfilled demand reward
      }

      // Idle cash holding penalty
      if (cash > 22000) reward -= 8;

      const nextS = toState(cash);
      const maxNextQ = Math.max(...Q[nextS]);
      Q[s][action] = Q[s][action] + alpha * (reward + gamma * maxNextQ - Q[s][action]);
      totalReward += reward;
    }

    episodeRewards.push(Math.round(totalReward));
  }

  const qTable = Q.map((row, idx) => {
    const bestIdx = row.indexOf(Math.max(...row));
    return {
      stateLabel: stateLabels[idx],
      actionHold: Number(row[0].toFixed(1)),
      actionPartialRefill: Number(row[1].toFixed(1)),
      actionFullRefill: Number(row[2].toFixed(1)),
      bestAction: actionNames[bestIdx],
    };
  });

  return {
    episodeRewards,
    qTable,
    stockoutRateBefore: Number(((earlyStockouts / (30 * 14)) * 100).toFixed(1)),
    stockoutRateAfter: Number(((lateStockouts / (30 * 14)) * 100).toFixed(1)),
    optimalMix: {
      100: 60,
      50: 100,
      20: 250,
      10: 200,
    },
  };
}

/**
 * Discrete-Event M/M/1 ATM Queue Simulator (equivalent to SimPy arrivals + service)
 */
export function runQueueSimulation(
  arrivalRatePerHr: number,
  serviceRatePerHr: number,
  hours = 8
): QueueSimResult {
  const rand = seededRand(Math.round(arrivalRatePerHr * 100 + serviceRatePerHr * 10));
  const totalMins = hours * 60;
  const lambdaPerMin = arrivalRatePerHr / 60;
  const muPerMin = serviceRatePerHr / 60;

  let currentTime = 0;
  let serverFreeAt = 0;
  const waitTimes: number[] = [];

  const hourlyData = Array.from({ length: hours }, (_, i) => ({
    hourLabel: `${9 + i}:00`,
    arrivals: 0,
    totalWait: 0,
    maxQ: 0,
  }));

  const departureTimes: number[] = [];

  while (currentTime < totalMins) {
    const interArrival = -Math.log(Math.max(1e-7, rand())) / lambdaPerMin;
    currentTime += interArrival;
    if (currentTime >= totalMins) break;

    const serviceDuration = -Math.log(Math.max(1e-7, rand())) / muPerMin;
    const startService = Math.max(currentTime, serverFreeAt);
    const wait = startService - currentTime;
    serverFreeAt = startService + serviceDuration;

    waitTimes.push(wait);
    departureTimes.push(serverFreeAt);

    // Count active queue length at arrival
    const inSystem = departureTimes.filter((d) => d > currentTime).length;
    const hrIdx = Math.min(hours - 1, Math.floor(currentTime / 60));
    hourlyData[hrIdx].arrivals += 1;
    hourlyData[hrIdx].totalWait += wait;
    if (inSystem > hourlyData[hrIdx].maxQ) hourlyData[hrIdx].maxQ = inSystem;
  }

  const customersServed = waitTimes.length;
  const avgWaitMins =
    customersServed > 0 ? Number((waitTimes.reduce((a, b) => a + b, 0) / customersServed).toFixed(2)) : 0;
  const maxWaitMins = customersServed > 0 ? Number(Math.max(...waitTimes).toFixed(2)) : 0;
  const rho = Number((arrivalRatePerHr / serviceRatePerHr).toFixed(2));
  const theoreticalWaitMins =
    rho < 1
      ? Number(((rho / (serviceRatePerHr * (1 - rho))) * 60).toFixed(2))
      : 99.9;

  const bins = [
    { label: '0–1m', min: 0, max: 1, count: 0 },
    { label: '1–3m', min: 1, max: 3, count: 0 },
    { label: '3–5m', min: 3, max: 5, count: 0 },
    { label: '5–10m', min: 5, max: 10, count: 0 },
    { label: '10m+', min: 10, max: Infinity, count: 0 },
  ];

  for (const w of waitTimes) {
    const b = bins.find((item) => w >= item.min && w < item.max);
    if (b) b.count += 1;
  }

  return {
    customersServed,
    avgWaitMins,
    maxWaitMins,
    utilizationRho: rho,
    theoreticalWaitMins,
    hourlyBuckets: hourlyData.map((h) => ({
      hourLabel: h.hourLabel,
      arrivals: h.arrivals,
      avgQueueLength: h.maxQ,
      avgWaitMins: h.arrivals > 0 ? Number((h.totalWait / h.arrivals).toFixed(2)) : 0,
    })),
    waitDistribution: bins.map((b) => ({ bucket: b.label, count: b.count })),
  };
}
