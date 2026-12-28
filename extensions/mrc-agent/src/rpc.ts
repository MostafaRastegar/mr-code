import type { HostDeps } from './rpc/types';
import { routes as hostRoutes } from './rpc/host';
import { routes as systemRoutes } from './rpc/system';
import { routes as sessionRoutes } from './rpc/sessions';
import { routes as permissionRoutes } from './rpc/permissions';
import { routes as configRoutes } from './rpc/config';
import { routes as integrationRoutes } from './rpc/integrations';
import { routes as shellRoutes } from './rpc/shells';
import { routes as catalogRoutes } from './rpc/catalog';
import { errorMessage } from './rpc/types';

export type {
  AgentModelProfile,
  AgentModelProfileMap,
  AgentProfileSettingsUpdate,
  HostConfig,
  HostDeps,
} from './rpc/types';

export { errorMessage };

const routes = {
  ...hostRoutes,
  ...systemRoutes,
  ...sessionRoutes,
  ...permissionRoutes,
  ...configRoutes,
  ...integrationRoutes,
  ...shellRoutes,
  ...catalogRoutes,
};

export async function handleRpcRequest(
  method: string,
  args: Record<string, any>,
  deps: HostDeps
): Promise<unknown> {
  const handler = routes[method];
  if (!handler) throw new Error(`Unknown host method: ${method}`);
  return handler(args, deps);
}
