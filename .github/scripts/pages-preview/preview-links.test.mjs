import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { gzipSync } from 'node:zlib'
import { previewLinks } from './preview-links.mjs'

const BASE = '/repo/pr-preview/pr-7/'
const ORIGIN = 'https://acme.github.io'

let dir
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** A built site holding `guide/`, `about.html`, `img/a.png`, plus `files`. */
function site(files) {
	dir = mkdtempSync(join(tmpdir(), 'pl-'))
	const all = { 'index.html': '', 'guide/index.html': '', 'about.html': '', 'img/a.png': '', ...files }
	for (const [path, content] of Object.entries(all)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true })
		writeFileSync(join(dir, path), content)
	}
}
const run = (options) => previewLinks({ dir, base: BASE, mainBase: '/repo/', origin: ORIGIN, ...options })
const read = (path) => readFileSync(join(dir, path), 'utf8')

describe('moves a link whose target the preview holds', () => {
	const cases = {
		'a link': ['<a href="/repo/guide/">', `<a href="${BASE}guide/">`],
		'a link with a query and an anchor': ['<a href="/repo/guide/?a=1#b">', `<a href="${BASE}guide/?a=1#b">`],
		'a clean URL': ['<a href="/repo/about">', `<a href="${BASE}about">`],
		'the base itself, without its slash': ['<a href="/repo">', `<a href="${BASE}">`],
		'a full URL of the main site': [`<a href="${ORIGIN}/repo/guide/">`, `<a href="${ORIGIN}${BASE}guide/">`],
		'an unquoted attribute': ['<a href=/repo/guide/>', `<a href=${BASE}guide/>`],
		'a single-quoted attribute': ["<a href='/repo/guide/'>", `<a href='${BASE}guide/'>`],
		'an image': ['<img src="/repo/img/a.png">', `<img src="${BASE}img/a.png">`],
		'a srcset': ['<img srcset="/repo/img/a.png 1x, /repo/img/a.png 2x">', `<img srcset="${BASE}img/a.png 1x, ${BASE}img/a.png 2x">`],
		'a style url()': ['<div style="background:url(/repo/img/a.png)">', `<div style="background:url(${BASE}img/a.png)">`],
		'a style element': ['<style>a{b:url("/repo/img/a.png")}</style>', `<style>a{b:url("${BASE}img/a.png")}</style>`],
		'a redirect': [
			'<meta http-equiv="refresh" content="0;url=/repo/guide/">',
			`<meta http-equiv="refresh" content="0;url=${BASE}guide/">`,
		],
		'a canonical link': [
			`<link rel="canonical" href="${ORIGIN}/repo/guide/">`,
			`<link rel="canonical" href="${ORIGIN}${BASE}guide/">`,
		],
		'a social meta URL': [
			`<meta property="og:url" content="${ORIGIN}/repo/guide/">`,
			`<meta property="og:url" content="${ORIGIN}${BASE}guide/">`,
		],
	}
	for (const [name, [input, expected]] of Object.entries(cases)) {
		it(name, () => {
			site({ 'p.html': input })
			const result = run()
			assert.equal(read('p.html'), expected)
			assert.deepEqual(result.failures, [])
		})
	}

	const files = {
		'a stylesheet url()': ['a.css', 'a{b:url(/repo/img/a.png)}', `a{b:url(${BASE}img/a.png)}`],
		'a sitemap entry': ['sitemap.xml', `<loc>${ORIGIN}/repo/guide/</loc>`, `<loc>${ORIGIN}${BASE}guide/</loc>`],
		'an llms.txt link': ['llms.txt', `[g](${ORIGIN}/repo/guide/) [h](/repo/about)`, `[g](${ORIGIN}${BASE}guide/) [h](${BASE}about)`],
		'a Markdown copy link': ['guide.md', 'See [a](/repo/about).', `See [a](${BASE}about).`],
		'a manifest or search index entry': ['s.json', '{"u":"/repo/guide/"}', `{"u":"${BASE}guide/"}`],
	}
	for (const [name, [path, input, expected]] of Object.entries(files)) {
		it(name, () => {
			site({ [path]: input })
			assert.deepEqual(run().failures, [])
			assert.equal(read(path), expected)
		})
	}
})

