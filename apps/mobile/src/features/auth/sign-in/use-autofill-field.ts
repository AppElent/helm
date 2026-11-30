import { type ComponentRef, useRef, useState } from "react";
import type {
	TextInput,
	TextInputEndEditingEvent,
	TextInputSubmitEditingEvent,
} from "react-native";

/**
 * iOS AutoFill can fill a credential field without `onChangeText`
 * (docs/standards/auth.md, Password managers). This hook syncs the field's
 * text from `onEndEditing` and submits only the field's latest text. The
 * return key submits its own event text. A button press while the field is
 * focused blurs it, then submits from `onEndEditing`.
 */
export function useAutoFillField(
	onText: (text: string) => void,
	onSubmit: (text: string) => void,
) {
	const ref = useRef<ComponentRef<typeof TextInput>>(null);
	const submitOnEnd = useRef(false);
	const [focused, setFocused] = useState(false);

	function press(current: string) {
		if (ref.current?.isFocused()) {
			submitOnEnd.current = true;
			ref.current.blur();
			return;
		}
		onSubmit(current);
	}

	const inputProps = {
		ref,
		onFocus: () => setFocused(true),
		onEndEditing: (event: TextInputEndEditingEvent) => {
			setFocused(false);
			const { text } = event.nativeEvent;
			onText(text);
			if (submitOnEnd.current) {
				submitOnEnd.current = false;
				onSubmit(text);
			}
		},
		onSubmitEditing: (event: TextInputSubmitEditingEvent) => {
			submitOnEnd.current = false;
			onSubmit(event.nativeEvent.text);
		},
	};

	return { focused, press, inputProps };
}
