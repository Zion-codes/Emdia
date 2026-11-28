import { createThemedStyles } from "../../shared/theme";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../theme/tokens";
import { layout } from "../../theme/layout";

export const responsibleStyles = createThemedStyles((colors) => ({
  content: {
    width: "100%",
    maxWidth: layout.maxContentWidth,
    alignSelf: "center",
    gap: spacing.s12,
  },
  heading: { ...typography.headline, color: colors.text },
  title: { ...typography.title, color: colors.text },
  body: { ...typography.body, color: colors.text },
  meta: { ...typography.meta, color: colors.textMuted },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.control,
    padding: spacing.s16,
    gap: spacing.s6,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.s6 },
  action: {
    minHeight: controlHeight.target,
    paddingHorizontal: spacing.s12,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: radii.button,
  },
  primary: { backgroundColor: colors.primary },
  actionText: { ...typography.label, color: colors.primary },
  onPrimary: { color: colors.textOnPrimary },
  danger: { color: colors.danger },
  dimmed: { opacity: opacity.disabled },
  input: {
    ...typography.body,
    color: colors.text,
    minHeight: controlHeight.input,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.control,
    paddingHorizontal: spacing.s12,
  },
}));
