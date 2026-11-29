import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { PUBLIC_API_KEY } from './decorator/public.decorator';
import { ROLES_KEY } from './decorator/roles.decorator';

/**
 * Same reason as the other dashboard specs: the generated Prisma client is ESM
 * and has no jest mapper. Controllers only touch it through their services'
 * types and the enums their DTOs hand to class-validator and Swagger, so any
 * export resolving to a plain object is enough to load them.
 */
jest.mock(
  '@dashboard/prisma',
  () =>
    new Proxy({ __esModule: true, PrismaClient: class {} } as never, {
      get: (target: Record<string, unknown>, key: string) =>
        key in target ? target[key] : {},
    }),
  { virtual: true },
);

/**
 * Every dashboard route must say who may call it.
 *
 * `RolesGuard` lets any authenticated role through a route with no `@Roles()`.
 * That used to be most of the app: any logged-in MERCHANT could approve a
 * withdrawal or rewrite a merchant's fees. This test makes a route without a
 * role list a failure rather than a quiet default.
 *
 * A role list on the controller class counts for all of its routes. A
 * `@PublicApi()` route needs none.
 */
describe('@Roles() coverage', () => {
  /** Controllers that are deliberately open to any caller, or to anyone signed in. */
  const EXEMPT_CONTROLLERS = new Set([
    // POST login is @PublicApi(); POST auth-info echoes the caller's own token.
    'AuthController',
    // Infrastructure: a liveness probe and a version stub.
    'AppController',
    'HealthController',
  ]);

  const controllerFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((entry) => {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) return controllerFiles(path);
      return entry.endsWith('.controller.ts') ? [path] : [];
    });

  type Controller = { name: string; prototype: Record<string, unknown> };

  const controllers: Controller[] = controllerFiles(join(__dirname, '..'))
    .flatMap(
      (file) => Object.values(require(file) as Record<string, unknown>), // eslint-disable-line @typescript-eslint/no-require-imports
    )
    .filter(
      (value): value is Controller =>
        typeof value === 'function' &&
        Reflect.getMetadata(PATH_METADATA, value) !== undefined,
    );

  const routes = controllers.flatMap((controller) =>
    Object.getOwnPropertyNames(controller.prototype)
      .map((name) => ({ name, handler: controller.prototype[name] }))
      .filter(
        ({ handler }) =>
          typeof handler === 'function' &&
          Reflect.getMetadata(METHOD_METADATA, handler) !== undefined,
      )
      .map(({ name, handler }) => ({ controller, name, handler })),
  );

  it('finds the controllers it is meant to check', () => {
    // A guard on the guard: if discovery breaks, every check below passes
    // vacuously. On 2026-11-30 the dashboard had 19 controllers and 63 routes
    // (59 before the top-up and withdrawal writes); the floors sit below that
    // so adding a route never trips them.
    expect(controllers.length).toBeGreaterThanOrEqual(19);
    expect(routes.length).toBeGreaterThanOrEqual(60);
  });

  it('gives every non-public route a role list', () => {
    const missing = routes
      .filter(({ controller }) => !EXEMPT_CONTROLLERS.has(controller.name))
      .filter(({ controller, handler }) => {
        const isPublic =
          Reflect.getMetadata(PUBLIC_API_KEY, handler) === true ||
          Reflect.getMetadata(PUBLIC_API_KEY, controller) === true;
        const roles = (Reflect.getMetadata(ROLES_KEY, handler) ??
          Reflect.getMetadata(ROLES_KEY, controller)) as unknown[] | undefined;
        return !isPublic && !roles?.length;
      })
      .map(({ controller, name }) => `${controller.name}.${name}`);

    expect(missing).toEqual([]);
  });
});
