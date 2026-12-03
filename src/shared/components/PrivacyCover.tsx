import { type JSX } from "react";
import { Modal, View } from "react-native";
import { useAppLock } from "../../state/appLock";
import { typography } from "../../theme/tokens";
import { createThemedStyles, useThemedStyles } from "../theme";
import { Text } from "./Text";

export function PrivacyCover(): JSX.Element {
  const { isObscured, isLocked } = useAppLock();
  const styles = useThemedStyles(themedStyles);

  return (
    <Modal
      visible={isObscured && !isLocked}
      animationType="none"
      transparent={false}
      statusBarTranslucent
      onRequestClose={() => undefined}
      testID="privacy-cover-modal"
    >
      <View style={styles.cover} testID="privacy-cover">
        <Text style={styles.name}>Em Dia</Text>
      </View>
    </Modal>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  cover: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  name: {
    ...typography.title,
    color: colors.text,
    textAlign: "center",
  },
}));
