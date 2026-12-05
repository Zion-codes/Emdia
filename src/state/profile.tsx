import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type JSX,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import * as SQLite from "expo-sqlite";
import {
  getAppSetting,
  PROFILE_AVATAR_COLOR_SETTING,
  setAppSetting,
} from "../database/repositories/appSettings";
import {
  getSelfOwner,
  updateSelfOwnerName,
} from "../database/repositories/owners";
import { DEFAULT_SELF_OWNER_NAME } from "../database/seed";
import {
  LEGACY_PROFILE_STORAGE_KEY,
  readStored,
  removeStored,
} from "../shared/storage";
import { avatarPalette } from "../theme/colors";
import { useDatabase } from "./database";
import { invalidateFinance } from "../shared/query/invalidateFinance";

export interface LocalProfile {
  name: string;
  avatarColor: string;
}

export interface UpdateProfileInput {
  name?: string;
  avatarColor?: string;
}

type ProfileContextValue = {
  profile: LocalProfile;
  isLoaded: boolean;
  updateProfile: (input: UpdateProfileInput) => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const DEFAULT_PROFILE: LocalProfile = {
  name: DEFAULT_SELF_OWNER_NAME,
  avatarColor: avatarPalette[0],
};

const ProfileContext = createContext<ProfileContextValue | null>(null);

interface LegacyProfile {
  name: string | null;
  avatarColor: string | null;
}

interface ProfileChanges {
  name: string | null;
  avatarColor: string | null;
}

function isValidAvatarColor(color: unknown): color is string {
  return (
    typeof color === "string" &&
    (avatarPalette as readonly string[]).includes(color)
  );
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function parseLegacyProfile(raw: string): LegacyProfile {
  const candidate = parseJsonObject(raw) ?? {};
  const name = typeof candidate.name === "string" ? candidate.name.trim() : "";
  return {
    name: name.length > 0 ? name : null,
    avatarColor: isValidAvatarColor(candidate.avatarColor)
      ? candidate.avatarColor
      : null,
  };
}

async function applyLegacyProfile(
  db: SQLite.SQLiteDatabase,
  legacy: LegacyProfile
): Promise<boolean> {
  let nameApplied = false;
  await db.withExclusiveTransactionAsync(async (txn) => {
    const storedColor = await getAppSetting(txn, PROFILE_AVATAR_COLOR_SETTING);
    if (legacy.avatarColor !== null && storedColor === null) {
      await setAppSetting(
        txn,
        PROFILE_AVATAR_COLOR_SETTING,
        legacy.avatarColor
      );
    }
    const selfOwner = await getSelfOwner(txn);
    if (legacy.name !== null && selfOwner?.name === DEFAULT_SELF_OWNER_NAME) {
      await updateSelfOwnerName(txn, legacy.name);
      nameApplied = true;
    }
  });
  return nameApplied;
}

async function migrateLegacyProfile(
  db: SQLite.SQLiteDatabase
): Promise<boolean> {
  const stored = await readStored(LEGACY_PROFILE_STORAGE_KEY);
  if (!stored.ok || stored.value === null) {
    return false;
  }
  const nameApplied = await applyLegacyProfile(
    db,
    parseLegacyProfile(stored.value)
  );
  await removeStored(LEGACY_PROFILE_STORAGE_KEY);
  return nameApplied;
}

async function tryMigrateLegacyProfile(
  db: SQLite.SQLiteDatabase
): Promise<boolean> {
  try {
    return await migrateLegacyProfile(db);
  } catch {
    return false;
  }
}

async function saveProfile(
  db: SQLite.SQLiteDatabase,
  changes: ProfileChanges
): Promise<void> {
  if (changes.name === null && changes.avatarColor === null) {
    return;
  }
  await db.withExclusiveTransactionAsync(async (txn) => {
    if (changes.name !== null) {
      await updateSelfOwnerName(txn, changes.name);
    }
    if (changes.avatarColor !== null) {
      await setAppSetting(
        txn,
        PROFILE_AVATAR_COLOR_SETTING,
        changes.avatarColor
      );
    }
  });
}

export function ProfileProvider({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  const db = useDatabase();
  const queryClient = useQueryClient();
  const [profile, setProfile] = useState<LocalProfile>(DEFAULT_PROFILE);
  const [isLoaded, setIsLoaded] = useState(false);

  const resolveProfile = useCallback(async (): Promise<LocalProfile> => {
    if (await tryMigrateLegacyProfile(db)) {
      await invalidateFinance(queryClient);
    }

    const [selfOwner, storedColor] = await Promise.all([
      getSelfOwner(db),
      getAppSetting(db, PROFILE_AVATAR_COLOR_SETTING),
    ]);

    return {
      name: selfOwner?.name ?? DEFAULT_PROFILE.name,
      avatarColor: isValidAvatarColor(storedColor)
        ? storedColor
        : DEFAULT_PROFILE.avatarColor,
    };
  }, [db, queryClient]);

  useEffect(() => {
    let cancelled = false;

    void resolveProfile()
      .then((resolved) => {
        if (!cancelled) {
          setProfile(resolved);
          setIsLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProfile(DEFAULT_PROFILE);
          setIsLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [resolveProfile]);

  const refreshProfile = useCallback(async (): Promise<void> => {
    try {
      const resolved = await resolveProfile();
      setProfile(resolved);
    } catch {
      setProfile(DEFAULT_PROFILE);
    } finally {
      setIsLoaded(true);
    }
  }, [resolveProfile]);

  const updateProfile = useCallback(
    async (input: UpdateProfileInput): Promise<void> => {
      const nextName =
        input.name !== undefined ? input.name.trim() : profile.name;

      if (nextName.length === 0) {
        throw new Error("O nome do perfil é obrigatório.");
      }

      const changes: ProfileChanges = {
        name: input.name !== undefined ? nextName : null,
        avatarColor: isValidAvatarColor(input.avatarColor)
          ? input.avatarColor
          : null,
      };

      await saveProfile(db, changes);

      if (changes.name !== null) {
        await invalidateFinance(queryClient);
      }

      setProfile({
        name: nextName,
        avatarColor: changes.avatarColor ?? profile.avatarColor,
      });
    },
    [db, profile.avatarColor, profile.name, queryClient]
  );

  return (
    <ProfileContext.Provider
      value={{ profile, isLoaded, updateProfile, refreshProfile }}
    >
      {children}
    </ProfileContext.Provider>
  );
}

export function useProfile(): ProfileContextValue {
  const context = useContext(ProfileContext);

  if (!context) {
    throw new Error("useProfile precisa estar dentro de ProfileProvider");
  }

  return context;
}
