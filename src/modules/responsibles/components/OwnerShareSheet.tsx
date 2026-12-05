import { type JSX, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import {
  buildOwnerShareSummary,
  type OwnerStatement,
  type OwnerStatementTypeFilter,
} from "../../../database/repositories/owners";
import { AnnouncedText } from "../../../shared/components/AnnouncedText";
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
  const { height: windowHeight } = useWindowDimensions();
  const [mode, setMode] = useState<ShareMode>("total");
  const [isSharing, setIsSharing] = useState(false);
  const [hasError, setHasError] = useState(false);
  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  const closedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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
    if (busyRef.current || closedRef.current) return;
    busyRef.current = true;
    setIsSharing(true);
    setHasError(false);

    const status = await shareOwnerStatementSummary(statement, {
      mode,
      periodLabel,
      type: typeFilter,
    });

    busyRef.current = false;
    if (!mountedRef.current) return;
    setIsSharing(false);

    if (status === "error") {
      setHasError(true);
      return;
    }

    closedRef.current = true;
    onClose();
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
      scrollable
      testID={testID ?? "owner-share-sheet"}
    >
      <StatementChoiceGroup
        label="Formato"
        options={MODE_OPTIONS}
        value={mode}
        onChange={setMode}
        disabled={isSharing}
      />

      <View
        accessibilityLabel="Prévia do extrato"
        style={[styles.previewBox, { maxHeight: windowHeight * 0.3 }]}
        testID="share-preview-box"
      >
        <ScrollView
          nestedScrollEnabled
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
        <AnnouncedText
          accessibilityRole="alert"
          message="Não foi possível compartilhar o extrato. Tente novamente."
          style={styles.errorText}
          testID="share-error-text"
        />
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
