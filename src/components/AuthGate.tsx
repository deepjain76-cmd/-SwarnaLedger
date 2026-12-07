import React, { useState } from 'react';
import { Gem, Lock, Scale, ShieldCheck } from 'lucide-react';
import { signInWithGoogleBasic } from '../firebase';

export const AuthGate: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithGoogleBasic();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Sign-in could not complete. Please allow popups and try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0e254c] via-[#1a4384] to-[#cfe2f5] flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl border border-white/40 shadow-2xl overflow-hidden">
        <div className="bg-gradient-to-r from-[#0e254c] via-[#173a75] to-[#1e4b94] text-white px-6 py-5 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-white/10 border border-[#fde047]/40 flex items-center justify-center shrink-0">
            <Gem className="w-6 h-6 text-[#fde047]" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold tracking-tight leading-tight">SwarnaLedger ERP</h1>
            <p className="text-xs text-blue-200 mt-0.5">
              Wholesale &amp; Retail Gold, Diamond &amp; Silver Billing &amp; Udhar System
            </p>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <div className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
            <p className="text-sm font-bold text-slate-900">
              Sign in to access your synced cloud jewellery vault
            </p>
            <p>
              Manage Issue &amp; Receipt vouchers, Separate GST &amp; No-GST bill series, Deposit-to-Fine-Gold Bhav Cutting, 10×15 cm PDF slips with Direct WhatsApp, Loose Stock, T-Account Party Khata, and Password-Protected Google Drive Auto-Backup.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-[11px]">
            <div className="bg-[#fefce8] border border-[#eab308]/40 rounded-lg p-3 text-[#713f12]">
              <Scale className="w-4 h-4 mb-1.5 text-[#a16207]" />
              <div className="font-bold">Triple Udhar</div>
              <div className="text-[10px] text-[#854d0e]">Cash + Gold + Silver</div>
            </div>
            <div className="bg-[#eff6ff] border border-[#93c5fd] rounded-lg p-3 text-[#1e3a8a]">
              <ShieldCheck className="w-4 h-4 mb-1.5 text-[#1d4ed8]" />
              <div className="font-bold">PDF + WhatsApp</div>
              <div className="text-[10px] text-[#1e40af]">10×15cm &amp; A4 Bills</div>
            </div>
            <div className="bg-[#f0fdf4] border border-[#86efac] rounded-lg p-3 text-[#14532d]">
              <Lock className="w-4 h-4 mb-1.5 text-[#15803d]" />
              <div className="font-bold">Drive Vault</div>
              <div className="text-[10px] text-[#166534]">Password Encrypted</div>
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-300 text-red-800 rounded-lg px-3 py-2 text-xs">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleSignIn}
            className="w-full py-2.5 px-4 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-[#1f1f1f] font-semibold text-sm flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60 shadow-sm transition-all"
          >
            <svg
              version="1.1"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 48 48"
              className="w-5 h-5 shrink-0"
              aria-hidden="true"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
              <path fill="none" d="M0 0h48v48H0z" />
            </svg>
            <span>{loading ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
