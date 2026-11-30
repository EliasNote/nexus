import {
  cleanup,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import SidebarCredentials from "@/pages/Dashboard/components/SidebarCredentials/SidebarCredentials";
import type { CredentialSummary } from "@/utils/vault";

afterEach(cleanup);

const credentials: CredentialSummary[] = [
  {
    id: "github",
    type: "login",
    title: "GitHub",
    username: "elias@example.com",
    isFavorite: false,
    isDeleted: false,
  },
  {
    id: "email",
    type: "login",
    title: "E-mail",
    username: "contato@example.com",
    isFavorite: false,
    isDeleted: false,
  },
];

describe("SidebarCredentials", () => {
  it("filtra por título ou usuário e seleciona a credencial correspondente", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(
      <SidebarCredentials
        selectedSideCredential={null}
        setSelectedSideCredential={onSelect}
        credentials={credentials}
        topTitle="TODOS OS ITENS"
      />,
    );

    const search = screen.getByPlaceholderText(
      "Procurar título ou usuário...",
    );

    await user.type(search, "git");
    expect(screen.getByText("GitHub")).toBeInTheDocument();
    expect(screen.queryByText("E-mail")).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "CONTATO@EXAMPLE.COM");
    expect(screen.getByText("E-mail")).toBeInTheDocument();
    expect(screen.queryByText("GitHub")).not.toBeInTheDocument();

    await user.click(screen.getByText("E-mail"));
    expect(onSelect).toHaveBeenCalledWith("email");
  });

  it("mostra estado vazio quando não há credenciais correspondentes", async () => {
    const user = userEvent.setup();

    render(
      <SidebarCredentials
        selectedSideCredential={null}
        setSelectedSideCredential={vi.fn()}
        credentials={credentials}
        topTitle="TODOS OS ITENS"
      />,
    );

    await user.type(
      screen.getByPlaceholderText("Procurar título ou usuário..."),
      "nao-encontrado",
    );

    expect(screen.getByText("Nenhum resultado encontrado.")).toBeInTheDocument();
  });
});
