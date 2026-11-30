export class HttpError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
        readonly details?: { field: string; message: string }[],
    ) {
        super(message)
    }
}

export function unavailable() {
    return new HttpError(503, 'DATABASE_UNAVAILABLE', 'O banco de dados está indisponível')
}
