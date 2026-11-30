import react from '@vitejs/plugin-react';
import { defaultClientConditions } from 'vite';
import { defineProject } from 'vitest/config';

/** The console's tests render it in a DOM, as a browser would. */
export default defineProject({
  plugins: [react()],
  resolve: {
    conditions: ['@promenade/source', ...defaultClientConditions],
  },
  test: {
    name: 'console',
    root: import.meta.dirname,
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
  },
});
