export interface PythonFileSpec {
  filename: string;
  title: string;
  summary: string;
  code: string;
}

export const PYTHON_PROJECT_FILES: PythonFileSpec[] = [
  {
    filename: 'app.py',
    title: 'Streamlit Entry Point (UI)',
    summary: 'Full Streamlit web app combining the ATM state machine, SQLite ledger, Isolation Forest fraud guard, cash forecasting, and queue/RL tabs.',
    code: `import random
import numpy as np
import pandas as pd
import streamlit as st
from sklearn.metrics import precision_score, recall_score, roc_auc_score

from atm import ATMSession
from data_gen import generate_synthetic_atm_data
from db import ATMDatabase
from forecast import forecast_cash_demand
from fraud_model import FEATURES, FraudDetector

st.set_page_config(page_title="Sentinel ATM & ML Lab", layout="wide")


@st.cache_resource
def get_db():
    db = ATMDatabase("atm_ledger.db")
    db.create_account("4532-0000-0000-1048", "Elena Vance", "1234", 4850.0)
    db.create_account("5412-0000-0000-8821", "Marcus Chen", "4321", 12400.0)
    db.create_account("4916-0000-0000-3309", "Priya Nair", "9090", 2650.0)
    return db


@st.cache_resource
def train_fraud_model(n_samples: int = 1200, contamination: float = 0.05):
    df = generate_synthetic_atm_data(n_samples=n_samples, contamination=contamination)
    detector = FraudDetector(contamination=contamination).fit(df)
    preds = (detector.model.predict(df[FEATURES]) == -1).astype(int)
    scores = -detector.model.score_samples(df[FEATURES])
    metrics = {
        "precision": precision_score(df["is_fraud"], preds, zero_division=0),
        "recall": recall_score(df["is_fraud"], preds, zero_division=0),
        "roc_auc": roc_auc_score(df["is_fraud"], scores),
    }
    return detector, df, scores, metrics


db = get_db()

if "atm_state" not in st.session_state:
    st.session_state.atm_state = "CARD_IDLE"
    st.session_state.active_card = None
    st.session_state.pending_otp = None
    st.session_state.pending_amount = 0.0

st.title("Sentinel ATM & ML Lab")
st.caption("Streamlit Deployment · Salted SHA-256 · SQLite · Isolation Forest · Holt-Winters")

tab_atm, tab_fraud, tab_forecast, tab_queue = st.tabs(
    ["ATM Simulator", "Fraud Model", "Cash Forecast", "Queue & RL"]
)

with tab_fraud:
    col_ctrl1, col_ctrl2 = st.columns(2)
    n_samples = col_ctrl1.slider("Synthetic Transactions", 400, 3000, 1200, step=200)
    contamination = col_ctrl2.slider("Contamination Rate", 0.01, 0.12, 0.05, step=0.01)

    detector, df_syn, scores, metrics = train_fraud_model(n_samples, contamination)

    m1, m2, m3 = st.columns(3)
    m1.metric("ROC-AUC", f"{metrics['roc_auc']:.3f}")
    m2.metric("Precision", f"{metrics['precision'] * 100:.1f}%")
    m3.metric("Recall", f"{metrics['recall'] * 100:.1f}%")

    df_plot = df_syn.copy()
    df_plot["anomaly_score"] = scores
    st.scatter_chart(df_plot, x="dist_km", y="amount", color="is_fraud")

with tab_atm:
    left, right = st.columns([1, 1.3], gap="large")

    with left:
        st.subheader("ATM Terminal")
        state = st.session_state.atm_state

        if state == "CARD_IDLE":
            card_choice = st.selectbox(
                "Select Synthetic Card",
                [
                    "4532-0000-0000-1048",
                    "5412-0000-0000-8821",
                    "4916-0000-0000-3309",
                ],
            )
            st.caption("Demo PINs: 1234 (1048), 4321 (8821), 9090 (3309)")
            if st.button("Insert Card", type="primary", use_container_width=True):
                acc = db.get_account(card_choice)
                st.session_state.active_card = card_choice
                st.session_state.atm_state = "CARD_LOCKED" if acc["locked"] else "PIN_ENTRY"
                st.rerun()

        elif state == "PIN_ENTRY":
            acc = db.get_account(st.session_state.active_card)
            st.info(f"Card: {acc['card_no']} | Failed Attempts: {acc['failed_attempts']}/3")
            pin_in = st.text_input("Enter 4-digit PIN", type="password", max_chars=4)
            c1, c2 = st.columns(2)
            if c1.button("Verify PIN", type="primary", use_container_width=True):
                if db.verify_pin(acc["card_no"], pin_in):
                    st.session_state.atm_state = "MAIN_MENU"
                else:
                    updated = db.get_account(acc["card_no"])
                    if updated["locked"]:
                        st.session_state.atm_state = "CARD_LOCKED"
                    else:
                        st.error("Incorrect PIN.")
                st.rerun()
            if c2.button("Eject Card", use_container_width=True):
                st.session_state.atm_state = "CARD_IDLE"
                st.rerun()

        elif state == "CARD_LOCKED":
            st.error("Card blocked after 3 failed PIN attempts.")
            if st.button("Eject Card", use_container_width=True):
                st.session_state.atm_state = "CARD_IDLE"
                st.rerun()

        elif state == "MAIN_MENU":
            acc = db.get_account(st.session_state.active_card)
            st.success(f"Welcome, {acc['holder_name']} · Balance: \${acc['balance']:,.2f}")

            action = st.radio(
                "Select Operation",
                ["Withdraw Cash", "Deposit Funds", "Change PIN"],
                horizontal=True,
            )

            if action == "Withdraw Cash":
                amt = st.number_input("Amount (\$10 multiples)", min_value=10, max_value=2500, value=200, step=10)
                if st.button("Withdraw", type="primary", use_container_width=True):
                    session = ATMSession(db, detector)
                    session.current_card = acc["card_no"]
                    res = session.withdraw(
                        amt,
                        st.session_state.get("ctx_hour", 14),
                        st.session_state.get("ctx_dist", 2.4),
                        st.session_state.get("ctx_mins", 240),
                    )
                    if res["status"] == "OTP_REQUIRED":
                        st.session_state.pending_otp = res["otp_challenge"]
                        st.session_state.pending_amount = amt
                        st.session_state.atm_state = "OTP_CHALLENGE"
                        st.rerun()
                    elif res["status"] == "COMPLETED":
                        st.success(f"Dispensed \${amt:,.2f}. New balance: \${res['balance']:,.2f}")
                    else:
                        st.error(res["reason"])

            elif action == "Deposit Funds":
                dep = st.number_input("Deposit Amount", min_value=10, max_value=5000, value=100, step=10)
                if st.button("Confirm Deposit", type="primary", use_container_width=True):
                    new_bal = db.update_balance(acc["card_no"], float(dep))
                    db.log_transaction(acc["card_no"], "DEPOSIT", float(dep), new_bal, 0.1, "COMPLETED")
                    st.success(f"Deposited \${dep:,.2f}. New balance: \${new_bal:,.2f}")

            elif action == "Change PIN":
                new_pin = st.text_input("New 4-digit PIN", type="password", max_chars=4)
                if st.button("Update PIN", type="primary", use_container_width=True):
                    if len(new_pin) == 4 and new_pin.isdigit():
                        db.change_pin(acc["card_no"], new_pin)
                        st.success("PIN updated with a new cryptographic salt.")
                    else:
                        st.warning("Enter 4 numeric digits.")

            if st.button("Eject Card", use_container_width=True):
                st.session_state.atm_state = "CARD_IDLE"
                st.rerun()

        elif state == "OTP_CHALLENGE":
            st.warning(f"Anomaly detected! Simulated SMS OTP: {st.session_state.pending_otp}")
            otp_in = st.text_input("Enter 6-digit OTP", max_chars=6)
            if st.button("Verify OTP & Dispense", type="primary", use_container_width=True):
                acc = db.get_account(st.session_state.active_card)
                if otp_in == st.session_state.pending_otp:
                    new_bal = db.update_balance(acc["card_no"], -float(st.session_state.pending_amount))
                    db.log_transaction(acc["card_no"], "WITHDRAWAL", float(st.session_state.pending_amount), new_bal, 0.72, "OTP_VERIFIED")
                    st.session_state.atm_state = "MAIN_MENU"
                    st.rerun()
                else:
                    db.log_transaction(acc["card_no"], "BLOCKED", float(st.session_state.pending_amount), acc["balance"], 0.72, "FLAGGED_BLOCKED")
                    st.session_state.atm_state = "MAIN_MENU"
                    st.error("Invalid OTP. Transaction blocked.")
                    st.rerun()

    with right:
        st.subheader("Live ML Context & SQLite Ledger")
        c1, c2, c3 = st.columns(3)
        st.session_state.ctx_hour = c1.slider("Hour of Day", 0, 23, 14)
        st.session_state.ctx_dist = c2.slider("Distance (km)", 0.0, 120.0, 2.4)
        st.session_state.ctx_mins = c3.slider("Mins Since Last Tx", 1, 720, 240)

        rows = db.conn.execute("SELECT timestamp, card_no, tx_type, amount, balance_after, fraud_score, status FROM transactions ORDER BY id DESC LIMIT 15").fetchall()
        if rows:
            st.dataframe([dict(r) for r in rows], use_container_width=True)
        else:
            st.info("No transactions logged yet. Perform an ATM action on the left.")

with tab_forecast:
    horizon = st.slider("Forecast Horizon (Days)", 7, 28, 14)
    days = pd.date_range("2026-01-01", periods=42, freq="D")
    rng = np.random.default_rng(7)
    base = 8200 + np.arange(42) * 40
    weekend = np.where(days.dayofweek >= 5, 1.32, 0.94)
    history = pd.Series(np.round(base * weekend * rng.uniform(0.92, 1.08, 42), 0), index=days)
    fc = forecast_cash_demand(history, horizon)
    combined = pd.DataFrame({"Historical": history, "Forecast": fc})
    st.line_chart(combined)

with tab_queue:
    lam = st.slider("Arrival Rate (customers/hr)", 6, 34, 18)
    mu = st.slider("Service Rate (tx/hr)", 12, 40, 24)
    rho = lam / mu
    avg_wait = (rho / (mu * (1 - rho))) * 60 if rho < 1 else float("inf")
    q1, q2 = st.columns(2)
    q1.metric("Queue Utilization (rho)", f"{rho:.2f}", delta="Congested" if rho >= 0.9 else "Nominal")
    q2.metric("Expected M/M/1 Wait", f"{avg_wait:.2f} min" if rho < 1 else "Unstable (rho >= 1)")

    rng_q = np.random.default_rng(42)
    t, server_free, waits = 0.0, 0.0, []
    while t < 480:
        t += rng_q.exponential(60.0 / lam)
        if t >= 480:
            break
        start = max(t, server_free)
        waits.append(start - t)
        server_free = start + rng_q.exponential(60.0 / mu)
    st.bar_chart(pd.DataFrame({"Wait (mins)": waits}))
`,
  },
  {
    filename: 'atm.py',
    title: 'Core ATM State Machine',
    summary: 'Implements card insertion, salted SHA-256 PIN verification, 3-attempt lock, OTP challenge on ML fraud flags, and SQLite logging.',
    code: `import random
from db import ATMDatabase
from fraud_model import FraudDetector

class ATMSession:
    def __init__(self, db: ATMDatabase, detector: FraudDetector):
        self.db = db
        self.detector = detector
        self.state = "CARD_IDLE"
        self.current_card = None

    def insert_card(self, card_no: str) -> str:
        account = self.db.get_account(card_no)
        if not account:
            return "ERROR: Card not recognized."
        if account["locked"]:
            self.state = "CARD_LOCKED"
            return "LOCKED: Card blocked after 3 failed PIN attempts."
        self.current_card = card_no
        self.state = "PIN_ENTRY"
        return "PIN_ENTRY: Please enter your 4-digit PIN."

    def verify_pin(self, pin: str) -> bool:
        ok = self.db.verify_pin(self.current_card, pin)
        if ok:
            self.state = "MAIN_MENU"
            return True
        account = self.db.get_account(self.current_card)
        if account["locked"]:
            self.state = "CARD_LOCKED"
        return False

    def withdraw(self, amount: float, hour: int, dist_km: float, mins_since_last: int):
        account = self.db.get_account(self.current_card)
        if amount <= 0 or amount > account["balance"]:
            return {"status": "FAILED", "reason": "Insufficient balance"}

        features = [[amount, hour, dist_km, mins_since_last, account["daily_withdrawals"] + 1]]
        is_anomaly, score = self.detector.predict(features)

        if is_anomaly:
            otp = f"{random.randint(100000, 999999)}"
            return {
                "status": "OTP_REQUIRED",
                "score": score,
                "otp_challenge": otp,
                "reason": "Flagged by IsolationForest anomaly detector"
            }

        new_bal = self.db.update_balance(self.current_card, -amount)
        self.db.log_transaction(self.current_card, "WITHDRAWAL", amount, new_bal, score, "COMPLETED")
        return {"status": "COMPLETED", "balance": new_bal, "score": score}
`,
  },
  {
    filename: 'db.py',
    title: 'Salted SHA-256 & SQLite Storage',
    summary: 'Manages persistent account records, per-card cryptographic salts, 3-strike lockouts, and immutable transaction logs.',
    code: `import hashlib
import os
import sqlite3
from datetime import datetime

class ATMDatabase:
    def __init__(self, db_path: str = "atm_ledger.db"):
        self.conn = sqlite3.connect(db_path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self):
        cur = self.conn.cursor()
        cur.execute("""
            CREATE TABLE IF NOT EXISTS accounts (
                card_no TEXT PRIMARY KEY,
                holder_name TEXT NOT NULL,
                salt TEXT NOT NULL,
                pin_hash TEXT NOT NULL,
                balance REAL NOT NULL DEFAULT 0.0,
                failed_attempts INTEGER NOT NULL DEFAULT 0,
                locked INTEGER NOT NULL DEFAULT 0,
                daily_withdrawals INTEGER NOT NULL DEFAULT 0
            )
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS transactions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                card_no TEXT NOT NULL,
                tx_type TEXT NOT NULL,
                amount REAL NOT NULL,
                balance_after REAL NOT NULL,
                fraud_score REAL NOT NULL,
                status TEXT NOT NULL
            )
        """)
        self.conn.commit()

    @staticmethod
    def hash_pin(pin: str, salt: str) -> str:
        return hashlib.sha256(f"{salt}:{pin}".encode("utf-8")).hexdigest()

    def create_account(self, card_no: str, holder: str, pin: str, balance: float):
        salt = os.urandom(8).hex()
        pin_hash = self.hash_pin(pin, salt)
        self.conn.execute(
            "INSERT OR IGNORE INTO accounts VALUES (?, ?, ?, ?, ?, 0, 0, 0)",
            (card_no, holder, salt, pin_hash, balance),
        )
        self.conn.commit()

    def verify_pin(self, card_no: str, pin: str) -> bool:
        acc = self.get_account(card_no)
        if not acc or acc["locked"]:
            return False
        if self.hash_pin(pin, acc["salt"]) == acc["pin_hash"]:
            self.conn.execute("UPDATE accounts SET failed_attempts = 0 WHERE card_no = ?", (card_no,))
            self.conn.commit()
            return True
        attempts = acc["failed_attempts"] + 1
        locked = 1 if attempts >= 3 else 0
        self.conn.execute(
            "UPDATE accounts SET failed_attempts = ?, locked = ? WHERE card_no = ?",
            (attempts, locked, card_no),
        )
        self.conn.commit()
        return False

    def get_account(self, card_no: str):
        row = self.conn.execute("SELECT * FROM accounts WHERE card_no = ?", (card_no,)).fetchone()
        return dict(row) if row else None

    def update_balance(self, card_no: str, delta: float) -> float:
        acc = self.get_account(card_no)
        new_bal = round(acc["balance"] + delta, 2)
        inc = 1 if delta < 0 else 0
        self.conn.execute(
            "UPDATE accounts SET balance = ?, daily_withdrawals = daily_withdrawals + ? WHERE card_no = ?",
            (new_bal, inc, card_no),
        )
        self.conn.commit()
        return new_bal

    def log_transaction(self, card_no: str, tx_type: str, amount: float, bal: float, score: float, status: str):
        self.conn.execute(
            "INSERT INTO transactions (timestamp, card_no, tx_type, amount, balance_after, fraud_score, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (datetime.utcnow().isoformat(), card_no, tx_type, amount, bal, score, status),
        )
        self.conn.commit()

    def change_pin(self, card_no: str, new_pin: str):
        new_salt = os.urandom(8).hex()
        new_hash = self.hash_pin(new_pin, new_salt)
        self.conn.execute(
            "UPDATE accounts SET salt = ?, pin_hash = ? WHERE card_no = ?",
            (new_salt, new_hash, card_no),
        )
        self.conn.commit()
`,
  },
  {
    filename: 'data_gen.py',
    title: 'Synthetic Transaction Generator',
    summary: 'Generates realistic normal withdrawals and injected anomaly clusters (late-night high-distance spikes) without real card data.',
    code: `import numpy as np
import pandas as pd

def generate_synthetic_atm_data(n_samples: int = 2000, contamination: float = 0.05, seed: int = 42) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    n_fraud = int(n_samples * contamination)
    n_normal = n_samples - n_fraud

    normal = pd.DataFrame({
        "amount": np.clip(np.round(rng.exponential(140, n_normal), -1), 20, 800),
        "hour": np.clip(np.round(rng.normal(14, 4.2, n_normal)), 0, 23).astype(int),
        "dist_km": np.round(np.clip(rng.exponential(3.2, n_normal), 0, 28), 1),
        "mins_since_last": np.round(np.clip(rng.exponential(360, n_normal), 15, 1440)).astype(int),
        "daily_withdrawals": rng.integers(1, 4, size=n_normal),
        "is_fraud": 0,
    })

    fraud = pd.DataFrame({
        "amount": np.round(rng.uniform(550, 2200, n_fraud), -1),
        "hour": rng.choice([0, 1, 2, 3, 4, 23], size=n_fraud),
        "dist_km": np.round(22 + rng.exponential(48, n_fraud), 1),
        "mins_since_last": rng.integers(1, 15, size=n_fraud),
        "daily_withdrawals": rng.integers(4, 9, size=n_fraud),
        "is_fraud": 1,
    })

    df = pd.concat([normal, fraud], ignore_index=True).sample(frac=1, random_state=seed).reset_index(drop=True)
    return df
`,
  },
  {
    filename: 'fraud_model.py',
    title: 'Isolation Forest Fraud Detector',
    summary: 'Trains scikit-learn IsolationForest and evaluates Precision, Recall, and ROC-AUC on synthetic imbalanced ATM data.',
    code: `from sklearn.ensemble import IsolationForest
from sklearn.metrics import classification_report, roc_auc_score
from data_gen import generate_synthetic_atm_data

FEATURES = ["amount", "hour", "dist_km", "mins_since_last", "daily_withdrawals"]

class FraudDetector:
    def __init__(self, contamination: float = 0.05):
        self.model = IsolationForest(
            n_estimators=150,
            contamination=contamination,
            random_state=42,
        )

    def fit(self, df):
        self.model.fit(df[FEATURES])
        return self

    def predict(self, X):
        pred = self.model.predict(X)[0]  # -1 = anomaly, 1 = normal
        raw_score = -self.model.score_samples(X)[0]
        return pred == -1, round(float(raw_score), 4)

if __name__ == "__main__":
    df = generate_synthetic_atm_data(2000, contamination=0.05)
    detector = FraudDetector(contamination=0.05).fit(df)
    preds = (detector.model.predict(df[FEATURES]) == -1).astype(int)
    scores = -detector.model.score_samples(df[FEATURES])

    print(classification_report(df["is_fraud"], preds, digits=3))
    print("ROC-AUC:", round(roc_auc_score(df["is_fraud"], scores), 4))
`,
  },
  {
    filename: 'forecast.py',
    title: 'Cash Demand Forecasting',
    summary: 'Holt-Winters seasonal demand forecasting for cash replenishment planning.',
    code: `import numpy as np
import pandas as pd
from statsmodels.tsa.holtwinters import ExponentialSmoothing

def forecast_cash_demand(daily_totals: pd.Series, horizon: int = 14) -> pd.Series:
    model = ExponentialSmoothing(
        daily_totals,
        trend="add",
        seasonal="mul",
        seasonal_periods=7,
    ).fit(optimized=True)
    return model.forecast(horizon).round(2)
`,
  },
  {
    filename: 'requirements.txt',
    title: 'Streamlit & ML Dependencies',
    summary: 'Pinned dependencies for Streamlit Community Cloud and local Python execution.',
    code: `streamlit>=1.38.0
numpy>=1.26.0
pandas>=2.2.0
scikit-learn>=1.5.0
statsmodels>=0.14.2
simpy>=4.1.1
gymnasium>=0.29.1
`,
  },
  {
    filename: 'README.md',
    title: 'Streamlit Deployment Guide',
    summary: 'Step-by-step instructions for running locally or deploying to Streamlit Community Cloud.',
    code: `# Sentinel ATM & ML Lab (Streamlit)

## Run Locally
\`\`\`bash
pip install -r requirements.txt
streamlit run app.py
\`\`\`

## Deploy to Streamlit Community Cloud
1. Push all files (\`app.py\`, \`atm.py\`, \`db.py\`, \`data_gen.py\`, \`fraud_model.py\`, \`forecast.py\`, \`requirements.txt\`) to a GitHub repository.
2. Go to https://share.streamlit.io and sign in with GitHub.
3. Click **New app**, select your repository and branch, and set **Main file path** to \`app.py\`.
4. Click **Deploy**.
`,
  },
];
