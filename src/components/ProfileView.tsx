import React, { useState } from 'react';
import { Bell, CheckCircle2, KeyRound, LogOut, ShieldCheck, User } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatKycLabel, formatPoints, formatRupees } from '../lib/exchangeEngine';
import type { PublicUserProfile } from '../shared/types';

export interface NotificationItem {
  id: string;
  category: string;
  title: string;
  message: string;
  read: boolean;
}

interface ProfileViewProps {
  user: PublicUserProfile | null;
  notifications: NotificationItem[];
  onRequireLogin: () => void;
  onLogout: () => Promise<void>;
  onUserUpdated: (user: PublicUserProfile) => void;
  onMarkNotificationsRead: () => Promise<void>;
  initialTab?: 'profile' | 'notifications' | 'settings';
}

export function ProfileView({
  user,
  notifications,
  onRequireLogin,
  onLogout,
  onUserUpdated,
  onMarkNotificationsRead,
  initialTab = 'profile',
}: ProfileViewProps) {
  const [subTab, setSubTab] = useState<'profile' | 'notifications' | 'settings'>(initialTab);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [kycMsg, setKycMsg] = useState<string | null>(null);

  if (!user) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
        <h2 className="text-lg font-bold text-[#111827]">Account Profile</h2>
        <p className="text-sm text-slate-600 mt-1.5">
          Sign in to manage your account details, change your password, and read notifications.
        </p>
        <button
          type="button"
          onClick={onRequireLogin}
          className="mt-4 min-h-[44px] px-6 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] text-white text-sm font-semibold"
        >
          Login / Sign Up
        </button>
      </div>
    );
  }

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);
    setPwLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword, confirmPassword },
      });
      setPwSuccess(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setPwLoading(false);
    }
  };

  const handleRequestKyc = async () => {
    try {
      const res = await apiRequest<{ user: PublicUserProfile; message: string }>('/api/profile/kyc', {
        method: 'POST',
      });
      onUserUpdated(res.user);
      setKycMsg(res.message);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="bg-white rounded-2xl border border-slate-200 p-1.5 grid grid-cols-3 gap-1">
        {(
          [
            { id: 'profile', label: 'Profile' },
            { id: 'notifications', label: `Alerts (${notifications.filter((n) => !n.read).length})` },
            { id: 'settings', label: 'Settings' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSubTab(item.id)}
            className={`min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              subTab === item.id
                ? 'bg-[#0B1C33] text-white'
                : 'text-slate-600 hover:text-[#111827]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {subTab === 'profile' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-[#0B1C33] text-white flex items-center justify-center shrink-0">
                <User className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-bold text-[#111827] truncate">{user.fullName}</h1>
                <div className="text-xs text-slate-600 font-mono tabular-nums">
                  {user.countryCode} {user.mobileNumber} · Private Account
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="min-h-[40px] px-3.5 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
            >
              <LogOut className="w-4 h-4" />
              Logout
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-slate-100 text-sm">
            <div className="p-3.5 rounded-xl bg-[#F3F5F8]">
              <div className="text-xs text-slate-500">Wallet Balance (1 PTS = ₹1)</div>
              <div className="font-mono text-lg font-bold text-[#0B8A4E] tabular-nums mt-0.5">
                {formatRupees(user.wallet.availableBalance)}
              </div>
              <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                {formatPoints(user.wallet.availableBalance)} PTS
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F3F5F8]">
              <div className="text-xs text-slate-500">Account ID</div>
              <div className="font-mono text-sm font-bold text-[#111827] mt-1">{user.id}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F3F5F8]">
              <div className="text-xs text-slate-500">Age Verification</div>
              <div className="text-sm font-semibold text-[#0B8A4E] mt-1">
                {user.ageVerified ? 'Confirmed 18+' : 'Unverified'}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F3F5F8] flex items-center justify-between gap-2">
              <div>
                <div className="text-xs text-slate-500">KYC Status</div>
                <div className="text-sm font-semibold text-[#111827] mt-1">
                  {formatKycLabel(user.kycStatus)}
                </div>
              </div>
              {user.role === 'user' && user.kycStatus === 'NOT_REQUIRED_DEMO' && (
                <button
                  type="button"
                  onClick={handleRequestKyc}
                  className="min-h-[36px] px-3 rounded-lg bg-[#1B4D89] text-white text-xs font-semibold hover:bg-[#143A68] whitespace-nowrap"
                >
                  Request KYC
                </button>
              )}
            </div>
          </div>

          {kycMsg && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800">
              {kycMsg}
            </div>
          )}

          <div className="flex items-start gap-2 text-xs text-slate-500 pt-2 border-t border-slate-100">
            <ShieldCheck className="w-4 h-4 text-[#0B8A4E] shrink-0 mt-0.5" />
            <span>
              Your mobile number and account information remain strictly private and are never exposed publicly.
            </span>
          </div>
        </div>
      )}

      {subTab === 'notifications' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#1B4D89]" />
              <h2 className="text-base font-bold text-[#111827]">Notifications</h2>
            </div>
            <button
              type="button"
              onClick={onMarkNotificationsRead}
              className="text-xs font-semibold text-[#1B4D89] hover:text-[#143A68] min-h-[36px] px-2"
            >
              Mark All Read
            </button>
          </div>
          {notifications.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              No notifications available right now.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`px-4 py-3.5 ${n.read ? 'bg-white' : 'bg-[#EDF3FA]/60'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1B4D89]">{n.category}</span>
                    {!n.read && (
                      <span className="text-[11px] font-semibold text-[#1B4D89]">New</span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-[#111827] mt-0.5">{n.title}</div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'settings' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#0B1C33]" />
            <h2 className="text-base font-bold text-[#111827]">Change Password</h2>
          </div>

          <form onSubmit={handlePasswordChange} className="space-y-3.5 max-w-md">
            <div>
              <label htmlFor="chg-current" className="block text-sm font-medium text-[#111827] mb-1">
                Current Password
              </label>
              <input
                id="chg-current"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#1B4D89]"
              />
            </div>

            <div>
              <label htmlFor="chg-new" className="block text-sm font-medium text-[#111827] mb-1">
                New Password
              </label>
              <input
                id="chg-new"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Choose any password (min. 4 characters)"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#1B4D89]"
              />
            </div>

            <div>
              <label htmlFor="chg-confirm" className="block text-sm font-medium text-[#111827] mb-1">
                Confirm New Password
              </label>
              <input
                id="chg-confirm"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#1B4D89]"
              />
            </div>

            {pwError && (
              <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {pwError}
              </div>
            )}

            {pwSuccess && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#0B8A4E]" />
                <span>{pwSuccess}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={pwLoading}
              className="h-11 px-5 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] disabled:opacity-60 text-white text-sm font-semibold"
            >
              {pwLoading ? 'Updating...' : 'Update Password'}
            </button>
          </form>

          <div className="pt-4 border-t border-slate-100 text-xs text-slate-600 space-y-1">
            <div className="font-semibold text-[#111827]">Unified Wallet Policy</div>
            <p>
              MEGA BOOK uses one single wallet per account across all cricket markets and withdrawals at a fixed rate of 1 PTS = ₹1.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
