import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBetFinancials,
  evaluateBetSettlement,
  maskAccountNumber,
  maskUpiId,
  validateBankWithdrawal,
  validateMobileNumber,
  validatePassword,
  validateRegistrationInput,
  validateUpiWithdrawal,
} from './exchangeEngine';

test('mobile validation requires exactly 10 digits excluding country code', () => {
  assert.equal(validateMobileNumber('9876543210').valid, true);
  assert.equal(validateMobileNumber('98765 43210').valid, true);
  assert.equal(validateMobileNumber('987654321').valid, false);
  assert.equal(validateMobileNumber('98765432101').valid, false);
});

test('password validation allows flexible lengths without forcing 6 chars', () => {
  assert.equal(validatePassword('1234').valid, true);
  assert.equal(validatePassword('secret123456789').valid, true);
  assert.equal(validatePassword('123').valid, false);
});

test('registration validation checks confirm password and age verification', () => {
  const valid = validateRegistrationInput({
    fullName: 'Aarav Sharma',
    countryCode: '+91',
    mobileNumber: '9876543210',
    password: 'MyStrongPassword!',
    confirmPassword: 'MyStrongPassword!',
    ageVerified: true,
  });
  assert.equal(valid.valid, true);

  const mismatch = validateRegistrationInput({
    fullName: 'Aarav Sharma',
    countryCode: '+91',
    mobileNumber: '9876543210',
    password: 'MyStrongPassword!',
    confirmPassword: 'DifferentPassword',
    ageVerified: true,
  });
  assert.equal(mismatch.valid, false);

  const underage = validateRegistrationInput({
    fullName: 'Aarav Sharma',
    countryCode: '+91',
    mobileNumber: '9876543210',
    password: 'MyStrongPassword!',
    confirmPassword: 'MyStrongPassword!',
    ageVerified: false,
  });
  assert.equal(underage.valid, false);
});

test('BACK and LAY financials calculate liability and potential return accurately', () => {
  const back = calculateBetFinancials('BACK', 500, 1.85);
  assert.equal(back.liability, 500);
  assert.equal(back.potentialReturn, 925);
  assert.equal(back.potentialProfit, 425);

  const lay = calculateBetFinancials('LAY', 500, 1.9);
  assert.equal(lay.liability, 450);
  assert.equal(lay.potentialProfit, 500);
  assert.equal(lay.potentialReturn, 950);

  const fancyYes = calculateBetFinancials('YES', 1000, 100);
  assert.equal(fancyYes.liability, 1000);
  assert.equal(fancyYes.potentialReturn, 2000);
});

test('settlement preserves original accepted ratio and settles BACK/LAY and YES/NO properly', () => {
  const backPass = evaluateBetSettlement({
    side: 'BACK',
    stake: 200,
    acceptedRatio: 2.15,
    marketOutcome: 'PASS',
  });
  assert.equal(backPass.betResult, 'PASS');
  assert.equal(backPass.payout, 430);

  const layPassOnFailOutcome = evaluateBetSettlement({
    side: 'LAY',
    stake: 200,
    acceptedRatio: 1.5,
    marketOutcome: 'FAIL',
  });
  assert.equal(layPassOnFailOutcome.betResult, 'PASS');
  assert.equal(layPassOnFailOutcome.payout, 300);

  const fancyNoOnFailOutcome = evaluateBetSettlement({
    side: 'NO',
    stake: 300,
    acceptedRatio: 100,
    marketOutcome: 'FAIL',
  });
  assert.equal(fancyNoOnFailOutcome.betResult, 'PASS');
  assert.equal(fancyNoOnFailOutcome.payout, 600);
});

test('UPI and Bank withdrawal validation and masking work securely', () => {
  assert.equal(
    validateUpiWithdrawal({
      upiId: 'rahul.verma@okaxis',
      amount: 500,
      availableBalance: 2000,
      minWithdrawal: 100,
      maxWithdrawal: 50000,
    }).valid,
    true
  );

  assert.equal(
    validateUpiWithdrawal({
      upiId: 'invalid-upi',
      amount: 500,
      availableBalance: 2000,
      minWithdrawal: 100,
      maxWithdrawal: 50000,
    }).valid,
    false
  );

  assert.equal(
    validateBankWithdrawal({
      accountHolderName: 'Rahul Verma',
      bankName: 'State Bank of India',
      accountNumber: '123456789012',
      ifscCode: 'SBIN0001234',
      amount: 1000,
      availableBalance: 2000,
      minWithdrawal: 100,
      maxWithdrawal: 50000,
    }).valid,
    true
  );

  assert.equal(maskUpiId('rahul@okaxis'), 'ra***@okaxis');
  assert.equal(maskAccountNumber('123456789012'), 'XXXXXXXX9012');
});

test('unified wallet formatting follows 1 PTS = ₹1 and hides demo labels', async () => {
  const { formatPoints, formatRupees, formatKycLabel, formatTransactionType } = await import('./exchangeEngine');
  assert.equal(formatPoints(1000), '1,000.00');
  assert.equal(formatRupees(1000), '₹1,000.00');
  assert.equal(formatRupees(-500), '-₹500.00');
  assert.equal(formatRupees(0), '₹0.00');
  assert.equal(formatKycLabel('NOT_REQUIRED_DEMO'), 'STANDARD');
  assert.equal(formatTransactionType('DEMO_WELCOME'), 'WELCOME CREDIT');
});
