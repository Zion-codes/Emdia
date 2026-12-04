import * as SQLite from "expo-sqlite";
import {
  createContext,
  type JSX,
  ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { openDatabase } from "../database";
import { consumeUnreadableDatabaseNotice } from "../database/client";
import { ModalSheet } from "../shared/components/ModalSheet";
import { Text } from "../shared/components/Text";
import { createThemedStyles, useThemedStyles } from "../shared/theme";
import { layout } from "../theme/layout";
import {
  controlHeight,
  opacity,
  radii,
  spacing,
  typography,
} from "../theme/tokens";
import { TouchableOpacity, View } from "react-native";

type DatabaseState =
  | { status: "loading" }
  | { status: "ready"; db: SQLite.SQLiteDatabase }
  | { status: "error" };

const DatabaseContext = createContext<SQLite.SQLiteDatabase | null>(null);

export function DatabaseProvider({
  children,
}: {
  children: ReactNode;
}): JSX.Element | null {
  const [state, setState] = useState<DatabaseState>({ status: "loading" });
  const [showUnreadableNotice, setShowUnreadableNotice] = useState(false);
  const styles = useThemedStyles(themedStyles);

  useEffect(() => {
    let cancelled = false;

    void openDatabase()
      .then((db) => {
        if (!cancelled) {
          if (consumeUnreadableDatabaseNotice()) {
            setShowUnreadableNotice(true);
          }
          setState({ status: "ready", db });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ status: "error" });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "loading") {
    return null;
  }

  if (state.status === "error") {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={styles.title}>Erro ao abrir o banco de dados</Text>
        <Text style={styles.message}>
          Não foi possível inicializar os dados locais do aplicativo.
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <DatabaseContext.Provider value={state.db}>
      {children}
      <ModalSheet
        visible={showUnreadableNotice}
        onClose={() => setShowUnreadableNotice(false)}
        title="Dados anteriores indisponíveis"
        testID="unreadable-db-modal"
      >
        <View style={styles.noticeBody}>
          <Text style={styles.noticeMessage} testID="unreadable-db-message">
            Não foi possível abrir os dados deste aparelho. Se você tem um
            backup exportado, restaure em Configurações &gt; Backup.
          </Text>
          <TouchableOpacity
            onPress={() => setShowUnreadableNotice(false)}
            activeOpacity={opacity.pressed}
            accessibilityRole="button"
            accessibilityLabel="Entendi"
            testID="unreadable-db-dismiss-button"
            style={styles.noticeButton}
          >
            <Text style={styles.noticeButtonText}>Entendi</Text>
          </TouchableOpacity>
        </View>
      </ModalSheet>
    </DatabaseContext.Provider>
  );
}

export function useDatabase(): SQLite.SQLiteDatabase {
  const db = useContext(DatabaseContext);

  if (!db) {
    throw new Error("useDatabase precisa estar dentro de DatabaseProvider");
  }

  return db;
}

const themedStyles = createThemedStyles((colors) => ({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: layout.screenPadding,
    justifyContent: "center",
    alignItems: "center",
    gap: spacing.s12,
  },
  title: {
    ...typography.headline,
    color: colors.text,
    textAlign: "center",
  },
  message: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: "center",
  },
  noticeBody: {
    gap: spacing.s16,
  },
  noticeMessage: {
    ...typography.body,
    color: colors.textMuted,
  },
  noticeButton: {
    height: controlHeight.dialogButton,
    borderRadius: radii.button,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  noticeButtonText: {
    ...typography.button,
    color: colors.textOnPrimary,
  },
}));
