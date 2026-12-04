import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { LanguageSelect } from "@/components/LanguageSelect";
import i18n from "@/i18n";

describe("LanguageSelect", () => {
  afterEach(async () => {
    await i18n.changeLanguage("pt-BR");
  });

  it("changes and persists the selected language", async () => {
    const user = userEvent.setup();
    render(<LanguageSelect />);

    await user.selectOptions(screen.getByRole("combobox", { name: "Idioma" }), "en-US");

    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "Language" })).toHaveValue("en-US");
    });
    expect(document.documentElement.lang).toBe("en-US");
    expect(localStorage.getItem("nexus-language")).toBe("en-US");
  });
});
