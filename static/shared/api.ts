import { invoke } from "@forge/bridge";
import type * as C from "../../src/types/contract";
import { useState, useEffect, useRef } from "react";

interface Contract {
  listRequests: [C.ListRequestsInput, C.ListRequestsOutput];
  getRequestDetail: [C.GetRequestDetailInput, C.GetRequestDetailOutput];
  listIssueRequests: [C.ListIssueRequestsInput, C.ListIssueRequestsOutput];
  decideRequest: [C.DecideRequestInput, C.DecideRequestOutput];
  bulkApproveLowRisk: [C.BulkApproveLowRiskInput, C.BulkApproveLowRiskOutput];
  retryFailedExecution: [C.RetryFailedExecutionInput, C.RetryFailedExecutionOutput];
  listPolicies: [C.ListPoliciesInput, C.ListPoliciesOutput];
  savePolicy: [C.SavePolicyInput, C.SavePolicyOutput];
  deletePolicy: [C.DeletePolicyInput, C.DeletePolicyOutput];
  applyPolicyTemplate: [C.ApplyPolicyTemplateInput, C.ApplyPolicyTemplateOutput];
  simulateRequest: [C.SimulateRequestInput, C.SimulateRequestOutput];
  listFreezeWindows: [C.ListFreezeWindowsInput, C.ListFreezeWindowsOutput];
  saveFreezeWindow: [C.SaveFreezeWindowInput, C.SaveFreezeWindowOutput];
  deleteFreezeWindow: [C.DeleteFreezeWindowInput, C.DeleteFreezeWindowOutput];
  listAuditEvents: [C.ListAuditEventsInput, C.ListAuditEventsOutput];
  exportAuditCsv: [C.ExportAuditCsvInput, C.ExportAuditCsvOutput];
  listAgents: [Record<string, never>, C.ListAgentsOutput];
  revokeAgent: [C.RevokeAgentInput, C.RevokeAgentOutput];
  getSetupConfig: [Record<string, never>, C.GetSetupConfigOutput];
  sendSetupTestRequest: [C.SendSetupTestRequestInput, C.SendSetupTestRequestOutput];
}
type Key = keyof Contract;
export async function call<K extends Key>(key: K, input: Contract[K][0]): Promise<Contract[K][1]> {
  const result = await invoke<C.ResolverEnvelope<Contract[K][1]>>(key, { ...input }).catch(() => {
    throw Error("Unable to reach Jira. Refresh and try again.");
  });
  const response = "body" in result ? result.body : result;
  if (!response.ok) {
    const { code, message, field } = response.error;
    throw Error(
      (code === "ALREADY_DECIDED"
        ? "Already decided by someone else. "
        : code === "REQUEST_EXPIRED"
          ? "Approval window expired. "
          : code === "PERMISSION_DENIED"
            ? "Access restricted. "
            : "") +
        (field ? field + " · " : "") +
        message,
    );
  }
  return response.data;
}
export function useQuery<K extends Key>(key: K, input: Contract[K][0]) {
  const [version, setVersion] = useState(0);
  const body = JSON.stringify(input);
  const id = key + version + body;
  const [result, setResult] = useState<{ id: string; data?: Contract[K][1]; error?: string }>();
  useEffect(() => {
    let active = true;
    call(key, JSON.parse(body)).then(
      (data) => {
        if (active) setResult({ id, data });
      },
      (err) => {
        if (active) setResult({ id, error: err.message });
      },
    );
    return () => {
      active = false;
    };
  }, [key, id, body]);
  return {
    data: result?.id === id ? result.data : undefined,
    error: result?.id === id ? result.error : undefined,
    refresh: () => setVersion((v) => v + 1),
  };
}
export function useAction() {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const locked = useRef(false);
  async function run(action: () => Promise<string | void>, refresh?: () => void) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      setMessage((await action()) || "");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Unable to complete action.");
    } finally {
      locked.current = false;
      setBusy(false);
      refresh?.();
    }
  }
  return { busy, message, run };
}
