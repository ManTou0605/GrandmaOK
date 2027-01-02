import type { Type } from '@nestjs/common';
import { getMetadataStorage } from 'class-validator';

const cache = new WeakMap<Type, ReadonlySet<string>>();

/**
 * 取得 DTO 允許的欄位：所有帶有 class-validator 裝飾器的屬性，包含繼承的屬性。
 * 與 whitelist 使用相同的來源，因此新增 DTO 或欄位時不需要另外維護清單。
 * 沒有任何裝飾器的 DTO 不允許任何欄位。
 */
export function getAllowedFields(dto: Type): ReadonlySet<string> {
  let fields = cache.get(dto);
  if (!fields) {
    const metadata = getMetadataStorage().getTargetValidationMetadatas(
      dto,
      '',
      true,
      false,
    );
    fields = new Set(metadata.map(({ propertyName }) => propertyName));
    cache.set(dto, fields);
  }
  return fields;
}
