import type { BetSide, ResultStatus } from '../shared/types.ts';

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export function normalizeMobile(raw: string): string {
  return raw.replace(/\D/g, '');
}

export function validateMobileNumber(mobile: string): ValidationResult {
  const digits = normalizeMobile(mobile);
  if (digits.length !== 10) {
    return { valid: false, error: 'Mobile number must contain exactly 10 digits excluding country code.' };
  }
  return { valid: true };
}

export function validatePassword(password: string): ValidationResult {
  if (!password || password.length < 4) {
    return { valid: false, error: 'Password must be at least 4 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, error: 'Password must be 128 characters or fewer.' };
  }
  return { valid: true };
}

export function validateRegistrationInput(input: {
  fullName: string;
  countryCode: string;
  mobileNumber: string;
  password: string;
  confirmPassword: string;
  ageVerified: boolean;
}): ValidationResult {
  if (!input.fullName || input.fullName.trim().length < 2) {
    return { valid: false, error: 'Please enter your full name (at least 2 characters).' };
  }
  if (!input.countryCode || !/^\+\d{1,4}$/.test(input.countryCode.trim())) {
    return { valid: false, error: 'Please select a valid country code.' };
  }
  const mobileCheck = validateMobileNumber(input.mobileNumber);
  if (!mobileCheck.valid) return mobileCheck;

  const passwordCheck = validatePassword(input.password);
  if (!passwordCheck.valid) return passwordCheck;

  if (input.password !== input.confirmPassword) {
    return { valid: false, error: 'Password and Confirm Password do not match.' };
  }
  if (!input.ageVerified) {
    return { valid: false, error: 'You must confirm that you are 18 years or older.' };
  }
  return { valid: true };
}

export function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes required stake/liability deduction and total return on win.
 * - BACK: user risks `stake`; if PASS, total return = stake * acceptedRatio.
 * - LAY: user backs against outcome; liability = stake * Math.max(0.01, acceptedRatio - 1).
 *   If PASS (bet wins), user receives liability + stake.
 * - YES / NO (Fancy): user risks `stake`; if PASS, total return = stake * (1 + acceptedRatio / 100).
 */
export function calculateBetFinancials(
  side: BetSide,
  stake: number,
  acceptedRatio: number
): { liability: number; potentialReturn: number; potentialProfit: number } {
  const safeStake = roundCurrency(Math.max(0, stake));
  const safeRatio = Math.max(0.01, acceptedRatio);

  if (side === 'BACK') {
    const potentialReturn = roundCurrency(safeStake * safeRatio);
    const potentialProfit = roundCurrency(Math.max(0, potentialReturn - safeStake));
    return {
      liability: safeStake,
      potentialReturn,
      potentialProfit,
    };
  }

  if (side === 'LAY') {
    const spread = Math.max(0.01, safeRatio - 1);
    const liability = roundCurrency(safeStake * spread);
    const potentialProfit = safeStake;
    const potentialReturn = roundCurrency(liability + potentialProfit);
    return {
      liability,
      potentialReturn,
      potentialProfit,
    };
  }

  // Fancy YES / NO use percentage-style ratios (e.g. 100 means 1:1 profit, 95 means 0.95x profit)
  const multiplier = safeRatio > 10 ? safeRatio / 100 : safeRatio;
  const potentialProfit = roundCurrency(safeStake * multiplier);
  const potentialReturn = roundCurrency(safeStake + potentialProfit);
  return {
    liability: safeStake,
    potentialReturn,
    potentialProfit,
  };
}

/**
 * Computes settlement outcome and wallet payout for a single bet using its ORIGINAL acceptedRatio.
 * For Match Winner / Toss Winner:
 *  - If Admin settles selection result as PASS -> BACK wins, LAY loses.
 *  - If Admin settles selection result as FAIL -> LAY wins, BACK loses.
 * For Fancy Session:
 *  - If Admin settles session result as PASS -> YES wins, NO loses.
 *  - If Admin settles session result as FAIL -> NO wins, YES loses.
 */
export function evaluateBetSettlement(params: {
  side: BetSide;
  stake: number;
  acceptedRatio: number;
  marketOutcome: ResultStatus;
}): { betResult: ResultStatus; payout: number } {
  if (params.marketOutcome === 'PENDING') {
    return { betResult: 'PENDING', payout: 0 };
  }

  const { potentialReturn } = calculateBetFinancials(
    params.side,
    params.stake,
    params.acceptedRatio
  );

  const isPositiveSide = params.side === 'BACK' || params.side === 'YES';
  const betWon =
    (isPositiveSide && params.marketOutcome === 'PASS') ||
    (!isPositiveSide && params.marketOutcome === 'FAIL');

  return {
    betResult: betWon ? 'PASS' : 'FAIL',
    payout: betWon ? potentialReturn : 0,
  };
}

export function validateUpiWithdrawal(input: {
  upiId: string;
  amount: number;
  availableBalance: number;
  minWithdrawal: number;
  maxWithdrawal: number;
}): ValidationResult {
  const trimmed = input.upiId.trim();
  const isUpiHandle = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/.test(trimmed);
  const isUpiPhone = /^\d{10}$/.test(trimmed);
  if (!isUpiHandle && !isUpiPhone) {
    return { valid: false, error: 'Enter a valid UPI ID (e.g., name@upi) or 10-digit UPI mobile number.' };
  }
  return validateWithdrawalAmount(
    input.amount,
    input.availableBalance,
    input.minWithdrawal,
    input.maxWithdrawal
  );
}

export function validateBankWithdrawal(input: {
  accountHolderName: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  amount: number;
  availableBalance: number;
  minWithdrawal: number;
  maxWithdrawal: number;
}): ValidationResult {
  if (!input.accountHolderName || input.accountHolderName.trim().length < 2) {
    return { valid: false, error: 'Account Holder Name is required.' };
  }
  if (!input.bankName || input.bankName.trim().length < 2) {
    return { valid: false, error: 'Bank Name is required.' };
  }
  const cleanAccount = input.accountNumber.replace(/\s+/g, '');
  if (!/^\d{9,18}$/.test(cleanAccount)) {
    return { valid: false, error: 'Account Number must be 9 to 18 digits.' };
  }
  const cleanIfsc = input.ifscCode.trim().toUpperCase();
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
    return { valid: false, error: 'IFSC Code must be 11 characters (e.g., SBIN0001234).' };
  }
  return validateWithdrawalAmount(
    input.amount,
    input.availableBalance,
    input.minWithdrawal,
    input.maxWithdrawal
  );
}

