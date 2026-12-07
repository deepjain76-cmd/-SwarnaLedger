import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { Company, Item, MetalRate, Party, Voucher } from '../types/erp';
import { signInWithGoogleAndDrive } from '../firebase';
import {
  DRIVE_BACKUP_FILENAME,
  decryptBackupEnvelope,
  deleteBackupFileFromDrive,
  downloadEncryptedBackupFromDrive,
  findBackupFileOnDrive,
  type BackupSnapshotPayload,
  type DriveFileMeta,
  type EncryptedBackupEnvelope,
} from '../utils/driveBackupService';
import { fmtCash, fmtCt, fmtDateDDMMYYYY, fmtWt } from '../utils/calculations';

function drCrLabel(val: number): string {
  if (Math.abs(val) < 0.0005) return 'Nil';
  return val > 0 ? 'Dr' : 'Cr';
}

interface GoogleDriveBackupModalProps {
  userEmail: string;
  driveAccessToken: string | null;
  autoBackupEnabled: boolean;
  hasBackupPassword: boolean;
  isSyncingBackup: boolean;
  lastBackupAt: string | null;
  lastBackupError: string | null;
  driveFileMeta: DriveFileMeta | null;
  company: Company;
  parties: Party[];
  items: Item[];
  rates: MetalRate[];
  vouchers: Voucher[];
  onEnableAutoBackup: (password: string) => Promise<void>;
  onDisableAutoBackup: () => void;
  onManualBackupNow: (passwordOverride?: string) => Promise<void>;
  onDriveMetaUpdated: (meta: DriveFileMeta | null) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
  onClose: () => void;
}

type ModalTab = 'setup' | 'vault';
type VaultSubTab = 'overview' | 'vouchers' | 'parties' | 'stock' | 'rates';

