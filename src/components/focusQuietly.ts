/**
 * Фокус без прокрутки к элементу — для того, что ставит фокус само: плеер сессии и задания при
 * появлении. Если фокус сейчас в словарике, его не забирает: иначе пришедший результат или новое
 * задание увело бы фокус из поля, и следующий Enter из словарика нажал бы «Дальше».
 */
export function focusQuietly(el: HTMLElement | null) {
    if (document.activeElement?.closest('.dict-root')) return;
    el?.focus({ preventScroll: true });
}
