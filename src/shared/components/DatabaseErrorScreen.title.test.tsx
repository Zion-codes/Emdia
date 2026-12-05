import { render, screen } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";
import { DatabaseErrorScreen } from "./DatabaseErrorScreen";

jest.mock("react-native", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const actual =
    jest.requireActual<typeof import("react-native")>("react-native");
  function TextWithoutRef({
    ref: _ref,
    ...props
  }: import("react-native").TextProps & {
    ref?: unknown;
  }): import("react").JSX.Element {
    return React.createElement(actual.Text, props);
  }
  return Object.create(actual, { Text: { value: TextWithoutRef } });
});

describe("DatabaseErrorScreen title focus", () => {
  it("should not send the focus event when the title is not mounted", async () => {
    const focusSpy = jest
      .spyOn(AccessibilityInfo, "sendAccessibilityEvent")
      .mockImplementation(() => undefined);

    await render(
      <DatabaseErrorScreen
        onRetry={jest.fn().mockResolvedValue(undefined)}
        onReset={jest.fn().mockResolvedValue(undefined)}
      />
    );

    expect(screen.getByTestId("database-error-title")).toBeTruthy();
    expect(focusSpy).not.toHaveBeenCalled();
    focusSpy.mockRestore();
  });
});
