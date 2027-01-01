import { PrismaClientKnownRequestError } from '@prisma/client/runtime/client';
import { AppError, RequestCancelledError } from '../common/errors/app-error';
import type { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import type { PasswordService } from './password/password.service';

const DTO = {
  account: 'player@example.test',
  password: 'correct horse battery',
  name: '王小明',
};
const HASH = '$argon2id$FAKE_HASH';
const MEMBER_ID = 'member-id';
const SIGNAL = new AbortController().signal;

/** Prisma 7.10.1 driver adapter 實際回報的結構。 */
function uniqueError(constraint?: Record<string, unknown>) {
  return new PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: '7.10.1',
    meta: {
      modelName: 'Member',
      driverAdapterError: {
        name: 'DriverAdapterError',
        cause: {
          originalCode: '23505',
          kind: 'UniqueConstraintViolation',
          constraint,
        },
      },
    },
  });
}

/** 取得第一次呼叫的參數。 */
function firstArgument(mock: jest.Mock): Record<string, unknown> {
  const [argument] = mock.mock.calls[0] as unknown[];
  return argument as Record<string, unknown>;
}

describe('AuthService', () => {
  const findMember = jest.fn();
  const transaction = jest.fn();
  const hash = jest.fn();
  const assertNotWeak = jest.fn();
  const tx = {
    role: { findUnique: jest.fn() },
    member: { create: jest.fn() },
    roleGrant: { create: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  let service: AuthService;

  beforeEach(() => {
    jest.resetAllMocks();
    findMember.mockResolvedValue(null);
    hash.mockResolvedValue(HASH);
    transaction.mockImplementation((run: (client: typeof tx) => unknown) =>
      run(tx),
    );
    tx.role.findUnique.mockResolvedValue({ roleId: 'role-id', code: 'PLAYER' });
    tx.member.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) => {
        const { passwordHash, ...member } = data;
        expect(passwordHash).toBe(HASH);
        return Promise.resolve({ memberId: MEMBER_ID, ...member });
      },
    );
    tx.roleGrant.create.mockResolvedValue({ grantId: 'grant-id' });
    service = new AuthService(
      {
        member: { findUnique: findMember },
        $transaction: transaction,
      } as unknown as PrismaService,
      { hash, assertNotWeak } as unknown as PasswordService,
    );
  });

  it('U1 should create an ACTIVE member with the PLAYER role', async () => {
    await service.register(DTO, SIGNAL);

    expect(tx.role.findUnique).toHaveBeenCalledWith({
      where: { code: 'PLAYER' },
    });
    expect(firstArgument(tx.member.create)).toMatchObject({
      data: {
        account: DTO.account,
        name: DTO.name,
        passwordHash: HASH,
        status: 'ACTIVE',
      },
      omit: { passwordHash: true },
    });
    expect(firstArgument(tx.roleGrant.create)).toMatchObject({
      data: { memberId: MEMBER_ID, roleId: 'role-id', status: 'ACTIVE' },
    });
  });

  it('should hash before the transaction starts', async () => {
    await service.register(DTO, SIGNAL);

    expect(hash).toHaveBeenCalledWith(DTO.password, SIGNAL);
    expect(hash.mock.invocationCallOrder[0]).toBeLessThan(
      transaction.mock.invocationCallOrder[0],
    );
  });

  it('U2 should not hash when the account already exists', async () => {
    findMember.mockResolvedValue({ memberId: 'other' });

    await expect(service.register(DTO, SIGNAL)).rejects.toEqual(
      new AppError('ACCOUNT_ALREADY_EXISTS'),
    );
    expect(hash).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('should not query or hash a weak password', async () => {
    assertNotWeak.mockImplementation(() => {
      throw new AppError('VALIDATION_ERROR');
    });

    await expect(service.register(DTO, SIGNAL)).rejects.toThrow(AppError);
    expect(findMember).not.toHaveBeenCalled();
    expect(hash).not.toHaveBeenCalled();
  });

  it('U3 should turn a members_account_key conflict into 409', async () => {
    tx.member.create.mockRejectedValue(
      uniqueError({ index: 'members_account_key' }),
    );

    await expect(service.register(DTO, SIGNAL)).rejects.toEqual(
      new AppError('ACCOUNT_ALREADY_EXISTS'),
    );
  });

  it.each([
    ['another index', { index: 'role_grants_active_member_role_uq' }],
    ['the primary key', { index: 'members_pkey' }],
    ['a similar name', { index: 'members_account_key2' }],
    ['only the fields', { fields: ['account'] }],
    ['no constraint', undefined],
  ])('U4 should not treat %s as a duplicate', async (_name, constraint) => {
    const error = uniqueError(constraint);
    tx.member.create.mockRejectedValue(error);

    await expect(service.register(DTO, SIGNAL)).rejects.toBe(error);
  });

  it('U5 should not create a member without the PLAYER role', async () => {
    tx.role.findUnique.mockResolvedValue(null);

    await expect(service.register(DTO, SIGNAL)).rejects.toEqual(
      new AppError('ROLE_NOT_CONFIGURED'),
    );
    expect(tx.member.create).not.toHaveBeenCalled();
  });

  it('U10 should return only the approved fields', async () => {
    const result = await service.register(DTO, SIGNAL);

    expect(result).toEqual({
      memberId: MEMBER_ID,
      account: DTO.account,
      name: DTO.name,
      status: 'ACTIVE',
      roles: ['PLAYER'],
      createdAt: result.createdAt,
    });
    expect(JSON.stringify(result)).not.toContain(HASH);
    expect(JSON.stringify(result)).not.toContain(DTO.password);
  });

  it('U15 should write the audit log with the same time as the grant', async () => {
    await service.register(DTO, SIGNAL);

    const grant = firstArgument(tx.roleGrant.create).data as {
      grantedAt: Date;
    };
    expect(grant.grantedAt).toBeInstanceOf(Date);
    // 完全相等，確認沒有其他欄位（例如帳號、姓名或雜湊）
    expect(firstArgument(tx.auditLog.create)).toEqual({
      data: {
        actorId: MEMBER_ID,
        grantId: 'grant-id',
        action: 'GRANT_DEFAULT_PLAYER',
        reason: 'AUTO_GRANT:SELF_REGISTRATION',
        createdAt: grant.grantedAt,
      },
    });
  });

  it('CR-010 should not create a member when cancelled during hashing', async () => {
    const controller = new AbortController();
    hash.mockImplementation(() => {
      controller.abort();
      return Promise.resolve(HASH);
    });

    await expect(
      service.register(DTO, controller.signal),
    ).rejects.toBeInstanceOf(RequestCancelledError);
    expect(transaction).not.toHaveBeenCalled();
  });
});
