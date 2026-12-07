import { jsPDF } from 'jspdf';
import type { Company, Party, PrintOptions } from '../types/erp';
import type { VoucherDraftState } from '../components/IssueReceiptVoucher';
import {
  fmtCash,
  fmtCt,
  fmtDateDDMMYYYY,
  fmtWt,
  round2,
  type VoucherComputedTotals,
} from './calculations';

export interface BillPdfInput {
  company: Company;
  party: Party | null;
  draft: VoucherDraftState;
  totals: VoucherComputedTotals;
  opts: PrintOptions;
  prevCash: number;
  prevGold: number;
  prevSilver: number;
  prevVoucherRef?: string;
  slipTimestamp: string;
}

function drCrLabel(val: number): string {
  if (Math.abs(val) < 0.0005) return 'Nil';
  return val > 0 ? 'Dr/Naam' : 'Cr/Jama';
}

function cashStatusLabel(val: number): string {
  if (Math.abs(val) < 0.5) return 'Nil';
  return val > 0 ? 'Pending (Dr)' : 'Deposit (Cr)';
}

function safeAscii(str: string): string {
  return (str || '').replace(/₹/g, 'Rs.').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function buildExactBillPdf(input: BillPdfInput): {
  blob: Blob;
  file: File;
  filename: string;
} {
  const {
    company,
    party,
    draft,
    totals,
    opts,
    prevCash,
    prevGold,
    prevSilver,
    prevVoucherRef,
    slipTimestamp,
  } = input;

  const isTaxInvoice = draft.voucherMode === 'RetailGST' || draft.gstType !== 'None';
  const is10x15 = opts.paperSize === '10x15';
  const customerName = safeAscii(draft.billingName || party?.name || 'Customer').toUpperCase();
  const customerPhone = safeAscii(draft.billingPhone || party?.phone || '');
  const customerAddress = safeAscii(draft.billingAddress || party?.address || '');
  const customerGstin = safeAscii(draft.billingGstin || party?.gstin || '');

  const effectiveAdj =
    draft.adjustmentSign === 'Less'
      ? -Math.abs(draft.adjustments || 0)
      : Math.abs(draft.adjustments || 0);

  const filledLines = draft.lines.filter(
    (l) =>
      l.itemName.trim() !== '' ||
      l.grossWt > 0 ||
      l.itemSaleValue > 0 ||
      l.diaCt > 0 ||
      l.stoneWt > 0
  );

  const hasGold =
    filledLines.some((l) => l.metal === 'Gold') || totals.billFineGold !== 0 || prevGold !== 0;
  const hasSilver =
    filledLines.some((l) => l.metal === 'Silver') ||
    totals.billFineSilver !== 0 ||
    prevSilver !== 0;
  const showGoldCol = hasGold || !hasSilver;
  const showSilverCol = hasSilver;

  let sumGross = 0;
  let sumLess = 0;
  let sumNet = 0;
  let sumLabour = 0;
  for (const l of filledLines) {
    sumGross += l.grossWt || 0;
    sumLess += l.lessWt || 0;
    sumNet += l.netWt || 0;
    sumLabour += (l.labourAmt || 0) + (l.fixAmt || 0) + (l.hallmarkAmt || 0);
  }

  // Page dimensions
  const pageW = is10x15 ? 150 : 210;
  const margin = is10x15 ? 5 : 10;
  const contentW = pageW - margin * 2;
  const baseFont = is10x15 ? 7.2 : 9;
  const smallFont = is10x15 ? 6.2 : 7.8;
  const lineH = is10x15 ? 3.2 : 4.2;

  // Define dynamic table column widths summing to contentW
  interface ColDef {
    key: string;
    label: string[];
    width: number;
    align: 'left' | 'center' | 'right';
  }

  const metalColsCount = (showGoldCol ? 1 : 0) + (showSilverCol ? 1 : 0);
  const scale = contentW / 140;
  const cols: ColDef[] = [
    { key: 'sno', label: ['SNo'], width: 7 * scale, align: 'center' },
    {
      key: 'desc',
      label: ['Description'],
      width: (metalColsCount === 2 ? 32 : 44) * scale,
      align: 'left',
    },
    { key: 'gross', label: ['Gross', 'Weight'], width: 14 * scale, align: 'right' },
    { key: 'less', label: ['Less', 'Wt'], width: 11 * scale, align: 'right' },
    { key: 'net', label: ['Net', 'Weight'], width: 14 * scale, align: 'right' },
    { key: 'tunch', label: ['Tunch'], width: 11 * scale, align: 'right' },
    { key: 'labour', label: ['Labour'], width: 13 * scale, align: 'right' },
  ];
  if (showGoldCol) {
    cols.push({ key: 'gold', label: ['Fine', 'Gold'], width: 16 * scale, align: 'right' });
  }
  if (showSilverCol) {
    cols.push({ key: 'silver', label: ['Fine', 'Silver'], width: 16 * scale, align: 'right' });
  }
  const usedW = cols.reduce((acc, c) => acc + c.width, 0);
  cols.push({ key: 'amount', label: ['Amount'], width: contentW - usedW, align: 'right' });

  // Measure required page height using a scratch jsPDF instance so nothing ever overflows
  const drawDocument = (doc: jsPDF): number => {
    let y = margin + 1;
    doc.setTextColor(0, 0, 0);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.22);

    // 1. Header
    if (isTaxInvoice) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(is10x15 ? 9.5 : 12.5);
      doc.text(safeAscii(company.companyName).toUpperCase(), pageW / 2, y + 3, { align: 'center' });
      y += is10x15 ? 4.2 : 5.5;
      if (company.address || company.gstin) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(smallFont);
        const sub = safeAscii(
          `${company.address || ''}${company.gstin ? ` | GSTIN: ${company.gstin}` : ''}`
        );
        doc.text(sub, pageW / 2, y + 2, { align: 'center' });
        y += is10x15 ? 3.5 : 4.5;
      }
    }

    doc.setFont('times', 'bold');
    doc.setFontSize(is10x15 ? 10.5 : 13.5);
    const title = isTaxInvoice ? 'TAX INVOICE' : 'ESTIMATE';
    doc.text(title, pageW / 2, y + 3.2, { align: 'center' });
    const titleW = doc.getTextWidth(title);
    doc.line(pageW / 2 - titleW / 2, y + 4.1, pageW / 2 + titleW / 2, y + 4.1);
    y += is10x15 ? 6.5 : 8.5;

    // 2. Party & V.No / Date Header
    const partyStartY = y;
    doc.setFont('times', 'bold');
    doc.setFontSize(is10x15 ? 8.2 : 10);
    doc.text(customerName, margin, y + 2.5);
    y += is10x15 ? 3.6 : 4.6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallFont);
    if (customerPhone) {
      doc.text(`Mob: ${customerPhone}`, margin, y + 2);
      y += is10x15 ? 3.0 : 3.8;
    }
    if (isTaxInvoice && customerAddress) {
      doc.text(customerAddress.slice(0, 75), margin, y + 2);
      y += is10x15 ? 3.0 : 3.8;
    }
    if (isTaxInvoice && customerGstin) {
      doc.text(`GSTIN: ${customerGstin}`, margin, y + 2);
      y += is10x15 ? 3.0 : 3.8;
    }

    // Right side V.No & Date
    doc.setFont('times', 'normal');
    doc.setFontSize(baseFont);
    const rightX = pageW - margin;
    doc.text(`V.No. : ${safeAscii(draft.voucherNo)}`, rightX, partyStartY + 2.5, {
      align: 'right',
    });
    doc.text(`Date  : ${fmtDateDDMMYYYY(draft.date)}`, rightX, partyStartY + 2.5 + (is10x15 ? 3.6 : 4.6), {
      align: 'right',
    });

    y = Math.max(y, partyStartY + (is10x15 ? 8 : 10.5)) + 1.5;

    // 3. Main Table Header
    const tableTopY = y;
    const headerH = is10x15 ? 7.4 : 9.2;
    doc.setFillColor(246, 248, 252);
    doc.rect(margin, y, contentW, headerH, 'FD');

    doc.setFont('times', 'bold');
    doc.setFontSize(is10x15 ? 6.8 : 8.5);
    let cx = margin;
    for (let i = 0; i < cols.length; i++) {
      const col = cols[i];
      if (i > 0) doc.line(cx, y, cx, y + headerH);
      const centerX = cx + col.width / 2;
      if (col.label.length === 1) {
        doc.text(col.label[0], centerX, y + headerH / 2 + 1, { align: 'center' });
      } else {
        doc.text(col.label[0], centerX, y + headerH * 0.36, { align: 'center' });
        doc.text(col.label[1], centerX, y + headerH * 0.78, { align: 'center' });
      }
      cx += col.width;
    }
    y += headerH;

    // Helper to draw a table row with borders
    const drawRowCells = (
      cells: Record<string, string[]>,
      options?: { bold?: boolean; borderTop?: boolean; borderBottom?: boolean; fillGray?: boolean }
    ) => {
      const maxLines = Math.max(
        1,
        ...Object.values(cells).map((arr) => (arr ? arr.length : 1))
      );
      const rowH = Math.max(is10x15 ? 4.8 : 6.0, maxLines * lineH + (is10x15 ? 1.8 : 2.4));

      if (options?.fillGray) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentW, rowH, 'F');
      }
      doc.line(margin, y, margin, y + rowH);
      doc.line(margin + contentW, y, margin + contentW, y + rowH);
      if (options?.borderTop) doc.line(margin, y, margin + contentW, y);
      if (options?.borderBottom) doc.line(margin, y + rowH, margin + contentW, y + rowH);

      let x = margin;
      for (let i = 0; i < cols.length; i++) {
        const col = cols[i];
        if (i > 0) doc.line(x, y, x, y + rowH);
        const lines = cells[col.key] || [];
        lines.forEach((txt, li) => {
          if (!txt) return;
          const isSubline = col.key === 'desc' && li > 0;
          doc.setFont(
            col.key === 'desc' ? 'times' : 'helvetica',
            options?.bold || (col.key === 'desc' && li === 0) || col.key === 'gold' || col.key === 'silver' || col.key === 'amount'
              ? 'bold'
              : 'normal'
          );
          doc.setFontSize(isSubline ? smallFont : baseFont);
          const textY = y + (is10x15 ? 3.2 : 4.1) + li * lineH;
          if (col.align === 'center') {
            doc.text(txt, x + col.width / 2, textY, { align: 'center' });
          } else if (col.align === 'right') {
            doc.text(txt, x + col.width - 1.1, textY, { align: 'right' });
          } else {
            doc.text(txt, x + 1.2, textY);
          }
        });
        x += col.width;
      }
      y += rowH;
    };

    // 4. Item Lines
    const descColW = cols.find((c) => c.key === 'desc')!.width - 2.4;
    filledLines.forEach((l, idx) => {
      const isGold = l.metal === 'Gold';
      const isSilver = l.metal === 'Silver';
      const showWt = isGold ? opts.goldWeight : isSilver ? opts.silverWeight : true;
      const showTunch = isGold ? opts.goldTunch : isSilver ? opts.silverTunch : false;
      const showWast = isGold ? opts.goldWastage : isSilver ? opts.silverWastage : false;
      const tunchDisplay =
        showTunch && l.tunch > 0 ? (l.tunch + (showWast ? l.wastage : 0)).toFixed(2) : '';
      const labourTotal = round2(
        (opts.labourAmount ? l.labourAmt : 0) + (opts.hallmarkOther ? l.hallmarkAmt || 0 : 0)
      );

      const descLines: string[] = [];
      if (opts.itemNamePrint) {
        const titleTxt = safeAscii(`${l.tran === 'R' ? '[R] ' : ''}${l.itemName}`);
        doc.setFont('times', 'bold');
        doc.setFontSize(baseFont);
        descLines.push(...(doc.splitTextToSize(titleTxt, descColW) as string[]));
      }
      if (l.remarks) {
        doc.setFont('times', 'normal');
        doc.setFontSize(smallFont);
        descLines.push(...(doc.splitTextToSize(safeAscii(l.remarks), descColW) as string[]));
      }

      const extraBits: string[] = [];
      if (opts.tagNoPrint && l.tagNo) extraBits.push(`Tag:${safeAscii(l.tagNo)}`);
      if (opts.huidPrint && l.huid) extraBits.push(`HUID:${safeAscii(l.huid)}`);
      if (opts.certNoPrint && l.certNo) extraBits.push(`Cert:${safeAscii(l.certNo)}`);
      if (l.rate > 0 && ((isGold && opts.goldRate) || (isSilver && opts.silverRate))) {
        extraBits.push(`Rate:Rs.${fmtCash(l.rate)}${isGold ? '/10g' : '/kg'}`);
      }
      if (l.diaCt > 0 && opts.diamondWeight) {
        extraBits.push(
          `Dia:${fmtCt(l.diaCt)}Ct${opts.diamondRate && l.diaRate > 0 ? `@${fmtCash(l.diaRate)}` : ''}${
            opts.diamondAmount && l.diaAmt > 0 ? `=Rs.${fmtCash(l.diaAmt)}` : ''
          }`
        );
      }
      if (l.stoneWt > 0 && opts.stoneWeight) {
        extraBits.push(
          `Stn:${fmtCt(l.stoneWt)}${opts.stoneRate && (l.stoneRate || 0) > 0 ? `@${fmtCash(l.stoneRate || 0)}` : ''}${
            opts.stoneAmount && l.stoneAmt > 0 ? `=Rs.${fmtCash(l.stoneAmt)}` : ''
          }`
        );
      }
      if ((l.hallmarkAmt || 0) > 0 && opts.hallmarkOther) {
        extraBits.push(`HM:Rs.${fmtCash(l.hallmarkAmt || 0)}`);
      }
      if (opts.labourRate && l.labourRate > 0) {
        extraBits.push(`Lab:${l.labourRate}/${l.labourType}`);
      }
      if (extraBits.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(smallFont);
        descLines.push(...(doc.splitTextToSize(extraBits.join(' | '), descColW) as string[]));
      }

      const showAmount =
        (isGold ? opts.goldAmount : isSilver ? opts.silverAmount : true) && l.itemSaleValue > 0;

      drawRowCells({
        sno: [String(idx + 1)],
        desc: descLines.length > 0 ? descLines : [''],
        gross: [showWt && l.grossWt > 0 ? fmtWt(l.grossWt) : ''],
        less: [showWt && l.lessWt > 0 ? fmtWt(l.lessWt) : ''],
        net: [showWt && l.netWt > 0 ? fmtWt(l.netWt) : ''],
        tunch: [tunchDisplay],
        labour: [labourTotal > 0 ? fmtCash(labourTotal) : ''],
        gold: [l.fineGoldWt > 0 ? fmtWt(l.fineGoldWt) : ''],
        silver: [l.fineSilverWt > 0 ? fmtWt(l.fineSilverWt) : ''],
        amount: [showAmount ? fmtCash(l.itemSaleValue) : ''],
      });
    });

    // Helper for merged footer rows inside the main table
    const drawMergedSummaryRow = (
      leftText: string,
      midLabel: string,
      goldVal: string,
      silverVal: string,
      amtVal: string,
      options?: { bold?: boolean; centerMeta?: boolean }
    ) => {
      const rowH = is10x15 ? 4.9 : 6.0;
      const goldIdx = cols.findIndex((c) => c.key === 'gold');
      const silverIdx = cols.findIndex((c) => c.key === 'silver');
      const amtIdx = cols.findIndex((c) => c.key === 'amount');

      const leftSpanW = cols[0].width + cols[1].width + cols[2].width;
      const midSpanW = cols[3].width + cols[4].width + cols[5].width + cols[6].width;

      doc.rect(margin, y, contentW, rowH);
      let x = margin;
      doc.line(x + leftSpanW, y, x + leftSpanW, y + rowH);
      doc.line(x + leftSpanW + midSpanW, y, x + leftSpanW + midSpanW, y + rowH);

      doc.setFont('times', options?.bold ? 'bold' : 'normal');
      doc.setFontSize(baseFont);
      if (leftText) {
        doc.text(safeAscii(leftText).slice(0, 42), x + 1.2, y + rowH * 0.68);
      }
      if (midLabel) {
        doc.text(safeAscii(midLabel), x + leftSpanW + 1.2, y + rowH * 0.68);
      }

      x = margin + leftSpanW + midSpanW;
      if (goldIdx >= 0) {
        const w = cols[goldIdx].width;
        doc.line(x + w, y, x + w, y + rowH);
        doc.setFont('helvetica', options?.bold ? 'bold' : 'normal');
        if (goldVal) {
          doc.text(
            goldVal,
            options?.centerMeta ? x + w / 2 : x + w - 1.1,
            y + rowH * 0.68,
            { align: options?.centerMeta ? 'center' : 'right' }
          );
        }
        x += w;
      }
      if (silverIdx >= 0) {
        const w = cols[silverIdx].width;
        doc.line(x + w, y, x + w, y + rowH);
        doc.setFont('helvetica', options?.bold ? 'bold' : 'normal');
        if (silverVal) {
          doc.text(
            silverVal,
            options?.centerMeta ? x + w / 2 : x + w - 1.1,
            y + rowH * 0.68,
            { align: options?.centerMeta ? 'center' : 'right' }
          );
        }
        x += w;
      }
      if (amtIdx >= 0) {
        const w = cols[amtIdx].width;
        doc.setFont('helvetica', options?.bold ? 'bold' : 'normal');
        if (amtVal) {
          doc.text(
            amtVal,
            options?.centerMeta ? x + w / 2 : x + w - 1.1,
            y + rowH * 0.68,
            { align: options?.centerMeta ? 'center' : 'right' }
          );
        }
      }
      y += rowH;
    };

    // GST Row if active
    if (draft.gstType !== 'None' && totals.gstAmount > 0) {
      const gstText =
        draft.gstType === 'IGST'
          ? `IGST @ ${draft.gstRate}%`
          : `CGST ${round2(draft.gstRate / 2)}% + SGST ${round2(draft.gstRate / 2)}%`;
      drawMergedSummaryRow('', gstText, '', '', fmtCash(totals.gstAmount), { bold: true });
    }

    // Bill Total Row
    drawRowCells(
      {
        sno: [''],
        desc: ['Bill Total :'],
        gross: [sumGross > 0 ? fmtWt(sumGross) : ''],
        less: [sumLess > 0 ? fmtWt(sumLess) : '-'],
        net: [sumNet > 0 ? fmtWt(sumNet) : ''],
        tunch: [''],
        labour: [sumLabour > 0 ? fmtCash(sumLabour) : ''],
        gold: [
          totals.billFineGold !== 0
            ? fmtWt(totals.billFineGold)
            : totals.displayIssueFineGold > 0
              ? `${fmtWt(totals.displayIssueFineGold)}*`
              : '',
        ],
        silver: [
          totals.billFineSilver !== 0
            ? fmtWt(totals.billFineSilver)
            : totals.displayIssueFineSilver > 0
              ? `${fmtWt(totals.displayIssueFineSilver)}*`
              : '',
        ],
        amount: [totals.billCash !== 0 ? fmtCash(totals.billCash) : ''],
      },
      { bold: true, borderTop: true, borderBottom: true, fillGray: true }
    );

    // Settlements / Receipts / Item Return / Old Gold Rows
    if (opts.oldOrnamentPrint && draft.settlements.length > 0) {
      for (const s of draft.settlements) {
        const txt = `${s.type}: ${s.label}${
          s.narration && s.narration !== s.label ? ` - ${s.narration}` : ''
        }`;
        drawMergedSummaryRow(
          txt,
          '',
          s.fineGoldDelta !== 0 ? fmtWt(s.fineGoldDelta) : '',
          s.fineSilverDelta !== 0 ? fmtWt(s.fineSilverDelta) : '',
          s.cashDelta !== 0 ? fmtCash(s.cashDelta) : ''
        );
      }
    }

    // Previous Balance Row
    if (opts.previousBalancePrint) {
      drawMergedSummaryRow(
        prevVoucherRef || '',
        'Previous Balance',
        prevGold !== 0 ? fmtWt(prevGold) : '',
        prevSilver !== 0 ? fmtWt(prevSilver) : '',
        prevCash !== 0 ? fmtCash(prevCash) : ''
      );
    }

    // Closing Balance Row
    drawMergedSummaryRow(
      draft.narration || '',
      'Closing Balance',
      totals.netBalFineGold !== 0 ? fmtWt(totals.netBalFineGold) : '',
      totals.netBalFineSilver !== 0 ? fmtWt(totals.netBalFineSilver) : '',
      totals.netBalCash !== 0 ? fmtCash(Math.abs(totals.netBalCash)) : '',
      { bold: true }
    );

    // Dr/Naam | Nil | Cr/Jama Row (Cash shows Pending (Dr) vs Deposit (Cr))
    drawMergedSummaryRow(
      '',
      '',
      drCrLabel(totals.netBalFineGold),
      drCrLabel(totals.netBalFineSilver),
      cashStatusLabel(totals.netBalCash),
      { bold: true, centerMeta: true }
    );

    // Ensure outer border around main table
    doc.rect(margin, tableTopY, contentW, y - tableTopY);

    // 5. Complete Ornament Calculation Detail Box
    y += 2.2;
    const detailHeading =
      showGoldCol && showSilverCol
        ? 'GOLD & SILVER ORNAMENT CALCULATION DETAIL'
        : showSilverCol
          ? 'SILVER ORNAMENT CALCULATION DETAIL'
          : 'GOLD ORNAMENT CALCULATION DETAIL';

    const detailRows: [string, string][] = [];
    if (showGoldCol) {
      detailRows.push([
        `Gold Sale Value (Fine Gold: ${fmtWt(totals.ornamentGoldFine)} g)`,
        `Rs. ${fmtCash(totals.ornamentGoldValue)}`,
      ]);
    }
    if (showSilverCol) {
      detailRows.push([
        `Silver Sale Value (Fine Silver: ${fmtWt(totals.ornamentSilverFine)} g)`,
        `Rs. ${fmtCash(totals.ornamentSilverValue)}`,
      ]);
    }
    detailRows.push([
      `Diamond (${fmtCt(totals.ornamentDiaCt)} ct)`,
      `Rs. ${fmtCash(totals.ornamentDiaValue)}`,
    ]);
    detailRows.push([
      `Stone (${fmtCt(totals.ornamentStnCt)} ct)`,
      `Rs. ${fmtCash(totals.ornamentStnValue)}`,
    ]);
    if (totals.ornamentHallmarkValue !== 0) {
      detailRows.push(['Hallmarking (HM)', `Rs. ${fmtCash(totals.ornamentHallmarkValue)}`]);
    }
    detailRows.push(['Labour Charges', `Rs. ${fmtCash(totals.ornamentLabourValue)}`]);
    if (totals.gstAmount !== 0) {
      detailRows.push([
        draft.gstType === 'IGST'
          ? `IGST @ ${draft.gstRate}%`
          : `CGST ${round2(draft.gstRate / 2)}% + SGST ${round2(draft.gstRate / 2)}%`,
        `Rs. ${fmtCash(totals.gstAmount)}`,
      ]);
    }
    if (effectiveAdj !== 0) {
      detailRows.push([
        `${safeAscii(draft.adjustmentLabel || draft.adjustmentSign)} (Adjustment)`,
        `${effectiveAdj > 0 ? '+' : '-'}Rs. ${fmtCash(Math.abs(effectiveAdj))}`,
      ]);
    }

    const totalDetailLabel = `Total ${
      showSilverCol && !showGoldCol
        ? 'Silver '
        : showGoldCol && !showSilverCol
          ? 'Gold '
          : ''
    }Ornament Value`;
    const totalDetailVal = `Rs. ${fmtCash(totals.billCash)}${
      showGoldCol && totals.billFineGold !== 0 ? ` + ${fmtWt(totals.billFineGold)}g Fine Au` : ''
    }${
      showSilverCol && totals.billFineSilver !== 0
        ? ` + ${fmtWt(totals.billFineSilver)}g Fine Ag`
        : ''
    }`;

    const detHeaderH = is10x15 ? 4.6 : 5.6;
    const detRowH = is10x15 ? 3.6 : 4.5;
    const detTotalH = is10x15 ? 4.8 : 5.8;
    const detBoxH = detHeaderH + detailRows.length * detRowH + detTotalH + 1.4;

    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentW, detHeaderH, 'FD');
    doc.rect(margin, y, contentW, detBoxH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(smallFont);
    doc.text(detailHeading, margin + 1.5, y + detHeaderH * 0.7);
    doc.text('Round Off (Rs.)', margin + contentW - 1.5, y + detHeaderH * 0.7, { align: 'right' });

    let dy = y + detHeaderH + 0.6;
    detailRows.forEach(([lbl, val], i) => {
      doc.setFont('helvetica', i === 0 ? 'bold' : 'normal');
      doc.setFontSize(smallFont);
      doc.text(lbl, margin + 1.5, dy + detRowH * 0.7);
      doc.setFont('helvetica', 'bold');
      doc.text(val, margin + contentW - 1.5, dy + detRowH * 0.7, { align: 'right' });
      dy += detRowH;
    });

    doc.line(margin, dy + 0.4, margin + contentW, dy + 0.4);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(baseFont);
    doc.text(totalDetailLabel, margin + 1.5, dy + detTotalH * 0.75);
    doc.text(totalDetailVal, margin + contentW - 1.5, dy + detTotalH * 0.75, { align: 'right' });

    y += detBoxH + 2.4;

    // 6. Footer Timestamp
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallFont);
    doc.text(safeAscii(slipTimestamp), margin, y + 2);
    if (isTaxInvoice) {
      doc.setFont('times', 'bold');
      doc.text(`For ${safeAscii(company.companyName)}`, margin + contentW, y + 2, {
        align: 'right',
      });
    }

    return y + margin + 3;
  };

  // Pass 1: measure exact height
  const measureDoc = new jsPDF({
    orientation: is10x15 ? 'landscape' : 'portrait',
    unit: 'mm',
    format: is10x15 ? [150, 220] : 'a4',
  });
  const neededH = drawDocument(measureDoc);
  const finalH = is10x15 ? Math.max(100, Math.ceil(neededH)) : Math.max(297, Math.ceil(neededH));

  // Pass 2: render onto exact page size
  const pdf = new jsPDF({
    orientation: pageW >= finalH ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [pageW, finalH],
  });
  drawDocument(pdf);

  const safeVou = draft.voucherNo.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeParty = customerName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
  const filename = `${safeVou}_${safeParty || 'Bill'}.pdf`;
  const blob = pdf.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  return { blob, file, filename };
}
