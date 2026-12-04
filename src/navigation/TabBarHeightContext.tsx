import {
  createContext,
  type JSX,
  type ReactNode,
  useContext,
  useState,
} from "react";

type TabBarHeightValue = {
  height: number | null;
  setHeight: (height: number) => void;
};

const TabBarHeightContext = createContext<TabBarHeightValue | null>(null);

export function TabBarHeightProvider({
  children,
}: {
  children: ReactNode;
}): JSX.Element {
  const [height, setHeight] = useState<number | null>(null);
  return (
    <TabBarHeightContext.Provider value={{ height, setHeight }}>
      {children}
    </TabBarHeightContext.Provider>
  );
}

export function useTabBarHeight(): number | null {
  return useContext(TabBarHeightContext)?.height ?? null;
}

export function useSetTabBarHeight(): (height: number) => void {
  return useContext(TabBarHeightContext)?.setHeight ?? (() => undefined);
}
