import { Request, Response } from 'express'
import { menuIdResource, menuTreeResource } from '../resources/menu'
import { MenuService } from '../services/menu'
import { validateCreateMenu, validateDeleteMenu, validateListMenu } from '../validation/menu'

export function createMenuController(service: MenuService, maxMenuDepth: number) {
    return {
        async create(request: Request, response: Response) {
            const { body } = validateCreateMenu(request)
            return menuIdResource(response, 201, await service.create(body))
        },
        async remove(request: Request, response: Response) {
            const { params } = validateDeleteMenu(request)
            return menuIdResource(response, 200, await service.remove(params.id))
        },
        async list(request: Request, response: Response) {
            const { query } = validateListMenu(request)
            const limit = query.limit ?? (query.cursor === undefined ? undefined : 25)
            const page = limit === undefined ? undefined : { limit, after: query.cursor }
            const listing = await service.list(page)
            return menuTreeResource(response, listing, limit, maxMenuDepth)
        },
    }
}
