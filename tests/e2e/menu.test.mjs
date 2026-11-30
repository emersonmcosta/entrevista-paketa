import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

const base = process.env.BASE_URL || 'http://127.0.0.1:8000'
const endpoint = new URL('/api/v1/menu', base)

async function jsonRequest(url, options = {}) {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(5_000) })
    return { response, data: await response.json() }
}

function create(body) {
    return jsonRequest(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
}

function remove(id) {
    return jsonRequest(`${endpoint}/${id}`, { method: 'DELETE' })
}

test('cria, consulta e exclui uma árvore pela API em execução', async () => {
    const prefix = `E2E ${randomUUID()}`
    const roots = []
    try {
        const health = await jsonRequest(new URL('/health/ready', base))
        assert.equal(health.response.status, 200)
        const root = await create({ name: prefix })
        assert.equal(root.response.status, 201, JSON.stringify(root.data))
        const rootId = root.data.id
        assert.match(rootId, /^[1-9]\d*$/)
        roots.push(rootId)

        const child = await create({ name: `${prefix} filho`, relatedId: Number(rootId) })
        assert.equal(child.response.status, 201)
        const grandchild = await create({ name: `${prefix} neto`, relatedId: child.data.id })
        assert.equal(grandchild.response.status, 201)
        const duplicate = await create({ name: prefix })
        assert.equal(duplicate.response.status, 409)
        const other = await create({ name: `${prefix} outro` })
        assert.equal(other.response.status, 201)
        roots.push(other.data.id)

        const expected = {
            id: rootId, name: prefix, submenus: [{
                id: child.data.id, name: `${prefix} filho`, submenus: [{
                    id: grandchild.data.id, name: `${prefix} neto`,
                }],
            }],
        }
        const full = await jsonRequest(endpoint)
        assert.equal(full.response.status, 200)
        assert.deepEqual(full.data.find(item => item.id === rootId), expected)
        const cursor = Number(rootId) - 1
        const page = await jsonRequest(`${endpoint}?limit=1${cursor > 0 ? `&cursor=${cursor}` : ''}`)
        assert.equal(page.response.status, 200)
        assert.deepEqual(page.data, [expected])
        const nextLink = page.response.headers.get('link').match(/^<([^>]+)>; rel="next"$/)[1]
        const nextPage = await jsonRequest(new URL(nextLink, endpoint))
        assert.equal(nextPage.response.status, 200)
        assert.equal(nextPage.data.length, 1)
        assert.ok(Number(nextPage.data[0].id) > Number(rootId))

        const removed = await remove(rootId)
        assert.equal(removed.response.status, 200)
        assert.deepEqual(removed.data, { id: rootId })
        roots.shift()
        assert.equal((await remove(grandchild.data.id)).response.status, 404)
        assert.equal((await create({ name: `${prefix} órfão`, relatedId: rootId })).response.status, 404)
        const after = await jsonRequest(endpoint)
        assert.equal(after.response.status, 200)
        assert.ok(!after.data.some(item => item.id === rootId))
        assert.ok(after.data.some(item => item.id === other.data.id))
    } finally {
        for (const id of roots) await remove(id)
    }
})
