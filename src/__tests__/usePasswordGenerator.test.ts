import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateCustomPassword, type GeneratorConfig } from "@/hooks/usePasswordGenerator";

const baseConfig: GeneratorConfig = {
  length: 16,
  lowercase: true,
  minLowercase: 0,
  uppercase: true,
  minUppercase: 0,
  numbers: true,
  minNumbers: 0,
  symbols: true,
  minSymbols: 0,
  standardSymbols: true,
  includeChars: "",
  excludeAmbiguous: false,
  excludeChars: "",
};

describe("generateCustomPassword", () => {
  beforeEach(() => {
    vi.spyOn(window.crypto, "getRandomValues");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("deve gerar uma senha com o comprimento padrão quando não informado", () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { length: _, ...configWithoutLength } = baseConfig;
    const password = generateCustomPassword(configWithoutLength as GeneratorConfig);
    expect(password.length).toBe(4);
  });

  it("deve gerar senha com comprimento customizado", () => {
    const password = generateCustomPassword({ ...baseConfig, length: 32 });
    expect(password.length).toBe(32);
  });

  it("deve respeitar o comprimento mínimo de 4 quando length menor que 4", () => {
    const password = generateCustomPassword({ ...baseConfig, length: 2 });
    expect(password.length).toBeGreaterThanOrEqual(4);
  });

  it("deve gerar senha não vazia quando pelo menos um tipo está habilitado", () => {
    const password = generateCustomPassword({
      ...baseConfig,
      lowercase: true,
      uppercase: false,
      numbers: false,
      symbols: false,
    });
    expect(password.length).toBeGreaterThan(0);
  });

  it("deve retornar string vazia quando todos os tipos estão desabilitados", () => {
    const password = generateCustomPassword({
      ...baseConfig,
      lowercase: false,
      uppercase: false,
      numbers: false,
      symbols: false,
    });
    expect(password).toBe("");
  });

  it("deve incluir caracteres de includeChars na senha gerada", () => {
    const password = generateCustomPassword({
      ...baseConfig,
      length: 50,
      includeChars: "Ab1!",
    });
    expect(password.length).toBe(50);
    for (const char of ["A", "b", "1", "!"]) {
      expect(password).toContain(char);
    }
  });

  it("não deve incluir caracteres de excludeChars", () => {
    const password = generateCustomPassword({
      ...baseConfig,
      length: 100,
      excludeChars: "a1!",
    });
    expect(password.length).toBe(100);
    for (const char of ["a", "1", "!"]) {
      expect(password).not.toContain(char);
    }
  });

  it("deve priorizar excludeChars sobre includeChars quando houver conflito", () => {
    const password = generateCustomPassword({
      ...baseConfig,
      length: 100,
      includeChars: "a1!",
      excludeChars: "a1!",
    });
    expect(password.length).toBe(100);
    for (const char of ["a", "1", "!"]) {
      expect(password).not.toContain(char);
    }
  });

  it("deve excluir caracteres ambíguos quando excludeAmbiguous for true", () => {
    const password = generateCustomPassword({
      ...baseConfig,
      length: 100,
      excludeAmbiguous: true,
    });
    const ambiguous = new Set("il1Lo0IO".split(""));
    for (const char of password) {
      expect(ambiguous.has(char)).toBe(false);
    }
  });

  it("deve respeitar minLowercase (pelo menos N minúsculas)", () => {
    const password = generateCustomPassword({
      ...baseConfig,
      length: 50,
      lowercase: true,
      minLowercase: 5,
      uppercase: false,
      numbers: false,
      symbols: false,
    });
    const lowerCount = (password.match(/[a-z]/g) || []).length;
    expect(lowerCount).toBeGreaterThanOrEqual(5);
  });

  it("deve respeitar minUppercase (pelo menos N maiúsculas)", () => {
    const password = generateCustomPassword({
      ...baseConfig,
      length: 50,
      lowercase: false,
      uppercase: true,
      minUppercase: 5,
      numbers: false,
      symbols: false,
    });
    const upperCount = (password.match(/[A-Z]/g) || []).length;
    expect(upperCount).toBeGreaterThanOrEqual(5);
  });

  it("deve respeitar minNumbers (pelo menos N números)", () => {
    const password = generateCustomPassword({
      ...baseConfig,
      length: 50,
      lowercase: false,
      uppercase: false,
      numbers: true,
      minNumbers: 5,
      symbols: false,
    });
    const numberCount = (password.match(/\d/g) || []).length;
    expect(numberCount).toBeGreaterThanOrEqual(5);
  });

  it("deve respeitar minSymbols (pelo menos N símbolos)", () => {
    const password = generateCustomPassword({
      ...baseConfig,
      length: 50,
      lowercase: false,
      uppercase: false,
      numbers: false,
      symbols: true,
      minSymbols: 5,
      standardSymbols: true,
    });
    const symbolCount = (password.match(/[!@#$%*()_+-=]/g) || []).length;
    expect(symbolCount).toBeGreaterThanOrEqual(5);
  });

  it("deve usar o conjunto padrão de símbolos quando standardSymbols for true", () => {
    const password = generateCustomPassword({
      ...baseConfig,
      length: 100,
      lowercase: false,
      uppercase: false,
      numbers: false,
      symbols: true,
      minSymbols: 30,
      standardSymbols: true,
    });
    const standard = new Set("!@#$%*()_+-=".split(""));
    for (const char of password) {
      expect(standard.has(char)).toBe(true);
    }
  });

  it("deve usar o conjunto estendido de símbolos quando standardSymbols for false", () => {
    const password = generateCustomPassword({
      ...baseConfig,
      length: 100,
      lowercase: false,
      uppercase: false,
      numbers: false,
      symbols: true,
      minSymbols: 30,
      standardSymbols: false,
    });
    const extended = new Set(
      "!@#$%^&*()_+-=[]{}|;:,.<>?".split("")
    );
    for (const char of password) {
      expect(extended.has(char)).toBe(true);
    }
  });

  it("deve gerar senhas diferentes em chamadas sucessivas (aleatoriedade)", () => {
    const p1 = generateCustomPassword({ ...baseConfig, length: 32 });
    const p2 = generateCustomPassword({ ...baseConfig, length: 32 });
    expect(p1).not.toBe(p2);
  });

  it("deve embaralhar os caracteres garantidos (não fica sempre na mesma posição)", () => {
    const patterns = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const password = generateCustomPassword({
        ...baseConfig,
        length: 4,
        lowercase: true,
        uppercase: true,
        minLowercase: 2,
        minUppercase: 2,
        numbers: false,
        symbols: false,
      });
      const pattern = password
        .split("")
        .map((c) => (/[a-z]/.test(c) ? "L" : "U"))
        .join("");
      patterns.add(pattern);
    }
    // Se o embaralhamento funcionar, vemos padrões variados, não sempre "LLUU".
    expect(patterns.size).toBeGreaterThan(1);
  });

  it("deve usar window.crypto.getRandomValues para gerar valores aleatórios", () => {
    generateCustomPassword({ ...baseConfig, length: 16 });
    expect(window.crypto.getRandomValues).toHaveBeenCalled();
  });
});
