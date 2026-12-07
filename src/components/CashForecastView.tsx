import React, { useMemo, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { runCashDemandForecast } from '../lib/mlModules';

export const CashForecastView: React.FC = () => {
  const [horizonDays, setHorizonDays] = useState<number>(14);
  const [weekendBoost, setWeekendBoost] = useState<number>(1.32);
  const [paydayBoost, setPaydayBoost] = useState<number>(1.45);
  const [refillThreshold, setRefillThreshold] = useState<number>(14500);

  const summary = useMemo(
    () => runCashDemandForecast(horizonDays, weekendBoost, paydayBoost, refillThreshold),
    [horizonDays, weekendBoost, paydayBoost, refillThreshold]
  );

  // SVG chart dimensions
  const w = 880;
  const h = 320;
  const pad = { top: 24, right: 24, bottom: 42, left: 64 };
  const innerW = w - pad.left - pad.right;
  const innerH = h - pad.top - pad.bottom;

  const maxY = useMemo(() => {
    const vals = summary.series.flatMap((d) => [d.actual ?? 0, d.upper, refillThreshold]);
    return Math.ceil(Math.max(...vals, 20000) / 2000) * 2000;
  }, [summary, refillThreshold]);

  const xAt = (idx: number) =>
    pad.left + (idx / Math.max(1, summary.series.length - 1)) * innerW;
  const yAt = (val: number) => pad.top + (1 - val / maxY) * innerH;

  const actualPoints = summary.series
    .map((d, i) => (d.actual !== null ? { x: xAt(i), y: yAt(d.actual) } : null))
    .filter((p): p is { x: number; y: number } => p !== null);

  const actualPath = actualPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const forecastStartIdx = summary.series.findIndex((d) => d.actual === null);
  const forecastSlice = summary.series.slice(Math.max(0, forecastStartIdx - 1));
  const forecastPath = forecastSlice
    .map((d, i) => {
      const idx = Math.max(0, forecastStartIdx - 1) + i;
      return `${i === 0 ? 'M' : 'L'} ${xAt(idx).toFixed(1)} ${yAt(d.forecast).toFixed(1)}`;
    })
    .join(' ');

  const upperPoints = forecastSlice.map((d, i) => {
    const idx = Math.max(0, forecastStartIdx - 1) + i;
    return `${xAt(idx).toFixed(1)},${yAt(d.upper).toFixed(1)}`;
  });
  const lowerPoints = [...forecastSlice].reverse().map((d, i) => {
    const idx = summary.series.length - 1 - i;
    return `${xAt(idx).toFixed(1)},${yAt(d.lower).toFixed(1)}`;
  });
  const confidencePolygon = [...upperPoints, ...lowerPoints].join(' ');

  const thresholdY = yAt(refillThreshold);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-sky-700 mb-1.5">
            Time-Series Replenishment Planning · Holt-Winters Seasonal Model
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            ATM Cash Demand Forecasting
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Models weekly ATM withdrawal seasonality and bi-weekly payday spikes to forecast daily cash demand and flag armored refill dates before stockouts occur.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <CalendarClock className="w-4 h-4 text-sky-700" />
          <span>
            Next Refill Trigger: <strong className="text-slate-900">{summary.recommendedRefillDay}</strong>
          </span>
        </div>
      </div>

      {/* Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="font-medium text-slate-700">Forecast Horizon</span>
            <span className="font-mono tabular-nums text-slate-900">{horizonDays} days</span>
          </div>
          <input
            type="range"
            min={7}
            max={28}
            step={1}
            value={horizonDays}
            onChange={(e) => setHorizonDays(Number(e.target.value))}
            className="w-full accent-sky-600"
          />
        </div>
        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="font-medium text-slate-700">Weekend Surge</span>
            <span className="font-mono tabular-nums text-slate-900">{weekendBoost.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            min={1.0}
            max={1.7}
            step={0.04}
            value={weekendBoost}
            onChange={(e) => setWeekendBoost(Number(e.target.value))}
            className="w-full accent-sky-600"
          />
        </div>
        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="font-medium text-slate-700">Payday Spike</span>
            <span className="font-mono tabular-nums text-slate-900">{paydayBoost.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            min={1.05}
            max={1.85}
            step={0.05}
            value={paydayBoost}
            onChange={(e) => setPaydayBoost(Number(e.target.value))}
            className="w-full accent-sky-600"
          />
        </div>
        <div>
          <div className="flex justify-between text-xs mb-1.5">
            <span className="font-medium text-slate-700">Refill Alert Threshold</span>
            <span className="font-mono tabular-nums text-slate-900">
              ${refillThreshold.toLocaleString()}
            </span>
          </div>
          <input
            type="range"
            min={10000}
            max={22000}
            step={500}
            value={refillThreshold}
            onChange={(e) => setRefillThreshold(Number(e.target.value))}
            className="w-full accent-sky-600"
          />
        </div>
      </section>

      {/* Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Next 7-Day Cash Needed</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-1">
            ${summary.next7DayTotal.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 mt-1">Cumulative forecast load</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Mean Absolute Error (MAE)</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-1">
            ${summary.mae.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 mt-1">In-sample backtest error</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Root Mean Squared Error</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-1">
            ${summary.rmse.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 mt-1">95% band calibration</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Recommended Refill</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-sky-700 mt-1">
            {summary.recommendedRefillDay}
          </p>
          <p className="text-xs text-slate-500 mt-1">First day above ${refillThreshold.toLocaleString()}</p>
        </div>
      </section>

      {/* Forecast Chart */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Historical Withdrawals & Seasonal Demand Forecast
            </h2>
            <p className="text-xs text-slate-500">
              35-day observed withdrawal history paired with {horizonDays}-day Holt-Winters projection
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-slate-900" /> Actual History
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-sky-600" /> Forecast
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2.5 bg-sky-100 border border-sky-200" /> Confidence Band
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 border-t border-dashed border-amber-600" /> Refill Alert
            </span>
          </div>
        </div>

        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto overflow-visible">
          {/* Y-axis ticks */}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const val = Math.round(t * maxY);
            const y = yAt(val);
            return (
              <g key={t}>
                <line x1={pad.left} y1={y} x2={w - pad.right} y2={y} stroke="#f1f5f9" />
                <text
                  x={pad.left - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  ${(val / 1000).toFixed(0)}k
                </text>
              </g>
            );
          })}

          {/* Forecast Zone Divider */}
          {forecastStartIdx > 0 && (
            <line
              x1={xAt(forecastStartIdx - 1)}
              y1={pad.top}
              x2={xAt(forecastStartIdx - 1)}
              y2={h - pad.bottom}
              stroke="#cbd5e1"
              strokeDasharray="4 4"
            />
          )}

          {/* Confidence Interval */}
          <polygon points={confidencePolygon} fill="#e0f2fe" fillOpacity={0.7} />

          {/* Refill Threshold */}
          <line
            x1={pad.left}
            y1={thresholdY}
            x2={w - pad.right}
            y2={thresholdY}
            stroke="#d97706"
            strokeDasharray="6 4"
            strokeWidth={1.5}
          />

          {/* Actual Line */}
          <path d={actualPath} fill="none" stroke="#0f172a" strokeWidth={2} />

          {/* Forecast Line */}
          <path d={forecastPath} fill="none" stroke="#0284c7" strokeWidth={2.5} />

          {/* Refill Markers */}
          {summary.series.map((d, i) =>
            d.refillRecommended ? (
              <circle
                key={d.day}
                cx={xAt(i)}
                cy={yAt(d.forecast)}
                r={4.5}
                fill="#d97706"
                stroke="#ffffff"
                strokeWidth={1.5}
              />
            ) : null
          )}

          {/* X-axis sparse labels */}
          {summary.series.map((d, i) =>
            i % 5 === 0 || i === summary.series.length - 1 ? (
              <text
                key={d.day}
                x={xAt(i)}
                y={h - pad.bottom + 18}
                textAnchor="middle"
                className="fill-slate-400 text-[10px] font-mono"
              >
                {d.label}
              </text>
            ) : null
          )}
        </svg>
      </section>

      {/* Forecast Schedule Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">Forecasted Daily Cash Load</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100 text-slate-500">
                <th className="py-2.5 px-4 font-medium">Horizon Day</th>
                <th className="py-2.5 px-4 font-medium text-right">Predicted Demand</th>
                <th className="py-2.5 px-4 font-medium text-right">Lower 95%</th>
                <th className="py-2.5 px-4 font-medium text-right">Upper 95%</th>
                <th className="py-2.5 px-4 font-medium">Replenishment Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {summary.series
                .filter((d) => d.actual === null)
                .slice(0, 10)
                .map((d) => (
                  <tr key={d.day} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-slate-800">{d.label}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-medium text-slate-900">
                      ${d.forecast.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-500">
                      ${d.lower.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-500">
                      ${d.upper.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={
                          d.refillRecommended
                            ? 'text-amber-700 font-medium'
                            : 'text-emerald-700 font-medium'
                        }
                      >
                        {d.refillRecommended ? '▲ Dispatch Cash Refill' : '● Nominal Stock'}
                      </span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
