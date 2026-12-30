/** Local foundation adapter contract. Replace with approved production driver
 * and authenticated principal resolver before any launch. */
export type Row = Record<string, unknown>;
export type QueryResult<T extends Row = Row> = {
  rows: T[];
  affectedRows?: number;
};
export interface DbTransaction {
  query<T extends Row = Row>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}
export interface DbContext {
  tenantId: string;
  actorId: string;
  unitId?: string;
}
export interface LocalDb {
  /** Privileged migration/fixture interface, never call from a request handler. */
  query<T extends Row=Row>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  /** Privileged migration/fixture interface, never call from a request handler. */
  transaction<T>(fn: (tx:DbTransaction)=>Promise<T>):Promise<T>;
  withContext<T>(context:DbContext,fn:(tx:DbTransaction)=>Promise<T>):Promise<T>;
  /** Opt-in local synthetic domain transitions; requires owner and unit scope. */
  withDomainContext<T>(context:DbContext,fn:(tx:DbTransaction)=>Promise<T>):Promise<T>;
  close():Promise<void>;
}
export class DbScopeError extends Error {
  code: 'DB_SCOPE_DENIED';
  status: 403;
}
export function createDb(options?:{dataDir?:string;allowDevDomain?:boolean}):Promise<LocalDb>;
export interface DemoIds {
  tenantId:string;otherTenantId:string;companyId:string;otherCompanyId:string;
  unitId:string;secondUnitId:string;otherUnitId:string;otherSecondUnitId:string;
  actorId:string;otherActorId:string;receptionActorId:string;financeActorId:string;
  studentId:string;planId:string;otherStudentId:string;otherPlanId:string;
  disabledActorId:string;auditorActorId:string;employeeActorId:string;otherEmployeeActorId:string;
}
export const demoIds:Readonly<DemoIds>;
export function seedDemo(db:LocalDb):Promise<DemoIds>;
