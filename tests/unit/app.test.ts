import { gzipSync } from 'node:zlib'
import mongoose from 'mongoose'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app'
import { HttpError } from '../../src/errors'
import { createRateLimiter } from '../../src/middleware/rate-limit'
import { MenuRepository } from '../../src/services/menu'

const path = '/api/v1/menu'

function buildApp(recordHttpRequest?: Parameters<typeof createApp>[0]['recordHttpRequest']) {
    const repository = {
        create: vi.fn<MenuRepository['create']>().mockResolvedValue(8),
        list: vi.fn<MenuRepository['list']>().mockResolvedValue({ items: [] }),
        remove: vi.fn<MenuRepository['remove']>().mockResolvedValue(true),
    }
    const checkDatabase = vi.fn<() => Promise<void>>().mockResolvedValue()
    const app = createApp({ repository, rateLimiter: createRateLimiter(60_000, 100), checkDatabase, recordHttpRequest })
    return { http: request(app), repository, checkDatabase }
}

let api: ReturnType<typeof buildApp>
beforeEach(() => { api = buildApp() })
afterEach(() => vi.restoreAllMocks())

it('registra as respostas do menu com rotas estáveis e ignora os health checks', async () => {
    const recordHttpRequest = vi.fn()
    const observed = buildApp(recordHttpRequest)
    await observed.http.get('/health/ready').expect(200)
    await observed.http.delete(`${path}/42`).expect(200)
    await observed.http.get(`${path}?limit=0`).expect(400)
    await observed.http.post(path).type('json').send('{').expect(400)

    expect(recordHttpRequest.mock.calls).toEqual([
        [{ method: 'DELETE', route: `${path}/:id`, statusCode: 200, durationMs: expect.any(Number) }],
        [{ method: 'GET', route: path, statusCode: 400, durationMs: expect.any(Number) }],
        [{ method: 'POST', route: path, statusCode: 400, durationMs: expect.any(Number) }],
    ])
})

it('valida e normaliza a criação antes de chamar o repositório', async () => {
    await api.http.post(path).send({ name: '  TVs  ', relatedId: '12' }).expect(201, { id: '8' })
    expect(api.repository.create).toHaveBeenCalledWith({ name: 'TVs', relatedId: 12 })
    await api.http.post(path).send({ name: 'Cabos', relatedId: 9 }).expect(201)
    expect(api.repository.create).toHaveBeenLastCalledWith({ name: 'Cabos', relatedId: 9 })
    await api.http.post(path).send({ name: 'Raiz' }).expect(201)
    expect(api.repository.create).toHaveBeenLastCalledWith({ name: 'Raiz' })
})

it.each([
    { name: '' }, { name: '    ' }, { name: 'a'.repeat(121) }, { name: 8 },
    { name: { $ne: '' } }, { name: 'TV', relatedId: { $gt: 0 } },
    { name: 'TV', relatedId: 0 }, { name: 'TV', relatedId: '9007199254740992' },
    { name: 'TV', relatedId: true }, { name: 'TV', relatedId: null },
    { name: 'TV', 'parent.id': 1 }, { name: 'TV', $set: { name: 'Outro' } },
])('recusa corpo inválido %j', async body => {
    const response = await api.http.post(path).send(body).expect(400)
    expect(response.body.error).toMatchObject({ code: 'INVALID_REQUEST', details: expect.any(Array) })
    expect(api.repository.create).not.toHaveBeenCalled()
})

it('responde a erros de mídia e parsing com o formato comum', async () => {
    const invalid = await api.http.post(path).type('json').send('{').expect(400)
    expect(invalid.body.error.code).toBe('INVALID_JSON')
    const oversized = await api.http.post(path).send({ name: 'a'.repeat(17_000) }).expect(413)
    expect(oversized.body.error.code).toBe('PAYLOAD_TOO_LARGE')
    const text = await api.http.post(path).type('text').send('nome').expect(415)
    expect(text.body.error.code).toBe('UNSUPPORTED_BODY')
    const compressed = await api.http.post(path).type('json').set('Content-Encoding', 'gzip')
        .send(gzipSync('{"name":"TV"}')).expect(415)
    expect(compressed.body.error.code).toBe('UNSUPPORTED_BODY')
    expect(api.repository.create).not.toHaveBeenCalled()
})

it('lista o menu completo e mantém as páginas no formato de array', async () => {
    const full = await api.http.get(path).expect(200, [])
    expect(full.headers['x-content-type-options']).toBe('nosniff')
    expect(full.headers['x-powered-by']).toBeUndefined()
    expect(full.headers['cache-control']).toBe('no-store')
    expect(api.repository.list).toHaveBeenLastCalledWith(undefined)

    api.repository.list.mockResolvedValue({ items: [{ id: 9, name: 'TV', relatedId: null }], nextCursor: 9 })
    const page = await api.http.get(`${path}?limit=2&cursor=7`).expect(200, [{ id: '9', name: 'TV' }])
    expect(api.repository.list).toHaveBeenLastCalledWith({ limit: 2, after: 7 })
    expect(page.headers.link).toBe('<?limit=2&cursor=9>; rel="next"')
    await api.http.get(`${path}?cursor=9`).expect(200)
    expect(api.repository.list).toHaveBeenLastCalledWith({ limit: 25, after: 9 })
})

