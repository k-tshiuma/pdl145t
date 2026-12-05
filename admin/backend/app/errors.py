class ApiError(Exception):
    """An error returned to the client as {success: false, error: {code, message}}."""

    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def not_found(entity):
    return ApiError(404, "NOT_FOUND", f"{entity} introuvable")


def forbidden(message="Accès refusé"):
    return ApiError(403, "AUTHORIZATION_ERROR", message)


def conflict(message):
    return ApiError(409, "CONFLICT", message)


def invalid(message):
    return ApiError(400, "VALIDATION_ERROR", message)
