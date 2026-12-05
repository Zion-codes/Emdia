import { type JSX, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import {
  buildOwnerShareSummary,
  type OwnerStatement,
  type OwnerStatementTypeFilter,
} from "../../../database/repositories/owners";
import { Icon } from "../../../shared/components/Icon";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { Text } from "../../../shared/components/Text";
import { shareOwnerStatementSummary } from "../../../shared/share";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import { usePrivacy, useMoney } from "../../../state/privacy";
import { useSnackbar } from "../../../state/snackbar";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";
import { StatementChoiceGroup } from "./StatementChoiceGroup";

type ShareMode = "total" | "detailed";

type OwnerShareSheetProps = {
  visible: boolean;
  onClose: () => void;
  statement: OwnerStatement;
  periodLabel: string;
  typeFilter?: OwnerStatementTypeFilter;
  testID?: string;
};

const MODE_OPTIONS: { id: ShareMode; label: string }[] = [
  { id: "total", label: "Resumido" },
  { id: "detailed", label: "Detalhado" },
];

export function OwnerShareSheet({
  visible,
  onClose,
  statement,
  periodLabel,
  typeFilter,
  testID,
}: OwnerShareSheetProps): JSX.Element {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const money = useMoney();
  const { isHidden } = usePrivacy();
  const { showSuccess } = useSnackbar();
  const [mode, setMode] = useState<ShareMode>("total");
  const [isSharing, setIsSharing] = useState(false);
  const [hasError, setHasError] = useState(false);

  const previewText = useMemo(
    () =>
      buildOwnerShareSummary(statement, {
        mode,
        periodLabel,
        type: typeFilter,
        formatMoney: money,
      }),
    [money, mode, periodLabel, statement, typeFilter]
  );

  async function handleShare(): Promise<void> {
    setIsSharing(true);
    setHasError(false);

    const status = await shareOwnerStatementSummary(statement, {
      mode,
      periodLabel,
      type: typeFilter,
    });

    setIsSharing(false);

    if (status === "error") {
      setHasError(true);
      return;
    }

    onClose();
    if (status === "shared") {
      showSuccess({ message: "Extrato compartilhado" });
    }
  }

  return (
    <ModalSheet
      visible={visible}
      onClose={onClose}
      title={
        statement.owner.isSelf
          ? "Compartilhar seu extrato"
          : `Compartilhar extrato de ${statement.owner.name}`
      }
      testID={testID ?? "owner-share-sheet"}
    >
      <StatementChoiceGroup
        label="Formato"
        options={MODE_OPTIONS}
        value={mode}
        onChange={setMode}
      />

      <View style={styles.previewBox}>
        <ScrollView
          style={styles.previewScroll}
          showsVerticalScrollIndicator={false}
        >
          <Text
            selectable
            style={styles.previewText}
            testID="share-preview-text"
          >
            {previewText}
          </Text>
        </ScrollView>
      </View>

      {isHidden ? (
        <Text style={styles.meta} testID="share-hidden-notice">
          Os valores estão ocultos na tela, mas serão enviados normalmente na
          mensagem.
        </Text>
      ) : null}

      {hasError ? (
        <Text
          accessibilityRole="alert"
          style={styles.errorText}
          testID="share-error-text"
        >
          Não foi possível compartilhar o extrato. Tente novamente.
        </Text>
      ) : null}

      <Pressable
        onPress={() => {
          void handleShare();
        }}
        disabled={isSharing}
        accessibilityRole="button"
        accessibilityLabel={
          isSharing ? "Compartilhando…" : "Compartilhar extrato"
        }
        accessibilityState={{ busy: isSharing, disabled: isSharing }}
        testID="share-submit-button"
        style={({ pressed }) => [
          styles.shareButton,
          (isSharing || pressed) && styles.dimmed,
        ]}
      >
        <Icon
          name="share-social-outline"
          size={20}
          color={colors.textOnPrimary}
        />
        <Text style={styles.shareButtonText}>
          {isSharing ? "Compartilhando…" : "Compartilhar extrato"}
        </Text>
      </Pressable>
    </ModalSheet>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  previewBox: {
    maxHeight: 220,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    padding: spacing.s12,
  },
  previewScroll: {
    flexGrow: 0,
  },
  previewText: {
    ...typography.body,
    color: colors.text,
  },
  meta: {
    ...typography.meta,
    color: colors.textMuted,
  },
  errorText: {
    ...typography.meta,
    color: colors.danger,
  },
  shareButton: {
    minHeight: controlHeight.touch,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.s10,
  },
  shareButtonText: {
    ...typography.button,
    color: colors.textOnPrimary,
  },
  dimmed: {
    opacity: opacity.disabled,
  },
}));
