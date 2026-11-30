import { randomUUID } from 'node:crypto'
import mongoose, { Connection } from 'mongoose'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { createApp } from '../../src/app'
import { readConfig } from '../../src/config'
import { createRateLimiter } from '../../src/middleware/rate-limit'
import { MenuDocument } from '../../src/models/menu'
import { createMongoMenuRepository } from '../../src/repositories/mongo-menu'
import { MenuRepository } from '../../src/services/menu'

let connection: Connection | undefined
let repository: MenuRepository

beforeAll(async () => {
    const { TEST_MONGO_URL } = process.env
    if (!TEST_MONGO_URL) {
        throw new Error('Configure TEST_MONGO_URL ou use ./make-docker test')
    }
    connection = mongoose.createConnection(TEST_MONGO_URL, {
        dbName: `menu_test_${randomUUID().replaceAll('-', '')}`,
        serverSelectionTimeoutMS: 3_000,
        bufferCommands: false,
    })
    await connection.asPromise()
    repository = await createMongoMenuRepository(connection)
})

beforeEach(async () => {
    await connection!.model('Menu').deleteMany({})
})

afterAll(async () => {
    if (connection) {
        try {
            if (connection.readyState === 1) await connection.dropDatabase()
        } finally {
            await connection.close()
        }
    }
})

it('persiste um documento por item e expõe as duas direções de ModelRelations', async () => {
    const root = await repository.create({ name: 'Informática' })
    const child = await repository.create({ name: 'Cabos', relatedId: root })
    const model = connection!.model<MenuDocument>('Menu')
    expect(await model.countDocuments()).toBe(2)
    const parent = await model.findById(root).populate('submenus').lean()
    expect(parent).toMatchObject({ relatedId: null, submenus: [{ _id: child, name: 'Cabos' }] })
    const submenu = await model.findById(child).populate('relatedId').lean()
    expect(submenu).toMatchObject({ relatedId: { _id: root }, ancestors: [root] })
})

it('usa o índice único também em criações concorrentes e recusa pai ausente', async () => {
    const outcomes = await Promise.allSettled([
        repository.create({ name: 'Nome único' }),
        repository.create({ name: 'Nome único' }),
    ])
    expect(outcomes.filter(outcome => outcome.status === 'fulfilled')).toHaveLength(1)
    expect(outcomes).toContainEqual(expect.objectContaining({
        status: 'rejected', reason: expect.objectContaining({ status: 409, code: 'NAME_ALREADY_EXISTS' }),
    }))
    await expect(repository.create({ name: 'Sem pai', relatedId: Number.MAX_SAFE_INTEGER }))
        .rejects.toMatchObject({ status: 404, code: 'PARENT_NOT_FOUND' })
    expect((await repository.list()).items).toHaveLength(1)
    const root = (await repository.list()).items[0]!
    await expect(repository.create({ name: root.name, relatedId: root.id }))
        .rejects.toMatchObject({ status: 409 })
    expect(await connection!.model('Menu').findById(root.id).lean()).toMatchObject({ revision: 0 })
})

it('pagina raízes completas com cursor e recupera toda a árvore sem paginação', async () => {
    const roots = [] as number[]
    for (let index = 0; index < 3; index++) {
        roots.push(await repository.create({ name: `Raiz ${index}` }))
    }
    const [first, second, third] = roots as [number, number, number]
    const child = await repository.create({ name: 'Nível 1', relatedId: first })
    const grandchild = await repository.create({ name: 'Nível 2', relatedId: child })
    const otherChild = await repository.create({ name: 'Outro', relatedId: third })

    const page = await repository.list({ limit: 2 })
    expect(page.items.map(item => item.id)).toEqual([first, second, child, grandchild])
    expect(page.nextCursor).toBe(second)
    const next = await repository.list({ limit: 2, after: second })
    expect(next.items.map(item => item.id)).toEqual([third, otherChild])
    expect(next.nextCursor).toBeUndefined()
    expect(await repository.list({ limit: 2, after: third })).toEqual({ items: [] })
    expect((await repository.list()).items).toHaveLength(6)
})

