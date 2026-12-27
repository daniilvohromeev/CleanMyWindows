import { defineConfig } from "vite";

// WebView2 loads the app from the local Tauri bundle. Keep the framework
// runtime separate so edits to a view do not invalidate the React chunk.
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id))
            return "react";
        },
      },
    },
  },
});
