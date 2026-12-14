/** Who is asking: the guard that verifies the token of a request, the module that registers it, and the question of roles it asks. */
export { AuthenticationGuard } from './authentication.guard.ts';
export { AuthenticationModule } from './authentication.module.ts';
export { INTERNAL_ROLES, type InternalRolesReader } from './internal-roles.ts';
