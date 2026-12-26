import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('ensure-nojekyll.sh', import.meta.url))
const env = { ...process.env, GITHUB_TOKEN: '' }
const git = (cwd, ...args) =>
	execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
		cwd,
		encoding: 'utf8',
	}).trim()
const run = (remote) => execFileSync('bash', [script, remote], { env, encoding: 'utf8' })

function fixture(t) {
	const dir = mkdtempSync(join(tmpdir(), 'nojekyll-'))
	t.after(() => rmSync(dir, { recursive: true, force: true }))
	const remote = join(dir, 'remote.git')
	git(dir, 'init', '-q', '--bare', remote)
	return { dir, remote }
}

const files = (remote) => git(remote, 'ls-tree', '-r', '--name-only', 'gh-pages').split('\n')

test('creates gh-pages with .nojekyll when there is no branch', (t) => {
	const { remote } = fixture(t)
	assert.match(run(remote), /Added/)
	assert.deepEqual(files(remote), ['.nojekyll'])
})

test('adds .nojekyll to a branch without one and keeps its files', (t) => {
	const { dir, remote } = fixture(t)
	const work = join(dir, 'work')
	git(dir, 'init', '-q', work)
	writeFileSync(join(work, 'index.html'), 'site')
	git(work, 'add', 'index.html')
	git(work, 'commit', '-qm', 'site')
	git(work, 'push', '-q', remote, 'HEAD:refs/heads/gh-pages')
	assert.match(run(remote), /Added/)
	assert.deepEqual(files(remote), ['.nojekyll', 'index.html'])
})

test('pushes nothing when .nojekyll is there', (t) => {
	const { remote } = fixture(t)
	run(remote)
	const before = git(remote, 'rev-parse', 'gh-pages')
	assert.match(run(remote), /has \.nojekyll/)
	assert.equal(git(remote, 'rev-parse', 'gh-pages'), before)
})
