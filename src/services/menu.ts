import { HttpError } from '../errors'

export const maxMenuResponseItems = 10_000
export const defaultMaxMenuDepth = 256

export function menuDepthExceeded(maxMenuDepth: number) {
    const unit = maxMenuDepth === 1 ? 'nível' : 'níveis'
    return new HttpError(409, 'MENU_DEPTH_LIMIT_EXCEEDED', `A árvore de menus excede o limite de ${maxMenuDepth} ${unit}`)
}

export type CreateMenu = { name: string; relatedId?: number }
export type MenuItem = { id: number; name: string; relatedId: number | null }
export type Page = { limit: number; after?: number }
export type MenuListing = { items: MenuItem[]; nextCursor?: number }

export interface MenuRepository {
    create(input: CreateMenu): Promise<number>
    remove(id: number): Promise<boolean>
    list(page?: Page): Promise<MenuListing>
}

export function createMenuService(repository: MenuRepository) {
    return {
        create: (input: CreateMenu) => repository.create(input),
        list: (page?: Page) => repository.list(page),
        async remove(id: number) {
            if (!await repository.remove(id)) {
                throw new HttpError(404, 'MENU_NOT_FOUND', 'Item de menu não encontrado')
            }
            return id
        },
    }
}

export type MenuService = ReturnType<typeof createMenuService>
