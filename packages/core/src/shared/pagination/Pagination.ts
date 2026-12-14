export const MIN_LIMIT = 1;
export const MAX_LIMIT = 100;
export const DEFAULT_LIMIT = 50;
export const MIN_OFFSET = 0;
export const MAX_OFFSET = Number.MAX_SAFE_INTEGER;
export const DEFAULT_OFFSET = 0;

export interface IPagination {
  limit: number;
  offset: number;
}

export function withPaginationDefaults({
  limit = DEFAULT_LIMIT,
  offset = DEFAULT_OFFSET,
}: Partial<IPagination>): IPagination {
  return { limit, offset };
}

export function isValidPagination({ limit, offset }: IPagination): boolean {
  return (
    Number.isInteger(limit) &&
    limit >= MIN_LIMIT &&
    limit <= MAX_LIMIT &&
    Number.isInteger(offset) &&
    offset >= MIN_OFFSET &&
    offset <= MAX_OFFSET
  );
}
