'use client';

import { installClientLog } from './errorLog';

// Журнал ставится при загрузке модуля, а не в эффекте: так он видит и ошибки первой отрисовки.
installClientLog();

export function ClientLog() {
    return null;
}
