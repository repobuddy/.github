// The smallest site the Pages actions can run on: two pages, one linking the other by the main site's base,
// which the preview's link fixer has to move.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'

// The workflow's own tools must be out of the way while the site builds.
if (existsSync('.pages-tools')) throw new Error('.pages-tools is visible to the build')

const page = (body) => `<!doctype html><html><head><title>fixture</title></head><body>${body}</body></html>`
mkdirSync('dist/about', { recursive: true })
writeFileSync('dist/index.html', page('<a href="/.github/about/">about</a>'))
writeFileSync('dist/about/index.html', page(`base: ${process.env.SITE_BASE ?? 'none'}`))
