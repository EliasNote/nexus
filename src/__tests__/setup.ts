import "@testing-library/jest-dom/vitest";
import "@/i18n";

// jsdom 31 já implementa window.crypto.getRandomValues nativamente,
// portanto nenhum polyfill de crypto é necessário neste ambiente.
