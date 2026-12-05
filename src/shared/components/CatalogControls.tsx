import { ActivityIndicator, Pressable, TextInput, View } from "react-native";
import { createThemedStyles, useColors, useThemedStyles } from "../theme";
import { Icon, type IconName } from "./Icon";
import { Text } from "./Text";
import { controlHeight, opacity, radii, typography } from "../../theme/tokens";

type ActionProps = {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  primary?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  icon?: IconName;
  compact?: boolean;
  touch?: boolean;
  testID?: string;
};

export function CatalogAction({
  label,
  accessibilityLabel,
  onPress,
  primary,
  destructive,
  disabled,
  icon,
  compact,
  touch,
  testID,
}: ActionProps) {
  const colors = useColors();
  const styles = useThemedStyles(themedStyles);
  const color = destructive
    ? colors.danger
    : primary
      ? colors.textOnPrimary
      : icon
        ? colors.accent
        : colors.textMuted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      hitSlop={icon ? 4 : undefined}
      style={({ pressed }) => [
        styles.action,
        touch && styles.touch,
        icon && styles.icon,
        compact && styles.compact,
        primary && styles.primary,
        destructive && styles.destructive,
        (disabled || pressed) && styles.dimmed,
      ]}
    >
      {icon ? (
        <Icon name={icon} size={compact ? 16 : 18} color={color} />
      ) : (
        <Text style={[styles.label, { color }]}>{label}</Text>
      )}
    </Pressable>
  );
}

type CreateProps = {
  label: string;
  fieldLabel: string;
  editing: boolean;
  name: string;
  pending: boolean;
  error?: string;
  onChange: (value: string) => void;
  onOpen: () => void;
  onSave: () => void;
  onClose: () => void;
};

export function CatalogCreate({
  label,
  fieldLabel,
  editing,
  name,
  pending,
  error,
  onChange,
  onOpen,
  onSave,
  onClose,
}: CreateProps) {
  const styles = useThemedStyles(themedStyles);
  const colors = useColors();
  if (!editing)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onOpen}
        style={({ pressed }) => [styles.open, pressed && styles.dimmed]}
      >
        <Icon name="add" size={18} color={colors.accent} />
        <Text style={[styles.label, { color: colors.accent }]}>{label}</Text>
      </Pressable>
    );
  return (
    <View style={styles.form}>
      <View style={styles.row}>
        <TextInput
          autoFocus
          autoCapitalize="words"
          accessibilityLabel={fieldLabel}
          value={name}
          editable={!pending}
          placeholder="Nome"
          placeholderTextColor={colors.placeholder}
          onChangeText={onChange}
          onSubmitEditing={() => {
            if (name.trim() && !pending) onSave();
          }}
          style={styles.field}
        />
        {pending ? (
          <ActivityIndicator
            accessibilityLabel="Salvando"
            color={colors.accent}
          />
        ) : (
          <CatalogAction
            label="Salvar"
            primary
            disabled={!name.trim()}
            icon="checkmark"
            onPress={onSave}
          />
        )}
        <CatalogAction
          label="Cancelar"
          icon="close"
          disabled={pending}
          onPress={onClose}
        />
      </View>
      {error && (
        <Text accessibilityRole="alert" style={{ color: colors.danger }}>
          {error}
        </Text>
      )}
    </View>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  action: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    minHeight: controlHeight.dialogButton,
    borderRadius: radii.control,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  touch: { minHeight: controlHeight.touch },
  icon: {
    minHeight: 36,
    width: 36,
    borderRadius: 12,
    paddingHorizontal: 0,
    borderWidth: 0,
    backgroundColor: colors.accentMuted,
  },
  compact: { minHeight: 30, width: 30, borderRadius: 15 },
  primary: { backgroundColor: colors.primary, borderColor: colors.primary },
  destructive: {
    backgroundColor: colors.dangerMuted,
    borderColor: "transparent",
  },
  label: typography.label,
  dimmed: { opacity: opacity.disabled },
  open: {
    minHeight: 46,
    borderRadius: 14,
    borderColor: colors.accent,
    borderStyle: "dashed",
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  form: { gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  field: {
    flex: 1,
    minHeight: 46,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    borderRadius: 14,
    paddingHorizontal: 14,
    backgroundColor: colors.background,
    color: colors.text,
    fontSize: 16,
    fontFamily: typography.body.fontFamily,
  },
}));
