import { type ElementRef, type JSX, type Ref, useState } from "react";
import { TextInput, TouchableOpacity, View } from "react-native";
import { Icon } from "../../../shared/components/Icon";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import {
  controlHeight,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";
import { describedBy, invalid } from "../../../shared/a11y";

type Option = { id: string; name: string };

export function TransactionSelect({
  label,
  options,
  value,
  onChange,
  testID,
  ref,
  errorMessage,
  fallbackLabel,
}: {
  label: string;
  options: Option[];
  value: string;
  onChange: (id: string) => void;
  testID: string;
  ref?: Ref<ElementRef<typeof TouchableOpacity>>;
  errorMessage?: string;
  /** Rótulo do valor atual quando ele não está mais entre as opções. */
  fallbackLabel?: string;
}): JSX.Element {
  const styles = useThemedStyles(themedStyles);
  const colors = useColors();
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState("");
  const selected =
    options.find((option) => option.id === value)?.name ??
    fallbackLabel ??
    "Escolher";
  const matches = options.filter((option) =>
    option.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  );
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity
        ref={ref}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${selected}`}
        accessibilityState={{ expanded }}
        accessibilityHint={errorMessage}
        {...invalid(Boolean(errorMessage))}
        {...describedBy(errorMessage ? `${testID}-error` : undefined)}
        testID={testID}
        onPress={() => {
          setExpanded(!expanded);
          setSearch("");
        }}
        style={[styles.field, errorMessage ? styles.fieldError : undefined]}
      >
        <Text style={styles.name}>{selected}</Text>
        <Icon
          name="chevron-down"
          style={expanded ? { transform: [{ rotate: "180deg" }] } : undefined}
          size={18}
          color={colors.textMuted}
        />
      </TouchableOpacity>
      {errorMessage ? (
        <Text
          nativeID={`${testID}-error`}
          accessibilityLiveRegion="polite"
          style={styles.errorText}
          testID={`${testID}-error`}
        >
          {errorMessage}
        </Text>
      ) : null}
      {expanded && (
        <View style={styles.group}>
          <TextInput
            accessibilityLabel={`Buscar: ${label}`}
            placeholder="Buscar opção"
            placeholderTextColor={colors.placeholder}
            value={search}
            onChangeText={setSearch}
            style={[styles.field, styles.input]}
          />
          {matches.map((option) => (
            <TouchableOpacity
              key={option.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: option.id === value }}
              testID={`${testID}-${option.id || "all"}`}
              onPress={() => {
                onChange(option.id);
                setExpanded(false);
              }}
              style={[styles.field, option.id === value && styles.selected]}
            >
              <Text style={styles.name}>{option.name}</Text>
              {option.id === value && (
                <Icon name="checkmark" size={18} color={colors.accent} />
              )}
            </TouchableOpacity>
          ))}
          {!matches.length && (
            <Text style={styles.label}>Nenhuma opção encontrada.</Text>
          )}
        </View>
      )}
    </View>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  group: { gap: spacing.s6 },
  label: { ...typography.label, color: colors.textMuted },
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: controlHeight.target,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.s12,
  },
  selected: { backgroundColor: colors.accentMuted, borderColor: colors.accent },
  fieldError: { borderColor: colors.danger },
  errorText: { ...typography.meta, color: colors.danger },
  name: { flex: 1, ...typography.body, color: colors.text },
  input: { ...typography.body, color: colors.text },
}));
