import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Dictionary } from '@/components/dictionary/Dictionary';
import { recentEntries } from '@/server/dictionary';
import { Nav } from '@/components/Nav';
import { Translator } from '@/components/translator/Translator';
import { SelectionTab } from '@/components/widget/SelectionTab';
import { WidgetTop } from '@/components/widget/WidgetTop';
import { User } from '@/components/User';
import { ClientLog } from '@/components/ClientLog';
import { VoiceProvider } from '@/components/exercises/voice';
import { hasSpeechKey } from '@/server/speech/elevenlabs';
import '@/styles/base.css';
import '@/styles/App.css';

export const metadata: Metadata = { title: 'langa' };
// Последние записи словарика читаются при каждом запросе: страницы и так динамические.
export const dynamic = 'force-dynamic';

// Пользователь один и без входа — имя зашито, пока не появятся аккаунты.
const USER_NAME = 'Kesha';

export default async function RootLayout({ children }: { children: ReactNode }) {
    // Сразу в разметке, а не запросом после загрузки: при открытии страницы окно не растёт. База
    // недоступна — словарик без последних записей, страница открывается.
    const recent = await recentEntries(10).catch((e) => (console.error(e), []));
    return (
        <html lang="ru">
            <body>
                {/* Первым: журнал для экрана ошибки должен видеть и ошибки соседних виджетов. */}
                <ClientLog />
                <div className="app">
                    <header className="topbar">
                        <div className="topbar__start">
                            {/* Знак — тот же app/icon.svg, что у вкладки (Next отдаёт его по адресу /icon.svg):
                                копия разошлась бы с ним при правке. <img>, а не next/image: svg не оптимизируется. */}
                            <Link href="/" className="topbar__logo">
                                <img src="/icon.svg" alt="langa" width={24} height={24} />
                            </Link>
                            <Nav />
                        </div>
                        <User name={USER_NAME} />
                    </header>
                    {/* Есть ли ключ распознавания — только да или нет: сам ключ в клиент не уходит. */}
                    <main><VoiceProvider available={hasSpeechKey()}>{children}</VoiceProvider></main>
                </div>
                {/* В layout, а не на странице: состояние словарика и переводчика живёт между переходами. */}
                <Dictionary recent={recent} />
                <Translator />
                <SelectionTab />
                <WidgetTop />
            </body>
        </html>
    );
}
