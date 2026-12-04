/** "14:51" today, else "3 dec 14:51": when a source last fetched or tested. */
export function sourceTime(
	at: number,
	locale: string,
	now: number = Date.now(),
): string {
	const date = new Date(at);
	const time = date.toLocaleTimeString(locale, {
		hour: "2-digit",
		minute: "2-digit",
	});
	if (date.toDateString() === new Date(now).toDateString()) return time;
	return `${date.toLocaleDateString(locale, { day: "numeric", month: "short" })} ${time}`;
}
