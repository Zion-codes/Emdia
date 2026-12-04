module.exports = {
  preset: "jest-expo/android",
  testTimeout: 30_000,
  transformIgnorePatterns: [
    "/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|@noble|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation))",
    "/node_modules/react-native-reanimated/plugin/",
    "/node_modules/@react-native/babel-preset/",
  ],
  setupFilesAfterEnv: ["<rootDir>/tests/setup.ts"],
  collectCoverageFrom: [
    "App.tsx",
    "src/**/*.{ts,tsx}",
    "!src/**/*.test.{ts,tsx}",
    "!src/theme/colors.ts",
    "!src/theme/images.ts",
    "!src/theme/layout.ts",
    "!src/theme/tokens.ts",
    "!src/navigation/types.ts",
    "!src/shared/icons/iconPaths.ts",
  ],
  coverageReporters: ["text-summary", "text", "json-summary", "lcov"],
  coverageThreshold: {
    global: { branches: 100, functions: 100, lines: 100, statements: 100 },
  },
};
