/** What the modules use of the HTTP boundary: binding a route to its endpoint, and answering with an error. */
export { ApiError, type ApiErrorDetails } from './api-error.ts';
export { Caller, callerOf, type RequestCaller, setPersonOfRequest } from './request-caller.ts';
export { Contract, Input, type InputOf } from './contract.ts';
