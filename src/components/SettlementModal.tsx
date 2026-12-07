import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, X } from 'lucide-react';
import type { MetalRate, SettlementType, VoucherSettlement } from '../types/erp';
import { computeCashWaterfall, fmtCash, fmtWt, round2, round3, roundOff } from '../utils/calculations';

interface SettlementModalProps {
  type: SettlementType;
  defaultMetal?: 'Gold' | 'Silver';
  latestRate: MetalRate | null;
  currentBillBalCash: number;
  currentBillBalGold: number;
  currentBillBalSilver: number;
  partyNetCash: number; // negative = customer has Cr/Jama cash deposit!
  partyNetGold: number; // positive = customer has Dr/Naam fine gold udhar
  partyNetSilver: number;
  onClose: () => void;
  onConfirm: (settlement: VoucherSettlement) => void;
}

const TITLES: Record<SettlementType, string> = {
  Receipt: '1. Cash / Bank Receipt (Jamā / Deposit from Party)',
  MetalBhav: '2. Amount After Bhav Cutting (Deposit ↔ Fine Metal)',
  MetalReceipt: '3. Gold / Silver × Tunch% = Fine Metal Receipt',
  OldPurchase: '4. Old Gold / Silver × Tunch% = Fine Metal (URD)',
  ItemReturn: '5. Item Return (Gross − Less × (Tunch+Wast)% = Fine / Cash)',
  Payment: '6. Cash / Bank Payment (Paid to Party)',
  MetalPaid: '7. Metal Paid (Fine Gold / Silver Issued)',
  RateBooking: '8. Advance Metal Rate Booking',
  Transfer: 'Balance Transfer / Adjustment',
};

