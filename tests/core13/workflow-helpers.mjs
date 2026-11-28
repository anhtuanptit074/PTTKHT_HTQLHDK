export async function assignAsset(admin, asset, users, operatorName = 'operator', remediatorName = 'remediator') {
  const uid = name => users.find(u => u.username === name).id;
  const row = (await admin.call('access-assets')).items.find(a => a.id === asset.id);
  return admin.call(`assets/${asset.id}/assignment`, 'POST', { securityOfficerId: uid('security'), operatorId: uid(operatorName), remediatorId: uid(remediatorName), reason: 'Assign isolated workflow fixture' }, row.version);
}

export async function activatePlan(operator, security, plan) {
  plan = await operator.call(`plans/${plan.id}/submit`, 'POST', { reason: 'Submit isolated plan' }, plan.version);
  return security.call(`plans/${plan.id}/decision`, 'POST', { decision: 'Approved', reason: 'Independent approval of isolated plan' }, plan.version);
}

export function reportContent(kind) {
  if (kind === 'Analysis') return { summary: 'Simulated integration source', coverage: 'Owned isolated fixture only', technicalAnalysis: 'Controlled test evidence', severityProposal: 'Medium; subject to security assessment', recommendations: 'Initial technical recommendation' };
  if (kind === 'RemediationPlan') return { rootCause: 'Controlled fixture root cause', proposedAction: 'Apply controlled fix', implementationSteps: 'Change test configuration in approved window', verificationSteps: 'Check response and rerun verification' };
  return { remediationAction: 'Applied controlled configuration', evidenceSummary: 'Controlled response header evidence', selfTestResults: 'Isolated self checks passed', remainingIssues: 'None in test fixture' };
}

export async function approveReport(author, security, kind, context, content = reportContent(kind)) {
  let row = await author.call('workflow-reports', 'POST', { reportKind: kind, ...context, ...content });
  row = await author.call(`workflow-reports/${row.id}/submit`, 'POST', { reason: 'Submit isolated report' }, row.version);
  return security.call(`workflow-reports/${row.id}/decision`, 'POST', { decision: 'Approved', reason: 'Reviewed isolated report and evidence' }, row.version);
}

export async function ensureAnalysis(operator, security, runId) {
  const reports = (await operator.call('workflow-reports?page[size]=200')).items.filter(r=>r.runId===runId&&r.reportKind==='Analysis');
  if (!reports.length) await approveReport(operator, security, 'Analysis', { runId });
}

export async function finishRemediation(remediator, security, ticket) {
  await approveReport(remediator, security, 'RemediationResult', { ticketId: ticket.id });
  return remediator.call('tickets/'+ticket.id);
}
