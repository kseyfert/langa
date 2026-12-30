'use client';

import { ErrorScreen } from '@/components/ErrorScreen';

// Ошибка страницы: шапка и виджеты layout остаются, на месте страницы — экран с журналом.
export default function Error({ error }: { error: unknown }) {
    return <ErrorScreen error={error} />;
}
