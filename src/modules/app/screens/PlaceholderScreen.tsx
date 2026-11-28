import { type JSX } from "react";
import { ScreenContainer } from "../../../shared/components/ScreenContainer";
import { Text } from "../../../shared/components/Text";
import { createThemedStyles, useThemedStyles } from "../../../shared/theme";
import { spacing, typography } from "../../../theme/tokens";

export function PlaceholderScreen(): JSX.Element {
  const styles = useThemedStyles(themedStyles);

  return (
    <ScreenContainer contentContainerStyle={styles.container}>
      <Text style={styles.title}>Categorias</Text>
      <Text style={styles.subtitle}>Cadastro ainda indisponível.</Text>
    </ScreenContainer>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  container: {
    justifyContent: "center",
    alignItems: "center",
    gap: spacing.s12,
  },
  title: {
    ...typography.headline,
    color: colors.text,
  },
  subtitle: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: "center",
  },
}));
