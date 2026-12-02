// Breaks the rule: a module talking to Firebase past the IdentityProvider port.
export { getAuth } from 'firebase-admin/auth';
