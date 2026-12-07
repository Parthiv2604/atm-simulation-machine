import React, { useMemo, useState } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { FraudModelMetrics, SyntheticTransaction } from '../types/atm';

interface FraudDetectionViewProps {
  scoredData: SyntheticTransaction[];
  metrics: FraudModelMetrics;
  sampleCount: number;
  contamination: number;
  numTrees: number;
  onRetrain: (samples: number, contamination: number, trees: number) => void;
}

export const FraudDetectionView: React.FC<FraudDetectionViewProps> = ({
  scoredData,
  metrics,
  sampleCount,
  contamination,
  numTrees,
  onRetrain,
}) => {
  const [localSamples, setLocalSamples] = useState(sampleCount);
  const [localContam, setLocalContam] = useState(contamination);
  const [localTrees, setLocalTrees] = useState(numTrees);
  const [hoveredPt, setHoveredPt] = useState<SyntheticTransaction | null>(null);

  const topAnomalies = useMemo(
    () => [...scoredData].sort((a, b) => b.anomalyScore - a.anomalyScore).slice(0, 8),
    [scoredData]
  );

  // Scatter dimensions
  const w = 560;
  const h = 300;
  const pad = { top: 20, right: 20, bottom: 40, left: 52 };
  const innerW = w - pad.left - pad.right;
  const innerH = h - pad.top - pad.bottom;

  const maxAmount = 2400;
  const maxDist = 110;

  // ROC dimensions
  const rw = 360;
  const rh = 240;
  const rPad = { top: 16, right: 16, bottom: 36, left: 44 };
  const rInnerW = rw - rPad.left - rPad.right;
  const rInnerH = rh - rPad.top - rPad.bottom;

  const rocPath = metrics.rocCurve
    .map((pt, idx) => {
      const x = rPad.left + pt.fpr * rInnerW;
      const y = rPad.top + (1 - pt.tpr) * rInnerH;
      return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-sky-700 mb-1.5">
            Unsupervised Anomaly Detection · Isolation Forest Ensemble
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            Fraud Detection Model Workbench
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Trains an Isolation Forest in real time on synthetic ATM transactions. Because fraud is rare, models are evaluated on Precision, Recall, and ROC-AUC rather than raw accuracy.
          </p>
        </div>

        <button
          onClick={() => onRetrain(localSamples, localContam, localTrees)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retrain Forest & Sync ATM Guard
        </button>
      </div>

      {/* Hyperparameter Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-slate-700">Synthetic Transactions</span>
              <span className="font-mono tabular-nums text-slate-900">{localSamples} rows</span>
            </div>
            <input
              type="range"
              min={200}
              max={1200}
              step={100}
              value={localSamples}
              onChange={(e) => setLocalSamples(Number(e.target.value))}
              className="w-full accent-sky-600"
            />
          </div>
          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-slate-700">Contamination Rate</span>
              <span className="font-mono tabular-nums text-slate-900">
                {(localContam * 100).toFixed(1)}%
              </span>
            </div>
            <input
              type="range"
              min={0.01}
              max={0.12}
              step={0.01}
              value={localContam}
              onChange={(e) => setLocalContam(Number(e.target.value))}
              className="w-full accent-sky-600"
            />
          </div>
          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="font-medium text-slate-700">Ensemble Trees</span>
              <span className="font-mono tabular-nums text-slate-900">{localTrees} trees</span>
            </div>
            <input
              type="range"
              min={16}
              max={96}
              step={8}
              value={localTrees}
              onChange={(e) => setLocalTrees(Number(e.target.value))}
              className="w-full accent-sky-600"
            />
          </div>
        </div>
      </section>

      {/* Evaluation Metrics Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">ROC-AUC Score</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-1">
            {metrics.rocAuc.toFixed(3)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Separability across thresholds</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Precision (Fraud Class)</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-1">
            {(metrics.precision * 100).toFixed(1)}%
          </p>
          <p className="text-xs text-slate-500 mt-1">True fraud among flagged alerts</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Recall (Fraud Capture)</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-1">
            {(metrics.recall * 100).toFixed(1)}%
          </p>
          <p className="text-xs text-slate-500 mt-1">Actual fraud events caught</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Decision Threshold</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-sky-700 mt-1">
            {metrics.threshold.toFixed(4)}
          </p>
          <p className="text-xs text-slate-500 mt-1">F1 Score: {metrics.f1.toFixed(3)}</p>
        </div>
      </section>

      {/* Visuals Row: Scatter + ROC & Confusion Matrix */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Scatter Plot */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Anomaly Boundary: Amount vs. Distance
              </h2>
              <p className="text-xs text-slate-500">
                Hover any point to inspect path-length anomaly score and feature vector.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-400/70" /> Normal
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-600" /> Caught Fraud
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> False Alarm
              </span>
            </div>
          </div>

          <div className="relative">
            <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto overflow-visible">
              {/* Grid lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const y = pad.top + (1 - t) * innerH;
                const val = Math.round(t * maxAmount);
                return (
                  <g key={t}>
                    <line
                      x1={pad.left}
                      y1={y}
                      x2={w - pad.right}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={pad.left - 8}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-slate-400 text-[10px] font-mono"
                    >
                      ${val}
                    </text>
                  </g>
                );
              })}

              {[0, 25, 50, 75, 100].map((d) => {
                const x = pad.left + (d / maxDist) * innerW;
                return (
                  <g key={d}>
                    <line
                      x1={x}
                      y1={pad.top}
                      x2={x}
                      y2={h - pad.bottom}
                      stroke="#f1f5f9"
                    />
                    <text
                      x={x}
                      y={h - pad.bottom + 16}
                      textAnchor="middle"
                      className="fill-slate-400 text-[10px] font-mono"
                    >
                      {d}km
                    </text>
                  </g>
                );
              })}

              {/* Axes Labels */}
              <text
                x={pad.left + innerW / 2}
                y={h - 4}
                textAnchor="middle"
                className="fill-slate-500 text-[11px]"
              >
                Distance from Home ATM (km)
              </text>

              {/* Data Points */}
              {scoredData.slice(0, 450).map((pt) => {
                const cx = pad.left + Math.min(1, pt.distKm / maxDist) * innerW;
                const cy = pad.top + (1 - Math.min(1, pt.amount / maxAmount)) * innerH;
                const fill =
                  pt.predictedFraud && pt.isActualFraud
                    ? '#e11d48'
                    : pt.predictedFraud && !pt.isActualFraud
                    ? '#f59e0b'
                    : !pt.predictedFraud && pt.isActualFraud
                    ? '#7c3aed'
                    : '#94a3b8';
                const radius = pt.predictedFraud || pt.isActualFraud ? 4 : 2.6;
                return (
                  <circle
                    key={pt.id}
                    cx={cx}
                    cy={cy}
                    r={radius}
                    fill={fill}
                    fillOpacity={pt.predictedFraud ? 0.9 : 0.45}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredPt(pt)}
                    onMouseLeave={() => setHoveredPt(null)}
                  />
                );
              })}
            </svg>

            <div className="mt-3 pt-3 border-t border-slate-100 min-h-[28px] text-xs font-mono tabular-nums text-slate-600">
              {hoveredPt ? (
                <span>
                  Tx #{hoveredPt.id} · ${hoveredPt.amount} · {hoveredPt.distKm} km · {String(hoveredPt.hour).padStart(2, '0')}:00 · Score {hoveredPt.anomalyScore.toFixed(4)} ·{' '}
                  <strong className={hoveredPt.isActualFraud ? 'text-rose-700' : 'text-slate-900'}>
                    {hoveredPt.isActualFraud ? 'Actual Fraud' : 'Normal'}
                  </strong>
                </span>
              ) : (
                <span className="text-slate-400 font-sans">
                  Hover over a transaction point above to inspect its anomaly score.
                </span>
              )}
            </div>
          </div>
        </section>

        {/* ROC Curve & Confusion Matrix */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">ROC Curve & Confusion Matrix</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Area under curve: <span className="font-mono text-slate-900 font-medium">{metrics.rocAuc.toFixed(3)}</span>
            </p>
          </div>

          <svg viewBox={`0 0 ${rw} ${rh}`} className="w-full h-auto">
            <rect
              x={rPad.left}
              y={rPad.top}
              width={rInnerW}
              height={rInnerH}
              fill="#f8fafc"
              stroke="#e2e8f0"
            />
            <line
              x1={rPad.left}
              y1={rPad.top + rInnerH}
              x2={rPad.left + rInnerW}
              y2={rPad.top}
              stroke="#cbd5e1"
              strokeDasharray="4 4"
            />
            <path d={rocPath} fill="none" stroke="#0284c7" strokeWidth={2.5} />
            <text
              x={rPad.left + rInnerW / 2}
              y={rh - 6}
              textAnchor="middle"
              className="fill-slate-500 text-[10px]"
            >
              False Positive Rate
            </text>
            <text
              x={12}
              y={rPad.top + rInnerH / 2}
              textAnchor="middle"
              transform={`rotate(-90 12 ${rPad.top + rInnerH / 2})`}
              className="fill-slate-500 text-[10px]"
            >
              True Positive Rate
            </text>
          </svg>

          <div className="grid grid-cols-2 gap-2.5 text-xs tabular-nums">
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
              <span className="text-emerald-800 block">True Positive (Caught)</span>
              <span className="text-lg font-mono font-semibold text-emerald-900">{metrics.tp}</span>
            </div>
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
              <span className="text-amber-800 block">False Positive (OTP)</span>
              <span className="text-lg font-mono font-semibold text-amber-900">{metrics.fp}</span>
            </div>
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200">
              <span className="text-rose-800 block">False Negative (Missed)</span>
              <span className="text-lg font-mono font-semibold text-rose-900">{metrics.fn}</span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-600 block">True Negative (Approved)</span>
              <span className="text-lg font-mono font-semibold text-slate-900">{metrics.tn}</span>
            </div>
          </div>
        </section>
      </div>

      {/* Highest Scoring Anomalies Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Top Flagged Anomalies</h3>
            <p className="text-xs text-slate-500">
              Highest path-length anomaly scores ranked across the synthetic batch
            </p>
          </div>
          <ShieldAlert className="w-4 h-4 text-amber-600" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100 text-slate-500">
                <th className="py-2.5 px-4 font-medium">Sample ID</th>
                <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                <th className="py-2.5 px-4 font-medium text-right">Hour</th>
                <th className="py-2.5 px-4 font-medium text-right">Distance</th>
                <th className="py-2.5 px-4 font-medium text-right">Mins Since Last</th>
                <th className="py-2.5 px-4 font-medium text-right">Daily W/D</th>
                <th className="py-2.5 px-4 font-medium text-right">Anomaly Score</th>
                <th className="py-2.5 px-4 font-medium">Ground Truth</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {topAnomalies.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono text-slate-700">#{row.id}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-slate-900">
                    ${row.amount.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-slate-600">
                    {String(row.hour).padStart(2, '0')}:00
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-slate-600">
                    {row.distKm.toFixed(1)} km
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-slate-600">
                    {row.minsSinceLast} m
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-slate-600">
                    {row.dailyWithdrawals}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold text-rose-700">
                    {row.anomalyScore.toFixed(4)}
                  </td>
                  <td className="py-2.5 px-4">
                    <span className={row.isActualFraud ? 'text-rose-700 font-medium' : 'text-amber-700 font-medium'}>
                      {row.isActualFraud ? 'True Fraud' : 'False Alarm'}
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
