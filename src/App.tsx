import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { auth, clearDriveAccessToken, subscribeDriveAccessToken } from './firebase';
import type {
  ActiveModalView,
  Company,
  Item,
  MetalRate,
  Party,
  Voucher,
  VoucherMode,
} from './types/erp';
import {
  deleteVoucherAtomic,
  ensureOwnerBootstrap,
  saveVoucherAtomic,
  subscribeCompany,
  subscribeItems,
  subscribeMetalRates,
  subscribeParties,
  subscribeVouchers,
  updateCompanySettings,
  updateParty,
} from './services/erpService';
import {
  computeVoucherTotals,
  createEmptyLine,
  fmtDateDDMMYYYY,
  round2,
  round3,
  todayIso,
} from './utils/calculations';
import {
  uploadEncryptedBackupToDrive,
  type DriveFileMeta,
} from './utils/driveBackupService';
import { AuthGate } from './components/AuthGate';
import { TopMenuBar } from './components/TopMenuBar';
import { IssueReceiptVoucher, type VoucherDraftState } from './components/IssueReceiptVoucher';
import {
  CompanySettingsModal,
  ItemsMasterModal,
  MetalRatesModal,
  PartiesMasterModal,
  StampsAreasModal,
} from './components/MastersModals';
import {
  LooseStockReportModal,
  PartyUdharReportModal,
  VoucherRegisterModal,
} from './components/ReportsModals';
import { CalculatorModal } from './components/CalculatorModal';
import { PrintVoucherModal } from './components/PrintVoucherModal';
import { MetalBhavCuttingModal } from './components/MetalBhavCuttingModal';
import { GoogleDriveBackupModal } from './components/GoogleDriveBackupModal';

interface SavedPrintContext {
  draft: VoucherDraftState;
  party: Party | null;
  prevCash: number;
  prevGold: number;
  prevSilver: number;
  prevVoucherRef?: string;
}

function makeBlankDraft(company: Company, mode: VoucherMode = 'Sale'): VoucherDraftState {
  const isGstMode = mode === 'RetailGST';
  const voucherNo = isGstMode
    ? `${company.retailPrefix}${String(company.retailNextNo).padStart(4, '0')}`
    : mode === 'Purchase'
      ? `${company.purPrefix}${String(company.purNextNo).padStart(4, '0')}`
      : `${company.irPrefix}${String(company.irNextNo).padStart(5, '0')}`;

  return {
    id: null,
    voucherNo,
    voucherMode: mode,
    financialYear: company.activeYear,
    date: todayIso(),
    partyId: '',
    billingName: '',
    billingPhone: '',
    billingAddress: '',
    billingGstin: '',
    gstType: isGstMode ? 'CGST_SGST' : 'None',
    gstRate: isGstMode ? company.defaultGstPct || 3 : 0,
    adjustments: 0,
    adjustmentSign: 'Less',
    adjustmentLabel: '',
    lines: [createEmptyLine(mode === 'Purchase' ? 'R' : 'S')],
    settlements: [],
    itemDelivered: true,
    narration: '',
  };
}

