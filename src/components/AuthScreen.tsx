import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Lock, Phone, ShieldCheck, User } from 'lucide-react';
import { MegaBookLogo } from './MegaBookLogo';
import { apiRequest, setInMemoryToken } from '../lib/api';
import { validateRegistrationInput } from '../lib/exchangeEngine';
import type { PublicUserProfile } from '../shared/types';

type AuthMode = 'login' | 'signup' | 'forgot';

interface AuthScreenProps {
  initialMode?: AuthMode;
  onSuccess: (user: PublicUserProfile) => void;
  onCancel?: () => void;
}

const COUNTRY_CODES = ['+91', '+44', '+61', '+1', '+971', '+92', '+94', '+880', '+27', '+64'];

export function AuthScreen({ initialMode = 'login', onSuccess, onCancel }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Common Login fields (shared by both Admin and Users)
  const [loginId, setLoginId] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Sign Up fields
  const [fullName, setFullName] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [mobileNumber, setMobileNumber] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [ageVerified, setAgeVerified] = useState(false);

  // Forgot Password fields
  const [resetMobile, setResetMobile] = useState('');
  const [resetFullName, setResetFullName] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!loginId.trim() || !loginPassword) {
      setError('Enter your Login ID / Phone Number and Password.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{ authenticated: boolean; token?: string; user: PublicUserProfile }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: {
            loginId: loginId.trim(),
            password: loginPassword,
          },
        }
      );
      if (res.token) setInMemoryToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const check = validateRegistrationInput({
      fullName,
      countryCode,
      mobileNumber,
      password: signupPassword,
      confirmPassword,
      ageVerified,
    });
    if (!check.valid) {
      setError(check.error || 'Please verify your registration details.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{
        authenticated: boolean;
        token?: string;
        user: PublicUserProfile;
        message?: string;
      }>('/api/auth/register', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          countryCode,
          mobileNumber: mobileNumber.replace(/\D/g, ''),
          password: signupPassword,
          confirmPassword,
          ageVerified,
        },
      });
      if (res.token) setInMemoryToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    setLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: {
          mobileNumber: resetMobile.replace(/\D/g, ''),
          fullName: resetFullName.trim(),
          newPassword: resetPassword,
          confirmPassword: resetConfirm,
        },
      });
      setNotice(res.message);
      setResetPassword('');
      setResetConfirm('');
      setTimeout(() => switchMode('login'), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F5F8] flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Top Brand Bar */}
        <div className="bg-[#0B1C33] px-6 py-5 flex items-center justify-between">
          <MegaBookLogo variant="dark" />
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white min-h-[40px] px-2 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Markets
            </button>
          )}
        </div>

        <div className="p-6">
          {/* Segmented Mode Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F3F5F8] rounded-xl mb-5">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`min-h-[40px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                mode === 'login' || mode === 'forgot'
                  ? 'bg-white text-[#0B1C33] shadow-xs'
                  : 'text-slate-600 hover:text-[#111827]'
              }`}
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => switchMode('signup')}
              className={`min-h-[40px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                mode === 'signup'
                  ? 'bg-white text-[#0B1C33] shadow-xs'
                  : 'text-slate-600 hover:text-[#111827]'
              }`}
            >
              Sign Up
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          {notice && (
            <div className="mb-4 rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-sm text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0B8A4E]" />
              <span>{notice}</span>
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <h1 className="text-xl font-bold text-[#111827]">Account Login</h1>
                <p className="text-sm text-slate-600 mt-0.5">
                  Sign in with your Login ID or registered mobile number.
                </p>
              </div>

              <div>
                <label htmlFor="login-id" className="block text-sm font-medium text-[#111827] mb-1.5">
                  Login ID / Phone Number
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-id"
                    type="text"
                    autoComplete="username"
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    placeholder="Enter Login ID or 10-digit mobile"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm text-[#111827] focus:outline-none focus:border-[#1B4D89] focus:ring-2 focus:ring-[#1B4D89]/20"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" className="block text-sm font-medium text-[#111827] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-300 bg-white text-sm text-[#111827] focus:outline-none focus:border-[#1B4D89] focus:ring-2 focus:ring-[#1B4D89]/20"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-[#111827]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="text-sm font-medium text-[#1B4D89] hover:text-[#143A68] py-1"
                >
                  Forgot Password?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] disabled:opacity-60 text-white font-semibold text-sm transition-colors"
              >
                {loading ? 'Signing In...' : 'Login'}
              </button>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-sm">
                <span className="text-slate-600">New to MEGA BOOK?</span>
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className="font-semibold text-[#1B4D89] hover:text-[#143A68] py-1"
                >
                  Create Account
                </button>
              </div>
            </form>
          )}

          {mode === 'signup' && (
            <form onSubmit={handleSignup} className="space-y-3.5">
              <div>
                <h1 className="text-xl font-bold text-[#111827]">Create User Account</h1>
                <p className="text-sm text-slate-600 mt-0.5">
                  Register for Demo Points cricket exchange access.
                </p>
              </div>

              <div>
                <label htmlFor="signup-name" className="block text-sm font-medium text-[#111827] mb-1">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="signup-name"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm text-[#111827] focus:outline-none focus:border-[#1B4D89] focus:ring-2 focus:ring-[#1B4D89]/20"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="signup-mobile" className="block text-sm font-medium text-[#111827] mb-1">
                  Mobile Number (10 digits)
                </label>
                <div className="flex gap-2">
                  <select
                    aria-label="Country Code"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className="w-24 h-11 px-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-[#111827] focus:outline-none focus:border-[#1B4D89]"
                  >
                    {COUNTRY_CODES.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                  <input
                    id="signup-mobile"
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="10-digit mobile number"
                    className="flex-1 h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-[#111827] tabular-nums focus:outline-none focus:border-[#1B4D89] focus:ring-2 focus:ring-[#1B4D89]/20"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="signup-password" className="block text-sm font-medium text-[#111827] mb-1">
                  Password
                </label>
                <input
                  id="signup-password"
                  type={showPassword ? 'text' : 'password'}
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  placeholder="Choose your password (min. 4 characters)"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-[#111827] focus:outline-none focus:border-[#1B4D89] focus:ring-2 focus:ring-[#1B4D89]/20"
                />
              </div>

              <div>
                <label htmlFor="signup-confirm" className="block text-sm font-medium text-[#111827] mb-1">
                  Confirm Password
                </label>
                <input
                  id="signup-confirm"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-[#111827] focus:outline-none focus:border-[#1B4D89] focus:ring-2 focus:ring-[#1B4D89]/20"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={ageVerified}
                  onChange={(e) => setAgeVerified(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#0B8A4E] focus:ring-[#0B8A4E]"
                />
                <span>
                  I confirm I am 18+ years old and agree to MEGA BOOK account and unified wallet terms (1 PTS = ₹1).
                </span>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-[#1B4D89] hover:bg-[#143A68] disabled:opacity-60 text-white font-semibold text-sm transition-colors"
              >
                {loading ? 'Creating Account...' : 'Sign Up'}
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgotPassword} className="space-y-3.5">
              <div>
                <h1 className="text-xl font-bold text-[#111827]">Reset Password</h1>
                <p className="text-sm text-slate-600 mt-0.5">
                  Verify your registered phone number and full name to choose a new password.
                </p>
              </div>

              <div>
                <label htmlFor="reset-name" className="block text-sm font-medium text-[#111827] mb-1">
                  Registered Full Name
                </label>
                <input
                  id="reset-name"
                  type="text"
                  value={resetFullName}
                  onChange={(e) => setResetFullName(e.target.value)}
                  placeholder="Enter your registered full name"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-[#111827] focus:outline-none focus:border-[#1B4D89]"
                />
              </div>

              <div>
                <label htmlFor="reset-mobile" className="block text-sm font-medium text-[#111827] mb-1">
                  Registered 10-Digit Mobile
                </label>
                <input
                  id="reset-mobile"
                  type="tel"
                  maxLength={10}
                  value={resetMobile}
                  onChange={(e) => setResetMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10-digit mobile number"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-[#111827] tabular-nums focus:outline-none focus:border-[#1B4D89]"
                />
              </div>

              <div>
                <label htmlFor="reset-pw" className="block text-sm font-medium text-[#111827] mb-1">
                  New Password
                </label>
                <input
                  id="reset-pw"
                  type="password"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="Enter new password"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-[#111827] focus:outline-none focus:border-[#1B4D89]"
                />
              </div>

              <div>
                <label htmlFor="reset-confirm" className="block text-sm font-medium text-[#111827] mb-1">
                  Confirm New Password
                </label>
                <input
                  id="reset-confirm"
                  type="password"
                  value={resetConfirm}
                  onChange={(e) => setResetConfirm(e.target.value)}
                  placeholder="Confirm new password"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-[#111827] focus:outline-none focus:border-[#1B4D89]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-[#1B4D89] hover:bg-[#143A68] disabled:opacity-60 text-white font-semibold text-sm transition-colors"
              >
                {loading ? 'Updating...' : 'Update Password'}
              </button>

              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full h-10 text-sm font-medium text-slate-600 hover:text-[#111827]"
              >
                Return to Login
              </button>
            </form>
          )}
        </div>

        {/* Security & Compliance Footer */}
        <div className="bg-slate-50 border-t border-slate-200 px-6 py-3 flex items-center gap-2 text-xs text-slate-600">
          <ShieldCheck className="w-4 h-4 text-[#0B8A4E] shrink-0" />
          <span>Protected session authentication · Demo Points Exchange Mode (18+)</span>
        </div>
      </div>
    </div>
  );
}
