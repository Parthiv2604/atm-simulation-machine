import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  CreditCard,
  Download,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import {
  AccountRecord,
  AtmCassettes,
  AtmState,
  FraudFeatures,
  TransactionRecord,
} from '../types/atm';
import { IsolationForestModel, scoreWithForest } from '../lib/isolationForest';
import { computeDispenseBreakdown, generateSalt, sha256Salted } from '../lib/crypto';

interface AtmSimulatorViewProps {
  accounts: AccountRecord[];
  setAccounts: React.Dispatch<React.SetStateAction<AccountRecord[]>>;
  transactions: TransactionRecord[];
  onAddTransaction: (tx: TransactionRecord) => void;
  cassettes: AtmCassettes;
  setCassettes: React.Dispatch<React.SetStateAction<AtmCassettes>>;
  fraudModel: IsolationForestModel;
}

const FSM_STEPS: { id: AtmState[]; label: string }[] = [
  { id: ['CARD_IDLE'], label: '1. Card Idle' },
  { id: ['PIN_ENTRY', 'CARD_LOCKED'], label: '2. PIN Check' },
  { id: ['MAIN_MENU'], label: '3. Menu' },
  {
    id: ['BALANCE_VIEW', 'WITHDRAW_INPUT', 'OTP_CHALLENGE', 'DEPOSIT_INPUT', 'PIN_CHANGE'],
    label: '4. Transaction',
  },
  { id: ['RECEIPT_EJECT'], label: '5. Receipt & Eject' },
];

