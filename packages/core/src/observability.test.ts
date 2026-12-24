import { describe, expect, it } from "vitest";
import {
	isLocalReportingUrl,
	sanitizeBreadcrumb,
	sanitizeEvent,
	sanitizeFeedbackEvent,
	sanitizeText,
	sentryTracesSampleRate,
} from "./observability.ts";

describe("isLocalReportingUrl", () => {
	it.each([
		"http://localhost:3000/",
		"http://helm.localhost/",
		"http://127.0.0.1:8787/x",
		"http://[::1]:3000/",
		"http://0.0.0.0:3000/",
	])("treats %s as local", (url) => {
		expect(isLocalReportingUrl(url)).toBe(true);
	});

	it.each([
		"https://helm.appelent.nl/",
		"https://helm-stg.appelent.nl/?next=http://localhost",
		"https://localhost.example.com/",
		"not a url",
	])("treats %s as deployed", (url) => {
		expect(isLocalReportingUrl(url)).toBe(false);
	});
});

describe("sanitizeText", () => {
	it("redacts tokens, keys and email addresses", () => {
		const text = sanitizeText(
			"Bearer abc.def eyJhbGc.eyJzdWI.sig sk_live_123 ghp_abc lin_api_x eric@example.com /cb?code=1&state=2&x=3",
		);
		expect(text).toBe(
			"Bearer [Filtered] [Filtered] [Filtered] [Filtered] [Filtered] [Filtered] /cb?code=[Filtered]&state=[Filtered]&x=3",
		);
	});
});

describe("sanitizeBreadcrumb", () => {
	it("drops console and interaction breadcrumbs", () => {
		expect(sanitizeBreadcrumb({ category: "console" })).toBeNull();
		expect(sanitizeBreadcrumb({ category: "ui.click" })).toBeNull();
		expect(sanitizeBreadcrumb({ category: "touch" })).toBeNull();
	});

	it("keeps structural fields only, without query strings", () => {
		expect(
			sanitizeBreadcrumb({
				category: "fetch",
				data: {
					url: "https://x.test/a?token=1",
					body: "secret",
					method: "GET",
				},
			}),
		).toEqual({
			category: "fetch",
			message: undefined,
			data: { url: "https://x.test/a", method: "GET" },
		});
	});
});

describe("sanitizeEvent", () => {
	it("keeps the opaque user id and removes extras and locals", () => {
		const event = sanitizeEvent({
			user: { id: "user_1", email: "a@b.nl" } as { id: string },
			request: { method: "POST", url: "https://h.test/p?email=a@b.nl" },
			extra: { payload: 1 },
			exception: {
				values: [
					{
						value: "failed for a@b.nl",
						stacktrace: { frames: [{ vars: { x: 1 } }] },
					},
				],
			},
		});
		expect(event).toEqual({
			user: { id: "user_1" },
			request: { method: "POST", url: "https://h.test/p" },
			exception: {
				values: [
					{ value: "failed for [Filtered]", stacktrace: { frames: [{}] } },
				],
			},
		});
	});
});

describe("sanitizeFeedbackEvent", () => {
	it("redacts a secret in the message and drops name and email", () => {
		const event = sanitizeFeedbackEvent({
			type: "feedback",
			contexts: {
				feedback: {
					message: "My token is Bearer abc123, mail me at eric@example.com",
					url: "https://helm.appelent.nl/item/1?code=x",
					name: "Eric",
					contact_email: "eric@example.com",
				},
			},
		});
		expect(event.contexts?.feedback).toEqual({
			message: "My token is Bearer [Filtered] mail me at [Filtered]",
			url: "https://helm.appelent.nl/item/1",
		});
	});

	it("redacts an email in the page URL, plain or encoded, everywhere it is sent", () => {
		const event = sanitizeFeedbackEvent({
			type: "feedback",
			contexts: {
				feedback: { url: "https://helm.appelent.nl/i/alice%40example.com#x" },
			},
			request: {
				method: "GET",
				url: "https://helm.appelent.nl/i/bob@example.com?from=now",
			},
		});
		expect(event.contexts?.feedback).toMatchObject({
			url: "https://helm.appelent.nl/i/[Filtered]",
		});
		expect(event.request?.url).toBe("https://helm.appelent.nl/i/[Filtered]");
	});

	it("drops a path segment that will not decode", () => {
		const event = sanitizeFeedbackEvent({
			type: "feedback",
			contexts: {
				feedback: {
					url: "https://helm.appelent.nl/i/alice%40example%2Eorg%FF",
				},
			},
			request: {
				method: "GET",
				url: "https://helm.appelent.nl/x/%E0%A4%A/a%40b.nl",
			},
		});
		expect(event.contexts?.feedback).toMatchObject({
			url: "https://helm.appelent.nl/i/[Filtered]",
		});
		expect(event.request?.url).toBe(
			"https://helm.appelent.nl/x/[Filtered]/[Filtered]",
		);
	});

	it("leaves non-feedback events to the error hooks", () => {
		const event = {
			message: "Bearer abc123",
			extra: { kept: true },
			contexts: { feedback: { message: "Bearer abc123" } },
		};
		expect(sanitizeFeedbackEvent(event)).toBe(event);
		expect(event).toEqual({
			message: "Bearer abc123",
			extra: { kept: true },
			contexts: { feedback: { message: "Bearer abc123" } },
		});
	});
});

describe("sentryTracesSampleRate", () => {
	it("samples production and keeps everything elsewhere", () => {
		expect(sentryTracesSampleRate("production")).toBe(0.2);
		expect(sentryTracesSampleRate("staging")).toBe(1);
	});
});