export const SettlementModal: React.FC<SettlementModalProps> = ({
  type,
  defaultMetal = 'Gold',
  latestRate,
  currentBillBalCash,
  currentBillBalGold,
  currentBillBalSilver,
  partyNetCash,
  partyNetGold,
  partyNetSilver,
  onClose,
  onConfirm,
}) => {
  const defaultGoldBhav = roundOff(latestRate?.gold24kPer10g || 88500);
  const defaultSilverBhav = roundOff(latestRate?.silver999PerKg || 98500);

  // Split party rupee balance clearly: + = Pending Amount (Dia/Stone/Lab/HM), - = Deposit Available for Bhav Cutting
  const pendingCashAmt = partyNetCash > 0 ? roundOff(partyNetCash) : 0;
  const availableDepositCash = partyNetCash < 0 ? roundOff(Math.abs(partyNetCash)) : 0;

  const [paymentMode, setPaymentMode] = useState('Cash');
  const [cashAmt, setCashAmt] = useState<string>(
    type === 'Receipt' && currentBillBalCash > 0
      ? String(roundOff(currentBillBalCash))
      : type === 'Payment' && currentBillBalCash < 0
        ? String(roundOff(Math.abs(currentBillBalCash)))
        : ''
  );
  const [rateFixLater, setRateFixLater] = useState<boolean>(type === 'Receipt');

  const [metalType, setMetalType] = useState<'Gold' | 'Silver'>(defaultMetal);
  // Balance always stays in Fine Gold / Fine Silver, so Bhav Cutting defaults to Deposit -> Fine Metal!
  const [bhavDirection, setBhavDirection] = useState<'DEPOSIT_TO_METAL' | 'METAL_TO_CASH'>(
    'DEPOSIT_TO_METAL'
  );
  const [depositToConvert, setDepositToConvert] = useState<string>(
    availableDepositCash > 0 ? String(availableDepositCash) : ''
  );

  const initialMetalBal =
    defaultMetal === 'Silver'
      ? currentBillBalSilver > 0
        ? currentBillBalSilver
        : partyNetSilver
      : currentBillBalGold > 0
        ? currentBillBalGold
        : partyNetGold;

  const [grossWt, setGrossWt] = useState<string>(
    (type === 'MetalBhav' || type === 'RateBooking') && initialMetalBal > 0
      ? String(round3(initialMetalBal))
      : ''
  );
  const [lessWt, setLessWt] = useState<string>('0');
  const [tunch, setTunch] = useState<string>(
    type === 'OldPurchase'
      ? '91.60'
      : type === 'ItemReturn'
        ? defaultMetal === 'Silver'
          ? '70.00'
          : '83.50'
        : type === 'MetalReceipt' || type === 'MetalPaid'
          ? '99.50'
          : '100'
  );
  const [wastage, setWastage] = useState<string>(type === 'ItemReturn' ? '0' : '0');
  // Start Gold/Silver rate BLANK in MetalBhav so Fine Gold/Silver never deducts until rate is explicitly entered!
  const [bhavRate, setBhavRate] = useState<string>(
    type === 'MetalBhav'
      ? ''
      : String(defaultMetal === 'Silver' ? defaultSilverBhav : defaultGoldBhav)
  );
  // Old Gold & Item Return default to FineMetal (Old Gold * Tunch% = Fine Gold!), with 1-click option to settle in Cash after Bhav Cutting
  const [settleIn, setSettleIn] = useState<'FineMetal' | 'Cash'>('FineMetal');
  const [transferCash, setTransferCash] = useState<string>('0');
  const [transferGold, setTransferGold] = useState<string>('0');
  const [transferSilver, setTransferSilver] = useState<string>('0');
  const [narration, setNarration] = useState<string>('');

  const todayRefRate = metalType === 'Gold' ? defaultGoldBhav : defaultSilverBhav;

  const handleMetalChange = (nextMetal: 'Gold' | 'Silver') => {
    setMetalType(nextMetal);
    setBhavRate(type === 'MetalBhav' ? '' : String(nextMetal === 'Gold' ? defaultGoldBhav : defaultSilverBhav));
    if (nextMetal === 'Silver' && (currentBillBalSilver > 0 || partyNetSilver > 0) && !grossWt) {
      setGrossWt(String(round3(currentBillBalSilver > 0 ? currentBillBalSilver : partyNetSilver)));
    }
  };

  const preview = useMemo(() => {
    const gw = round3(Math.max(0, Number(grossWt) || 0));
    const lw = round3(Math.max(0, Number(lessWt) || 0));
    const netWt = round3(Math.max(0, gw - lw));
    const t = round2(Math.min(100, Math.max(0, Number(tunch) || 0)));
    const w = type === 'ItemReturn' ? round2(Math.min(100, Math.max(0, Number(wastage) || 0))) : 0;
    const rate = round2(Math.max(0, Number(bhavRate) || 0));
    const cash = roundOff(Math.max(0, Number(cashAmt) || 0));
    const depAmt = roundOff(Math.max(0, Number(depositToConvert) || 0));

    const fineWt = round3((netWt * (t + w)) / 100);
    const ratePerGram = metalType === 'Gold' ? rate / 10 : rate / 1000;

    let cashDelta = 0;
    let fineGoldDelta = 0;
    let fineSilverDelta = 0;
    let label = '';
    let finalMetalWt = fineWt;

    const receiptWf = computeCashWaterfall({
      prevCash: partyNetCash,
      amountReceived: cash,
      bhavRate: 0,
      metalType,
    });

    if (type === 'Receipt') {
      cashDelta = -roundOff(cash);
      label =
        receiptWf.clearedPending > 0 && receiptWf.addedToDeposit > 0
          ? `Receipt (${paymentMode}: Pending ₹${fmtCash(receiptWf.clearedPending)} + Deposit ₹${fmtCash(receiptWf.addedToDeposit)})`
          : rateFixLater && receiptWf.totalDepositAvailable > 0
            ? `Cash Deposit (${paymentMode} · Rate Fix Later)`
            : `Cash Receipt (${paymentMode})`;
    } else if (type === 'Payment') {
      cashDelta = roundOff(cash);
      label = `Cash Payment (${paymentMode})`;
    } else if (type === 'MetalBhav') {
      if (bhavDirection === 'DEPOSIT_TO_METAL') {
        const effectiveDep = Math.min(depAmt, availableDepositCash > 0 ? availableDepositCash : depAmt);
        const convertedWt = rate > 0 && ratePerGram > 0 ? round3(effectiveDep / ratePerGram) : 0;
        finalMetalWt = convertedWt;
        cashDelta = convertedWt > 0 ? roundOff(effectiveDep) : 0; // Consumes Cr cash deposit only when rate > 0!
        if (metalType === 'Gold') fineGoldDelta = -convertedWt;
        else fineSilverDelta = -convertedWt;
        label = `Bhav Cut (${metalType} @₹${fmtCash(rate)} → ${fmtWt(convertedWt)}g)`;
      } else {
        const convertedCash = rate > 0 ? roundOff(gw * ratePerGram) : 0;
        finalMetalWt = rate > 0 ? gw : 0;
        cashDelta = convertedCash;
        if (metalType === 'Gold') fineGoldDelta = rate > 0 ? -round3(gw) : 0;
        else fineSilverDelta = rate > 0 ? -round3(gw) : 0;
        label = `Bhav Cut (${fmtWt(gw)}g ${metalType} @₹${fmtCash(rate)} = ₹${fmtCash(convertedCash)})`;
      }
    } else if (type === 'MetalReceipt') {
      if (metalType === 'Gold') fineGoldDelta = -fineWt;
      else fineSilverDelta = -fineWt;
      label = `${metalType} × Tunch (${fmtWt(netWt)}g × ${t.toFixed(2)}% = ${fmtWt(fineWt)}g)`;
    } else if (type === 'MetalPaid') {
      if (metalType === 'Gold') fineGoldDelta = fineWt;
      else fineSilverDelta = fineWt;
      label = `Metal Paid (${metalType} ${fmtWt(netWt)}g × ${t.toFixed(2)}% = ${fmtWt(fineWt)}g)`;
    } else if (type === 'OldPurchase') {
      if (settleIn === 'Cash') {
        const val = roundOff(fineWt * ratePerGram);
        cashDelta = -val;
        label = `Old ${metalType} (${fmtWt(netWt)}g × ${t.toFixed(2)}% = ${fmtWt(fineWt)}g @₹${fmtCash(rate)})`;
      } else {
        if (metalType === 'Gold') fineGoldDelta = -fineWt;
        else fineSilverDelta = -fineWt;
        label = `Old ${metalType} (${fmtWt(netWt)}g × ${t.toFixed(2)}% = ${fmtWt(fineWt)}g Fine)`;
      }
    } else if (type === 'ItemReturn') {
      if (settleIn === 'Cash') {
        const val = roundOff(fineWt * ratePerGram);
        cashDelta = -val;
        label = `Item Return (${fmtWt(netWt)}g × ${(t + w).toFixed(2)}% = ${fmtWt(fineWt)}g @₹${fmtCash(rate)})`;
      } else {
        if (metalType === 'Gold') fineGoldDelta = -fineWt;
        else fineSilverDelta = -fineWt;
        label = `Item Return (${fmtWt(netWt)}g × ${(t + w).toFixed(2)}% = ${fmtWt(fineWt)}g Fine)`;
      }
    } else if (type === 'Transfer') {
      cashDelta = roundOff(Number(transferCash) || 0);
      fineGoldDelta = round3(Number(transferGold) || 0);
      fineSilverDelta = round3(Number(transferSilver) || 0);
      label = 'Transfer / Adjustment';
    } else if (type === 'RateBooking') {
      const bookedCash = roundOff(gw * ratePerGram);
      finalMetalWt = gw;
      cashDelta = bookedCash;
      if (metalType === 'Gold') fineGoldDelta = -round3(gw);
      else fineSilverDelta = -round3(gw);
      label = `Rate Booking (${fmtWt(gw)}g ${metalType} @₹${fmtCash(rate)})`;
    }

    const resultingNetCash = roundOff(partyNetCash + cashDelta);
    const resultingNetGold = round3(partyNetGold + fineGoldDelta);
    const resultingNetSilver = round3(partyNetSilver + fineSilverDelta);

    return {
      netWt,
      cashDelta,
      fineGoldDelta,
      fineSilverDelta,
      fineWt,
      label,
      rate,
      wt: finalMetalWt,
      resultingNetCash,
      resultingNetGold,
      resultingNetSilver,
      receiptWf,
    };
  }, [
    type,
    paymentMode,
    cashAmt,
    rateFixLater,
    metalType,
    bhavDirection,
    depositToConvert,
    grossWt,
    lessWt,
    tunch,
    wastage,
    bhavRate,
    settleIn,
    transferCash,
    transferGold,
    transferSilver,
    partyNetCash,
    partyNetGold,
    partyNetSilver,
    availableDepositCash,
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      preview.cashDelta === 0 &&
      preview.fineGoldDelta === 0 &&
      preview.fineSilverDelta === 0
    ) {
      return;
    }

    onConfirm({
      id: `stl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      label: preview.label,
      cashDelta: preview.cashDelta,
      fineGoldDelta: preview.fineGoldDelta,
      fineSilverDelta: preview.fineSilverDelta,
      bhavRate: preview.rate,
      metalWt: preview.wt,
      metalType: type === 'Receipt' || type === 'Payment' || type === 'Transfer' ? 'None' : metalType,
      paymentMode,
      narration:
        narration.trim().slice(0, 120) ||
        (type === 'Receipt' && rateFixLater ? 'CASH RECEIVED (RATE FIX LATER)' : ''),
    });
  };

  return (
    <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px] z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl border-2 border-[#15356b] shadow-2xl w-full max-w-xl overflow-hidden">
        <div className="bg-gradient-to-r from-[#0e254c] to-[#1d478a] text-white px-4 py-2.5 flex items-center justify-between">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-[#fde047]" />
            <span>{TITLES[type]}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-blue-200 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5 text-xs">
          {/* Live Party Running Balance Context Bar */}
          <div className="grid grid-cols-3 gap-2 bg-[#f0f6fd] border border-[#b9cde6] rounded-lg p-2.5">
            <div>
              <div className="text-[10px] text-slate-500 font-semibold">
                {partyNetCash < 0 ? 'Amount Deposit (Bhav Cut)' : 'Pending Amt (Dia/Stn/Lab/HM)'}
              </div>
              <div
                className={`font-num font-bold text-sm ${
                  partyNetCash < 0 ? 'text-emerald-700' : partyNetCash > 0 ? 'text-red-700' : 'text-slate-800'
                }`}
              >
                ₹{fmtCash(Math.abs(partyNetCash))}{' '}
                <span className="text-[10px]">
                  {partyNetCash < 0 ? 'Deposit (Cr)' : partyNetCash > 0 ? 'Pending (Dr)' : 'Nil'}
                </span>
              </div>
            </div>
            <div className="bg-[#fef08a] rounded px-2 py-1 border border-[#eab308]/50">
              <div className="text-[10px] text-[#713f12] font-semibold">Party Fine Gold</div>
              <div className="font-num font-bold text-sm text-[#713f12]">
                {fmtWt(partyNetGold)} g <span className="text-[10px]">{partyNetGold >= 0 ? 'Dr' : 'Cr'}</span>
              </div>
            </div>
            <div className="bg-[#f3e8ff] rounded px-2 py-1 border border-[#c084fc]/50">
              <div className="text-[10px] text-[#4c1d95] font-semibold">Party Fine Silver</div>
              <div className="font-num font-bold text-sm text-[#4c1d95]">
                {fmtWt(partyNetSilver)} g
              </div>
            </div>
          </div>

          {/* 1. Receipt & 6. Payment */}
          {(type === 'Receipt' || type === 'Payment') && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Payment Mode</label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value)}
                    className="w-full rounded border border-[#9cb9d9] px-2.5 py-2 bg-white"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank / RTGS">Bank / RTGS</option>
                    <option value="UPI">UPI</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {type === 'Receipt' ? 'Amount Deposited (₹ Round Off)' : 'Amount Paid (₹ Round Off)'}
                  </label>
                  <input
                    type="number"
                    step="1"
                    required
                    autoFocus
                    value={cashAmt}
                    onChange={(e) => setCashAmt(e.target.value)}
                    className="w-full rounded border border-[#9cb9d9] px-2.5 py-2 font-num text-right font-bold text-sm"
                    placeholder="0"
                  />
                </div>
              </div>

              {type === 'Receipt' && (
                <>
                  {/* Auto Pending-First Waterfall Breakdown */}
                  <div className="bg-[#f0fdf4] border border-emerald-300 rounded-lg p-2.5 space-y-1.5 text-[11px]">
                    <div className="font-bold text-emerald-950">
                      Automatic Payment Adjustment (Pending Clears First → Rest Stays Deposit):
                    </div>
                    <div className="grid grid-cols-2 gap-2 font-num">
                      <div className="bg-white rounded px-2 py-1 border border-slate-200">
                        <span className="font-sans text-[10px] text-slate-500 block">
                          ① Clears Pending Amt (Dia/Stn/Lab/HM)
                        </span>
                        <span className="font-bold text-red-700">
                          ₹{fmtCash(preview.receiptWf.clearedPending)}
                        </span>
                        <span className="font-sans text-[10px] text-slate-500 ml-1">
                          (Left: ₹{fmtCash(preview.receiptWf.remainingPending)})
                        </span>
                      </div>
                      <div className="bg-white rounded px-2 py-1 border border-emerald-300">
                        <span className="font-sans text-[10px] text-emerald-800 block">
                          ② Balance Deposit for Bhav Cutting
                        </span>
                        <span className="font-extrabold text-emerald-700">
                          ₹{fmtCash(preview.receiptWf.totalDepositAvailable)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 bg-[#fefce8] border border-[#eab308]/50 rounded-md px-3 py-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rateFixLater}
                      onChange={(e) => setRateFixLater(e.target.checked)}
                      className="w-4 h-4 accent-[#15356b]"
                    />
                    <div>
                      <div className="font-bold text-[#713f12]">
                        Rate baad mein fix karenge (Keep remaining as Amount Deposit)
                      </div>
                      <div className="text-[10px] text-[#854d0e]">
                        Fine Gold / Silver balance will NOT reduce until you enter Gold/Silver Rate in Bhav Cutting.
                      </div>
                    </div>
                  </label>
                </>
              )}
            </div>
          )}

          {/* 2. Amount After Bhav Cutting & 8. Rate Booking */}
          {(type === 'MetalBhav' || type === 'RateBooking') && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Metal</label>
                  <select
                    value={metalType}
                    onChange={(e) => handleMetalChange(e.target.value as 'Gold' | 'Silver')}
                    className="w-full rounded border border-[#9cb9d9] px-2.5 py-2 bg-white font-semibold"
                  >
                    <option value="Gold">Fine Gold (₹ / 10g)</option>
                    <option value="Silver">Fine Silver (₹ / kg)</option>
                  </select>
                </div>
                {type === 'MetalBhav' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Conversion Mode</label>
                    <select
                      value={bhavDirection}
                      onChange={(e) =>
                        setBhavDirection(e.target.value as 'DEPOSIT_TO_METAL' | 'METAL_TO_CASH')
                      }
                      className="w-full rounded border border-[#9cb9d9] px-2.5 py-2 bg-white font-semibold"
                    >
                      <option value="DEPOSIT_TO_METAL">Deposit Amount → Fine Metal (Less Udhar)</option>
                      <option value="METAL_TO_CASH">Fine Metal Udhar → Rounded Cash Amount</option>
                    </select>
                  </div>
                )}
              </div>

              {type === 'MetalBhav' && bhavDirection === 'DEPOSIT_TO_METAL' ? (
                <div className="space-y-2">
                  {pendingCashAmt > 0 && availableDepositCash === 0 && (
                    <div className="bg-amber-50 border border-amber-300 rounded-md px-2.5 py-1.5 text-[11px] text-amber-950 font-semibold">
                      Pending Amount ₹{fmtCash(pendingCashAmt)} (Dia/Stone/Lab/HM) is due first. Receive client cash in <strong>1. Receipt</strong> first — it clears Pending Amount and puts the remaining balance into Deposit for Bhav Cutting!
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-emerald-800 mb-1">
                        Deposit Amount for Bhav Cut (₹)
                      </label>
                      <input
                        type="number"
                        step="1"
                        required
                        autoFocus
                        value={depositToConvert}
                        onChange={(e) => setDepositToConvert(e.target.value)}
                        className="w-full rounded border border-emerald-400 bg-emerald-50/50 px-2.5 py-2 font-num text-right font-bold text-sm text-emerald-900"
                        placeholder={availableDepositCash > 0 ? String(availableDepositCash) : '0'}
                      />
                      <div className="text-[10px] text-emerald-700 mt-0.5 font-num font-semibold">
                        Available Deposit: ₹{fmtCash(availableDepositCash)}
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="font-semibold text-[#713f12]">
                          {metalType === 'Gold' ? 'Gold Rate (₹ / 10g)' : 'Silver Rate (₹ / kg)'}
                        </label>
                        {todayRefRate > 0 && (
                          <button
                            type="button"
                            onClick={() => setBhavRate(String(todayRefRate))}
                            className="text-[10px] font-bold text-[#15356b] underline cursor-pointer"
                          >
                            Today: ₹{fmtCash(todayRefRate)}
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        step="1"
                        required
                        value={bhavRate}
                        onChange={(e) => setBhavRate(e.target.value)}
                        placeholder="Enter rate to convert"
                        className="w-full rounded border border-[#eab308] bg-[#fefce8] px-2.5 py-2 font-num text-right font-bold text-sm text-[#713f12]"
                      />
                      <div className="text-[10px] text-[#854d0e] mt-0.5 font-num font-bold">
                        {preview.wt > 0
                          ? `Deducts: −${fmtWt(preview.wt)} g Fine ${metalType}`
                          : `Enter ${metalType} Rate to deduct Fine ${metalType}`}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Fine Weight (grams)</label>
                    <input
                      type="number"
                      step="0.001"
                      required
                      autoFocus
                      value={grossWt}
                      onChange={(e) => setGrossWt(e.target.value)}
                      className="w-full rounded border border-[#eab308] px-2.5 py-2 font-num text-right font-bold bg-[#fefce8]"
                      placeholder="0.000"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Bhav Rate ({metalType === 'Gold' ? '₹ / 10g' : '₹ / kg'})
                    </label>
                    <input
                      type="number"
                      step="1"
                      required
                      value={bhavRate}
                      onChange={(e) => setBhavRate(e.target.value)}
                      className="w-full rounded border border-[#9cb9d9] px-2.5 py-2 font-num text-right font-bold"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. Gold/Silver * Tunch%, 4. Old Gold * Tunch%, 5. Item Return, 7. Metal Paid */}
          {(type === 'MetalReceipt' ||
            type === 'MetalPaid' ||
            type === 'OldPurchase' ||
            type === 'ItemReturn') && (
            <div className="space-y-3">
              <div className={`grid gap-2 ${type === 'ItemReturn' ? 'grid-cols-5' : 'grid-cols-4'}`}>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Metal</label>
                  <select
                    value={metalType}
                    onChange={(e) => handleMetalChange(e.target.value as 'Gold' | 'Silver')}
                    className="w-full rounded border border-[#9cb9d9] px-1.5 py-2 bg-white font-semibold"
                  >
                    <option value="Gold">Gold</option>
                    <option value="Silver">Silver</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Gross Wt (g)</label>
                  <input
                    type="number"
                    step="0.001"
                    required
                    autoFocus
                    value={grossWt}
                    onChange={(e) => setGrossWt(e.target.value)}
                    className="w-full rounded border border-[#9cb9d9] px-2 py-2 font-num text-right font-bold"
                    placeholder="0.000"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Less Wt (g)</label>
                  <input
                    type="number"
                    step="0.001"
                    value={lessWt}
                    onChange={(e) => setLessWt(e.target.value)}
                    className="w-full rounded border border-[#9cb9d9] px-2 py-2 font-num text-right"
                    placeholder="0.000"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tunch (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={tunch}
                    onChange={(e) => setTunch(e.target.value)}
                    className="w-full rounded border border-[#9cb9d9] px-2 py-2 font-num text-right font-bold"
                  />
                </div>
                {type === 'ItemReturn' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Wast (%)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={wastage}
                      onChange={(e) => setWastage(e.target.value)}
                      className="w-full rounded border border-[#9cb9d9] px-2 py-2 font-num text-right"
                    />
                  </div>
                )}
              </div>

              {/* Live Formula Banner */}
              <div className="bg-[#fefce8] border border-[#eab308]/60 rounded-md px-3 py-2 flex items-center justify-between font-num text-xs">
                <span className="font-sans font-semibold text-[#854d0e]">
                  Net {fmtWt(preview.netWt)}g × {tunch}
                  {type === 'ItemReturn' && Number(wastage) > 0 ? `+${wastage}` : ''}% =
                </span>
                <span className="text-sm font-extrabold text-[#713f12]">
                  {fmtWt(preview.fineWt)} g Fine {metalType}
                </span>
              </div>

              {(type === 'OldPurchase' || type === 'ItemReturn') && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Credit Customer In</label>
                    <select
                      value={settleIn}
                      onChange={(e) => setSettleIn(e.target.value as 'FineMetal' | 'Cash')}
                      className="w-full rounded border border-[#9cb9d9] px-2 py-2 bg-white font-semibold"
                    >
                      <option value="FineMetal">Fine {metalType} Balance (Recommended)</option>
                      <option value="Cash">Cash Amount (After Bhav Cut, Round Off)</option>
                    </select>
                  </div>
                  {settleIn === 'Cash' && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Bhav Rate ({metalType === 'Gold' ? '₹ / 10g' : '₹ / kg'})
                      </label>
                      <input
                        type="number"
                        step="1"
                        required
                        value={bhavRate}
                        onChange={(e) => setBhavRate(e.target.value)}
                        className="w-full rounded border border-[#9cb9d9] px-2 py-2 font-num text-right font-bold"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Transfer */}
          {type === 'Transfer' && (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Cash (+/- ₹)</label>
                <input
                  type="number"
                  step="1"
                  value={transferCash}
                  onChange={(e) => setTransferCash(e.target.value)}
                  className="w-full rounded border border-[#9cb9d9] px-2 py-1.5 font-num text-right"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Fine Gold (+/- g)</label>
                <input
                  type="number"
                  step="0.001"
                  value={transferGold}
                  onChange={(e) => setTransferGold(e.target.value)}
                  className="w-full rounded border border-[#9cb9d9] px-2 py-1.5 font-num text-right bg-[#fefce8]"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Fine Silver (+/- g)</label>
                <input
                  type="number"
                  step="0.001"
                  value={transferSilver}
                  onChange={(e) => setTransferSilver(e.target.value)}
                  className="w-full rounded border border-[#9cb9d9] px-2 py-1.5 font-num text-right bg-[#faf5ff]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Narration / Remarks</label>
            <input
              type="text"
              maxLength={120}
              value={narration}
              onChange={(e) => setNarration(e.target.value)}
              className="w-full rounded border border-[#9cb9d9] px-2.5 py-1.5"
              placeholder="Optional reference..."
            />
          </div>

          {/* Resulting Balance Preview */}
          <div className="bg-slate-50 border border-slate-300 rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
              <span>After Applying This Entry → New Party Balance (Round Off):</span>
            </div>
            <div className="grid grid-cols-3 gap-2 font-num text-xs font-bold">
              <div className="bg-white rounded border border-slate-300 px-2.5 py-1.5">
                <span className="text-[10px] text-slate-500 block font-sans">
                  {preview.resultingNetCash < 0 ? 'Deposit (For Bhav Cut)' : 'Pending Amt (Dia/Lab/HM)'}
                </span>
                <span
                  className={
                    preview.resultingNetCash < 0
                      ? 'text-emerald-700'
                      : preview.resultingNetCash > 0
                        ? 'text-red-700'
                        : 'text-slate-700'
                  }
                >
                  ₹{fmtCash(Math.abs(preview.resultingNetCash))}{' '}
                  {preview.resultingNetCash < 0 ? 'Deposit' : preview.resultingNetCash > 0 ? 'Pending' : 'Nil'}
                </span>
              </div>
              <div className="bg-[#fef08a] rounded border border-[#eab308]/50 px-2.5 py-1.5 text-[#713f12]">
                <span className="text-[10px] block font-sans">New Fine Gold</span>
                <span>
                  {fmtWt(preview.resultingNetGold)} g {preview.resultingNetGold >= 0 ? 'Dr' : 'Cr'}
                </span>
              </div>
              <div className="bg-[#f3e8ff] rounded border border-[#c084fc]/50 px-2.5 py-1.5 text-[#4c1d95]">
                <span className="text-[10px] block font-sans">New Fine Silver</span>
                <span>{fmtWt(preview.resultingNetSilver)} g</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded border border-slate-300 bg-slate-100 hover:bg-slate-200 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-1.5 rounded bg-[#15803d] hover:bg-[#166534] text-white font-bold cursor-pointer shadow-sm"
            >
              Apply to Voucher
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
