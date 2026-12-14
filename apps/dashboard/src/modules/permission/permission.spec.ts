import { ROLE, ROLE_ID } from '@app/microservice';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { DASHBOARD_ROLES } from '../../auth/auth.constant';
import { ROLES_KEY } from '../../auth/decorator/roles.decorator';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { PermissionController } from './permission.controller';
import { PermissionService } from './permission.service';

/**
 * Same reason as the other dashboard specs: the generated Prisma client is ESM
 * and has no jest mapper. Only its types are touched here. ts-jest hoists
 * this above the imports.
 */
jest.mock('@dashboard/prisma', () => ({ PrismaClient: class {} }), {
  virtual: true,
});

const row = (id: number, roleId: number | null) => ({
  id,
  action: 'read',
  subject: 'MerchantDetail',
  inverted: false,
  field: [],
  conditions: null,
  reason: null,
  roleId,
});

const caller = (role: ROLE): AuthInfoDto =>
  new AuthInfoDto({ userId: 50, profileId: 9, role });

/**
 * B17. `GET permissions/me` is the caller's own role's rows, for the menu.
 * `GET permissions` is unchanged until the frontend switches to it.
 */
describe('PermissionService.findMine (B17)', () => {
  let findMany: jest.Mock;
  let service: PermissionService;

  beforeEach(() => {
    findMany = jest.fn().mockResolvedValue([row(3, ROLE_ID.MERCHANT)]);
    service = new PermissionService({ permission: { findMany } } as never);
  });

  it.each(DASHBOARD_ROLES)(
    "asks for the %s role's rows only, live ones, in id order",
    async (role) => {
      await service.findMine(caller(role));

      expect(findMany).toHaveBeenCalledWith({
        where: { deletedAt: null, roleId: ROLE_ID[role] },
        orderBy: { id: 'asc' },
      });
    },
  );

  it('never asks for rows with no role, which are assigned to nobody', async () => {
    await service.findMine(caller(ROLE.AGENT));

    const [{ where }] = findMany.mock.calls[0] as [
      { where: { roleId: unknown } },
    ];
    expect(where.roleId).toBe(ROLE_ID.AGENT);
    expect(where.roleId).not.toBeNull();
  });

  it('answers the same shape as GET permissions', async () => {
    const [mine] = await service.findMine(caller(ROLE.MERCHANT));
    findMany.mockResolvedValue([row(3, ROLE_ID.MERCHANT)]);
    const [all] = await service.findAll();

    expect(mine).toEqual(all);
    expect(mine).toEqual({
      id: 3,
      action: 'read',
      subject: 'MerchantDetail',
      inverted: false,
      field: [],
      conditions: null,
      reason: null,
      roleId: ROLE_ID.MERCHANT,
    });
  });

  it('leaves GET permissions returning every row, as the menu still needs today', async () => {
    findMany.mockResolvedValue([row(1, ROLE_ID.ADMIN), row(2, null)]);

    const all = await service.findAll();

    expect(findMany).toHaveBeenCalledWith({
      where: { deletedAt: null },
      orderBy: { id: 'asc' },
    });
    expect(all.map((permission) => permission.id)).toEqual([1, 2]);
  });
});

describe('PermissionController routes (B17)', () => {
  let app: INestApplication;
  const findMine = jest.fn();
  const findAll = jest.fn();
  const findOneThrow = jest.fn();
  const signedIn = caller(ROLE.AGENT);
  const http = () =>
    request(app.getHttpServer() as Parameters<typeof request>[0]);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PermissionController],
      providers: [
        {
          provide: PermissionService,
          useValue: { findMine, findAll, findOneThrow },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    // Stands in for JwtStrategy, which puts the principal on the request.
    app.use((req: Request, _res: Response, next: NextFunction) => {
      (req as Request & { user: AuthInfoDto }).user = signedIn;
      next();
    });
    await app.init();
  });

  afterAll(() => app.close());

  beforeEach(() => {
    findMine.mockReset().mockResolvedValue([]);
    findAll.mockReset().mockResolvedValue([]);
    findOneThrow.mockReset().mockResolvedValue(row(7, null));
  });

  it("serves GET permissions/me from the caller's principal, not as an id", async () => {
    await http().get('/permissions/me').expect(200);

    expect(findMine).toHaveBeenCalledWith(signedIn);
    expect(findOneThrow).not.toHaveBeenCalled();
  });

  it('still serves GET permissions/:id and GET permissions', async () => {
    await http().get('/permissions/7').expect(200);
    await http().get('/permissions').expect(200);

    expect(findOneThrow).toHaveBeenCalledWith(7);
    expect(findAll).toHaveBeenCalledTimes(1);
    expect(findMine).not.toHaveBeenCalled();
  });

  it('keeps every dashboard role on all three routes for now', () => {
    expect(Reflect.getMetadata(ROLES_KEY, PermissionController)).toEqual(
      DASHBOARD_ROLES,
    );
    for (const handler of ['findAll', 'findMine', 'findOne'] as const) {
      expect(
        Reflect.getMetadata(ROLES_KEY, PermissionController.prototype[handler]),
      ).toBeUndefined();
    }
  });
});
