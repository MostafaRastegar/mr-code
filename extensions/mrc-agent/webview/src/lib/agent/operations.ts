import type { AgentShellInfo } from '../../stores/agent';

export function shellsForSession(
  shells: AgentShellInfo[],
  activeSessionId: string | null | undefined
): AgentShellInfo[] {
  return shells.filter((shell) =>
    activeSessionId ? shell.sessionID === activeSessionId : !shell.sessionID
  );
}
