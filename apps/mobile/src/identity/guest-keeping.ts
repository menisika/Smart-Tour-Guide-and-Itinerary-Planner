import { deviceDatabaseBinding } from './device-database-binding';
import { createDeviceKeeping } from './device-keeping';
import type { GuestKeeping } from './guest-keeping-type';

/** On a phone the Guest is kept in the device database. The browser has a file of its own beside this one. */
export const guestKeeping: GuestKeeping = createDeviceKeeping(deviceDatabaseBinding);
