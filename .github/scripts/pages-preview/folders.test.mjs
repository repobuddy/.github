import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const run = (script, env, ...args) => {
	const path = fileURLToPath(new URL(script, import.meta.url))
	return spawnSync('bash', [path, ...args], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' })
}
const folders = (env) => run('folders.sh', { UMBRELLA: 'pr-preview', ...env })

test('a root deploy that names nothing keeps only the previews', () => {
	assert.equal(folders({ FOLDER: '', KEEP: '' }).stdout, 'pr-preview/\n')
})

test('a root deploy keeps the folders it names, on one line or on several', () => {
	for (const KEEP of ['next beta', 'next\nbeta\n', '  next\n\n  beta'])
		assert.equal(folders({ KEEP }).stdout, 'pr-preview/\n/next/\n/beta/\n')
})

test('a deploy to a folder has nothing to keep', () => {
	const { status, stdout } = folders({ FOLDER: 'next' })
	assert.deepEqual([status, stdout], [0, ''])
	assert.match(folders({ FOLDER: 'next', KEEP: 'beta' }).stderr, /deploy to the root/)
})

test('refuses a name that is not one folder, or is that of the previews', () => {
	for (const name of ['..', '.', '/next', 'next/', 'a/b', '*', '.git', '-x', 'a;b', 'pr-preview']) {
		assert.equal(folders({ FOLDER: name }).status, 1, `folder ${name}`)
		assert.equal(folders({ KEEP: `ok ${name}` }).status, 1, `keep-folders ${name}`)
	}
})

test('refuses the folder of the previews, however umbrella-dir is written', () => {
	for (const [UMBRELLA, name] of [
		['pr-preview/', 'pr-preview'],
		['./pr-preview', 'pr-preview'],
		['previews/x', 'previews'],
		['/previews/x/', 'previews'],
	]) {
		assert.match(folders({ UMBRELLA, FOLDER: name }).stderr, /holds the previews/, UMBRELLA)
		assert.match(folders({ UMBRELLA, KEEP: name }).stderr, /holds the previews/, UMBRELLA)
		assert.equal(folders({ UMBRELLA, FOLDER: 'x' }).status, 0, UMBRELLA)
		// What the deploy action gets is what it always got.
		assert.equal(folders({ UMBRELLA }).stdout, `${UMBRELLA}/\n`)
	}
})

test('the bases of a folder', () => {
	const base = (env) => run('base.sh', { OWNER: 'Acme', REPO: 'Acme/repo', FOLDER: 'next', ...env })
	assert.equal(base({}).stdout, 'folder=/repo/next/\nmain=/repo/\nowner-origin=https://acme.github.io\n')
	assert.match(base({ REPO: 'Acme/acme.github.io' }).stdout, /^folder=\/next\/\nmain=\/\n/)
	assert.match(base({ BASE_PATH: '/docs/', FOLDER: 'pr-preview/pr-7' }).stdout, /^folder=\/docs\/pr-preview\/pr-7\/\n/)
	assert.equal(base({ BASE_PATH: 'docs' }).status, 1)
})

test('adds noindex once, and leaves a robots tag that is there', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'noindex-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const own = '<head><meta name="robots" content="all"></head>'
	writeFileSync(join(dir, 'a.html'), '<html><head lang="en"><title>a</title></head></html>')
	writeFileSync(join(dir, 'b.html'), own)
	assert.match(run('noindex.sh', {}, dir).stdout, /to 1 pages/)
	assert.match(run('noindex.sh', {}, dir).stdout, /to 0 pages/)
	assert.match(readFileSync(join(dir, 'a.html'), 'utf8'), /<head lang="en"><meta name="robots" content="noindex"><title>/)
	assert.equal(readFileSync(join(dir, 'b.html'), 'utf8'), own)
})