describe('leaves alone', () => {
	const cases = {
		'a relative link': '<a href="../guide/">',
		'a hashed asset already under the preview': `<img src="${BASE}img/a.png">`,
		'another host': '<a href="https://github.com/repo/guide/">',
		'a protocol-relative URL': '<a href="//cdn.example/repo/guide/">',
		'text and code': '<p>href="/repo/guide/"</p><pre>&lt;a href="/repo/guide/"&gt;</pre>',
		'a comment': '<!-- <a href="/repo/guide/"> -->',
		'another preview': '<a href="/repo/pr-preview/pr-8/">',
		'a tag that leads to the main site on purpose': '<a data-main-site="true" href="/repo/guide/">',
	}
	for (const [name, input] of Object.entries(cases)) {
		it(name, () => {
			site({ 'p.html': input })
			assert.deepEqual(run().failures, [])
			assert.equal(read('p.html'), input)
		})
	}

	it('a fenced code block in a Markdown copy', () => {
		const md = '```md\n[a](/repo/about)\n```\n'
		site({ 'guide.md': md })
		run()
		assert.equal(read('guide.md'), md)
	})
})

describe('lists, without failing', () => {
	it('a link that was already broken', () => {
		site({ 'p.html': `<a href="/repo/gone/"><img src="${BASE}favicon.svg">` })
		const result = run()
		assert.deepEqual(result.failures, [])
		assert.deepEqual(result.notHeld.map((f) => f.url).sort(), ['/repo/gone/', `${BASE}favicon.svg`])
	})

	it('a link to another site on the same host', () => {
		site({ 'p.html': '<a href="/other/x/">' })
		const result = run()
		assert.equal(read('p.html'), '<a href="/other/x/">')
		assert.deepEqual(result.notHeld.map((f) => f.url), ['/other/x/'])
	})
})

describe('a folder directly below the main site', () => {
	const next = { base: '/repo/next/' }

	it('moves its own links and leaves those to a preview', () => {
		site({ 'p.html': '<a href="/repo/guide/"></a><a href="/repo/pr-preview/pr-8/"></a><a data-main-site href="/repo/"></a>' })
		assert.deepEqual(run(next).failures, [])
		assert.equal(
			read('p.html'),
			'<a href="/repo/next/guide/"></a><a href="/repo/pr-preview/pr-8/"></a><a data-main-site href="/repo/"></a>',
		)
	})

	it('fails on a link in a script that leads to the main site', () => {
		site({ 'a.js': 'go("/repo/guide/")' })
		assert.deepEqual(run(next).failures.map((f) => f.url), ['/repo/guide/'])
	})

	it('of a root site', () => {
		site({ 'p.html': '<a href="/guide/"></a><a href="/civitas/"></a>' })
		assert.deepEqual(run({ base: '/next/', mainBase: '/' }).failures, [])
		assert.equal(read('p.html'), '<a href="/next/guide/"></a><a href="/civitas/"></a>')
	})
})

describe('a root site', () => {
	const root = { base: '/pr-preview/pr-7/', mainBase: '/' }

	it('moves its own links and keeps links to other sites', () => {
		site({ 'p.html': '<a href="/guide/"></a><a href="/civitas/"></a>' })
		assert.deepEqual(run(root).failures, [])
		assert.equal(read('p.html'), '<a href="/pr-preview/pr-7/guide/"></a><a href="/civitas/"></a>')
	})

	it('takes the preview base off a link to another site, as Starlight adds to sidebar links', () => {
		site({ 'p.html': '<a href="/pr-preview/pr-7/civitas/">' })
		run(root)
		assert.equal(read('p.html'), '<a href="/civitas/">')
	})
})

describe('fails on a link it cannot move, when the preview holds the target', () => {
	const fails = (files, url) => {
		site(files)
		assert.deepEqual(run().failures.map((f) => f.url), [url])
	}

	it('in a bundled script', () => fails({ 'a.js': 'go("/repo/guide/")' }, '/repo/guide/'))
	it('in an inline script', () => fails({ 'p.html': '<script>go("/repo/guide/")</script>' }, '/repo/guide/'))
	it('a relative link that climbs out of the preview', () =>
		fails({ 'p.html': '<a href="../../guide/">' }, '../../guide/'))
	it('in a search result', () => {
		const fragment = gzipSync(`pagefind_dcd${JSON.stringify({ url: '/repo/guide/' })}`)
		fails({ 'pagefind/fragment/a.pf_fragment': fragment }, '/repo/guide/')
	})
	it('but not on a search result for a folder named like the repository', () => {
		const fragment = gzipSync(`pagefind_dcd${JSON.stringify({ url: '/repo/' })}`)
		site({ 'repo/index.html': '', 'pagefind/fragment/a.pf_fragment': fragment })
		assert.deepEqual(run().failures, [])
	})
	it('but not on the bare main base in a script', () => {
		site({ 'a.js': 'const production="/repo/"' })
		assert.deepEqual(run().failures, [])
	})
})