export const AtmSimulatorView: React.FC<AtmSimulatorViewProps> = ({
  accounts,
  setAccounts,
  transactions,
  onAddTransaction,
  cassettes,
  setCassettes,
  fraudModel,
}) => {
  const [atmState, setAtmState] = useState<AtmState>('CARD_IDLE');
  const [activeAccountId, setActiveAccountId] = useState<string>(accounts[0]?.id ?? '');
  const [keypadBuffer, setKeypadBuffer] = useState<string>('');
  const [screenNotice, setScreenNotice] = useState<{
    kind: 'info' | 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);

  // Live ML context features for withdrawal evaluation
  const [txHour, setTxHour] = useState<number>(14);
  const [txDistKm, setTxDistKm] = useState<number>(2.4);
  const [txMinsSinceLast, setTxMinsSinceLast] = useState<number>(240);

  // Pending OTP challenge state
  const [pendingWithdrawal, setPendingWithdrawal] = useState<{
    amount: number;
    score: number;
    generatedOtp: string;
  } | null>(null);

  // Last dispensed notes for receipt screen
  const [lastReceipt, setLastReceipt] = useState<{
    title: string;
    amount: number;
    balanceAfter: number;
    fraudScore: number;
    status: string;
    notes?: Record<100 | 50 | 20 | 10, number>;
  } | null>(null);

  const [ledgerFilter, setLedgerFilter] = useState<'ALL' | 'WITHDRAWAL' | 'DEPOSIT' | 'FLAGGED'>('ALL');

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === activeAccountId) ?? accounts[0],
    [accounts, activeAccountId]
  );

  const totalAtmCash = useMemo(
    () =>
      cassettes[100] * 100 +
      cassettes[50] * 50 +
      cassettes[20] * 20 +
      cassettes[10] * 10,
    [cassettes]
  );

  const previewAmount = atmState === 'WITHDRAW_INPUT' && keypadBuffer ? Number(keypadBuffer) : 200;
  const previewFeatures: FraudFeatures = {
    amount: Number.isFinite(previewAmount) && previewAmount > 0 ? previewAmount : 200,
    hour: txHour,
    distKm: txDistKm,
    minsSinceLast: txMinsSinceLast,
    dailyWithdrawals: (activeAccount?.dailyWithdrawals ?? 0) + 1,
  };
  const liveFraudScore = useMemo(
    () => scoreWithForest(fraudModel, previewFeatures),
    [fraudModel, previewFeatures.amount, previewFeatures.hour, previewFeatures.distKm, previewFeatures.minsSinceLast, previewFeatures.dailyWithdrawals]
  );
  const isLiveFlagged = liveFraudScore >= fraudModel.threshold;

  const pushTx = (
    type: TransactionRecord['type'],
    amount: number,
    balanceAfter: number,
    status: TransactionRecord['status'],
    fraudScore: number,
    note: string
  ) => {
    if (!activeAccount) return;
    onAddTransaction({
      id: `TX-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toLocaleTimeString('en-US', { hour12: false }),
      accountId: activeAccount.id,
      cardNumberMasked: activeAccount.cardNumberMasked,
      type,
      amount,
      balanceAfter,
      status,
      fraudScore,
      hour: txHour,
      distKm: txDistKm,
      minsSinceLast: txMinsSinceLast,
      note,
    });
  };

  const handleInsertCard = (accId?: string) => {
    const targetId = accId ?? activeAccountId;
    const acc = accounts.find((a) => a.id === targetId);
    if (!acc) return;
    setActiveAccountId(targetId);
    setKeypadBuffer('');
    setPendingWithdrawal(null);
    setLastReceipt(null);
    if (acc.locked) {
      setAtmState('CARD_LOCKED');
      setScreenNotice({ kind: 'error', text: 'Card is blocked after 3 failed PIN attempts.' });
    } else {
      setAtmState('PIN_ENTRY');
      setScreenNotice({ kind: 'info', text: `Enter 4-digit PIN for ${acc.holderName}.` });
    }
  };

  const handleEject = () => {
    setAtmState('CARD_IDLE');
    setKeypadBuffer('');
    setPendingWithdrawal(null);
    setScreenNotice(null);
  };

  const handleVerifyPin = async (pinInput: string) => {
    if (!activeAccount) return;
    if (pinInput.length !== 4) {
      setScreenNotice({ kind: 'warning', text: 'PIN must be exactly 4 digits.' });
      return;
    }
    const candidateHash = await sha256Salted(pinInput, activeAccount.salt);
    if (candidateHash === activeAccount.pinHash) {
      setAccounts((prev) =>
        prev.map((a) => (a.id === activeAccount.id ? { ...a, failedAttempts: 0 } : a))
      );
      setKeypadBuffer('');
      setAtmState('MAIN_MENU');
      setScreenNotice({ kind: 'success', text: 'PIN verified via salted SHA-256.' });
    } else {
      const nextAttempts = activeAccount.failedAttempts + 1;
      const locked = nextAttempts >= 3;
      setAccounts((prev) =>
        prev.map((a) =>
          a.id === activeAccount.id ? { ...a, failedAttempts: nextAttempts, locked } : a
        )
      );
      setKeypadBuffer('');
      if (locked) {
        setAtmState('CARD_LOCKED');
        setScreenNotice({
          kind: 'error',
          text: '3 incorrect PIN attempts. Card blocked for security.',
        });
        pushTx('BLOCKED_ATTEMPT', 0, activeAccount.balance, 'FAILED_AUTH', 0, 'Card locked after 3 wrong PINs');
      } else {
        setScreenNotice({
          kind: 'error',
          text: `Incorrect PIN. ${3 - nextAttempts} attempt(s) remaining.`,
        });
      }
    }
  };

  const executeWithdrawal = (amount: number, score: number, viaOtp: boolean) => {
    if (!activeAccount) return;
    const notes = computeDispenseBreakdown(amount, cassettes);
    if (!notes) {
      setScreenNotice({
        kind: 'error',
        text: 'ATM cassettes cannot dispense this exact amount. Refill or use $10 multiples.',
      });
      return;
    }

    const newBalance = Number((activeAccount.balance - amount).toFixed(2));
    setCassettes((prev) => ({
      100: prev[100] - notes[100],
      50: prev[50] - notes[50],
      20: prev[20] - notes[20],
      10: prev[10] - notes[10],
    }));
    setAccounts((prev) =>
      prev.map((a) =>
        a.id === activeAccount.id
          ? { ...a, balance: newBalance, dailyWithdrawals: a.dailyWithdrawals + 1 }
          : a
      )
    );

    const txStatus = viaOtp ? 'OTP_VERIFIED' : 'COMPLETED';
    pushTx(
      'WITHDRAWAL',
      amount,
      newBalance,
      txStatus,
      score,
      viaOtp ? 'Anomaly flagged · Step-up OTP passed' : 'Normal score · Cash dispensed'
    );

    setLastReceipt({
      title: 'Cash Withdrawal',
      amount,
      balanceAfter: newBalance,
      fraudScore: score,
      status: viaOtp ? 'OTP Verified' : 'Completed',
      notes,
    });
    setPendingWithdrawal(null);
    setKeypadBuffer('');
    setAtmState('RECEIPT_EJECT');
    setScreenNotice({ kind: 'success', text: `Dispensed $${amount.toLocaleString()}.` });
  };

  const handleWithdrawSubmit = (rawAmount: number) => {
    if (!activeAccount) return;
    if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount % 10 !== 0) {
      setScreenNotice({ kind: 'warning', text: 'Enter a valid amount in multiples of $10.' });
      return;
    }
    if (rawAmount > activeAccount.balance) {
      setScreenNotice({ kind: 'error', text: 'Insufficient account balance.' });
      return;
    }
    if (rawAmount > totalAtmCash || !computeDispenseBreakdown(rawAmount, cassettes)) {
      setScreenNotice({ kind: 'error', text: 'Insufficient notes in ATM cassette.' });
      return;
    }

    const score = scoreWithForest(fraudModel, {
      amount: rawAmount,
      hour: txHour,
      distKm: txDistKm,
      minsSinceLast: txMinsSinceLast,
      dailyWithdrawals: activeAccount.dailyWithdrawals + 1,
    });

    if (score >= fraudModel.threshold) {
      const otp = String(Math.floor(100000 + Math.random() * 900000));
      setPendingWithdrawal({ amount: rawAmount, score, generatedOtp: otp });
      setKeypadBuffer('');
      setAtmState('OTP_CHALLENGE');
      setScreenNotice({
        kind: 'warning',
        text: `Anomaly score ${score.toFixed(3)} exceeded threshold ${fraudModel.threshold.toFixed(3)}. Enter 6-digit OTP.`,
      });
      return;
    }

    executeWithdrawal(rawAmount, score, false);
  };

  const handleOtpSubmit = (otpInput: string) => {
    if (!pendingWithdrawal || !activeAccount) return;
    if (otpInput === pendingWithdrawal.generatedOtp) {
      executeWithdrawal(pendingWithdrawal.amount, pendingWithdrawal.score, true);
    } else {
      pushTx(
        'BLOCKED_ATTEMPT',
        pendingWithdrawal.amount,
        activeAccount.balance,
        'FLAGGED_BLOCKED',
        pendingWithdrawal.score,
        'Anomaly flagged · OTP verification failed'
      );
      setPendingWithdrawal(null);
      setKeypadBuffer('');
      setAtmState('MAIN_MENU');
      setScreenNotice({
        kind: 'error',
        text: 'Invalid OTP. Suspicious withdrawal blocked and logged.',
      });
    }
  };

  const handleDepositSubmit = (rawAmount: number) => {
    if (!activeAccount) return;
    if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount % 10 !== 0) {
      setScreenNotice({ kind: 'warning', text: 'Enter a valid deposit amount (multiples of $10).' });
      return;
    }
    const newBalance = Number((activeAccount.balance + rawAmount).toFixed(2));
    setAccounts((prev) =>
      prev.map((a) => (a.id === activeAccount.id ? { ...a, balance: newBalance } : a))
    );
    // Add deposited amount into $20/$10 cassettes
    const twenties = Math.floor(rawAmount / 20);
    const tens = (rawAmount % 20) / 10;
    setCassettes((prev) => ({
      ...prev,
      20: prev[20] + twenties,
      10: prev[10] + tens,
    }));
    pushTx('DEPOSIT', rawAmount, newBalance, 'COMPLETED', 0.12, 'Cash envelope verified');
    setLastReceipt({
      title: 'Cash Deposit',
      amount: rawAmount,
      balanceAfter: newBalance,
      fraudScore: 0.12,
      status: 'Completed',
    });
    setKeypadBuffer('');
    setAtmState('RECEIPT_EJECT');
    setScreenNotice({ kind: 'success', text: `Deposited $${rawAmount.toLocaleString()}.` });
  };

  const handlePinChangeSubmit = async (newPin: string) => {
    if (!activeAccount) return;
    if (!/^\d{4}$/.test(newPin)) {
      setScreenNotice({ kind: 'warning', text: 'New PIN must be 4 numeric digits.' });
      return;
    }
    const newSalt = generateSalt(12);
    const newHash = await sha256Salted(newPin, newSalt);
    setAccounts((prev) =>
      prev.map((a) =>
        a.id === activeAccount.id
          ? { ...a, salt: newSalt, pinHash: newHash, demoPinHint: newPin }
          : a
      )
    );
    pushTx('PIN_CHANGE', 0, activeAccount.balance, 'COMPLETED', 0, 'Rotated salt + SHA-256 hash');
    setLastReceipt({
      title: 'PIN Updated',
      amount: 0,
      balanceAfter: activeAccount.balance,
      fraudScore: 0,
      status: 'Hash Rotated',
    });
    setKeypadBuffer('');
    setAtmState('RECEIPT_EJECT');
    setScreenNotice({ kind: 'success', text: 'PIN updated with fresh cryptographic salt.' });
  };

  const handleBalanceEnquiry = () => {
    if (!activeAccount) return;
    pushTx('BALANCE_ENQUIRY', 0, activeAccount.balance, 'COMPLETED', 0, 'Balance checked');
    setAtmState('BALANCE_VIEW');
    setScreenNotice(null);
  };

  const handleUnblockAccount = (accId: string) => {
    setAccounts((prev) =>
      prev.map((a) => (a.id === accId ? { ...a, locked: false, failedAttempts: 0 } : a))
    );
    if (atmState === 'CARD_LOCKED' && activeAccountId === accId) {
      setAtmState('PIN_ENTRY');
      setScreenNotice({ kind: 'info', text: 'Card unblocked. Enter 4-digit PIN.' });
    }
  };

  const handleKeypadDigit = (digit: string) => {
    const maxLen =
      atmState === 'PIN_ENTRY' || atmState === 'PIN_CHANGE'
        ? 4
        : atmState === 'OTP_CHALLENGE'
        ? 6
        : 5;
    if (keypadBuffer.length >= maxLen) return;
    setKeypadBuffer((prev) => prev + digit);
  };

  const handleKeypadEnter = () => {
    if (atmState === 'PIN_ENTRY') {
      void handleVerifyPin(keypadBuffer);
    } else if (atmState === 'WITHDRAW_INPUT') {
      handleWithdrawSubmit(Number(keypadBuffer));
    } else if (atmState === 'OTP_CHALLENGE') {
      handleOtpSubmit(keypadBuffer);
    } else if (atmState === 'DEPOSIT_INPUT') {
      handleDepositSubmit(Number(keypadBuffer));
    } else if (atmState === 'PIN_CHANGE') {
      void handlePinChangeSubmit(keypadBuffer);
    }
  };

  const handleKeypadCancel = () => {
    if (atmState === 'CARD_IDLE') return;
    if (atmState === 'PIN_ENTRY' || atmState === 'CARD_LOCKED' || atmState === 'MAIN_MENU') {
      handleEject();
    } else {
      setKeypadBuffer('');
      setPendingWithdrawal(null);
      setAtmState('MAIN_MENU');
      setScreenNotice(null);
    }
  };

  const handleExportCsv = () => {
    const header = 'id,timestamp,card,type,amount,balance_after,status,fraud_score,hour,dist_km,note\n';
    const rows = transactions
      .map(
        (t) =>
          `${t.id},${t.timestamp},${t.cardNumberMasked},${t.type},${t.amount},${t.balanceAfter},${t.status},${t.fraudScore},${t.hour},${t.distKm},"${t.note}"`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'atm_transactions.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const filteredTransactions = useMemo(() => {
    if (ledgerFilter === 'ALL') return transactions;
    if (ledgerFilter === 'FLAGGED') {
      return transactions.filter(
        (t) => t.status === 'FLAGGED_BLOCKED' || t.status === 'OTP_VERIFIED' || t.status === 'FAILED_AUTH'
      );
    }
    return transactions.filter((t) => t.type === ledgerFilter);
  }, [transactions, ledgerFilter]);

  return (
    <div className="space-y-8">
      {/* Top Hero / Context Strip */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-sky-700 mb-1.5">
            Finite-State Machine · Salted SHA-256 · Real-Time Isolation Forest Guard
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
            Interactive ATM Terminal & Fraud Guard
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Insert a synthetic card, test 3-strike PIN blocking, and run cash withdrawals scored live by the trained Isolation Forest model.
          </p>
        </div>

        {/* FSM State Stepper */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {FSM_STEPS.map((step, i) => {
            const active = step.id.includes(atmState);
            return (
              <React.Fragment key={step.label}>
                <span
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {step.label}
                </span>
                {i < FSM_STEPS.length - 1 && (
                  <span className="text-slate-300" aria-hidden="true">
                    →
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Main Two-Zone Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        {/* Left Zone: Physical ATM Terminal (5 cols) */}
        <div className="xl:col-span-5 bg-slate-900 text-slate-100 rounded-xl p-6 border border-slate-800">
          {/* Terminal Top Header */}
          <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-800">
            <div>
              <p className="text-xs font-mono text-slate-400">TERMINAL ATM-042</p>
              <p className="text-sm font-medium text-slate-100 mt-0.5">
                {atmState === 'CARD_IDLE' ? 'Awaiting Card Insertion' : activeAccount?.cardNumberMasked}
              </p>
            </div>
            <div className="text-right font-mono text-xs tabular-nums">
              <p className="text-slate-400">Cassette Cash</p>
              <p className="text-emerald-400 font-medium">${totalAtmCash.toLocaleString()}</p>
            </div>
          </div>

          {/* LCD Screen */}
          <div className="bg-slate-950 border border-slate-800 rounded-lg p-5 min-h-[290px] flex flex-col justify-between">
            {screenNotice && (
              <div
                className={`mb-4 px-3 py-2 rounded-md text-xs flex items-start gap-2 border ${
                  screenNotice.kind === 'error'
                    ? 'bg-rose-950/60 border-rose-800 text-rose-200'
                    : screenNotice.kind === 'warning'
                    ? 'bg-amber-950/60 border-amber-800 text-amber-200'
                    : screenNotice.kind === 'success'
                    ? 'bg-emerald-950/60 border-emerald-800 text-emerald-200'
                    : 'bg-sky-950/60 border-sky-800 text-sky-200'
                }`}
              >
                {screenNotice.kind === 'error' || screenNotice.kind === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{screenNotice.text}</span>
              </div>
            )}

            {/* State Views */}
            {atmState === 'CARD_IDLE' && (
              <div className="space-y-4 my-auto">
                <div>
                  <p className="text-sm font-medium text-white">Select a Synthetic Test Card</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Demo PINs are listed for testing; verification uses salted SHA-256.
                  </p>
                </div>
                <div className="space-y-2">
                  {accounts.map((acc) => (
                    <button
                      key={acc.id}
                      onClick={() => handleInsertCard(acc.id)}
                      className="w-full text-left px-3.5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-mono text-slate-200">
                          <CreditCard className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <span>{acc.cardNumberMasked}</span>
                          {acc.locked && (
                            <span className="text-rose-400 font-sans font-medium">· Locked</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5 truncate">
                          {acc.holderName} · {acc.accountType} · PIN: {acc.demoPinHint}
                        </p>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-slate-200 shrink-0">
                        ${acc.balance.toLocaleString()}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {atmState === 'PIN_ENTRY' && activeAccount && (
              <div className="space-y-5 my-auto text-center">
                <div>
                  <p className="text-sm font-medium text-white">Enter 4-Digit PIN</p>
                  <p className="text-xs text-slate-400 mt-1">
                    Hint for demo: <span className="font-mono text-slate-200">{activeAccount.demoPinHint}</span> · Failed attempts: {activeAccount.failedAttempts}/3
                  </p>
                </div>
                <div className="flex justify-center gap-3">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="w-11 h-12 rounded-md border border-slate-700 bg-slate-900 flex items-center justify-center font-mono text-xl text-sky-400"
                    >
                      {keypadBuffer[idx] ? '•' : ''}
                    </div>
                  ))}
                </div>
                <p className="text-xs text-slate-500">Use keypad below and press Enter</p>
              </div>
            )}

            {atmState === 'CARD_LOCKED' && activeAccount && (
              <div className="space-y-4 my-auto text-center">
                <div className="w-11 h-11 rounded-full bg-rose-950 border border-rose-800 flex items-center justify-center mx-auto text-rose-400">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-base font-medium text-white">Card Blocked</p>
                  <p className="text-xs text-slate-400 mt-1 max-w-xs mx-auto">
                    3 consecutive incorrect PIN attempts recorded for {activeAccount.cardNumberMasked}.
                  </p>
                </div>
                <div className="flex justify-center gap-3 pt-2">
                  <button
                    onClick={() => handleUnblockAccount(activeAccount.id)}
                    className="px-3.5 py-2 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 whitespace-nowrap"
                  >
                    Admin Unblock
                  </button>
                  <button
                    onClick={handleEject}
                    className="px-3.5 py-2 rounded-md text-xs font-medium bg-rose-600 hover:bg-rose-500 text-white whitespace-nowrap"
                  >
                    Eject Card
                  </button>
                </div>
              </div>
            )}

            {atmState === 'MAIN_MENU' && activeAccount && (
              <div className="space-y-4 my-auto">
                <div className="flex items-center justify-between text-xs text-slate-400 border-b border-slate-800 pb-2.5">
                  <span>Welcome, {activeAccount.holderName}</span>
                  <span className="font-mono tabular-nums text-slate-200">
                    Bal: ${activeAccount.balance.toLocaleString()}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={() => {
                      setKeypadBuffer('');
                      setScreenNotice(null);
                      setAtmState('WITHDRAW_INPUT');
                    }}
                    className="px-3 py-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <ArrowUpFromLine className="w-4 h-4 shrink-0" />
                    Withdraw Cash
                  </button>
                  <button
                    onClick={() => {
                      setKeypadBuffer('');
                      setScreenNotice(null);
                      setAtmState('DEPOSIT_INPUT');
                    }}
                    className="px-3 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <ArrowDownToLine className="w-4 h-4 shrink-0" />
                    Deposit Funds
                  </button>
                  <button
                    onClick={handleBalanceEnquiry}
                    className="px-3 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <CreditCard className="w-4 h-4 shrink-0" />
                    Balance Enquiry
                  </button>
                  <button
                    onClick={() => {
                      setKeypadBuffer('');
                      setScreenNotice(null);
                      setAtmState('PIN_CHANGE');
                    }}
                    className="px-3 py-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <KeyRound className="w-4 h-4 shrink-0" />
                    Change PIN
                  </button>
                </div>
                <button
                  onClick={handleEject}
                  className="w-full py-2 rounded-md border border-slate-700 hover:bg-slate-800 text-xs text-slate-300 transition-colors"
                >
                  Eject Card
                </button>
              </div>
            )}

            {atmState === 'BALANCE_VIEW' && activeAccount && (
              <div className="space-y-4 my-auto">
                <p className="text-xs text-slate-400">Available Account Balance</p>
                <p className="text-3xl font-mono font-semibold tabular-nums text-white">
                  ${activeAccount.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </p>
                <div className="text-xs text-slate-400 space-y-1 pt-2 border-t border-slate-800">
                  <p>Account: {activeAccount.accountType} ({activeAccount.cardNumberMasked})</p>
                  <p className="tabular-nums">Daily Withdrawals Today: {activeAccount.dailyWithdrawals}</p>
                </div>
                <div className="flex gap-2.5 pt-2">
                  <button
                    onClick={() => setAtmState('MAIN_MENU')}
                    className="flex-1 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white"
                  >
                    Back to Menu
                  </button>
                  <button
                    onClick={handleEject}
                    className="flex-1 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
                  >
                    Eject Card
                  </button>
                </div>
              </div>
            )}

            {atmState === 'WITHDRAW_INPUT' && activeAccount && (
              <div className="space-y-4 my-auto">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium">Withdrawal Amount ($10 multiples)</span>
                  <span
                    className={`font-mono tabular-nums ${
                      isLiveFlagged ? 'text-amber-400' : 'text-emerald-400'
                    }`}
                  >
                    ML Risk: {liveFraudScore.toFixed(3)} {isLiveFlagged ? '▲ Flagged' : '● Normal'}
                  </span>
                </div>
                <div className="px-4 py-3 rounded-lg bg-slate-900 border border-slate-700 font-mono text-2xl tabular-nums text-white flex items-center justify-between">
                  <span className="text-slate-500">$</span>
                  <span>{keypadBuffer || '0'}</span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[40, 100, 200, 800].map((amt) => (
                    <button
                      key={amt}
                      onClick={() => handleWithdrawSubmit(amt)}
                      className="py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-mono tabular-nums text-slate-100"
                    >
                      ${amt}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2.5">
                  <button
                    onClick={() => setAtmState('MAIN_MENU')}
                    className="px-4 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                  >
                    Back
                  </button>
                  <button
                    onClick={() => handleWithdrawSubmit(Number(keypadBuffer))}
                    className="flex-1 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white"
                  >
                    Authorize Withdrawal
                  </button>
                </div>
              </div>
            )}

            {atmState === 'OTP_CHALLENGE' && pendingWithdrawal && (
              <div className="space-y-4 my-auto">
                <div className="flex items-center gap-2 text-amber-400 text-xs font-medium">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Step-Up OTP Required (Score {pendingWithdrawal.score.toFixed(3)})</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Isolation Forest flagged this ${pendingWithdrawal.amount.toLocaleString()} withdrawal as anomalous. Enter the 6-digit verification code to proceed.
                </p>
                <div className="px-3 py-2 rounded-md bg-slate-900 border border-slate-800 flex items-center justify-between text-xs">
                  <span className="text-slate-400">Simulated SMS OTP:</span>
                  <span className="font-mono text-sky-400 font-semibold tracking-wider">
                    {pendingWithdrawal.generatedOtp}
                  </span>
                </div>
                <div className="px-4 py-2.5 rounded-lg bg-slate-900 border border-slate-700 font-mono text-xl tracking-widest text-center text-white">
                  {keypadBuffer || '------'}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setPendingWithdrawal(null);
                      setKeypadBuffer('');
                      setAtmState('MAIN_MENU');
                    }}
                    className="px-3 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                  >
                    Abort
                  </button>
                  <button
                    onClick={() => handleOtpSubmit(keypadBuffer)}
                    className="flex-1 py-2 rounded-md bg-amber-600 hover:bg-amber-500 text-xs font-medium text-white"
                  >
                    Verify OTP & Dispense
                  </button>
                </div>
              </div>
            )}

            {atmState === 'DEPOSIT_INPUT' && (
              <div className="space-y-4 my-auto">
                <p className="text-xs text-slate-300 font-medium">Enter Deposit Amount ($10 multiples)</p>
                <div className="px-4 py-3 rounded-lg bg-slate-900 border border-slate-700 font-mono text-2xl tabular-nums text-white flex items-center justify-between">
                  <span className="text-slate-500">$</span>
                  <span>{keypadBuffer || '0'}</span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[50, 100, 250, 500].map((amt) => (
                    <button
                      key={amt}
                      onClick={() => handleDepositSubmit(amt)}
                      className="py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-mono tabular-nums text-slate-100"
                    >
                      +${amt}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2.5">
                  <button
                    onClick={() => setAtmState('MAIN_MENU')}
                    className="px-4 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                  >
                    Back
                  </button>
                  <button
                    onClick={() => handleDepositSubmit(Number(keypadBuffer))}
                    className="flex-1 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white"
                  >
                    Confirm Deposit
                  </button>
                </div>
              </div>
            )}

            {atmState === 'PIN_CHANGE' && (
              <div className="space-y-4 my-auto text-center">
                <p className="text-sm font-medium text-white">Enter New 4-Digit PIN</p>
                <p className="text-xs text-slate-400">
                  Generates a new random salt and updates SHA-256 digest.
                </p>
                <div className="flex justify-center gap-3">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="w-11 h-12 rounded-md border border-slate-700 bg-slate-900 flex items-center justify-center font-mono text-xl text-sky-400"
                    >
                      {keypadBuffer[idx] ?? ''}
                    </div>
                  ))}
                </div>
                <div className="flex gap-2.5 pt-2">
                  <button
                    onClick={() => setAtmState('MAIN_MENU')}
                    className="px-4 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                  >
                    Back
                  </button>
                  <button
                    onClick={() => void handlePinChangeSubmit(keypadBuffer)}
                    className="flex-1 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white"
                  >
                    Save New PIN
                  </button>
                </div>
              </div>
            )}

            {atmState === 'RECEIPT_EJECT' && lastReceipt && (
              <div className="space-y-4 my-auto">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="text-xs font-medium text-emerald-400">{lastReceipt.title}</span>
                  <span className="text-xs font-mono text-slate-400">{lastReceipt.status}</span>
                </div>
                <div className="space-y-1.5 text-xs font-mono tabular-nums">
                  {lastReceipt.amount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">Amount</span>
                      <span className="text-white">${lastReceipt.amount.toLocaleString()}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-400">New Balance</span>
                    <span className="text-white">${lastReceipt.balanceAfter.toLocaleString()}</span>
                  </div>
                  {lastReceipt.fraudScore > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">Isolation Score</span>
                      <span className="text-sky-400">{lastReceipt.fraudScore.toFixed(4)}</span>
                    </div>
                  )}
                </div>

                {lastReceipt.notes && (
                  <div className="pt-2 border-t border-slate-800">
                    <p className="text-xs text-slate-400 mb-1.5">Dispensed Notes</p>
                    <div className="grid grid-cols-4 gap-2 text-center font-mono text-xs tabular-nums">
                      {([100, 50, 20, 10] as const).map((denom) => (
                        <div key={denom} className="bg-slate-900 border border-slate-800 rounded py-1.5">
                          <span className="text-slate-400">${denom}</span>
                          <span className="text-white block font-semibold">×{lastReceipt.notes?.[denom] ?? 0}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex gap-2.5 pt-1">
                  <button
                    onClick={() => {
                      setScreenNotice(null);
                      setAtmState('MAIN_MENU');
                    }}
                    className="flex-1 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100"
                  >
                    Another Transaction
                  </button>
                  <button
                    onClick={handleEject}
                    className="flex-1 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-medium text-white"
                  >
                    Eject Card
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Physical Numeric Keypad */}
          <div className="mt-5 grid grid-cols-4 gap-2.5">
            {['1', '2', '3'].map((d) => (
              <button
                key={d}
                onClick={() => handleKeypadDigit(d)}
                className="h-11 rounded-lg bg-slate-800 hover:bg-slate-700 active:translate-y-px text-sm font-mono font-medium text-white border border-slate-700 transition-colors"
              >
                {d}
              </button>
            ))}
            <button
              onClick={handleKeypadCancel}
              className="h-11 rounded-lg bg-rose-950/70 hover:bg-rose-900 text-xs font-medium text-rose-200 border border-rose-800/70 transition-colors"
            >
              Cancel
            </button>

            {['4', '5', '6'].map((d) => (
              <button
                key={d}
                onClick={() => handleKeypadDigit(d)}
                className="h-11 rounded-lg bg-slate-800 hover:bg-slate-700 active:translate-y-px text-sm font-mono font-medium text-white border border-slate-700 transition-colors"
              >
                {d}
              </button>
            ))}
            <button
              onClick={() => setKeypadBuffer('')}
              className="h-11 rounded-lg bg-amber-950/60 hover:bg-amber-900 text-xs font-medium text-amber-200 border border-amber-800/70 transition-colors"
            >
              Clear
            </button>

            {['7', '8', '9'].map((d) => (
              <button
                key={d}
                onClick={() => handleKeypadDigit(d)}
                className="h-11 rounded-lg bg-slate-800 hover:bg-slate-700 active:translate-y-px text-sm font-mono font-medium text-white border border-slate-700 transition-colors"
              >
                {d}
              </button>
            ))}
            <button
              onClick={handleKeypadEnter}
              className="row-span-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-xs font-medium text-white border border-emerald-600 transition-colors"
            >
              Enter
            </button>

            <button
              onClick={() => setKeypadBuffer((prev) => prev.slice(0, -1))}
              className="h-11 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 border border-slate-700"
            >
              Del
            </button>
            <button
              onClick={() => handleKeypadDigit('0')}
              className="h-11 rounded-lg bg-slate-800 hover:bg-slate-700 active:translate-y-px text-sm font-mono font-medium text-white border border-slate-700 transition-colors"
            >
              0
            </button>
            <button
              onClick={() => handleKeypadDigit('00')}
              className="h-11 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-mono font-medium text-slate-300 border border-slate-700"
            >
              00
            </button>
          </div>
        </div>

        {/* Right Zone: ML Context, Security Inspector & SQLite Transaction Log (7 cols) */}
        <div className="xl:col-span-7 space-y-6">
          {/* ML Withdrawal Context Sliders */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Live Withdrawal Fraud Context
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Adjust environmental features sent to the Isolation Forest model during withdrawals.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setTxHour(14);
                    setTxDistKm(2.1);
                    setTxMinsSinceLast(320);
                  }}
                  className="px-3 py-1.5 rounded-md text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 whitespace-nowrap"
                >
                  Normal Preset
                </button>
                <button
                  onClick={() => {
                    setTxHour(2);
                    setTxDistKm(68.5);
                    setTxMinsSinceLast(4);
                  }}
                  className="px-3 py-1.5 rounded-md text-xs font-medium bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 whitespace-nowrap"
                >
                  Anomaly Preset (2 AM · 68 km)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-5">
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-slate-600 font-medium">Hour of Day</span>
                  <span className="font-mono tabular-nums text-slate-900">{String(txHour).padStart(2, '0')}:00</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={23}
                  value={txHour}
                  onChange={(e) => setTxHour(Number(e.target.value))}
                  className="w-full accent-sky-600"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-slate-600 font-medium">Distance from Home</span>
                  <span className="font-mono tabular-nums text-slate-900">{txDistKm.toFixed(1)} km</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={0.5}
                  value={txDistKm}
                  onChange={(e) => setTxDistKm(Number(e.target.value))}
                  className="w-full accent-sky-600"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-slate-600 font-medium">Mins Since Last Tx</span>
                  <span className="font-mono tabular-nums text-slate-900">{txMinsSinceLast} min</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={720}
                  value={txMinsSinceLast}
                  onChange={(e) => setTxMinsSinceLast(Number(e.target.value))}
                  className="w-full accent-sky-600"
                />
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                {isLiveFlagged ? (
                  <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
                <span className="text-slate-700">
                  Preview Decision for <span className="font-mono font-medium">${previewFeatures.amount}</span>:{' '}
                  <strong className={isLiveFlagged ? 'text-amber-700' : 'text-emerald-700'}>
                    {isLiveFlagged ? 'OTP Challenge Triggered' : 'Auto-Approved'}
                  </strong>
                </span>
              </div>
              <span className="font-mono tabular-nums text-slate-500">
                Score {liveFraudScore.toFixed(4)} / Threshold {fraudModel.threshold.toFixed(4)}
              </span>
            </div>
          </section>

          {/* Salted SHA-256 & Cassette Inventory */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900">Salted SHA-256 PIN Record</h3>
                {activeAccount?.locked && (
                  <button
                    onClick={() => handleUnblockAccount(activeAccount.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    Unblock
                  </button>
                )}
              </div>
              {activeAccount && (
                <div className="space-y-2.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Active Card</span>
                    <span className="font-mono text-slate-900">{activeAccount.cardNumberMasked}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Salt</span>
                    <span className="font-mono text-slate-900">{activeAccount.salt}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-1">SHA-256 Digest</span>
                    <code className="block p-2 rounded bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-700 break-all">
                      {activeAccount.pinHash}
                    </code>
                  </div>
                  <div className="flex justify-between pt-1">
                    <span className="text-slate-500">Failed Attempts</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {activeAccount.failedAttempts} / 3 ({activeAccount.locked ? 'Locked' : 'Active'})
                    </span>
                  </div>
                </div>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900">ATM Cash Cassettes</h3>
                <button
                  onClick={() => setCassettes({ 100: 60, 50: 100, 20: 250, 10: 200 })}
                  className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refill Optimal Mix
                </button>
              </div>
              <div className="space-y-2.5">
                {([100, 50, 20, 10] as const).map((denom) => {
                  const count = cassettes[denom];
                  const maxCap = denom === 20 ? 300 : 250;
                  const pct = Math.min(100, Math.round((count / maxCap) * 100));
                  return (
                    <div key={denom} className="text-xs">
                      <div className="flex justify-between mb-1 font-mono tabular-nums">
                        <span className="text-slate-600">${denom} Notes</span>
                        <span className="text-slate-900">
                          {count} notes (${(count * denom).toLocaleString()})
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            pct < 20 ? 'bg-rose-500' : 'bg-sky-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Transaction Ledger Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Transaction Ledger</h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {transactions.length} recorded event(s) stored persistently in browser ledger
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                  {(['ALL', 'WITHDRAWAL', 'DEPOSIT', 'FLAGGED'] as const).map((tab) => (
                    <button
                      key={tab}
                      onClick={() => setLedgerFilter(tab)}
                      className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                        ledgerFilter === tab
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab === 'ALL'
                        ? 'All'
                        : tab === 'WITHDRAWAL'
                        ? 'Withdrawals'
                        : tab === 'DEPOSIT'
                        ? 'Deposits'
                        : 'Flagged'}
                    </button>
                  ))}
                </div>
                <button
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
              </div>
            </div>

            {filteredTransactions.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No transactions match this filter yet. Perform an ATM action on the terminal to populate the ledger.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 text-slate-500 bg-slate-50/70">
                      <th className="py-2.5 px-4 font-medium">Time</th>
                      <th className="py-2.5 px-4 font-medium">Type</th>
                      <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                      <th className="py-2.5 px-4 font-medium text-right">ML Score</th>
                      <th className="py-2.5 px-4 font-medium">Outcome</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {filteredTransactions.slice(0, 10).map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                          {tx.timestamp}
                        </td>
                        <td className="py-2.5 px-4 text-slate-900 font-medium whitespace-nowrap">
                          {tx.type.replace('_', ' ')}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-slate-900 whitespace-nowrap">
                          {tx.amount > 0 ? `$${tx.amount.toLocaleString()}` : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-slate-700 whitespace-nowrap">
                          {tx.fraudScore > 0 ? tx.fraudScore.toFixed(3) : '—'}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              tx.status === 'FLAGGED_BLOCKED' || tx.status === 'FAILED_AUTH'
                                ? 'text-rose-700'
                                : tx.status === 'OTP_VERIFIED'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {tx.status.replace('_', ' ')}
                          </span>
                          <span className="text-slate-400 ml-2 hidden sm:inline">· {tx.note}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
