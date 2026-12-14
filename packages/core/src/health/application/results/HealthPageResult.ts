import type { IHealthResult } from "./HealthResult";

export interface IHealthPageResult {
  records: IHealthResult[];
  total: number;
}
