import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";

import { PinPad } from "./PinPad";

function Harness({ onSubmit = vi.fn() }: { onSubmit?: (pin: string) => void }) {
  const [value, setValue] = useState("");
  return <PinPad value={value} onChange={setValue} onSubmit={onSubmit} label="PIN de Ana" />;
}

describe("PinPad", () => {
  it("adds digits when keys are clicked and masks them", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: "1" }));
    await user.click(screen.getByRole("button", { name: "2" }));

    expect(screen.getByRole("status")).toHaveAccessibleName("PIN de Ana: 2 de 6 dígitos");
    expect(screen.queryByText("12")).not.toBeInTheDocument();
  });

  it("deletes the last digit", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: "1" }));
    await user.click(screen.getByRole("button", { name: "2" }));
    await user.click(screen.getByRole("button", { name: "Borrar" }));

    expect(screen.getByRole("status")).toHaveAccessibleName("PIN de Ana: 1 de 6 dígitos");
  });

  it("stops at 6 digits", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    for (let i = 0; i < 8; i++) {
      await user.click(screen.getByRole("button", { name: "7" }));
    }

    expect(screen.getByRole("status")).toHaveAccessibleName("PIN de Ana: 6 de 6 dígitos");
  });

  it("submits only when the PIN has at least 4 digits", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);

    const enter = screen.getByRole("button", { name: "Entrar" });
    await user.click(screen.getByRole("button", { name: "1" }));
    expect(enter).toBeDisabled();

    for (const digit of ["2", "3", "4"]) {
      await user.click(screen.getByRole("button", { name: digit }));
    }
    await user.click(enter);

    expect(onSubmit).toHaveBeenCalledWith("1234");
  });

  it("supports the physical keyboard", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);

    await user.keyboard("98765{Backspace}{Enter}");

    expect(onSubmit).toHaveBeenCalledWith("9876");
  });

  it("ignores input while disabled", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PinPad value="" onChange={onChange} onSubmit={vi.fn()} label="PIN" disabled />);

    await user.keyboard("12");

    expect(onChange).not.toHaveBeenCalled();
  });
});
