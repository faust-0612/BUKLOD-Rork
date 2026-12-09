type HistoryEvent = {action:string; actor_id:string; version:number; created_at:string};

export function acknowledgmentLabel(assignee:string, history:HistoryEvent[]|null, failed:boolean) {
  if (!history) return failed ? 'Acknowledgment unavailable.' : 'Checking acknowledgment…';
  const receipt = history.find(event => event.action === 'acknowledge' && event.actor_id === assignee);
  if (!receipt) return 'No explicit acknowledgment recorded.';
  return 'Recipient acknowledged assignment version '+(receipt.version-1)+' · '+new Date(receipt.created_at).toLocaleString();
}

// The workflow groups acknowledged tasks under open. Only history supplies a receipt.
export function actionStatusLabel(status:string) {
  return status === 'acknowledged' ? 'open' : status;
}
