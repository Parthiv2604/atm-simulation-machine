import React, { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { AccountRecord, AtmCassettes, FraudModelMetrics, SyntheticTransaction, TransactionRecord } from './types/atm';
import { sha256Salted } from './lib/crypto';
import {
  generateSyntheticDataset,
  IsolationForestModel,
  trainAndEvaluateIsolationForest,
} from './lib/isolationForest';
import { AtmSimulatorView } from './components/AtmSimulatorView';
import { FraudDetectionView } from './components/FraudDetectionView';
import { CashForecastView } from './components/CashForecastView';
import { QueueAndRlView } from './components/QueueAndRlView';
import { PythonCodeView } from './components/PythonCodeView';

type ActiveTab = 'atm' | 'fraud' | 'forecast' | 'queue-rl' | 'python';

const INITIAL_ACCOUNT_SEEDS = [
  {
    id: 'acc-1',
    cardNumberMasked: '4532 •••• •••• 1048',
    holderName: 'Elena Vance',
    accountType: 'Checking' as const,
    salt: '9f4a21c8e0b3',
    pin: '1234',
    balance: 4850.0,
  },
  {
    id: 'acc-2',
    cardNumberMasked: '5412 •••• •••• 8821',
    holderName: 'Marcus Chen',
    accountType: 'Savings' as const,
    salt: '3b7d14a9f612',
    pin: '4321',
    balance: 12400.0,
  },
  {
    id: 'acc-3',
    cardNumberMasked: '4916 •••• •••• 3309',
    holderName: 'Priya Nair',
    accountType: 'Checking' as const,
    salt: '7c8e02d14a55',
    pin: '9090',
    balance: 2650.0,
  },
];

const DEFAULT_CASSETTES: AtmCassettes = { 100: 60, 50: 100, 20: 250, 10: 200 };

const STORAGE_KEYS = {
  accounts: 'sentinel_atm_accounts_v1',
  transactions: 'sentinel_atm_txs_v1',
  cassettes: 'sentinel_atm_cassettes_v1',
};

async function buildInitialAccounts(): Promise<AccountRecord[]> {
  return Promise.all(
    INITIAL_ACCOUNT_SEEDS.map(async (seed) => ({
      id: seed.id,
      cardNumberMasked: seed.cardNumberMasked,
      holderName: seed.holderName,
      accountType: seed.accountType,
      salt: seed.salt,
      pinHash: await sha256Salted(seed.pin, seed.salt),
      demoPinHint: seed.pin,
      balance: seed.balance,
      failedAttempts: 0,
      locked: false,
      dailyWithdrawals: 0,
    }))
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('atm');
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.transactions);
      return saved ? (JSON.parse(saved) as TransactionRecord[]) : [];
    } catch {
      return [];
    }
  });
  const [cassettes, setCassettes] = useState<AtmCassettes>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.cassettes);
      return saved ? (JSON.parse(saved) as AtmCassettes) : DEFAULT_CASSETTES;
    } catch {
      return DEFAULT_CASSETTES;
    }
  });

  // Fraud ML model state (shared between Fraud Lab & live ATM guard)
  const [sampleCount, setSampleCount] = useState<number>(600);
  const [contamination, setContamination] = useState<number>(0.05);
  const [numTrees, setNumTrees] = useState<number>(48);
  const [fraudState, setFraudState] = useState<{
    model: IsolationForestModel;
    scored: SyntheticTransaction[];
    metrics: FraudModelMetrics;
  }>(() => {
    const raw = generateSyntheticDataset(600, 0.05, 42);
    return trainAndEvaluateIsolationForest(raw, 0.05, 48, 128, 101);
  });

  // Initialize salted SHA-256 accounts on mount
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        const saved = localStorage.getItem(STORAGE_KEYS.accounts);
        if (saved) {
          const parsed = JSON.parse(saved) as AccountRecord[];
          if (parsed.length > 0 && !cancelled) {
            setAccounts(parsed);
            return;
          }
        }
      } catch {
        // Fallback to fresh seeded accounts
      }
      const fresh = await buildInitialAccounts();
      if (!cancelled) setAccounts(fresh);
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (accounts.length > 0) {
      localStorage.setItem(STORAGE_KEYS.accounts, JSON.stringify(accounts));
    }
  }, [accounts]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.transactions, JSON.stringify(transactions));
  }, [transactions]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.cassettes, JSON.stringify(cassettes));
  }, [cassettes]);

  const handleAddTransaction = (tx: TransactionRecord) => {
    setTransactions((prev) => [tx, ...prev]);
  };

  const handleRetrainFraud = (samples: number, contam: number, trees: number) => {
    setSampleCount(samples);
    setContamination(contam);
    setNumTrees(trees);
    const seed = Math.round(samples * 7 + contam * 1000 + trees);
    const raw = generateSyntheticDataset(samples, contam, seed);
    const next = trainAndEvaluateIsolationForest(raw, contam, trees, 128, seed + 19);
    setFraudState(next);
  };

  const handleResetLab = async () => {
    const fresh = await buildInitialAccounts();
    setAccounts(fresh);
    setTransactions([]);
    setCassettes(DEFAULT_CASSETTES);
    localStorage.removeItem(STORAGE_KEYS.accounts);
    localStorage.removeItem(STORAGE_KEYS.transactions);
    localStorage.removeItem(STORAGE_KEYS.cassettes);
  };

  const navItems: { id: ActiveTab; label: string }[] = [
    { id: 'atm', label: 'ATM Simulator' },
    { id: 'fraud', label: 'Fraud Model' },
    { id: 'forecast', label: 'Cash Forecast' },
    { id: 'queue-rl', label: 'Queue & RL' },
    { id: 'python', label: 'Streamlit Export' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1380px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('atm');
            }}
            className="text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Sentinel ATM Lab
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-sky-600 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              onClick={() => void handleResetLab()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Lab
            </button>
          </div>
        </div>

        {/* Mobile Nav Fallback */}
        <div className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center gap-3 overflow-x-auto text-xs font-medium">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 ${
                activeTab === item.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-6 py-8">
        {activeTab === 'atm' && accounts.length > 0 && (
          <AtmSimulatorView
            accounts={accounts}
            setAccounts={setAccounts}
            transactions={transactions}
            onAddTransaction={handleAddTransaction}
            cassettes={cassettes}
            setCassettes={setCassettes}
            fraudModel={fraudState.model}
          />
        )}

        {activeTab === 'fraud' && (
          <FraudDetectionView
            scoredData={fraudState.scored}
            metrics={fraudState.metrics}
            sampleCount={sampleCount}
            contamination={contamination}
            numTrees={numTrees}
            onRetrain={handleRetrainFraud}
          />
        )}

        {activeTab === 'forecast' && <CashForecastView />}

        {activeTab === 'queue-rl' && <QueueAndRlView />}

        {activeTab === 'python' && <PythonCodeView />}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1380px] mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>Sentinel ATM & ML Lab · Synthetic data only</span>
          <span>Salted SHA-256 · Isolation Forest · Holt-Winters · Q-Learning · M/M/1 Queue</span>
        </div>
      </footer>
    </div>
  );
}