it('limita a resposta a 10.000 itens, incluindo todos os descendentes', async () => {
    const menu = connection!.model<MenuDocument>('Menu').collection
    const item = (id: number, parent: number | null): MenuDocument => ({
        _id: id, name: `Menu ${id}`, relatedId: parent, ancestors: parent === null ? [] : [parent], revision: 0,
    })
    await menu.insertMany([item(1, null), ...Array.from({ length: 9_999 }, (_, index) => item(index + 2, 1))])
    const api = request(createApp({ repository, checkDatabase: async () => {}, rateLimiter: createRateLimiter(60_000, 20) }))
    const path = '/api/v1/menu'
    const full = await api.get(path).expect(200)
    expect(full.body[0].submenus).toHaveLength(9_999)

    await menu.insertOne(item(10_001, null))
    const overflow = await api.get(path).expect(409)
    expect(overflow.body.error.code).toBe('MENU_RESULT_TOO_LARGE')
    const firstPage = await api.get(`${path}?limit=1`).expect('Link', '<?limit=1&cursor=1>; rel="next"').expect(200)
    expect(firstPage.body[0].submenus).toHaveLength(9_999)

    await menu.insertOne(item(10_002, 1))
    const oversizedTree = await api.get(`${path}?limit=1`).expect(409)
    expect(oversizedTree.body.error.code).toBe('MENU_RESULT_TOO_LARGE')
    await api.get(`${path}?limit=1&cursor=1`).expect(200, [{ id: '10001', name: 'Menu 10001' }])
})

it('aplica o limite de profundidade configurado e permite remover um ramo antigo mais profundo', async () => {
    const { MAX_MENU_DEPTH: maxMenuDepth } = readConfig({ MAX_MENU_DEPTH: '4' })
    const menu = connection!.model<MenuDocument>('Menu').collection
    const item = (id: number): MenuDocument => ({
        _id: id, name: `Menu ${id}`, relatedId: id === 1 ? null : id - 1,
        ancestors: Array.from({ length: id - 1 }, (_, index) => index + 1), revision: 0,
    })
    await menu.insertMany(Array.from({ length: maxMenuDepth - 1 }, (_, index) => item(index + 1)))
    await connection!.model('MenuCounter').updateOne({ _id: 'menu' }, { value: maxMenuDepth - 1 })
    const limitedRepository = await createMongoMenuRepository(connection!, maxMenuDepth)
    const api = request(createApp({
        repository: limitedRepository, maxMenuDepth, checkDatabase: async () => {}, rateLimiter: createRateLimiter(60_000, 20),
    }))
    const path = '/api/v1/menu'

    await api.post(path).send({ name: 'Último nível', relatedId: maxMenuDepth - 1 })
        .expect(201, { id: String(maxMenuDepth) })
    await api.get(path).expect(200)
    const creation = await api.post(path).send({ name: 'Nível adicional', relatedId: maxMenuDepth }).expect(409)
    expect(creation.body.error).toEqual({ code: 'MENU_DEPTH_LIMIT_EXCEEDED', message: 'A árvore de menus excede o limite de 4 níveis' })
    expect(await menu.findOne({ _id: maxMenuDepth })).toMatchObject({ revision: 0 })

    const legacyId = maxMenuDepth + 1
    await menu.insertOne(item(legacyId))
    const listing = await api.get(path).expect(409)
    expect(listing.body.error).toEqual(creation.body.error)
    await api.delete(`${path}/${legacyId}`).expect(200, { id: String(legacyId) })
    await api.get(path).expect(200)
})

it('exclui uma subárvore sem afetar os demais ramos', async () => {
    const root = await repository.create({ name: 'Raiz' })
    const branch = await repository.create({ name: 'Ramo', relatedId: root })
    const sibling = await repository.create({ name: 'Irmão', relatedId: root })
    await repository.create({ name: 'Folha', relatedId: branch })

    expect(await repository.remove(branch)).toBe(true)
    expect(await repository.remove(branch)).toBe(false)
    expect((await repository.list()).items.map(item => item.id)).toEqual([root, sibling])
})

it('não deixa órfãos quando uma criação concorre com exclusão de ancestral', async () => {
    for (let attempt = 1; attempt <= 8; attempt++) {
        const root = await repository.create({ name: `Raiz ${attempt}` })
        const parent = await repository.create({ name: `Pai ${attempt}`, relatedId: root })
        const [creation, removal] = await Promise.allSettled([
            repository.create({ name: `Filho ${attempt}`, relatedId: parent }),
            repository.remove(root),
        ])
        expect(removal).toEqual({ status: 'fulfilled', value: true })
        if (creation.status === 'rejected') {
            expect(creation.reason).toMatchObject({ code: 'PARENT_NOT_FOUND' })
        }
        expect(await repository.list()).toEqual({ items: [] })
    }
})
