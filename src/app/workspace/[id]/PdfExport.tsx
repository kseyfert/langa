'use client';

import { useEffect, useRef, useState } from 'react';
import { articleOutline } from '@/app/actions';
import { settleAnswers } from '@/components/ArticleAnswers';
import { Icon } from '@/components/Icon';
import type { OutlineNode } from '@/server/catalog/parts';
import './PdfExport.css';

// Экспорт статьи юнита в PDF (catalog-spec.md, «Экспорт в PDF»; вид — design.md): значок в строке заголовка,
// по клику — дерево частей статьи с галочками и «Скачать PDF». Файл собирает сервер (api/units/[id]/pdf).

/** Имя файла из Content-Disposition: filename* (по-русски), иначе filename. */
function fileName(header: string | null, fallback: string): string {
    const star = header && /filename\*=UTF-8''([^;]+)/i.exec(header);
    if (star) {
        try { return decodeURIComponent(star[1]); } catch { /* битое — запасное имя */ }
    }
    const plain = header && /filename="([^"]+)"/i.exec(header);
    return plain ? plain[1] : fallback;
}

const idsOf = (n: OutlineNode): string[] => [n.id, ...n.children.map((c) => c.id)];

/** Галочка с промежуточным состоянием: его ставит только DOM-свойство, атрибута у него нет. */
function Check({ checked, mixed, onChange, label }: { checked: boolean; mixed?: boolean; onChange: () => void; label: string }) {
    const ref = useRef<HTMLInputElement>(null);
    useEffect(() => { if (ref.current) ref.current.indeterminate = !!mixed; }, [mixed]);
    return (
        <label className="pdf__check">
            <input ref={ref} type="checkbox" checked={checked} onChange={onChange} aria-checked={mixed ? 'mixed' : checked} />
            <span>{label}</span>
        </label>
    );
}

export function PdfExport({ unitId, title }: { unitId: number; title: string }) {
    const [open, setOpen] = useState(false);
    const [parts, setParts] = useState<OutlineNode[] | null>(null);
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const box = useRef<HTMLSpanElement>(null);
    const button = useRef<HTMLButtonElement>(null);

    // Дерево — из статьи при каждом открытии: её могли поправить.
    const show = () => {
        setOpen(true);
        setParts(null);
        setError(null);
        articleOutline(unitId).then((res) => {
            if (!res.ok) return setError(res.error);
            setParts(res.parts);
            setPicked(new Set(res.selected));
        });
    };

    // Закрывается щелчком мимо и Esc (фокус — обратно на значок).
    useEffect(() => {
        if (!open) return;
        const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
        const key = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            setOpen(false);
            button.current?.focus();
        };
        document.addEventListener('mousedown', down);
        document.addEventListener('keydown', key);
        return () => {
            document.removeEventListener('mousedown', down);
            document.removeEventListener('keydown', key);
        };
    }, [open]);

    const toggle = (ids: string[]) => setPicked((now) => {
        const next = new Set(now);
        const all = ids.every((id) => now.has(id));
        for (const id of ids) {
            if (all) next.delete(id);
            else next.add(id);
        }
        return next;
    });

    const download = async () => {
        setBusy(true);
        setError(null);
        try {
            // Ответы в PDF — из базы: сначала дождаться сохранения набранного.
            if (!(await settleAnswers(unitId))) {
                setError('Не все ответы сохранились — PDF вышел бы без них. Ошибка — у поля.');
                return;
            }
            const res = await fetch(`/api/units/${unitId}/pdf`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ parts: [...picked] }),
            });
            if (!res.ok) {
                const b = await res.json().catch(() => null) as { error?: string } | null;
                setError(b?.error ?? `PDF не собрался: ошибка ${res.status}`);
                return;
            }
            const url = URL.createObjectURL(await res.blob());
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName(res.headers.get('Content-Disposition'), `${title}.pdf`);
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
            setOpen(false);
        } catch (e) {
            setError(`PDF не собрался: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
            setBusy(false);
        }
    };

    return (
        <span ref={box} className="pdf">
            <button ref={button} type="button" className="icon-btn pdf__open" title="Экспорт в PDF" aria-label="Экспорт в PDF"
                aria-expanded={open} aria-haspopup="dialog" onClick={(e) => { e.stopPropagation(); if (open) setOpen(false); else show(); }}>
                <Icon name="download" />
            </button>
            {open && (
                <span className="pdf__panel" role="dialog" aria-label="Экспорт в PDF">
                    {parts === null ? (
                        !error && <span className="pdf__wait muted">Читаю статью…</span>
                    ) : (
                        <ul className="pdf__tree">
                            {parts.map((p) => {
                                const ids = idsOf(p);
                                const on = ids.filter((id) => picked.has(id)).length;
                                return (
                                    <li key={p.id}>
                                        <Check label={p.title} checked={on === ids.length} mixed={on > 0 && on < ids.length} onChange={() => toggle(ids)} />
                                        {p.children.length > 0 && (
                                            <ul>
                                                {p.children.map((c) => (
                                                    <li key={c.id}>
                                                        <Check label={c.title} checked={picked.has(c.id)} onChange={() => toggle([c.id])} />
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                    {error && <span className="error pdf__error" role="alert">{error}</span>}
                    {parts !== null && (
                        <button type="button" className="btn btn--primary pdf__go" disabled={!picked.size || busy} aria-busy={busy} onClick={download}>
                            {busy ? <span className="spinner" aria-label="Собираю PDF…" /> : 'Скачать PDF'}
                        </button>
                    )}
                </span>
            )}
        </span>
    );
}
