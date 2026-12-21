import type { ReactNode } from "react";
import { AppShell } from "../../components/AppShell";
import { isE2E } from "../../lib/env";
import { HelmDataProvider } from "../../lib/helm";
import { AnswerQueueProvider } from "../answering/answer-queue";
import { ConfirmDialog } from "../answering/confirm";
import { Toaster } from "../answering/toaster";
import { SetupSecrets } from "../setup/SetupSecrets";
import { WhatsNewNotice } from "../whats-new/WhatsNewNotice";
import { useShortcuts } from "./shortcuts";

/** The signed-in app: data, the answering flow and the frame around every screen. */
export function HelmApp({ children }: { children: ReactNode }) {
	return (
		<HelmDataProvider>
			<AnswerQueueProvider>
				<Shortcuts />
				<AppShell>{children}</AppShell>
				<Toaster />
				<ConfirmDialog />
				<SetupSecrets />
				{/* The Playwright build stays offline and free of dialogs. */}
				{isE2E ? null : <WhatsNewNotice />}
			</AnswerQueueProvider>
		</HelmDataProvider>
	);
}

function Shortcuts() {
	useShortcuts();
	return null;
}
