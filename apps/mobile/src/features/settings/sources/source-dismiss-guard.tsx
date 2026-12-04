import { useNavigation } from "expo-router";
import { useEffect } from "react";
import { useSourceEditor } from "./use-source-editor";

/**
 * With unsaved changes the form modal cannot be swiped away: "Annuleer"
 * asks first (W9f). Rendered by the `bron` layout, so it sets the options of
 * the modal itself.
 */
export function SourceDismissGuard() {
	const { dirty } = useSourceEditor();
	const navigation = useNavigation();
	useEffect(() => {
		navigation.setOptions({ gestureEnabled: !dirty });
	}, [navigation, dirty]);
	return null;
}