export function validateWithdrawalAmount(
  amount: number,
  availableBalance: number,
  minWithdrawal: number,
  maxWithdrawal: number
): ValidationResult {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { valid: false, error: 'Enter a valid withdrawal amount.' };
  }
  if (amount < minWithdrawal) {
    return { valid: false, error: `Minimum withdrawal amount is ₹${minWithdrawal.toLocaleString('en-IN')} (${minWithdrawal.toLocaleString('en-IN')} PTS).` };
  }
  if (amount > maxWithdrawal) {
    return { valid: false, error: `Maximum withdrawal amount is ₹${maxWithdrawal.toLocaleString('en-IN')} (${maxWithdrawal.toLocaleString('en-IN')} PTS).` };
  }
  if (amount > availableBalance) {
    return { valid: false, error: 'Withdrawal amount exceeds your available balance.' };
  }
  return { valid: true };
}

export function maskUpiId(upiId: string): string {
  const trimmed = upiId.trim();
  if (trimmed.includes('@')) {
    const [handle, provider] = trimmed.split('@');
    const prefix = handle.slice(0, 2);
    return `${prefix}${'*'.repeat(Math.max(3, handle.length - 2))}@${provider}`;
  }
  if (trimmed.length >= 4) {
    return `${'*'.repeat(trimmed.length - 4)}${trimmed.slice(-4)}`;
  }
  return '****';
}

export function maskAccountNumber(accountNumber: string): string {
  const clean = accountNumber.replace(/\s+/g, '');
  if (clean.length <= 4) return 'XXXX';
  return `${'X'.repeat(clean.length - 4)}${clean.slice(-4)}`;
}

export function formatPoints(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/** Unified wallet currency formatter (1 PTS = ₹1) */
export function formatRupees(amount: number): string {
  const absFormatted = formatPoints(Math.abs(amount));
  return amount < 0 ? `-₹${absFormatted}` : `₹${absFormatted}`;
}

export function formatKycLabel(status: string): string {
  if (status === 'NOT_REQUIRED_DEMO') return 'STANDARD';
  return status.replace(/_/g, ' ');
}

export function formatTransactionType(type: string): string {
  if (type === 'DEMO_WELCOME') return 'WELCOME CREDIT';
  return type.replace(/_/g, ' ');
}
