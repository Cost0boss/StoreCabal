import { useState } from 'react';
import { ArrowLeft, Check, Copy } from 'lucide-react';
import { api } from '../services/api.js';
import { Button, Card, Empty, ErrorBox, Spinner, useAsync, useToast } from '../components/ui.jsx';
import { DEFAULT_OPTS, buildPriceText, buildSectionText, copyText, fmtMoney } from '../utils/priceText.js';

/** Public price list (#/price/<code>) — no login, shows prices only (never the owner's name/username). */
export default function PricePublic({ code, onBack }) {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => api.pricePublic(code), [code]);
  const [copied, setCopied] = useState('');

  const doCopy = async (key, text) => {
    if (!text) return;
    const ok = await copyText(text);
    if (!ok) { toast('คัดลอกไม่สำเร็จ ลองกดค้างที่ข้อความแล้วเลือกคัดลอกเอง', 'err'); return; }
    toast('คัดลอกแล้ว');
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? '' : c)), 2000);
  };

  const opts = { ...DEFAULT_OPTS, ...(data?.opts || {}) };
  const updated = data?.updated_at ? new Date(data.updated_at) : null;

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-bone/10 bg-ink-900/90 backdrop-blur sticky top-0 z-30">
        <img src="./game/logo.webp" alt="CABAL Revolution" className="h-7 w-auto object-contain" />
        {onBack && (
          <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition">
            <ArrowLeft size={14} />กลับพอร์ทัล
          </button>
        )}
      </header>

      <main className="max-w-2xl mx-auto w-full p-4 pb-10 space-y-4">
        {loading && <Spinner variant="pricelist" />}
        {!loading && error && <ErrorBox error={error} onRetry={reload} />}
        {!loading && !error && data && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 animate-fade-up">
              <div>
                <h1 className="text-lg font-bold text-slate-100">ราคาตั้งตลาด</h1>
                {updated && !Number.isNaN(updated.getTime()) && (
                  <p className="text-xs text-slate-500">อัปเดตล่าสุด {updated.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                )}
              </div>
              {data.sections.length > 0 && (
                <Button variant="gold" onClick={() => doCopy('all', buildPriceText(data.sections, opts))}>
                  {copied === 'all' ? <><Check size={16} />คัดลอกแล้ว</> : <><Copy size={16} />คัดลอกทั้งหมด</>}
                </Button>
              )}
            </div>

            {opts.header && <p className="text-sm text-slate-300 whitespace-pre-wrap animate-fade-up">{opts.header}</p>}

            {data.sections.length === 0 && <Card><Empty>ยังไม่มีรายการราคา</Empty></Card>}

            {data.sections.map((s, i) => (
              <Card
                key={s.id || i}
                delay={Math.min(i, 6)}
                title={s.title || 'รายการ'}
                action={
                  <button type="button" onClick={() => doCopy(s.id || String(i), buildSectionText(s, opts))}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-gold-400 transition active:scale-95">
                    {copied === (s.id || String(i)) ? <><Check size={13} />คัดลอกแล้ว</> : <><Copy size={13} />คัดลอก</>}
                  </button>
                }
              >
                <ul className="divide-y divide-ink-700">
                  {s.items.map((it) => (
                    <li key={it.id || it.name} className="flex items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0">
                      <span className="text-sm text-slate-200 min-w-0 break-words">{it.name}</span>
                      <span className="text-sm font-semibold text-gold-400 tabular-nums shrink-0">{fmtMoney(it.price, opts.comma)}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}

            {opts.footer && <p className="text-sm text-slate-400 whitespace-pre-wrap animate-fade-up">{opts.footer}</p>}
          </>
        )}
      </main>
    </div>
  );
}
