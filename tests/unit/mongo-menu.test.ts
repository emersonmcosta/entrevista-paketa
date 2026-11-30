import type { Connection } from 'mongoose'
import { expect, it, vi } from 'vitest'
import { createMongoMenuRepository } from '../../src/repositories/mongo-menu'

function queryReturning(items: { _id: number; name: string; relatedId: number | null }[]) {
    return {
        sort: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue(items),
    }
}

it('limita as consultas de listagem completa e paginada no MongoDB', async () => {
    const root = { _id: 1, name: 'Raiz', relatedId: null }
    const child = { _id: 2, name: 'Filho', relatedId: 1 }
    const roots = queryReturning([root])
    const descendants = queryReturning([child])
    const full = queryReturning([root, child])
    const menu = { init: vi.fn(), find: vi.fn().mockReturnValueOnce(roots).mockReturnValueOnce(descendants).mockReturnValueOnce(full) }
    const counter = { init: vi.fn(), updateOne: vi.fn() }
    const connection = {
        model: vi.fn().mockReturnValueOnce(menu).mockReturnValueOnce(counter),
    } as unknown as Connection
    const repository = await createMongoMenuRepository(connection)

    const page = await repository.list({ limit: 1 })
    expect(page.items.map(({ id }) => id)).toEqual([1, 2])
    expect(roots.limit).toHaveBeenCalledWith(2)
    expect(descendants.limit).toHaveBeenCalledWith(10_000)

    expect((await repository.list()).items).toEqual(page.items)
    expect(full.limit).toHaveBeenCalledWith(10_001)
})
