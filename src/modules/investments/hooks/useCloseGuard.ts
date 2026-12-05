import { useCallback, useEffect, useRef } from "react";
import { Alert } from "react-native";

type CloseGuardOptions = {
  subject: string;
  isDirty: boolean;
  isBusy: () => boolean;
  onClose: () => void;
  register: (handler: () => void) => void;
};

export function useCloseGuard({
  subject,
  isDirty,
  isBusy,
  onClose,
  register,
}: CloseGuardOptions): () => void {
  const discardOpen = useRef(false);

  const requestClose = useCallback((): void => {
    if (isBusy() || discardOpen.current) return;
    if (!isDirty) {
      onClose();
      return;
    }
    discardOpen.current = true;
    Alert.alert(
      `Descartar alterações no ${subject}?`,
      "As alterações não salvas serão perdidas.",
      [
        {
          text: "Continuar editando",
          style: "cancel",
          onPress: () => {
            discardOpen.current = false;
          },
        },
        {
          text: "Descartar alterações",
          style: "destructive",
          onPress: () => {
            discardOpen.current = false;
            onClose();
          },
        },
      ],
      {
        cancelable: true,
        onDismiss: () => {
          discardOpen.current = false;
        },
      }
    );
  }, [isBusy, isDirty, onClose, subject]);

  useEffect(() => {
    register(requestClose);
  }, [register, requestClose]);

  return requestClose;
}
