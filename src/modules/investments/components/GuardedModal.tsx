import { type JSX, type ReactNode, useCallback, useState } from "react";
import { ModalSheet } from "../../../shared/components/ModalSheet";

type GuardedModalProps = {
  visible: boolean;
  title: string;
  testID: string;
  onClose: () => void;
  children: (register: (handler: () => void) => void) => ReactNode;
};

export function GuardedModal({
  visible,
  title,
  testID,
  onClose,
  children,
}: GuardedModalProps): JSX.Element {
  const [handler, setHandler] = useState<() => void>(() => onClose);
  const register = useCallback((next: () => void): void => {
    setHandler(() => next);
  }, []);

  return (
    <ModalSheet
      visible={visible}
      onClose={onClose}
      requestClose={handler}
      title={title}
      testID={testID}
    >
      {visible ? children(register) : null}
    </ModalSheet>
  );
}
