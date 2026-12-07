import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  MessageCircle,
  Printer,
  Share2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { Company, Party, PrintOptions } from '../types/erp';
import type { VoucherDraftState } from './IssueReceiptVoucher';
import {
  DEFAULT_PRINT_OPTIONS,
  computeVoucherTotals,
  fmtCash,
  fmtCt,
  fmtDateDDMMYYYY,
  fmtWt,
  round2,
  round3,
} from '../utils/calculations';
import { buildExactBillPdf } from '../utils/billPdfGenerator';
import { uploadBillPdfToDrive } from '../utils/driveBackupService';
import { getDriveAccessToken, signInWithGoogleAndDrive } from '../firebase';

interface PrintVoucherModalProps {
  company: Company;
  party: Party | null;
  draft: VoucherDraftState;
  prevCash: number;
  prevGold: number;
  prevSilver: number;
  prevVoucherRef?: string;
  driveAccessToken?: string | null;
  userEmail?: string;
  onClose: () => void;
}

function formatSlipTimestamp(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  let hours = now.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const mins = String(now.getMinutes()).padStart(2, '0');
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return `${dd}/${mm}/${yyyy} ${String(hours).padStart(2, '0')}:${mins} ${ampm} ${days[now.getDay()]}`;
}

function cleanIndianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function drCrLabel(val: number): string {
  if (Math.abs(val) < 0.0005) return 'Nil';
  return val > 0 ? 'Dr/Naam' : 'Cr/Jama';
}

function cashStatusLabel(val: number): string {
  if (Math.abs(val) < 0.5) return 'Nil';
  return val > 0 ? 'Pending (Dr)' : 'Deposit (Cr)';
}

