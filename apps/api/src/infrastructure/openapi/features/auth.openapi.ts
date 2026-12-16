import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import {
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  authResponseSchema,
  changePasswordSchema,
} from "../../../modules/auth/presentation/http/authSchema";

export function registerAuthRoutes(registry: OpenAPIRegistry): void {
  const invalid = { description: "Datos inválidos o incompletos" };
  registry.registerPath({
    method: "post",
    path: "/api/auth/register",
    tags: ["Auth"],
    summary: "Registrar nuevo usuario",
    description:
      "Registra la cuenta con DNI de ocho dígitos y contraseña e inicia una sesión.",
    request: {
      body: {
        required: true,
        content: {
          "application/json": {
            schema: registerSchema,
          },
        },
      },
    },
    responses: {
      201: {
        description: "Usuario registrado exitosamente",
        content: {
          "application/json": {
            schema: authResponseSchema,
          },
        },
      },
      400: invalid,
      409: {
        description: "El usuario ya existe",
      },
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/auth/login",
    tags: ["Auth"],
    summary: "Iniciar sesión",
    description:
      "Autentica con DNI y contraseña. Devuelve la cuenta y tokens de acceso y renovación, con vigencias predeterminadas de 15 minutos y 30 días.",
    request: {
      body: {
        required: true,
        content: {
          "application/json": {
            schema: loginSchema,
          },
        },
      },
    },
    responses: {
      200: {
        description: "Login exitoso",
        content: {
          "application/json": {
            schema: authResponseSchema,
          },
        },
      },
      400: invalid,
      401: {
        description: "Credenciales inválidas",
      },
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/auth/refresh",
    tags: ["Auth"],
    summary: "Refrescar token de acceso",
    description:
      "Consume el refresh token una sola vez. Devuelve la cuenta y dos tokens nuevos. El plazo de renovación vuelve a empezar (30 días por defecto).",
    request: {
      body: {
        required: true,
        content: {
          "application/json": {
            schema: refreshTokenSchema,
          },
        },
      },
    },
    responses: {
      200: {
        description: "Token refrescado exitosamente",
        content: {
          "application/json": {
            schema: authResponseSchema,
          },
        },
      },
      400: invalid,
      401: {
        description: "Refresh token inválido o expirado",
      },
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/auth/logout",
    tags: ["Auth"],
    summary: "Cerrar sesión",
    description: "Cierra la sesión del usuario eliminando el refresh token",
    request: {
      body: {
        required: true,
        content: {
          "application/json": {
            schema: refreshTokenSchema,
          },
        },
      },
    },
    responses: {
      204: {
        description: "Sesión cerrada exitosamente",
      },
      400: invalid,
    },
  });
  registry.registerPath({
    method: "post",
    path: "/api/auth/change-password",
    tags: ["Auth"],
    summary: "Cambiar contraseña y cerrar todas las sesiones de renovación",
    security: [{ bearerAuth: [] }],
    request: {
      body: {
        required: true,
        content: { "application/json": { schema: changePasswordSchema } },
      },
    },
    responses: {
      204: { description: "Contraseña actualizada" },
      400: invalid,
      401: { description: "Credenciales inválidas" },
    },
  });
}
