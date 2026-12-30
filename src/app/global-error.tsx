'use client';

import { ClientLog } from '@/components/ClientLog';
import { ErrorScreen } from '@/components/ErrorScreen';
import '@/styles/base.css';
import '@/styles/App.css';

// Ошибка в самом корневом layout: он не отрисовался, поэтому документ и стили — свои.
export default function GlobalError({ error }: { error: unknown }) {
    return (
        <html lang="ru">
            <body>
                <title>langa</title>
                <ClientLog />
                <div className="app">
                    <ErrorScreen error={error} />
                </div>
            </body>
        </html>
    );
}
