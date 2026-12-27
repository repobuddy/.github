// Keeps the links of a PR preview inside the preview. The pages-preview action runs it on the built site, and so
// does the pages-deploy action for a site it publishes into a folder, for which `preview` below means that folder.
//
//   node preview-links.mjs <built-dir> <preview-base> <main-base> <origin>
//   node preview-links.mjs apps/web/dist /repo/pr-preview/pr-7/ /repo/ https://owner.github.io
//
// A site generator applies the base to its own assets, but often not to links written in content, frontmatter
// or redirects. This moves those into the preview, in the built files, when the preview holds their target.
// It then reads the files again and fails when a link still leads to the main site although the preview holds
// its target. A link whose target the build does not hold (already broken, or another site on the same host)
// is left as written and listed. Relative links are never rewritten.
//
// A tag with the attribute `data-main-site` leads to the main site on purpose. It is left alone and not checked.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const URL_ATTRIBUTES = new Set([
	'href',
	'src',
	'poster',
	'action',
	'formaction',
	'data',
	'data-src',
	'data-href',
	'data-url',
	'component-url',
	'renderer-url',
	'before-hydration-url',
])
const SRCSET_ATTRIBUTES = new Set(['srcset', 'data-srcset', 'imagesrcset'])

// A comment, an element whose body is not markup, or a tag. Text between them is never touched.
const HTML =
	/<!--[\s\S]*?-->|(<(script|style|textarea)\b(?:[^>"']|"[^"]*"|'[^']*')*>)([\s\S]*?)(<\/\2\s*>)|<[a-zA-Z](?:[^>"']|"[^"]*"|'[^']*')*>/g
const ATTRIBUTE = /(\s)([^\s=/>"']+)(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/g
// A fenced code block (kept as is), a root-relative Markdown link, or a full URL.
const TEXT = /^[ \t]*(`{3,}|~{3,})[\s\S]*?^[ \t]*\1[`~]*[ \t]*$|(\]\()(\/[^)\s]*)|https?:\/\/[^\s)"'<>`\]]*[^\s)"'<>`\].,;:]/gm
const CSS_URL = /(url\(\s*["']?)([^"')\s]+)/g
const STRING = /(["'`])((?:https?:\/\/|\/)[^"'`\s\\]*)\1/g

/**
 * Calls `visit(url, where)` for each URL in the file and puts what it returns in its place. `where` is the tag
 * name in HTML, and `script` for a string in a script.
 */
function scan(path, content, visit) {
	const css = (text) => text.replace(CSS_URL, (_, head, url) => head + visit(url, 'css'))
	const script = (text) => text.replace(STRING, (_, quote, url) => quote + visit(url, 'script') + quote)
	const tag = (text) => {
		if (/\sdata-main-site(?=[\s=/>])/i.test(text)) return text
		const name = text.match(/^<([^\s/>]+)/)[1].toLowerCase()
		const meta = name === 'meta'
		const social = meta && /\b(?:property|name)\s*=\s*["']?(?:og:url|og:image|twitter:image)\b/i.test(text)
		return text.replace(ATTRIBUTE, (all, space, attribute, equals, double, single, bare) => {
			const value = double ?? single ?? bare
			const key = attribute.toLowerCase()
			let next = value
			if (meta) {
				if (key !== 'content') return all
				if (social) next = visit(value, name)
				else next = value.replace(/^(\s*\d+\s*;\s*url=)(.*)$/i, (_, head, url) => head + visit(url, name))
			} else if (URL_ATTRIBUTES.has(key)) next = visit(value, name)
			else if (SRCSET_ATTRIBUTES.has(key))
				next = value.replace(/(^|,)(\s*)([^\s,]+)/g, (_, comma, gap, url) => comma + gap + visit(url, name))
			else if (key === 'style') next = css(value)
			const quote = double !== undefined ? '"' : single !== undefined ? "'" : ''
			return next === value ? all : space + attribute + equals + quote + next + quote
		})
	}

	if (/\.html?$/.test(path))
		return content.replace(HTML, (all, open, element, body, close) => {
			if (all.startsWith('<!--')) return all
			if (!open) return tag(all)
			const inner = element === 'style' ? css(body) : element === 'script' ? script(body) : body
			return tag(open) + inner + close
		})
	if (path.endsWith('.css')) return css(content)
	if (/\.[cm]?js$/.test(path)) return script(content)
	if (/\.(json|webmanifest)$/.test(path))
		return content.replace(/"((?:https?:\/\/|\/)[^"\\\s]*)"/g, (_, url) => `"${visit(url, 'json')}"`)
	if (path.endsWith('.xml'))
		return content.replace(
			/(<(?:loc|link)>|\shref=")([^<"]+)/g,
			(_, head, url) => head + visit(url, 'xml'),
		)
	if (/\.(txt|md)$/.test(path))
		return content.replace(TEXT, (all, fence, head, url) => {
			if (fence) return all
			return head ? head + visit(url, 'text') : visit(all, 'text')
		})
	return content
}

const filesOf = (dir) =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory() ? filesOf(join(dir, entry.name)) : [join(dir, entry.name)],
	)

/**
 * @param {{ dir: string, base: string, mainBase: string, origin: string }} options `base` is the preview's base
 *   path and `mainBase` the main site's, both with a leading and a trailing slash.
 */
export function previewLinks({ dir, base, mainBase, origin }) {
	origin = origin.replace(/\/$/, '')
	// `pr-preview/`, so links to other previews are left alone. A folder directly below the main site has none.
	const umbrella = base.slice(mainBase.length).replace(/[^/]+\/$/, '')
	const isPreview = (path) => umbrella !== '' && path.startsWith(mainBase + umbrella)

	// Whether the preview serves `rest`, a path below its base. Pages serves `a.html` as `a`.
	const held = (rest) => {
		let path = rest.split(/[?#]/)[0]
		try {
			path = decodeURIComponent(path)
		} catch {}
		const file = join(dir, path).replace(/[\\/]$/, '')
		if (existsSync(file) && statSync(file).isFile()) return true
		return existsSync(join(file, 'index.html')) || (path !== '' && existsSync(`${file}.html`))
	}
	const isMainBase = (path) => mainBase !== '/' && path === mainBase.slice(0, -1)
	const belowMain = (path) => (isMainBase(path) ? '' : path.slice(mainBase.length))

	const move = (url, where) => {
		const full = url.startsWith(`${origin}/`)
		const path = full ? url.slice(origin.length) : url
		const head = full ? origin : ''
		if (!path.startsWith('/') || path.startsWith('//')) return url
		if (path.startsWith(base)) {
			// Starlight puts the base in front of a sidebar link, even one that names another site. Only a root
			// site can have meant a path outside its base by it.
			const rest = path.slice(base.length)
			return mainBase === '/' && where === 'a' && !held(rest) ? head + mainBase + rest : url
		}
		if (isPreview(path) || !(path.startsWith(mainBase) || isMainBase(path.split(/[?#]/)[0]))) return url
		const rest = belowMain(path)
		return held(rest) ? head + base + rest : url
	}

	const failures = []
	const notHeld = []
	let pages = 0
	let links = 0

	const check = (url, from, where) => {
		if (!url || /^[#?]/.test(url) || (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^https?:/i.test(url))) return
		let target
		try {
			target = new URL(url.replaceAll('&amp;', '&'), new URL(base + from, origin))
		} catch {
			return
		}
		if (target.origin !== origin) return
		const path = target.pathname
		// A root site's scripts hold `/x` strings that are not links to the site.
		if (where === 'script' && (mainBase === '/' || path === mainBase || isMainBase(path))) return
		links++
		const found = { url, from }
		if (path.startsWith(base)) {
			if (!held(path.slice(base.length)) && where !== 'script') notHeld.push(found)
		} else if (isPreview(path)) return
		else if ((path.startsWith(mainBase) || isMainBase(path)) && held(belowMain(path))) failures.push(found)
		else if (where !== 'script') notHeld.push(found)
	}

	const files = filesOf(dir).map((file) => [file, relative(dir, file).split('\\').join('/')])
	const rewritable = files.filter(([, path]) => !path.startsWith('pagefind/'))
	let changed = 0
	for (const [file, path] of rewritable) {
		// Scripts are only read: a string in one may not be a link.
		if (!/\.(html?|css|json|webmanifest|xml|txt|md)$/.test(path)) continue
		const content = readFileSync(file, 'utf8')
		const next = scan(path, content, (url, where) => (where === 'script' ? url : move(url, where)))
		if (next !== content) {
			writeFileSync(file, next)
			changed++
		}
	}
	for (const [file, path] of rewritable) {
		if (!/\.(html?|css|[cm]?js|json|webmanifest|xml|txt|md)$/.test(path)) continue
		if (/\.html?$/.test(path)) pages++
		scan(path, readFileSync(file, 'utf8'), (url, where) => {
			check(url, path, where)
			return url
		})
	}
	// Pagefind's result URLs are compressed and hashed, so they are checked and not rewritten. They are relative to
	// the built folder, and the search UI adds the base; one that carries the main base would leave the preview.
	for (const [file, path] of files) {
		if (mainBase === '/' || !path.endsWith('.pf_fragment')) continue
		const text = gunzipSync(readFileSync(file)).toString('utf8')
		const { url } = JSON.parse(text.slice(text.indexOf('{')))
		links++
		// A folder of the site may be named like the repository, so a URL the build holds as it stands is fine.
		if (held(url.replace(/^\//, '')) || !url.startsWith(mainBase) || url.startsWith(base)) continue
		if (held(belowMain(url))) failures.push({ url, from: path })
	}
	return { pages, links, changed, failures, notHeld }
}

function list(title, found) {
	const byUrl = new Map()
	for (const { url, from } of found) byUrl.set(url, [...(byUrl.get(url) ?? []), from])
	console.log(`${title}: ${byUrl.size}`)
	for (const [url, from] of [...byUrl].slice(0, 50)) console.log(`  ${url}  (${from.length}x, e.g. ${from[0]})`)
	if (byUrl.size > 50) console.log(`  and ${byUrl.size - 50} more`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const [dir, base, mainBase, origin] = process.argv.slice(2)
	if (!origin) {
		console.error('usage: preview-links.mjs <built-dir> <preview-base> <main-base> <origin>')
		process.exit(2)
	}
	const { pages, links, changed, failures, notHeld } = previewLinks({ dir, base, mainBase, origin })
	list('Not in this build (another site on this host, or already broken), left as written', notHeld)
	if (failures.length) list('::error::Links that still leave the preview', failures)
	console.log(`${base}: ${pages} pages, ${links} links to this host, ${changed} files rewritten, ${failures.length} wrong`)
	process.exit(failures.length ? 1 : 0)
}
