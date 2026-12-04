import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { invalidateFinance } from "../../../shared/query/invalidateFinance";
import { Pressable, View } from "react-native";
import {
  settlePurchaseBalance,
  settleTransactionGroup,
  type TransactionType,
} from "../../../database";
import { ModalSheet } from "../../../shared/components/ModalSheet";
import { Text } from "../../../shared/components/Text";
import { createThemedStyles, useThemedStyles } from "../../../shared/theme";
import { formatMonthYear } from "../../../shared/utils/format";
import { useDatabase } from "../../../state/database";
import { useMoney } from "../../../state/privacy";
import { useSnackbar } from "../../../state/snackbar";
import {
  controlHeight,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";
import { extractErrorMessage } from "../utils/transactionHelpers";

type GroupBalance = { month: string; remainingAmount: number };
type Settlement =
  | { scope: "purchase"; amount: number }
  | { scope: "group"; amount: number; groupId: string; month: string };
type Props = {
  transactionId: string;
  name: string;
  type: TransactionType;
  remainingAmount: number;
  groupId: string | null;
  groupSettlement: GroupBalance | null;
  onSuccess: () => void;
};

function monthLabel(month: string): string {
  return formatMonthYear(new Date(month + "-01T12:00:00"));
}

export function PurchasePaymentActions({
  transactionId,
  name,
  type,
  remainingAmount,
  groupId,
  groupSettlement,
  onSuccess,
}: Props) {
  const db = useDatabase();
  const styles = useThemedStyles(themedStyles);
  const client = useQueryClient();
  const money = useMoney();
  const [target, setTarget] = useState<Settlement | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pendingSuccess = useRef<string | null>(null);
  const { showSuccess } = useSnackbar();
  const verb = type === "INCOME" ? "Receber" : "Pagar";
  const purchaseTitle = groupId ? verb + " toda esta parte" : verb + " tudo";
  const confirm = async (selection: Settlement) => {
    setSaving(true);
    setError("");
    try {
      if (selection.scope === "group") {
        await settleTransactionGroup(db, selection.groupId, {
          month: selection.month,
          expectedRemainingAmount: selection.amount,
          confirmed: true,
        });
      } else {
        await settlePurchaseBalance(db, transactionId, selection.amount);
      }
      pendingSuccess.current =
        selection.scope === "group"
          ? "Pagamentos do grupo registrados"
          : "Saldo da compra quitado";
      onSuccess();
    } catch (cause) {
      setError(
        extractErrorMessage(
          cause,
          "Não foi possível atualizar as parcelas. Tente novamente."
        )
      );
      void invalidateFinance(client);
    } finally {
      setTarget(null);
      setSaving(false);
    }
  };
  return (
    <View style={styles.section}>
      <Pressable
        accessibilityRole="button"
        style={styles.primary}
        onPress={() =>
          setTarget({ scope: "purchase", amount: remainingAmount })
        }
      >
        <Text style={styles.primaryText}>{purchaseTitle}</Text>
      </Pressable>
      {groupId && groupSettlement && (
        <Pressable
          accessibilityRole="button"
          style={styles.secondary}
          onPress={() =>
            setTarget({
              scope: "group",
              groupId,
              month: groupSettlement.month,
              amount: groupSettlement.remainingAmount,
            })
          }
        >
          <Text style={styles.secondaryText}>
            {verb} tudo de {monthLabel(groupSettlement.month)}
          </Text>
        </Pressable>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <ModalSheet
        visible={target !== null}
        title="Confirmar operação"
        onClose={() => setTarget(null)}
        onDismiss={() => {
          if (pendingSuccess.current) {
            showSuccess({ message: pendingSuccess.current });
            pendingSuccess.current = null;
          }
        }}
      >
        {target && (
          <>
            <Text style={styles.body}>
              {target.scope === "group"
                ? `${verb} ${money(target.amount)} pelas parcelas de todos os responsáveis em ${monthLabel(target.month)} de “${name}”?`
                : `${verb} ${money(target.amount)} por todas as parcelas restantes de “${name}” deste responsável, incluindo vencimentos futuros?`}
            </Text>
            <Pressable
              accessibilityRole="button"
              style={styles.primary}
              disabled={saving}
              onPress={() => void confirm(target)}
            >
              <Text style={styles.primaryText}>Confirmar</Text>
            </Pressable>
          </>
        )}
      </ModalSheet>
    </View>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  section: { gap: spacing.s10 },
  primary: {
    minHeight: controlHeight.target,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    padding: spacing.s10,
  },
  primaryText: { ...typography.button, color: colors.textOnPrimary },
  secondary: {
    minHeight: controlHeight.target,
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.s10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.button,
  },
  secondaryText: { ...typography.button, color: colors.accent },
  body: { ...typography.body, color: colors.text },
  error: { ...typography.body, color: colors.danger },
}));
