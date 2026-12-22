import type { Role } from "./roles";
/** The signed-in person acting in one role. Every workflow function takes an Actor. */
export interface Actor {
  id: number;
  name: string;
  email: string;
  roles: Role[];
  role: Role;        // the role they are acting as right now
  buCode: string | null;
}
export class AccessDenied extends Error {
  constructor(msg = "You don't have access to this.") { super(msg); this.name = "AccessDenied"; }
}
export class RuleError extends Error {
  constructor(msg: string) { super(msg); this.name = "RuleError"; }
}
