import { Router } from 'express'
import { createMenuController } from '../controllers/menu'
import { notFound } from '../middleware/error-handler'
import { MenuService } from '../services/menu'

export function createMenuRouter(service: MenuService, maxMenuDepth: number) {
    const router = Router()
    const controller = createMenuController(service, maxMenuDepth)
    router.post('/', controller.create)
    router.delete('/:id', controller.remove)
    router.get('/', controller.list)
    router.use(notFound)
    return router
}
