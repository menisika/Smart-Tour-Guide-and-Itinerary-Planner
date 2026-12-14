/** The public interface of the identity module. Other code imports this file only. */
export { IdentityModule } from './internal/identity.module.ts';
export {
  AUDIT_LOG,
  IDENTITY_API,
  ROLES_API,
  type AuditActor,
  type AuditEntry,
  type AuditLog,
  type IdentityApi,
  type RolesApi,
  type WrittenAuditEntry,
} from './identity.api.ts';
