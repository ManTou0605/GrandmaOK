import { ConfigService } from '@nestjs/config';
import { NestApplicationContext } from '@nestjs/core';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/client';
import { createRequire } from 'node:module';
import { join } from 'node:path';

/**
 * 由 bootstrap.e2e-spec.ts 在載入 main.js 之前載入，於指定位置拋出含模擬機密的錯誤。
 * 檔名不符合 testRegex，正常執行 E2E 時不會被當成測試。
 */
const { STARTUP_FAULT, FAULT_SECRET = '', FAULT_BUILD_DIR = '' } = process.env;
const URL_WITH_SECRET = `postgresql://user:${FAULT_SECRET}@db.example:5432/app`;

/** 訊息、偽造 stack、name、code 與附加屬性都含有模擬機密。 */
function secretError(): Error {
  const error = new Error(`${URL_WITH_SECRET}\n    at ${FAULT_SECRET}:1:1`);
  return Object.assign(error, {
    name: FAULT_SECRET,
    code: FAULT_SECRET,
    meta: { url: URL_WITH_SECRET },
    cause: URL_WITH_SECRET,
  });
}

/** 所有操作都會拋出錯誤的物件。 */
const hostile: Error = new Proxy(new Error(), {
  get() {
    throw secretError();
  },
  getPrototypeOf() {
    throw secretError();
  },
});

interface Hooks {
  prototype: { onModuleInit(): Promise<void> };
}

function prismaService(): Hooks {
  // 載入 main.js 會使用的同一個模組，修改才會生效
  const load = createRequire(__filename);
  const loaded: unknown = load(
    join(FAULT_BUILD_DIR, 'prisma/prisma.service.js'),
  );
  return (loaded as { PrismaService: Hooks }).PrismaService;
}

const context = NestApplicationContext.prototype;
const originalDestroy = Reflect.get(context, 'callDestroyHook') as (
  this: unknown,
) => Promise<void>;

switch (STARTUP_FAULT) {
  // Provider 建構子：PrismaService 讀取設定時拋出
  case 'constructor':
    ConfigService.prototype.getOrThrow = () => {
      throw secretError();
    };
    break;
  // Provider 初始化：PrismaService.onModuleInit 拋出 Prisma 錯誤
  case 'init':
    prismaService().prototype.onModuleInit = () => {
      throw new PrismaClientKnownRequestError(URL_WITH_SECRET, {
        code: 'P2010',
        clientVersion: FAULT_SECRET,
        meta: {
          driverAdapterError: { cause: { kind: FAULT_SECRET } },
          url: URL_WITH_SECRET,
        },
      });
    };
    break;
  case 'init-hostile':
    prismaService().prototype.onModuleInit = () => {
      throw hostile;
    };
    break;
  // 資源關閉：先執行原本的關閉流程（釋放資料庫連線），再拋出錯誤
  case 'destroy':
    Reflect.set(context, 'callDestroyHook', async function (this: unknown) {
      await originalDestroy.call(this);
      throw secretError();
    });
    break;
  case 'close-reject':
    context.close = () => Promise.reject(secretError());
    break;
  // 保留一個未關閉的資源，且永遠不回應
  case 'close-hang':
    context.close = () => {
      setInterval(() => undefined, 1000);
      return new Promise<void>(() => undefined);
    };
    break;
}
