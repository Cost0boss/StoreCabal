import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Check, ChevronDown, Copy, ExternalLink, Link2, Loader2, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../services/api.js';
import { Button, Card, Confirm, Empty, ErrorBox, Field, Spinner, useAsync, useToast } from '../components/ui.jsx';
import { BULLETS, DEFAULT_OPTS, buildPriceText, buildSectionText, copyText, newId, sampleSections } from '../utils/priceText.js';

const MAX_SECTIONS = 30;
const MAX_ITEMS = 100;

/** Server data -> editor state (guarantees ids + full opts). */
function normalizeBoard(data) {
  const sections = (data?.sections || []).map((s) => ({
    id: s.id || newId('s'),
    title: s.title || '',
    items: (s.items || []).map((it) => ({ id: it.id || newId('i'), name: it.name || '', price: it.price ?? null }))
  }));
  return { sections, opts: { ...DEFAULT_OPTS, ...(data?.opts || {}) } };
}

const focusSoon = (selector) => setTimeout(() => document.querySelector(selector)?.focus(), 40);

const segBtn = (on) =>
  `px-3 py-1.5 rounded-lg text-sm border transition active:scale-95 ${on ? 'bg-arcane-600/20 border-arcane-500/40 text-arcane-400' : 'bg-ink-800 border-ink-600 text-slate-300 hover:border-bone/30'}`;

/** Digits only while typing (no caret jumps); shows 14,000 when not focused. */
function PriceInput({ value, onChange, ...rest }) {
  const [focused, setFocused] = useState(false);
  const shown = value ? (focused ? String(value) : Number(value).toLocaleString('en-US')) : '';
  return (
    <input
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      placeholder="ราคา"
      value={shown}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 12);
        onChange(digits ? Number(digits) : null);
      }}
      {...rest}
    />
  );
}

function SaveChip({ status, onRetry }) {
  if (status === 'saving') return <span className="inline-flex items-center gap-1.5 text-xs text-slate-400"><Loader2 size={13} className="animate-spin" />กำลังบันทึก…</span>;
  if (status === 'saved') return <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400 animate-fade-in"><Check size={13} />บันทึกแล้ว</span>;
  if (status === 'error') {
    return (
      <button type="button" onClick={onRetry} className="inline-flex items-center gap-1.5 text-xs text-rose-300 underline underline-offset-2">
        <AlertTriangle size={13} />บันทึกไม่สำเร็จ แตะเพื่อลองใหม่
      </button>
    );
  }
  return null;
}

