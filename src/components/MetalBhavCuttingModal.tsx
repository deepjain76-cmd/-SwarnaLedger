import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Coins, Wallet } from 'lucide-react';
import type { Company, Item, MetalRate, Party, VoucherSettlement } from '../types/erp';
import { saveVoucherAtomic } from '../services/erpService';
import {
  computeCashWaterfall,
  fmtCash,
  fmtWt,
  round3,
  roundOff,
  todayIso,
} from '../utils/calculations';
import { ModalFrame } from './MastersModals';

interface MetalBhavCuttingModalProps {
  ownerId: string;
  company: Company;
  parties: Party[];
  items: Item[];
  latestRate: MetalRate | null;
  onClose: () => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

/**
 * Dedicated Metal Bhav Cutting & Cash Deposit Workstation:
 * - Balance always stays in Fine Gold / Fine Silver (g).
 * - Diamond / Stone / Labour / HM charges show in Pending Amount (Dr).
 * - When client gives money: Pending Amount clears FIRST, remaining stays as Deposit for Bhav Cutting
 *   (Fine Gold/Silver does NOT reduce until Gold/Silver Rate is entered!).
 * - When Gold/Silver Rate is entered: Deposit converts into Fine Gold/Silver and deducts from
 *   Previous Fine Gold/Silver Balance, showing Remaining Fine Gold/Silver!
 */
export const MetalBhavCuttingModal: React.FC<MetalBhavCuttingModalProps> = ({
  ownerId,
  company,
  parties,
  items,
  latestRate,
  onClose,
  onSuccess,
  onError,
}) => {
  // Prioritize parties with Cash Deposit (Cr) first, then Pending / Metal balances
  const sortedParties = useMemo(() => {
    return [...parties].sort((a, b) => {
      const aDep = a.currentCash < 0 ? 1 : 0;
      const bDep = b.currentCash < 0 ? 1 : 0;
      if (bDep !== aDep) return bDep - aDep;
      return (b.currentFineGold + b.currentFineSilver) - (a.currentFineGold + a.currentFineSilver);
    });
  }, [parties]);

  const firstParty = sortedParties[0] || null;
  const detectMetal = (p: Party | null): 'Gold' | 'Silver' => {
    if (p && p.currentFineSilver > 0 && p.currentFineGold <= 0) return 'Silver';
    return 'Gold';
  };

  const [partyId, setPartyId] = useState<string>(firstParty?.id || '');
  const [metalType, setMetalType] = useState<'Gold' | 'Silver'>(() => detectMetal(firstParty));
  const [date, setDate] = useState<string>(todayIso());
  const [paymentMode, setPaymentMode] = useState<string>('Cash');

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === partyId) || null,
    [parties, partyId]
  );

  const prevCash = roundOff(selectedParty?.currentCash || 0);
  const prevPending = prevCash > 0 ? prevCash : 0;
  const existingDeposit = prevCash < 0 ? Math.abs(prevCash) : 0;

  // 'EXISTING_DEPOSIT' converts party's already-deposited Cr cash; 'NEW_PAYMENT' receives fresh cash (clears Pending first!)
  const [entryMode, setEntryMode] = useState<'EXISTING_DEPOSIT' | 'NEW_PAYMENT'>(
    existingDeposit > 0 ? 'EXISTING_DEPOSIT' : 'NEW_PAYMENT'
  );

  const [cutDepositInput, setCutDepositInput] = useState<string>(
    existingDeposit > 0 ? String(existingDeposit) : ''
  );
  const [freshCashReceived, setFreshCashReceived] = useState<string>('');
  // Gold / Silver Rate starts BLANK so Fine Gold/Silver NEVER reduces until rate is explicitly input!
  const [bhavRate, setBhavRate] = useState<string>('');
  const [narration, setNarration] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const todayRefRate =
    metalType === 'Gold'
      ? roundOff(latestRate?.gold24kPer10g || 0)
      : roundOff(latestRate?.silver999PerKg || 0);

  const handlePartyChange = (nextId: string) => {
    setPartyId(nextId);
    const p = parties.find((x) => x.id === nextId) || null;
    setMetalType(detectMetal(p));
    setBhavRate('');
    const dep = p && p.currentCash < 0 ? roundOff(Math.abs(p.currentCash)) : 0;
    if (dep > 0) {
      setEntryMode('EXISTING_DEPOSIT');
      setCutDepositInput(String(dep));
      setFreshCashReceived('');
    } else {
      setEntryMode('NEW_PAYMENT');
      setCutDepositInput('');
      setFreshCashReceived('');
    }
  };

  const handleMetalChange = (m: 'Gold' | 'Silver') => {
    setMetalType(m);
    setBhavRate('');
  };

  const calc = useMemo(() => {
    const rate = Math.max(0, Number(bhavRate) || 0);
    const amountReceived =
      entryMode === 'NEW_PAYMENT' ? roundOff(Math.max(0, Number(freshCashReceived) || 0)) : 0;
    const customCut =
      entryMode === 'EXISTING_DEPOSIT'
        ? roundOff(Math.max(0, Number(cutDepositInput) || 0))
        : null;

    const wf = computeCashWaterfall({
      prevCash,
      amountReceived,
      bhavRate: rate,
      metalType,
      customBhavCutAmount: customCut,
    });

    const prevGold = round3(selectedParty?.currentFineGold || 0);
    const prevSilver = round3(selectedParty?.currentFineSilver || 0);

    const newGold = metalType === 'Gold' ? round3(prevGold - wf.convertedFineWt) : prevGold;
    const newSilver = metalType === 'Silver' ? round3(prevSilver - wf.convertedFineWt) : prevSilver;

    return {
      ...wf,
      rate,
      prevGold,
      prevSilver,
      newGold,
      newSilver,
    };
  }, [bhavRate, cutDepositInput, entryMode, freshCashReceived, metalType, prevCash, selectedParty]);

  const canSubmit =
    Boolean(selectedParty) &&
    ((entryMode === 'EXISTING_DEPOSIT' && calc.bhavCutAmount > 0 && calc.convertedFineWt > 0) ||
      (entryMode === 'NEW_PAYMENT' && calc.amountReceived > 0));

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParty || !canSubmit) return;

    setSaving(true);
    try {
      const voucherNo = `${company.irPrefix}${String(company.irNextNo).padStart(5, '0')}`;
      const settlements: VoucherSettlement[] = [];

      // 1) If fresh payment received: post Receipt first (clears Pending Amount first, balance stays Deposit)
      if (entryMode === 'NEW_PAYMENT' && calc.amountReceived > 0) {
        const rcptNote =
          calc.clearedPending > 0 && calc.addedToDeposit > 0
            ? `Cleared Pending ₹${fmtCash(calc.clearedPending)} + Deposit ₹${fmtCash(calc.addedToDeposit)}`
            : calc.clearedPending > 0
              ? `Cleared Pending Amount (${paymentMode})`
              : `Cash Deposit (${paymentMode}${calc.rate <= 0 ? ' · Rate Fix Later' : ''})`;

        settlements.push({
          id: `stl_${Date.now()}_rcpt`,
          type: 'Receipt',
          label: `Cash Receipt (${paymentMode})`,
          cashDelta: -calc.amountReceived,
          fineGoldDelta: 0,
          fineSilverDelta: 0,
          bhavRate: 0,
          metalWt: 0,
          metalType: 'None',
          paymentMode,
          narration: narration.trim() || rcptNote,
        });
      }

      // 2) If Gold / Silver Rate entered & deposit > 0: convert Deposit to Fine Gold / Silver & deduct from Balance!
      if (calc.bhavCutAmount > 0 && calc.convertedFineWt > 0 && calc.rate > 0) {
        const bhavLabel = `Sale ${metalType} Bhav @${fmtCash(calc.rate)} X 100.00`;
        settlements.push({
          id: `stl_${Date.now()}_bhav`,
          type: 'MetalBhav',
          label: bhavLabel,
          cashDelta: calc.bhavCutAmount,
          fineGoldDelta: metalType === 'Gold' ? -calc.convertedFineWt : 0,
          fineSilverDelta: metalType === 'Silver' ? -calc.convertedFineWt : 0,
          bhavRate: calc.rate,
          metalWt: calc.convertedFineWt,
          metalType,
          paymentMode: 'Bhav Cut',
          narration: narration.trim() || bhavLabel,
        });
      }

      const billBalCash = roundOff(settlements.reduce((acc, s) => acc + s.cashDelta, 0));
      const billBalFineGold = round3(settlements.reduce((acc, s) => acc + s.fineGoldDelta, 0));
      const billBalFineSilver = round3(settlements.reduce((acc, s) => acc + s.fineSilverDelta, 0));

      const summaryNarration =
        narration.trim() ||
        (calc.convertedFineWt > 0
          ? `Bhav Cut ${metalType} @₹${fmtCash(calc.rate)} → −${fmtWt(calc.convertedFineWt)}g Fine ${metalType}`
          : `Cash Deposit ₹${fmtCash(calc.amountReceived)} (Rate Fix Later)`);

      await saveVoucherAtomic({
        ownerId,
        company,
        existingVoucher: null,
        parties,
        items,
        voucherPayload: {
          voucherNo,
          voucherMode: 'Accounting',
          financialYear: company.activeYear,
          date,
          partyId: selectedParty.id,
          partyName: selectedParty.name,
          partyGroup: selectedParty.group,
          billingName: selectedParty.name,
          billingPhone: selectedParty.phone || '',
          billingAddress: selectedParty.address || '',
          billingGstin: selectedParty.gstin || '',
          gstType: 'None',
          gstRate: 0,
          gstAmount: 0,
          adjustments: 0,
          adjustmentLabel: '',
          lines: [],
          settlements,
          issueCash: 0,
          issueFineGold: 0,
          issueFineSilver: 0,
          receiptCash: 0,
          receiptFineGold: 0,
          receiptFineSilver: 0,
          billCash: 0,
          billFineGold: 0,
          billFineSilver: 0,
          prevCash,
          prevFineGold: calc.prevGold,
          prevFineSilver: calc.prevSilver,
          billBalCash,
          billBalFineGold,
          billBalFineSilver,
          netBalCash: calc.resultingCash,
          netBalFineGold: calc.newGold,
          netBalFineSilver: calc.newSilver,
          issueNwtG: 0,
          issueNwtS: 0,
          issueDiaWt: 0,
          issueStnWt: 0,
          issueGwtG: 0,
          receiptNwtG: 0,
          receiptNwtS: 0,
          receiptDiaWt: 0,
          receiptStnWt: 0,
          receiptGwtG: 0,
          itemDelivered: true,
          narration: summaryNarration,
        },
      });

      if (calc.convertedFineWt > 0) {
        onSuccess(
          `${selectedParty.name}: ${
            calc.clearedPending > 0 ? `Cleared Pending ₹${fmtCash(calc.clearedPending)} + ` : ''
          }Converted ₹${fmtCash(calc.bhavCutAmount)} @ ₹${fmtCash(calc.rate)} → −${fmtWt(
            calc.convertedFineWt
          )}g Fine ${metalType}! Remaining Fine ${metalType}: ${fmtWt(
            metalType === 'Gold' ? calc.newGold : calc.newSilver
          )}g`
        );
      } else {
        onSuccess(
          `${selectedParty.name}: Received ₹${fmtCash(calc.amountReceived)}${
            calc.clearedPending > 0 ? ` (Cleared Pending ₹${fmtCash(calc.clearedPending)})` : ''
          }. Deposit for Bhav Cut: ₹${fmtCash(calc.remainingDeposit)} (Fine ${metalType} unchanged until rate is entered).`
        );
      }
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to post Metal Bhav cutting');
    } finally {
      setSaving(false);
    }
  };

  const activePrevFine = metalType === 'Gold' ? calc.prevGold : calc.prevSilver;
  const activeNewFine = metalType === 'Gold' ? calc.newGold : calc.newSilver;

  return (
    <ModalFrame
      title="Metal Bhav Cutting — Pending Clear & Deposit → Fine Gold / Silver"
      onClose={onClose}
    >
      <form onSubmit={handleConvert} className="space-y-3.5 text-xs">
        {/* 1. Party & Date Selection */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">Select Party Account</label>
            <select
              required
              value={partyId}
              onChange={(e) => handlePartyChange(e.target.value)}
              className="w-full rounded border border-[#8fb2d8] bg-white px-2.5 py-2 font-bold text-slate-900"
            >
              {sortedParties.length === 0 && <option value="">-- No Parties Created Yet --</option>}
              {sortedParties.map((p) => {
                const dep = p.currentCash < 0 ? roundOff(Math.abs(p.currentCash)) : 0;
                const pend = p.currentCash > 0 ? roundOff(p.currentCash) : 0;
                return (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {dep > 0 ? ` — Deposit: ₹${fmtCash(dep)}` : ''}
                    {pend > 0 ? ` — Pending: ₹${fmtCash(pend)}` : ''}
                    {p.currentFineGold !== 0 ? ` · Au: ${fmtWt(p.currentFineGold)}g` : ''}
                    {p.currentFineSilver !== 0 ? ` · Ag: ${fmtWt(p.currentFineSilver)}g` : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Date</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded border border-[#8fb2d8] bg-white px-2.5 py-2 font-num"
            />
          </div>
        </div>

        {/* 2. Party Current Balances (Pending Amt vs Deposit vs Fine Gold / Silver) */}
        {selectedParty && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[#f0f6fd] border border-[#b9cde6] rounded-lg p-2.5">
            <div className="bg-white rounded px-2.5 py-1.5 border border-red-200">
              <div className="text-[10px] font-bold text-red-700">Pending Amt (Dia/Stn/Lab/HM)</div>
              <div className={`text-sm font-num font-extrabold ${prevPending > 0 ? 'text-red-700' : 'text-slate-400'}`}>
                ₹{fmtCash(prevPending)}
              </div>
            </div>
            <div className="bg-emerald-50 rounded px-2.5 py-1.5 border border-emerald-300">
              <div className="text-[10px] font-bold text-emerald-800">Amount Deposit (For Bhav Cut)</div>
              <div className={`text-sm font-num font-extrabold ${existingDeposit > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                ₹{fmtCash(existingDeposit)}
              </div>
            </div>
            <div className="bg-[#fef08a] rounded px-2.5 py-1.5 border border-[#eab308]/60">
              <div className="text-[10px] font-bold text-[#713f12]">Previous Fine Gold</div>
              <div className="text-sm font-num font-extrabold text-[#713f12]">
                {fmtWt(selectedParty.currentFineGold)} g
              </div>
            </div>
            <div className="bg-[#f3e8ff] rounded px-2.5 py-1.5 border border-[#c084fc]/60">
              <div className="text-[10px] font-bold text-[#4c1d95]">Previous Fine Silver</div>
              <div className="text-sm font-num font-extrabold text-[#4c1d95]">
                {fmtWt(selectedParty.currentFineSilver)} g
              </div>
            </div>
          </div>
        )}

        {/* 3. Mode Toggle: Convert Existing Deposit vs Receive Fresh Payment (Clear Pending First) */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setEntryMode('EXISTING_DEPOSIT');
              if (existingDeposit > 0) setCutDepositInput(String(existingDeposit));
            }}
            className={`px-3 py-2 rounded-lg border font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              entryMode === 'EXISTING_DEPOSIT'
                ? 'bg-[#15356b] text-white border-[#15356b] shadow-sm'
                : 'bg-white text-slate-700 border-[#b9cde6] hover:bg-[#edf4fc]'
            }`}
          >
            <Coins className="w-3.5 h-3.5" />
            <span>Cut Existing Deposit (₹{fmtCash(existingDeposit)})</span>
          </button>
          <button
            type="button"
            onClick={() => setEntryMode('NEW_PAYMENT')}
            className={`px-3 py-2 rounded-lg border font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              entryMode === 'NEW_PAYMENT'
                ? 'bg-[#15356b] text-white border-[#15356b] shadow-sm'
                : 'bg-white text-slate-700 border-[#b9cde6] hover:bg-[#edf4fc]'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>Receive Client Amount → Clear Pending &amp; Cut Bhav</span>
          </button>
        </div>

        {/* 4. Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Convert To Metal</label>
            <select
              value={metalType}
              onChange={(e) => handleMetalChange(e.target.value as 'Gold' | 'Silver')}
              className="w-full rounded border border-[#8fb2d8] bg-white px-2.5 py-2 font-semibold"
            >
              <option value="Gold">Fine Gold (₹ / 10g)</option>
              <option value="Silver">Fine Silver (₹ / kg)</option>
            </select>
          </div>

          {entryMode === 'EXISTING_DEPOSIT' ? (
            <div>
              <label className="block font-bold text-emerald-800 mb-1">
                Deposit Amount to Convert (₹)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                max={existingDeposit > 0 ? existingDeposit : undefined}
                required
                value={cutDepositInput}
                onChange={(e) => setCutDepositInput(e.target.value)}
                placeholder={existingDeposit > 0 ? String(existingDeposit) : '0 (No deposit yet)'}
                className="w-full rounded border border-emerald-400 bg-emerald-50/50 px-2.5 py-2 font-num text-right font-bold text-sm text-emerald-900"
              />
              {existingDeposit === 0 && (
                <div className="text-[10px] text-amber-800 mt-0.5 font-semibold">
                  No existing deposit. Switch to &ldquo;Receive Client Amount&rdquo; tab.
                </div>
              )}
            </div>
          ) : (
            <div>
              <label className="block font-bold text-emerald-800 mb-1">
                Client Amount Given (₹)
              </label>
              <div className="flex gap-1">
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                  className="w-20 rounded border border-[#8fb2d8] bg-white px-1 py-2 text-[11px] font-semibold"
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank">Bank</option>
                  <option value="UPI">UPI</option>
                </select>
                <input
                  type="number"
                  step="1"
                  min="1"
                  required
                  autoFocus
                  value={freshCashReceived}
                  onChange={(e) => setFreshCashReceived(e.target.value)}
                  placeholder="e.g. 305000"
                  className="flex-1 min-w-0 rounded border border-emerald-400 bg-emerald-50/50 px-2.5 py-2 font-num text-right font-bold text-sm text-emerald-900"
                />
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-bold text-[#713f12]">
                {metalType === 'Gold' ? 'Gold Rate (₹ / 10g)' : 'Silver Rate (₹ / kg)'}
              </label>
              {todayRefRate > 0 && (
                <button
                  type="button"
                  onClick={() => setBhavRate(String(todayRefRate))}
                  className="text-[10px] font-bold text-[#15356b] underline cursor-pointer hover:text-blue-900"
                >
                  Today: ₹{fmtCash(todayRefRate)}
                </button>
              )}
            </div>
            <input
              type="number"
              step="1"
              min="0"
              value={bhavRate}
              onChange={(e) => setBhavRate(e.target.value)}
              placeholder="Leave blank = Deposit only"
              className="w-full rounded border border-[#eab308] bg-[#fefce8] px-2.5 py-2 font-num text-right font-bold text-sm text-[#713f12]"
            />
          </div>
        </div>

        {/* 5. Live Step-by-Step Waterfall Calculation Box */}
        <div className="bg-gradient-to-r from-[#fefce8] to-[#f0fdf4] border-2 border-[#eab308]/60 rounded-lg p-3.5 space-y-2">
          {entryMode === 'NEW_PAYMENT' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pb-2 border-b border-[#eab308]/30 text-[11px]">
              <div className="bg-white/80 rounded px-2.5 py-1.5 border border-slate-200">
                <div className="text-[10px] font-bold text-slate-500">① Clears Pending Amt First</div>
                <div className="font-num font-extrabold text-red-700">
                  ₹{fmtCash(calc.clearedPending)}
                  <span className="text-[10px] font-normal text-slate-600 ml-1">
                    (Left: ₹{fmtCash(calc.remainingPending)})
                  </span>
                </div>
              </div>
              <div className="bg-white/80 rounded px-2.5 py-1.5 border border-emerald-200">
                <div className="text-[10px] font-bold text-emerald-800">② Balance for Bhav Cutting</div>
                <div className="font-num font-extrabold text-emerald-800">
                  ₹{fmtCash(calc.totalDepositAvailable)}
                </div>
              </div>
              <div className="bg-white/80 rounded px-2.5 py-1.5 border border-amber-300">
                <div className="text-[10px] font-bold text-[#713f12]">③ Rate Status</div>
                <div className="font-bold text-[#713f12]">
                  {calc.rate > 0 ? `@ ₹${fmtCash(calc.rate)}` : 'Rate Blank → Keep Deposit'}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-800 flex items-center gap-1.5">
              <ArrowLeftRight className="w-4 h-4 text-[#15356b]" />
              {calc.rate > 0
                ? `Converted Fine ${metalType} (Less from Previous Balance)`
                : `Enter ${metalType} Rate above to convert Deposit → Fine ${metalType}`}
            </span>
            <span className="text-lg font-num font-extrabold text-[#713f12]">
              {calc.convertedFineWt > 0 ? `− ${fmtWt(calc.convertedFineWt)} g` : '0.000 g (No Deduction)'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[#eab308]/30 font-num text-xs">
            <div className="bg-white/90 rounded px-2.5 py-1.5 border border-slate-200">
              <span className="font-sans text-[10px] text-slate-500 block">Remaining Pending Amt</span>
              <span className={`font-bold ${calc.remainingPending > 0 ? 'text-red-700' : 'text-slate-600'}`}>
                ₹{fmtCash(calc.remainingPending)}
              </span>
            </div>
            <div className="bg-white/90 rounded px-2.5 py-1.5 border border-emerald-200">
              <span className="font-sans text-[10px] text-emerald-800 block">Remaining Deposit (Cr)</span>
              <span className="font-bold text-emerald-700">₹{fmtCash(calc.remainingDeposit)}</span>
            </div>
            <div
              className={`rounded px-2.5 py-1.5 border ${
                metalType === 'Silver'
                  ? 'bg-[#f3e8ff] border-[#c084fc]/60 text-[#4c1d95]'
                  : 'bg-[#fef08a] border-[#eab308]/60 text-[#713f12]'
              }`}
            >
              <span className="font-sans text-[10px] block font-bold">
                Remaining Fine {metalType} Balance
              </span>
              <span className="font-extrabold text-sm">
                {fmtWt(activePrevFine)} − {fmtWt(calc.convertedFineWt)} = {fmtWt(activeNewFine)} g
              </span>
            </div>
          </div>
        </div>

        <div>
          <label className="block font-semibold text-slate-700 mb-1">Remarks / Narration</label>
          <input
            type="text"
            maxLength={120}
            value={narration}
            onChange={(e) => setNarration(e.target.value)}
            placeholder={
              calc.rate > 0
                ? `Sale ${metalType} Bhav @${fmtCash(calc.rate)} X 100.00`
                : 'CASH RECEIVED (RATE FIX LATER)'
            }
            className="w-full rounded border border-[#8fb2d8] px-2.5 py-1.5"
          />
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded border border-slate-300 bg-slate-100 font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !canSubmit}
            className="px-5 py-2 rounded bg-[#15803d] hover:bg-[#166534] text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {saving
                ? 'Saving...'
                : calc.convertedFineWt > 0
                  ? `Confirm Bhav Cut & Less ${fmtWt(calc.convertedFineWt)}g Fine ${metalType}`
                  : 'Save Cash Receipt (Clear Pending & Keep Deposit)'}
            </span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
};
