import { expect, it, vi } from 'vitest'
import { createMenuService, MenuRepository } from '../../src/services/menu'

it('consulta o repositório imediatamente para cada leitura concorrente da mesma página', async () => {
    const listing = { items: [] }
    const list = vi.fn<MenuRepository['list']>().mockResolvedValue(listing)
    const service = createMenuService({
        create: vi.fn(),
        remove: vi.fn(),
        list,
    })
    const page = { limit: 2, after: 1 }
    const first = service.list(page)
    const second = service.list(page)

    expect(list.mock.calls).toEqual([[page], [page]])
    expect(await Promise.all([first, second])).toEqual([listing, listing])
})
