/** The Helm mark (src/components/HelmMark.tsx), 16 px for the eyebrow. */
export function Mark() {
	return (
		<svg
			width={16}
			height={16}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.75}
			strokeLinecap="round"
			aria-hidden="true"
		>
			<circle cx="12" cy="12" r="6.5" />
			<circle cx="12" cy="12" r="2" />
			<path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22M4.9 4.9l2.5 2.5M16.6 16.6l2.5 2.5M4.9 19.1l2.5-2.5M16.6 7.4l2.5-2.5" />
		</svg>
	);
}
