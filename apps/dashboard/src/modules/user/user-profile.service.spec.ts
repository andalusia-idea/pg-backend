import { ROLE, UNSET_PASSWORD } from '@app/microservice';
import { ArgumentMetadata } from '@nestjs/common';
import { AuthHelper } from '../../auth/auth.helper';
import { AuthInfoDto } from '../../auth/dto/auth-info.dto';
import { InvalidRequestException } from '../../shared/exception/invalid-request.exception';
import { ResponseException } from '../../shared/exception/response.exception';
import { CustomValidationPipe } from '../../shared/pipe';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import {
  selfServicePasswordMinLength,
  UserProfileService,
} from './user-profile.service';

/**
 * The generated Prisma client cannot be loaded from a spec (ESM reading
 * `import.meta.url`, behind a path alias jest has no mapper for), and this
 * service reads nothing from it at runtime.
 */
jest.mock('@dashboard/prisma', () => ({ PrismaClient: class {}, Prisma: {} }), {
  virtual: true,
});

type Row = Record<string, unknown> & { deletedAt: Date | null };

/** Whether `row` satisfies a Prisma `where` made only of equalities. */
const matches = (row: Row, where: Record<string, unknown>) =>
  Object.entries(where).every(([key, value]) => row[key] === value);

const pick = (row: Row, select?: Record<string, boolean>) =>
  select
    ? Object.fromEntries(Object.keys(select).map((key) => [key, row[key]]))
    : { ...row };

/** The handful of Prisma calls the service makes, over in-memory tables. */
function fakeDatabase(tables: Record<string, Row[]>) {
  const model = (name: string) => ({
    findFirst: jest.fn(
      ({
        where,
        select,
      }: {
        where: Record<string, unknown>;
        select?: Record<string, boolean>;
      }) => {
        const row = tables[name].find((r) => matches(r, where));
        return Promise.resolve(row ? pick(row, select) : null);
      },
    ),
    update: jest.fn(
      ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const row = tables[name].find((r) => matches(r, where));
        if (!row) throw new Error(`no ${name} row for update`);
        Object.assign(row, data);
        return Promise.resolve({ ...row });
      },
    ),
    updateMany: jest.fn(
      ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const rows = tables[name].filter((r) => matches(r, where));
        rows.forEach((r) => Object.assign(r, data));
        return Promise.resolve({ count: rows.length });
      },
    ),
  });

  const db = {
    tables,
    user: model('user'),
    adminDetail: model('adminDetail'),
    agentDetail: model('agentDetail'),
    merchantDetail: model('merchantDetail'),
    $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) =>
    fn(db),
  );
  return db;
}

/**
 * The caller's own profile edit and password change (B11, D36), against a
 * faked database.
 *
 * Pins the contract the frontend is built to: a wrong current password is a
 * 422 and never a 401, a name-only save works, SUPER_ADMIN and ADMIN can't go
 * under 16, and both routes touch the caller's own rows only.
 */
