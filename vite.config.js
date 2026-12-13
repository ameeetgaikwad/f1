import { defineConfig } from 'vite'
import { gameCard, inviteCard, isInvite } from './server/social.js'

// Cache the WebGL renderer and the geometry library across game updates.
// Vite preloads these alongside the smaller game bundle in production.
export default defineConfig({
  plugins: [
    {
      name: 'social-preview',
      transformIndexHtml(html, { originalUrl }) {
        const invite = originalUrl && isInvite(new URL(originalUrl, 'http://localhost'))
        return html.replace('<!-- Social preview -->', invite ? inviteCard : gameCard)
      },
    },
  ],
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
