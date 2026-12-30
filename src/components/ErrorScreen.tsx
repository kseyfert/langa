'use client';

import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { errorReport } from './errorLog';
import './ErrorScreen.css';

// Экран упавшей страницы (app/error.tsx и app/global-error.tsx): что случилось и журнал браузера, чтобы его
// можно было скопировать. Сервер клиентских ошибок не видит.
export function ErrorScreen({ error }: { error: unknown }) {
    const [report, setReport] = useState('');
    const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
    const area = useRef<HTMLTextAreaElement>(null);

    // Журнал собирается после отрисовки: в нём уже есть сообщение React о самой ошибке.
    useEffect(() => {
        const id = setTimeout(() => setReport(errorReport(error)), 0);
        return () => clearTimeout(id);
    }, [error]);

    useEffect(() => {
        if (!copied) return;
        const id = setTimeout(() => setCopied(null), 1000);
        return () => clearTimeout(id);
    }, [copied]);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(report);
            setCopied('ok');
        } catch {
            // Буфер недоступен — выделить текст, чтобы скопировать руками.
            area.current?.select();
            setCopied('fail');
        }
    };

    const message = error instanceof Error ? error.message : String(error);

    return (
        <div className="stack crash">
            <div>
                <h1>Страница не загрузилась</h1>
                <p className="muted hint">
                    Ошибка в браузере. Перезагрузи страницу — после выката старая вкладка часто падает так. Повторяется —
                    скопируй журнал.
                </p>
            </div>
            <p className="error mono crash__message">{message}</p>
            <section className="crash__panel">
                <div className="row crash__head">
                    <span className="crash__name">Журнал браузера</span>
                    <span className="muted mono hint">{report ? `строк · ${report.split('\n').length}` : ''}</span>
                    <button
                        type="button"
                        className="icon-btn crash__copy"
                        onClick={copy}
                        disabled={!report}
                        title="Скопировать журнал"
                        aria-label="Скопировать журнал"
                    >
                        <Icon name={copied === 'ok' ? 'ok' : copied === 'fail' ? 'cancel' : 'copy'} />
                    </button>
                </div>
                <textarea ref={area} className="mono crash__log" value={report} readOnly spellCheck={false} />
            </section>
            <div className="row crash__actions">
                <button type="button" className="btn btn--quiet" onClick={() => history.back()}>Назад</button>
                <button type="button" className="btn btn--primary" onClick={() => location.reload()}>
                    Перезагрузить
                </button>
            </div>
        </div>
    );
}
