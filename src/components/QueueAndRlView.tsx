import React, { useMemo, useState } from 'react';
import { runQLearningDenomination, runQueueSimulation } from '../lib/mlModules';

export const QueueAndRlView: React.FC = () => {
  // Queue SimPy M/M/1 state
  const [arrivalRate, setArrivalRate] = useState<number>(18);
  const [serviceRate, setServiceRate] = useState<number>(24);
  const [simHours, setSimHours] = useState<number>(8);

  // Q-Learning RL state
  const [episodes, setEpisodes] = useState<number>(180);
  const [alpha, setAlpha] = useState<number>(0.25);
  const [gamma, setGamma] = useState<number>(0.9);

  const queueResult = useMemo(
    () => runQueueSimulation(arrivalRate, serviceRate, simHours),
    [arrivalRate, serviceRate, simHours]
  );

  const rlResult = useMemo(
    () => runQLearningDenomination(episodes, alpha, gamma, 0.15),
    [episodes, alpha, gamma]
  );

  const rhoStatus =
    queueResult.utilizationRho >= 0.95
      ? { label: '▲ Congested / Unstable', color: 'text-rose-700' }
      : queueResult.utilizationRho >= 0.75
      ? { label: '▲ Elevated Queue', color: 'text-amber-700' }
      : { label: '● Nominal Flow', color: 'text-emerald-700' };

  // RL Reward SVG curve
  const rw = 520;
  const rh = 190;
  const rPad = { top: 16, right: 16, bottom: 28, left: 44 };
  const rInnerW = rw - rPad.left - rPad.right;
  const rInnerH = rh - rPad.top - rPad.bottom;
  const minRew = Math.min(...rlResult.episodeRewards, -200);
  const maxRew = Math.max(...rlResult.episodeRewards, 350);

  const rewardPath = rlResult.episodeRewards
    .map((val, idx) => {
      const x = rPad.left + (idx / Math.max(1, rlResult.episodeRewards.length - 1)) * rInnerW;
      const norm = (val - minRew) / Math.max(1, maxRew - minRew);
      const y = rPad.top + (1 - norm) * rInnerH;
      return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  const maxQueueCount = Math.max(...queueResult.waitDistribution.map((b) => b.count), 1);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="border-b border-slate-200 pb-6 max-w-3xl">
        <p className="text-xs font-medium text-sky-700 mb-1.5">
          Operations Research · Discrete-Event Queuing & Tabular Q-Learning
        </p>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
          Queue Congestion & RL Cash Optimization
        </h1>
        <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
          Simulate customer arrival congestion using an M/M/1 discrete-event queue alongside a Q-Learning agent optimizing ATM cash refill policies and cassette denomination mixes.
        </p>
      </div>

      {/* Two-Column Modules */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-8 items-start">
        {/* Module 1: Queue Simulation */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                1. Discrete-Event Queue Simulator
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Poisson customer arrivals (λ) & exponential ATM service times (μ)
              </p>
            </div>
            <span className={`text-xs font-medium whitespace-nowrap ${rhoStatus.color}`}>
              {rhoStatus.label}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-600 font-medium">Arrival Rate λ</span>
                <span className="font-mono tabular-nums text-slate-900">{arrivalRate}/hr</span>
              </div>
              <input
                type="range"
                min={6}
                max={34}
                value={arrivalRate}
                onChange={(e) => setArrivalRate(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-600 font-medium">Service Rate μ</span>
                <span className="font-mono tabular-nums text-slate-900">{serviceRate}/hr</span>
              </div>
              <input
                type="range"
                min={12}
                max={40}
                value={serviceRate}
                onChange={(e) => setServiceRate(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-600 font-medium">Window</span>
                <span className="font-mono tabular-nums text-slate-900">{simHours} hrs</span>
              </div>
              <input
                type="range"
                min={4}
                max={12}
                value={simHours}
                onChange={(e) => setSimHours(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[11px] text-slate-500 block">Utilization ρ</span>
              <span className="text-lg font-mono font-semibold tabular-nums text-slate-900">
                {queueResult.utilizationRho.toFixed(2)}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[11px] text-slate-500 block">Avg Wait (Sim)</span>
              <span className="text-lg font-mono font-semibold tabular-nums text-slate-900">
                {queueResult.avgWaitMins} m
              </span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[11px] text-slate-500 block">Max Wait</span>
              <span className="text-lg font-mono font-semibold tabular-nums text-slate-900">
                {queueResult.maxWaitMins} m
              </span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[11px] text-slate-500 block">Customers</span>
              <span className="text-lg font-mono font-semibold tabular-nums text-slate-900">
                {queueResult.customersServed}
              </span>
            </div>
          </div>

          {/* Wait Distribution Bars */}
          <div>
            <h3 className="text-xs font-semibold text-slate-700 mb-3">
              Customer Wait-Time Distribution
            </h3>
            <div className="space-y-2.5">
              {queueResult.waitDistribution.map((b) => {
                const pct = Math.round((b.count / maxQueueCount) * 100);
                return (
                  <div key={b.bucket} className="flex items-center gap-3 text-xs tabular-nums">
                    <span className="w-14 font-mono text-slate-600 shrink-0">{b.bucket}</span>
                    <div className="flex-1 h-5 bg-slate-100 rounded overflow-hidden">
                      <div
                        className="h-full bg-sky-600 rounded transition-all duration-200"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-10 text-right font-mono text-slate-800">{b.count}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Module 2: Q-Learning Cash Loader */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                2. Q-Learning Cash Refill Agent
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Balances armored dispatch costs against stockout penalties across 14-day horizons
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-emerald-700 font-medium whitespace-nowrap">
              Stockouts: {rlResult.stockoutRateBefore}% → {rlResult.stockoutRateAfter}%
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-600 font-medium">Episodes</span>
                <span className="font-mono tabular-nums text-slate-900">{episodes}</span>
              </div>
              <input
                type="range"
                min={60}
                max={300}
                step={20}
                value={episodes}
                onChange={(e) => setEpisodes(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-600 font-medium">Learning Rate α</span>
                <span className="font-mono tabular-nums text-slate-900">{alpha.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.5}
                step={0.05}
                value={alpha}
                onChange={(e) => setAlpha(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-600 font-medium">Discount γ</span>
                <span className="font-mono tabular-nums text-slate-900">{gamma.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.7}
                max={0.98}
                step={0.02}
                value={gamma}
                onChange={(e) => setGamma(Number(e.target.value))}
                className="w-full accent-sky-600"
              />
            </div>
          </div>

          {/* Learning Curve SVG */}
          <div>
            <h3 className="text-xs font-semibold text-slate-700 mb-2">
              Episode Reward Convergence
            </h3>
            <svg viewBox={`0 0 ${rw} ${rh}`} className="w-full h-auto bg-slate-50 border border-slate-200 rounded-lg">
              <path d={rewardPath} fill="none" stroke="#0284c7" strokeWidth={1.8} />
              <text
                x={rPad.left}
                y={rh - 8}
                className="fill-slate-400 text-[10px] font-mono"
              >
                Episode 1
              </text>
              <text
                x={rw - rPad.right}
                y={rh - 8}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono"
              >
                Episode {episodes}
              </text>
            </svg>
          </div>

          {/* Learned Q-Table */}
          <div>
            <h3 className="text-xs font-semibold text-slate-700 mb-2">
              Learned Q-Value Policy Table
            </h3>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-2 px-3 font-medium">Inventory State</th>
                    <th className="py-2 px-3 font-medium text-right">Hold</th>
                    <th className="py-2 px-3 font-medium text-right">+$8k</th>
                    <th className="py-2 px-3 font-medium text-right">+$16k</th>
                    <th className="py-2 px-3 font-medium">Optimal Policy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rlResult.qTable.map((row) => (
                    <tr key={row.stateLabel}>
                      <td className="py-2 px-3 text-slate-800 font-medium">{row.stateLabel}</td>
                      <td className="py-2 px-3 text-right font-mono text-slate-600">{row.actionHold}</td>
                      <td className="py-2 px-3 text-right font-mono text-slate-600">{row.actionPartialRefill}</td>
                      <td className="py-2 px-3 text-right font-mono text-slate-600">{row.actionFullRefill}</td>
                      <td className="py-2 px-3 font-medium text-sky-700">{row.bestAction}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