function voucherToDraft(v: Voucher): VoucherDraftState {
  return {
    id: v.id,
    voucherNo: v.voucherNo,
    voucherMode: v.voucherMode,
    financialYear: v.financialYear,
    date: v.date,
    partyId: v.partyId,
    billingName: v.billingName,
    billingPhone: v.billingPhone || '',
    billingAddress: v.billingAddress,
    billingGstin: v.billingGstin,
    gstType: v.gstType,
    gstRate: v.gstRate,
    adjustments: Math.abs(v.adjustments || 0),
    adjustmentSign: v.adjustments >= 0 ? 'Add' : 'Less',
    adjustmentLabel: v.adjustmentLabel,
    lines: v.lines.length > 0 ? v.lines : [createEmptyLine('S')],
    settlements: v.settlements || [],
    itemDelivered: v.itemDelivered,
    narration: v.narration,
  };
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [company, setCompany] = useState<Company | null>(null);
  const [parties, setParties] = useState<Party[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [rates, setRates] = useState<MetalRate[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [bootstrapping, setBootstrapping] = useState(false);

  const [activeModal, setActiveModal] = useState<ActiveModalView>(null);
  const [viewingVoucher, setViewingVoucher] = useState<Voucher | null>(null);
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'err' } | null>(null);
  const [savedPrintContext, setSavedPrintContext] = useState<SavedPrintContext | null>(null);

  // Google Drive Real-Time Encrypted Backup state (password & token strictly in memory)
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(false);
  const [isSyncingBackup, setIsSyncingBackup] = useState(false);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [lastBackupError, setLastBackupError] = useState<string | null>(null);
  const [driveFileMeta, setDriveFileMeta] = useState<DriveFileMeta | null>(null);
  const backupPasswordRef = useRef<string | null>(null);
  const lastBackupFingerprintRef = useRef<string>('');

  const [draft, setDraft] = useState<VoucherDraftState>(() => ({
    id: null,
    voucherNo: 'IR/01001',
    voucherMode: 'Sale',
    financialYear: '2026-2027',
    date: todayIso(),
    partyId: '',
    billingName: '',
    billingPhone: '',
    billingAddress: '',
    billingGstin: '',
    gstType: 'None',
    gstRate: 0,
    adjustments: 0,
    adjustmentSign: 'Less',
    adjustmentLabel: '',
    lines: [createEmptyLine('S')],
    settlements: [],
    itemDelivered: true,
    narration: '',
  }));

  const notify = useCallback((msg: string, tone: 'ok' | 'err' = 'ok') => {
    setToast({ msg, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4000);
  }, []);

  // 1. Auth & In-Memory Drive Token Listeners
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (!u) {
        backupPasswordRef.current = null;
        setAutoBackupEnabled(false);
        setDriveFileMeta(null);
        setLastBackupAt(null);
        setLastBackupError(null);
      }
    });
    const unsubToken = subscribeDriveAccessToken(setDriveAccessToken);
    return () => {
      unsubAuth();
      unsubToken();
    };
  }, []);

  // 2. Owner Bootstrap & Real-time Firestore Listeners
  useEffect(() => {
    if (!user) {
      setCompany(null);
      setParties([]);
      setItems([]);
      setRates([]);
      setVouchers([]);
      return;
    }

    let cancelled = false;
    setBootstrapping(true);

    let unsubCompany: (() => void) | undefined;
    let unsubParties: (() => void) | undefined;
    let unsubItems: (() => void) | undefined;
    let unsubRates: (() => void) | undefined;
    let unsubVouchers: (() => void) | undefined;

    ensureOwnerBootstrap(user.uid, user.displayName)
      .then(() => {
        if (cancelled) return;
        unsubCompany = subscribeCompany(user.uid, (c) => {
          setCompany(c);
          if (c) {
            setDraft((prev) =>
              prev.id === null && prev.partyId === '' && prev.lines.every((l) => !l.itemName)
                ? makeBlankDraft(c, prev.voucherMode)
                : prev
            );
          }
        });
        unsubParties = subscribeParties(user.uid, setParties);
        unsubItems = subscribeItems(user.uid, setItems);
        unsubRates = subscribeMetalRates(user.uid, setRates);
        unsubVouchers = subscribeVouchers(user.uid, setVouchers);
      })
      .finally(() => {
        if (!cancelled) setBootstrapping(false);
      });

    return () => {
      cancelled = true;
      unsubCompany?.();
      unsubParties?.();
      unsubItems?.();
      unsubRates?.();
      unsubVouchers?.();
    };
  }, [user]);

  const dataFingerprint = useMemo(() => {
    if (!company) return '';
    return JSON.stringify({
      c: [company.companyName, company.activeYear, company.irNextNo, company.retailNextNo, company.purNextNo],
      v: vouchers.map((x) => [x.id, x.voucherNo, x.billCash, x.billFineGold, x.billFineSilver, x.lines.length, (x.settlements || []).length]),
      p: parties.map((x) => [x.id, x.name, x.phone, x.currentCash, x.currentFineGold, x.currentFineSilver]),
      i: items.map((x) => [x.id, x.name, x.currentGrossWt, x.currentFineWt, x.currentDiaCt]),
      r: rates.map((x) => [x.id, x.date, x.gold24kPer10g, x.silver999PerKg]),
    });
  }, [company, vouchers, parties, items, rates]);

  const executeEncryptedDriveBackup = useCallback(
    async (passwordOverride?: string, silent = false) => {
      const pwd = passwordOverride || backupPasswordRef.current;
      if (!user || !company || !driveAccessToken || !pwd) {
        if (!silent) {
          throw new Error('Connect Google Drive and set your separate Backup Password first.');
        }
        return;
      }
      setIsSyncingBackup(true);
      setLastBackupError(null);
      try {
        const exportedAt = new Date().toISOString();
        const meta = await uploadEncryptedBackupToDrive(
          driveAccessToken,
          {
            version: 1,
            exportedAt,
            ownerEmail: user.email || '',
            company,
            parties,
            items,
            rates,
            vouchers,
          },
          pwd,
          driveFileMeta?.id
        );
        setDriveFileMeta(meta);
        setLastBackupAt(exportedAt);
        lastBackupFingerprintRef.current = dataFingerprint;
        if (!silent) {
          notify('Encrypted backup saved to Google Drive!');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google Drive backup failed.';
        setLastBackupError(msg);
        if (msg.includes('expired')) {
          clearDriveAccessToken();
        }
        if (!silent) {
          throw err;
        }
      } finally {
        setIsSyncingBackup(false);
      }
    },
    [user, company, driveAccessToken, parties, items, rates, vouchers, driveFileMeta?.id, dataFingerprint, notify]
  );

  // Real-time automatic encrypted Google Drive backup after every save/edit/delete
  useEffect(() => {
    if (!autoBackupEnabled || !driveAccessToken || !backupPasswordRef.current || !company || !dataFingerprint) {
      return;
    }
    if (dataFingerprint === lastBackupFingerprintRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      void executeEncryptedDriveBackup(undefined, true);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [autoBackupEnabled, driveAccessToken, company, dataFingerprint, executeEncryptedDriveBackup]);

  const handleEnableAutoBackup = useCallback(
    async (password: string) => {
      backupPasswordRef.current = password;
      setAutoBackupEnabled(true);
      await executeEncryptedDriveBackup(password, false);
    },
    [executeEncryptedDriveBackup]
  );

  const handleDisableAutoBackup = useCallback(() => {
    backupPasswordRef.current = null;
    setAutoBackupEnabled(false);
    notify('Real-time Google Drive auto-backup paused & password cleared from memory.');
  }, [notify]);

  const latestRate = rates[0] || null;

  const yearVouchers = useMemo(() => {
    if (!company) return vouchers;
    return vouchers.filter((v) => v.financialYear === company.activeYear);
  }, [vouchers, company]);

  const findPrevVoucherRef = useCallback(
    (partyId: string, excludeVoucherId?: string | null): string | undefined => {
      const partyHistory = yearVouchers.filter(
        (v) => v.partyId === partyId && v.id !== excludeVoucherId
      );
      const last = partyHistory[partyHistory.length - 1];
      return last ? `${fmtDateDDMMYYYY(last.date)} ${last.voucherNo}` : undefined;
    },
    [yearVouchers]
  );

  const handleNewVoucher = useCallback(
    (mode?: VoucherMode) => {
      if (!company) return;
      setViewingVoucher(null);
      setIsReadOnly(false);
      setConfirmDeleteOpen(false);
      setDraft(makeBlankDraft(company, mode || 'Sale'));
    },
    [company]
  );

  const handleLoadVoucher = useCallback((v: Voucher) => {
    setViewingVoucher(v);
    setDraft(voucherToDraft(v));
    setIsReadOnly(true);
    setConfirmDeleteOpen(false);
  }, []);

  const handleNavigate = useCallback(
    (dir: 'top' | 'prev' | 'next' | 'end') => {
      if (yearVouchers.length === 0) return;
      const curIdx = viewingVoucher
        ? yearVouchers.findIndex((v) => v.id === viewingVoucher.id)
        : -1;
      let targetIdx = 0;
      if (dir === 'top') targetIdx = 0;
      else if (dir === 'end') targetIdx = yearVouchers.length - 1;
      else if (dir === 'prev') targetIdx = curIdx <= 0 ? 0 : curIdx - 1;
      else if (dir === 'next')
        targetIdx =
          curIdx < 0 || curIdx >= yearVouchers.length - 1 ? yearVouchers.length - 1 : curIdx + 1;

      handleLoadVoucher(yearVouchers[targetIdx]);
    },
    [yearVouchers, viewingVoucher, handleLoadVoucher]
  );

  const handleSaveVoucher = useCallback(async () => {
    if (!user || !company || isReadOnly || isSaving) return;
    const party = parties.find((p) => p.id === draft.partyId);
    if (!party) {
      notify('Please select an Account / Party Name before saving.', 'err');
      return;
    }

    // Mandatory Customer/Party Name AND 10-digit Mobile Number for EVERY voucher
    const isCashCustomer =
      party.group === 'Cash/Bank' || party.name.toUpperCase().includes('CASH');
    const resolvedNameCheck = isCashCustomer
      ? draft.billingName.trim()
      : (draft.billingName.trim() || party.name).trim();
    const resolvedPhoneDigits = (draft.billingPhone || party.phone || '').replace(/\D/g, '');

    if (!resolvedNameCheck || (isCashCustomer && resolvedNameCheck.toUpperCase() === party.name.toUpperCase())) {
      notify('Customer / Party Name dalna mandatory hai.', 'err');
      return;
    }
    if (resolvedPhoneDigits.length < 10) {
      notify('10-digit Mobile Number dalna mandatory hai (WhatsApp PDF aur record ke liye).', 'err');
      return;
    }

    const filledLines = draft.lines.filter(
      (l) =>
        l.itemName.trim() !== '' ||
        l.grossWt > 0 ||
        l.itemSaleValue > 0 ||
        l.diaCt > 0 ||
        l.stoneWt > 0
    );
    if (filledLines.length === 0 && draft.settlements.length === 0) {
      notify('Add at least one item row or a 1–8 settlement before saving.', 'err');
      return;
    }

    const prevCash =
      viewingVoucher && viewingVoucher.partyId === party.id
        ? round2(party.currentCash - viewingVoucher.billBalCash)
        : party.currentCash;
    const prevGold =
      viewingVoucher && viewingVoucher.partyId === party.id
        ? round3(party.currentFineGold - viewingVoucher.billBalFineGold)
        : party.currentFineGold;
    const prevSilver =
      viewingVoucher && viewingVoucher.partyId === party.id
        ? round3(party.currentFineSilver - viewingVoucher.billBalFineSilver)
        : party.currentFineSilver;

    const effectiveAdj =
      draft.adjustmentSign === 'Less'
        ? -Math.abs(Number(draft.adjustments) || 0)
        : Math.abs(Number(draft.adjustments) || 0);

    const totals = computeVoucherTotals(
      filledLines,
      draft.settlements,
      draft.gstType,
      draft.gstRate,
      effectiveAdj,
      prevCash,
      prevGold,
      prevSilver
    );

    const resolvedPhone = draft.billingPhone.trim() || party.phone || '';
    const resolvedName = draft.billingName.trim() || party.name;
    const isGstVoucher = draft.gstType !== 'None' || draft.voucherMode === 'RetailGST';
    const finalVoucherNo =
      draft.voucherNo ||
      (isGstVoucher
        ? `${company.retailPrefix}${String(company.retailNextNo).padStart(4, '0')}`
        : `${company.irPrefix}${String(company.irNextNo).padStart(5, '0')}`);

    const snapshotDraft: VoucherDraftState = {
      ...draft,
      voucherNo: finalVoucherNo,
      billingName: resolvedName,
      billingPhone: resolvedPhone,
      lines: filledLines,
    };

    const prevVoucherRef = findPrevVoucherRef(party.id, viewingVoucher?.id);

    setIsSaving(true);
    try {
      await saveVoucherAtomic({
        ownerId: user.uid,
        company,
        existingVoucher: viewingVoucher,
        parties,
        items,
        voucherPayload: {
          voucherNo: finalVoucherNo,
          voucherMode: draft.voucherMode,
          financialYear: company.activeYear,
          date: draft.date,
          partyId: party.id,
          partyName: party.name,
          partyGroup: party.group,
          billingName: resolvedName,
          billingPhone: resolvedPhone,
          billingAddress: draft.billingAddress || party.address,
          billingGstin: draft.billingGstin || party.gstin,
          gstType: draft.gstType,
          gstRate: draft.gstRate,
          gstAmount: totals.gstAmount,
          adjustments: effectiveAdj,
          adjustmentLabel: draft.adjustmentLabel,
          lines: filledLines,
          settlements: draft.settlements,
          issueCash: totals.issueCash,
          issueFineGold: totals.issueFineGold,
          issueFineSilver: totals.issueFineSilver,
          receiptCash: totals.receiptCash,
          receiptFineGold: totals.receiptFineGold,
          receiptFineSilver: totals.receiptFineSilver,
          billCash: totals.billCash,
          billFineGold: totals.billFineGold,
          billFineSilver: totals.billFineSilver,
          prevCash,
          prevFineGold: prevGold,
          prevFineSilver: prevSilver,
          billBalCash: totals.billBalCash,
          billBalFineGold: totals.billBalFineGold,
          billBalFineSilver: totals.billBalFineSilver,
          netBalCash: totals.netBalCash,
          netBalFineGold: totals.netBalFineGold,
          netBalFineSilver: totals.netBalFineSilver,
          issueNwtG: totals.issueNwtG,
          issueNwtS: totals.issueNwtS,
          issueDiaWt: totals.issueDiaWt,
          issueStnWt: totals.issueStnWt,
          issueGwtG: totals.issueGwtG,
          receiptNwtG: totals.receiptNwtG,
          receiptNwtS: totals.receiptNwtS,
          receiptDiaWt: totals.receiptDiaWt,
          receiptStnWt: totals.receiptStnWt,
          receiptGwtG: totals.receiptGwtG,
          itemDelivered: draft.itemDelivered,
          narration: draft.narration,
        },
      });

      // If profiled party had no saved phone, store the newly entered mobile on their profile automatically
      if (!isCashCustomer && !party.phone && resolvedPhone) {
        void updateParty(party, { phone: resolvedPhone }).catch(() => {
          // Non-blocking profile phone sync
        });
      }

      notify(
        viewingVoucher
          ? `Voucher ${finalVoucherNo} updated! Opening Print Preview & PDF WhatsApp...`
          : `Voucher ${finalVoucherNo} saved! Opening Print Preview & PDF WhatsApp...`
      );

      // Capture snapshot and AUTO-OPEN Print Preview + WhatsApp right after Save!
      setSavedPrintContext({
        draft: snapshotDraft,
        party,
        prevCash,
        prevGold,
        prevSilver,
        prevVoucherRef,
      });
      setActiveModal('printVoucher');

      // Prepare clean next voucher with separate GST vs No-GST incremented sequence
      const nextComp: Company = viewingVoucher
        ? company
        : {
            ...company,
            irNextNo:
              !isGstVoucher && draft.voucherMode !== 'Purchase'
                ? company.irNextNo + 1
                : company.irNextNo,
            retailNextNo: isGstVoucher ? company.retailNextNo + 1 : company.retailNextNo,
            purNextNo:
              !isGstVoucher && draft.voucherMode === 'Purchase'
                ? company.purNextNo + 1
                : company.purNextNo,
          };
      setViewingVoucher(null);
      setIsReadOnly(false);
      setDraft(makeBlankDraft(nextComp, draft.voucherMode));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save voucher', 'err');
    } finally {
      setIsSaving(false);
    }
  }, [user, company, isReadOnly, isSaving, parties, items, draft, viewingVoucher, findPrevVoucherRef, notify]);

  const handleConfirmDelete = async () => {
    if (!viewingVoucher || !company) return;
    setIsSaving(true);
    try {
      await deleteVoucherAtomic({ voucher: viewingVoucher, parties, items });
      notify(`Voucher ${viewingVoucher.voucherNo} deleted & balances reversed.`);
      setConfirmDeleteOpen(false);
      handleNewVoucher('Sale');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete voucher', 'err');
    } finally {
      setIsSaving(false);
    }
  };

  const handleChangeYear = async (year: string) => {
    if (!company) return;
    try {
      await updateCompanySettings(company, { activeYear: year });
      setViewingVoucher(null);
      setIsReadOnly(false);
      notify(`Switched active Financial Year to ${year}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to switch year', 'err');
    }
  };

  // Global Keyboard Shortcuts + Enter/Tab Next-Box Navigation across all forms
  useEffect(() => {
    if (!user || !company) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!activeModal) {
          void handleSaveVoucher();
        }
        return;
      } else if (e.ctrlKey && e.key === 'F1') {
        e.preventDefault();
        setActiveModal('parties');
        return;
      } else if (e.ctrlKey && e.key === 'F2') {
        e.preventDefault();
        setActiveModal('stampsAreas');
        return;
      } else if (e.ctrlKey && e.key === 'F5') {
        e.preventDefault();
        setActiveModal('items');
        return;
      } else if (e.ctrlKey && e.key === 'F6') {
        e.preventDefault();
        setActiveModal('metalRates');
        return;
      } else if (e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setActiveModal('findVoucher');
        return;
      } else if (e.key === 'F7' && !e.ctrlKey) {
        e.preventDefault();
        setActiveModal(null);
        handleNewVoucher('Sale');
        return;
      } else if (e.key === 'F8' && !e.ctrlKey) {
        e.preventDefault();
        setActiveModal(null);
        handleNewVoucher('RetailGST');
        return;
      } else if (e.key === 'F9' && !e.ctrlKey) {
        e.preventDefault();
        setActiveModal('metalBhavCut');
        return;
      }

      // Enter / Shift+Enter acts like Tab / Shift+Tab to move cursor to next/prev box
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        const tag = target.tagName;
        const isEditableInput =
          tag === 'INPUT' &&
          !['submit', 'button', 'reset', 'file'].includes(
            ((target as HTMLInputElement).type || '').toLowerCase()
          );
        const isSelect = tag === 'SELECT';
        if (!isEditableInput && !isSelect) return;
        if (target.dataset.enterSubmit === 'true') return;

        const formScope = target.closest('form');
        const scope = formScope || target.closest('[data-voucher-scope]') || document.body;
        const selector = formScope
          ? 'input:not([type="hidden"]):not([type="button"]):not([type="reset"]):not(:disabled):not([readonly]), select:not(:disabled), textarea:not(:disabled), button[type="submit"]:not(:disabled)'
          : 'input:not([type="hidden"]):not([type="button"]):not([type="reset"]):not(:disabled):not([readonly]), select:not(:disabled), textarea:not(:disabled)';

        const focusables = Array.from(scope.querySelectorAll<HTMLElement>(selector)).filter(
          (el) => el.offsetParent !== null && el.tabIndex >= 0
        );
        const currentIdx = focusables.indexOf(target);
        if (currentIdx === -1) return;

        const nextIdx = e.shiftKey ? currentIdx - 1 : currentIdx + 1;
        if (nextIdx >= 0 && nextIdx < focusables.length) {
          e.preventDefault();
          const nextEl = focusables[nextIdx];
          nextEl.focus();
          if (
            nextEl instanceof HTMLInputElement &&
            ['text', 'number', 'tel', 'search'].includes((nextEl.type || 'text').toLowerCase())
          ) {
            nextEl.select();
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [user, company, activeModal, handleSaveVoucher, handleNewVoucher]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#e8f0fa] flex items-center justify-center text-xs font-semibold text-[#15356b]">
        Initializing SwarnaLedger ERP...
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  if (bootstrapping || !company) {
    return (
      <div className="min-h-screen bg-[#e8f0fa] flex items-center justify-center text-xs font-semibold text-[#15356b]">
        Syncing your Jewellery Cloud Vault...
      </div>
    );
  }

  const selectedParty = parties.find((p) => p.id === draft.partyId) || null;
  const printPrevCash =
    viewingVoucher && selectedParty && viewingVoucher.partyId === selectedParty.id
      ? viewingVoucher.prevCash
      : selectedParty?.currentCash || 0;
  const printPrevGold =
    viewingVoucher && selectedParty && viewingVoucher.partyId === selectedParty.id
      ? viewingVoucher.prevFineGold
      : selectedParty?.currentFineGold || 0;
  const printPrevSilver =
    viewingVoucher && selectedParty && viewingVoucher.partyId === selectedParty.id
      ? viewingVoucher.prevFineSilver
      : selectedParty?.currentFineSilver || 0;
  const currentPrevRef = selectedParty
    ? findPrevVoucherRef(selectedParty.id, viewingVoucher?.id)
    : undefined;

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#e8f0fa]">
      <TopMenuBar
        company={company}
        latestRate={latestRate}
        userEmail={user.email || ''}
        activeVoucherMode={draft.voucherMode}
        driveBackupActive={Boolean(autoBackupEnabled && driveAccessToken)}
        onOpenModal={setActiveModal}
        onNewVoucherMode={(m) => {
          setActiveModal(null);
          handleNewVoucher(m);
        }}
        onChangeYear={handleChangeYear}
        onSignOut={() => {
          backupPasswordRef.current = null;
          clearDriveAccessToken();
          void signOut(auth);
        }}
      />

      {/* Toast Feedback Bar */}
      {toast && (
        <div
          className={`no-print px-4 py-1.5 text-xs font-bold flex items-center justify-between border-b ${
            toast.tone === 'err'
              ? 'bg-red-100 text-red-900 border-red-300'
              : 'bg-emerald-100 text-emerald-900 border-emerald-300'
          }`}
        >
          <span>{toast.msg}</span>
          <button type="button" onClick={() => setToast(null)} className="underline text-[11px] cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Inline Delete Confirmation Bar (No window.confirm!) */}
      {confirmDeleteOpen && viewingVoucher && (
        <div className="no-print bg-red-50 border-b-2 border-red-400 px-4 py-2 flex items-center justify-between text-xs text-red-900">
          <span className="font-bold">
            Delete voucher {viewingVoucher.voucherNo} ({viewingVoucher.partyName})? This will reverse its Party Udhar &amp; Loose Stock entries atomically.
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(false)}
              className="px-3 py-1 rounded bg-white border border-slate-300 text-slate-700 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={handleConfirmDelete}
              className="px-3 py-1 rounded bg-red-700 hover:bg-red-800 text-white font-bold cursor-pointer"
            >
              {isSaving ? 'Deleting...' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      )}

      {/* Main Issue & Receipt Voucher Workstation */}
      <IssueReceiptVoucher
        ownerId={user.uid}
        company={company}
        parties={parties}
        items={items}
        latestRate={latestRate}
        vouchers={yearVouchers}
        draft={draft}
        isReadOnly={isReadOnly}
        isSaving={isSaving}
        viewingVoucher={viewingVoucher}
        onChangeDraft={setDraft}
        onSave={handleSaveVoucher}
        onNew={handleNewVoucher}
        onOpenFind={() => setActiveModal('findVoucher')}
        onEnableModify={() => setIsReadOnly(false)}
        onDelete={async () => setConfirmDeleteOpen(true)}
        onPrint={() => {
          setSavedPrintContext(null);
          setActiveModal('printVoucher');
        }}
        onNavigate={handleNavigate}
        onNotify={notify}
      />

      {/* === ACTIVE MODALS === */}
      {activeModal === 'parties' && (
        <PartiesMasterModal
          ownerId={user.uid}
          company={company}
          parties={parties}
          onClose={() => setActiveModal(null)}
          onNotify={notify}
        />
      )}

      {(activeModal === 'items' || activeModal === 'openingStock') && (
        <ItemsMasterModal
          ownerId={user.uid}
          company={company}
          items={items}
          openingStockFocus={activeModal === 'openingStock'}
          onClose={() => setActiveModal(null)}
          onNotify={notify}
        />
      )}

      {activeModal === 'metalRates' && (
        <MetalRatesModal
          ownerId={user.uid}
          rates={rates}
          onClose={() => setActiveModal(null)}
          onNotify={notify}
        />
      )}

      {activeModal === 'metalBhavCut' && (
        <MetalBhavCuttingModal
          ownerId={user.uid}
          company={company}
          parties={parties}
          items={items}
          latestRate={latestRate}
          onClose={() => setActiveModal(null)}
          onSuccess={(msg) => notify(msg, 'ok')}
          onError={(msg) => notify(msg, 'err')}
        />
      )}

      {activeModal === 'stampsAreas' && (
        <StampsAreasModal
          company={company}
          onClose={() => setActiveModal(null)}
          onNotify={notify}
        />
      )}

      {activeModal === 'companySettings' && (
        <CompanySettingsModal
          company={company}
          onClose={() => setActiveModal(null)}
          onNotify={notify}
        />
      )}

      {activeModal === 'stockReport' && (
        <LooseStockReportModal
          items={items}
          latestRate={latestRate}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'partyReport' && (
        <PartyUdharReportModal
          parties={parties}
          vouchers={yearVouchers}
          onSelectVoucher={handleLoadVoucher}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'dailyBook' && (
        <VoucherRegisterModal
          title={`Daily Book (Day Book) — FY ${company.activeYear}`}
          vouchers={yearVouchers}
          modePreset="all"
          onSelectVoucher={handleLoadVoucher}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'salePurchaseReport' && (
        <VoucherRegisterModal
          title={`Sale, Retail 3% GST & Purchase Register — FY ${company.activeYear}`}
          vouchers={yearVouchers}
          modePreset="salePurchase"
          onSelectVoucher={handleLoadVoucher}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'karigarApprovalReport' && (
        <VoucherRegisterModal
          title={`Karigar & Approval / Memo Report — FY ${company.activeYear}`}
          vouchers={yearVouchers}
          modePreset="karigarApproval"
          onSelectVoucher={handleLoadVoucher}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'findVoucher' && (
        <VoucherRegisterModal
          title={`Find Voucher — FY ${company.activeYear}`}
          vouchers={yearVouchers}
          modePreset="all"
          onSelectVoucher={handleLoadVoucher}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'calculator' && (
        <CalculatorModal onClose={() => setActiveModal(null)} />
      )}

      {activeModal === 'driveBackup' && (
        <GoogleDriveBackupModal
          userEmail={user.email || ''}
          driveAccessToken={driveAccessToken}
          autoBackupEnabled={autoBackupEnabled}
          hasBackupPassword={Boolean(backupPasswordRef.current)}
          isSyncingBackup={isSyncingBackup}
          lastBackupAt={lastBackupAt}
          lastBackupError={lastBackupError}
          driveFileMeta={driveFileMeta}
          company={company}
          parties={parties}
          items={items}
          rates={rates}
          vouchers={vouchers}
          onEnableAutoBackup={handleEnableAutoBackup}
          onDisableAutoBackup={handleDisableAutoBackup}
          onManualBackupNow={executeEncryptedDriveBackup}
          onDriveMetaUpdated={setDriveFileMeta}
          onNotify={notify}
          onClose={() => setActiveModal(null)}
        />
      )}

      {activeModal === 'printVoucher' && (
        <PrintVoucherModal
          company={company}
          party={savedPrintContext ? savedPrintContext.party : selectedParty}
          draft={savedPrintContext ? savedPrintContext.draft : draft}
          prevCash={savedPrintContext ? savedPrintContext.prevCash : printPrevCash}
          prevGold={savedPrintContext ? savedPrintContext.prevGold : printPrevGold}
          prevSilver={savedPrintContext ? savedPrintContext.prevSilver : printPrevSilver}
          prevVoucherRef={savedPrintContext ? savedPrintContext.prevVoucherRef : currentPrevRef}
          driveAccessToken={driveAccessToken}
          userEmail={user.email || ''}
          onClose={() => {
            setSavedPrintContext(null);
            setActiveModal(null);
          }}
        />
      )}
    </div>
  );
}