export const GoogleDriveBackupModal: React.FC<GoogleDriveBackupModalProps> = ({
  userEmail,
  driveAccessToken,
  autoBackupEnabled,
  hasBackupPassword,
  isSyncingBackup,
  lastBackupAt,
  lastBackupError,
  driveFileMeta,
  company,
  parties,
  items,
  rates,
  vouchers,
  onEnableAutoBackup,
  onDisableAutoBackup,
  onManualBackupNow,
  onDriveMetaUpdated,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<ModalTab>('setup');
  const [connecting, setConnecting] = useState(false);

  // Setup Password inputs (never persisted to localStorage)
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  // Explicit confirmation states (mandatory before mutating Google Drive!)
  const [confirmAction, setConfirmAction] = useState<
    null | 'enableAuto' | 'manualSync' | 'deleteDriveFile'
  >(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Vault Access / Unlock state
  const [checkingDrive, setCheckingDrive] = useState(false);
  const [driveEnvelope, setDriveEnvelope] = useState<EncryptedBackupEnvelope | null>(null);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [showUnlockPwd, setShowUnlockPwd] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockedData, setUnlockedData] = useState<BackupSnapshotPayload | null>(null);
  const [vaultTab, setVaultTab] = useState<VaultSubTab>('overview');
  const [vaultSearch, setVaultSearch] = useState('');

  useEffect(() => {
    if (!driveAccessToken) return;
    let cancelled = false;
    setCheckingDrive(true);
    findBackupFileOnDrive(driveAccessToken)
      .then((meta) => {
        if (!cancelled) onDriveMetaUpdated(meta);
      })
      .catch(() => {
        // Handled when user interacts
      })
      .finally(() => {
        if (!cancelled) setCheckingDrive(false);
      });
    return () => {
      cancelled = true;
    };
  }, [driveAccessToken, onDriveMetaUpdated]);

  const handleConnectGoogleDrive = async () => {
    setConnecting(true);
    setSetupError(null);
    try {
      const res = await signInWithGoogleAndDrive(userEmail);
      if (res.accessToken) {
        onNotify('Google Drive connected! Set your separate Backup Password to start real-time sync.');
      } else {
        setSetupError('Google Drive permission was not granted. Please allow Drive access and try again.');
      }
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : 'Failed to connect Google Drive.');
    } finally {
      setConnecting(false);
    }
  };

  const handleRequestEnableAuto = (e: React.FormEvent) => {
    e.preventDefault();
    setSetupError(null);
    if (!driveAccessToken) {
      setSetupError('Please connect Google Drive first.');
      return;
    }
    if (newPassword.length < 6) {
      setSetupError('Backup password must be at least 6 characters (different from your Gmail password).');
      return;
    }
    if (newPassword !== confirmPassword) {
      setSetupError('Password and Confirm Password do not match.');
      return;
    }
    setConfirmAction('enableAuto');
  };

  const handleConfirmMutation = async () => {
    if (!confirmAction) return;
    setActionBusy(true);
    setSetupError(null);
    try {
      if (confirmAction === 'enableAuto') {
        await onEnableAutoBackup(newPassword);
        setNewPassword('');
        setConfirmPassword('');
      } else if (confirmAction === 'manualSync') {
        await onManualBackupNow();
      } else if (confirmAction === 'deleteDriveFile' && driveAccessToken && driveFileMeta) {
        await deleteBackupFileFromDrive(driveAccessToken, driveFileMeta.id);
        onDriveMetaUpdated(null);
        setDriveEnvelope(null);
        setUnlockedData(null);
        onDisableAutoBackup();
        onNotify('Encrypted backup file deleted from Google Drive.');
      }
      setConfirmAction(null);
    } catch (err) {
      setSetupError(err instanceof Error ? err.message : 'Drive operation failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleFetchAndUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!driveAccessToken) {
      setUnlockError('Please connect Google Drive first.');
      return;
    }
    if (!unlockPassword) {
      setUnlockError('Enter your separate Drive Backup Password.');
      return;
    }
    setUnlocking(true);
    setUnlockError(null);
    try {
      let envelope = driveEnvelope;
      if (!envelope) {
        const downloaded = await downloadEncryptedBackupFromDrive(driveAccessToken);
        if (!downloaded) {
          setUnlockError(`No backup file (${DRIVE_BACKUP_FILENAME}) found in your Google Drive yet.`);
          return;
        }
        onDriveMetaUpdated(downloaded.meta);
        setDriveEnvelope(downloaded.envelope);
        envelope = downloaded.envelope;
      }
      const decrypted = await decryptBackupEnvelope(envelope, unlockPassword);
      setUnlockedData(decrypted);
      setUnlockPassword('');
      onNotify('Drive backup unlocked! All details & reports are ready.');
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Could not unlock backup.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleDownloadDecryptedJson = () => {
    if (!unlockedData) return;
    const blob = new Blob([JSON.stringify(unlockedData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SwarnaLedger_Unlocked_Report_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const vaultStats = useMemo(() => {
    if (!unlockedData) return null;
    let totalCashDr = 0;
    let totalGoldDr = 0;
    let totalSilverDr = 0;
    for (const p of unlockedData.parties) {
      totalCashDr += p.currentCash || 0;
      totalGoldDr += p.currentFineGold || 0;
      totalSilverDr += p.currentFineSilver || 0;
    }
    return {
      vouchersCount: unlockedData.vouchers.length,
      partiesCount: unlockedData.parties.length,
      itemsCount: unlockedData.items.length,
      totalCashDr,
      totalGoldDr,
      totalSilverDr,
    };
  }, [unlockedData]);

  const filteredVaultVouchers = useMemo(() => {
    if (!unlockedData) return [];
    const q = vaultSearch.trim().toLowerCase();
    return [...unlockedData.vouchers]
      .reverse()
      .filter(
        (v) =>
          !q ||
          v.voucherNo.toLowerCase().includes(q) ||
          v.partyName.toLowerCase().includes(q) ||
          (v.billingName || '').toLowerCase().includes(q) ||
          (v.billingPhone || '').includes(q)
      );
  }, [unlockedData, vaultSearch]);

  const filteredVaultParties = useMemo(() => {
    if (!unlockedData) return [];
    const q = vaultSearch.trim().toLowerCase();
    return unlockedData.parties.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.phone || '').includes(q) ||
        (p.area || '').toLowerCase().includes(q)
    );
  }, [unlockedData, vaultSearch]);

  return (
    <div className="fixed inset-0 bg-slate-950/65 backdrop-blur-[1px] z-50 flex items-center justify-center p-2 sm:p-4 overflow-auto">
      <div className="bg-[#f3f7fc] border-2 border-[#15356b] rounded-xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0e254c] via-[#173a75] to-[#1e4b94] text-white px-4 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#fde047]" />
            <span className="font-bold text-xs sm:text-sm">
              Google Drive Encrypted Real-Time Backup &amp; Password Vault
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-blue-200 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Account & Connection Banner */}
        <div className="bg-white border-b border-[#c8d8eb] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-bold text-[#15356b] bg-[#edf4fc] border border-[#b9cde6] rounded-md px-2.5 py-1">
              <Cloud className="w-3.5 h-3.5 text-blue-700" />
              Drive Account: <span className="font-num">{userEmail}</span>
            </span>

            {driveAccessToken ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-300 rounded-md px-2 py-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Google Drive Connected
              </span>
            ) : (
              <button
                type="button"
                disabled={connecting}
                onClick={handleConnectGoogleDrive}
                className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-white hover:bg-slate-50 border border-slate-300 text-slate-900 font-semibold text-xs shadow-2xs cursor-pointer"
              >
                <svg viewBox="0 0 48 48" className="w-4 h-4" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                {connecting ? 'Connecting...' : 'Sign in with Google to Connect Drive'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('setup')}
              className={`px-3 py-1.5 rounded-md font-bold text-xs cursor-pointer transition-colors ${
                tab === 'setup'
                  ? 'bg-[#15356b] text-white'
                  : 'bg-[#edf4fc] text-[#15356b] hover:bg-[#dceaf7]'
              }`}
            >
              1. Real-Time Auto-Backup Setup
            </button>
            <button
              type="button"
              onClick={() => setTab('vault')}
              className={`px-3 py-1.5 rounded-md font-bold text-xs cursor-pointer transition-colors inline-flex items-center gap-1 ${
                tab === 'vault'
                  ? 'bg-[#15356b] text-white'
                  : 'bg-[#edf4fc] text-[#15356b] hover:bg-[#dceaf7]'
              }`}
            >
              <Unlock className="w-3.5 h-3.5" />
              2. Unlock &amp; View Drive Backup Reports
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto p-4 space-y-4 text-xs">
          {!driveAccessToken && (
            <div className="bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 text-[11px] text-blue-950">
              <strong>Note:</strong> Google Drive Auto-Backup works immediately when signed in with the app owner&apos;s Google account. If you see &ldquo;Access blocked&rdquo; on a different Gmail (<strong className="font-num">{userEmail}</strong>), either sign in with your owner Gmail or connect your own Google Cloud Project.
            </div>
          )}

          {/* Explicit Confirmation Overlay before mutating Drive */}
          {confirmAction && (
            <div className="bg-amber-50 border-2 border-amber-500 rounded-lg p-4 shadow-md space-y-3">
              <div className="font-extrabold text-amber-950 text-sm flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-700" />
                {confirmAction === 'enableAuto' && 'Confirm Real-Time Google Drive Encrypted Auto-Backup'}
                {confirmAction === 'manualSync' && 'Confirm Overwriting Google Drive Backup File'}
                {confirmAction === 'deleteDriveFile' && 'Confirm Deleting Google Drive Backup File'}
              </div>
              <p className="text-xs text-amber-900 leading-relaxed">
                {confirmAction === 'enableAuto' && (
                  <>
                    This will encrypt your complete business database (<strong>{vouchers.length} vouchers</strong>,{' '}
                    <strong>{parties.length} parties</strong>, <strong>{items.length} stock items</strong>, and{' '}
                    <strong>{rates.length} rate entries</strong> for <strong>{company.companyName}</strong>) with AES-256-GCM using your separate Backup Password and save/update{' '}
                    <code className="bg-amber-100 px-1 rounded font-semibold">{DRIVE_BACKUP_FILENAME}</code> in{' '}
                    <strong>{userEmail}</strong>&apos;s Google Drive in real time after every save or edit.
                  </>
                )}
                {confirmAction === 'manualSync' && (
                  <>
                    This will encrypt and update{' '}
                    <code className="bg-amber-100 px-1 rounded font-semibold">{DRIVE_BACKUP_FILENAME}</code> in{' '}
                    <strong>{userEmail}</strong>&apos;s Google Drive with your latest{' '}
                    <strong>{vouchers.length} vouchers</strong>, <strong>{parties.length} parties</strong>, and stock records.
                  </>
                )}
                {confirmAction === 'deleteDriveFile' && (
                  <>
                    Are you sure you want to permanently delete{' '}
                    <code className="bg-amber-100 px-1 rounded font-semibold">{DRIVE_BACKUP_FILENAME}</code> from{' '}
                    <strong>{userEmail}</strong>&apos;s Google Drive? Your live cloud database will stay safe, but the Drive backup file will be removed.
                  </>
                )}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => setConfirmAction(null)}
                  className="px-3 py-1.5 rounded-md bg-white border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleConfirmMutation}
                  className={`px-4 py-1.5 rounded-md font-bold text-white cursor-pointer disabled:opacity-60 ${
                    confirmAction === 'deleteDriveFile'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-emerald-700 hover:bg-emerald-800'
                  }`}
                >
                  {actionBusy
                    ? 'Processing...'
                    : confirmAction === 'deleteDriveFile'
                      ? 'Confirm Delete from Drive'
                      : 'Confirm & Sync to Google Drive'}
                </button>
              </div>
            </div>
          )}

          {tab === 'setup' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Separate Backup Password Setup */}
              <div className="lg:col-span-7 bg-white rounded-lg border border-[#b9cde6] p-4 space-y-3 shadow-xs">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <div className="flex items-center gap-2 font-bold text-[#15356b] text-sm">
                    <KeyRound className="w-4 h-4 text-amber-600" />
                    <span>Set Separate Drive Backup Password</span>
                  </div>
                  <span className="text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-300 rounded px-2 py-0.5">
                    AES-256-GCM Encrypted
                  </span>
                </div>

                <p className="text-slate-600 leading-relaxed">
                  Yeh password aapke <strong>Gmail / Google Account password se alag</strong> rakhein. Aapka har voucher, party udhar, stock aur report isi password se encrypt hokar Google Drive mein{' '}
                  <code className="bg-slate-100 px-1 rounded text-[#15356b] font-semibold">
                    {DRIVE_BACKUP_FILENAME}
                  </code>{' '}
                  file mein real-time save hoga. Bina is password ke Drive file koi bhi nahi padh sakta.
                </p>

                {setupError && (
                  <div className="bg-red-50 border border-red-300 text-red-800 rounded-md px-3 py-2 font-medium">
                    {setupError}
                  </div>
                )}

                {lastBackupError && (
                  <div className="bg-red-50 border border-red-300 text-red-800 rounded-md px-3 py-2 font-medium">
                    Last Sync Alert: {lastBackupError}
                  </div>
                )}

                <form onSubmit={handleRequestEnableAuto} className="space-y-3 pt-1">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Backup Vault Password (Alag Password) *
                    </label>
                    <div className="relative">
                      <input
                        type={showPwd ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Min 6 characters (different from email password)"
                        className="w-full h-9 pl-3 pr-9 rounded-md border border-[#8fb2d8] bg-white focus:outline-none focus:ring-2 focus:ring-[#15356b]/30"
                        required
                        minLength={6}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwd((v) => !v)}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                        tabIndex={-1}
                      >
                        {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Confirm Backup Password *
                    </label>
                    <input
                      type={showPwd ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter backup vault password"
                      className="w-full h-9 px-3 rounded-md border border-[#8fb2d8] bg-white focus:outline-none focus:ring-2 focus:ring-[#15356b]/30"
                      required
                      minLength={6}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={!driveAccessToken || isSyncingBackup}
                      className="px-4 py-2 rounded-md bg-gradient-to-r from-[#15356b] to-[#1e4b94] hover:from-[#0e254c] hover:to-[#173a75] text-white font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 shadow-sm"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      {autoBackupEnabled
                        ? 'Update Backup Password & Sync'
                        : 'Enable Real-Time Encrypted Drive Backup'}
                    </button>

                    {autoBackupEnabled && (
                      <button
                        type="button"
                        onClick={onDisableAutoBackup}
                        className="px-3 py-2 rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 font-bold cursor-pointer"
                      >
                        Lock / Pause Session Sync
                      </button>
                    )}
                  </div>
                </form>
              </div>

              {/* Right: Live Backup Status Card */}
              <div className="lg:col-span-5 bg-white rounded-lg border border-[#b9cde6] p-4 space-y-3 shadow-xs">
                <div className="font-bold text-[#15356b] text-sm border-b border-slate-200 pb-2 flex items-center justify-between">
                  <span>Drive Backup Status</span>
                  {checkingDrive && <span className="text-[10px] text-slate-500">Checking...</span>}
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600">Real-Time Auto-Backup:</span>
                    <span
                      className={`font-bold ${
                        autoBackupEnabled && driveAccessToken
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {autoBackupEnabled && driveAccessToken ? 'ACTIVE (Real-Time)' : 'Not Active'}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600">Backup File in Drive:</span>
                    <span className="font-num font-semibold text-slate-900">
                      {driveFileMeta ? 'Saved ✓' : 'Not Created Yet'}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600">Last Synced:</span>
                    <span className="font-num text-slate-800">
                      {lastBackupAt
                        ? new Date(lastBackupAt).toLocaleString('en-IN')
                        : driveFileMeta?.modifiedTime
                          ? new Date(driveFileMeta.modifiedTime).toLocaleString('en-IN')
                          : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600">Records Covered:</span>
                    <span className="font-num font-bold text-[#15356b]">
                      {vouchers.length} Bills · {parties.length} Parties · {items.length} Items
                    </span>
                  </div>
                  {driveFileMeta?.size && (
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-600">Encrypted File Size:</span>
                      <span className="font-num text-slate-800">
                        {(Number(driveFileMeta.size) / 1024).toFixed(1)} KB
                      </span>
                    </div>
                  )}
                </div>

                <div className="pt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!driveAccessToken || !hasBackupPassword || isSyncingBackup}
                    onClick={() => setConfirmAction('manualSync')}
                    className="flex-1 px-3 py-2 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingBackup ? 'animate-spin' : ''}`} />
                    {isSyncingBackup ? 'Syncing...' : 'Backup Now'}
                  </button>

                  {driveFileMeta && driveAccessToken && (
                    <button
                      type="button"
                      onClick={() => setConfirmAction('deleteDriveFile')}
                      className="px-3 py-2 rounded-md bg-red-50 hover:bg-red-100 border border-red-300 text-red-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                      title="Delete backup file from Google Drive"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* === TAB 2: PASSWORD-PROTECTED DRIVE VAULT VIEWER === */
            <div className="space-y-3">
              {!unlockedData ? (
                <div className="max-w-lg mx-auto bg-white rounded-xl border border-[#b9cde6] p-5 shadow-sm space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-lg bg-[#edf4fc] border border-[#b9cde6] flex items-center justify-center">
                      <Lock className="w-5 h-5 text-[#15356b]" />
                    </div>
                    <div>
                      <div className="font-extrabold text-[#15356b] text-sm">
                        Unlock Encrypted Google Drive Backup
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Enter your separate Backup Password to read all Vouchers, Party Khata &amp; Stock Reports directly from Google Drive.
                      </div>
                    </div>
                  </div>

                  {unlockError && (
                    <div className="bg-red-50 border border-red-300 text-red-800 rounded-md px-3 py-2 font-medium">
                      {unlockError}
                    </div>
                  )}

                  <form onSubmit={handleFetchAndUnlock} className="space-y-3">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        Drive Backup Password *
                      </label>
                      <div className="relative">
                        <input
                          type={showUnlockPwd ? 'text' : 'password'}
                          value={unlockPassword}
                          onChange={(e) => setUnlockPassword(e.target.value)}
                          placeholder="Enter your separate backup password..."
                          className="w-full h-9 pl-3 pr-9 rounded-md border border-[#8fb2d8] bg-white focus:outline-none focus:ring-2 focus:ring-[#15356b]/30"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowUnlockPwd((v) => !v)}
                          className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                          tabIndex={-1}
                        >
                          {showUnlockPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={!driveAccessToken || unlocking}
                      className="w-full py-2.5 rounded-md bg-gradient-to-r from-[#15356b] to-[#1e4b94] hover:from-[#0e254c] hover:to-[#173a75] text-white font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Unlock className="w-4 h-4" />
                      {unlocking ? 'Decrypting Drive Backup...' : 'Unlock & Access All Details / Reports'}
                    </button>
                  </form>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Unlocked Header Bar */}
                  <div className="bg-emerald-50 border border-emerald-300 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-emerald-900 font-bold">
                      <Unlock className="w-4 h-4 text-emerald-700" />
                      <span>
                        Vault Unlocked — {unlockedData.company.companyName} (Backup:{' '}
                        {new Date(unlockedData.exportedAt).toLocaleString('en-IN')})
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadDecryptedJson}
                        className="px-2.5 py-1 rounded bg-white border border-emerald-400 text-emerald-900 font-bold text-[11px] inline-flex items-center gap-1 hover:bg-emerald-100 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download Decrypted JSON
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUnlockedData(null);
                          setDriveEnvelope(null);
                        }}
                        className="px-2.5 py-1 rounded bg-slate-800 text-white font-bold text-[11px] inline-flex items-center gap-1 hover:bg-slate-900 cursor-pointer"
                      >
                        <Lock className="w-3 h-3" />
                        Lock Vault
                      </button>
                    </div>
                  </div>

                  {/* Vault Report Sub-Tabs */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ['overview', 'Summary'],
                          ['vouchers', `Vouchers (${unlockedData.vouchers.length})`],
                          ['parties', `Party Udhar (${unlockedData.parties.length})`],
                          ['stock', `Loose Stock (${unlockedData.items.length})`],
                          ['rates', `Metal Rates (${unlockedData.rates.length})`],
                        ] as [VaultSubTab, string][]
                      ).map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setVaultTab(k)}
                          className={`px-3 py-1 rounded-md font-bold text-xs cursor-pointer ${
                            vaultTab === k
                              ? 'bg-[#15356b] text-white'
                              : 'bg-white border border-[#b9cde6] text-[#15356b] hover:bg-[#edf4fc]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {(vaultTab === 'vouchers' || vaultTab === 'parties') && (
                      <input
                        type="text"
                        value={vaultSearch}
                        onChange={(e) => setVaultSearch(e.target.value)}
                        placeholder="Search backup records..."
                        className="h-7 px-2.5 rounded-md border border-[#8fb2d8] bg-white text-xs w-56"
                      />
                    )}
                  </div>

                  {/* Sub-Tab Views */}
                  {vaultTab === 'overview' && vaultStats && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="bg-white rounded-lg border border-[#b9cde6] p-3">
                        <div className="text-[11px] text-slate-500 font-semibold">Net Cash Receivable</div>
                        <div className="text-lg font-num font-extrabold text-[#15356b] mt-0.5">
                          ₹{fmtCash(vaultStats.totalCashDr)} ({drCrLabel(vaultStats.totalCashDr)})
                        </div>
                      </div>
                      <div className="bg-[#fefce8] rounded-lg border border-[#fde047] p-3">
                        <div className="text-[11px] text-[#854d0e] font-semibold">Net Fine Gold Udhar</div>
                        <div className="text-lg font-num font-extrabold text-[#713f12] mt-0.5">
                          {fmtWt(vaultStats.totalGoldDr)} g ({drCrLabel(vaultStats.totalGoldDr)})
                        </div>
                      </div>
                      <div className="bg-[#faf5ff] rounded-lg border border-[#d8b4fe] p-3">
                        <div className="text-[11px] text-[#581c87] font-semibold">Net Fine Silver Udhar</div>
                        <div className="text-lg font-num font-extrabold text-[#4c1d95] mt-0.5">
                          {fmtWt(vaultStats.totalSilverDr)} g ({drCrLabel(vaultStats.totalSilverDr)})
                        </div>
                      </div>
                    </div>
                  )}

                  {vaultTab === 'vouchers' && (
                    <div className="bg-white rounded-lg border border-[#b9cde6] overflow-auto max-h-[340px]">
                      <table className="w-full text-[11px] border-collapse">
                        <thead className="sticky top-0 bg-[#edf4fc] text-[#15356b] border-b border-[#b9cde6]">
                          <tr>
                            <th className="px-2 py-1.5 text-left">Date</th>
                            <th className="px-2 py-1.5 text-left">V.No</th>
                            <th className="px-2 py-1.5 text-left">Mode</th>
                            <th className="px-2 py-1.5 text-left">Customer / Mobile</th>
                            <th className="px-2 py-1.5 text-right">Bill Cash (₹)</th>
                            <th className="px-2 py-1.5 text-right">Fine Au (g)</th>
                            <th className="px-2 py-1.5 text-right">Fine Ag (g)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredVaultVouchers.map((v) => (
                            <tr key={v.id} className="border-b border-slate-100 hover:bg-slate-50">
                              <td className="px-2 py-1.5 font-num">{fmtDateDDMMYYYY(v.date)}</td>
                              <td className="px-2 py-1.5 font-num font-bold text-[#15356b]">{v.voucherNo}</td>
                              <td className="px-2 py-1.5">{v.voucherMode}</td>
                              <td className="px-2 py-1.5">
                                <span className="font-semibold">{v.billingName || v.partyName}</span>
                                {v.billingPhone && (
                                  <span className="text-slate-500 ml-1 font-num">({v.billingPhone})</span>
                                )}
                              </td>
                              <td className="px-2 py-1.5 text-right font-num font-bold">
                                ₹{fmtCash(v.billCash)}
                              </td>
                              <td className="px-2 py-1.5 text-right font-num text-[#854d0e]">
                                {v.billFineGold ? fmtWt(v.billFineGold) : '—'}
                              </td>
                              <td className="px-2 py-1.5 text-right font-num text-[#581c87]">
                                {v.billFineSilver ? fmtWt(v.billFineSilver) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {vaultTab === 'parties' && (
                    <div className="bg-white rounded-lg border border-[#b9cde6] overflow-auto max-h-[340px]">
                      <table className="w-full text-[11px] border-collapse">
                        <thead className="sticky top-0 bg-[#edf4fc] text-[#15356b] border-b border-[#b9cde6]">
                          <tr>
                            <th className="px-2 py-1.5 text-left">Party Name</th>
                            <th className="px-2 py-1.5 text-left">Group</th>
                            <th className="px-2 py-1.5 text-left">Mobile</th>
                            <th className="px-2 py-1.5 text-right">Cash Bal (₹)</th>
                            <th className="px-2 py-1.5 text-right">Fine Gold (g)</th>
                            <th className="px-2 py-1.5 text-right">Fine Silver (g)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredVaultParties.map((p) => (
                            <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
                              <td className="px-2 py-1.5 font-bold text-slate-900">{p.name}</td>
                              <td className="px-2 py-1.5 text-slate-600">{p.group}</td>
                              <td className="px-2 py-1.5 font-num">{p.phone || '—'}</td>
                              <td className="px-2 py-1.5 text-right font-num font-bold">
                                ₹{fmtCash(p.currentCash)} {drCrLabel(p.currentCash)}
                              </td>
                              <td className="px-2 py-1.5 text-right font-num font-bold text-[#854d0e]">
                                {fmtWt(p.currentFineGold)} {drCrLabel(p.currentFineGold)}
                              </td>
                              <td className="px-2 py-1.5 text-right font-num font-bold text-[#581c87]">
                                {fmtWt(p.currentFineSilver)} {drCrLabel(p.currentFineSilver)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {vaultTab === 'stock' && (
                    <div className="bg-white rounded-lg border border-[#b9cde6] overflow-auto max-h-[340px]">
                      <table className="w-full text-[11px] border-collapse">
                        <thead className="sticky top-0 bg-[#edf4fc] text-[#15356b] border-b border-[#b9cde6]">
                          <tr>
                            <th className="px-2 py-1.5 text-left">Item Name</th>
                            <th className="px-2 py-1.5 text-left">Metal</th>
                            <th className="px-2 py-1.5 text-right">Gross Wt (g)</th>
                            <th className="px-2 py-1.5 text-right">Fine Wt (g)</th>
                            <th className="px-2 py-1.5 text-right">Diamond (Ct)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {unlockedData.items.map((it) => (
                            <tr key={it.id} className="border-b border-slate-100 hover:bg-slate-50">
                              <td className="px-2 py-1.5 font-bold">{it.name}</td>
                              <td className="px-2 py-1.5">{it.metal}</td>
                              <td className="px-2 py-1.5 text-right font-num">{fmtWt(it.currentGrossWt)}</td>
                              <td className="px-2 py-1.5 text-right font-num font-bold">{fmtWt(it.currentFineWt)}</td>
                              <td className="px-2 py-1.5 text-right font-num">{fmtCt(it.currentDiaCt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {vaultTab === 'rates' && (
                    <div className="bg-white rounded-lg border border-[#b9cde6] overflow-auto max-h-[340px]">
                      <table className="w-full text-[11px] border-collapse">
                        <thead className="sticky top-0 bg-[#edf4fc] text-[#15356b] border-b border-[#b9cde6]">
                          <tr>
                            <th className="px-2 py-1.5 text-left">Date</th>
                            <th className="px-2 py-1.5 text-right">Gold 24K (/10g)</th>
                            <th className="px-2 py-1.5 text-right">Gold 22K (/10g)</th>
                            <th className="px-2 py-1.5 text-right">Silver (/kg)</th>
                            <th className="px-2 py-1.5 text-right">Diamond (/ct)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {unlockedData.rates.map((r) => (
                            <tr key={r.id} className="border-b border-slate-100 hover:bg-slate-50">
                              <td className="px-2 py-1.5 font-num font-bold">{fmtDateDDMMYYYY(r.date)}</td>
                              <td className="px-2 py-1.5 text-right font-num">₹{fmtCash(r.gold24kPer10g)}</td>
                              <td className="px-2 py-1.5 text-right font-num">₹{fmtCash(r.gold22kPer10g)}</td>
                              <td className="px-2 py-1.5 text-right font-num">₹{fmtCash(r.silver999PerKg)}</td>
                              <td className="px-2 py-1.5 text-right font-num">₹{fmtCash(r.diamondPerCt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
