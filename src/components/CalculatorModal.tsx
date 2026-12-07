import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Delete, X } from 'lucide-react';

export const CalculatorModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [display, setDisplay] = useState('0');
  const [prevVal, setPrevVal] = useState<number | null>(null);
  const [op, setOp] = useState<string | null>(null);
  const [resetNext, setResetNext] = useState(false);
  const [memory, setMemory] = useState<number>(0);
  const [history, setHistory] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  const compute = (a: number, b: number, operator: string): number => {
    switch (operator) {
      case '+':
        return a + b;
      case '-':
        return a - b;
      case '×':
        return a * b;
      case '÷':
        return b === 0 ? 0 : a / b;
      default:
        return b;
    }
  };

  const formatNum = (n: number): string => {
    if (!Number.isFinite(n)) return '0';
    return String(Math.round((n + Number.EPSILON) * 1000000) / 1000000);
  };

  const inputDigit = useCallback(
    (d: string) => {
      if (resetNext) {
        setDisplay(d === '.' ? '0.' : d);
        setResetNext(false);
        return;
      }
      if (d === '.' && display.includes('.')) return;
      setDisplay(display === '0' && d !== '.' ? d : display + d);
    },
    [display, resetNext]
  );

  const chooseOp = useCallback(
    (nextOp: string) => {
      const current = Number(display) || 0;
      if (prevVal !== null && op && !resetNext) {
        const res = compute(prevVal, current, op);
        const formatted = formatNum(res);
        setHistory((h) => [`${prevVal} ${op} ${current} = ${formatted}`, ...h].slice(0, 15));
        setDisplay(formatted);
        setPrevVal(res);
      } else {
        setPrevVal(current);
      }
      setOp(nextOp);
      setResetNext(true);
    },
    [display, prevVal, op, resetNext]
  );

  const evaluate = useCallback(() => {
    if (prevVal === null || !op) return;
    const current = Number(display) || 0;
    const res = compute(prevVal, current, op);
    const formatted = formatNum(res);
    setHistory((h) => [`${prevVal} ${op} ${current} = ${formatted}`, ...h].slice(0, 15));
    setDisplay(formatted);
    setPrevVal(null);
    setOp(null);
    setResetNext(true);
  }, [display, prevVal, op]);

  const clearAll = () => {
    setDisplay('0');
    setPrevVal(null);
    setOp(null);
    setResetNext(false);
  };

  const backspace = useCallback(() => {
    if (resetNext) return;
    setDisplay((d) => (d.length <= 1 ? '0' : d.slice(0, -1)));
  }, [resetNext]);

  const applyPercent = () => {
    const cur = Number(display) || 0;
    const res = prevVal !== null ? (prevVal * cur) / 100 : cur / 100;
    setDisplay(formatNum(res));
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        inputDigit(e.key);
      } else if (e.key === '.') {
        e.preventDefault();
        inputDigit('.');
      } else if (e.key === '+') {
        e.preventDefault();
        chooseOp('+');
      } else if (e.key === '-') {
        e.preventDefault();
        chooseOp('-');
      } else if (e.key === '*') {
        e.preventDefault();
        chooseOp('×');
      } else if (e.key === '/') {
        e.preventDefault();
        chooseOp('÷');
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        evaluate();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        backspace();
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inputDigit, chooseOp, evaluate, backspace, onClose]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(display);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4 no-print">
      <div className="bg-[#f3f3f3] border-2 border-[#25508c] shadow-2xl w-full max-w-xl overflow-hidden">
        {/* Title bar */}
        <div className="bg-[#25508c] text-white px-3 py-1.5 flex items-center justify-between text-xs font-bold">
          <span>Calculator — Standard</span>
          <button type="button" onClick={onClose} className="hover:text-amber-200 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-12">
          {/* Keypad Area */}
          <div className="col-span-8 p-3 space-y-2 border-r border-slate-300">
            <div className="bg-white border border-slate-300 px-3 py-2 text-right">
              <div className="text-[11px] font-num text-slate-400 h-4">
                {prevVal !== null && op ? `${prevVal} ${op}` : ''}
              </div>
              <div className="text-2xl font-num font-bold text-slate-900 truncate">{display}</div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-700 font-semibold">
              <div className="flex gap-1">
                <button type="button" onClick={() => setMemory(0)} className="px-2 py-1 hover:bg-slate-200 cursor-pointer">MC</button>
                <button type="button" onClick={() => setDisplay(formatNum(memory))} className="px-2 py-1 hover:bg-slate-200 cursor-pointer">MR</button>
                <button type="button" onClick={() => setMemory((m) => m + (Number(display) || 0))} className="px-2 py-1 hover:bg-slate-200 cursor-pointer">M+</button>
                <button type="button" onClick={() => setMemory((m) => m - (Number(display) || 0))} className="px-2 py-1 hover:bg-slate-200 cursor-pointer">M-</button>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1.5 text-sm font-semibold">
              <CalcBtn label="%" onClick={applyPercent} muted />
              <CalcBtn label="CE" onClick={() => setDisplay('0')} muted />
              <CalcBtn label="C" onClick={clearAll} muted />
              <CalcBtn label={<Delete className="w-4 h-4 mx-auto" />} onClick={backspace} muted />

              <CalcBtn label="7" onClick={() => inputDigit('7')} />
              <CalcBtn label="8" onClick={() => inputDigit('8')} />
              <CalcBtn label="9" onClick={() => inputDigit('9')} />
              <CalcBtn label="÷" onClick={() => chooseOp('÷')} muted />

              <CalcBtn label="4" onClick={() => inputDigit('4')} />
              <CalcBtn label="5" onClick={() => inputDigit('5')} />
              <CalcBtn label="6" onClick={() => inputDigit('6')} />
              <CalcBtn label="×" onClick={() => chooseOp('×')} muted />

              <CalcBtn label="1" onClick={() => inputDigit('1')} />
              <CalcBtn label="2" onClick={() => inputDigit('2')} />
              <CalcBtn label="3" onClick={() => inputDigit('3')} />
              <CalcBtn label="-" onClick={() => chooseOp('-')} muted />

              <CalcBtn
                label="+/-"
                onClick={() => setDisplay((d) => (d.startsWith('-') ? d.slice(1) : d === '0' ? '0' : `-${d}`))}
              />
              <CalcBtn label="0" onClick={() => inputDigit('0')} />
              <CalcBtn label="." onClick={() => inputDigit('.')} />
              <CalcBtn label="+" onClick={() => chooseOp('+')} muted />

              <button
                type="button"
                onClick={evaluate}
                className="col-span-4 py-2 bg-[#0067c0] hover:bg-[#005a9e] text-white font-bold text-base cursor-pointer"
              >
                =
              </button>
            </div>
          </div>

          {/* History Panel */}
          <div className="col-span-4 p-3 flex flex-col bg-[#f8f9fa]">
            <div className="flex items-center justify-between border-b border-slate-300 pb-1 mb-2 text-xs font-bold text-slate-700">
              <span>History</span>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="text-[10px] text-slate-500 hover:text-red-600 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="flex-1 overflow-auto space-y-1.5 text-right font-num text-xs">
              {history.length === 0 ? (
                <div className="text-left text-slate-400 font-sans text-[11px]">
                  There&apos;s no history yet.
                </div>
              ) : (
                history.map((item, idx) => (
                  <div key={idx} className="border-b border-slate-200 pb-1 text-slate-700">
                    {item}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

function CalcBtn({
  label,
  onClick,
  muted = false,
}: {
  label: React.ReactNode;
  onClick: () => void;
  muted?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`py-2.5 border border-slate-300 font-num cursor-pointer transition-colors ${
        muted ? 'bg-[#f9f9f9] hover:bg-slate-200 text-slate-800' : 'bg-white hover:bg-slate-100 text-slate-900'
      }`}
    >
      {label}
    </button>
  );
}