function Editor({ initial, shareCode }) {
  const toast = useToast();
  const [board, setBoard] = useState(() => normalizeBoard(initial));
  const [status, setStatus] = useState('idle'); // idle | saving | saved | error
  const [copied, setCopied] = useState(''); // 'all' | section id (checkmark for 2s)
  const [confirmDel, setConfirmDel] = useState(null); // section being deleted

  const boardRef = useRef(board);
  const dirty = useRef(false);
  const timer = useRef(null);
  const saving = useRef(null);
  const copiedTimer = useRef(null);

  /** Save now (waits for an in-flight save first). Resolves true when nothing is left unsaved. */
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    while (saving.current) await saving.current; // eslint-disable-line no-await-in-loop
    if (!dirty.current) return true;
    dirty.current = false;
    setStatus('saving');
    const run = api.priceBoardSave(boardRef.current).then(
      () => true,
      (e) => { dirty.current = true; toast(e.message || 'บันทึกไม่สำเร็จ', 'err'); return false; }
    );
    saving.current = run;
    const ok = await run;
    saving.current = null;
    setStatus(ok ? (dirty.current ? 'saving' : 'saved') : 'error');
    return ok;
  }, [toast]);

  const touch = useCallback(() => {
    dirty.current = true;
    setStatus('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 800);
  }, [flush]);

  const commit = useCallback((fn) => {
    const next = fn(boardRef.current);
    boardRef.current = next;
    setBoard(next);
    touch();
  }, [touch]);

  // Save when the user leaves the tab or switches app (e.g. to LINE to paste).
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    const onPageHide = () => { flush(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      clearTimeout(timer.current);
      clearTimeout(copiedTimer.current);
      if (dirty.current) api.priceBoardSave(boardRef.current).catch(() => {});
    };
  }, [flush]);

  const { sections, opts } = board;
  const text = useMemo(() => buildPriceText(sections, opts), [sections, opts]);

  /* ---- edits ---- */
  const setOpt = (k, v) => commit((b) => ({ ...b, opts: { ...b.opts, [k]: v } }));
  const mapSection = (sid, fn) => commit((b) => ({ ...b, sections: b.sections.map((s) => (s.id === sid ? fn(s) : s)) }));
  const patchItem = (sid, iid, patch) => mapSection(sid, (s) => ({ ...s, items: s.items.map((it) => (it.id === iid ? { ...it, ...patch } : it)) }));

  const addSection = (title = '') => {
    if (sections.length >= MAX_SECTIONS) return toast(`เพิ่มได้สูงสุด ${MAX_SECTIONS} หมวด`, 'err');
    const sid = newId('s');
    commit((b) => ({ ...b, sections: [...b.sections, { id: sid, title, items: [{ id: newId('i'), name: '', price: null }] }] }));
    return focusSoon(`[data-title="${sid}"]`);
  };
  const addItem = (sid) => {
    const sec = sections.find((s) => s.id === sid);
    if (sec && sec.items.length >= MAX_ITEMS) return toast(`หมวดหนึ่งเพิ่มได้สูงสุด ${MAX_ITEMS} รายการ`, 'err');
    const iid = newId('i');
    mapSection(sid, (s) => ({ ...s, items: [...s.items, { id: iid, name: '', price: null }] }));
    return focusSoon(`[data-name="${iid}"]`);
  };
  const removeItem = (sid, iid) => mapSection(sid, (s) => ({ ...s, items: s.items.filter((it) => it.id !== iid) }));
  const moveSection = (sid, dir) => commit((b) => {
    const i = b.sections.findIndex((s) => s.id === sid);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= b.sections.length) return b;
    const next = [...b.sections];
    [next[i], next[j]] = [next[j], next[i]];
    return { ...b, sections: next };
  });
  const removeSection = (sid) => commit((b) => ({ ...b, sections: b.sections.filter((s) => s.id !== sid) }));
  const loadSample = () => commit((b) => ({ ...b, sections: [...b.sections, ...sampleSections()] }));

  /* ---- copy ---- */
  const doCopy = async (key, value, okMsg) => {
    if (!value) { toast('ยังไม่มีรายการที่กรอกทั้งชื่อและราคา', 'err'); return; }
    const ok = await copyText(value); // must start inside the click handler (clipboard needs a user gesture)
    if (!ok) { toast('คัดลอกไม่สำเร็จ ลองกดค้างที่ข้อความด้านล่างแล้วเลือกคัดลอกเอง', 'err'); return; }
    toast(okMsg);
    setCopied(key);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(''), 2000);
    flush();
  };
  const copyAll = () => doCopy('all', text, 'คัดลอกแล้ว วางในไลน์ได้เลย');
  const copySection = (s) => doCopy(s.id, buildSectionText(s, opts), `คัดลอกหมวด "${s.title || 'ไม่มีชื่อ'}" แล้ว`);

  const CopyLabel = ({ k, idle }) => (copied === k ? <><Check size={16} />คัดลอกแล้ว</> : <><Copy size={16} />{idle}</>);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <h1 className="text-lg font-bold text-slate-100">ราคาตั้งตลาด</h1>
          <p className="text-xs text-slate-500">ตั้งหมวดและราคา แล้วกดคัดลอกไปวางในไลน์กลุ่ม · บันทึกอัตโนมัติ</p>
        </div>
        <div className="flex items-center gap-3">
          <SaveChip status={status} onRetry={flush} />
          <Button variant="gold" onClick={copyAll}><CopyLabel k="all" idle="คัดลอกทั้งหมด" /></Button>
        </div>
      </div>

      <div className="grid lg:grid-cols-[1fr_340px] gap-4 items-start">
        {/* ---------- editor ---------- */}
        <div className="space-y-4 min-w-0">
          {sections.length === 0 && (
            <Card>
              <Empty>ยังไม่มีหมวดราคา เริ่มจากตัวอย่าง หรือสร้างหมวดเอง</Empty>
              <div className="flex flex-col sm:flex-row gap-2 justify-center">
                <Button variant="gold" onClick={loadSample}><Sparkles size={16} />เริ่มจากตัวอย่าง</Button>
                <Button variant="secondary" onClick={() => addSection()}><Plus size={16} />สร้างหมวดเอง</Button>
              </div>
            </Card>
          )}

          {sections.map((s, si) => (
            <Card key={s.id} delay={Math.min(si, 6)}>
              <div className="space-y-3">
                <input
                  data-title={s.id}
                  value={s.title}
                  maxLength={80}
                  placeholder="ชื่อหมวด เช่น ราคาสกอ Medium"
                  onChange={(e) => mapSection(s.id, (x) => ({ ...x, title: e.target.value }))}
                  className="!font-semibold !text-base sm:!text-sm"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" onClick={() => copySection(s)} className="!px-3 !py-1.5"><CopyLabel k={s.id} idle="คัดลอกหมวดนี้" /></Button>
                  <span className="flex-1" />
                  <Button variant="ghost" aria-label="เลื่อนหมวดขึ้น" disabled={si === 0} onClick={() => moveSection(s.id, -1)} className="!px-2.5 !py-1.5"><ArrowUp size={16} /></Button>
                  <Button variant="ghost" aria-label="เลื่อนหมวดลง" disabled={si === sections.length - 1} onClick={() => moveSection(s.id, 1)} className="!px-2.5 !py-1.5"><ArrowDown size={16} /></Button>
                  <Button variant="danger" aria-label="ลบหมวด" onClick={() => setConfirmDel(s)} className="!px-2.5 !py-1.5"><Trash2 size={16} /></Button>
                </div>

                <div className="space-y-2">
                  {s.items.map((it) => (
                    <div key={it.id} className="grid grid-cols-[minmax(0,1fr)_7rem_2.5rem] sm:grid-cols-[minmax(0,1fr)_9rem_2.5rem] gap-2 items-center">
                      <input
                        data-name={it.id}
                        value={it.name}
                        maxLength={80}
                        placeholder="ชื่อไอเทม เช่น Cri Rate"
                        enterKeyHint="next"
                        onChange={(e) => patchItem(s.id, it.id, { name: e.target.value })}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); document.querySelector(`[data-price="${it.id}"]`)?.focus(); } }}
                        className="!text-base sm:!text-sm"
                      />
                      <PriceInput
                        data-price={it.id}
                        value={it.price}
                        enterKeyHint="next"
                        onChange={(price) => patchItem(s.id, it.id, { price })}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(s.id); } }}
                        className="!text-base sm:!text-sm tabular-nums !text-right"
                      />
                      <button type="button" aria-label="ลบรายการ" onClick={() => removeItem(s.id, it.id)}
                        className="h-10 w-10 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 transition active:scale-90">
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                  {s.items.length === 0 && <p className="text-xs text-slate-500 py-1">ยังไม่มีรายการในหมวดนี้</p>}
                </div>

                <Button variant="ghost" onClick={() => addItem(s.id)} className="w-full !py-2"><Plus size={16} />เพิ่มรายการ</Button>
              </div>
            </Card>
          ))}

          {sections.length > 0 && (
            <Button variant="secondary" onClick={() => addSection()} className="w-full"><Plus size={16} />เพิ่มหมวด</Button>
          )}

          <details className="card group">
            <summary className="flex items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-slate-100 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
              รูปแบบข้อความ
              <ChevronDown size={16} className="text-slate-500 transition-transform duration-200 group-open:rotate-180" />
            </summary>
            <div className="px-4 pb-4 space-y-4 border-t border-ink-700 pt-4">
              <Field label="คั่นหลักพัน">
                <div className="flex gap-2">
                  <button type="button" className={segBtn(opts.comma)} onClick={() => setOpt('comma', true)}>14,000</button>
                  <button type="button" className={segBtn(!opts.comma)} onClick={() => setOpt('comma', false)}>14000</button>
                </div>
              </Field>
              <Field label="สัญลักษณ์หน้ารายการ">
                <div className="flex flex-wrap gap-2">
                  {BULLETS.map((b) => (
                    <button key={b.label} type="button" className={segBtn(opts.bullet === b.value)} onClick={() => setOpt('bullet', b.value)}>{b.label}</button>
                  ))}
                </div>
              </Field>
              <Field label="ข้อความบนสุด (ไม่บังคับ)">
                <input value={opts.header} maxLength={300} placeholder="เช่น อัปเดตราคา 1 ธ.ค." onChange={(e) => setOpt('header', e.target.value)} className="!text-base sm:!text-sm" />
              </Field>
              <Field label="ข้อความท้ายสุด (ไม่บังคับ)">
                <input value={opts.footer} maxLength={300} placeholder="เช่น สนใจทักไลน์ได้เลย" onChange={(e) => setOpt('footer', e.target.value)} className="!text-base sm:!text-sm" />
              </Field>
            </div>
          </details>

          <ShareCard initialCode={shareCode} />
        </div>

        {/* ---------- preview ---------- */}
        <Card title="ตัวอย่างข้อความที่จะคัดลอก" className="lg:sticky lg:top-6">
          {text ? (
            <pre className="whitespace-pre-wrap break-words rounded-lg bg-ink-900/70 border border-bone/10 p-3 text-sm leading-relaxed text-slate-200 font-sans max-h-96 overflow-auto select-text">{text}</pre>
          ) : (
            <p className="text-sm text-slate-500 py-4 text-center">กรอกชื่อไอเทมและราคา ข้อความจะแสดงตรงนี้</p>
          )}
          <Button variant="gold" onClick={copyAll} className="w-full mt-3"><CopyLabel k="all" idle="คัดลอกทั้งหมด" /></Button>
        </Card>
      </div>

      <Confirm
        open={!!confirmDel}
        danger
        title="ลบหมวดนี้?"
        body={confirmDel ? `ลบ "${confirmDel.title || 'หมวดที่ไม่มีชื่อ'}" พร้อม ${confirmDel.items.length} รายการ` : ''}
        confirmLabel="ลบหมวด"
        onCancel={() => setConfirmDel(null)}
        onConfirm={() => { removeSection(confirmDel.id); setConfirmDel(null); }}
      />
    </div>
  );
}

