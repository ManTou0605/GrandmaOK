import { Injectable } from '@nestjs/common';
import { AppError, RequestCancelledError } from '../common/errors/app-error';
import { isUniqueViolation } from '../common/errors/database-error';
import { PrismaService } from '../prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { RegisteredMemberDto } from './dto/register-response.dto';
import { PasswordService } from './password/password.service';

const DEFAULT_ROLE = 'PLAYER';
const ACTIVE = 'ACTIVE';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
  ) {}

  /** dto 必須已通過驗證，帳號已正規化。signal 在客戶端斷線時觸發。 */
  async register(
    dto: RegisterDto,
    signal: AbortSignal,
  ): Promise<RegisteredMemberDto> {
    const { account, password, name } = dto;
    this.passwords.assertNotWeak(password, account);

    // 只用來快速回覆，不保證唯一性；最終依據是資料庫的 members_account_key
    const existing = await this.prisma.member.findUnique({
      where: { account },
      select: { memberId: true },
    });
    if (existing) {
      throw new AppError('ACCOUNT_ALREADY_EXISTS');
    }

    // 雜湊耗時，必須在 Transaction 外執行，避免占用資料庫連線
    const passwordHash = await this.passwords.hash(password, signal);

    // Transaction 開始前已斷線，不建立會員，客戶端可以直接重試。
    // 開始後才斷線則會照常完成，重試會得到 409
    if (signal.aborted) {
      throw new RequestCancelledError();
    }

    try {
      return await this.createMember(account, passwordHash, name);
    } catch (error) {
      if (isUniqueViolation(error, 'members_account_key')) {
        throw new AppError('ACCOUNT_ALREADY_EXISTS');
      }
      throw error;
    }
  }

  /** 會員、角色授權與稽核紀錄在同一個 Transaction 寫入，任何一項失敗就全部復原。 */
  private async createMember(
    account: string,
    passwordHash: string,
    name: string,
  ): Promise<RegisteredMemberDto> {
    const now = new Date();

    const member = await this.prisma.$transaction(async (tx) => {
      const role = await tx.role.findUnique({ where: { code: DEFAULT_ROLE } });
      if (!role) {
        throw new AppError('ROLE_NOT_CONFIGURED');
      }

      const created = await tx.member.create({
        data: { account, passwordHash, name, status: ACTIVE, createdAt: now },
        omit: { passwordHash: true },
      });
      const grant = await tx.roleGrant.create({
        data: {
          memberId: created.memberId,
          roleId: role.roleId,
          status: ACTIVE,
          grantedAt: now,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: created.memberId,
          grantId: grant.grantId,
          action: 'GRANT_DEFAULT_PLAYER',
          reason: 'AUTO_GRANT:SELF_REGISTRATION',
          createdAt: now,
        },
      });
      return created;
    });

    return {
      memberId: member.memberId,
      account: member.account,
      name: member.name,
      status: member.status,
      roles: [DEFAULT_ROLE],
      createdAt: member.createdAt.toISOString(),
    };
  }
}
