import { jest } from '@jest/globals';

// Jest does not inject the `jest` object into ESM modules; the specs use it as a global.
(globalThis as typeof globalThis & { jest: typeof jest }).jest = jest;
