import { type ComponentRef, type JSX, type Ref } from "react";
import {
  Text as NativeText,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { MultipleChoiceGroup } from "../../../shared/components/MultipleChoiceGroup";
import { Text } from "../../../shared/components/Text";
import { useThemedStyles } from "../../../shared/theme";
import { opacity } from "../../../theme/tokens";
import {
  MAX_SPLIT_OWNERS,
  partLabel,
  SPLIT_OWNERS_FOCUS_KEY,
  SPLIT_SUM_FOCUS_KEY,
  type SplitMode,
  type SplitOwner,
  splitPartFocusKey,
} from "../utils/splitPurchase";
import { transactionFormStyles } from "./transactionFormStyles";

export type SplitPartRow = {
  owner: SplitOwner;
  cents: number;
  value: string;
  meta: string;
  error?: string;
};

type SplitPurchaseStepProps = {
  summary: string;
  owners: SplitOwner[];
  selectedIds: string[];
  onToggleOwner: (id: string) => void;
  ownersError?: string;
  mode: SplitMode;
  onModeChange: (mode: SplitMode) => void;
  parts: SplitPartRow[];
  onPartChange: (ownerId: string, value: string) => void;
  remainderText: string | null;
  totalCents: number;
  sumError?: string;
  isHidden: boolean;
  formatMoney: (value: number) => string;
  firstOwnerRef: Ref<View>;
  registerPartRef: (ownerId: string, node: TextInput | null) => void;
  registerAlertRef: (
    key: string,
    node: ComponentRef<typeof NativeText> | null
  ) => void;
  onFieldLayout: (key: string, y: number) => void;
};

const MODE_OPTIONS: readonly [SplitMode, string][] = [
  ["equal", "Em partes iguais"],
  ["custom", "Por valor"],
];

export function SplitPurchaseStep({
  summary,
  owners,
  selectedIds,
  onToggleOwner,
  ownersError,
  mode,
  onModeChange,
  parts,
  onPartChange,
  remainderText,
  totalCents,
  sumError,
  isHidden,
  formatMoney,
  firstOwnerRef,
  registerPartRef,
  registerAlertRef,
  onFieldLayout,
}: SplitPurchaseStepProps): JSX.Element {
  const styles = useThemedStyles(transactionFormStyles);
  const limitReached = selectedIds.length >= MAX_SPLIT_OWNERS;
  const distributedCents = parts.reduce((total, part) => total + part.cents, 0);
  const differenceCents = totalCents - distributedCents;
  const sumStatus =
    differenceCents === 0
      ? { text: "A soma confere com o total.", style: styles.successText }
      : differenceCents > 0
        ? {
            text: "Ainda falta valor para completar o total.",
            style: styles.warningText,
          }
        : { text: "A soma passou do total.", style: styles.fieldErrorText };
  const sumSuffix =
    differenceCents === 0
      ? ""
      : differenceCents > 0
        ? ` · Faltam ${formatMoney(differenceCents / 100)}`
        : ` · Passou ${formatMoney(-differenceCents / 100)}`;

  return (
    <>
      <View style={styles.previewBox}>
        <Text style={styles.previewText} testID="tx-form-split-summary">
          {summary}
        </Text>
      </View>
      <View
        onLayout={(event) =>
          onFieldLayout(SPLIT_OWNERS_FOCUS_KEY, event.nativeEvent.layout.y)
        }
      >
        <MultipleChoiceGroup
          label="Quem divide"
          options={owners.map((owner) => ({
            id: owner.id,
            label: owner.name,
            disabled: limitReached && !selectedIds.includes(owner.id),
          }))}
          values={selectedIds}
          onToggle={onToggleOwner}
          helperText={
            limitReached ? "Limite de 10 responsáveis por divisão." : undefined
          }
          errorMessage={ownersError}
          firstOptionRef={firstOwnerRef}
          accessibilityHint="Marque para incluir na divisão"
          testID="tx-form-split-owner"
        />
      </View>
      <View style={styles.fieldGroup}>
        <Text style={styles.label}>Como dividir</Text>
        <View style={styles.row}>
          {MODE_OPTIONS.map(([option, label]) => (
            <TouchableOpacity
              key={option}
              onPress={() => onModeChange(option)}
              activeOpacity={opacity.pressed}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === option }}
              testID={`tx-form-split-mode-${option}`}
              style={[
                styles.segmentButton,
                mode === option ? styles.segmentSelected : null,
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  mode === option ? styles.segmentTextSelected : null,
                ]}
              >
                {label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      <Text style={styles.label}>Partes</Text>
      {parts.map((part) => (
        <View
          key={part.owner.id}
          style={mode === "equal" ? styles.splitRow : styles.fieldGroup}
          onLayout={(event) =>
            onFieldLayout(
              splitPartFocusKey(part.owner.id),
              event.nativeEvent.layout.y
            )
          }
          testID={`tx-form-split-row-${part.owner.id}`}
        >
          {mode === "equal" ? (
            <>
              <View style={styles.splitRowMain}>
                <Text style={styles.label}>{part.owner.name}</Text>
                <Text style={styles.splitAmount}>
                  {formatMoney(part.cents / 100)}
                </Text>
              </View>
              <Text style={styles.helperText}>{part.meta}</Text>
              {part.error ? (
                <Text
                  ref={(node) =>
                    registerAlertRef(splitPartFocusKey(part.owner.id), node)
                  }
                  accessible
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  style={styles.fieldErrorText}
                  testID={`tx-form-split-part-${part.owner.id}-error`}
                >
                  {part.error}
                </Text>
              ) : null}
            </>
          ) : (
            <>
              <Text style={styles.label}>{part.owner.name}</Text>
              <MoneyInput
                value={part.value}
                ref={(node) => registerPartRef(part.owner.id, node)}
                onChangeValue={(value) => onPartChange(part.owner.id, value)}
                accessibilityLabel={partLabel(part.owner)}
                errorMessage={part.error}
                testID={`tx-form-split-part-${part.owner.id}`}
              />
              {part.error ? null : (
                <Text style={styles.helperText}>{part.meta}</Text>
              )}
            </>
          )}
        </View>
      ))}
      {mode === "equal" && remainderText ? (
        <Text style={styles.helperText} testID="tx-form-split-remainder">
          {remainderText}
        </Text>
      ) : null}
      {mode === "custom" ? (
        <View
          style={styles.previewBox}
          onLayout={(event) =>
            onFieldLayout(SPLIT_SUM_FOCUS_KEY, event.nativeEvent.layout.y)
          }
          testID="tx-form-split-sum"
        >
          <Text
            accessibilityLiveRegion="polite"
            style={sumStatus.style}
            testID="tx-form-split-sum-status"
          >
            {sumStatus.text}
          </Text>
          {isHidden ? null : (
            <Text style={styles.previewText} testID="tx-form-split-sum-value">
              Distribuído {formatMoney(distributedCents / 100)} de{" "}
              {formatMoney(totalCents / 100)}
              {sumSuffix}
            </Text>
          )}
          {sumError ? (
            <Text
              ref={(node) => registerAlertRef(SPLIT_SUM_FOCUS_KEY, node)}
              accessible
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={styles.fieldErrorText}
              testID="tx-form-split-sum-error"
            >
              {sumError}
            </Text>
          ) : null}
        </View>
      ) : null}
    </>
  );
}
