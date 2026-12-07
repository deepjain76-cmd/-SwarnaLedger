import type {
  GstType,
  Item,
  LineTranType,
  MetalRate,
  PrintOptions,
  VoucherLine,
  VoucherMode,
  VoucherSettlement,
} from '../types/erp';

export const DEFAULT_PRINT_OPTIONS: PrintOptions = {
  paperSize: '10x15',
  itemNamePrint: true,
  tagNoPrint: false,
  huidPrint: false,
  certNoPrint: false,
  goldWeight: true,
  goldRate: true,
  goldAmount: true,
  goldTunch: true,
  goldWastage: true,
  diamondWeight: true,
  diamondRate: true,
  diamondAmount: true,
  stoneWeight: true,
  stoneRate: true,
  stoneAmount: true,
  silverWeight: true,
  silverRate: true,
  silverAmount: true,
  silverTunch: true,
  silverWastage: true,
  hallmarkOther: true,
  labourRate: true,
  labourAmount: true,
  oldOrnamentPrint: true,
  previousBalancePrint: true,
};

/** Whole-rupee standard round-off used across all monetary jewellery calculations */
export function roundOff(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val);
}

export function round3(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 1000) / 1000;
}

export function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function fmtWt(val: number): string {
  const n = round3(val || 0);
  return n === 0 ? '0.000' : n.toFixed(3);
}

export function fmtWtBlankZero(val: number): string {
  const n = round3(val || 0);
  return Math.abs(n) < 0.0005 ? '' : n.toFixed(3);
}

export function fmtCt(val: number): string {
  const n = round2(val || 0);
  return n === 0 ? '0.00' : n.toFixed(2);
}

