import api, { route } from '@forge/api';
import { WardqueueError } from '../types';

export interface UserPermissionsSummary {
  isJiraAdmin: boolean;
  isProjectAdmin: boolean;
  canBrowseProject: boolean;
}

export interface PermissionChecker {
  getUserPermissions(
    accountId: string,
    projectKey?: string
  ): Promise<UserPermissionsSummary>;
}

export class ForgeJiraPermissionChecker implements PermissionChecker {
  async getUserPermissions(
    _accountId: string,
    projectKey?: string
  ): Promise<UserPermissionsSummary> {
    const queryPath = projectKey
      ? route`/rest/api/3/mypermissions?permissions=ADMINISTER,ADMINISTER_PROJECTS,BROWSE_PROJECTS&projectKey=${projectKey}`
      : route`/rest/api/3/mypermissions?permissions=ADMINISTER,ADMINISTER_PROJECTS,BROWSE_PROJECTS`;

    const res = await api.asUser().requestJira(queryPath);
    if (!res.ok) {
      throw new WardqueueError({
        code: 'PERMISSION_DENIED',
        message: 'Unable to verify Jira user permissions.',
      });
    }

    const body = (await res.json()) as {
      permissions?: Record<string, { havePermission?: boolean }>;
    };

    const perms = body.permissions ?? {};
    return {
      isJiraAdmin: perms.ADMINISTER?.havePermission === true,
      isProjectAdmin:
        perms.ADMINISTER?.havePermission === true ||
        perms.ADMINISTER_PROJECTS?.havePermission === true,
      canBrowseProject:
        perms.BROWSE_PROJECTS?.havePermission === true ||
        perms.ADMINISTER?.havePermission === true,
    };
  }
}

export async function assertAdminOrProjectAdmin(
  checker: PermissionChecker,
  accountId: string,
  projectKey?: string
): Promise<void> {
  const perms = await checker.getUserPermissions(accountId, projectKey);
  if (!perms.isJiraAdmin && !perms.isProjectAdmin) {
    throw new WardqueueError({
      code: 'PERMISSION_DENIED',
      message:
        'Administrator or Project Administrator permission is required for this action.',
    });
  }
}