/** Opt-in public link (#/price/<code>). Anyone with the link sees prices only — never the owner's name or account. */
function ShareCard({ initialCode }) {
  const toast = useToast();
  const [code, setCode] = useState(initialCode || '');
  const [busy, setBusy] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const url = code ? `${window.location.origin}${window.location.pathname}#/price/${code}` : '';

  const change = async (enabled, regenerate = false) => {
    setBusy(true);
    try {
      const r = await api.priceShareSet(enabled, regenerate);
      setCode(r.code);
      toast(enabled ? (regenerate ? 'สร้างลิงก์ใหม่แล้ว ลิงก์เก่าใช้ไม่ได้อีก' : 'เปิดลิงก์แสดงราคาแล้ว') : 'ปิดลิงก์แล้ว');
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const copyLink = async () => {
    const ok = await copyText(url);
    if (!ok) { toast('คัดลอกไม่สำเร็จ ลองกดค้างที่ลิงก์แล้วเลือกคัดลอกเอง', 'err'); return; }
    toast('คัดลอกลิงก์แล้ว');
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <Card title="ลิงก์หน้าแสดงราคา">
      <p className="text-xs text-slate-500 mb-3">
        เปิดลิงก์เพื่อให้คนอื่นดูราคาล่าสุดได้โดยไม่ต้องล็อกอิน เห็นเฉพาะหมวดและราคา ไม่เห็นชื่อร้านหรือบัญชีของคุณ
      </p>
      {code ? (
        <div className="space-y-3">
          <input readOnly value={url} onFocus={(e) => e.target.select()} className="!text-base sm:!text-sm" aria-label="ลิงก์หน้าแสดงราคา" />
          <div className="flex flex-wrap gap-2">
            <Button variant="gold" onClick={copyLink} className="!py-1.5">{copiedLink ? <><Check size={16} />คัดลอกแล้ว</> : <><Copy size={16} />คัดลอกลิงก์</>}</Button>
            <a href={url} target="_blank" rel="noreferrer"
              className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-1.5 text-sm font-medium bg-ink-800 hover:bg-ink-700 text-slate-200 border border-bone/15 hover:border-bone/30 transition-all duration-200 active:scale-[.97]">
              <ExternalLink size={16} />เปิดดู
            </a>
            <span className="flex-1" />
            <Button variant="ghost" loading={busy} onClick={() => setConfirmRegen(true)} className="!py-1.5"><RefreshCw size={16} />สร้างลิงก์ใหม่</Button>
            <Button variant="danger" loading={busy} onClick={() => change(false)} className="!py-1.5">ปิดลิงก์</Button>
          </div>
          <p className="text-[11px] text-slate-500">หน้านี้แสดงข้อมูลที่บันทึกแล้วล่าสุด ไอเทมที่ไม่มีชื่อหรือไม่มีราคาจะไม่แสดง</p>
        </div>
      ) : (
        <Button variant="secondary" loading={busy} onClick={() => change(true)} className="w-full sm:w-auto"><Link2 size={16} />เปิดลิงก์แสดงราคา</Button>
      )}
      <Confirm
        open={confirmRegen}
        title="สร้างลิงก์ใหม่?"
        body="ลิงก์เดิมที่เคยส่งไปแล้วจะใช้ไม่ได้อีก"
        confirmLabel="สร้างลิงก์ใหม่"
        onCancel={() => setConfirmRegen(false)}
        onConfirm={() => { setConfirmRegen(false); change(true, true); }}
      />
    </Card>
  );
}

export default function PriceBoard() {
  const { data, error, loading, reload } = useAsync(async () => {
    const [board, share] = await Promise.all([api.priceBoardGet(), api.priceShareGet()]);
    return { board, shareCode: share.code };
  }, []);
  if (loading) return <Spinner variant="pricelist" />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  return <Editor initial={data.board} shareCode={data.shareCode} />;
}
