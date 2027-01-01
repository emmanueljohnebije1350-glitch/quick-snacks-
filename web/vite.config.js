import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the API runs on :5180 (cd server && npm run dev); Vite forwards /api to it.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:5180" } },
  build: { target: "chrome69" },
});