export function fmtCash(val: number): string {
  const n = roundOff(val || 0);
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

export function fmtCashPlain(val: number): string {
  const n = roundOff(val || 0);
  return n === 0 ? '' : String(n);
}

export function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fmtDateDDMMYYYY(iso: string): string {
  if (!iso || !iso.includes('-')) return iso || '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function createEmptyLine(tran: LineTranType = 'S', metal: 'Gold' | 'Silver' = 'Gold'): VoucherLine {
  return {
    id: `ln_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    tran,
    itemId: '',
    itemName: '',
    metal,
    remarks: '',
    stamp: '',
    tagNo: '',
    huid: '',
    certNo: '',
    pcs: 0,
    grossWt: 0,
    lessWt: 0,
    netWt: 0,
    tunch: 0,
    wastage: 0,
    rate: 0,
    metalValue: 0,
    diaCt: 0,
    diaRate: 0,
    diaAmt: 0,
    stoneWt: 0,
    stoneRate: 0,
    stoneAmt: 0,
    hallmarkAmt: 0,
    labourType: 'Net Wt',
    labourRate: 0,
    labourAmt: 0,
    fixAmt: 0,
    itemSaleValue: 0,
    fineGoldWt: 0,
    fineSilverWt: 0,
  };
}

/**
 * Derive default standard Bhav rate (Gold per 10g, Silver per kg) when switching to Retail GST mode.
 */
export function getRetailBhavRate(item: Item, bhav: MetalRate | null): number {
  if (!bhav) return 0;
  if (item.metal === 'Gold') {
    return roundOff(bhav.gold24kPer10g);
  }
  if (item.metal === 'Silver') {
    return roundOff(bhav.silver999PerKg);
  }
  return 0;
}

/**
 * Core Wholesale & Retail Indian Jewellery Calculation Engine (100% Round-Off Based)
 *
 * GOLD:
 *   Net Wt = Gross Wt - Less Wt
 *   Fine Gold = Net Wt × (Tunch + Wastage) / 100   [ALWAYS SHOWN even when Gold Rate > 0!]
 *   If Gold Rate (/10g) > 0:
 *     Metal Value = RoundOff(Fine Gold × (Gold Rate / 10))
 *   Sale Value = RoundOff(Metal Value + (Dia Ct × Dia Rate) + (Stone Wt × Stone Rate) + HM + Labour)
 *
 * SILVER:
 *   Net Wt = Gross Wt - Less Wt
 *   Fine Silver = Net Wt × (Tunch + Wastage) / 100 [ALWAYS SHOWN even when Silver Rate > 0!]
 *   If Silver Rate (/kg) > 0:
 *     Metal Value = RoundOff((Fine Silver / 1000) × Silver Rate)
 *   Sale Value = RoundOff(Metal Value + (Dia Ct × Dia Rate) + (Stone Wt × Stone Rate) + HM + Labour)
 *
 * Note on Udhar posting:
 *   - Line ALWAYS displays Fine Gold / Fine Silver weight even after entering Rate.
 *   - When Rate > 0, metal value is billed in Cash (Sale Value), so it does NOT double-add to Fine Metal Udhar.
 *   - When Rate === 0, Fine Gold / Fine Silver stays in Party's Fine Metal Udhar + other charges in Cash.
 */
export function recalculateLine(line: VoucherLine, _mode: VoucherMode): VoucherLine {
  const grossWt = round3(Math.max(0, Number(line.grossWt) || 0));
  const lessWt = round3(Math.max(0, Number(line.lessWt) || 0));
  const netWt = round3(Math.max(0, grossWt - lessWt));
  const tunch = round2(Math.max(0, Math.min(100, Number(line.tunch) || 0)));
  const wastage = round2(Math.max(0, Math.min(100, Number(line.wastage) || 0)));
  const rate = round2(Math.max(0, Number(line.rate) || 0));
  const pcs = Math.max(0, Math.floor(Number(line.pcs) || 0));
  const diaCt = round2(Math.max(0, Number(line.diaCt) || 0));
  const diaRate = roundOff(Math.max(0, Number(line.diaRate) || 0));
  const stoneWt = round3(Math.max(0, Number(line.stoneWt) || 0));
  const stoneRate = roundOff(Math.max(0, Number(line.stoneRate) || 0));
  const rawStoneAmt = roundOff(Math.max(0, Number(line.stoneAmt) || 0));
  const stoneAmt = stoneWt > 0 && stoneRate > 0 ? roundOff(stoneWt * stoneRate) : rawStoneAmt;
  const hallmarkAmt = roundOff(Math.max(0, Number(line.hallmarkAmt) || 0));
  const labourRate = round2(Math.max(0, Number(line.labourRate) || 0));

  const diaAmt = roundOff(diaCt * diaRate);
  const effectiveFineWt = round3((netWt * (tunch + wastage)) / 100);

  let metalValue = 0;
  let fineGoldWt = 0;
  let fineSilverWt = 0;

  if (line.metal === 'Gold') {
    // Always calculate and display Fine Gold even when Gold Rate is entered!
    fineGoldWt = effectiveFineWt;
    metalValue = rate > 0 ? roundOff(effectiveFineWt * (rate / 10)) : 0;
  } else if (line.metal === 'Silver') {
    // Exact Silver formula: (Gross - Less) * (Tunch + Wast)% = Fine Silver -> (Fine Silver / 1000) * Silver Rate
    fineSilverWt = effectiveFineWt;
    metalValue = rate > 0 ? roundOff((effectiveFineWt / 1000) * rate) : 0;
  } else {
    // Diamond or Stone primary line
    metalValue = rate > 0 ? roundOff(netWt * rate) : 0;
  }

  let labourAmt = 0;
  switch (line.labourType) {
    case 'Net Wt':
      labourAmt = roundOff(netWt * labourRate);
      break;
    case 'Gross Wt':
      labourAmt = roundOff(grossWt * labourRate);
      break;
    case 'Per Pc':
      labourAmt = roundOff(pcs * labourRate);
      break;
    case 'Percent':
      labourAmt = roundOff((metalValue * labourRate) / 100);
      break;
    case 'Fix':
      labourAmt = roundOff(labourRate);
      break;
    default:
      labourAmt = 0;
  }

  const itemSaleValue = roundOff(metalValue + diaAmt + stoneAmt + hallmarkAmt + labourAmt);

  return {
    ...line,
    grossWt,
    lessWt,
    netWt,
    tunch,
    wastage,
    rate,
    pcs,
    metalValue,
    diaCt,
    diaRate,
    diaAmt,
    stoneWt,
    stoneRate,
    stoneAmt,
    hallmarkAmt,
    labourRate,
    labourAmt,
    fixAmt: 0,
    itemSaleValue,
    fineGoldWt,
    fineSilverWt,
  };
}

export interface VoucherComputedTotals {
  issueCash: number;
  issueFineGold: number; // Unfixed Fine Gold posting to Party Udhar (rate === 0)
  issueFineSilver: number; // Unfixed Fine Silver posting to Party Udhar (rate === 0)
  displayIssueFineGold: number; // Total Fine Gold across all S lines (including rate-fixed lines)
  displayIssueFineSilver: number; // Total Fine Silver across all S lines (including rate-fixed lines)
  receiptCash: number;
  receiptFineGold: number;
  receiptFineSilver: number;
  netCashBeforeTax: number;
  netFineGold: number;
  netFineSilver: number;
  gstAmount: number;
  billCash: number;
  billFineGold: number;
  billFineSilver: number;
  settlementCashDelta: number;
  settlementGoldDelta: number;
  settlementSilverDelta: number;
  billBalCash: number;
  billBalFineGold: number;
  billBalFineSilver: number;
  netBalCash: number;
  netBalFineGold: number;
  netBalFineSilver: number;
  issueNwtG: number;
  issueNwtS: number;
  issueDiaWt: number;
  issueStnWt: number;
  issueGwtG: number;
  issueGwtS: number;
  receiptNwtG: number;
  receiptNwtS: number;
  receiptDiaWt: number;
  receiptStnWt: number;
  receiptGwtG: number;
  receiptGwtS: number;
  // Complete Ornament Calculation Breakdown (Net S - R)
  ornamentGoldValue: number;
  ornamentSilverValue: number;
  ornamentGoldFine: number;
  ornamentSilverFine: number;
  ornamentDiaCt: number;
  ornamentDiaValue: number;
  ornamentStnCt: number;
  ornamentStnValue: number;
  ornamentHallmarkValue: number;
  ornamentLabourValue: number;
}

export function computeVoucherTotals(
  lines: VoucherLine[],
  settlements: VoucherSettlement[],
  gstType: GstType,
  gstRate: number,
  adjustments: number,
  prevCash: number,
  prevFineGold: number,
  prevFineSilver: number
): VoucherComputedTotals {
  let issueCash = 0;
  let issueFineGold = 0;
  let issueFineSilver = 0;
  let displayIssueFineGold = 0;
  let displayIssueFineSilver = 0;

  let receiptCash = 0;
  let receiptFineGold = 0;
  let receiptFineSilver = 0;

  let issueNwtG = 0;
  let issueNwtS = 0;
  let issueDiaWt = 0;
  let issueStnWt = 0;
  let issueGwtG = 0;
  let issueGwtS = 0;

  let receiptNwtG = 0;
  let receiptNwtS = 0;
  let receiptDiaWt = 0;
  let receiptStnWt = 0;
  let receiptGwtG = 0;
  let receiptGwtS = 0;

  let ornamentGoldValue = 0;
  let ornamentSilverValue = 0;
  let ornamentGoldFine = 0;
  let ornamentSilverFine = 0;
  let ornamentDiaCt = 0;
  let ornamentDiaValue = 0;
  let ornamentStnCt = 0;
  let ornamentStnValue = 0;
  let ornamentHallmarkValue = 0;
  let ornamentLabourValue = 0;

  for (const l of lines) {
    if (!l.itemName && l.grossWt === 0 && l.itemSaleValue === 0 && l.diaCt === 0 && l.stoneWt === 0) continue;
    const isRateFixed = (Number(l.rate) || 0) > 0;
    const sign = l.tran === 'S' ? 1 : -1;

    if (l.metal === 'Gold') {
      ornamentGoldValue += sign * (Number(l.metalValue) || 0);
      ornamentGoldFine += sign * (Number(l.fineGoldWt) || 0);
    } else if (l.metal === 'Silver') {
      ornamentSilverValue += sign * (Number(l.metalValue) || 0);
      ornamentSilverFine += sign * (Number(l.fineSilverWt) || 0);
    }
    ornamentDiaCt += sign * (Number(l.diaCt) || 0);
    ornamentDiaValue += sign * (Number(l.diaAmt) || 0);
    ornamentStnCt += sign * (Number(l.stoneWt) || 0);
    ornamentStnValue += sign * (Number(l.stoneAmt) || 0);
    ornamentHallmarkValue += sign * (Number(l.hallmarkAmt) || 0);
    ornamentLabourValue += sign * ((Number(l.labourAmt) || 0) + (Number(l.fixAmt) || 0));

    if (l.tran === 'S') {
      issueCash += l.itemSaleValue;
      displayIssueFineGold += l.fineGoldWt;
      displayIssueFineSilver += l.fineSilverWt;
      // Only unfixed lines (rate === 0) post Fine Metal into Party Fine Udhar Balance!
      if (!isRateFixed) {
        issueFineGold += l.fineGoldWt;
        issueFineSilver += l.fineSilverWt;
      }
      if (l.metal === 'Gold') {
        issueNwtG += l.netWt;
        issueGwtG += l.grossWt;
      } else if (l.metal === 'Silver') {
        issueNwtS += l.netWt;
        issueGwtS += l.grossWt;
      }
      issueDiaWt += l.diaCt;
      issueStnWt += l.stoneWt;
    } else {
      receiptCash += l.itemSaleValue;
      if (!isRateFixed) {
        receiptFineGold += l.fineGoldWt;
        receiptFineSilver += l.fineSilverWt;
      }
      if (l.metal === 'Gold') {
        receiptNwtG += l.netWt;
        receiptGwtG += l.grossWt;
      } else if (l.metal === 'Silver') {
        receiptNwtS += l.netWt;
        receiptGwtS += l.grossWt;
      }
      receiptDiaWt += l.diaCt;
      receiptStnWt += l.stoneWt;
    }
  }

  issueCash = roundOff(issueCash);
  issueFineGold = round3(issueFineGold);
  issueFineSilver = round3(issueFineSilver);
  displayIssueFineGold = round3(displayIssueFineGold);
  displayIssueFineSilver = round3(displayIssueFineSilver);
  receiptCash = roundOff(receiptCash);
  receiptFineGold = round3(receiptFineGold);
  receiptFineSilver = round3(receiptFineSilver);

  ornamentGoldValue = roundOff(ornamentGoldValue);
  ornamentSilverValue = roundOff(ornamentSilverValue);
  ornamentGoldFine = round3(ornamentGoldFine);
  ornamentSilverFine = round3(ornamentSilverFine);
  ornamentDiaCt = round3(ornamentDiaCt);
  ornamentDiaValue = roundOff(ornamentDiaValue);
  ornamentStnCt = round3(ornamentStnCt);
  ornamentStnValue = roundOff(ornamentStnValue);
  ornamentHallmarkValue = roundOff(ornamentHallmarkValue);
  ornamentLabourValue = roundOff(ornamentLabourValue);

  const netCashBeforeTax = roundOff(issueCash - receiptCash);
  const netFineGold = round3(issueFineGold - receiptFineGold);
  const netFineSilver = round3(issueFineSilver - receiptFineSilver);

  const effectiveGstRate = gstType === 'None' ? 0 : Math.max(0, Number(gstRate) || 0);
  const gstAmount = effectiveGstRate > 0 ? roundOff((netCashBeforeTax * effectiveGstRate) / 100) : 0;

  const billCash = roundOff(netCashBeforeTax + gstAmount + roundOff(Number(adjustments) || 0));
  const billFineGold = netFineGold;
  const billFineSilver = netFineSilver;

  let settlementCashDelta = 0;
  let settlementGoldDelta = 0;
  let settlementSilverDelta = 0;
  for (const s of settlements) {
    settlementCashDelta += Number(s.cashDelta) || 0;
    settlementGoldDelta += Number(s.fineGoldDelta) || 0;
    settlementSilverDelta += Number(s.fineSilverDelta) || 0;
  }

  settlementCashDelta = roundOff(settlementCashDelta);
  settlementGoldDelta = round3(settlementGoldDelta);
  settlementSilverDelta = round3(settlementSilverDelta);

  const billBalCash = roundOff(billCash + settlementCashDelta);
  const billBalFineGold = round3(billFineGold + settlementGoldDelta);
  const billBalFineSilver = round3(billFineSilver + settlementSilverDelta);

  const netBalCash = roundOff(prevCash + billBalCash);
  const netBalFineGold = round3(prevFineGold + billBalFineGold);
  const netBalFineSilver = round3(prevFineSilver + billBalFineSilver);

  return {
    issueCash,
    issueFineGold,
    issueFineSilver,
    displayIssueFineGold,
    displayIssueFineSilver,
    receiptCash,
    receiptFineGold,
    receiptFineSilver,
    netCashBeforeTax,
    netFineGold,
    netFineSilver,
    gstAmount,
    billCash,
    billFineGold,
    billFineSilver,
    settlementCashDelta,
    settlementGoldDelta,
    settlementSilverDelta,
    billBalCash,
    billBalFineGold,
    billBalFineSilver,
    netBalCash,
    netBalFineGold,
    netBalFineSilver,
    issueNwtG: round3(issueNwtG),
    issueNwtS: round3(issueNwtS),
    issueDiaWt: round3(issueDiaWt),
    issueStnWt: round3(issueStnWt),
    issueGwtG: round3(issueGwtG),
    issueGwtS: round3(issueGwtS),
    receiptNwtG: round3(receiptNwtG),
    receiptNwtS: round3(receiptNwtS),
    receiptDiaWt: round3(receiptDiaWt),
    receiptStnWt: round3(receiptStnWt),
    receiptGwtG: round3(receiptGwtG),
    receiptGwtS: round3(receiptGwtS),
    ornamentGoldValue,
    ornamentSilverValue,
    ornamentGoldFine,
    ornamentSilverFine,
    ornamentDiaCt,
    ornamentDiaValue,
    ornamentStnCt,
    ornamentStnValue,
    ornamentHallmarkValue,
    ornamentLabourValue,
  };
}

export interface CashWaterfallResult {
  prevPending: number; // Positive cash Dr (Diamond / Stone / Labour / HM pending)
  prevDeposit: number; // Existing un-cut Cash Deposit (Cr/Jamā) available for Bhav Cutting
  amountReceived: number;
  clearedPending: number; // Cleared FIRST from amountReceived
  remainingPending: number;
  addedToDeposit: number; // Surplus after clearing Pending Amount
  totalDepositAvailable: number; // prevDeposit + addedToDeposit (available for Bhav Cutting)
  bhavCutAmount: number; // Amount actually converted at Gold/Silver rate
  convertedFineWt: number; // Fine Gold or Fine Silver grams deducted from metal balance
  remainingDeposit: number;
  resultingCash: number; // +remainingPending or -remainingDeposit
}

/**
 * Exact Sarafa / Wholesale Jewellery Payment Waterfall:
 * 1. Pending Amount (Diamond / Stone / Labour / HM) ALWAYS clears FIRST.
 * 2. Remaining amount stays as Amount Deposit (Cr/Jamā) for Bhav Cutting — Fine Gold/Silver does NOT reduce yet.
 * 3. When Gold Rate (/10g) or Silver Rate (/kg) > 0 is entered in Bhav Cutting,
 *    the Deposit converts to Fine Gold/Silver and deducts from Previous Fine Gold/Silver Balance.
 */
export function computeCashWaterfall(params: {
  prevCash: number;
  amountReceived: number;
  bhavRate: number;
  metalType: 'Gold' | 'Silver';
  customBhavCutAmount?: number | null;
}): CashWaterfallResult {
  const prevCash = roundOff(Number(params.prevCash) || 0);
  const prevPending = prevCash > 0 ? prevCash : 0;
  const prevDeposit = prevCash < 0 ? Math.abs(prevCash) : 0;
  const amountReceived = roundOff(Math.max(0, Number(params.amountReceived) || 0));

  // Step 1: Clear Pending Amount (Dia / Stone / Labour / HM) FIRST
  const clearedPending = Math.min(prevPending, amountReceived);
  const remainingPending = roundOff(prevPending - clearedPending);

  // Step 2: Remaining cash adds to Deposit available for Bhav Cutting
  const addedToDeposit = roundOff(Math.max(0, amountReceived - clearedPending));
  const totalDepositAvailable = roundOff(prevDeposit + addedToDeposit);

  // Step 3: Convert Deposit to Fine Gold / Silver ONLY when bhavRate > 0
  const rate = Math.max(0, Number(params.bhavRate) || 0);
  const requestedCut =
    params.customBhavCutAmount !== undefined && params.customBhavCutAmount !== null
      ? roundOff(Math.max(0, params.customBhavCutAmount))
      : totalDepositAvailable;
  const bhavCutAmount = rate > 0 ? Math.min(totalDepositAvailable, requestedCut) : 0;

  const ratePerGram = params.metalType === 'Gold' ? rate / 10 : rate / 1000;
  const convertedFineWt = rate > 0 && ratePerGram > 0 && bhavCutAmount > 0
    ? round3(bhavCutAmount / ratePerGram)
    : 0;

  const remainingDeposit = roundOff(Math.max(0, totalDepositAvailable - bhavCutAmount));
  const resultingCash = remainingPending > 0 ? remainingPending : -remainingDeposit;

  return {
    prevPending,
    prevDeposit,
    amountReceived,
    clearedPending,
    remainingPending,
    addedToDeposit,
    totalDepositAvailable,
    bhavCutAmount,
    convertedFineWt,
    remainingDeposit,
    resultingCash,
  };
}