describe('UserProfileService', () => {
  const OLD_PASSWORD = 'old-password-1234567';
  const NEW_PASSWORD = 'new-password-1234567';

  const SUPER_ADMIN_ID = 21;
  const ADMIN_ID = 30;
  const AGENT_ID = 40;
  const MERCHANT_ID = 50;
  const OTHER_ID = 60;

  const as = (role: ROLE, userId: number) =>
    new AuthInfoDto({ userId, profileId: 1, role });

  /** The status, code and fields an `ApiError` carries. */
  const failureOf = async (promise: Promise<unknown>) => {
    const error: unknown = await promise.then(
      () => undefined,
      (e: unknown) => e,
    );
    if (
      error instanceof ResponseException ||
      error instanceof InvalidRequestException
    ) {
      const dto = error.getResponseDto();
      return {
        statusCode: dto.statusCode,
        code: dto.error?.code,
        fields: dto.error?.fields as Record<string, string> | undefined,
      };
    }
    throw new Error(`expected an ApiError, got ${String(error)}`);
  };

  let oldHash: string;
  let master: ReturnType<typeof fakeDatabase>;
  let slave: ReturnType<typeof fakeDatabase>;
  let service: UserProfileService;

  beforeAll(async () => {
    oldHash = await AuthHelper.hashPassword(OLD_PASSWORD);
  });

  const seed = () => ({
    user: [
      { id: SUPER_ADMIN_ID, email: 'superadmin@pg.id', password: oldHash },
      { id: ADMIN_ID, email: 'admin@pg.id', password: oldHash },
      { id: AGENT_ID, email: 'agent@pg.id', password: oldHash },
      { id: MERCHANT_ID, email: 'merchant@pg.id', password: oldHash },
      { id: OTHER_ID, email: 'taken@pg.id', password: oldHash },
    ].map((row) => ({ ...row, deletedAt: null })),
    adminDetail: [
      { id: 1, userId: SUPER_ADMIN_ID, fullname: 'Super Admin' },
      { id: 2, userId: ADMIN_ID, fullname: 'Admin' },
    ].map((row) => ({
      ...row,
      address: 'Jakarta',
      phone: '0811',
      deletedAt: null,
    })),
    agentDetail: [
      {
        id: 3,
        userId: AGENT_ID,
        fullname: 'Agent',
        address: 'Bandung',
        phone: '0812',
        bankCode: '014',
        bankName: 'BCA',
        accountNumber: '1234567890',
        accountHolderName: 'Agent',
        deletedAt: null,
      },
    ],
    merchantDetail: [
      {
        id: 4,
        userId: MERCHANT_ID,
        businessName: 'Toko Lama',
        npwp: '01.234.567.8-901.000',
        address: 'Surabaya',
        bankCode: '014',
        bankName: 'BCA',
        accountNumber: '1234567890',
        accountHolderName: 'Merchant',
        deletedAt: null,
      },
    ],
  });

  beforeEach(() => {
    master = fakeDatabase(seed());
    slave = fakeDatabase(seed());
    service = new UserProfileService(slave as never, master as never);
  });

  const userRow = (db: ReturnType<typeof fakeDatabase>, id: number) =>
    db.tables.user.find((row) => row.id === id) as Row & { password: string };

  describe('selfServicePasswordMinLength', () => {
    it('holds SUPER_ADMIN and ADMIN to 16, AGENT and MERCHANT to 8', () => {
      expect(selfServicePasswordMinLength(ROLE.SUPER_ADMIN)).toBe(16);
      expect(selfServicePasswordMinLength(ROLE.ADMIN)).toBe(16);
      expect(selfServicePasswordMinLength(ROLE.AGENT)).toBe(8);
      expect(selfServicePasswordMinLength(ROLE.MERCHANT)).toBe(8);
    });
  });

  describe('changePassword', () => {
    it('stores a hash of the new password on the caller row, given the right current one', async () => {
      await service.changePassword(as(ROLE.MERCHANT, MERCHANT_ID), {
        currentPassword: OLD_PASSWORD,
        newPassword: NEW_PASSWORD,
      });

      const stored = userRow(master, MERCHANT_ID).password;
      expect(stored).not.toBe(NEW_PASSWORD);
      expect(await AuthHelper.verifyPassword(stored, NEW_PASSWORD)).toBe(true);
      expect(await AuthHelper.verifyPassword(stored, OLD_PASSWORD)).toBe(false);
      // Nobody else's row moved.
      expect(userRow(master, OTHER_ID).password).toBe(oldHash);
      // The write is conditional on the hash that was checked.
      expect(master.user.updateMany).toHaveBeenCalledWith({
        where: { id: MERCHANT_ID, deletedAt: null, password: oldHash },
        data: { password: stored },
      });
    });

    it('answers a wrong current password with a 422 on currentPassword, never a 401', async () => {
      const failure = await failureOf(
        service.changePassword(as(ROLE.AGENT, AGENT_ID), {
          currentPassword: 'not-the-password',
          newPassword: NEW_PASSWORD,
        }),
      );

      expect(failure).toEqual({
        statusCode: 422,
        code: 'VALIDATION_FAILED',
        fields: { currentPassword: 'currentPassword does not match' },
      });
      expect(userRow(master, AGENT_ID).password).toBe(oldHash);
    });

    it.each([ROLE.SUPER_ADMIN, ROLE.ADMIN])(
      'refuses %s a new password under 16, before reading anything',
      async (role) => {
        const userId = role === ROLE.SUPER_ADMIN ? SUPER_ADMIN_ID : ADMIN_ID;
        const failure = await failureOf(
          service.changePassword(as(role, userId), {
            currentPassword: OLD_PASSWORD,
            newPassword: 'x'.repeat(15),
          }),
        );

        expect(failure).toEqual({
          statusCode: 422,
          code: 'VALIDATION_FAILED',
          fields: {
            newPassword:
              'newPassword must be longer than or equal to 16 characters',
          },
        });
        expect(master.user.findFirst).not.toHaveBeenCalled();
      },
    );

    it('lets SUPER_ADMIN set exactly 16, and AGENT and MERCHANT exactly 8', async () => {
      await service.changePassword(as(ROLE.SUPER_ADMIN, SUPER_ADMIN_ID), {
        currentPassword: OLD_PASSWORD,
        newPassword: 's'.repeat(16),
      });
      await service.changePassword(as(ROLE.AGENT, AGENT_ID), {
        currentPassword: OLD_PASSWORD,
        newPassword: 'a'.repeat(8),
      });
      await service.changePassword(as(ROLE.MERCHANT, MERCHANT_ID), {
        currentPassword: OLD_PASSWORD,
        newPassword: 'm'.repeat(8),
      });

      expect(
        await AuthHelper.verifyPassword(
          userRow(master, SUPER_ADMIN_ID).password,
          's'.repeat(16),
        ),
      ).toBe(true);
      expect(master.user.updateMany).toHaveBeenCalledTimes(3);
    });

    it('refuses a named principal still on its provisioning password with a 409', async () => {
      userRow(master, SUPER_ADMIN_ID).password = UNSET_PASSWORD;

      const failure = await failureOf(
        service.changePassword(as(ROLE.SUPER_ADMIN, SUPER_ADMIN_ID), {
          currentPassword: 'the-provisioning-password',
          newPassword: NEW_PASSWORD,
        }),
      );

      expect(failure).toMatchObject({ statusCode: 409, code: 'CONFLICT' });
      expect(userRow(master, SUPER_ADMIN_ID).password).toBe(UNSET_PASSWORD);
      expect(master.user.updateMany).not.toHaveBeenCalled();
    });

    it('answers 409 when the password changed between the check and the write', async () => {
      // A SUPER_ADMIN reset lands while this request is hashing.
      master.user.updateMany.mockResolvedValueOnce({ count: 0 });

      const failure = await failureOf(
        service.changePassword(as(ROLE.MERCHANT, MERCHANT_ID), {
          currentPassword: OLD_PASSWORD,
          newPassword: NEW_PASSWORD,
        }),
      );

      expect(failure).toMatchObject({ statusCode: 409, code: 'CONFLICT' });
    });

    it('answers 404 for a caller whose user row is gone', async () => {
      userRow(master, MERCHANT_ID).deletedAt = new Date();

      const failure = await failureOf(
        service.changePassword(as(ROLE.MERCHANT, MERCHANT_ID), {
          currentPassword: OLD_PASSWORD,
          newPassword: NEW_PASSWORD,
        }),
      );

      expect(failure).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    });
  });

  describe('updateProfile', () => {
    it('saves a name-only change without touching the user row', async () => {
      const profile = await service.updateProfile(
        as(ROLE.MERCHANT, MERCHANT_ID),
        { name: 'Toko Baru', email: 'merchant@pg.id' },
      );

      expect(profile).toMatchObject({
        userId: MERCHANT_ID,
        profileId: 4,
        email: 'merchant@pg.id',
        admin: null,
        agent: null,
        merchant: { businessName: 'Toko Baru' },
      });
      expect(master.user.update).not.toHaveBeenCalled();
      // The unchanged email is not looked up, so the caller's own row can't
      // trip the uniqueness check.
      expect(master.user.findFirst).not.toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: 'merchant@pg.id' } }),
      );
    });

    it('writes a new email, and fullname for an admin', async () => {
      const profile = await service.updateProfile(as(ROLE.ADMIN, ADMIN_ID), {
        name: 'Admin Baru',
        email: 'admin.baru@pg.id',
      });

      expect(userRow(master, ADMIN_ID).email).toBe('admin.baru@pg.id');
      expect(profile).toMatchObject({
        email: 'admin.baru@pg.id',
        admin: { fullname: 'Admin Baru' },
      });
    });

    it('writes fullname on the AdminDetail row for SUPER_ADMIN', async () => {
      const profile = await service.updateProfile(
        as(ROLE.SUPER_ADMIN, SUPER_ADMIN_ID),
        { name: 'Pemilik', email: 'superadmin@pg.id' },
      );

      expect(profile.admin).toMatchObject({ fullname: 'Pemilik' });
      expect(master.adminDetail.updateMany).toHaveBeenCalledWith({
        where: { userId: SUPER_ADMIN_ID, deletedAt: null },
        data: { fullname: 'Pemilik' },
      });
    });

    it('writes fullname on the AgentDetail row for an agent', async () => {
      const profile = await service.updateProfile(as(ROLE.AGENT, AGENT_ID), {
        name: 'Agen Baru',
        email: 'agent@pg.id',
      });

      expect(profile.agent).toMatchObject({ fullname: 'Agen Baru' });
      expect(master.merchantDetail.updateMany).not.toHaveBeenCalled();
      expect(master.adminDetail.updateMany).not.toHaveBeenCalled();
    });

    it('refuses an email another user holds with a 422 on email, writing nothing', async () => {
      const failure = await failureOf(
        service.updateProfile(as(ROLE.MERCHANT, MERCHANT_ID), {
          name: 'Toko Baru',
          email: 'taken@pg.id',
        }),
      );

      expect(failure).toEqual({
        statusCode: 422,
        code: 'VALIDATION_FAILED',
        fields: { email: 'email is already registered' },
      });
      expect(master.user.update).not.toHaveBeenCalled();
      expect(master.merchantDetail.updateMany).not.toHaveBeenCalled();
    });

    it('refuses an email held by a deleted user too, since the unique index covers it', async () => {
      userRow(master, OTHER_ID).deletedAt = new Date();

      const failure = await failureOf(
        service.updateProfile(as(ROLE.MERCHANT, MERCHANT_ID), {
          name: 'Toko Baru',
          email: 'taken@pg.id',
        }),
      );

      expect(failure).toMatchObject({ statusCode: 422 });
    });

    it('answers 404 when the caller has no detail row', async () => {
      master.tables.agentDetail[0].deletedAt = new Date();

      const failure = await failureOf(
        service.updateProfile(as(ROLE.AGENT, AGENT_ID), {
          name: 'Agen Baru',
          email: 'agent@pg.id',
        }),
      );

      expect(failure).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    });

    it('answers the saved profile from the primary, not the replica', async () => {
      const profile = await service.updateProfile(
        as(ROLE.MERCHANT, MERCHANT_ID),
        { name: 'Toko Baru', email: 'merchant.baru@pg.id' },
      );

      expect(profile.email).toBe('merchant.baru@pg.id');
      expect(slave.user.findFirst).not.toHaveBeenCalled();
      expect(slave.merchantDetail.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('request bodies, through the app validation pipe', () => {
    const pipe = new CustomValidationPipe();

    /** The `fields` map of the 422, or the parsed body when it passed. */
    const parse = async (
      metatype: ArgumentMetadata['metatype'],
      body: unknown,
    ) => {
      try {
        return {
          dto: (await pipe.transform(body, {
            type: 'body',
            metatype,
          })) as Record<string, unknown>,
        };
      } catch (error) {
        if (!(error instanceof InvalidRequestException)) throw error;
        return {
          fields: error.getResponseDto().error?.fields as Record<
            string,
            string
          >,
        };
      }
    };

    it('ChangePasswordDto: requires currentPassword and 8 characters of newPassword', async () => {
      expect(
        (await parse(ChangePasswordDto, { newPassword: 'x'.repeat(8) })).fields,
      ).toHaveProperty('currentPassword');
      expect(
        (
          await parse(ChangePasswordDto, {
            currentPassword: 'a',
            newPassword: 'x'.repeat(7),
          })
        ).fields,
      ).toHaveProperty('newPassword');
      expect(
        (
          await parse(ChangePasswordDto, {
            currentPassword: 'a',
            newPassword: 'x'.repeat(8),
          })
        ).dto,
      ).toEqual({ currentPassword: 'a', newPassword: 'x'.repeat(8) });
    });

    it('UpdateProfileDto: a name and a valid email, nothing else kept', async () => {
      expect(
        (
          await parse(UpdateProfileDto, {
            name: 'Toko',
            email: 'toko@pg.id',
            phone: '0811',
          })
        ).dto,
      ).toEqual({ name: 'Toko', email: 'toko@pg.id' });

      expect(
        (await parse(UpdateProfileDto, { name: 'Toko', email: 'not-an-email' }))
          .fields,
      ).toHaveProperty('email');
      expect(
        (await parse(UpdateProfileDto, { name: '', email: 'toko@pg.id' }))
          .fields,
      ).toHaveProperty('name');
      expect(
        (
          await parse(UpdateProfileDto, {
            name: 'x'.repeat(101),
            email: 'toko@pg.id',
          })
        ).fields,
      ).toHaveProperty('name');
    });
  });
});
