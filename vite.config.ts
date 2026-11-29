import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    // Many tests sweep hundreds of generated maps; under parallel load they need more than 5 s.
    testTimeout: 60_000,
  },
});
