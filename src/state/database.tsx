import * as SQLite from "expo-sqlite";
import {
  createContext,
  type JSX,
  ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { openDatabase } from "../database";
import { consumeUnreadableDatabaseNotice } from "../database/client";
import { purgeLegacySafetyBackups } from "../shared/backupFiles";
import { DatabaseErrorScreen } from "../shared/components/DatabaseErrorScreen";
import { ModalSheet } from "../shared/components/ModalSheet";
import { Text } from "../shared/components/Text";
import { resetLocalData } from "../shared/resetLocalData";
import { createThemedStyles, useThemedStyles } from "../shared/theme";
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
  const [showResetNotice, setShowResetNotice] = useState(false);
  const resetNoticePending = useRef(false);
  const styles = useThemedStyles(themedStyles);

  useEffect(() => {
    let cancelled = false;

    void openDatabase()
      .then((db) => {
        if (!cancelled) {
          purgeLegacySafetyBackups();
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
    const retryOpen = async (): Promise<void> => {
      const db = await openDatabase();
      purgeLegacySafetyBackups();
      if (consumeUnreadableDatabaseNotice()) {
        setShowUnreadableNotice(true);
      }
      if (resetNoticePending.current) {
        resetNoticePending.current = false;
        setShowResetNotice(true);
      }
      setState({ status: "ready", db });
    };

    const resetData = async (): Promise<void> => {
      await resetLocalData();
      resetNoticePending.current = true;
    };

    return <DatabaseErrorScreen onRetry={retryOpen} onReset={resetData} />;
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
            backup exportado, restaure em Ajustes &gt; Backup.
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
      <ModalSheet
        visible={showResetNotice}
        onClose={() => setShowResetNotice(false)}
        title="Dados locais redefinidos"
        testID="reset-db-modal"
      >
        <View style={styles.noticeBody}>
          <Text style={styles.noticeMessage} testID="reset-db-message">
            O Em dia começou do zero neste aparelho. Se você tem um backup
            exportado, restaure em Ajustes &gt; Backup.
          </Text>
          <TouchableOpacity
            onPress={() => setShowResetNotice(false)}
            activeOpacity={opacity.pressed}
            accessibilityRole="button"
            accessibilityLabel="Entendi"
            testID="reset-db-dismiss-button"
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
  noticeBody: {
    gap: spacing.s16,
  },
  noticeMessage: {
    ...typography.body,
    color: colors.textMuted,
  },
  noticeButton: {
    minHeight: controlHeight.touch,
    paddingVertical: spacing.s10,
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
