import { PERMISSIONS, RoleName } from '../../common/permissions';

const ADMIN_ROLES: string[] = ['SUPER_ADMIN', 'ADMIN'];
const has = (allowed: readonly string[], roles: string[]) => roles.some((r) => allowed.includes(r));

// What the model may see of a tool's result, by who is asking. Any role can use the in-app chat, and the
// model can't leak a figure it was never given: billing dates and status are for admins, and how many
// orders the business closed is for people who can open the Payments page. The findings and their fixes
// stay, so the question still gets an answer. No roles means the practice chat (platform admins): all of it.
export function limitForAsker(tool: string, result: any, roles?: RoleName[]): unknown {
  if (!roles) return result;
  const withoutFigures = () => (result.findings ?? []).map(({ evidence: _evidence, ...finding }: any) => finding);

  if (tool === 'get_account_context' && !has(ADMIN_ROLES, roles)) {
    return {
      plan: { effective: result.plan.effective, readOnly: result.plan.readOnly },
      restrictedPages: result.restrictedPages,
      mode: result.mode,
      onlineOrdering: result.onlineOrdering,
      enabledModules: result.enabledModules,
      // Only what stops them working. A late renewal or a running trial is the admins' business.
      findings: withoutFigures().filter((f: any) => f.severity === 'problem'),
    };
  }
  if (tool === 'diagnose_order_closing' && !has(PERMISSIONS.POS_PAYMENTS_VIEW, roles)) {
    return { days: result.days, moniepointConnected: result.moniepointConnected, findings: withoutFigures() };
  }
  return result;
}
