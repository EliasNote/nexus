import "@testing-library/jest-dom";

// jsdom 31 já implementa window.crypto.getRandomValues nativamente,
// portanto nenhum polyfill de crypto é necessário neste ambiente.
