import { fireEvent, render, screen } from "@testing-library/react-native";
import { useAppLock } from "../../state/appLock";
import { PrivacyCover } from "./PrivacyCover";

jest.mock("../../state/appLock", () => ({
  useAppLock: jest.fn(),
}));

const mockUseAppLock = jest.mocked(useAppLock);

function mockState(isObscured: boolean, isLocked: boolean): void {
  mockUseAppLock.mockReturnValue({
    isInitialized: true,
    isEnabled: true,
    isAvailable: true,
    isLocked,
    isObscured,
    isAuthenticating: false,
    errorMessage: null,
    enable: jest.fn(),
    disable: jest.fn(),
    unlock: jest.fn(),
    lockIssue: null,
    retry: jest.fn(),
    disableWithoutAuthentication: jest.fn(),
  });
}

describe("PrivacyCover", () => {
  it("renders nothing while the app is not obscured", async () => {
    mockState(false, false);
    await render(<PrivacyCover />);
    expect(screen.queryByTestId("privacy-cover")).toBeNull();
  });

  it("covers the app with the name only and no monetary values", async () => {
    mockState(true, false);
    await render(<PrivacyCover />);

    expect(screen.getByTestId("privacy-cover")).toBeTruthy();
    expect(screen.getByText("Em Dia")).toBeTruthy();
    expect(screen.queryByText(/R\$/)).toBeNull();
    expect(screen.queryByText(/\d/)).toBeNull();

    await fireEvent(screen.getByTestId("privacy-cover-modal"), "requestClose");
    expect(screen.getByTestId("privacy-cover")).toBeTruthy();
  });

  it("steps aside when the lock screen takes over", async () => {
    mockState(true, true);
    await render(<PrivacyCover />);
    expect(screen.queryByTestId("privacy-cover")).toBeNull();
  });
});
