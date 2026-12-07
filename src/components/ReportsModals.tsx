import React, { useMemo, useState } from 'react';
import { Download, Printer, Search } from 'lucide-react';
import type { Item, MetalRate, Party, Voucher } from '../types/erp';
import { fmtCash, fmtCt, fmtDateDDMMYYYY, fmtWt, round2, round3 } from '../utils/calculations';
import { ModalFrame } from './MastersModals';

/* ============================================================================
 * 1. LOOSE STOCK REPORT (PURITY & CATEGORY WISE)
 * ============================================================================ */
export const LooseStockReportModal: React.FC<{
  items: Item[];
  latestRate: MetalRate | null;
  onClose: () => void;
}> = ({ items, latestRate, onClose }) => {
  const [metalFilter, setMetalFilter] = useState<string>('All');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (metalFilter !== 'All' && i.metal !== metalFilter) return false;
      if (!q) return true;
      return (
        i.name.toLowerCase().includes(q) ||
        i.defaultStamp.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q)
      );
    });
  }, [items, metalFilter, search]);

  const summary = useMemo(() => {
    let goldNet = 0;
    let goldFine = 0;
    let silverNet = 0;
    let silverFine = 0;
    let diaCt = 0;
    let totalVal = 0;

    for (const i of filtered) {
      if (i.metal === 'Gold') {
        goldNet += i.currentNetWt;
        goldFine += i.currentFineWt;
        totalVal += i.currentFineWt * ((latestRate?.gold24kPer10g || 0) / 10);
      } else if (i.metal === 'Silver') {
        silverNet += i.currentNetWt;
        silverFine += i.currentFineWt;
        totalVal += i.currentFineWt * ((latestRate?.silver999PerKg || 0) / 1000);
      }
      diaCt += i.currentDiaCt;
      totalVal += i.currentDiaCt * (latestRate?.diamondPerCt || 0);
    }
    return {
      goldNet: round3(goldNet),
      goldFine: round3(goldFine),
      silverNet: round3(silverNet),
      silverFine: round3(silverFine),
      diaCt: round2(diaCt),
      totalVal: round2(totalVal),
    };
  }, [filtered, latestRate]);

  return (
    <ModalFrame title="Loose Bulk Weight Stock Report (Purity & Category Wise)" onClose={onClose} wide>
      <div className="space-y-3 text-xs">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-gradient-to-br from-[#fef9c3] to-[#fef08a] border border-[#ca8a04]/50 rounded-lg p-3 shadow-sm">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#854d0e]">Closing Fine Gold</div>
            <div className="text-lg font-num font-extrabold text-[#713f12] mt-0.5">{fmtWt(summary.goldFine)} g</div>
            <div className="text-[10px] font-num text-[#854d0e]">Net Wt: {fmtWt(summary.goldNet)} g</div>
          </div>
          <div className="bg-gradient-to-br from-[#faf5ff] to-[#f3e8ff] border border-[#a855f7]/50 rounded-lg p-3 shadow-sm">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#6b21a8]">Closing Fine Silver</div>
            <div className="text-lg font-num font-extrabold text-[#4c1d95] mt-0.5">{fmtWt(summary.silverFine)} g</div>
            <div className="text-[10px] font-num text-[#6b21a8]">Net Wt: {fmtWt(summary.silverNet)} g</div>
          </div>
          <div className="bg-gradient-to-br from-[#eff6ff] to-[#dbeafe] border border-[#60a5fa]/60 rounded-lg p-3 shadow-sm">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#1e40af]">Loose Diamond Stock</div>
            <div className="text-lg font-num font-extrabold text-[#1e3a8a] mt-0.5">{fmtCt(summary.diaCt)} Ct</div>
            <div className="text-[10px] text-[#1d4ed8]">Bulk Carat Inventory</div>
          </div>
          <div className="bg-gradient-to-br from-emerald-50 to-emerald-100 border border-emerald-300 rounded-lg p-3 shadow-sm">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">Est. Valuation (Today Bhav)</div>
            <div className="text-lg font-num font-extrabold text-emerald-950 mt-0.5">₹ {fmtCash(summary.totalVal)}</div>
            <div className="text-[10px] text-emerald-700">Live Market Value</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 bg-[#edf4fc] p-2.5 rounded-lg border border-[#b8cce4]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter item name, purity stamp, category..."
              className="w-full pl-8 pr-2.5 py-1.5 bg-white rounded border border-[#8fb2d8]"
            />
          </div>
          <div className="flex gap-1">
            {['All', 'Gold', 'Silver', 'Diamond', 'Stone'].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMetalFilter(m)}
                className={`px-2.5 py-1.5 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                  metalFilter === m
                    ? 'bg-[#15356b] text-white shadow-sm'
                    : 'bg-white text-slate-700 border border-[#9cb9d9] hover:bg-[#dceaf7]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3 py-1.5 rounded bg-white border border-[#7ea3cc] text-[#15356b] hover:bg-[#dceaf7] font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
        </div>

        <div className="border border-[#9cb9d9] rounded-lg max-h-[52vh] overflow-auto bg-white">
          <table className="w-full border-collapse text-[11px]">
            <thead className="sticky top-0 bg-[#eef4fb] border-b border-[#b8cce4]">
              <tr>
                <th className="text-left px-2.5 py-2 border-r border-[#d4e1f0]">Item Name</th>
                <th className="text-center px-2 py-2 border-r border-[#d4e1f0]">Metal · Stamp</th>
                <th className="text-right px-2 py-2 border-r border-[#d4e1f0]">Open Net (g)</th>
                <th className="text-right px-2 py-2 border-r border-[#d4e1f0]">Close Gross (g)</th>
                <th className="text-right px-2 py-2 border-r border-[#d4e1f0]">Close Net (g)</th>
                <th className="text-right px-2 py-2 border-r border-[#d4e1f0] bg-[#fef08a] text-[#713f12]">
                  Close Fine (g)
                </th>
                <th className="text-right px-2 py-2 border-r border-[#d4e1f0]">Dia (Ct)</th>
                <th className="text-right px-2 py-2">Pcs</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item.id} className="border-b border-slate-100 hover:bg-[#edf5fc]">
                  <td className="px-2.5 py-1.5 border-r border-slate-100 font-bold text-slate-900">
                    {item.name}
                    <span className="ml-2 text-[10px] font-normal text-slate-500">{item.category}</span>
                  </td>
                  <td className="px-2 py-1.5 border-r border-slate-100 text-center">
                    {item.metal} · {item.defaultStamp}
                  </td>
                  <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num text-slate-600">
                    {fmtWt(item.openingNetWt)}
                  </td>
                  <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num">
                    {fmtWt(item.currentGrossWt)}
                  </td>
                  <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num font-semibold">
                    {fmtWt(item.currentNetWt)}
                  </td>
                  <td
                    className={`px-2 py-1.5 border-r border-slate-100 text-right font-num font-bold ${
                      item.metal === 'Silver'
                        ? 'bg-[#faf5ff] text-[#4c1d95]'
                        : 'bg-[#fefce8] text-[#713f12]'
                    }`}
                  >
                    {fmtWt(item.currentFineWt)}
                  </td>
                  <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num">
                    {fmtCt(item.currentDiaCt)}
                  </td>
                  <td className="px-2 py-1.5 text-right font-num">{item.currentPcs}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </ModalFrame>
  );
};

/* ============================================================================
 * 2. PARTY / CUSTOMER UDHAR REPORT & CLASSIC T-ACCOUNT PARTY LEDGER (IMAGE 2)
 * ============================================================================ */
interface TAccountRow {
  key: string;
  voucher?: Voucher;
  date: string;
  voucherNo: string;
  vouType: string;
  narration: string;
  goldCr: number;
  silverCr: number;
  amountCr: number;
  goldDr: number;
  silverDr: number;
  amountDr: number;
  isOpening?: boolean;
}

export const PartyUdharReportModal: React.FC<{
  parties: Party[];
  vouchers: Voucher[];
  onSelectVoucher: (v: Voucher) => void;
  onClose: () => void;
}> = ({ parties, vouchers, onSelectVoucher, onClose }) => {
  const [tab, setTab] = useState<'summary' | 'statement'>('summary');
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('All');
  const [selectedPartyId, setSelectedPartyId] = useState<string>(parties[0]?.id || '');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const filteredParties = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parties.filter((p) => {
      if (groupFilter !== 'All' && p.group !== groupFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.area.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q)
      );
    });
  }, [parties, search, groupFilter]);

  const grandTotals = useMemo(() => {
    let cashDr = 0;
    let cashCr = 0;
    let goldNet = 0;
    let silverNet = 0;
    for (const p of filteredParties) {
      if (p.currentCash >= 0) cashDr += p.currentCash;
      else cashCr += Math.abs(p.currentCash);
      goldNet += p.currentFineGold;
      silverNet += p.currentFineSilver;
    }
    return {
      cashDr: round2(cashDr),
      cashCr: round2(cashCr),
      goldNet: round3(goldNet),
      silverNet: round3(silverNet),
    };
  }, [filteredParties]);

  const selectedParty = parties.find((p) => p.id === selectedPartyId) || null;

  /**
   * Build exact Image 2 T-Account Ledger:
   * Left side: Gold Fine Credit | Silver Fine Credit | Amount Credit
   * Center: Date | Voucher No | Vou. Type | Narration
   * Right side: Gold Fine Debit | Silver Fine Debit | Amount Debit
   */
  const tLedger = useMemo(() => {
    if (!selectedParty) {
      return {
        rows: [] as TAccountRow[],
        totalGoldDr: 0,
        totalSilverDr: 0,
        totalAmtDr: 0,
        totalGoldCr: 0,
        totalSilverCr: 0,
        totalAmtCr: 0,
        closeGold: 0,
        closeSilver: 0,
        closeAmt: 0,
      };
    }

    const partyVouchers = vouchers.filter((v) => v.partyId === selectedParty.id);

    // Compute Opening Balance (including any vouchers strictly before fromDate)
    let openCash = selectedParty.openingCash;
    let openGold = selectedParty.openingFineGold;
    let openSilver = selectedParty.openingFineSilver;

    const inRangeVouchers: Voucher[] = [];
    for (const v of partyVouchers) {
      if (fromDate && v.date < fromDate) {
        openCash = round2(openCash + v.billBalCash);
        openGold = round3(openGold + v.billBalFineGold);
        openSilver = round3(openSilver + v.billBalFineSilver);
      } else if (!toDate || v.date <= toDate) {
        inRangeVouchers.push(v);
      }
    }

    const rows: TAccountRow[] = [];

    // 1. Opening Balance row (blue text like Image 2)
    if (openCash !== 0 || openGold !== 0 || openSilver !== 0) {
      rows.push({
        key: 'opening',
        date: fromDate ? fmtDateDDMMYYYY(fromDate) : '01/04/2025',
        voucherNo: '',
        vouType: 'OPENING',
        narration: 'OPENING BALANCE',
        goldCr: openGold < 0 ? round3(Math.abs(openGold)) : 0,
        silverCr: openSilver < 0 ? round3(Math.abs(openSilver)) : 0,
        amountCr: openCash < 0 ? round2(Math.abs(openCash)) : 0,
        goldDr: openGold > 0 ? round3(openGold) : 0,
        silverDr: openSilver > 0 ? round3(openSilver) : 0,
        amountDr: openCash > 0 ? round2(openCash) : 0,
        isOpening: true,
      });
    }

    // 2. Flatten each voucher into its primary Sale/Purchase row + each Settlement row (Receipt, Metal Bhav, Metal Receipt...)
    for (const v of inRangeVouchers) {
      const hasBillValues =
        v.billCash !== 0 || v.billFineGold !== 0 || v.billFineSilver !== 0;

      if (hasBillValues) {
        const itemSummary = v.lines
          .map((l) => (l.remarks ? `${l.itemName} (${l.remarks})` : l.itemName))
          .filter(Boolean)
          .join(', ');

        rows.push({
          key: `${v.id}_bill`,
          voucher: v,
          date: fmtDateDDMMYYYY(v.date),
          voucherNo: v.voucherNo,
          vouType: v.voucherMode === 'RetailGST' ? 'Sale (GST)' : v.voucherMode,
          narration: v.narration || itemSummary || '',
          goldCr: v.billFineGold < 0 ? round3(Math.abs(v.billFineGold)) : 0,
          silverCr: v.billFineSilver < 0 ? round3(Math.abs(v.billFineSilver)) : 0,
          amountCr: v.billCash < 0 ? round2(Math.abs(v.billCash)) : 0,
          goldDr: v.billFineGold > 0 ? round3(v.billFineGold) : 0,
          silverDr: v.billFineSilver > 0 ? round3(v.billFineSilver) : 0,
          amountDr: v.billCash > 0 ? round2(v.billCash) : 0,
        });
      }

      for (let idx = 0; idx < (v.settlements || []).length; idx++) {
        const s = v.settlements[idx];
        const vouTypeLabel =
          s.type === 'MetalBhav'
            ? 'Metal Bhav'
            : s.type === 'MetalReceipt'
              ? 'Metal Receipt'
              : s.type === 'MetalPaid'
                ? 'Metal Paid'
                : s.type === 'OldPurchase'
                  ? 'Old O.Pur.'
                  : s.type === 'ItemReturn'
                    ? 'Item Return'
                    : s.type === 'RateBooking'
                      ? 'Rate Booking'
                      : s.type;

        rows.push({
          key: `${v.id}_stl_${idx}`,
          voucher: v,
          date: fmtDateDDMMYYYY(v.date),
          voucherNo: v.voucherNo,
          vouType: vouTypeLabel,
          narration: s.narration || s.label,
          goldCr: s.fineGoldDelta < 0 ? round3(Math.abs(s.fineGoldDelta)) : 0,
          silverCr: s.fineSilverDelta < 0 ? round3(Math.abs(s.fineSilverDelta)) : 0,
          amountCr: s.cashDelta < 0 ? round2(Math.abs(s.cashDelta)) : 0,
          goldDr: s.fineGoldDelta > 0 ? round3(s.fineGoldDelta) : 0,
          silverDr: s.fineSilverDelta > 0 ? round3(s.fineSilverDelta) : 0,
          amountDr: s.cashDelta > 0 ? round2(s.cashDelta) : 0,
        });
      }
    }

    let totalGoldCr = 0;
    let totalSilverCr = 0;
    let totalAmtCr = 0;
    let totalGoldDr = 0;
    let totalSilverDr = 0;
    let totalAmtDr = 0;

    for (const r of rows) {
      totalGoldCr += r.goldCr;
      totalSilverCr += r.silverCr;
      totalAmtCr += r.amountCr;
      totalGoldDr += r.goldDr;
      totalSilverDr += r.silverDr;
      totalAmtDr += r.amountDr;
    }

    return {
      rows,
      totalGoldCr: round3(totalGoldCr),
      totalSilverCr: round3(totalSilverCr),
      totalAmtCr: round2(totalAmtCr),
      totalGoldDr: round3(totalGoldDr),
      totalSilverDr: round3(totalSilverDr),
      totalAmtDr: round2(totalAmtDr),
      closeGold: round3(totalGoldDr - totalGoldCr),
      closeSilver: round3(totalSilverDr - totalSilverCr),
      closeAmt: round2(totalAmtDr - totalAmtCr),
    };
  }, [selectedParty, vouchers, fromDate, toDate]);

  const handleExportExcelCsv = () => {
    if (!selectedParty) return;
    const headers = [
      'Gold Fine Credit',
      'Silver Fine Credit',
      'Amount Credit',
      'Date',
      'Voucher No',
      'Vou. Type',
      'Narration',
      'Gold Fine Debit',
      'Silver Fine Debit',
      'Amount Debit',
    ];
    const escape = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const lines = [
      headers.map(escape).join(','),
      ...tLedger.rows.map((r) =>
        [
          r.goldCr > 0 ? r.goldCr.toFixed(3) : '',
          r.silverCr > 0 ? r.silverCr.toFixed(3) : '',
          r.amountCr > 0 ? r.amountCr.toFixed(2) : '',
          r.date,
          r.voucherNo,
          r.vouType,
          r.narration,
          r.goldDr > 0 ? r.goldDr.toFixed(3) : '',
          r.silverDr > 0 ? r.silverDr.toFixed(3) : '',
          r.amountDr > 0 ? r.amountDr.toFixed(2) : '',
        ]
          .map(escape)
          .join(',')
      ),
      [
        tLedger.totalGoldCr.toFixed(3),
        tLedger.totalSilverCr.toFixed(3),
        tLedger.totalAmtCr.toFixed(2),
        '',
        '',
        'TOTAL',
        `Closing: Au ${tLedger.closeGold.toFixed(3)}g (${tLedger.closeGold >= 0 ? 'Dr' : 'Cr'}) | Ag ${tLedger.closeSilver.toFixed(3)}g | Cash ${tLedger.closeAmt.toFixed(2)} (${tLedger.closeAmt >= 0 ? 'Dr' : 'Cr'})`,
        tLedger.totalGoldDr.toFixed(3),
        tLedger.totalSilverDr.toFixed(3),
        tLedger.totalAmtDr.toFixed(2),
      ]
        .map(escape)
        .join(','),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PartyLedger_${selectedParty.name.replace(/\s+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <ModalFrame title="Party / Customer Udhar Ledger & T-Account Statement" onClose={onClose} wide>
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b8cce4] pb-2">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setTab('summary')}
              className={`px-3.5 py-1.5 rounded-md font-bold cursor-pointer transition-colors ${
                tab === 'summary'
                  ? 'bg-[#15356b] text-white shadow-sm'
                  : 'bg-[#edf5fc] text-[#15356b] border border-[#9cb9d9] hover:bg-[#dceaf7]'
              }`}
            >
              All Party Udhar Summary
            </button>
            <button
              type="button"
              onClick={() => setTab('statement')}
              className={`px-3.5 py-1.5 rounded-md font-bold cursor-pointer transition-colors ${
                tab === 'statement'
                  ? 'bg-[#15356b] text-white shadow-sm'
                  : 'bg-[#edf5fc] text-[#15356b] border border-[#9cb9d9] hover:bg-[#dceaf7]'
              }`}
            >
              Party Ledger (Credit / Debit T-Khata)
            </button>
          </div>
          <div className="flex items-center gap-2">
            {tab === 'statement' && selectedParty && (
              <button
                type="button"
                onClick={handleExportExcelCsv}
                className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Download className="w-3.5 h-3.5" />
                Excel (CSV)
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 rounded-md bg-white border border-[#7ea3cc] hover:bg-[#edf5fc] text-[#15356b] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
          </div>
        </div>

        {tab === 'summary' ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="bg-gradient-to-br from-red-50 to-rose-100 border border-red-200 rounded-lg p-2.5 shadow-sm">
                <div className="text-[10px] font-bold uppercase text-red-800">Total Pending Amt (Dia/Stn/Lab/HM)</div>
                <div className="text-base font-num font-extrabold text-red-900 mt-0.5">₹ {fmtCash(grandTotals.cashDr)}</div>
              </div>
              <div className="bg-gradient-to-br from-emerald-50 to-emerald-100 border border-emerald-200 rounded-lg p-2.5 shadow-sm">
                <div className="text-[10px] font-bold uppercase text-emerald-800">Deposit (Available for Bhav Cut)</div>
                <div className="text-base font-num font-extrabold text-emerald-900 mt-0.5">₹ {fmtCash(grandTotals.cashCr)}</div>
              </div>
              <div className="bg-gradient-to-br from-[#fef9c3] to-[#fef08a] border border-[#ca8a04]/50 rounded-lg p-2.5 shadow-sm">
                <div className="text-[10px] font-bold uppercase text-[#854d0e]">Net Fine Gold Udhar</div>
                <div className="text-base font-num font-extrabold text-[#713f12] mt-0.5">
                  {fmtWt(grandTotals.goldNet)} g {grandTotals.goldNet >= 0 ? 'Dr' : 'Cr'}
                </div>
              </div>
              <div className="bg-gradient-to-br from-[#faf5ff] to-[#f3e8ff] border border-[#a855f7]/50 rounded-lg p-2.5 shadow-sm">
                <div className="text-[10px] font-bold uppercase text-[#6b21a8]">Net Fine Silver Udhar</div>
                <div className="text-base font-num font-extrabold text-[#4c1d95] mt-0.5">
                  {fmtWt(grandTotals.silverNet)} g {grandTotals.silverNet >= 0 ? 'Dr' : 'Cr'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 bg-[#edf4fc] p-2.5 rounded-lg border border-[#b8cce4]">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search party name, area, mobile..."
                className="flex-1 min-w-[200px] px-2.5 py-1.5 bg-white rounded border border-[#8fb2d8]"
              />
              {['All', 'Customer', 'Wholesaler', 'Karigar', 'Bullion', 'Cash/Bank'].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGroupFilter(g)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                    groupFilter === g
                      ? 'bg-[#15356b] text-white'
                      : 'bg-white text-slate-700 border border-[#9cb9d9] hover:bg-[#dceaf7]'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>

            <div className="border border-[#9cb9d9] rounded-lg max-h-[48vh] overflow-auto bg-white">
              <table className="w-full border-collapse text-[11px]">
                <thead className="sticky top-0 bg-[#eef4fb] border-b border-[#b8cce4]">
                  <tr>
                    <th className="text-left px-2.5 py-2 border-r border-[#d4e1f0]">Party Name &amp; Mobile</th>
                    <th className="text-left px-2 py-2 border-r border-[#d4e1f0]">Group · Area</th>
                    <th className="text-right px-2 py-2 border-r border-[#d4e1f0]">Pending / Deposit (₹)</th>
                    <th className="text-right px-2 py-2 border-r border-[#d4e1f0] bg-[#fef08a] text-[#713f12]">
                      Fine Gold (g)
                    </th>
                    <th className="text-right px-2 py-2 border-r border-[#d4e1f0] bg-[#f3e8ff] text-[#4c1d95]">
                      Fine Silver (g)
                    </th>
                    <th className="text-center px-2 py-2">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredParties.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400">
                        No party accounts created yet.
                      </td>
                    </tr>
                  ) : (
                    filteredParties.map((p) => (
                      <tr key={p.id} className="border-b border-slate-100 hover:bg-[#edf5fc]">
                        <td className="px-2.5 py-1.5 border-r border-slate-100 font-bold text-slate-900">
                          {p.name}
                          {p.phone && (
                            <span className="ml-2 text-[10px] font-num font-normal text-slate-500">
                              📞 {p.phone}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 border-r border-slate-100 text-slate-600">
                          {p.group} {p.area ? `· ${p.area}` : ''}
                        </td>
                        <td
                          className={`px-2 py-1.5 border-r border-slate-100 text-right font-num font-bold ${
                            p.currentCash > 0
                              ? 'text-red-700'
                              : p.currentCash < 0
                                ? 'text-emerald-700'
                                : 'text-slate-600'
                          }`}
                        >
                          {fmtCash(Math.abs(p.currentCash))}{' '}
                          {p.currentCash > 0 ? 'Pending (Dr)' : p.currentCash < 0 ? 'Deposit (Bhav Cut)' : ''}
                        </td>
                        <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num font-bold bg-[#fefce8] text-[#713f12]">
                          {fmtWt(p.currentFineGold)} {p.currentFineGold > 0 ? 'Dr' : p.currentFineGold < 0 ? 'Cr' : ''}
                        </td>
                        <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num font-bold bg-[#faf5ff] text-[#4c1d95]">
                          {fmtWt(p.currentFineSilver)}{' '}
                          {p.currentFineSilver > 0 ? 'Dr' : p.currentFineSilver < 0 ? 'Cr' : ''}
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPartyId(p.id);
                              setTab('statement');
                            }}
                            className="px-2.5 py-1 rounded bg-[#e6eef8] hover:bg-[#15356b] hover:text-white border border-[#8fb2d8] text-[10px] font-bold cursor-pointer transition-colors"
                          >
                            Open Ledger
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="space-y-2.5">
            {/* Image 2 Style Filter Header */}
            <div className="flex flex-wrap items-center gap-2 bg-gradient-to-r from-[#dbe9f8] to-[#eef5fc] p-2.5 rounded-lg border border-[#a8c3e0]">
              <div className="flex items-center gap-1.5 flex-1 min-w-[240px]">
                <label className="font-bold text-[#15356b] shrink-0">Account Name:</label>
                <select
                  value={selectedPartyId}
                  onChange={(e) => setSelectedPartyId(e.target.value)}
                  className="flex-1 rounded border border-[#8fb2d8] bg-white px-2.5 py-1.5 font-bold text-slate-900"
                >
                  {parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.group})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <label className="font-bold text-[#15356b]">From:</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="rounded border border-[#8fb2d8] bg-white px-2 py-1 font-num"
                />
                <label className="font-bold text-[#15356b]">To:</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="rounded border border-[#8fb2d8] bg-white px-2 py-1 font-num"
                />
                {(fromDate || toDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFromDate('');
                      setToDate('');
                    }}
                    className="px-2 py-1 text-[10px] bg-white border border-[#9cb9d9] rounded text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    All Dates
                  </button>
                )}
              </div>
              {selectedParty && (
                <div className="text-[11px] font-bold text-[#15356b] bg-white/80 border border-[#b8cce4] rounded px-2.5 py-1">
                  Group: {selectedParty.group}
                  {selectedParty.phone ? ` · Ph: ${selectedParty.phone}` : ''}
                </div>
              )}
            </div>

            {/* Image 2 Exact T-Account Table (Credit Left | Center Details | Debit Right) */}
            <div className="border-2 border-[#7ea3cc] rounded-lg max-h-[46vh] overflow-auto bg-white shadow-sm">
              <table className="w-full border-collapse text-[11px]">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-[#dceaf7] border-b-2 border-[#7ea3cc] text-slate-900">
                    <th className="text-right px-2 py-2 border-r border-[#a8c3e0] bg-[#ecfdf5] text-emerald-900">
                      Gold Fine<br />Credit
                    </th>
                    <th className="text-right px-2 py-2 border-r border-[#a8c3e0] bg-[#ecfdf5] text-emerald-900">
                      Silver Fine<br />Credit
                    </th>
                    <th className="text-right px-2 py-2 border-r-2 border-[#7ea3cc] bg-[#ecfdf5] text-emerald-900">
                      Amount<br />Credit
                    </th>
                    <th className="text-center px-2 py-2 border-r border-[#a8c3e0]">Date</th>
                    <th className="text-left px-2 py-2 border-r border-[#a8c3e0]">Voucher No</th>
                    <th className="text-left px-2 py-2 border-r border-[#a8c3e0]">Vou. Type</th>
                    <th className="text-left px-2 py-2 border-r-2 border-[#7ea3cc] min-w-[180px]">Narration</th>
                    <th className="text-right px-2 py-2 border-r border-[#a8c3e0] bg-[#fefce8] text-[#713f12]">
                      Gold Fine<br />Debit
                    </th>
                    <th className="text-right px-2 py-2 border-r border-[#a8c3e0] bg-[#faf5ff] text-[#4c1d95]">
                      Silver Fine<br />Debit
                    </th>
                    <th className="text-right px-2 py-2 bg-[#fff1f2] text-rose-900">
                      Amount<br />Debit
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {tLedger.rows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-slate-400">
                        No ledger transactions found for this party in the selected date range.
                      </td>
                    </tr>
                  ) : (
                    tLedger.rows.map((r) => (
                      <tr
                        key={r.key}
                        onClick={() => {
                          if (r.voucher) {
                            onSelectVoucher(r.voucher);
                            onClose();
                          }
                        }}
                        className={`border-b border-slate-200 ${
                          r.isOpening
                            ? 'bg-blue-50/60 text-blue-800 font-bold'
                            : r.voucher
                              ? 'hover:bg-[#e5f0fb] cursor-pointer'
                              : ''
                        }`}
                      >
                        <td className="px-2 py-1.5 border-r border-slate-200 text-right font-num font-bold text-emerald-800 bg-emerald-50/30">
                          {r.goldCr > 0 ? fmtWt(r.goldCr) : ''}
                        </td>
                        <td className="px-2 py-1.5 border-r border-slate-200 text-right font-num font-bold text-emerald-800 bg-emerald-50/30">
                          {r.silverCr > 0 ? fmtWt(r.silverCr) : ''}
                        </td>
                        <td className="px-2 py-1.5 border-r-2 border-[#a8c3e0] text-right font-num font-bold text-emerald-800 bg-emerald-50/30">
                          {r.amountCr > 0 ? fmtCash(r.amountCr) : ''}
                        </td>
                        <td className="px-2 py-1.5 border-r border-slate-200 text-center font-num whitespace-nowrap">
                          {r.date}
                        </td>
                        <td className="px-2 py-1.5 border-r border-slate-200 font-num font-semibold text-[#15356b] whitespace-nowrap">
                          {r.voucherNo}
                        </td>
                        <td className="px-2 py-1.5 border-r border-slate-200 font-semibold whitespace-nowrap">
                          {r.vouType}
                        </td>
                        <td className="px-2 py-1.5 border-r-2 border-[#a8c3e0] text-slate-700 truncate max-w-[240px]" title={r.narration}>
                          {r.narration}
                        </td>
                        <td className="px-2 py-1.5 border-r border-slate-200 text-right font-num font-bold bg-[#fefce8]/70 text-[#713f12]">
                          {r.goldDr > 0 ? fmtWt(r.goldDr) : ''}
                        </td>
                        <td className="px-2 py-1.5 border-r border-slate-200 text-right font-num font-bold bg-[#faf5ff]/70 text-[#4c1d95]">
                          {r.silverDr > 0 ? fmtWt(r.silverDr) : ''}
                        </td>
                        <td className="px-2 py-1.5 text-right font-num font-bold bg-rose-50/40 text-rose-900">
                          {r.amountDr > 0 ? fmtCash(r.amountDr) : ''}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Image 2 Exact Bottom Summary Box: Credit Totals (Left) & Debit / Less Credit / Closing Balance (Right) */}
            {selectedParty && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start pt-1">
                <div className="lg:col-span-5 bg-[#eff6ff] border border-[#9cb9d9] rounded-lg p-2.5">
                  <div className="text-[10px] font-bold uppercase text-emerald-800 mb-1">Total Credit (Jamā)</div>
                  <div className="grid grid-cols-3 gap-2 font-num font-extrabold text-xs">
                    <div className="bg-white border border-emerald-200 rounded px-2 py-1 text-right text-emerald-800">
                      <div className="text-[9px] font-sans font-semibold text-slate-500">Gold Cr</div>
                      {fmtWt(tLedger.totalGoldCr)}
                    </div>
                    <div className="bg-white border border-emerald-200 rounded px-2 py-1 text-right text-emerald-800">
                      <div className="text-[9px] font-sans font-semibold text-slate-500">Silver Cr</div>
                      {fmtWt(tLedger.totalSilverCr)}
                    </div>
                    <div className="bg-white border border-emerald-200 rounded px-2 py-1 text-right text-emerald-800">
                      <div className="text-[9px] font-sans font-semibold text-slate-500">Amount Cr</div>
                      {fmtCash(tLedger.totalAmtCr)}
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-7 border-2 border-[#15356b] rounded-lg overflow-hidden bg-white">
                  <table className="w-full border-collapse text-[11px]">
                    <tbody>
                      <tr className="border-b border-slate-200">
                        <td className="px-2.5 py-1 font-bold text-rose-700 w-40">Total Debit</td>
                        <td className="px-2 py-1 text-right font-num font-bold text-rose-800 bg-[#fefce8]/50">
                          {fmtWt(tLedger.totalGoldDr)}
                        </td>
                        <td className="px-2 py-1 text-right font-num font-bold text-rose-800 bg-[#faf5ff]/50">
                          {fmtWt(tLedger.totalSilverDr)}
                        </td>
                        <td className="px-2 py-1 text-right font-num font-bold text-rose-800">
                          {fmtCash(tLedger.totalAmtDr)}
                        </td>
                      </tr>
                      <tr className="border-b border-slate-300">
                        <td className="px-2.5 py-1 font-bold text-blue-800">Less: Credit Total</td>
                        <td className="px-2 py-1 text-right font-num font-bold text-blue-800 bg-[#fefce8]/50">
                          {fmtWt(tLedger.totalGoldCr)}
                        </td>
                        <td className="px-2 py-1 text-right font-num font-bold text-blue-800 bg-[#faf5ff]/50">
                          {fmtWt(tLedger.totalSilverCr)}
                        </td>
                        <td className="px-2 py-1 text-right font-num font-bold text-blue-800">
                          {fmtCash(tLedger.totalAmtCr)}
                        </td>
                      </tr>
                      <tr className="bg-[#eef4fb] font-extrabold text-xs">
                        <td className="px-2.5 py-1.5 text-slate-900">Closing Balance</td>
                        <td className="px-2 py-1.5 text-right font-num text-[#713f12] bg-[#fef08a]">
                          {fmtWt(Math.abs(tLedger.closeGold))}{' '}
                          <span className={tLedger.closeGold >= 0 ? 'text-rose-700' : 'text-emerald-700'}>
                            {tLedger.closeGold > 0 ? 'Dr' : tLedger.closeGold < 0 ? 'Cr' : 'Nil'}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-right font-num text-[#4c1d95] bg-[#f3e8ff]">
                          {fmtWt(Math.abs(tLedger.closeSilver))}{' '}
                          <span className={tLedger.closeSilver >= 0 ? 'text-rose-700' : 'text-emerald-700'}>
                            {tLedger.closeSilver > 0 ? 'Dr' : tLedger.closeSilver < 0 ? 'Cr' : 'Nil'}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-right font-num text-slate-900">
                          {fmtCash(Math.abs(tLedger.closeAmt))}{' '}
                          <span className={tLedger.closeAmt > 0 ? 'text-rose-700' : tLedger.closeAmt < 0 ? 'text-emerald-700' : 'text-slate-500'}>
                            {tLedger.closeAmt > 0 ? 'Dr' : tLedger.closeAmt < 0 ? 'Cr' : 'Nil'}
                          </span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </ModalFrame>
  );
};

/* ============================================================================
 * 3. DAILY BOOK, SALE/PURCHASE REGISTER, KARIGAR/APPROVAL, AND FIND VOUCHER
 * ============================================================================ */
export const VoucherRegisterModal: React.FC<{
  title: string;
  vouchers: Voucher[];
  modePreset?: 'all' | 'salePurchase' | 'karigarApproval';
  onSelectVoucher: (v: Voucher) => void;
  onClose: () => void;
}> = ({ title, vouchers, modePreset = 'all', onSelectVoucher, onClose }) => {
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [modeFilter, setModeFilter] = useState<string>('All');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vouchers
      .filter((v) => {
        if (modePreset === 'salePurchase' && !['Sale', 'RetailGST', 'Purchase'].includes(v.voucherMode)) {
          return false;
        }
        if (modePreset === 'karigarApproval' && !['Karigar', 'Approval'].includes(v.voucherMode)) {
          return false;
        }
        if (modeFilter !== 'All' && v.voucherMode !== modeFilter) return false;
        if (fromDate && v.date < fromDate) return false;
        if (toDate && v.date > toDate) return false;
        if (!q) return true;
        return (
          v.voucherNo.toLowerCase().includes(q) ||
          v.partyName.toLowerCase().includes(q) ||
          v.billingName.toLowerCase().includes(q) ||
          v.billingPhone.toLowerCase().includes(q) ||
          v.narration.toLowerCase().includes(q)
        );
      })
      .slice()
      .reverse();
  }, [vouchers, modePreset, modeFilter, fromDate, toDate, search]);

  const totals = useMemo(() => {
    let cash = 0;
    let gst = 0;
    let fineGold = 0;
    let fineSilver = 0;
    let diaCt = 0;
    for (const v of filtered) {
      cash += v.billCash;
      gst += v.gstAmount;
      fineGold += v.billFineGold;
      fineSilver += v.billFineSilver;
      diaCt += v.issueDiaWt;
    }
    return {
      cash: round2(cash),
      gst: round2(gst),
      fineGold: round3(fineGold),
      fineSilver: round3(fineSilver),
      diaCt: round2(diaCt),
    };
  }, [filtered]);

  return (
    <ModalFrame title={title} onClose={onClose} wide>
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center gap-2 bg-[#edf4fc] p-2.5 rounded-lg border border-[#b8cce4]">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="text"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search voucher no, party name, mobile, narration..."
              className="w-full pl-8 pr-2.5 py-1.5 bg-white rounded border border-[#8fb2d8]"
            />
          </div>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded border border-[#8fb2d8] bg-white px-2 py-1.5 font-num"
          />
          <span className="text-slate-500">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded border border-[#8fb2d8] bg-white px-2 py-1.5 font-num"
          />
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value)}
            className="rounded border border-[#8fb2d8] bg-white px-2 py-1.5 font-semibold"
          >
            <option value="All">All Modes</option>
            <option value="Sale">Sale (Wholesale)</option>
            <option value="RetailGST">Retail 3% GST</option>
            <option value="Purchase">Purchase</option>
            <option value="Approval">Approval</option>
            <option value="Karigar">Karigar</option>
            <option value="Accounting">Accounting / Bhav Cut</option>
          </select>
        </div>

        <div className="border border-[#9cb9d9] rounded-lg max-h-[54vh] overflow-auto bg-white">
          <table className="w-full border-collapse text-[11px]">
            <thead className="sticky top-0 bg-[#eef4fb] border-b border-[#b8cce4]">
              <tr>
                <th className="text-left px-2 py-2 border-r border-[#d4e1f0]">Date</th>
                <th className="text-left px-2 py-2 border-r border-[#d4e1f0]">Voucher No</th>
                <th className="text-left px-2 py-2 border-r border-[#d4e1f0]">Mode · Tax</th>
                <th className="text-left px-2 py-2 border-r border-[#d4e1f0]">Party Account</th>
                <th className="text-right px-2 py-2 border-r border-[#d4e1f0]">Bill Cash (₹)</th>
                <th className="text-right px-2 py-2 border-r border-[#d4e1f0]">GST (₹)</th>
                <th className="text-right px-2 py-2 border-r border-[#d4e1f0] bg-[#fef08a] text-[#713f12]">
                  Fine Gold (g)
                </th>
                <th className="text-right px-2 py-2 border-r border-[#d4e1f0] bg-[#f3e8ff] text-[#4c1d95]">
                  Fine Silver (g)
                </th>
                <th className="text-center px-2 py-2">Delivered</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-400">
                    No matching vouchers found.
                  </td>
                </tr>
              ) : (
                filtered.map((v) => (
                  <tr
                    key={v.id}
                    onClick={() => {
                      onSelectVoucher(v);
                      onClose();
                    }}
                    className="border-b border-slate-100 hover:bg-[#dceaf7] cursor-pointer"
                  >
                    <td className="px-2 py-1.5 border-r border-slate-100 font-num">
                      {fmtDateDDMMYYYY(v.date)}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 font-num font-bold text-[#15356b]">
                      {v.voucherNo}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100">
                      {v.voucherMode}
                      {v.gstType !== 'None' && (
                        <span className="ml-1 text-[9px] font-bold text-amber-800 bg-amber-100 px-1 rounded">
                          GST
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 font-semibold text-slate-900">
                      {v.partyName}
                      {v.billingName && v.billingName !== v.partyName && (
                        <span className="ml-1.5 text-[10px] font-normal text-slate-500">
                          ({v.billingName})
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num font-semibold">
                      {fmtCash(v.billCash)}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num text-slate-600">
                      {v.gstAmount > 0 ? fmtCash(v.gstAmount) : '—'}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num font-bold bg-[#fefce8] text-[#713f12]">
                      {fmtWt(v.billFineGold)}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-100 text-right font-num font-bold bg-[#faf5ff] text-[#4c1d95]">
                      {fmtWt(v.billFineSilver)}
                    </td>
                    <td className="px-2 py-1.5 text-center text-[10px] font-semibold">
                      {v.itemDelivered ? 'Yes' : 'Pending'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {filtered.length > 0 && (
              <tfoot className="bg-[#e6eef8] border-t-2 border-[#7ea3cc] font-bold">
                <tr>
                  <td colSpan={4} className="px-2 py-1.5 text-right">
                    Total ({filtered.length} vouchers · Dia {fmtCt(totals.diaCt)} Ct):
                  </td>
                  <td className="px-2 py-1.5 text-right font-num">₹{fmtCash(totals.cash)}</td>
                  <td className="px-2 py-1.5 text-right font-num">₹{fmtCash(totals.gst)}</td>
                  <td className="px-2 py-1.5 text-right font-num bg-[#fef08a] text-[#713f12]">
                    {fmtWt(totals.fineGold)}
                  </td>
                  <td className="px-2 py-1.5 text-right font-num bg-[#f3e8ff] text-[#4c1d95]">
                    {fmtWt(totals.fineSilver)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </ModalFrame>
  );
};
