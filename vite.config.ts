import { defineConfig } from "vite";

// WebView2 loads the app from the local Tauri bundle. Keep the framework
// runtime separate so edits to a view do not invalidate the React chunk.
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith("/src/en.ts")||id.endsWith("/src/rules.json")) return "catalog";
          if (/\/src\/(Glyphs|Scene|StorageArt)\.tsx$/.test(id))return "artwork";
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id))
            return "react";
        },
      },
    },
  },
});
