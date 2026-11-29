import { useState } from "react";
import { Image, Pressable, View } from "react-native";
import Svg, { Circle, G } from "react-native-svg";
import { Icon } from "../../../shared/components/Icon";
import { Text } from "../../../shared/components/Text";
import {
  createThemedStyles,
  useColors,
  useThemedStyles,
} from "../../../shared/theme";
import { formatMonth } from "../../../shared/utils/format";
import { useMoney, usePrivacy } from "../../../state/privacy";
import { chartColors } from "../../../theme/colors";
import { images } from "../../../theme/images";

type Expense = {
  id: string | null;
  name: string;
  color: string;
  amount: number;
};
type Props = {
  expenses: Expense[];
  month: string;
  onSelect: (id: string | null) => void;
  onCreate: () => void;
};

const diameter = 184;
const radius = 81;
const circumference = 2 * Math.PI * radius;

export function HomeExpenses({ expenses, month, onSelect, onCreate }: Props) {
  const [mode, setMode] = useState<"Rosca" | "Barras">("Rosca");
  const money = useMoney();
  const { isHidden } = usePrivacy();
  const styles = useThemedStyles(themedStyles);
  const colors = useColors();
  const sorted = [...expenses]
    .filter((row) => row.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  const limit = mode === "Rosca" ? chartColors.series.length : 5;
  const rows: (Expense & { grouped: boolean })[] = sorted
    .slice(0, limit)
    .map((row, index) => ({
      ...row,
      color: chartColors.series[index],
      grouped: false,
    }));
  const tail = sorted.slice(limit);
  if (tail.length)
    rows.push({
      id: null,
      name: "Outras",
      color: chartColors.other,
      amount: tail.reduce((sum, row) => sum + row.amount, 0),
      grouped: true,
    });
  const total = sorted.reduce((sum, row) => sum + row.amount, 0);
  const totalLabel = money(total);
  const centerFontSize =
    totalLabel.length <= 12 ? 18 : totalLabel.length <= 15 ? 15 : 13;
  const maxBarAmount = Math.max(...rows.map((row) => row.amount));
  const [year, monthNumber] = month.split("-").map(Number);
  const segments = rows.reduce<
    { offset: number; length: number; color: string }[]
  >((result, row) => {
    const last = result[result.length - 1];
    result.push({
      offset: last ? last.offset + last.length : 0,
      length: (circumference * row.amount) / total,
      color: row.color,
    });
    return result;
  }, []);
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.heading}>
          <Text style={styles.title}>Gastos por categoria</Text>
          <Text style={styles.subtitle}>
            Saídas de {formatMonth(new Date(year, monthNumber - 1, 1))} · toque
            para filtrar
          </Text>
        </View>
        <View style={styles.segmented}>
          {(["Rosca", "Barras"] as const).map((kind) => (
            <Pressable
              key={kind}
              accessibilityRole="button"
              accessibilityState={{ selected: kind === mode }}
              onPress={() => setMode(kind)}
              style={[styles.segment, kind === mode && styles.selected]}
            >
              <Text
                style={[
                  styles.segmentLabel,
                  kind === mode && { color: colors.accent },
                ]}
              >
                {kind}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      {rows.length === 0 ? (
        <View>
          <View style={styles.empty}>
            <Image
              source={images.empty.categories}
              accessible={false}
              resizeMode="contain"
              style={styles.image}
            />
            <Text style={styles.emptyMessage}>Nenhuma saída neste mês</Text>
          </View>
          <Pressable
            onPress={onCreate}
            accessibilityRole="button"
            style={styles.create}
          >
            <Icon name="add" size={20} color={colors.accent} />
            <Text style={styles.action}>Cadastrar conta</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {mode === "Rosca" && (
            <View style={styles.chart}>
              <Svg width={diameter} height={diameter} accessible={false}>
                <G rotation={-90} origin="92, 92">
                  {isHidden ? (
                    <Circle
                      cx={92}
                      cy={92}
                      r={radius}
                      fill="none"
                      stroke={colors.border}
                      strokeWidth={22}
                    />
                  ) : (
                    segments.map((arc, index) => {
                      const dash = Math.max(
                        0,
                        arc.length - (rows.length > 1 ? 2 : 0)
                      );
                      return (
                        <Circle
                          key={index}
                          cx={92}
                          cy={92}
                          r={radius}
                          fill="none"
                          stroke={arc.color}
                          strokeWidth={22}
                          strokeDasharray={[dash, circumference - dash]}
                          strokeDashoffset={-arc.offset}
                        />
                      );
                    })
                  )}
                </G>
              </Svg>
              <View pointerEvents="none" style={styles.center}>
                <Text
                  adjustsFontSizeToFit
                  numberOfLines={1}
                  style={[
                    styles.value,
                    {
                      fontSize: centerFontSize,
                      lineHeight: Math.round(centerFontSize * 1.25),
                    },
                  ]}
                >
                  {totalLabel}
                </Text>
                <Text style={styles.subtitle}>em saídas</Text>
              </View>
            </View>
          )}
          <View style={mode === "Rosca" && styles.legend}>
            {rows.map((row) => (
              <Pressable
                key={row.grouped ? "group" : (row.id ?? "uncategorized")}
                accessibilityRole={row.grouped ? "text" : "button"}
                disabled={row.grouped}
                onPress={() => onSelect(row.id)}
                style={mode === "Rosca" ? styles.item : styles.barItem}
              >
                <View style={mode === "Rosca" ? styles.row : styles.barRow}>
                  {mode === "Rosca" && (
                    <View
                      style={[styles.dot, { backgroundColor: row.color }]}
                    />
                  )}
                  <Text style={styles.name} numberOfLines={1}>
                    {row.name}
                  </Text>
                  {mode === "Rosca" && !isHidden && (
                    <Text style={styles.percent}>
                      {Math.round((row.amount / total) * 100)}%
                    </Text>
                  )}
                  <Text
                    style={[
                      styles.amount,
                      mode === "Rosca" && styles.legendAmount,
                    ]}
                  >
                    {money(row.amount)}
                  </Text>
                </View>
                {mode === "Barras" && !isHidden && (
                  <View style={styles.track}>
                    <View
                      style={{
                        backgroundColor: colors.accent,
                        height: 10,
                        borderTopRightRadius: 4,
                        borderBottomRightRadius: 4,
                        width: `${100 * Math.max(0.02, row.amount / maxBarAmount)}%`,
                      }}
                    />
                  </View>
                )}
              </Pressable>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

const themedStyles = createThemedStyles((colors) => ({
  card: {
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    flexWrap: "wrap",
    marginBottom: 4,
  },
  heading: { flex: 1, minWidth: 120 },
  title: { fontSize: 16, fontWeight: "600", color: colors.text },
  subtitle: { fontSize: 12, color: colors.placeholder, marginTop: 2 },
  segmented: {
    flexDirection: "row",
    padding: 3,
    borderRadius: 12,
    backgroundColor: colors.background,
  },
  segment: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 10,
    borderRadius: 9,
  },
  selected: { backgroundColor: colors.accentMuted },
  segmentLabel: { fontSize: 12, fontWeight: "600", color: colors.placeholder },
  empty: { alignItems: "center", paddingVertical: 32, gap: 12 },
  emptyMessage: {
    fontSize: 14,
    textAlign: "center",
    color: colors.placeholder,
  },
  image: { width: 120, height: 120 },
  create: {
    minHeight: 46,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 12,
    flexDirection: "row",
    gap: 6,
    justifyContent: "center",
    alignItems: "center",
  },
  action: {
    color: colors.accent,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600",
  },
  chart: {
    alignSelf: "center",
    width: diameter,
    height: diameter,
    marginVertical: 8,
  },
  center: {
    position: "absolute",
    inset: 22,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 6,
  },
  value: {
    fontWeight: "700",
    color: colors.text,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  legend: { marginTop: 8 },
  item: { minHeight: 44, justifyContent: "center" },
  barItem: { paddingVertical: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  barRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 6,
  },
  dot: { width: 12, height: 12, borderRadius: 4 },
  name: { flex: 1, fontSize: 14, color: colors.textMuted },
  percent: { fontSize: 13, color: colors.placeholder },
  amount: { fontSize: 14, fontWeight: "600", color: colors.text },
  legendAmount: { minWidth: 92, textAlign: "right" },
  track: { height: 10 },
}));
