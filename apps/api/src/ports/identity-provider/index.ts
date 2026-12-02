/** What the rest of the API uses of the identity provider: the port, never the Firebase SDK. */
export { IdentityProviderModule } from './identity-provider.module.ts';
export {
  IDENTITY_PROVIDER,
  IdentityProviderError,
  IdentityProviderTimeoutError,
  TokenRefusedError,
  UnknownUserError,
  type IdentityProvider,
  type LinkOutcome,
  type PermanentCredential,
  type TokenRefusal,
  type VerifiedToken,
} from './identity-provider.port.ts';
