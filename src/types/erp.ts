import type { Timestamp } from 'firebase/firestore';

export type PartyGroup = 'Customer' | 'Wholesaler' | 'Karigar' | 'Bullion' | 'Cash/Bank';
export type MetalType = 'Gold' | 'Silver' | 'Diamond' | 'Stone';
export type LabourType = 'Net Wt' | 'Gross Wt' | 'Per Pc' | 'Percent' | 'Fix';
export type VoucherMode = 'Sale' | 'RetailGST' | 'Purchase' | 'Approval' | 'Karigar' | 'Accounting';
export type GstType = 'None' | 'CGST_SGST' | 'IGST';
export type LineTranType = 'S' | 'R'; // S = Sale/Issue (out of shop), R = Receipt/Purchase (into shop)

export type SettlementType =
  | 'Receipt'
  | 'Payment'
  | 'MetalBhav'
  | 'MetalReceipt'
  | 'MetalPaid'
  | 'OldPurchase'
  | 'ItemReturn'
  | 'Transfer'
  | 'RateBooking';

export interface Company {
  id: string;
  ownerId: string;
  companyName: string;
  address: string;
  phone: string;
  gstin: string;
  stateCode: string;
  activeYear: string;
  irPrefix: string; // No-GST Voucher Prefix (e.g. IR/)
  irNextNo: number;
  retailPrefix: string; // GST Tax Invoice Prefix (e.g. GST/ or INV/)
  retailNextNo: number;
  purPrefix: string;
  purNextNo: number;
  defaultGstPct: number;
  terms: string;
  stamps: string[];
  areas: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Party {
  id: string;
  ownerId: string;
  name: string;
  group: PartyGroup;
  area: string;
  phone: string;
  gstin: string;
  address: string;
  openingCash: number;
  openingFineGold: number;
  openingFineSilver: number;
  currentCash: number;
  currentFineGold: number;
  currentFineSilver: number;
  lastTransactionDate: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Item {
  id: string;
  ownerId: string;
  name: string;
  metal: MetalType;
  category: string;
  defaultStamp: string;
  defaultTunch: number;
  defaultWastage: number;
  defaultLabourType: LabourType;
  defaultLabourRate: number;
  hsnCode: string;
  openingGrossWt: number;
  openingNetWt: number;
  openingFineWt: number;
  openingDiaCt: number;
  openingPcs: number;
  currentGrossWt: number;
  currentNetWt: number;
  currentFineWt: number;
  currentDiaCt: number;
  currentPcs: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MetalRate {
  id: string;
  ownerId: string;
  date: string;
  gold24kPer10g: number;
  gold22kPer10g: number;
  gold18kPer10g: number;
  silver999PerKg: number;
  diamondPerCt: number;
  remarks: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface VoucherLine {
  id: string;
  tran: LineTranType;
  itemId: string;
  itemName: string;
  metal: MetalType;
  remarks: string;
  stamp: string;
  tagNo?: string;
  huid?: string;
  certNo?: string;
  pcs: number;
  grossWt: number;
  lessWt: number;
  netWt: number;
  tunch: number;
  wastage: number;
  /** Gold rate per 10g (or Silver rate per kg). Leave 0 to keep balance in Fine Metal. */
  rate: number;
  metalValue: number;
  diaCt: number;
  diaRate: number;
  diaAmt: number;
  stoneWt: number;
  stoneRate?: number;
  stoneAmt: number;
  hallmarkAmt?: number;
  labourType: LabourType;
  labourRate: number;
  labourAmt: number;
  fixAmt: number;
  itemSaleValue: number; // total Cash value for this row
  fineGoldWt: number; // grams (3 dec)
  fineSilverWt: number; // grams (3 dec)
}

export interface VoucherSettlement {
  id: string;
  type: SettlementType;
  label: string;
  cashDelta: number; // + increases party Dr (receivable), - reduces party Dr / increases Cr deposit
  fineGoldDelta: number; // + increases party Gold Dr, - reduces party Gold Dr
  fineSilverDelta: number; // + increases party Silver Dr, - reduces party Silver Dr
  bhavRate: number; // Gold /10g or Silver /kg when MetalBhav or RateBooking
  metalWt: number; // grams involved
  metalType: 'Gold' | 'Silver' | 'None';
  paymentMode: string; // Cash / Bank / UPI / RTGS / Bullion
  narration: string;
}

export interface Voucher {
  id: string;
  ownerId: string;
  voucherNo: string;
  voucherMode: VoucherMode;
  financialYear: string;
  date: string;
  partyId: string;
  partyName: string;
  partyGroup: string;
  billingName: string;
  billingPhone: string;
  billingAddress: string;
  billingGstin: string;
  gstType: GstType;
  gstRate: number;
  gstAmount: number;
  adjustments: number;
  adjustmentLabel: string;
  lines: VoucherLine[];
  settlements: VoucherSettlement[];
  issueCash: number;
  issueFineGold: number;
  issueFineSilver: number;
  receiptCash: number;
  receiptFineGold: number;
  receiptFineSilver: number;
  billCash: number;
  billFineGold: number;
  billFineSilver: number;
  prevCash: number;
  prevFineGold: number;
  prevFineSilver: number;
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
  receiptNwtG: number;
  receiptNwtS: number;
  receiptDiaWt: number;
  receiptStnWt: number;
  receiptGwtG: number;
  itemDelivered: boolean;
  narration: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PrintOptions {
  paperSize: '10x15' | 'A4';
  itemNamePrint: boolean;
  tagNoPrint: boolean;
  huidPrint: boolean;
  certNoPrint: boolean;
  goldWeight: boolean;
  goldRate: boolean;
  goldAmount: boolean;
  goldTunch: boolean;
  goldWastage: boolean;
  diamondWeight: boolean;
  diamondRate: boolean;
  diamondAmount: boolean;
  stoneWeight: boolean;
  stoneRate: boolean;
  stoneAmount: boolean;
  silverWeight: boolean;
  silverRate: boolean;
  silverAmount: boolean;
  silverTunch: boolean;
  silverWastage: boolean;
  hallmarkOther: boolean;
  labourRate: boolean;
  labourAmount: boolean;
  oldOrnamentPrint: boolean;
  previousBalancePrint: boolean;
}

export type ActiveModalView =
  | null
  | 'parties'
  | 'items'
  | 'openingStock'
  | 'metalRates'
  | 'metalBhavCut'
  | 'stampsAreas'
  | 'stockReport'
  | 'partyReport'
  | 'dailyBook'
  | 'salePurchaseReport'
  | 'karigarApprovalReport'
  | 'companySettings'
  | 'findVoucher'
  | 'printVoucher'
  | 'calculator'
  | 'driveBackup';
