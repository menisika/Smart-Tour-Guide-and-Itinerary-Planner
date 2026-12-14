import { Global, Module } from '@nestjs/common';

import { INTERNAL_ROLES } from '../../../platform/auth/index.ts';
import { IdentityProviderModule } from '../../../ports/identity-provider/index.ts';
import { AUDIT_LOG, IDENTITY_API, ROLES_API } from '../identity.api.ts';
import { SqlAuditLog } from './audit-log.ts';
import { IdentityService } from './identity.service.ts';

/**
 * Offers the module to the others through `IDENTITY_API`, `ROLES_API` and
 * `AUDIT_LOG`; the tables of persons, roles and the audit log stay inside.
 *
 * The token of a request is verified at the boundary, by the guard of
 * `platform/auth` behind the `IdentityProvider` port. The guard asks this
 * module who holds which internal role through `INTERNAL_ROLES`, a question
 * the platform names and this module answers; the module is global so that
 * the guard, which no module imports, finds the answer.
 */
@Global()
@Module({
  // Roles are mirrored into the claims of a person's tokens through the port.
  imports: [IdentityProviderModule],
  providers: [
    SqlAuditLog,
    { provide: AUDIT_LOG, useExisting: SqlAuditLog },
    IdentityService,
    { provide: IDENTITY_API, useExisting: IdentityService },
    { provide: ROLES_API, useExisting: IdentityService },
    { provide: INTERNAL_ROLES, useExisting: IdentityService },
  ],
  exports: [IDENTITY_API, ROLES_API, AUDIT_LOG, INTERNAL_ROLES],
})
export class IdentityModule {}
