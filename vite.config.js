import { defineConfig } from 'vite'

// Cache the WebGL renderer and the geometry library across game updates.
// Vite preloads these alongside the smaller game bundle in production.
export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            { name: 'geometry', test: /three\/build\/three\.core\.js$/ },
            { name: 'webgl', test: /three\/build\/three\.module\.js$/ },
          ],
        },
      },
    },
  },
})