it.each(['limit=0', 'limit=101', 'limit=1&limit=2', 'cursor=1.2', 'cursor[%24gt]=1', 'foo=2'])('reprova a query %s', async query => {
    await api.http.get(`${path}?${query}`).expect(400)
    expect(api.repository.list).not.toHaveBeenCalled()
})

it('valida o identificador e serializa a exclusão', async () => {
    await api.http.delete(`${path}/x`).expect(400)
    await api.http.delete(`${path}/%`).expect(400)
    await api.http.delete(`${path}/3?extra=1`).expect(400)
    await api.http.delete(`${path}/3`).send({ id: 3 }).expect(400)
    expect(api.repository.remove).not.toHaveBeenCalled()
    await api.http.delete(`${path}/3`).expect(200, { id: '3' })
    expect(api.repository.remove).toHaveBeenCalledWith(3)
    api.repository.remove.mockResolvedValue(false)
    const missing = await api.http.delete(`${path}/4`).expect(404)
    expect(missing.body.error.code).toBe('MENU_NOT_FOUND')
})

it('responde a falhas esperadas e preserva detalhes internos', async () => {
    api.repository.create.mockRejectedValueOnce(new HttpError(409, 'NAME_ALREADY_EXISTS', 'Nome já cadastrado'))
    await api.http.post(path).send({ name: 'x' }).expect(409, { error: { code: 'NAME_ALREADY_EXISTS', message: 'Nome já cadastrado' } })
    api.repository.list.mockRejectedValueOnce(new mongoose.mongo.MongoNetworkError('conexão interna'))
    await api.http.get(path).expect(503, { error: { code: 'DATABASE_UNAVAILABLE', message: 'O banco de dados está indisponível' } })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    api.repository.list.mockRejectedValueOnce(new Error('token-interno'))
    await api.http.get(path).expect(500, { error: { code: 'INTERNAL_ERROR', message: 'Erro interno' } })
    await api.http.get('/qualquer').expect(404, { error: { code: 'ROUTE_NOT_FOUND', message: 'Rota não encontrada' } })
    await api.http.options(path).expect(404, { error: { code: 'ROUTE_NOT_FOUND', message: 'Rota não encontrada' } })
})

it.each([
    new mongoose.Error.MongooseServerSelectionError('sem primário'),
    Object.setPrototypeOf(new Error('sem servidor'), mongoose.mongo.MongoServerSelectionError.prototype),
    new mongoose.mongo.MongoNotConnectedError('sem conexão'),
    new mongoose.mongo.MongoCompatibilityError('Versão do servidor MongoDB incompatível'),
    new mongoose.mongo.MongoOperationTimeoutError('tempo esgotado'),
    Object.assign(new Error('pool ocupado'), { name: 'MongoWaitQueueTimeoutError' }),
])('converte indisponibilidade do MongoDB em 503: $name', async error => {
    api.repository.list.mockRejectedValueOnce(error)
    await api.http.get(path).expect(503, { error: { code: 'DATABASE_UNAVAILABLE', message: 'O banco de dados está indisponível' } })
})

it('mantém liveness disponível quando o banco fica fora do ar', async () => {
    await api.http.get('/health/ready?x=1').expect(400)
    expect(api.checkDatabase).not.toHaveBeenCalled()
    await api.http.get('/health/ready').expect(200, { status: 'ok' })
    api.checkDatabase.mockRejectedValue(new Error('offline'))
    await api.http.get('/health/ready').expect(503)
    await api.http.get('/health/live').expect(200, { status: 'ok' })
    await api.http.get('/health/live?x=1').expect(400)
})

describe('rate limit', () => {
    function limitedApp(trustProxy?: string[]) {
        return request(createApp({
            repository: { create: vi.fn(), remove: vi.fn(), list: vi.fn().mockResolvedValue({ items: [] }) },
            checkDatabase: vi.fn(),
            rateLimiter: createRateLimiter(60_000, 1),
            trustProxy,
        }))
    }

    it('retorna 429, Retry-After e os cabeçalhos de limite', async () => {
        const limited = limitedApp()
        await limited.get(path).expect(200)
        const blocked = await limited.get(path).expect(429)
        expect(blocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED')
        expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0)
        expect(blocked.headers.ratelimit).toContain('r=0')
        expect(blocked.headers['ratelimit-policy']).toContain('q=1')
        await limited.get('/health/live').expect(200)
    })

    it('mantém janelas independentes por IP e libera quando a janela vence', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        try {
            const start = Date.now()
            const limited = limitedApp(['loopback'])
            const from = (ip: string) => limited.get(path).set('X-Forwarded-For', ip)

            await from('192.0.2.10').expect(200)
            vi.setSystemTime(start + 59_000)
            await from('192.0.2.10').expect(429).expect('Retry-After', '1')
            await from('192.0.2.11').expect(200)

            vi.setSystemTime(start + 60_000)
            await from('192.0.2.10').expect(200)
            await from('192.0.2.11').expect(429)
        } finally {
            vi.useRealTimers()
        }
    })
})