export const PrintVoucherModal: React.FC<PrintVoucherModalProps> = ({
  company,
  party,
  draft,
  prevCash,
  prevGold,
  prevSilver,
  prevVoucherRef,
  driveAccessToken,
  userEmail,
  onClose,
}) => {
  const isTaxInvoice = draft.voucherMode === 'RetailGST' || draft.gstType !== 'None';

  const [opts, setOpts] = useState<PrintOptions>(() => ({
    ...DEFAULT_PRINT_OPTIONS,
    paperSize: '10x15',
  }));
  const [showOptions, setShowOptions] = useState<boolean>(true);
  const [waPhone, setWaPhone] = useState<string>(draft.billingPhone || party?.phone || '');
  const [copied, setCopied] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [confirmDrivePdfOpen, setConfirmDrivePdfOpen] = useState(false);
  const [sharedPdfResult, setSharedPdfResult] = useState<{
    filename: string;
    pdfUrl: string;
    waUrl: string;
  } | null>(null);
  const [downloadedPdfFilename, setDownloadedPdfFilename] = useState<string | null>(null);

  const is10x15 = opts.paperSize === '10x15';
  const slipTimestamp = useMemo(() => formatSlipTimestamp(), []);

  const effectiveAdj =
    draft.adjustmentSign === 'Less'
      ? -Math.abs(draft.adjustments || 0)
      : Math.abs(draft.adjustments || 0);

  const totals = useMemo(
    () =>
      computeVoucherTotals(
        draft.lines,
        draft.settlements,
        draft.gstType,
        draft.gstRate,
        effectiveAdj,
        prevCash,
        prevGold,
        prevSilver
      ),
    [draft.lines, draft.settlements, draft.gstType, draft.gstRate, effectiveAdj, prevCash, prevGold, prevSilver]
  );

  const filledLines = useMemo(
    () =>
      draft.lines.filter(
        (l) => l.itemName.trim() !== '' || l.grossWt > 0 || l.itemSaleValue > 0 || l.diaCt > 0 || l.stoneWt > 0
      ),
    [draft.lines]
  );

  const lineSums = useMemo(() => {
    let pcs = 0;
    let grossWt = 0;
    let lessWt = 0;
    let netWt = 0;
    let labour = 0;
    for (const l of filledLines) {
      pcs += l.pcs || 0;
      grossWt += l.grossWt || 0;
      lessWt += l.lessWt || 0;
      netWt += l.netWt || 0;
      labour += (l.labourAmt || 0) + (l.fixAmt || 0) + (l.hallmarkAmt || 0);
    }
    return {
      pcs,
      grossWt: round3(grossWt),
      lessWt: round3(lessWt),
      netWt: round3(netWt),
      labour: round2(labour),
    };
  }, [filledLines]);

  const customerName = draft.billingName || party?.name || 'Customer';

  // Rich WhatsApp message ready for one-click direct sharing
  const whatsappMessage = useMemo(() => {
    const linesText = filledLines
      .map((l, idx) => {
        const parts: string[] = [`${idx + 1}. ${l.itemName}${l.remarks ? ` (${l.remarks})` : ''}`];
        if (l.grossWt > 0) parts.push(`Gr:${fmtWt(l.grossWt)}g Net:${fmtWt(l.netWt)}g`);
        if (l.tunch > 0) parts.push(`Tunch:${(l.tunch + l.wastage).toFixed(2)}%`);
        if (l.fineGoldWt > 0) parts.push(`Fine Au:${fmtWt(l.fineGoldWt)}g`);
        if (l.fineSilverWt > 0) parts.push(`Fine Ag:${fmtWt(l.fineSilverWt)}g`);
        if (l.diaCt > 0) parts.push(`Dia:${fmtCt(l.diaCt)}Ct`);
        if (l.itemSaleValue > 0) parts.push(`Amt:₹${fmtCash(l.itemSaleValue)}`);
        return parts.join(' | ');
      })
      .join('\n');

    const stlText =
      draft.settlements.length > 0
        ? `\n*Adjustments / Receipts:*\n` +
          draft.settlements
            .map(
              (s) =>
                `• ${s.label}${s.cashDelta !== 0 ? ` ₹${fmtCash(s.cashDelta)}` : ''}${
                  s.fineGoldDelta !== 0 ? ` Au:${fmtWt(s.fineGoldDelta)}g` : ''
                }${s.fineSilverDelta !== 0 ? ` Ag:${fmtWt(s.fineSilverDelta)}g` : ''}`
            )
            .join('\n')
        : '';

    const docHeading = isTaxInvoice ? 'TAX INVOICE' : 'ESTIMATE';
    const hasGoldLine = filledLines.some((l) => l.metal === 'Gold') || totals.ornamentGoldFine !== 0;
    const hasSilverLine = filledLines.some((l) => l.metal === 'Silver') || totals.ornamentSilverFine !== 0;
    const detailLines: string[] = [];
    if (hasGoldLine) {
      detailLines.push(
        `• Gold Value: ₹${fmtCash(totals.ornamentGoldValue)} | Fine Gold: ${fmtWt(totals.ornamentGoldFine)}g`
      );
    }
    if (hasSilverLine) {
      detailLines.push(
        `• Silver Value: ₹${fmtCash(totals.ornamentSilverValue)} | Fine Silver: ${fmtWt(totals.ornamentSilverFine)}g`
      );
    }
    if (totals.ornamentDiaCt !== 0 || totals.ornamentDiaValue !== 0) {
      detailLines.push(`• Diamond: ${fmtCt(totals.ornamentDiaCt)} ct = ₹${fmtCash(totals.ornamentDiaValue)}`);
    }
    if (totals.ornamentStnCt !== 0 || totals.ornamentStnValue !== 0) {
      detailLines.push(`• Stone: ${fmtCt(totals.ornamentStnCt)} ct = ₹${fmtCash(totals.ornamentStnValue)}`);
    }
    if (totals.ornamentHallmarkValue !== 0) {
      detailLines.push(`• Hallmarking (HM): ₹${fmtCash(totals.ornamentHallmarkValue)}`);
    }
    if (totals.ornamentLabourValue !== 0) {
      detailLines.push(`• Labour: ₹${fmtCash(totals.ornamentLabourValue)}`);
    }
    if (totals.gstAmount !== 0) {
      detailLines.push(`• GST (${draft.gstRate}%): ₹${fmtCash(totals.gstAmount)}`);
    }

    return [
      `*${company.companyName.toUpperCase()}*`,
      `${docHeading} | V.No: *${draft.voucherNo}* | Date: ${fmtDateDDMMYYYY(draft.date)}`,
      `Party: *${customerName}*`,
      linesText ? `\n${linesText}` : '',
      detailLines.length > 0 ? `\n*Ornament Calculation Detail:*\n${detailLines.join('\n')}` : '',
      stlText,
      '',
      `*Bill Total:* ₹${fmtCash(totals.billCash)}${
        totals.billFineGold !== 0 ? ` | Fine Au: ${fmtWt(totals.billFineGold)}g` : ''
      }${totals.billFineSilver !== 0 ? ` | Fine Ag: ${fmtWt(totals.billFineSilver)}g` : ''}`,
      opts.previousBalancePrint
        ? `*Previous Bal:* ${
            hasSilverLine && !hasGoldLine
              ? `Ag: ${fmtWt(prevSilver)}g`
              : `Au: ${fmtWt(prevGold)}g`
          } | Cash: ₹${fmtCash(prevCash)}`
        : '',
      `*Closing Bal:* ${
        hasGoldLine || totals.netBalFineGold !== 0
          ? `Au: *${fmtWt(totals.netBalFineGold)}g (${drCrLabel(totals.netBalFineGold)})* | `
          : ''
      }${
        hasSilverLine || totals.netBalFineSilver !== 0
          ? `Ag: *${fmtWt(totals.netBalFineSilver)}g (${drCrLabel(totals.netBalFineSilver)})* | `
          : ''
      }Cash: *₹${fmtCash(totals.netBalCash)} (${drCrLabel(totals.netBalCash)})*`,
      '',
      `Thank you!`,
    ]
      .filter((x) => x !== '')
      .join('\n');
  }, [company.companyName, customerName, draft, filledLines, isTaxInvoice, opts.previousBalancePrint, prevCash, prevGold, prevSilver, totals]);

  const cleanWaDigits = cleanIndianPhone(waPhone);

  const shortAttachCaption = `Hello ${customerName}, please find your ${
    isTaxInvoice ? 'Tax Invoice' : 'Estimate'
  } PDF (V.No: ${draft.voucherNo}, Date: ${fmtDateDDMMYYYY(draft.date)}) from ${company.companyName}.`;

  const shortAttachWaHref = cleanWaDigits
    ? `https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(shortAttachCaption)}`
    : `https://wa.me/?text=${encodeURIComponent(shortAttachCaption)}`;

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(whatsappMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in sandbox
    }
  };

  const createExactVectorPdf = () =>
    buildExactBillPdf({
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
    });

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const openExternalAnchor = (href: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleShareOrDownloadPdf = async () => {
    setPdfBusy(true);
    setPdfError(null);
    setPdfNotice(null);
    setConfirmDrivePdfOpen(false);
    try {
      const { blob, file, filename } = createExactVectorPdf();

      // Native OS PDF file attachment share (Android / iOS / supported browsers)
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({
            files: [file],
            title: `${company.companyName} - ${draft.voucherNo}`,
            text: shortAttachCaption,
          });
          setPdfNotice(`Exact Print Preview PDF (${filename}) shared directly!`);
          return;
        } catch (shareErr) {
          if ((shareErr as Error)?.name === 'AbortError') {
            return;
          }
          // Fall through to Desktop PDF download
        }
      }

      // Desktop browser: download exact Print Preview PDF and offer clean attach button (NO raw bill text dump)
      triggerBlobDownload(blob, filename);
      setDownloadedPdfFilename(filename);
      setPdfNotice(
        `Exact Print Preview PDF saved as ${filename}. Click "Open WhatsApp Chat" to attach this PDF file directly.`
      );
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Could not create PDF.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleRequestSendPdfOnWhatsApp = async () => {
    setPdfError(null);
    setPdfNotice(null);

    // If native OS file sharing (mobile WhatsApp) is available, directly attach the real PDF file!
    try {
      const { file, filename } = createExactVectorPdf();
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        setPdfBusy(true);
        try {
          await navigator.share({
            files: [file],
            title: `${company.companyName} - ${draft.voucherNo}`,
            text: shortAttachCaption,
          });
          setPdfNotice(`Exact Print Preview PDF (${filename}) sent via WhatsApp!`);
          return;
        } catch (shareErr) {
          if ((shareErr as Error)?.name === 'AbortError') {
            return;
          }
        } finally {
          setPdfBusy(false);
        }
      }
    } catch {
      // Continue to confirmed Google Drive direct PDF link flow
    }

    // Desktop & universal flow: ask explicit confirmation before uploading the bill PDF to Google Drive
    setConfirmDrivePdfOpen(true);
  };

  const handleConfirmUploadAndSendPdf = async () => {
    setPdfBusy(true);
    setPdfError(null);
    setPdfNotice(null);
    setSharedPdfResult(null);
    try {
      const { blob, filename } = createExactVectorPdf();

      let token = driveAccessToken || getDriveAccessToken();
      if (!token) {
        const res = await signInWithGoogleAndDrive(userEmail || undefined);
        token = res.accessToken;
      }
      if (!token) {
        throw new Error(
          'Google Drive access is required to create a direct WhatsApp PDF link. Please allow Drive access or use "Download PDF".'
        );
      }

      const { viewUrl } = await uploadBillPdfToDrive(token, blob, filename);

      const pdfWaMessage = [
        `*${company.companyName.toUpperCase()}*`,
        `${isTaxInvoice ? 'Tax Invoice' : 'Estimate'} PDF | V.No: *${draft.voucherNo}* | Date: ${fmtDateDDMMYYYY(draft.date)}`,
        `Party: *${customerName}*`,
        '',
        `Open / Download Bill PDF:`,
        viewUrl,
      ].join('\n');

      const waUrl = cleanWaDigits
        ? `https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(pdfWaMessage)}`
        : `https://wa.me/?text=${encodeURIComponent(pdfWaMessage)}`;

      setSharedPdfResult({ filename, pdfUrl: viewUrl, waUrl });
      setConfirmDrivePdfOpen(false);
      setPdfNotice(
        `Exact Print Preview PDF (${filename}) uploaded! Opening WhatsApp with direct Bill PDF link.`
      );
      openExternalAnchor(waUrl);
    } catch (err) {
      setPdfError(
        err instanceof Error
          ? err.message
          : 'Could not upload Bill PDF to Google Drive. You can still use "Download PDF".'
      );
    } finally {
      setPdfBusy(false);
    }
  };

  const toggleOpt = (key: Exclude<keyof PrintOptions, 'paperSize'>) => {
    setOpts((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="fixed inset-0 bg-slate-950/65 backdrop-blur-[1px] z-50 flex items-center justify-center p-2 sm:p-4 overflow-auto">
      <div className="bg-[#f3f7fc] border-2 border-[#15356b] rounded-xl shadow-2xl w-full max-w-6xl flex flex-col max-h-[95vh] overflow-hidden">
        {/* Top Action Bar (Hidden when printing) */}
        <div className="no-print bg-gradient-to-r from-[#0e254c] via-[#173a75] to-[#1e4b94] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Printer className="w-4 h-4 text-[#fde047]" />
            <span className="text-xs sm:text-sm font-bold">
              Print Preview &amp; WhatsApp Share — {draft.voucherNo} ({is10x15 ? '10 cm × 15 cm Slip' : 'A4 Invoice'})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Paper Size Switch */}
            <div className="flex items-center bg-[#0a1b38] rounded-md p-0.5 border border-white/20 text-[11px]">
              <button
                type="button"
                onClick={() => setOpts((p) => ({ ...p, paperSize: '10x15' }))}
                className={`px-2.5 py-1 rounded font-bold cursor-pointer ${
                  is10x15 ? 'bg-[#fde047] text-[#422006]' : 'text-blue-100 hover:text-white'
                }`}
              >
                10 × 15 cm
              </button>
              <button
                type="button"
                onClick={() => setOpts((p) => ({ ...p, paperSize: 'A4' }))}
                className={`px-2.5 py-1 rounded font-bold cursor-pointer ${
                  !is10x15 ? 'bg-[#fde047] text-[#422006]' : 'text-blue-100 hover:text-white'
                }`}
              >
                A4 Full
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowOptions((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer border ${
                showOptions
                  ? 'bg-white text-[#15356b] border-white'
                  : 'bg-white/10 text-white border-white/30 hover:bg-white/20'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Printing Options
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#fde047] hover:bg-[#facc15] text-[#422006] font-extrabold text-xs cursor-pointer shadow-sm"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Now
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1 text-blue-200 hover:text-white cursor-pointer"
              title="Close Print Preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Direct WhatsApp PDF Bar (Hidden when printing) */}
        <div className="no-print bg-emerald-50 border-b border-emerald-200 px-4 py-2 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                <MessageCircle className="w-4 h-4 text-emerald-600" />
                Direct WhatsApp Mobile:
              </span>
              <input
                type="tel"
                value={waPhone}
                onChange={(e) => setWaPhone(e.target.value.replace(/[^0-9+]/g, ''))}
                placeholder="Enter 10-digit WhatsApp mobile"
                className="w-44 rounded border border-emerald-400 bg-white px-2.5 py-1 font-num font-bold text-slate-900"
              />
              {!cleanWaDigits && (
                <span className="text-[11px] text-amber-800 font-semibold">
                  (Enter 10-digit mobile)
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyText}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white border border-emerald-300 text-emerald-900 hover:bg-emerald-100 font-semibold cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied!' : 'Copy Text'}
              </button>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={handleShareOrDownloadPdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#15356b] hover:bg-[#0e254c] text-white font-bold shadow-sm cursor-pointer disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                {pdfBusy ? 'Creating PDF...' : 'Download / Share PDF'}
              </button>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={handleRequestSendPdfOnWhatsApp}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#16a34a] hover:bg-[#15803d] text-white font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                <FileText className="w-3.5 h-3.5" />
                {pdfBusy ? 'Uploading Bill PDF...' : 'Send Bill PDF on WhatsApp'}
              </button>
            </div>
          </div>

          {/* Explicit confirmation bar before uploading Bill PDF to Google Drive */}
          {confirmDrivePdfOpen && (
            <div className="bg-amber-50 border border-amber-300 rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-amber-950">
                Upload exact Print Preview PDF ({is10x15 ? '10×15 cm' : 'A4'}) to your Google Drive &amp; send direct PDF link on WhatsApp
                {waPhone ? ` to ${waPhone}` : ''}?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pdfBusy}
                  onClick={handleConfirmUploadAndSendPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#16a34a] hover:bg-[#15803d] text-white font-bold text-[11px] cursor-pointer disabled:opacity-60"
                >
                  <Share2 className="w-3 h-3" />
                  {pdfBusy ? 'Uploading PDF...' : 'Confirm & Send PDF Link'}
                </button>
                <button
                  type="button"
                  disabled={pdfBusy}
                  onClick={() => setConfirmDrivePdfOpen(false)}
                  className="px-2.5 py-1 rounded bg-white border border-amber-300 text-amber-900 font-semibold text-[11px] hover:bg-amber-100 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Direct PDF Link Ready Banner (guarantees click works even if browser blocks async popups) */}
          {sharedPdfResult && (
            <div className="bg-white border border-emerald-400 rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-emerald-900">
                Bill PDF ready ({sharedPdfResult.filename}) — send directly to customer on WhatsApp:
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={sharedPdfResult.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#16a34a] hover:bg-[#15803d] text-white font-bold text-[11px]"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Open WhatsApp with PDF Link
                </a>
                <a
                  href={sharedPdfResult.pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-50 border border-emerald-300 text-emerald-900 hover:bg-emerald-100 font-semibold text-[11px]"
                >
                  <ExternalLink className="w-3 h-3" />
                  View PDF
                </a>
              </div>
            </div>
          )}

          {/* Desktop Downloaded PDF Banner (clean attach flow, NO raw text dump) */}
          {downloadedPdfFilename && !sharedPdfResult && (
            <div className="bg-white border border-blue-300 rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-800">
                Exact PDF saved: <strong className="font-num">{downloadedPdfFilename}</strong>. Open customer&apos;s WhatsApp chat &amp; attach this PDF file:
              </span>
              <a
                href={shortAttachWaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#16a34a] hover:bg-[#15803d] text-white font-bold text-[11px]"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Open WhatsApp Chat (Attach PDF)
              </a>
            </div>
          )}

          {pdfNotice && !sharedPdfResult && !downloadedPdfFilename && (
            <div className="bg-white border border-emerald-300 text-emerald-900 rounded px-2.5 py-1 text-[11px] font-semibold">
              {pdfNotice}
            </div>
          )}

          {pdfError && (
            <div className="bg-red-50 border border-red-300 text-red-900 rounded px-3 py-2 text-[11px] font-semibold">
              {pdfError}{' '}
              <span>
                (Google Drive links require signing in with your owner Gmail or your own Cloud Project — use <strong>Download / Share PDF</strong> to share the exact Bill PDF right away!)
              </span>
            </div>
          )}
        </div>

        {/* Main Workspace: Left Printing Options (Image 1) + Right Live Slip Preview (Images 3 & 4) */}
        <div className="flex-1 overflow-auto grid grid-cols-1 lg:grid-cols-12 gap-0">
          {/* LEFT: PRINTING OPTIONS PANEL (Image 1) */}
          {showOptions && (
            <div className="no-print lg:col-span-4 bg-[#e2edf9] border-r border-[#b5cde5] p-3.5 space-y-3 text-xs overflow-auto">
              <div className="bg-[#1e4b94] text-white text-center font-bold py-1.5 rounded shadow-sm text-xs tracking-wide">
                Printing Options
              </div>

              {/* Top Checkboxes */}
              <div className="grid grid-cols-2 gap-1.5 bg-white/80 p-2.5 rounded-md border border-[#bfd4ea]">
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                  <input type="checkbox" checked={opts.itemNamePrint} onChange={() => toggleOpt('itemNamePrint')} />
                  Item Name Print
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                  <input type="checkbox" checked={opts.tagNoPrint} onChange={() => toggleOpt('tagNoPrint')} />
                  Tag No. Print
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                  <input type="checkbox" checked={opts.huidPrint} onChange={() => toggleOpt('huidPrint')} />
                  HUID Print
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                  <input type="checkbox" checked={opts.certNoPrint} onChange={() => toggleOpt('certNoPrint')} />
                  Certificate No
                </label>
              </div>

              {/* Metal-wise Granular Checkboxes matching Image 1 */}
              <div className="space-y-1.5 bg-white/80 p-2.5 rounded-md border border-[#bfd4ea] text-[11px]">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-slate-200 pb-1.5">
                  <span className="w-16 font-bold text-[#713f12] bg-[#fef9c3] px-1.5 py-0.5 rounded border border-[#eab308]/50 text-center">
                    Gold
                  </span>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.goldWeight} onChange={() => toggleOpt('goldWeight')} /> Wt
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.goldRate} onChange={() => toggleOpt('goldRate')} /> Rate
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.goldAmount} onChange={() => toggleOpt('goldAmount')} /> Amt
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.goldTunch} onChange={() => toggleOpt('goldTunch')} /> Tunch
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.goldWastage} onChange={() => toggleOpt('goldWastage')} /> Wast
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-slate-200 pb-1.5">
                  <span className="w-16 font-bold text-blue-900 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200 text-center">
                    Diamond
                  </span>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.diamondWeight} onChange={() => toggleOpt('diamondWeight')} /> Wt
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.diamondRate} onChange={() => toggleOpt('diamondRate')} /> Rate
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.diamondAmount} onChange={() => toggleOpt('diamondAmount')} /> Amt
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-slate-200 pb-1.5">
                  <span className="w-16 font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-300 text-center">
                    Stone
                  </span>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.stoneWeight} onChange={() => toggleOpt('stoneWeight')} /> Wt
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.stoneRate} onChange={() => toggleOpt('stoneRate')} /> Rate
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.stoneAmount} onChange={() => toggleOpt('stoneAmount')} /> Amt
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-slate-200 pb-1.5">
                  <span className="w-16 font-bold text-[#4c1d95] bg-[#faf5ff] px-1.5 py-0.5 rounded border border-[#c084fc]/50 text-center">
                    Silver
                  </span>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.silverWeight} onChange={() => toggleOpt('silverWeight')} /> Wt
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.silverRate} onChange={() => toggleOpt('silverRate')} /> Rate
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.silverAmount} onChange={() => toggleOpt('silverAmount')} /> Amt
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.silverTunch} onChange={() => toggleOpt('silverTunch')} /> Tunch
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.silverWastage} onChange={() => toggleOpt('silverWastage')} /> Wast
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-slate-200 pb-1.5">
                  <span className="w-16 font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-300 text-center">
                    Hallmark
                  </span>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.hallmarkOther} onChange={() => toggleOpt('hallmarkOther')} /> Hallmark / Other Amt
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="w-16 font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-300 text-center">
                    Labour
                  </span>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.labourRate} onChange={() => toggleOpt('labourRate')} /> Rate
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={opts.labourAmount} onChange={() => toggleOpt('labourAmount')} /> Amount
                  </label>
                </div>
              </div>

              {/* Bottom Options */}
              <div className="space-y-1.5 bg-white/80 p-2.5 rounded-md border border-[#bfd4ea]">
                <label className="flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={opts.oldOrnamentPrint}
                    onChange={() => toggleOpt('oldOrnamentPrint')}
                  />
                  Old Ornament / Settlement Detail Print
                </label>
                <label className="flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={opts.previousBalancePrint}
                    onChange={() => toggleOpt('previousBalancePrint')}
                  />
                  Previous Balance Print
                </label>
              </div>

              <div className="text-[11px] text-slate-600 bg-white/70 border border-[#c7daf0] rounded p-2">
                Page Size: <strong>{is10x15 ? '10 cm × 15 cm (Estimate Slip)' : 'A4 Full Invoice'}</strong>. Toggle checkboxes above to instantly customize what appears on the printed slip.
              </div>
            </div>
          )}

          {/* RIGHT: PRINTABLE SLIP PREVIEW (10 cm × 15 cm ESTIMATE or A4) */}
          <div
            className={`${
              showOptions ? 'lg:col-span-8' : 'lg:col-span-12'
            } bg-slate-200/80 p-4 sm:p-6 overflow-auto flex justify-center items-start`}
          >
            <div
              className={`bg-white text-black shadow-lg border border-slate-400 ${
                is10x15
                  ? 'print-sheet-10x15 w-full max-w-[14.8cm] min-h-[10cm] p-4'
                  : 'print-sheet-a4 w-full max-w-[20cm] p-6'
              }`}
              style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
            >
              {/* Slip Header */}
              <div className="text-center mb-2">
                {isTaxInvoice && (
                  <div className="text-sm font-bold uppercase tracking-wide font-sans">
                    {company.companyName}
                  </div>
                )}
                {isTaxInvoice && (company.address || company.gstin) && (
                  <div className="text-[10px] text-slate-700 font-sans">
                    {company.address}
                    {company.gstin ? ` | GSTIN: ${company.gstin}` : ''}
                  </div>
                )}
                <div className="text-base font-bold uppercase tracking-wider underline underline-offset-4 mt-0.5">
                  {isTaxInvoice ? 'TAX INVOICE' : 'ESTIMATE'}
                </div>
              </div>

              {/* Party & Voucher No/Date Row (Exact Images 3 & 4 layout) */}
              <div className="flex justify-between items-start text-[11px] mb-2.5 leading-snug">
                <div>
                  <div className="font-bold uppercase tracking-tight text-xs">{customerName}</div>
                  {(draft.billingPhone || party?.phone) && (
                    <div className="font-num text-[10px] text-slate-800">
                      Mob: {draft.billingPhone || party?.phone}
                    </div>
                  )}
                  {isTaxInvoice && (draft.billingAddress || party?.address) && (
                    <div className="text-[10px] text-slate-700">{draft.billingAddress || party?.address}</div>
                  )}
                  {isTaxInvoice && (draft.billingGstin || party?.gstin) && (
                    <div className="text-[10px] font-num">GSTIN: {draft.billingGstin || party?.gstin}</div>
                  )}
                </div>
                <div className="text-right font-num text-[11px]">
                  <div>
                    <span className="font-serif">V.No. : </span>
                    <span className="font-bold">{draft.voucherNo}</span>
                  </div>
                  <div>
                    <span className="font-serif">Date &nbsp;: </span>
                    <span className="font-bold">{fmtDateDDMMYYYY(draft.date)}</span>
                  </div>
                </div>
              </div>

              {/* Main Table (Clean 10×15cm Estimate Slip — No Pcs, Dynamic Fine Gold / Silver) */}
              {(() => {
                const hasGold = filledLines.some((l) => l.metal === 'Gold') || totals.billFineGold !== 0 || prevGold !== 0;
                const hasSilver = filledLines.some((l) => l.metal === 'Silver') || totals.billFineSilver !== 0 || prevSilver !== 0;
                const showGoldCol = hasGold || !hasSilver;
                const showSilverCol = hasSilver;
                const preMetaSpan = 7; // SNo, Desc, Gross, Less, Net, Tunch, Labour
                return (
                  <>
                  <table className="w-full border-collapse border border-black text-[10px]">
                    <thead>
                      <tr className="border-b border-black">
                        <th className="border-r border-black px-1 py-1 text-center font-bold w-6">SNo</th>
                        <th className="border-r border-black px-1.5 py-1 text-center font-bold">Description</th>
                        <th className="border-r border-black px-1 py-1 text-center font-bold">
                          Gross<br />Weight
                        </th>
                        <th className="border-r border-black px-1 py-1 text-center font-bold">
                          Less<br />Wt
                        </th>
                        <th className="border-r border-black px-1 py-1 text-center font-bold">
                          Net<br />Weight
                        </th>
                        <th className="border-r border-black px-1 py-1 text-center font-bold">Tunch</th>
                        <th className="border-r border-black px-1 py-1 text-center font-bold">Labour</th>
                        {showGoldCol && (
                          <th className="border-r border-black px-1 py-1 text-center font-bold">
                            Fine<br />Gold
                          </th>
                        )}
                        {showSilverCol && (
                          <th className="border-r border-black px-1 py-1 text-center font-bold">
                            Fine<br />Silver
                          </th>
                        )}
                        <th className="px-1 py-1 text-center font-bold">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filledLines.map((l, idx) => {
                        const isGold = l.metal === 'Gold';
                        const isSilver = l.metal === 'Silver';
                        const showWt = isGold ? opts.goldWeight : isSilver ? opts.silverWeight : true;
                        const showTunch = isGold ? opts.goldTunch : isSilver ? opts.silverTunch : false;
                        const showWast = isGold ? opts.goldWastage : isSilver ? opts.silverWastage : false;
                        const tunchDisplay =
                          showTunch && l.tunch > 0
                            ? (l.tunch + (showWast ? l.wastage : 0)).toFixed(2)
                            : '';
                        const labourTotal = round2(
                          (opts.labourAmount ? l.labourAmt : 0) +
                            (opts.hallmarkOther ? l.hallmarkAmt || 0 : 0)
                        );

                        const extraBits: string[] = [];
                        if (opts.tagNoPrint && l.tagNo) extraBits.push(`Tag:${l.tagNo}`);
                        if (opts.huidPrint && l.huid) extraBits.push(`HUID:${l.huid}`);
                        if (opts.certNoPrint && l.certNo) extraBits.push(`Cert:${l.certNo}`);
                        if (l.rate > 0 && ((isGold && opts.goldRate) || (isSilver && opts.silverRate))) {
                          extraBits.push(`Rate:₹${fmtCash(l.rate)}${isGold ? '/10g' : '/kg'}`);
                        }
                        if (l.diaCt > 0 && opts.diamondWeight) {
                          extraBits.push(
                            `Dia:${fmtCt(l.diaCt)}Ct${
                              opts.diamondRate && l.diaRate > 0 ? `@${fmtCash(l.diaRate)}` : ''
                            }${opts.diamondAmount && l.diaAmt > 0 ? `=₹${fmtCash(l.diaAmt)}` : ''}`
                          );
                        }
                        const stnRate = l.stoneRate || 0;
                        if (l.stoneWt > 0 && opts.stoneWeight) {
                          extraBits.push(
                            `Stn:${fmtCt(l.stoneWt)}${
                              opts.stoneRate && stnRate > 0 ? `@${fmtCash(stnRate)}` : ''
                            }${opts.stoneAmount && l.stoneAmt > 0 ? `=₹${fmtCash(l.stoneAmt)}` : ''}`
                          );
                        }
                        const hmAmt = l.hallmarkAmt || 0;
                        if (hmAmt > 0 && opts.hallmarkOther) {
                          extraBits.push(`HM:₹${fmtCash(hmAmt)}`);
                        }
                        if (opts.labourRate && l.labourRate > 0) {
                          extraBits.push(`Lab:${l.labourRate}/${l.labourType}`);
                        }

                        const showAmount =
                          (isGold ? opts.goldAmount : isSilver ? opts.silverAmount : true) &&
                          l.itemSaleValue > 0;

                        return (
                          <tr key={l.id}>
                            <td className="border-r border-black px-1 py-1 text-center align-top font-num">
                              {idx + 1}
                            </td>
                            <td className="border-r border-black px-1.5 py-1 align-top">
                              {opts.itemNamePrint && (
                                <div className="font-bold leading-tight">
                                  {l.tran === 'R' ? '[R] ' : ''}
                                  {l.itemName}
                                </div>
                              )}
                              {l.remarks && (
                                <div className="pl-2 text-[9px] text-slate-800 leading-tight">{l.remarks}</div>
                              )}
                              {extraBits.length > 0 && (
                                <div className="pl-2 text-[8.5px] text-slate-700 font-sans leading-tight mt-0.5">
                                  {extraBits.join(' · ')}
                                </div>
                              )}
                            </td>
                            <td className="border-r border-black px-1 py-1 text-right align-top font-num">
                              {showWt && l.grossWt > 0 ? fmtWt(l.grossWt) : ''}
                            </td>
                            <td className="border-r border-black px-1 py-1 text-right align-top font-num">
                              {showWt && l.lessWt > 0 ? fmtWt(l.lessWt) : ''}
                            </td>
                            <td className="border-r border-black px-1 py-1 text-right align-top font-num">
                              {showWt && l.netWt > 0 ? fmtWt(l.netWt) : ''}
                            </td>
                            <td className="border-r border-black px-1 py-1 text-right align-top font-num text-[9px]">
                              {tunchDisplay}
                            </td>
                            <td className="border-r border-black px-1 py-1 text-right align-top font-num">
                              {labourTotal > 0 ? fmtCash(labourTotal) : ''}
                            </td>
                            {showGoldCol && (
                              <td className="border-r border-black px-1 py-1 text-right align-top font-num font-bold">
                                {l.fineGoldWt > 0 ? fmtWt(l.fineGoldWt) : ''}
                              </td>
                            )}
                            {showSilverCol && (
                              <td className="border-r border-black px-1 py-1 text-right align-top font-num font-bold">
                                {l.fineSilverWt > 0 ? fmtWt(l.fineSilverWt) : ''}
                              </td>
                            )}
                            <td className="px-1 py-1 text-right align-top font-num font-bold">
                              {showAmount ? fmtCash(l.itemSaleValue) : ''}
                            </td>
                          </tr>
                        );
                      })}

                      {/* GST Row if GST active */}
                      {draft.gstType !== 'None' && totals.gstAmount > 0 && (
                        <tr className="border-t border-black/40">
                          <td className="border-r border-black" />
                          <td
                            className="border-r border-black px-1.5 py-0.5 text-right font-bold"
                            colSpan={preMetaSpan - 1 + (showGoldCol ? 1 : 0) + (showSilverCol ? 1 : 0)}
                          >
                            {draft.gstType === 'IGST'
                              ? `IGST @ ${draft.gstRate}%`
                              : `CGST ${round2(draft.gstRate / 2)}% + SGST ${round2(draft.gstRate / 2)}%`}
                          </td>
                          <td className="px-1 py-0.5 text-right font-num font-bold">
                            {fmtCash(totals.gstAmount)}
                          </td>
                        </tr>
                      )}

                      {/* Bill Total Row */}
                      <tr className="border-t border-b border-black font-bold">
                        <td className="border-r border-black px-1 py-1" />
                        <td className="border-r border-black px-1.5 py-1 text-right text-[11px]">Bill Total :</td>
                        <td className="border-r border-black px-1 py-1 text-right font-num">
                          {lineSums.grossWt > 0 ? fmtWt(lineSums.grossWt) : ''}
                        </td>
                        <td className="border-r border-black px-1 py-1 text-center font-num">
                          {lineSums.lessWt > 0 ? fmtWt(lineSums.lessWt) : '-'}
                        </td>
                        <td className="border-r border-black px-1 py-1 text-right font-num">
                          {lineSums.netWt > 0 ? fmtWt(lineSums.netWt) : ''}
                        </td>
                        <td className="border-r border-black px-1 py-1" />
                        <td className="border-r border-black px-1 py-1 text-right font-num">
                          {lineSums.labour > 0 ? fmtCash(lineSums.labour) : ''}
                        </td>
                        {showGoldCol && (
                          <td className="border-r border-black px-1 py-1 text-right font-num">
                            {totals.billFineGold !== 0
                              ? fmtWt(totals.billFineGold)
                              : totals.displayIssueFineGold > 0
                                ? `${fmtWt(totals.displayIssueFineGold)}*`
                                : ''}
                          </td>
                        )}
                        {showSilverCol && (
                          <td className="border-r border-black px-1 py-1 text-right font-num">
                            {totals.billFineSilver !== 0
                              ? fmtWt(totals.billFineSilver)
                              : totals.displayIssueFineSilver > 0
                                ? `${fmtWt(totals.displayIssueFineSilver)}*`
                                : ''}
                          </td>
                        )}
                        <td className="px-1 py-1 text-right font-num">
                          {totals.billCash !== 0 ? fmtCash(totals.billCash) : ''}
                        </td>
                      </tr>

                      {/* Settlements / Receipts / Item Return / Old Gold Rows */}
                      {opts.oldOrnamentPrint &&
                        draft.settlements.map((s) => (
                          <tr key={s.id} className="border-b border-black/50 text-[9.5px]">
                            <td colSpan={preMetaSpan} className="border-r border-black px-1.5 py-0.5">
                              <span className="font-bold">{s.type}:</span> {s.label}
                              {s.narration && s.narration !== s.label ? ` — ${s.narration}` : ''}
                            </td>
                            {showGoldCol && (
                              <td className="border-r border-black px-1 py-0.5 text-right font-num">
                                {s.fineGoldDelta !== 0 ? fmtWt(s.fineGoldDelta) : ''}
                              </td>
                            )}
                            {showSilverCol && (
                              <td className="border-r border-black px-1 py-0.5 text-right font-num">
                                {s.fineSilverDelta !== 0 ? fmtWt(s.fineSilverDelta) : ''}
                              </td>
                            )}
                            <td className="px-1 py-0.5 text-right font-num">
                              {s.cashDelta !== 0 ? fmtCash(s.cashDelta) : ''}
                            </td>
                          </tr>
                        ))}

                      {/* Previous Balance Row */}
                      {opts.previousBalancePrint && (
                        <tr className="border-b border-black">
                          <td colSpan={3} className="border-r border-black px-1.5 py-1 font-num text-[9.5px]">
                            {prevVoucherRef || ''}
                          </td>
                          <td colSpan={4} className="border-r border-black px-1.5 py-1">
                            Previous Balance
                          </td>
                          {showGoldCol && (
                            <td className="border-r border-black px-1 py-1 text-right font-num">
                              {prevGold !== 0 ? fmtWt(prevGold) : ''}
                            </td>
                          )}
                          {showSilverCol && (
                            <td className="border-r border-black px-1 py-1 text-right font-num">
                              {prevSilver !== 0 ? fmtWt(prevSilver) : ''}
                            </td>
                          )}
                          <td className="px-1 py-1 text-right font-num">
                            {prevCash !== 0 ? fmtCash(prevCash) : ''}
                          </td>
                        </tr>
                      )}

                      {/* Closing Balance Row */}
                      <tr className="border-b border-black font-bold">
                        <td colSpan={3} className="border-r border-black px-1.5 py-1 text-[9.5px]">
                          {draft.narration || ''}
                        </td>
                        <td colSpan={4} className="border-r border-black px-1.5 py-1">
                          Closing Balance
                        </td>
                        {showGoldCol && (
                          <td className="border-r border-black px-1 py-1 text-right font-num">
                            {totals.netBalFineGold !== 0 ? fmtWt(totals.netBalFineGold) : ''}
                          </td>
                        )}
                        {showSilverCol && (
                          <td className="border-r border-black px-1 py-1 text-right font-num">
                            {totals.netBalFineSilver !== 0 ? fmtWt(totals.netBalFineSilver) : ''}
                          </td>
                        )}
                        <td className="px-1 py-1 text-right font-num">
                          {totals.netBalCash !== 0 ? fmtCash(Math.abs(totals.netBalCash)) : ''}
                        </td>
                      </tr>

                      {/* Dr/Naam | Nil | Cr/Jama Row */}
                      <tr className="font-bold text-[9.5px]">
                        <td colSpan={3} className="border-r border-black px-1.5 py-1" />
                        <td colSpan={4} className="border-r border-black px-1.5 py-1" />
                        {showGoldCol && (
                          <td className="border-r border-black px-1 py-1 text-center">
                            {drCrLabel(totals.netBalFineGold)}
                          </td>
                        )}
                        {showSilverCol && (
                          <td className="border-r border-black px-1 py-1 text-center">
                            {drCrLabel(totals.netBalFineSilver)}
                          </td>
                        )}
                        <td className="px-1 py-1 text-center">{cashStatusLabel(totals.netBalCash)}</td>
                      </tr>
                    </tbody>
                  </table>
                  {/* Complete Ornament Calculation Breakdown Box on Printed Bill */}
                  <div className="mt-1.5 border border-black text-[9.5px] font-sans">
                    <div className="bg-slate-100 border-b border-black px-1.5 py-0.5 font-bold uppercase tracking-wide flex items-center justify-between">
                      <span>
                        {showGoldCol && showSilverCol
                          ? 'Gold & Silver Ornament Calculation Detail'
                          : showSilverCol
                            ? 'Silver Ornament Calculation Detail'
                            : 'Gold Ornament Calculation Detail'}
                      </span>
                      <span className="font-num">Round Off (₹)</span>
                    </div>
                    <div className="px-1.5 py-1 space-y-0.5">
                      {showGoldCol && (
                        <div className="flex items-center justify-between">
                          <span>
                            Gold Sale Value{' '}
                            <span className="font-num font-semibold">
                              (Fine Gold: {fmtWt(totals.ornamentGoldFine)} g)
                            </span>
                          </span>
                          <span className="font-num font-bold">
                            ₹{fmtCash(totals.ornamentGoldValue)}
                          </span>
                        </div>
                      )}
                      {showSilverCol && (
                        <div className="flex items-center justify-between">
                          <span>
                            Silver Sale Value{' '}
                            <span className="font-num font-semibold">
                              (Fine Silver: {fmtWt(totals.ornamentSilverFine)} g)
                            </span>
                          </span>
                          <span className="font-num font-bold">
                            ₹{fmtCash(totals.ornamentSilverValue)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between">
                        <span>
                          Diamond{' '}
                          <span className="font-num">({fmtCt(totals.ornamentDiaCt)} ct)</span>
                        </span>
                        <span className="font-num font-semibold">
                          ₹{fmtCash(totals.ornamentDiaValue)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>
                          Stone{' '}
                          <span className="font-num">({fmtCt(totals.ornamentStnCt)} ct)</span>
                        </span>
                        <span className="font-num font-semibold">
                          ₹{fmtCash(totals.ornamentStnValue)}
                        </span>
                      </div>
                      {totals.ornamentHallmarkValue !== 0 && (
                        <div className="flex items-center justify-between">
                          <span>Hallmarking (HM)</span>
                          <span className="font-num font-semibold">
                            ₹{fmtCash(totals.ornamentHallmarkValue)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between">
                        <span>Labour Charges</span>
                        <span className="font-num font-semibold">
                          ₹{fmtCash(totals.ornamentLabourValue)}
                        </span>
                      </div>
                      {totals.gstAmount !== 0 && (
                        <div className="flex items-center justify-between">
                          <span>
                            {draft.gstType === 'IGST'
                              ? `IGST @ ${draft.gstRate}%`
                              : `CGST ${round2(draft.gstRate / 2)}% + SGST ${round2(draft.gstRate / 2)}%`}
                          </span>
                          <span className="font-num font-semibold">₹{fmtCash(totals.gstAmount)}</span>
                        </div>
                      )}
                      {effectiveAdj !== 0 && (
                        <div className="flex items-center justify-between">
                          <span>
                            {draft.adjustmentLabel || draft.adjustmentSign} (Adjustment)
                          </span>
                          <span className="font-num font-semibold">
                            {effectiveAdj > 0 ? '+' : '−'}₹{fmtCash(Math.abs(effectiveAdj))}
                          </span>
                        </div>
                      )}
                      <div className="border-t border-black pt-0.5 mt-0.5 flex items-center justify-between font-bold text-[10px]">
                        <span>
                          Total {showSilverCol && !showGoldCol ? 'Silver' : showGoldCol && !showSilverCol ? 'Gold' : ''} Ornament Value
                        </span>
                        <span className="font-num">
                          ₹{fmtCash(totals.billCash)}
                          {showGoldCol && totals.billFineGold !== 0
                            ? ` + ${fmtWt(totals.billFineGold)}g Fine Au`
                            : ''}
                          {showSilverCol && totals.billFineSilver !== 0
                            ? ` + ${fmtWt(totals.billFineSilver)}g Fine Ag`
                            : ''}
                        </span>
                      </div>
                    </div>
                  </div>
                </>
                );
              })()}

              {/* Footer Timestamp */}
              <div className="mt-1.5 flex items-center justify-between text-[9.5px] font-num">
                <span>{slipTimestamp}</span>
                {isTaxInvoice && <span className="font-serif font-bold">For {company.companyName}</span>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
