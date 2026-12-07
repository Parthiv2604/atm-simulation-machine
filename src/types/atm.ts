export type AtmState =
  | 'CARD_IDLE'
  | 'PIN_ENTRY'
  | 'CARD_LOCKED'
  | 'MAIN_MENU'
  | 'BALANCE_VIEW'
  | 'WITHDRAW_INPUT'
  | 'OTP_CHALLENGE'
  | 'DEPOSIT_INPUT'
  | 'PIN_CHANGE'
  | 'RECEIPT_EJECT';

export type TransactionType =
  | 'WITHDRAWAL'
  | 'DEPOSIT'
  | 'BALANCE_ENQUIRY'
  | 'PIN_CHANGE'
  | 'BLOCKED_ATTEMPT';

export type TransactionStatus = 'COMPLETED' | 'OTP_VERIFIED' | 'FLAGGED_BLOCKED' | 'FAILED_AUTH';

export interface AccountRecord {
  id: string;
  cardNumberMasked: string;
  holderName: string;
  accountType: 'Checking' | 'Savings';
  salt: string;
  pinHash: string;
  demoPinHint: string;
  balance: number;
  failedAttempts: number;
  locked: boolean;
  dailyWithdrawals: number;
}

export interface TransactionRecord {
  id: string;
  timestamp: string;
  accountId: string;
  cardNumberMasked: string;
  type: TransactionType;
  amount: number;
  balanceAfter: number;
  status: TransactionStatus;
  fraudScore: number;
  hour: number;
  distKm: number;
  minsSinceLast: number;
  note: string;
}

export interface AtmCassettes {
  100: number;
  50: number;
  20: number;
  10: number;
}

export interface FraudFeatures {
  amount: number;
  hour: number;
  distKm: number;
  minsSinceLast: number;
  dailyWithdrawals: number;
}

export interface SyntheticTransaction extends FraudFeatures {
  id: number;
  isActualFraud: boolean;
  anomalyScore: number;
  predictedFraud: boolean;
}

export interface RocPoint {
  fpr: number;
  tpr: number;
  threshold: number;
}

export interface FraudModelMetrics {
  precision: number;
  recall: number;
  f1: number;
  rocAuc: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  threshold: number;
  rocCurve: RocPoint[];
}

export interface DemandPoint {
  day: number;
  label: string;
  actual: number | null;
  forecast: number;
  lower: number;
  upper: number;
  refillRecommended: boolean;
}

export interface ForecastSummary {
  series: DemandPoint[];
  mae: number;
  rmse: number;
  next7DayTotal: number;
  recommendedRefillDay: string;
}

export interface QLearningResult {
  episodeRewards: number[];
  qTable: {
    stateLabel: string;
    actionHold: number;
    actionPartialRefill: number;
    actionFullRefill: number;
    bestAction: string;
  }[];
  stockoutRateBefore: number;
  stockoutRateAfter: number;
  optimalMix: Record<100 | 50 | 20 | 10, number>;
}

export interface QueueSimResult {
  customersServed: number;
  avgWaitMins: number;
  maxWaitMins: number;
  utilizationRho: number;
  theoreticalWaitMins: number;
  hourlyBuckets: {
    hourLabel: string;
    arrivals: number;
    avgQueueLength: number;
    avgWaitMins: number;
  }[];
  waitDistribution: {
    bucket: string;
    count: number;
  }[];
}
