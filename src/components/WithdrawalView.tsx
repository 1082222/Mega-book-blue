import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Building2, Check, Loader2, ShieldCheck, Smartphone } from 'lucide-react';
import { apiRequest, createIdempotencyKey } from '../lib/api';
import {
  formatPoints,
  formatRupees,
  validateBankWithdrawal,
  validateUpiWithdrawal,
} from '../lib/exchangeEngine';
import { MegaBookLogo } from './MegaBookLogo';
import type { WalletRecord, WithdrawalMethod, WithdrawalRequest } from '../shared/types';

interface WithdrawalViewProps {
  wallet: WalletRecord;
  withdrawals: WithdrawalRequest[];
  limits: {
    minWithdrawal: number;
    maxWithdrawal: number;
    demoModeOnly: boolean;
  };
  onBack: () => void;
  onWalletUpdated: (wallet: WalletRecord) => void;
  onRefreshWallet: () => Promise<void>;
}

interface SuccessReceipt {
  transactionId: string;
  reference: string;
  amount: number;
  method: WithdrawalMethod;
  maskedDestination: string;
  isSimulatedDemo: boolean;
}

export function WithdrawalView({
  wallet,
  withdrawals,
  limits,
  onBack,
  onWalletUpdated,
  onRefreshWallet,
}: WithdrawalViewProps) {
  const [method, setMethod] = useState<WithdrawalMethod>('UPI');
  const [upiId, setUpiId] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [amountText, setAmountText] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Payment flow states: 'form' | 'processing' | 'success'
  const [stage, setStage] = useState<'form' | 'processing' | 'success'>('form');
  const [receipt, setReceipt] = useState<SuccessReceipt | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const amount = Number(amountText);

    if (method === 'UPI') {
      const check = validateUpiWithdrawal({
        upiId,
        amount,
        availableBalance: wallet.availableBalance,
        minWithdrawal: limits.minWithdrawal,
        maxWithdrawal: limits.maxWithdrawal,
      });
      if (!check.valid) {
        setError(check.error || 'Please check your UPI details.');
        return;
      }
    } else {
      const check = validateBankWithdrawal({
        accountHolderName,
        bankName,
        accountNumber,
        ifscCode,
        amount,
        availableBalance: wallet.availableBalance,
        minWithdrawal: limits.minWithdrawal,
        maxWithdrawal: limits.maxWithdrawal,
      });
      if (!check.valid) {
        setError(check.error || 'Please check your bank details.');
        return;
      }
    }

    try {
      const created = await apiRequest<{
        withdrawal: {
          id: string;
          transactionId: string;
          method: WithdrawalMethod;
          amount: number;
          reference: string;
          maskedDestination: string;
          isSimulatedDemo: boolean;
        };
        wallet: WalletRecord;
      }>('/api/withdrawals', {
        method: 'POST',
        body:
          method === 'UPI'
            ? {
                method: 'UPI',
                upiId: upiId.trim(),
                amount,
                idempotencyKey: createIdempotencyKey('wd'),
              }
            : {
                method: 'BANK',
                accountHolderName: accountHolderName.trim(),
                bankName: bankName.trim(),
                accountNumber: accountNumber.replace(/\s+/g, ''),
                ifscCode: ifscCode.trim().toUpperCase(),
                amount,
                idempotencyKey: createIdempotencyKey('wd'),
              },
      });

      onWalletUpdated(created.wallet);
      setStage('processing');

      // 3-second processing animation followed by verified server confirmation
      await new Promise((resolve) => setTimeout(resolve, 3000));

      const verified = await apiRequest<{
        withdrawal: {
          id: string;
          transactionId: string;
          method: WithdrawalMethod;
          amount: number;
          status: string;
          reference: string;
          maskedDestination: string;
          isSimulatedDemo: boolean;
          verified: boolean;
        };
      }>(`/api/withdrawals/${created.withdrawal.id}/verify`, {
        method: 'POST',
      });

      await onRefreshWallet();

      if (verified.withdrawal.verified) {
        setReceipt({
          transactionId: verified.withdrawal.transactionId,
          reference: verified.withdrawal.reference,
          amount: verified.withdrawal.amount,
          method: verified.withdrawal.method,
          maskedDestination: verified.withdrawal.maskedDestination,
          isSimulatedDemo: verified.withdrawal.isSimulatedDemo,
        });
        setStage('success');
        setAmountText('');
      } else {
        setStage('form');
        setError('Withdrawal recorded and awaiting manual verification.');
      }
    } catch (err) {
      setStage('form');
      setError(err instanceof Error ? err.message : 'Unable to process withdrawal.');
    }
  };

  // Stage 2: 3-Second UPI-Inspired Processing Animation
  if (stage === 'processing') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-md mx-auto my-6">
        <div className="flex justify-center mb-5">
          <MegaBookLogo variant="compact" />
        </div>
        <div className="w-20 h-20 rounded-full bg-emerald-50 border-2 border-[#0B8A4E]/20 flex items-center justify-center mx-auto">
          <Loader2 className="w-10 h-10 text-[#0B8A4E] animate-spin" />
        </div>
        <h2 className="text-xl font-bold text-[#111827] mt-5">Processing Withdrawal</h2>
        <p className="text-sm text-slate-600 mt-1.5">
          Verifying {method} withdrawal confirmation with server...
        </p>
        <div className="mt-5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
          <motion.div
            initial={{ width: '0%' }}
            animate={{ width: '100%' }}
            transition={{ duration: 2.9, ease: 'easeInOut' }}
            className="h-full bg-[#0B8A4E]"
          />
        </div>
      </div>
    );
  }

  // Stage 3: Verified Payment Success Screen (Animated Green Tick)
  if (stage === 'success' && receipt) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden max-w-md mx-auto my-4 shadow-sm">
        <div className="bg-[#0B8A4E] px-6 py-8 text-center text-white">
          <motion.div
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 18 }}
            className="w-20 h-20 rounded-full bg-white text-[#0B8A4E] flex items-center justify-center mx-auto shadow-md"
          >
            <Check className="w-11 h-11 stroke-[3]" />
          </motion.div>

          <h1 className="text-xl font-extrabold tracking-tight mt-4">
            WITHDRAWAL SUCCESSFUL
          </h1>
          <p className="text-xs font-semibold text-emerald-100 mt-1">
            Verified Transaction Confirmation · 1 PTS = ₹1
          </p>

          <div className="font-mono text-3xl font-bold tabular-nums mt-4">
            {formatRupees(receipt.amount)}
          </div>
          <div className="font-mono text-xs text-emerald-100 tabular-nums mt-1">
            {formatPoints(receipt.amount)} PTS
          </div>
        </div>

        <div className="p-6 space-y-3 text-sm">
          <div className="flex items-center justify-between py-2 border-b border-slate-100">
            <span className="text-slate-500">Transaction ID</span>
            <span className="font-mono font-bold text-[#111827]">{receipt.transactionId}</span>
          </div>
          <div className="flex items-center justify-between py-2 border-b border-slate-100">
            <span className="text-slate-500">Payment Reference</span>
            <span className="font-mono font-semibold text-[#111827]">{receipt.reference}</span>
          </div>
          <div className="flex items-center justify-between py-2 border-b border-slate-100">
            <span className="text-slate-500">Method</span>
            <span className="font-semibold text-[#111827]">{receipt.method}</span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-slate-500">Destination</span>
            <span className="font-mono text-xs font-semibold text-[#111827]">
              {receipt.maskedDestination}
            </span>
          </div>

          <div className="pt-4 flex gap-2.5">
            <button
              type="button"
              onClick={() => setStage('form')}
              className="flex-1 h-11 rounded-xl border border-slate-300 text-sm font-semibold text-[#111827] hover:bg-slate-50"
            >
              New Withdrawal
            </button>
            <button
              type="button"
              onClick={onBack}
              className="flex-1 h-11 rounded-xl bg-[#0B1C33] hover:bg-[#132B4C] text-white text-sm font-semibold"
            >
              Back to Wallet
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1B4D89] hover:text-[#143A68] min-h-[40px]"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Wallet
          </button>
          <span className="text-xs font-mono font-semibold text-[#0B8A4E]">1 PTS = ₹1</span>
        </div>

        <h1 className="text-xl font-bold text-[#111827]">Withdrawal Request</h1>
        <p className="text-xs text-slate-600 mt-1">
          Submit a UPI or Bank withdrawal directly from your unified wallet (1 PTS = ₹1).
        </p>

        {/* Balance & Admin Configured Limits */}
        <div className="grid grid-cols-3 gap-2.5 mt-4 p-3.5 rounded-xl bg-[#F3F5F8] text-xs">
          <div>
            <div className="text-slate-500">Available Balance</div>
            <div className="font-mono font-bold text-sm text-[#0B1C33] tabular-nums mt-0.5">
              {formatRupees(wallet.availableBalance)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Min Withdrawal</div>
            <div className="font-mono font-bold text-sm text-[#111827] tabular-nums mt-0.5">
              ₹{limits.minWithdrawal.toLocaleString('en-IN')}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Max Withdrawal</div>
            <div className="font-mono font-bold text-sm text-[#111827] tabular-nums mt-0.5">
              ₹{limits.maxWithdrawal.toLocaleString('en-IN')}
            </div>
          </div>
        </div>

        {/* Payment Method Selector */}
        <div className="grid grid-cols-2 gap-2.5 mt-4">
          <button
            type="button"
            onClick={() => {
              setMethod('UPI');
              setError(null);
            }}
            className={`min-h-[48px] px-4 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
              method === 'UPI'
                ? 'bg-[#0B1C33] text-white border-[#0B1C33]'
                : 'bg-white text-[#111827] border-slate-200 hover:border-slate-300'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            UPI Withdrawal
          </button>
          <button
            type="button"
            onClick={() => {
              setMethod('BANK');
              setError(null);
            }}
            className={`min-h-[48px] px-4 rounded-xl border text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
              method === 'BANK'
                ? 'bg-[#0B1C33] text-white border-[#0B1C33]'
                : 'bg-white text-[#111827] border-slate-200 hover:border-slate-300'
            }`}
          >
            <Building2 className="w-4 h-4" />
            Bank Withdrawal
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="text-xs font-medium text-slate-600">
            Selected Payment Method:{' '}
            <span className="font-bold text-[#111827]">
              {method === 'UPI' ? 'UPI Withdrawal' : 'Bank Account Transfer'}
            </span>
          </div>

          {method === 'UPI' ? (
            <div>
              <label htmlFor="wd-upi" className="block text-sm font-medium text-[#111827] mb-1">
                UPI ID / UPI Number
              </label>
              <input
                id="wd-upi"
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="e.g., player@okaxis or 9876543210"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm text-[#111827] focus:outline-none focus:border-[#1B4D89]"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="wd-holder" className="block text-sm font-medium text-[#111827] mb-1">
                  Account Holder Name
                </label>
                <input
                  id="wd-holder"
                  type="text"
                  value={accountHolderName}
                  onChange={(e) => setAccountHolderName(e.target.value)}
                  placeholder="Full account holder name"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm text-[#111827] focus:outline-none focus:border-[#1B4D89]"
                />
              </div>
              <div>
                <label htmlFor="wd-bank" className="block text-sm font-medium text-[#111827] mb-1">
                  Bank Name
                </label>
                <input
                  id="wd-bank"
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g., State Bank of India"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm text-[#111827] focus:outline-none focus:border-[#1B4D89]"
                />
              </div>
              <div>
                <label htmlFor="wd-account" className="block text-sm font-medium text-[#111827] mb-1">
                  Account Number
                </label>
                <input
                  id="wd-account"
                  type="text"
                  inputMode="numeric"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 18))}
                  placeholder="9 to 18 digits"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 font-mono text-sm text-[#111827] tabular-nums focus:outline-none focus:border-[#1B4D89]"
                />
              </div>
              <div>
                <label htmlFor="wd-ifsc" className="block text-sm font-medium text-[#111827] mb-1">
                  IFSC Code
                </label>
                <input
                  id="wd-ifsc"
                  type="text"
                  maxLength={11}
                  value={ifscCode}
                  onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                  placeholder="e.g., SBIN0001234"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 font-mono text-sm text-[#111827] uppercase focus:outline-none focus:border-[#1B4D89]"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="wd-amount" className="block text-sm font-medium text-[#111827] mb-1">
              Withdrawal Amount (₹ / PTS · 1 PTS = ₹1)
            </label>
            <input
              id="wd-amount"
              type="number"
              min={limits.minWithdrawal}
              max={Math.min(limits.maxWithdrawal, wallet.availableBalance)}
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              placeholder={`Between ₹${limits.minWithdrawal} and ₹${limits.maxWithdrawal}`}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 font-mono font-semibold text-sm text-[#111827] tabular-nums focus:outline-none focus:border-[#1B4D89]"
            />
          </div>

          {error && (
            <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="w-full h-12 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] text-white font-semibold text-sm transition-colors"
          >
            Confirm Withdrawal
          </button>

          <div className="flex items-center gap-2 text-xs text-slate-500 pt-1">
            <ShieldCheck className="w-4 h-4 text-[#0B8A4E] shrink-0" />
            <span>Sensitive UPI and Bank numbers are automatically masked in your history.</span>
          </div>
        </form>
      </div>

      {/* Masked User Withdrawal History */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#111827]">Withdrawal History (Masked)</h2>
          <span className="text-xs text-slate-500 tabular-nums">{withdrawals.length} Requests</span>
        </div>
        {withdrawals.length === 0 ? (
          <div className="p-5 text-center text-sm text-slate-500">
            No withdrawal requests submitted yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {withdrawals.map((wd) => (
              <div key={wd.id} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#111827] truncate">
                    {wd.maskedDestination}
                  </div>
                  <div className="text-xs font-mono text-slate-500 truncate mt-0.5">
                    {wd.transactionId} · {wd.reference}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono text-sm font-bold text-[#111827] tabular-nums">
                    {formatRupees(wd.amount)}
                  </div>
                  <div
                    className={`text-xs font-semibold ${
                      wd.status === 'COMPLETED'
                        ? 'text-[#0B8A4E]'
                        : wd.status === 'REJECTED'
                          ? 'text-red-600'
                          : 'text-amber-600'
                    }`}
                  >
                    {wd.status}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
