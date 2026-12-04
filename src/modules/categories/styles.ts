import { createThemedStyles } from "../../shared/theme";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../../theme/tokens";
import { layout } from "../../theme/layout";

export const categoryStyles = createThemedStyles((colors) => ({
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
  itemText: { flex: 1 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.button,
    padding: spacing.s16,
    gap: spacing.s6,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.s6 },
  dialogActions: { justifyContent: "center" },
  danger: { color: colors.danger },
  dimmed: { opacity: opacity.disabled },
  itemName: { ...typography.label, fontSize: 15, color: colors.text },
  empty: { alignItems: "center", gap: 12, paddingVertical: 24 },
  emptyImage: { width: 144, height: 120 },
  input: {
    backgroundColor: colors.background,
    ...typography.body,
    color: colors.text,
    minHeight: controlHeight.input,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.control,
    paddingHorizontal: spacing.s12,
  },
}));
