import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress } from 'node:zlib'
import { defineConfig } from 'vite'
import { gameCard, inviteCard, isInvite } from './server/social.js'
import { logo, introduction } from './src/ui/welcome.js'

// Cache the WebGL renderer and the geometry library across game updates.
// Both stay behind the dynamic import until the player needs the 3D scene.
export default defineConfig({
  plugins: [
    {
      name: 'social-preview',
      transformIndexHtml(html, { originalUrl }) {
        const invite = originalUrl && isInvite(new URL(originalUrl, 'http://localhost'))
        return html
          .replace('<!-- Social preview -->', invite ? inviteCard : gameCard)
          .replace('<!-- Brand -->', logo)
          .replace('<!-- Game introduction -->', introduction)
      },
    },
    {
      // The server sends these as they are. Maximum quality (the default) is
      // too slow to run during a race.
      name: 'precompress',
      apply: 'build',
      async writeBundle({ dir }) {
        const files = (await readdir(dir, { recursive: true })).filter((file) => /\.(js|css|glb)$/.test(file))
        await Promise.all(
          files.map(async (file) => {
            const path = join(dir, file)
            await writeFile(path + '.br', await promisify(brotliCompress)(await readFile(path)))
          }),
        )
      },
    },
  ],
  build: {
    rolldownOptions: {
      input: ['index.html', 'how-to-play.html', 'leaderboard.html', 'trackday.html'],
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
