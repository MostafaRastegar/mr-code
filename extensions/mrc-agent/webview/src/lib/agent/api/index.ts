export * from './types';
import { catalogApi } from './catalog';
import { integrationsApi } from './integrations';
import { permissionsApi } from './permissions';
import { sessionsApi } from './sessions';
import { shellsApi } from './shells';

export const agentApi = {
  ...sessionsApi,
  ...permissionsApi,
  ...catalogApi,
  ...integrationsApi,
  ...shellsApi,
};
