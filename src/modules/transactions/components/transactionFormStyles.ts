import { createThemedStyles } from "../../../shared/theme";
import {
  controlHeight,
  radii,
  spacing,
  typography,
} from "../../../theme/tokens";

export const transactionFormStyles = createThemedStyles((colors) => ({
  wizardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  heading: { flex: 1 },
  stepCounter: { ...typography.meta, fontWeight: "600", color: colors.accent },
  stepTitle: { ...typography.title, color: colors.text, marginTop: 2 },
  close: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  progress: { flexDirection: "row", gap: 6 },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.border },
  activeBar: { backgroundColor: colors.accent },
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    gap: spacing.s16,
    paddingBottom: spacing.s6,
  },
  fieldGroup: {
    gap: spacing.s6,
  },
  label: {
    ...typography.label,
    color: colors.text,
  },
  helperText: {
    ...typography.meta,
    color: colors.textMuted,
  },
  input: {
    minHeight: controlHeight.input,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.s12,
    color: colors.text,
    ...typography.body,
  },
  invalidInput: { borderColor: colors.danger },
  fieldErrorText: { ...typography.meta, color: colors.danger },
  successText: { ...typography.meta, color: colors.success },
  warningText: { ...typography.meta, color: colors.warning },
  splitRow: { gap: spacing.s4 },
  splitRowMain: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: spacing.s10,
  },
  splitAmount: {
    ...typography.label,
    color: colors.text,
    fontVariant: ["tabular-nums"],
  },
  row: {
    flexDirection: "row",
    gap: spacing.s10,
  },
  segmentButton: {
    flex: 1,
    minHeight: controlHeight.target,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.s10,
  },
  segmentSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.accentMuted,
  },
  segmentText: {
    ...typography.label,
    color: colors.textMuted,
  },
  segmentTextSelected: {
    color: colors.accent,
  },
  previewBox: {
    padding: spacing.s12,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    gap: spacing.s10,
  },
  previewText: {
    ...typography.meta,
    color: colors.text,
    fontWeight: "600",
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.s12,
  },
  switchTextGroup: {
    flex: 1,
    gap: spacing.s4,
  },
  errorBox: {
    padding: spacing.s12,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.dangerMuted,
    gap: spacing.s10,
  },
  errorText: {
    ...typography.meta,
    color: colors.danger,
    fontWeight: "600",
  },
  duplicateButton: {
    alignSelf: "flex-start",
    paddingHorizontal: spacing.s12,
    paddingVertical: spacing.s6,
    borderRadius: radii.controlSm,
    backgroundColor: colors.danger,
  },
  duplicateButtonText: {
    ...typography.meta,
    color: colors.textOnPrimary,
    fontWeight: "700",
  },
  footer: {
    flexDirection: "row",
    gap: spacing.s10,
  },
  secondaryButton: {
    paddingHorizontal: 24,
    minHeight: controlHeight.button,
    borderRadius: radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryButtonText: {
    ...typography.label,
    color: colors.text,
  },
  primaryButton: {
    flex: 1,
    minHeight: controlHeight.button,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonText: {
    ...typography.label,
    color: colors.textOnPrimary,
  },
}));
